import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { registerAudit } from './playwright-audit.js'
import { registerScreenshots } from './screenshots.js'
import { chooseSkill, limitedRequest } from './skill-routing.js'
import { createVerification, technology } from './session-verification.js'
import { planRestricted } from './plan-mode.js'

export { chooseSkill }

const directions = {
  auto: '',
  match: 'Match the supplied reference closely. Ignore generic design defaults. Ask for the image if absent.',
  adapt: 'Adapt the reference. Keep its useful hierarchy and mood, improve layout and usability.',
  free: 'Ignore the visual style of attached images. Use required content and functionality with an original design.'
}

export function designHint(mode) {
  return Object.hasOwn(directions, mode) ? directions[mode] : undefined
}

function inspect(path, content, parse) {
  if (typeof content !== 'string' || content.length > 200000) return 'skipped'
  if (/^(?:<<<<<<< |>>>>>>> )/m.test(content)) return 'conflict marker'
  if (/\.json$/i.test(path) && !/(?:^|[\\/])(?:tsconfig|jsconfig|settings)(?:\.[^\\/]*)?\.json$/i.test(path)) {
    try { JSON.parse(content.replace(/^\uFEFF/, '')) } catch { return 'invalid JSON' }
    return 'syntax'
  }
  if (/\.[cm]?js$/i.test(path) && parse) {
    const options = { ecmaVersion: 'latest', sourceType: /\.cjs$/i.test(path) ? 'script' : 'module' }
    try { parse(content, options) } catch (error) {
      if (/\.js$/i.test(path)) {
        try { parse(content, { ...options, sourceType: 'script' }); return 'syntax' } catch {}
      }
      return 'check JS syntax or dialect at line ' + (error.loc?.line ?? '?')
    }
    return 'syntax'
  }
  return 'skipped'
}

const digest = value => createHash('sha256').update(value).digest('hex')
const requiredCheck = 'Web UI changed. Before finishing, check normal and 200% text with check_frontend on the updated authorized page. Respect user limits. Report any unverified case or blocker.'
const optionalCheck = 'Web UI changed. Report any gaps in normal and 200% text checks, or describe equivalent authorized evidence.'

