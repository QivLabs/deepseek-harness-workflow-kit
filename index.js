import { lstat, readFile, readdir, realpath, rm, rmdir } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { zstdDecompressSync } from 'node:zlib'

export const name = 'session-delete'
export const inject = ['connection', 'sessions', 'agents', 'sessionPersistence', 'workspaceRegistry']

const ROUTE = '/api/session.delete'
const SESSION_ID = /^(?:session-[A-Za-z0-9][A-Za-z0-9._-]{0,127}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i
const ATTACHMENT_ID = /^sha256:[a-f0-9]{64}$/
const SHA_PREFIX = 'sha256:'
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
const LOG_NAME = /^session(?:\.v\d+)?\.jsonl(?:\.zstd)?$/
const DELETION_ORIGINS = new Set(['subagent', 'side'])
const TOKEN_TTL_MS = 120000
const MAX_PENDING = 64

export function apply(ctx) {
  let busy = false
  const pending = new Map()
  ctx.effect(() => ctx.get('connection').fetch.register({
    path: ROUTE,
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      if (request.headers.get('sec-fetch-site') === 'cross-site') return json(403, { error: 'forbidden' })
      const query = new URL(request.url).searchParams
      const token = request.headers.get('x-dsh-delete')
      if (!token) {
        try {
          const plan = await prepare(ctx, query, true)
          if (plan instanceof Response) return plan
          for (const [key, value] of pending) {
            if (value.expires <= Date.now()) pending.delete(key)
          }
          if (pending.size >= MAX_PENDING) return json(429, { error: 'busy' })
          const issued = randomUUID()
          pending.set(issued, { signature: plan.signature, expires: Date.now() + TOKEN_TTL_MS })
          return json(200, {
            token: issued, count: plan.entries.length, projects: plan.projects.length,
            path: plan.path, title: plan.title,
            open: plan.entries.filter(entry => ctx.get('sessions')?.get(entry.id) !== undefined).length,
          })
        } catch (error) {
          ctx.logger.warn(`session-delete: preview failed: ${String(error)}`)
          return json(500, { error: 'delete-failed' })
        }
      }
      if (busy) return json(409, { error: 'busy' })
      busy = true
      try {
        const expected = pending.get(token)
        pending.delete(token)
        const plan = await prepare(ctx, query, false)
        if (plan instanceof Response) return plan
        if (!expected || expected.expires <= Date.now() || expected.signature !== plan.signature) {
          return json(409, { error: 'changed' })
        }
        return await remove(ctx, plan, query, expected.expires)
      } catch (error) {
        ctx.logger.warn(`session-delete: delete failed: ${String(error)}`)
        return json(500, { error: 'delete-failed' })
      } finally {
        busy = false
      }
    },
  }), 'session-delete: route')
}

function samePath(a, b) {
  return typeof a === 'string' && typeof b === 'string' && isAbsolute(a) && isAbsolute(b) && relative(a, b) === ''
}

