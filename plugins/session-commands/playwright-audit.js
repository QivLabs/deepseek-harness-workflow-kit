import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'

const prefix = 'mcp__playwright__browser_'

export function viewportPlan({ width, breakpoint }) {
  for (const n of [width, breakpoint]) {
    if (n !== undefined && (!Number.isInteger(n) || n < 240 || n > 3840)) throw Error('Use an integer between 240 and 3840 CSS pixels.')
  }
  if (width !== undefined) return [width]
  const widths = [320, 360, 768, 1440]
  if (breakpoint !== undefined) widths.push(breakpoint - 1, breakpoint, breakpoint + 1)
  return [...new Set(widths)].sort((a, b) => a - b)
}

export function parseEvaluation(text) {
  const match = text.match(/(?:^|\n)### Result\s*\n([\s\S]*?)(?=\r?\n### |$)/)
  if (!match) throw Error('Playwright evaluation unavailable. Check the active page and MCP result format.')
  return JSON.parse(match[1])
}

function identity() {
  let hash = 2166136261
  const add = text => {
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  }
  add(location.href + performance.timeOrigin)
  const page = hash >>> 0
  add(document.documentElement.outerHTML)
  add([innerWidth, innerHeight, scrollX, scrollY, document.fonts.status].join(','))
  let stable = !document.querySelector('iframe,canvas,video') && !document.getAnimations().length
  for (const sheet of document.styleSheets) {
    try { for (const rule of sheet.cssRules) add(rule.cssText) } catch { stable = false }
  }
  return { page, width: innerWidth, height: innerHeight, revision: hash >>> 0, stable }
}

async function measure(scan, page, identify) {
  const settle = () => new Promise(resolve => setTimeout(resolve, 120))
  await settle()
  if (identify().page !== page || !document.body?.children.length) throw Error('No stable page selected.')
  const normal = scan()
  const root = document.documentElement
  const size = el => parseFloat(getComputedStyle(el).fontSize)
  const labels = Array.from(document.body.querySelectorAll('*')).filter(el =>
    el instanceof HTMLElement && (el.matches('input,textarea,select') ||
      Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent.trim())) &&
    el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden')
  const expected = labels.slice(0, 2000).map(el => [el, size(el) * 2])
  const changes = []
  function set(el, px) {
    const old = el.getAttribute('style')
    el.style.setProperty('font-size', px + 'px', 'important')
    changes.push([el, old, el.getAttribute('style')])
  }
  try {
    const target = 2 * size(root)
    set(root, target)
    const fixed = expected.filter(([el, px]) => size(el) < px - 0.1)
    for (const [el, px] of fixed) set(el, px)
    await settle()
    const doubled = Math.abs(size(root) - target) < 0.1 && labels.length <= expected.length &&
      expected.every(([el, px]) => el.isConnected && size(el) >= px - 0.2)
    const large = scan()
    const flags = result => [...new Set(result.issues.map(i => i.kind))]
    return { width: innerWidth, height: innerHeight, spaLinks: normal.spaLinks, controls: normal.controls,
      normal: flags(normal), large: flags(large), doubled }
  } finally {
    for (const [el, old, applied] of changes.reverse()) {
      if (el.getAttribute('style') !== applied) continue
      if (old === null) el.removeAttribute('style')
      else el.setAttribute('style', old)
    }
  }
}

export async function runAudit(call, script, options, cache) {
  const widths = viewportPlan(options)
  const probe = () => call('evaluate', { function: identity.toString() })
  const original = await probe()
  if (![original.width, original.height].every(n => Number.isInteger(n) && n > 0) || !Number.isInteger(original.page)) {
    throw Error('Invalid Playwright viewport')
  }
  const key = width => [original.page, original.revision, width].join('/')
  const rows = []
  const reusedWidths = []
  let resized = false
  try {
    for (const width of widths) {
      const saved = cache.get(key(width))
      if (!options.force && original.stable && saved) {
        rows.push(saved)
        reusedWidths.push(width)
        continue
      }
      cache.delete(key(width))
      resized = true
      await call('resize', { width, height: width < 600 ? 740 : 1000 })
      const fn = 'async () => (' + measure.toString() + ')(' + script + ',' + original.page + ',' + identity.toString() + ')'
      const row = await call('evaluate', { function: fn })
      if (!Number.isInteger(row?.width) || !Array.isArray(row.normal) || !Array.isArray(row.large) || typeof row.doubled !== 'boolean') {
        throw Error('Incomplete Playwright result')
      }
      rows.push({ requested: width, ...row })
    }
  } finally {
    if (resized) await call('resize', { width: original.width, height: original.height })
  }
  if (original.stable) for (const row of rows) {
    if (!row.doubled || row.normal.length || row.large.length || row.width !== row.requested) continue
    if (cache.size >= 24) cache.delete(cache.keys().next().value)
    cache.set(key(row.requested), row)
  }
  return { page: original.page, reused: !resized, reusedWidths, rows }
}

export function registerAudit(scope, runtime) {
  const { defineTool } = runtime('@deepseek-ai/dsh-tools')
  const { AgentToolRegistry, ToolExecutionPipeline } = runtime('@deepseek-ai/dsh-tools/pipeline')
  const registry = new AgentToolRegistry()
  const caches = new WeakMap()
  let busy = false
  // PTC exposes only run_code as a root entry. Never dispatch undeclared bindings.
  const available = agent => {
    try {
      return Boolean(agent) && ['evaluate', 'resize'].every(action => scope.tools.get(prefix + action, agent))
    } catch (error) {
      if (error.code === 'TOOL_REGISTRY_UNAVAILABLE') return false
      throw error
    }
  }
  const refresh = agent => {
    if (agent) registry.set(agent, available(agent) ? ['check_frontend'] : [])
  }
  scope.on('agent/created', ({ agent }) => { refresh(agent) })
  scope.on('agent/status', ({ agent, status }) => { if (status === 'running') refresh(agent) })
  scope.on('session/event', (session, event) => {
    if (['turn/start', 'turn/end', 'workspace-root/change', 'sandbox/mode', 'plan/mode'].includes(event.type)) caches.delete(session)
    if (['turn/start', 'agent-preset/selected', 'sandbox/mode', 'workspace-root/change', 'plan/mode'].includes(event.type)) {
      refresh(scope.get('agents')?.get(session.id))
    }
  })
  scope.on('kit/restored', session => caches.delete(session))
  scope.on('tools/result', (exec, result) => {
    // On-demand MCP servers publish their tools after an agent loads them.
    if (exec.agent && exec.name.startsWith('mcp__')) refresh(exec.agent)
    if (!result.isError && exec.agent && ['edit', 'write', 'apply_patch', 'bash', 'pwsh'].includes(exec.name)) {
      caches.delete(exec.agent.session)
    }
  })
  registry.register(defineTool({
    name: 'check_frontend',
    description: 'Audit the current authorized Playwright page at 320, 360, 768, 1440 px with normal and 200% text. Call once after UI changes. Use width to retest one case. Does not click links or prove visual fidelity.',
    parameters: {
      breakpoint: { type: 'integer', description: 'Optional menu breakpoint. Includes both adjacent widths.' },
      width: { type: 'integer', description: 'Optional single target width instead of the matrix.' },
      force: { type: 'boolean', description: 'Repeat a passing check after a change outside DSH.' }
    },
    output: { schema: { type: 'string' }, render: (_, text) => [{ type: 'text', text }] },
    async execute(args, exec) {
      const session = exec.agent?.session
      if (!session || !available(exec.agent)) throw Error('Playwright MCP unavailable in this session.')
      if (busy) throw Error('A Playwright layout audit is already running.')
      const pipeline = new ToolExecutionPipeline(scope, {
        get(name, agent, step) {
          const entry = scope.tools.get(name, agent)
          return entry && (!step || step.declares(entry)) ? entry : undefined
        }
      })
      const script = readFileSync(new URL('./navigation-audit.js', import.meta.url), 'utf8')
      if (!caches.has(session)) caches.set(session, new Map())
      const call = async (action, input) => {
        exec.signal.throwIfAborted()
        const ready = await pipeline.prepare({
          name: prefix + action, arguments: input, callId: randomUUID(), rootCallId: exec.rootCallId,
          parent: { token: exec.token, host: exec.host }, agent: exec.agent, signal: exec.signal, toolStep: exec.toolStep
        })
        const outcome = ready.kind === 'dispatch' ? await pipeline.dispatch(ready.exec) : ready
        const result = await pipeline.complete(ready.exec, outcome)
        if (result.isError) throw Error('Playwright ' + action + ' failed or was denied. Check the active browser.')
        if (action === 'evaluate') return parseEvaluation(result.content.find(b => b.type === 'text')?.text ?? '')
      }
      busy = true
      try {
        return JSON.stringify(await runAudit(call, script, args, caches.get(session)))
      } finally { busy = false }
    }
  }))
  scope.tools.include(registry)
}