export function createReview(parse) {
  const verification = createVerification()
  const starts = new Map()
  const files = new Map()
  const browserChecks = new Set()
  const pendingWidths = new Map()
  let ui = '', reminded = false, browserHint = ''
  let previous, repeats = 0, warning = '', overflow = false
  function begin(exec, cwd) {
    if (['pwsh', 'bash'].includes(exec.name) && starts.size < 64 && exec.token !== undefined) {
      starts.set(exec.token, { revision: verification.revision(), cwd })
    }
  }
  function observe(exec, result) {
    const value = result.value
    if (exec.name === 'check_frontend') {
      browserHint = ''
      browserChecks.clear()
      if (result.isError) {
        ui = '200% text unverified. Report the blocker or use an authorized equivalent.'
        return
      }
      let payload
      try { payload = JSON.parse(value) } catch {}
      const { rows, page } = payload ?? {}
      if (!Array.isArray(rows) || rows.some(row => !Array.isArray(row?.normal) || !Array.isArray(row?.large))) {
        ui = '200% text unverified. Incomplete check result.'
        return
      }
      for (const row of rows) {
        const key = [page, row.requested ?? row.width].join('/')
        if (!row.doubled) pendingWidths.set(key, 'incomplete')
        else if (row.large.length || row.normal.length) pendingWidths.set(key, 'flag')
        else pendingWidths.delete(key)
      }
      if (!rows.length || [...pendingWidths.values()].includes('incomplete')) ui = '200% text incomplete. Report the unverified cases.'
      else if (pendingWidths.size) ui = 'Layout flagged. Inspect the reported widths and fix or disclose the issues. Retest affected cases after edits.'
      else ui = 'Layout and 200% text already checked for the reported page and widths. Avoid repeating verified checks.'
      return
    }
    if (exec.name.startsWith('mcp__playwright__browser_') && !exec.parent) {
      browserHint = ''
      if (!/_(evaluate|snapshot|console_messages|network_requests)$/.test(exec.name) || result.isError) {
        browserChecks.clear()
        return
      }
      const key = digest(JSON.stringify([exec.name, exec.arguments, result.content?.map(b => b.text)]))
      if (browserChecks.has(key)) browserHint = 'Repeated Playwright evidence. Reuse the result unless state changed. Group layout checks with check_frontend.'
      if (browserChecks.size >= 24) browserChecks.delete(browserChecks.values().next().value)
      browserChecks.add(key)
      return
    }
    if (['bash', 'pwsh'].includes(exec.name)) {
      browserChecks.clear()
      browserHint = ''
      const command = exec.arguments?.command
      const start = starts.get(exec.token)
      verification.observe(command, result, start?.revision, start?.cwd ?? exec.agent?.session?.header?.cwd,
        value?.cwd ?? exec.arguments?.workdir ?? exec.arguments?.cwd)
      starts.delete(exec.token)
      if (typeof command !== 'string' || value?.kind === 'background') return
      const failed = result.isError || value?.exitCode !== 0
      const signature = digest(JSON.stringify([exec.name, command.trim(), exec.arguments.workdir, value?.exitCode,
        value?.stdout?.text?.slice(-512), value?.stderr?.text?.slice(-512)]))
      repeats = signature === previous ? repeats + 1 : 1
      previous = signature
      warning = value?.timedOut ? 'Shell timeout. Inspect the blocking step, narrow the command and use a bounded timeout.'
        : repeats >= (failed ? 2 : 3) ? 'Repeated shell result. Stop blind retries. Inspect the cause or change one assumption. For polling, wait with a time limit.' : ''
      return
    }
    if (result.isError || !['write', 'edit', 'apply_patch'].includes(exec.name)) return
    browserChecks.clear()
    browserHint = ''
    previous = undefined
    warning = ''
    const changes = exec.name === 'apply_patch' ? value?.operations?.flatMap(op => op.changes ?? []) : [value]
    for (const change of changes ?? []) {
      if (typeof change?.path !== 'string') continue
      verification.edit(change.path)
      if (/\.(?:html?|css|scss|less|sass|jsx|tsx|vue|svelte|astro|twig|hbs|ejs|cshtml|blade\.php)$/i.test(change.path) ||
        (/\.(?:js|ts|php|mjs)$/i.test(change.path) && /\bdocument\.(?:createElement|querySelector|getElementById)|<(?:main|nav|header|footer|body|html)\b/i.test(change.after))) {
        ui = requiredCheck
        pendingWidths.clear()
      }
      const key = digest(change.path)
      if (files.size >= 32 && !files.has(key)) {
        overflow = true
        continue
      }
      const finding = change.after === null ? 'deleted' : inspect(change.path, change.after, parse)
      const label = change.path.split(/[\\/]/).at(-1).replace(/[^a-zA-Z0-9._-]/g, '_').slice(-36)
      files.set(key, ['syntax', 'skipped', 'deleted'].includes(finding) ? finding : label + ' - ' + finding)
    }
  }
  function text(frontend = true) {
    const lines = [warning, !frontend && ui === requiredCheck ? optionalCheck : ui, frontend && browserHint]
    if (files.size) {
      const checks = [...files.values()]
      const issues = checks.filter(c => !['syntax', 'skipped', 'deleted'].includes(c))
      lines.push('Native file edits only. Syntax parsed ' + checks.filter(c => c === 'syntax').length +
        ', skipped ' + checks.filter(c => c === 'skipped').length + (overflow ? ' plus overflow' : '') +
        ', flags ' + issues.length + '. ' + issues.slice(0, 3).join(', '),
      verification.summary().text,
      'Review the final diff. Report verification gaps. Parsing and command exit codes alone cannot prove coverage.')
    }
    return lines.filter(Boolean).join('\n')
  }
  function needsReminder() {
    if (reminded || (ui !== requiredCheck && !verification.summary().pending)) return false
    reminded = true
    return true
  }
  function reminder(frontend = true) {
    if (!needsReminder()) return ''
    const summary = verification.summary()
    return [ui === requiredCheck && (frontend ? requiredCheck : optionalCheck), summary.pending && summary.text,
      'Report gaps or existing equivalent evidence. Respect user limits. Avoid repeating checks.'].filter(Boolean).join('\n')
  }
  return { begin, observe, text, needsReminder, reminder, verification: () => verification.summary().text }
}

// Compare the complete native rendering (including the resource location).
// An old log entry outside the live surface must not prevent a reload after compaction.
function visibleSkill(session, name, text) {
  if (!text || typeof session.eventAt !== 'function') return false
  const nodes = session.surface?.nodes
  try {
    for (let i = (nodes?.length ?? 0) - 1; i >= 0; i--) {
      const row = session.eventAt(nodes[i])
      const data = row?.data
      let message
      if (row?.type === 'user/message' && data?.source?.kind === 'skill-invocation' &&
          data.source.name === name) message = data
      if (row?.type === 'tool/result' && data?.message?.source?.kind === 'tool' &&
          !data.message.isError) message = data.message
      const blocks = message?.content
      if (blocks?.length === 1 && blocks[0]?.type === 'text' && blocks[0].text === text) return true
    }
  } catch { /* An incomplete replay should load the instructions normally. */ }
  return false
}
const delegated = session => session.header?.origin === 'subagent' || session.header?.delegationDepth > 0