async function prepare(ctx, query, preview = false) {
  const scope = query.get('scope')
  const id = query.get('sessionId')
  const workspaceId = query.get('workspaceId')
  if (!['session', 'workspace'].includes(scope)) return json(400, { error: 'invalid' })
  if (scope === 'session' && !SESSION_ID.test(id ?? '')) return json(400, { error: 'invalid' })
  const persistence = ctx.get('sessionPersistence')
  const registry = ctx.get('workspaceRegistry')
  if (persistence === undefined || registry === undefined) return json(503, { error: 'storage' })

  let snapshots
  try {
    snapshots = await persistence.list()
  } catch (error) {
    ctx.logger.warn(`session-delete: listing sessions failed: ${String(error)}`)
    return json(503, { error: 'storage' })
  }
  const sessions = ctx.get('sessions')
  const known = new Map()
  for (const snapshot of snapshots) {
    const header = snapshot.header
    known.set(String(header.id), { id: String(header.id), header, snapshot })
  }
  // A live session can be known before its log is materialized; the native
  // deletion set includes those headers too.
  if (sessions !== undefined && typeof sessions.list === 'function') {
    for (const session of sessions.list()) {
      const header = session.header
      const sessionId = String(header.id)
      if (!known.has(sessionId)) known.set(sessionId, { id: sessionId, header, snapshot: undefined })
    }
  }

  if (scope === 'session' && !known.has(id)) return json(404, { error: 'missing' })
  const workspace = scope === 'workspace' ? registry.get(workspaceId) : undefined
  if (scope === 'workspace' && !workspace) return json(404, { error: 'missing' })
  const path = workspace === undefined ? undefined : registry.environments.mainDirectory(workspace.defaultEnvironmentId)
  const title = workspace === undefined ? undefined : workspace.title

  const requested = scope === 'session'
    ? [id]
    : workspace.sessionIds.map(String).filter(member => known.has(member))
  const children = new Map()
  for (const { header } of known.values()) {
    if (!DELETION_ORIGINS.has(header.origin)) continue
    if (header.parentSession === undefined) continue
    const parent = String(header.parentSession)
    const list = children.get(parent) ?? []
    list.push(String(header.id))
    children.set(parent, list)
  }
  // The native registry deletes the requested Sessions plus their subagent and
  // side-conversation descendants. Mirror that set for the preview.
  const selected = new Set(requested)
  const queue = [...requested]
  for (let index = 0; index < queue.length; index += 1) {
    for (const child of children.get(queue[index]) ?? []) {
      if (selected.has(child)) continue
      selected.add(child)
      queue.push(child)
    }
  }
  const entries = [...selected].map(key => known.get(key)).filter(Boolean)
  const roots = topLevelRoots(requested, known)

  if (preview) {
    const open = entries.map(entry => sessions?.get(entry.id)).filter(Boolean)
    if (open.length > 0 && typeof sessions.flush === 'function') {
      // Queued log writes change the revision the user confirms.
      for (const session of open) await sessions.flush(session)
      return prepare(ctx, query, false)
    }
  }

  const projects = workspace === undefined ? [] : [workspace]
  const signature = createHash('sha256').update(JSON.stringify([
    scope, scope === 'session' ? id : workspaceId, path, title, roots,
    projects.map(w => [
      w.id, registry.environments.mainDirectory(w.defaultEnvironmentId),
      w.title, [...w.sessionIds].sort(),
    ]).sort(),
    entries.map(({ id: entryId, header, snapshot }) => [
      entryId, header.createdAt, snapshot?.revision ?? null,
      snapshot?.location?.kind ?? null, snapshot?.location?.path ?? null,
    ]).sort(),
  ])).digest('hex')
  return { entries, projects, signature, path, title, roots, workspace, persistence, registry }
}

function topLevelRoots(requested, known) {
  const set = new Set(requested)
  return requested.filter(id => {
    const header = known.get(id)?.header
    if (!DELETION_ORIGINS.has(header?.origin)) return true
    let parent = header.parentSession
    while (parent !== undefined) {
      const parentId = String(parent)
      if (set.has(parentId)) return false
      parent = known.get(parentId)?.header.parentSession
    }
    return true
  })
}

