import { registerCheckpoints } from './checkpoints.js'
import { contextCleanup } from './context-history.js'
import { planRestricted } from './plan-mode.js'

const roles = {
  explorer: 'Map relevant files and dependencies. Report paths and evidence. No changes.',
  reviewer: 'Check the proposed change independently. Prioritize concrete regressions with locations. No changes.',
  researcher: 'Check primary documentation, dates and applicability. Return sources. No project edits.',
  tester: 'Run only authorized, relevant isolated checks. Report failures, skips and exit codes. Do not edit source.',
  debugger: 'Locate a reproducible cause and suggest the smallest repair. No changes.',
  'frontend-qa': 'Check authorized UI behavior, keyboard and responsive layouts. Preserve user data. No source edits.',
  implementer: 'Own only the delegated files. Compare the final diff and verify after the last edit.',
  worktree: 'Before editing, use enter_worktree with from HEAD and no name for a new local checkout. Report branch and base. Never merge, push or remove it automatically.'
}
const reads = new Set(['read', 'read_image', 'glob', 'grep', 'list_agents', 'send_message', 'todo_write'])
const delegated = session => session?.header?.origin === 'subagent' || session?.header?.delegationDepth > 0
const addresses = new WeakMap()
const roleOf = (ctx, agent) => {
  if (!delegated(agent?.session)) return
  const { session } = agent
  let address
  try {
    // RC.3 returns a path for nested agents and a session ID for unnamed history.
    address = ctx.get('subagents')?.namesOf(agent)?.self
  } catch {}
  if (!address || address === 'lead' || address === session.id) {
    address = addresses.get(session)
    if (!address) try {
      const id = session.header.parentSession
      const parent = ctx.get('sessions')?.get(id) ?? ctx.get('agents')?.get(id)?.session
      const children = parent && ctx.get('sessionProjections')?.getProjections(parent, ['subagentCatalog']).values.subagentCatalog
      const child = children?.find(item => item.id === session.id)
      if (child) address = child.name ?? 'unnamed'
    } catch {}
  }
  if (!address) return 'unresolved'
  addresses.set(session, address)
  const name = address.split('/').at(-1).replace(/-\d+$/, '')
  if (name.startsWith('kit-') && Object.hasOwn(roles, name.slice(4))) return name.slice(4)
}

export function roleDenial(role, name, isolated, parentLimited = false) {
  if (!role || reads.has(name)) return
  if (role === 'unresolved') return 'Subagent identity unavailable. Return read-only findings.'
  if (parentLimited) return 'Parent permissions unavailable or restricted. Return findings without changes.'
  if (role === 'researcher' && ['web_search', 'web_fetch'].includes(name)) return
  if (role === 'frontend-qa' && ['check_frontend', 'mcp__playwright__load_tools', 'mcp__playwright__browser_snapshot', 'mcp__playwright__browser_take_screenshot'].includes(name)) return
  if (role === 'tester' && ['bash', 'pwsh'].includes(name)) return
  if (role === 'worktree' && name === 'enter_worktree' && !isolated) return
  if (role === 'worktree' && name === 'exit_worktree' && isolated) return
  if ((role === 'implementer' || (role === 'worktree' && isolated)) &&
    ['write', 'edit', 'apply_patch', 'bash', 'pwsh'].includes(name)) return
  return 'Outside the kit-' + role + ' role. Report the limitation to the parent.'
}

