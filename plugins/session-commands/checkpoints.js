import { createHash, randomBytes } from 'node:crypto'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { lstat, realpath } from 'node:fs/promises'
import { planRestricted } from './plan-mode.js'

const limit = 256 * 1024
const maxFiles = 24
const ttl = 120000
const ok = text => ({ kind: 'success', text })
const fail = text => ({ kind: 'error', text })
// The native diff basis decodes UTF-8 without its BOM and normalizes CRLF. Keep the original bytes separately.
const digest = text => text === null ? null : createHash('sha256').update(text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n')).digest('hex')
const detail = row => JSON.stringify(row.label) + ' - ' +
  (row.before === null ? 'delete newly created file' : row.after === null ? 'recreate deleted file with default permissions' : 'restore previous content') +
  ' (' + row.lines + ' lines now, ' + (row.before === null ? 0 : row.before.toString().split('\n').length) + ' before)'
const nonce = () => randomBytes(16).toString('hex')
const describe = row => ({
  id: row.id, label: row.label, detail: detail(row).slice(JSON.stringify(row.label).length + 3),
  operation: row.before === null ? 'delete' : row.after === null ? 'create' : 'restore',
})
function omit(state, reason) {
  state.skipped++
  state.reasons[reason] = (state.reasons[reason] ?? 0) + 1
}
const eligible = name => ['write', 'edit', 'apply_patch'].includes(name)
const skip = /(^|[\\/])(?:\.git|\.dsh|\.ssh|\.aws|\.gnupg|\.env(?:\..*)?|\.npmrc|\.netrc|\.?credentials(?:\..*)?|[^/\\]+\.(?:pem|pfx|key))([\\/]|$)/i

function policyFor(ctx, agent, state) {
  const { session } = agent
  if (session.header?.origin === 'subagent' || session.header?.delegationDepth > 0 ||
      ctx.get('workingDirectory')?.host?.(session)) return
  if (planRestricted(ctx, agent)) return
  const policy = ctx.get('sandboxPolicy')?.resolve({ session })
  const fs = ctx.get('fs')
  if (!policy || !['workspace-write', 'danger-full-access'].includes(policy.mode) ||
      !isAbsolute(policy.workspaceRoot || '') || !fs?.sandboxMode || !fs.writeBytes || !fs.deleteFile) return
  const workspaceRoot = resolve(policy.workspaceRoot)
  if (state && (policy.mode !== state.mode || workspaceRoot !== state.root)) return
  return { mode: policy.mode, workspaceRoot, sessionId: session.id }
}

async function parentIdentity(parent) {
  // An absent file has no version guard for its parent. A directory can be moved
  // away and another one installed at the same path between delete and restore.
  const info = await lstat(parent, { bigint: true }).catch(e => { if (e.code !== 'ENOENT') throw e })
  if (!info) return null
  if (!info.isDirectory() || relative(await realpath(parent), parent)) throw Error('parent')
  return [info.dev, info.ino, info.birthtimeNs].join(':')
}

async function snapshot(fs, root, path, signal) {
  if (!isAbsolute(path)) throw Error('path')
  const label = relative(root, path)
  if (!label || isAbsolute(label) || label.startsWith('..' + sep) || label === '..' || skip.test(label) || /[:\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(label)) throw Error('scope')
  if (relative(await realpath(root), root)) throw Error('root')
  const parent = await parentIdentity(resolve(path, '..'))
  const info = await lstat(path).catch(e => { if (e.code !== 'ENOENT') throw e })
  if (info?.size > limit) throw Error('size')
  if (info && (!info.isFile() || info.nlink !== 1 || info.size > limit)) throw Error('type')
  const target = await fs.resolve(path, { cwd: root, signal })
  if (relative(fs.processPath(target), path)) throw Error('link')
  const entry = await fs.stat(target, signal)
  if (!entry && !info) return { target, label, parent, bytes: null, version: null, hash: null }
  if (!info || !parent || entry?.type !== 'file' || !entry.version) throw Error('changed')
  const bytes = Buffer.from(await fs.readBytes(target, signal, limit))
  const text = bytes.toString('utf8')
  if (bytes.length > limit || bytes.includes(0) || !bytes.equals(Buffer.from(text)) ||
      (await fs.stat(target, signal))?.version !== entry.version) throw Error('unsafe')
  return { target, label, parent, bytes, version: entry.version, hash: digest(text) }
}

export function registerCheckpoints(ctx, register) {
  const sessions = new WeakMap()
  const lifetime = new AbortController()
  ctx.effect?.(() => () => lifetime.abort(), 'checkpoint teardown')
  const cancel = state => {
    if (!state) return
    state.preview = null
    state.busy?.abort()
  }
  const clear = session => {
    cancel(sessions.get(session))
    sessions.delete(session)
  }
  ctx.on('session/disposed', clear)
  ctx.on('session/event', (session, event) => {
    const state = sessions.get(session)
    if (!state) return
    if (event.type === 'workspace-root/change' || event.type === 'sandbox/mode') clear(session)
    if (event.type === 'turn/start' || event.type === 'plan/mode') cancel(state)
    if (event.type === 'turn/end') {
      state.pending = new WeakMap()
      state.pendingCount = 0
    }
  })
  register('checkpoint', 'Start a temporary checkpoint for local native text edits', '[start | reset | off | status]', ({ agent, rawInput }) => {
    const { session } = agent, op = rawInput.trim() || 'start'
    const state = sessions.get(session)
    if (state?.busy) return fail('Restore in progress.')
    if (op === 'off') { clear(session); return ok('Checkpoint discarded.') }
    if (op === 'status') return ok(state ? 'Tracking ' + state.rows.size + ' file(s).' : 'Off')
    if (!['start', 'reset'].includes(op)) return fail('Use /checkpoint [start | status | reset | off].')
    if (state && op === 'start') return fail('Already tracking. Use /changes or /checkpoint reset.')
    let policy
    try { policy = policyFor(ctx, agent) } catch { return fail('Unable to verify the workspace policy.') }
    if (!policy || agent.status !== 'idle') return fail('Requires an idle writable local session with DSH sandbox storage outside plan mode.')
    sessions.set(session, { root: policy.workspaceRoot, mode: policy.mode, rows: new Map(),
      pending: new WeakMap(), pendingCount: 0, conflicts: new Set(), next: 1, skipped: 0, reasons: {}, list: null })
    return ok('Tracking future local write, edit and patch text changes in memory. Shell, external and subagent edits are excluded. Use /changes.')
  })
  for (const kind of ['write', 'edit', 'delete']) {
    ctx.on('fs/' + kind + '-intent', async (target, exec, next) => {
      const session = exec?.agent?.session, state = sessions.get(session)
      const intent = await next()
      if (!state || state !== sessions.get(session) || !eligible(exec.name) || exec.host !== undefined || state.busy) return intent
      try {
        const fs = ctx.get('fs'), path = fs.processPath(target)
        if (relative(path, target.displayPath) || !policyFor(ctx, exec.agent, state) ||
            state.conflicts.has(path) || (state.rows.size >= maxFiles && !state.rows.has(path))) {
          omit(state, state.rows.size >= maxFiles ? 'capacity' : 'scope')
          return intent
        }
        let batch = state.pending.get(exec)
        if (batch?.has(path)) return intent
        // Reserve before awaiting I/O so parallel calls share one bounded allowance.
        if (state.pendingCount >= maxFiles) { omit(state, 'capacity'); return intent }
        if (!batch) state.pending.set(exec, batch = new Map())
        state.pendingCount++
        try {
          batch.set(path, await snapshot(fs, state.root, path, exec.signal))
        } catch (error) {
          if (batch === state.pending.get(exec)) state.pendingCount--
          omit(state, error.message === 'size' ? 'size' : 'unsafe')
        }
      } catch { omit(state, 'unsafe') }
      return intent
    }, { prepend: true })
  }
  ctx.on('fs/observed', (target, observation, exec) => {
    const batch = sessions.get(exec?.agent?.session)?.pending.get(exec)
    if (!batch) return
    const basis = batch.get(ctx.get('fs')?.processPath(target))
    if (basis) basis.observed = observation.kind === 'absent' ? null : observation.version
  })
  ctx.on('tools/result', (exec, result) => {
    const session = exec.agent?.session, state = sessions.get(session), batch = state?.pending.get(exec)
    if (!state || !batch) return
    state.pending.delete(exec)
    state.pendingCount -= batch.size
    state.preview = state.list = null
    const changes = exec.name === 'apply_patch' ? result.value?.operations?.flatMap(op => op.changes || []) || [] : [result.value]
    // A patch can change one file more than once; its changes are transitions from the first snapshot, not separate conflicts.
    const staged = new Map(), rejected = new Set()
    const reject = (path, reason = 'conflict') => {
      rejected.add(path)
      staged.delete(path)
      state.rows.delete(path)
      if (state.conflicts.size < 128) state.conflicts.add(path)
      omit(state, reason)
    }
    for (const change of changes) {
      const path = change?.path, basis = batch.get(path)
      if (!basis || rejected.has(path) || state.conflicts.has(path)) continue
      let entry = staged.get(path)
      if (!entry) {
        const prior = state.rows.get(path)
        if (result.isError || basis.observed === undefined ||
          (prior && (prior.after !== basis.hash || prior.version !== basis.version ||
            (prior.parent !== null && prior.parent !== basis.parent)))) {
          reject(path)
          continue
        }
        entry = { basis, prior, before: prior ? prior.before : basis.bytes, hash: basis.hash }
        staged.set(path, entry)
      }
      if ((change.before === null) !== (entry.hash === null) ||
        (change.before !== null && (typeof change.before !== 'string' || digest(change.before) !== entry.hash)) ||
        (change.after !== null && (typeof change.after !== 'string' || Buffer.byteLength(change.after) > limit))) {
        reject(path, typeof change.after === 'string' && Buffer.byteLength(change.after) > limit ? 'size' : 'conflict')
        continue
      }
      entry.hash = digest(change.after)
      entry.after = change.after
    }
    for (const [path, entry] of staged) {
      if ((entry.hash === null) !== (entry.basis.observed === null)) reject(path)
    }
    for (const [path, entry] of staged) {
      if (rejected.has(path)) continue
      if (!entry.prior && state.rows.size >= maxFiles) { omit(state, 'capacity'); continue }
      if (entry.before === null && entry.hash === null) { state.rows.delete(path); continue }
      state.rows.set(path, { id: entry.prior?.id ?? state.next++, path, label: entry.basis.label, parent: entry.basis.parent,
        before: entry.before, after: entry.hash, version: entry.basis.observed, lines: entry.after?.split('\n').length ?? 0 })
    }
  })
  register('changes', 'Show tracked undo candidates', '[status]', ({ agent, rawInput }) => {
    const state = sessions.get(agent.session)
    // The ticket belongs to this session, checkpoint and immutable row generation.
    if (rawInput?.trim() === 'ui') {
      if (!state) return ok(JSON.stringify({ active: false }))
      if (state.busy) return fail('Restore in progress.')
      state.preview = null
      state.list = { ticket: nonce(), expires: Date.now() + ttl }
      return ok(JSON.stringify({ active: true, ...state.list, rows: [...state.rows.values()].map(describe),
        skipped: state.skipped, reasons: state.reasons }))
    }
    return state ? ok(['Use /undo <number> for a preview. Skipped/conflicting observations: ' + state.skipped,
      ...[...state.rows.values()].map(row => row.id + '. ' + detail(row))].join('\n')) : fail('Start /checkpoint before making edits.')
  })
  async function review({ agent, rawInput, signal }, apply) {
    const { session } = agent, state = sessions.get(session)
    if (apply && rawInput.startsWith('cancel ') && state?.preview?.token !== rawInput.slice(7)) {
      return fail('This preview is no longer active.')
    }
    if (apply && (rawInput.trim() === 'cancel' || rawInput.startsWith('cancel '))) {
      if (!state?.busy && !state?.preview) return fail('No restore pending.')
      cancel(state)
      return ok(state.busy ? 'Cancellation requested. Check the file if the write had already finished.' : 'Preview cancelled.')
    }
    if (!state || state.busy || agent.status !== 'idle') return fail('Requires an idle session with a checkpoint.')
    const preview = state.preview
    state.preview = null
    if (apply && (!preview || preview.token !== rawInput.trim() || preview.expires <= Date.now())) return fail('Preview missing or expired. Use /undo <number>.')
    const selected = !apply && /^(\d+) ([0-9a-f]{32})$/.exec(rawInput.trim())
    const validList = () => !selected || (state.list?.ticket === selected[2] && state.list.expires > Date.now())
    if (!validList()) return fail('Selection expired or changed. Reload Changes.')
    const row = [...state.rows.values()].find(r => apply ? r === preview.row : String(r.id) === (selected ? selected[1] : rawInput.trim()))
    if (!row) return fail('Select one tracked number from /changes.')
    state.busy = new AbortController()
    try {
      signal = AbortSignal.any([signal, state.busy.signal, lifetime.signal])
      signal.throwIfAborted()
      const fs = ctx.get('fs')
      if (!policyFor(ctx, agent, state)) return fail('Workspace or permission changed.')
      const current = await snapshot(fs, state.root, row.path, signal)
      if (current.hash !== row.after || current.version !== row.version ||
          (row.parent !== null && row.parent !== current.parent)) return fail('File or directory changed outside this checkpoint. No restore.')
      const policy = policyFor(ctx, agent, state)
      signal.throwIfAborted()
      if (!policy || !validList() || sessions.get(session) !== state || (apply && preview.expires <= Date.now()) ||
          state.rows.get(row.path) !== row || agent.status !== 'idle') return fail('Checkpoint changed. No restore.')
      if (!apply) {
        const token = randomBytes(10).toString('hex')
        const expires = Date.now() + ttl
        const ticket = selected && selected[2]
        state.preview = { row, token: ticket ? token + ' ' + ticket + ' ' + row.id : token, expires }
        if (ticket) return ok(JSON.stringify({ ...describe(row), ticket, token, expires }))
        return ok(detail(row) + '\nConfirm this one file within 120 s using /restore ' + token + ' or discard the preview with /restore cancel.')
      }
      const expected = current.version === null ? { kind: 'createIfAbsent' } : { kind: 'replaceIfVersion', version: current.version }
      // Even full-access sessions receive only workspace-write for this operation.
      policy.mode = 'workspace-write'
      if (row.before === null) await fs.deleteFile(current.target, expected, signal, policy)
      else await fs.writeBytes(current.target, row.before, expected, signal, policy)
      state.list = null
      state.rows.delete(row.path)
      try { ctx.emit?.('kit/restored', session) } catch { ctx.logger?.warn('Restore completed but notification failed.') }
      return ok('Restored ' + JSON.stringify(row.label) + '. Re-read the file and rerun relevant checks.')
    } catch { return fail('Restore unavailable or file changed. Inspect the file before retrying.') }
    finally { state.busy = null }
  }
  register('undo', 'Preview one tracked file without writing it', '<number>', args => review(args, false))
  register('restore', 'Apply or cancel a single verified preview', '<confirmation | cancel>', args => review(args, true))
}