async function remove(ctx, plan, query, expires) {
  if (Date.now() >= expires) return json(409, { error: 'changed' })
  let current = await prepare(ctx, query, false)
  if (current instanceof Response || current.signature !== plan.signature) return json(409, { error: 'changed' })

  // deleteSession cancels active turns, but an idle live Agent still owns its
  // session writer. Release the selected live lifecycles before taking the
  // official deletion path; no log is removed until DSH accepts the deletion.
  const stillOpen = await releaseLiveSessions(ctx, current.entries)
  if (stillOpen.length > 0) return json(409, { error: 'session-open', open: stillOpen })

  current = await prepare(ctx, query, false)
  if (current instanceof Response || current.signature !== plan.signature) return json(409, { error: 'changed' })
  const { entries, persistence, registry, workspace } = current
  const home = findHome(entries)
  const targets = []
  if (home !== undefined) {
    for (const entry of entries) {
      const directory = sessionDirectory(home, entry)
      if (directory !== undefined) targets.push({ entry, directory })
    }
  }

  const warnings = []
  let refs = new Map()
  let canCleanAttachments = home !== undefined
  if (canCleanAttachments) {
    const attachments = join(home, 'attachments', 'v1')
    try {
      if (await checkPath(home, attachments)) refs = await collectReferences(targets, warnings)
    } catch {
      warnings.push('attachments-unknown')
      canCleanAttachments = false
    }
  }

  // DSH owns the session logs, writer locks, registry references, archive/pin
  // state and deletion notifications.
  for (const root of current.roots) {
    try {
      await registry.deleteSession(root)
    } catch (error) {
      ctx.logger.warn(`session-delete: deleting '${root}' failed: ${String(error)}`)
      warnings.push(warningFor(error))
    }
  }

  let remaining
  try {
    remaining = await persistence.list()
  } catch (error) {
    ctx.logger.warn(`session-delete: verifying deletion failed: ${String(error)}`)
    return json(500, { error: 'delete-failed' })
  }
  const remainingIds = new Set(remaining.map(snapshot => String(snapshot.header.id)))
  const live = ctx.get('sessions')
  if (live !== undefined && typeof live.list === 'function') {
    for (const session of live.list()) remainingIds.add(String(session.header.id))
  }
  const deleted = entries.filter(entry => !remainingIds.has(entry.id)).map(entry => entry.id)
  const skipped = entries.filter(entry => remainingIds.has(entry.id)).map(entry => entry.id)

  try {
    if (workspace !== undefined) {
      if (skipped.length > 0) {
        warnings.push('workspace-changed')
      } else {
        try {
          await registry.delete(workspace.id)
        } catch {
          warnings.push('workspace-delete')
        }
      }
    }
  } finally {
    warnings.push(...await cleanup(ctx, home, deleted))
  }

  if (refs.size > 0 && canCleanAttachments) {
    try {
      // Flush other open conversations before checking whether they still
      // reference an attachment the deleted set used.
      await persistence.flush()
      const listed = await persistence.list()
      await cleanupAttachments(home, join(home, 'attachments', 'v1'), refs, new Set(deleted), listed, warnings)
    } catch (error) {
      ctx.logger.warn(`session-delete: attachment cleanup failed: ${String(error)}`)
      warnings.push('attachments-unknown')
    }
  }
  if (home !== undefined) await pruneBuckets(targets, new Set(deleted))
  return json(200, { deleted, skipped, warnings: [...new Set(warnings)] })
}