const sensitive = /(?:password|api[_ -]?key|token|secret)["']?\s*[:=]|bearer\s+|PRIVATE KEY|\bsk-[\w-]{12,}/i
const safe = text => typeof text === 'string' && !sensitive.test(text) ? text.replace(/\s+/g, ' ').trim().slice(0, 360) : ''
const constraint = /(?<!\p{L})(?:instead|only|never|avoid|preserve|correction|must|do not|don['’]t)(?!\p{L})/iu
const textOf = data => {
  const text = data?.content?.filter?.(p => p.type === 'text').map(p => p.text).join(' ')
  if (!text || sensitive.test(text)) return ''
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > 360 ? flat.slice(0, 220) + ' ... ' + flat.slice(-135) : flat
}
function collectNotes(session, state, seqs) {
  const notes = new Map(state.removed)
  for (const seq of seqs) {
    if (seq < state.floor || notes.has(seq)) continue
    const item = session.eventAt(seq)
    if (item?.type !== 'user/message' || item.data?.source?.kind !== 'user') continue
    const text = textOf(item.data)
    if (!text || [...notes.values()].includes(text)) continue
    notes.set(seq, text)
    // Preserve the goal, prioritize corrections and reserve a slot for the latest request.
    if (notes.size > 6) {
      const middle = [...notes].slice(1, -1)
      notes.delete((middle.find(([, note]) => !constraint.test(note)) ?? middle[0])[0])
    }
  }
  return [...notes]
}
const ok = text => ({ kind: 'success', text })
const fail = text => ({ kind: 'error', text })

// Only summarize user messages the native compactor actually removed. Pending input stays in DSH's inbox.
export function continuity(session, state, verification) {
  if (!state || state.off || delegated(session)) return ''
  const visible = new Set(state.removed?.length ? session.surface?.nodes : [])
  const notes = new Set()
  for (const [seq, text] of state.removed ?? []) if (!visible.has(seq) && text) notes.add(text)
  if (notes.size) {
    notes.delete(state.pin)
    for (const seq of visible) {
      const item = session.eventAt?.(seq)
      if (item?.type === 'user/message') {
        const text = textOf(item.data)
        for (const note of notes) if (text.includes(note)) notes.delete(note)
      }
      if (!notes.size) break
    }
  }
  const lines = []
  if (state.pin) lines.push('User pin: ' + JSON.stringify(state.pin))
  if (notes.size) lines.push('Earlier request excerpts: ' + JSON.stringify([...notes]))
  if (state.compacted) {
    if (state.pending?.length) lines.push('Open tasks at last update: ' + JSON.stringify(state.pending))
    if (state.files?.length) lines.push('Changed paths to recheck: ' + JSON.stringify(state.files))
    if (verification || state.verification) lines.push('Checks: ' + (verification || state.verification))
  }
  return lines.length ? ['Prior context only. Current instructions and evidence take priority. Do not repeat completed actions.', ...lines].join('\n') : ''
}

export function registerWorkflow(ctx, getVerification) {
  const states = new WeakMap(), teams = new WeakSet(), isolated = new WeakMap(), workspaces = new WeakMap()
  const workspaceOf = session => {
    if (!session) return
    if (!workspaces.has(session)) workspaces.set(session, Symbol())
    return workspaces.get(session)
  }
  const stateFor = session => {
    if (!states.has(session)) states.set(session, { floor: session.firstLiveSeq ?? 0 })
    return states.get(session)
  }
  const register = (name, description, hint, handler) => ctx.commands.register({
    definitionId: '@local/session-commands/' + name, name, description, input: { hint }, recordInput: false, handler
  })
  const resetMessage = off => 'Task context cleared. Continuity ' + (off ? 'off.' : 'on.')
  const pinMessage = 'Pinned for this open session.'
  const retire = contextCleanup(ctx, 'local:continuity')
  register('continuity', 'Keep a short task note across context compaction', '[status | pin <note> | reset | off | on]', ({ agent, rawInput, signal }) => {
    const { session } = agent, text = rawInput.trim()
    if (signal?.aborted) return fail('Cancelled.')
    if (delegated(session)) return fail('Use this command in the parent session.')
    if (['reset', 'off', 'on'].includes(text)) {
      try { retire(session) } catch { return fail('Could not clear previous context. Start a new session.') }
      states.set(session, { off: text === 'off', floor: session.seq ?? 0 })
      return ok(resetMessage(text === 'off'))
    }
    const state = stateFor(session)
    if (text.startsWith('pin ') && text.length <= 364 && safe(text.slice(4))) {
      if (state.off) state.floor = session.seq ?? 0
      state.pin = safe(text.slice(4))
      state.off = false
      return ok(pinMessage)
    }
    if (text && text !== 'status') return fail('Use /continuity pin <up to 360 characters without credentials>, reset, off or on.')
    return ok(state.off ? 'Off' : continuity(session, state, getVerification(session)) || 'On. No compacted context yet.')
  })
  function fold(session, event, restoring = false) {
    if (event.type === 'workspace-root/change') {
      isolated.delete(session)
      teams.delete(session)
      workspaces.set(session, Symbol())
      states.set(session, { off: states.get(session)?.off, floor: session.seq ?? 0 })
      return
    }
    if (delegated(session) || states.get(session)?.off) return
    if (event.type === 'todo/write') {
      stateFor(session).pending = event.data.todos?.filter(t => ['pending', 'in_progress'].includes(t.status)).slice(0, 4)
        .map(t => safe(t.content).slice(0, 100)).filter(Boolean)
    } else if (event.type === 'compaction/start') {
      delete stateFor(session).next
    } else if (event.type === 'compaction/summary') {
      const state = stateFor(session)
      const seqs = event.data.shadowedSeqs ?? []
      state.next = seqs.some(seq => seq >= state.floor) ? collectNotes(session, state, seqs) : undefined
      state.compactionId = event.data.compactionId
    } else if (event.type === 'compaction/end') {
      const state = stateFor(session)
      if (!event.data.error && state.next && state.compactionId === event.data.compactionId) {
        state.removed = state.next
        state.compacted = true
        if (!restoring) state.verification = getVerification(session)
      }
      delete state.next
    } else if (event.type === 'turn/end' && states.has(session)) {
      const { pin, floor } = states.get(session)
      states.set(session, { pin, floor })
    }
  }
  ctx.on('kit/restored', session => {
    const state = states.get(session)
    if (state) {
      delete state.files
      delete state.verification
    }
  })
  ctx.on('session/event', (session, event) => fold(session, event))
  ctx.on('agent/created', async ({ agent, signal }) => {
    const { session } = agent
    if (delegated(session) || states.has(session) || !session.firstLiveSeq || !session.readEvents) return
    // Replay native control acknowledgements, never pin contents, inherited history or old tool evidence.
    const start = session.inheritedEventCount ?? 0
    const state = { floor: start }
    const controls = new Set()
    let resume = start
    async function scan(from, visit) {
      for (let seq = from; seq < session.firstLiveSeq; seq += 256) {
        signal?.throwIfAborted()
        const page = await session.readEvents(seq, Math.min(seq + 256, session.firstLiveSeq))
        for (const event of page) visit(event)
      }
    }
    try {
      await scan(start, ({ type, data, seq }) => {
        if (type === 'command/run' && data.name === 'continuity') controls.add(data.commandId)
        if (type === 'workspace-root/change') state.floor = seq + 1
        if (type === 'turn/end') resume = seq + 1
        if (type !== 'command/done' || !controls.delete(data.commandId) || data.kind !== 'success') return
        if ([resetMessage(true), resetMessage(false)].includes(data.text)) {
          state.off = data.text === resetMessage(true)
          state.floor = seq + 1
        } else if (data.text === pinMessage && state.off) {
          state.off = false
          state.floor = seq + 1
        }
      })
      if (states.has(session)) return
      states.set(session, state)
      if (!state.off) await scan(Math.max(resume, state.floor), event => {
        if (states.get(session) === state) fold(session, event, true)
      })
      delete state.next
    } catch {
      if (!states.has(session) || states.get(session) === state) states.set(session, { off: true })
    }
  })
  ctx.systemPrompt.context({
    name: 'local:continuity', order: 512, interpolate: false,
    text: retire.provider(({agent}) => agent ? continuity(agent.session, states.get(agent.session), getVerification(agent.session)) : '')
  })

  const available = (agent, tool) => {
    try { return Boolean(ctx.get('tools')?.get(tool, agent)) } catch { return false }
  }
  register('roles', 'Show or enable optional named team roles', '[on | off | status]', ({ agent, rawInput }) => {
    if (delegated(agent.session)) return fail('Use this command in the parent session.')
    const value = rawInput.trim()
    if (value === 'on') teams.add(agent.session)
    else if (value === 'off') teams.delete(agent.session)
    else if (value && value !== 'status') return fail('Use /roles on, off or status.')
    return ok(['Team hints ' + (teams.has(agent.session) ? 'on' : 'off'),
      'Native worktrees ' + (available(agent, 'enter_worktree') ? 'available' : 'unavailable. Enable Change requests & worktrees in Plugins to use kit-worktree.'),
      ...Object.entries(roles).map(([role, hint]) => 'kit-' + role + ' - ' + hint)].join('\n'))
  })
  const loaders = agent => {
    try { return ctx.get('tools')?.getAll(agent).map(t => t.name).filter(n => /^mcp__[\w-]+__load_tools$/.test(n)) ?? [] }
    catch { return [] }
  }
  register('mcp-tools', 'List native on-demand MCP loaders for this agent', '[status]', ({ agent }) =>
    ok(loaders(agent).join('\n') || 'No native loaders visible. Check server availability and toolLoading in the MCP configuration.'))
  ctx.systemPrompt.context({
    name: 'local:team', order: 513, interpolate: false,
    text({agent}) {
      if (!agent) return ''
      const role = roleOf(ctx, agent)
      if (role) return roles[role] ?? 'Subagent identity unavailable. Return read-only findings.'
      if (!teams.has(agent.session) || delegated(agent.session)) return ''
      const list = Object.keys(roles).filter(r => r !== 'worktree' || available(agent, 'enter_worktree'))
      return 'When authorized and useful, delegate independent tasks with native subagent names kit-' +
        list.join(', kit-') + '. Optional numeric suffix (-2). Use separate new worktrees for concurrent writes or serialize them. Verify results. Respect user limits.'
    }
  })
  ctx.inject(['tools'], scope => {
    const audits = new WeakMap()
    const switching = new WeakSet()
    const guard = exec => {
      const agent = exec.agent, role = roleOf(ctx, agent)
      if (!role || reads.has(exec.name)) return
      const { session } = agent
      let limited = true, location
      try {
        const parent = ctx.get('agents')?.get(session.header.parentSession)
        const policy = ctx.get('sandboxPolicy')
        const { mode, workspaceRoot } = policy.resolve({ session })
        const inherited = parent && policy.resolve({ session: parent.session }).mode
        limited = !['workspace-write', 'danger-full-access'].includes(mode) ||
          !['workspace-write', 'danger-full-access'].includes(inherited) ||
          (inherited !== 'danger-full-access' && mode === 'danger-full-access') ||
          planRestricted(ctx, parent) || planRestricted(ctx, agent)
        if (role === 'worktree') {
          const working = ctx.get('workingDirectory')
          location = working?.get(session)
          if (!location || location !== workspaceRoot || working?.host?.(session)) limited = true
          const checkout = isolated.get(session)
          if (switching.has(session) || (checkout && checkout.workspace !== workspaceOf(parent?.session))) limited = true
        }
      } catch { limited = true }
      if (role === 'worktree' && exec.name === 'enter_worktree' &&
          (exec.arguments?.name !== undefined || exec.arguments?.from !== 'HEAD'))
        return 'Use from HEAD with no name. Existing checkouts are not accepted.'
      if (!limited && role === 'frontend-qa' && exec.parent?.token &&
          audits.get(agent)?.has(exec.parent.token) &&
          ['mcp__playwright__browser_resize', 'mcp__playwright__browser_evaluate'].includes(exec.name)) return
      return roleDenial(role, exec.name, Boolean(location && isolated.get(session)?.path === location), Boolean(limited))
    }
    scope.tools.guard?.(guard)
    // DSH workspace-write can include temporary areas and additional roots. Scope the
    // worktree role's native file mutations to the actual checkout even in those cases.
    for (const kind of ['write', 'edit', 'delete']) {
      scope.on('fs/' + kind + '-intent', async (target, exec, next) => {
        if (roleOf(ctx, exec?.agent) !== 'worktree') return next()
        const { session } = exec.agent
        const root = isolated.get(session)?.path
        const fs = ctx.get('fs')
        if (!root || exec.host || !fs?.contains) throw Error('kit-worktree requires a local checkout.')
        const checkout = await fs.resolve(root, { cwd: root, signal: exec.signal })
        if (guard(exec) || isolated.get(session)?.path !== root || fs.processPath(checkout) !== root || !fs.contains(checkout, target)) {
          throw Error('kit-worktree native file changes must stay inside the new checkout.')
        }
        return next()
      })
    }
    scope.on('tools/execute', async (exec, next) => {
      if (!delegated(exec.agent?.session)) return next()
      // DSH prepares batches before dispatch. Check again if permissions or cwd changed meanwhile.
      const denial = guard(exec)
      if (denial) throw Error(denial)
      if (['enter_worktree', 'exit_worktree'].includes(exec.name) && roleOf(ctx, exec.agent) === 'worktree') {
        const { session } = exec.agent
        switching.add(session)
        try { return await next() }
        finally { switching.delete(session) }
      }
      if (exec.name !== 'check_frontend' || !exec.token || roleOf(ctx, exec.agent) !== 'frontend-qa') return next()
      if (!audits.has(exec.agent)) audits.set(exec.agent, new Set())
      const active = audits.get(exec.agent)
      active.add(exec.token)
      try { return await next() }
      finally { active.delete(exec.token) }
    })
    scope.on('tools/result', (exec, result) => {
      const session = exec.agent?.session
      if (!session || result.isError) return
      if (exec.name === 'enter_worktree') {
        isolated.delete(session)
        if (roleOf(ctx, exec.agent) === 'worktree' && result.value?.created === true && typeof result.value.path === 'string') {
          const owner = ctx.get('agents')?.get(session.header.parentSession)?.session
          if (owner) isolated.set(session, { path: result.value.path, workspace: workspaceOf(owner) })
        }
      }
      if (exec.name === 'exit_worktree') isolated.delete(session)
      if (delegated(session) || states.get(session)?.off) return
      if (!['edit', 'write', 'apply_patch'].includes(exec.name)) return
      const state = stateFor(session)
      const changed = exec.name === 'apply_patch' ? result.value?.operations?.flatMap(op => op.changes || []) ?? [] : [result.value]
      const files = changed.map(c => safe(c?.path?.split(/[\\/]/).at(-1)).slice(0, 80)).filter(Boolean)
      state.files = [...new Set([...(state.files || []), ...files])].slice(-8)
    })
  })
  registerCheckpoints(ctx, register)
}