function restricted(ctx, session, agent) {
  if (delegated(session)) return true
  try {
    agent ??= ctx.get('agents')?.get(session.id)
    if (planRestricted(ctx, agent ?? { session })) return true
    const policy = ctx.get('sandboxPolicy')
    return !['workspace-write', 'danger-full-access'].includes(policy?.resolve({ session }).mode)
  } catch { return true }
}

export function registerGuidance(ctx, runtime = process.resourcesPath && createRequire(join(process.resourcesPath, 'app.asar/dsh/package.json'))) {
  const modes = new WeakMap()
  const reviews = new WeakMap()
  const projects = new WeakMap()
  const limited = new WeakSet()
  const reminded = new WeakSet()
  ctx.on('kit/restored', session => {
    reviews.delete(session)
    projects.delete(session)
  })
  const blocked = (session, agent) => limited.has(session) || restricted(ctx, session, agent)
  function hasFrontend(agent) {
    try { return Boolean(ctx.get('tools')?.get('check_frontend', agent)) } catch { return false }
  }
  const root = ctx.get('sessionPersistence')?.root
  const home = root && isAbsolute(root) && basename(root) === 'sessions' ? dirname(root) : undefined
  const trusted = home ? [join(home, 'skills'), resolve(home, '../.agents/skills')] : []
  function review(session) {
    if (!reviews.has(session)) reviews.set(session, createReview(parse))
    return reviews.get(session)
  }
  let parse
  ctx.effect(function* () {
    yield ctx.commands.register({
      definitionId: '@local/session-commands/design',
      name: 'design',
      description: 'Choose how closely UI work follows a reference in this session.',
      input: { hint: '[auto | match | adapt | free]' },
      recordInput: false,
      handler({ agent, rawInput, signal }) {
        if (signal?.aborted) return { kind: 'error', text: 'Design command cancelled.' }
        const mode = rawInput.trim().toLowerCase()
        if (mode && designHint(mode) === undefined) return { kind: 'error', text: 'Use /design auto, match, adapt or free.' }
        if (mode) modes.set(agent.session, mode)
        const current = modes.get(agent.session) ?? 'auto'
        return { kind: 'success', text: 'Design ' + current + '. ' + (designHint(current) || 'Follow the brief and supplied reference.') }
      }
    })
  }, 'design command')

  ctx.systemPrompt.context({
    name: 'local:guidance', order: 510, interpolate: false,
    text({ agent }) {
      if (!agent) return ''
      const session = agent.session
      const mode = designHint(modes.get(session) ?? 'auto')
      // A read-only or analysis-only request suppresses verification prompts,
      // not the user's chosen design direction for the requested UI work.
      if (blocked(session, agent)) return mode ? 'Web UI only. Current user instructions take priority. ' + mode : ''
      const pressure = ctx.get('tokenMeter')?.contextPressure?.(session)
      return [mode && 'Web UI only. Current user instructions take priority. ' + mode,
        reviews.get(session)?.text(hasFrontend(agent)),
        pressure?.contextWindow > 0 && pressure.pressureTokens >= pressure.contextWindow * 0.7 &&
          'Context above 70%. Keep the goal, constraints, changed paths and pending checks. Read only missing lines and avoid duplicate outputs.'].filter(Boolean).join('\n')
    }
  })
  ctx.inject(['tools'], scope => {
    if (runtime) registerAudit(scope, runtime)
    registerScreenshots(scope)
    scope.on('agent/turn-stopping', ({ agent, signal }) => {
      if (!runtime || signal.aborted || blocked(agent.session, agent) || reminded.has(agent.session)) return
      const reminder = reviews.get(agent.session)?.reminder(hasFrontend(agent))
      if (!reminder) return
      const { createUserMessage } = runtime('@deepseek-ai/dsh-llm')
      reminded.add(agent.session)
      agent.inject(createUserMessage({
        content: [{ type: 'text', text: reminder }],
        source: { kind: 'local-session-verification' }
      }))
    })
    try { parse = runtime?.('acorn')?.parse } catch {}
    scope.on('session/event', (session, event) => {
      if (event.type === 'workspace-root/change') {
        reviews.delete(session)
        projects.delete(session)
        modes.delete(session)
      }
      if (event.type === 'sandbox/mode' || event.type === 'plan/mode') reviews.delete(session)
      if (event.type === 'turn/start') {
        reviews.delete(session)
        limited.delete(session)
      }
      if (event.type === 'user/message' && event.data.source?.kind === 'user') {
        reminded.delete(session)
        const text = Array.isArray(event.data.content) && event.data.content.filter(b => b.type === 'text').map(b => b.text).join(' ')
        if (limitedRequest(text)) limited.add(session)
      }
    })
    scope.on('tools/execute', async (exec, next) => {
      const session = exec.agent?.session
      if (session && !blocked(session, exec.agent) && ['bash', 'pwsh'].includes(exec.name)) {
        const working = scope.get('workingDirectory')
        review(session).begin(exec, working?.get?.(session))
      }
      // Always run the host's current lookup, permissions and error handling first.
      const result = await next()
      if (exec.name !== 'skill' || exec.parent || !session || delegated(session) ||
          result?.isError || typeof result?.value?.content !== 'string' ||
          result.value.content.length < 200 || result.value.name !== exec.arguments?.name) return result
      const blocks = result.content
      if (blocks?.length !== 1 || blocks[0]?.type !== 'text' ||
          !visibleSkill(session, result.value.name, blocks[0].text)) return result
      return { ...result, value: { ...result.value, content:
        'These exact instructions are already in the active conversation. Reuse the earlier skill content.' } }
    })
    scope.on('tools/result', (exec, result) => {
      const session = exec.agent?.session
      if (!session || blocked(session, exec.agent)) return
      if (!result.isError && ['read', 'write', 'edit'].includes(exec.name)) {
        const stack = technology(result.value?.path ?? exec.arguments?.path)
        if (stack) {
          if (!projects.has(session)) projects.set(session, new Set())
          projects.get(session).add(stack)
        }
      }
      review(session).observe(exec, result)
    })
    scope.on('agent/pre-step', async ({ agent, messages, signal }, next) => {
      const decision = await next()
      if (decision.kind !== 'enter' || !messages.length || signal.aborted) return decision
      const session = agent.session
      const input = messages.filter(m => m.source?.kind === 'user').at(-1)
      if (!input || delegated(session)) return decision
      const text = input.content.filter(b => b.type === 'text').map(b => b.text).join(' ')
      const restrictedInput = limitedRequest(text)
      if (restrictedInput) limited.add(session)
      if (!runtime || !trusted.length || restricted(ctx, session, agent) ||
          (!restrictedInput && limited.has(session))) return decision
      const name = chooseSkill(text, projects.get(session))
      if (!name || decision.messages.some(m => m.source?.kind === 'skill-invocation')) return decision
      try {
        const skills = scope.get('skills')
        if (!skills || !session.header?.cwd || !scope.tools.get('skill', agent)) return decision
        const working = scope.get('workingDirectory')
        if (working?.host?.(session)) return decision
        const lookup = { cwd: working ? await working.ensure(agent, signal) : session.header.cwd, signal, scope: agent }
        const matches = (await skills.list(lookup)).filter(s => s.name === name)
        if (matches.length !== 1) return decision
        const summary = matches[0]
        if (!summary?.invocation?.modelInvocable) return decision
        const skill = await skills.get(name, lookup)
        if (!skill?.invocation?.modelInvocable || skill.name !== name || typeof skill.content !== 'string' ||
            !skill.content.trim() || skill.content.length > 6500) return decision
        if (!trusted.some(dir => join(dir, name) === skill.resourceBase?.path && join(dir, name, 'SKILL.md') === skill.path)) return decision
        signal.throwIfAborted()
        if (restricted(ctx, session, agent) || (!restrictedInput && limited.has(session)) || working?.host?.(session) ||
            (working?.get && working.get(session) !== lookup.cwd) || !scope.tools.get('skill', agent)) return decision
        const { renderSkillContent } = runtime('@deepseek-ai/dsh-skill')
        const { createUserMessage } = runtime('@deepseek-ai/dsh-llm')
        const rendered = renderSkillContent(skill)
        if (visibleSkill(session, name, rendered)) return decision
        const message = createUserMessage({
          content: [{ type: 'text', text: rendered }],
          source: { kind: 'skill-invocation', name, form: 'instructions' }
        })
        return { ...decision, messages: [...decision.messages, message] }
      } catch {
        signal.throwIfAborted()
        return decision
      }
    })
  })
  return { getVerification: session => blocked(session) ? '' : reviews.get(session)?.verification() ?? '' }
}
