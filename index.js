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

export function apply(ctx) {
  let busy = false
  let pending
  ctx.effect(() => ctx.get('connection').fetch.register({
    path: ROUTE,
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      if (request.headers.get('sec-fetch-site') === 'cross-site') return json(403, { error: 'origin' })
      if (busy) return json(409, { error: 'busy' })
      busy = true
      try {
        const query = new URL(request.url).searchParams
        const token = request.headers.get('x-dsh-delete')
        const plan = await prepare(ctx, query, !token)
        if (plan instanceof Response) return plan
        if (!token) {
          pending = { token: randomUUID(), signature: plan.signature, expires: Date.now() + 120000 }
          return json(200, {
            token: pending.token, count: plan.entries.length, projects: plan.projects.length,
            path: plan.path, open: plan.entries.filter(e => ctx.get('sessions').get(e.id)).length,
          })
        }
        const expected = pending
        pending = undefined
        if (!expected || expected.token !== token || expected.expires <= Date.now() || expected.signature !== plan.signature) {
          return json(409, { error: 'changed' })
        }
        return await remove(ctx, plan, query, expected.expires)
      } catch (error) {
        ctx.logger.warn(`session-delete: ${String(error)}`)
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
  if (scope === 'session' && !SESSION_ID.test(id)) return json(400, { error: 'invalid' })
  const persistence = ctx.get('sessionPersistence')
  const registry = ctx.get('workspaceRegistry')
  if (!persistence.root || basename(persistence.root) !== 'sessions') return json(503, { error: 'storage' })
  const snapshots = await persistence.list()
  const byId = new Map(snapshots.map(s => [s.header.id, s]))
  if (scope === 'session' && !byId.has(id)) return json(404, { error: 'missing' })
  const workspace = scope === 'workspace' ? registry.get(workspaceId) : undefined
  if (scope === 'workspace' && !workspace) return json(404, { error: 'missing' })
  // Since DSH 0.4.0-alpha.1 a workspace has no `path`; its directory lives in its default environment.
  const path = workspace === undefined ? undefined : registry.environments.mainDirectory(workspace.defaultEnvironmentId)
  const selected = new Set(scope === 'session' ? [id] : workspace.sessionIds.filter(member => byId.has(member)))
  const children = new Map()
  for (const { header } of snapshots) {
    if (header.origin !== 'subagent') continue
    const list = children.get(header.parentSession) ?? []
    list.push(header.id)
    children.set(header.parentSession, list)
  }
  for (const key of selected) for (const child of children.get(key) ?? []) selected.add(child)
  const entries = [...selected].map(key => ({ id: key, snapshot: byId.get(key) }))
  if (preview) {
    const sessions = ctx.get('sessions')
    const open = entries.map(e => sessions.get(e.id)).filter(Boolean)
    if (open.length && sessions.flush) {
      // Include queued JSONL writes in the revision presented for confirmation.
      for (const session of open) await sessions.flush(session)
      return prepare(ctx, query)
    }
  }
  const projects = workspace === undefined ? [] : [workspace]
  const signature = createHash('sha256').update(JSON.stringify([
    scope, scope === 'session' ? id : workspaceId, path,
    projects.map(w => [w.id, registry.environments.mainDirectory(w.defaultEnvironmentId), [...w.sessionIds].sort()]).sort(),
    entries.map(({ id, snapshot: s }) => [
      id, s.header.createdAt, s.revision, s.location?.kind, s.location?.path,
    ]).sort(),
  ])).digest('hex')
  return { entries, projects, signature, path, persistence }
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

async function validateLog(home, snapshot, id) {
  if (!SESSION_ID.test(id) || id.endsWith('.') || snapshot.header.id !== id) throw new Error('Invalid session id')
  if (!snapshot.location) return
  const { kind, path } = snapshot.location
  const directory = dirname(path)
  if (kind !== 'jsonl' || basename(directory) !== id || !samePath(dirname(dirname(directory)), join(home, 'sessions')) ||
      !/^session(?:\.v\d+)?\.jsonl(?:\.zstd)?$/.test(basename(path)) || !await checkPath(home, path)) {
    throw new Error('Unexpected session storage')
  }
  await checkPath(home, directory, true)
}

async function remove(ctx, plan, query, expires) {
  const { entries, persistence } = plan
  const home = dirname(persistence.root)
  if (entries.length && (typeof persistence.acquireLease !== 'function' ||
      entries.some(e => !e.snapshot.location || e.snapshot.revision == null))) {
    return json(409, { error: 'changed' })
  }
  for (const entry of entries) await validateLog(home, entry.snapshot, entry.id)
  if (Date.now() >= expires) return json(409, { error: 'changed' })
  const stillOpen = await closeOpenSessions(ctx, entries)
  if (stillOpen.length) return json(409, { error: 'session-open', open: stillOpen })

  // Cancellation can flush new events. Hold the same writer leases as DSH
  // across the final comparison and removal, including for every descendant.
  const leases = []
  try {
    for (const { id, snapshot } of entries) {
      try {
        await validateLog(home, snapshot, id)
        leases.push(await persistence.acquireLease(id, undefined, dirname(snapshot.location.path)))
      } catch {
        return json(409, { error: 'changed' })
      }
    }
    return await removeLocked(ctx, plan, query, expires)
  } finally {
    for (const lease of leases.reverse()) {
      try { await lease.release() } catch (error) {
        ctx.logger.warn(`session-delete: releasing write lease failed: ${String(error)}`)
      }
    }
  }
}

async function removeLocked(ctx, { entries, persistence, signature }, query, expires) {
  const home = dirname(persistence.root)
  const live = ctx.get('sessions')
  const targets = entries.map(entry => ({ entry, directory: dirname(entry.snapshot.location.path) }))
  const removed = []
  const skipped = []
  const warnings = []
  const attachments = join(home, 'attachments', 'v1')
  const refs = await checkPath(home, attachments) ? await collectReferences(targets, warnings) : new Map()
  const current = await prepare(ctx, query)
  if (Date.now() >= expires || current instanceof Response || current.signature !== signature || entries.some(e => live.get(e.id))) {
    return json(409, { error: 'changed' })
  }
  const { projects } = current
  for (const { entry, directory } of targets.reverse()) {
    try {
      await validateLog(home, entry.snapshot, entry.id)
      if (live.get(entry.id)) throw new Error('Reopened')
      await rm(directory, { recursive: true, maxRetries: 4, retryDelay: 100 })
      removed.push(entry.id)
    } catch {
      skipped.push(entry.id)
    }
  }
  warnings.push(...await cleanup(ctx, home, removed))
  await pruneBuckets(targets, removed)
  try {
    const remaining = await persistence.list()
    await cleanupAttachments(home, attachments, refs, new Set(removed), remaining, warnings)
    if (!skipped.length && projects.length > 0) {
      const registry = ctx.get('workspaceRegistry')
      for (const project of projects) {
        if (project.sessionIds.some(id => !removed.includes(id))) {
          warnings.push('workspace-changed')
        } else {
          try {
            await registry.delete(project.id)
          } catch {
            warnings.push('workspace-delete')
          }
        }
      }
    }
  } catch {
    warnings.push('cleanup-incomplete')
  }
  return json(200, { deleted: removed, skipped, warnings })
}

async function closeOpenSessions(ctx, entries) {
  const live = ctx.get('sessions')
  if (live === undefined) return []
  const agents = ctx.get('agents')
  const open = entries.filter(entry => live.get(entry.id) !== undefined)
  if (open.length === 0) return []

  const unavailable = open.filter(e => !agents?.get(e.id))
  if (unavailable.length) return unavailable.map(e => e.id)
  const subagents = ctx.get('subagents')
  if (subagents !== undefined && typeof subagents.drainDescendants === 'function' && agents !== undefined) {
    const roots = []
    for (const entry of open) {
      const agent = agents.get(entry.id)
      if (agent !== undefined) roots.push(agent)
    }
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
    const agent = agents?.get(entry.id)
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

async function cleanup(ctx, home, removed) {
  const warnings = []
  const registry = ctx.get('workspaceRegistry')
  if (registry !== undefined) {
    for (const workspace of registry.list()) {
      for (const id of removed) {
        try {
          await workspace.detachSession(id)
        } catch {
          warnings.push(`detach:${id}`)
        }
      }
    }
    for (const id of removed) {
      try {
        await registry.unarchiveSession(id)
        await registry.unpinSession(id)
      } catch {
        warnings.push(`state:${id}`)
      }
    }
  }
  for (const id of removed) {
    try {
      const cache = join(home, 'storages', 'session_projcache', 'sessions', id + '.json')
      const table = ctx.get('sessionProjectionCache')?.table
      const exists = await checkPath(home, cache)
      if (table) await table.delete(id)
      else if (exists) await rm(cache)
    } catch {
      warnings.push('cache:' + id)
    }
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
  const done = new Set(removed)
  const buckets = new Set()
  for (const { entry, directory } of targets) {
    if (done.has(entry.id)) buckets.add(dirname(directory))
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
    const location = entry.snapshot.location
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