async function releaseLiveSessions(ctx, entries) {
  const live = ctx.get('sessions')
  if (live === undefined) return []
  const open = entries.filter(entry => live.get(entry.id) !== undefined)
  if (open.length === 0) return []

  const agents = ctx.get('agents')
  const unavailable = open.filter(entry => agents?.get(entry.id) === undefined)
  if (unavailable.length > 0) return unavailable.map(entry => entry.id)
  const subagents = ctx.get('subagents')
  if (subagents !== undefined && typeof subagents.drainDescendants === 'function') {
    const roots = open.map(entry => agents.get(entry.id)).filter(Boolean)
    if (roots.length > 0) {
      try {
        await subagents.drainDescendants(roots)
      } catch (error) {
        ctx.logger.warn(`session-delete: draining subagents failed: ${String(error)}`)
      }
    }
  }

  for (let index = open.length - 1; index >= 0; index -= 1) {
    const entry = open[index]
    if (live.get(entry.id) === undefined) continue
    const agent = agents.get(entry.id)
    if (agent === undefined) continue
    try {
      agent.cancel({ kind: 'disposed' })
    } catch (error) {
      ctx.logger.warn(`session-delete: cancelling '${entry.id}' failed: ${String(error)}`)
    }
    await disposeLifecycleEffect(ctx, entry.id)
  }

  for (let attempt = 0; attempt < 50; attempt += 1) {
    const remaining = open.filter(entry => live.get(entry.id) !== undefined).map(entry => entry.id)
    if (remaining.length === 0) return []
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  return open.filter(entry => live.get(entry.id) !== undefined).map(entry => entry.id)
}

async function disposeLifecycleEffect(ctx, id) {
  // DSH 0.4.0-rc.1 exposes AgentHandle.dispose only to the consumer that
  // created the Agent, and deleteSession cancels turns without releasing an
  // idle Agent's writer. The lifecycle effect is the only release bridge until
  // DSH offers a public close/dispose operation for a live Session.
  const registry = ctx.registry ?? ctx.get('registry')
  if (registry === undefined || typeof registry.values !== 'function') return false
  const label = `agentLoop.lifecycle(${id})`
  const effectSymbol = Symbol.for('cordis.effect')
  for (const runtime of registry.values()) {
    if (runtime === undefined || runtime.fibers === undefined) continue
    for (const fiber of runtime.fibers) {
      if (typeof fiber.getEffects !== 'function') continue
      let metas
      try {
        metas = fiber.getEffects()
      } catch {
        continue
      }
      if (!metas.some(meta => meta.label === label)) continue
      const disposers = [...fiber._disposables]
      for (let index = disposers.length - 1; index >= 0; index -= 1) {
        const disposer = disposers[index]
        const meta = disposer[effectSymbol]
        if (meta === undefined || meta.label !== label) continue
        try {
          await disposer()
          return true
        } catch (error) {
          ctx.logger.warn(`session-delete: disposing lifecycle effect for '${id}' failed: ${String(error)}`)
          return false
        }
      }
      return false
    }
  }
  return false
}

function warningFor(error) {
  switch (error?.name) {
    case 'WorkspaceSessionReleaseTimeoutError':
    case 'SessionAlreadyOwnedError':
      return 'session-busy'
    case 'WorkspaceSessionDeleteUnsupportedError':
      return 'unsupported'
    case 'WorkspaceSessionDeleteOriginError':
      return 'origin'
    default:
      return 'delete-failed'
  }
}

function findHome(entries) {
  for (const entry of entries) {
    const location = entry.snapshot?.location
    if (location === undefined || location.kind !== 'jsonl' || typeof location.path !== 'string') continue
    if (!isAbsolute(location.path)) continue
    const directory = dirname(location.path)
    if (basename(directory) !== entry.id || !LOG_NAME.test(basename(location.path))) continue
    const sessionsRoot = dirname(dirname(directory))
    if (basename(sessionsRoot) !== 'sessions') continue
    const home = dirname(sessionsRoot)
    if (isAbsolute(home)) return home
  }
  return undefined
}

function sessionDirectory(home, entry) {
  const location = entry.snapshot?.location
  if (location === undefined || location.kind !== 'jsonl' || typeof location.path !== 'string') return undefined
  const directory = dirname(location.path)
  if (basename(directory) !== entry.id || !LOG_NAME.test(basename(location.path))) return undefined
  if (!samePath(dirname(dirname(directory)), join(home, 'sessions'))) return undefined
  return directory
}

async function checkPath(home, path, tree = false) {
  const parts = relative(home, path).split(sep)
  if (parts[0] === '..' || !parts[0] || isAbsolute(parts[0])) throw new Error('Outside DSH home')
  let current = home
  for (const part of parts) {
    current = join(current, part)
    let info
    try {
      info = await lstat(current)
    } catch (error) {
      if (error.code === 'ENOENT') return false
      throw error
    }
    if (info.isSymbolicLink()) throw new Error(`Linked DSH path: symbolic link ${current}`)
    const resolved = await realpath(current)
    if (!samePath(resolved, current)) throw new Error(`Linked DSH path: ${current} resolves to ${resolved}`)
  }
  if (tree && (await lstat(path)).isDirectory()) {
    for (const child of await readdir(path, { withFileTypes: true })) {
      if (child.isSymbolicLink()) throw new Error('Linked DSH data')
      if (child.isDirectory()) await checkPath(home, join(path, child.name), true)
    }
  }
  return true
}

async function cleanup(ctx, home, removed) {
  const warnings = []
  const table = ctx.get('sessionProjectionCache')?.table
  for (const id of removed) {
    try {
      if (table !== undefined && typeof table.delete === 'function') await table.delete(id)
      else if (home !== undefined) {
        const cache = join(home, 'storages', 'session_projcache', 'sessions', id + '.json')
        if (await checkPath(home, cache)) await rm(cache)
      }
    } catch {
      warnings.push('cache:' + id)
    }
    if (home === undefined) continue
    try {
      const artifacts = join(home, 'artifacts', id)
      if (await checkPath(home, artifacts, true)) await rm(artifacts, { recursive: true })
    } catch {
      warnings.push('artifacts:' + id)
    }
  }
  return warnings
}

async function pruneBuckets(targets, removed) {
  const buckets = new Set()
  for (const { entry, directory } of targets) {
    if (removed.has(entry.id)) buckets.add(dirname(directory))
  }
  for (const bucket of buckets) {
    try {
      await rmdir(bucket)
    } catch {
      continue
    }
  }
}

async function cleanupAttachments(home, attachments, refs, removed, listed, warnings) {
  if (refs.size === 0) return
  const candidates = []
  for (const [id, image] of refs) {
    const hex = id.slice(SHA_PREFIX.length)
    const prefix = hex.slice(0, 2)
    const paths = [
      join(attachments, 'objects', prefix, hex),
      join(attachments, 'file-objects', prefix, hex),
      join(attachments, 'files', prefix, hex),
    ]
    const present = []
    for (const path of paths) {
      if (await checkPath(home, path, true)) present.push(path)
    }
    if (present.length > 0) candidates.push({ id, image, prefix, present })
  }
  if (candidates.length === 0) return

  const referenced = await referencedElsewhere(new Set(candidates.map(candidate => candidate.id)), listed, removed)
  if (referenced === undefined) {
    warnings.push('attachments-unknown')
    return
  }

  let imagesRemoved = false
  const prefixes = new Set()
  for (const candidate of candidates) {
    if (referenced.has(candidate.id)) continue
    for (const path of candidate.present) {
      try {
        if (await checkPath(home, path, true)) await rm(path, { recursive: true })
      } catch {
        warnings.push(`attachment:${candidate.id.slice(SHA_PREFIX.length, SHA_PREFIX.length + 12)}`)
      }
    }
    prefixes.add(candidate.prefix)
    if (candidate.image) imagesRemoved = true
  }

  for (const prefix of prefixes) {
    for (const family of ['objects', 'file-objects', 'files']) {
      try {
        const bucket = join(attachments, family, prefix)
        if (await checkPath(home, bucket)) await rmdir(bucket)
      } catch {
        continue
      }
    }
  }

  if (imagesRemoved) {
    try {
      const cache = join(home, 'cache', 'attachments', 'request-images')
      if (await checkPath(home, cache, true)) {
        if (listed.length === 0) await rm(cache, { recursive: true })
        else warnings.push('shared-image-cache')
      }
    } catch {
      warnings.push('attachment-cache')
    }
  }
}

async function referencedElsewhere(ids, snapshots, removed) {
  const found = new Set()
  for (const snapshot of snapshots) {
    const header = snapshot.header
    if (header === undefined || header.id === undefined) return undefined
    if (removed.has(String(header.id))) continue
    const location = snapshot.location
    if (location === undefined || location.kind !== 'jsonl') return undefined
    const scan = await readLog(location.path)
    if (scan === undefined || scan.incomplete) return undefined
    for (const id of ids) {
      if (scan.text.includes(id)) found.add(id)
    }
  }
  return found
}

async function collectReferences(targets, warnings) {
  const refs = new Map()
  for (const { entry } of targets) {
    const location = entry.snapshot?.location
    if (location === undefined || location.kind !== 'jsonl') continue
    const scan = await readLog(location.path)
    if (scan === undefined || scan.incomplete) {
      warnings.push('attachments-unknown')
      continue
    }
    for (const line of scan.text.split('\n')) {
      if (!line.includes('"attachmentId"')) continue
      let event
      try {
        event = JSON.parse(line)
      } catch {
        continue
      }
      walk(event, object => {
        const id = object.attachmentId
        if (typeof id !== 'string' || !ATTACHMENT_ID.test(id)) return
        const image = typeof object.mediaType === 'string' && object.mediaType.startsWith('image/')
        refs.set(id, refs.get(id) === true || image)
      })
    }
  }
  return refs
}

async function readLog(path) {
  let buffer
  try {
    buffer = await readFile(path)
  } catch {
    return undefined
  }
  if (buffer.length === 0) return { text: '', incomplete: false }
  if (!buffer.subarray(0, ZSTD_MAGIC.length).equals(ZSTD_MAGIC)) {
    return { text: buffer.toString('utf8'), incomplete: false }
  }
  let text = ''
  let offset = 0
  let incomplete = false
  while (offset < buffer.length) {
    const end = zstdFrameEnd(buffer, offset)
    if (end === undefined) {
      incomplete = true
      break
    }
    try {
      text += zstdDecompressSync(buffer.subarray(offset, end)).toString('utf8')
    } catch {
      incomplete = true
      break
    }
    offset = end
  }
  return { text, incomplete }
}

function zstdFrameEnd(buffer, offset) {
  if (offset + 4 > buffer.length) return undefined
  const magic = buffer.readUInt32LE(offset)
  if ((magic & 0xfffffff0) === 0x184d2a50) {
    if (offset + 8 > buffer.length) return undefined
    const end = offset + 8 + buffer.readUInt32LE(offset + 4)
    return end <= buffer.length ? end : undefined
  }
  if (magic !== 0xfd2fb528) return undefined
  let position = offset + 4
  if (position + 1 > buffer.length) return undefined
  const descriptor = buffer[position]
  position += 1
  if ((descriptor & 0x08) !== 0) return undefined
  const fcsFlag = descriptor >> 6
  const singleSegment = (descriptor & 0x20) !== 0
  const checksum = (descriptor & 0x04) !== 0
  const dictionarySize = [0, 1, 2, 4][descriptor & 0x03]
  if (!singleSegment) {
    if (position + 1 > buffer.length) return undefined
    position += 1
  }
  if (position + dictionarySize > buffer.length) return undefined
  position += dictionarySize
  const fcsSize = fcsFlag === 0 ? (singleSegment ? 1 : 0) : [0, 2, 4, 8][fcsFlag]
  if (position + fcsSize > buffer.length) return undefined
  position += fcsSize
  let last = false
  while (!last) {
    if (position + 3 > buffer.length) return undefined
    const header = buffer.readUIntLE(position, 3)
    position += 3
    last = (header & 1) === 1
    const type = (header >> 1) & 0x03
    const size = header >> 3
    if (type === 3) return undefined
    position += type === 1 ? 1 : size
    if (position > buffer.length) return undefined
  }
  if (checksum) {
    if (position + 4 > buffer.length) return undefined
    position += 4
  }
  return position
}

function walk(value, visit) {
  const stack = [value]
  while (stack.length > 0) {
    const node = stack.pop()
    if (node === null || typeof node !== 'object') continue
    if (Array.isArray(node)) {
      for (const item of node) stack.push(item)
      continue
    }
    visit(node)
    for (const child of Object.values(node)) {
      if (child !== null && typeof child === 'object') stack.push(child)
    }
  }
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}
