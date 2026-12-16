import { registerGuidance } from './guidance.js'
import { registerWorkflow } from './workflow.js'

export const name = 'session-commands'
export const inject = ['commands', 'systemPrompt', 'sessionPersistence']

const CLEAR_DEFINITION_ID = '@local/session-commands/clear'
const AUTOCOMPACT_DEFINITION_ID = '@local/session-commands/autocompact'
const MAX_THRESHOLD_TOKENS = 10_000_000

// dsh-web-app mounts the compactor inside each agent preset and disables the
// host-level copy. Commands invoked here belong to the agent, so resolve that
// scoped service first and keep the root fallback for smaller compositions.
export function compactionFor(ctx, agent) {
  try {
    return ctx.get('agentPresets')?.serviceFor?.(agent, 'compaction') ?? ctx.get('compaction')
  } catch {
    return undefined
  }
}

export function apply(ctx) {
  const thresholds = new Map()
  const pending = new Map()
  const disable = id => {
    thresholds.delete(id)
    pending.get(id)?.abort()
  }
  const { getVerification } = registerGuidance(ctx)
  registerWorkflow(ctx, getVerification)

  ctx.effect(function* () {
    yield ctx.commands.register({
      definitionId: CLEAR_DEFINITION_ID,
      name: 'clear',
      description: 'Start a new empty conversation in the DSH window; the previous conversation stays in history',
      handler: invocation => runClear(ctx, invocation),
    })
    yield ctx.commands.register({
      definitionId: AUTOCOMPACT_DEFINITION_ID,
      name: 'autocompact',
      description: 'Show or set the token threshold for automatic compaction in this session',
      input: { hint: '[tokens | off]' },
      handler: invocation => runAutocompact(ctx, invocation, thresholds, disable),
    })
    yield () => {
      thresholds.clear()
      for (const controller of pending.values()) controller.abort()
    }
    yield ctx.on('session/disposed', session => { disable(session.id) })
    yield ctx.on('agent/status', ({ agent, status }) => {
      if (status !== 'idle') return
      const threshold = thresholds.get(agent.session.id)
      if (threshold === undefined || busy.has(agent) || pending.has(agent.session.id)) return
      queueMicrotask(() => {
        const id = agent.session.id
        if (thresholds.get(id) !== threshold || busy.has(agent) || pending.has(id)) return
        const controller = new AbortController()
        pending.set(id, controller)
        void maybeAutoCompact(ctx, agent, threshold, controller.signal).finally(() => pending.delete(id))
      })
    })
  }, 'session-commands lifecycle')
}

const busy = new WeakSet()

function parseThreshold(rawInput) {
  const text = rawInput.trim().toLowerCase()
  if (text === 'off') return { kind: 'off' }
  if (text === '') return { kind: 'show' }
  const match = /^(\d+(?:\.\d+)?)\s*([km]?)$/u.exec(text)
  if (match === null) return { kind: 'invalid' }
  const value = Number(match[1])
  const multiplier = match[2] === 'k' ? 1000 : match[2] === 'm' ? 1_000_000 : 1
  const tokens = Math.floor(value * multiplier)
  if (!Number.isFinite(tokens) || tokens <= 0 || tokens > MAX_THRESHOLD_TOKENS) {
    return { kind: 'invalid' }
  }
  return { kind: 'set', tokens }
}

function runAutocompact(ctx, invocation, thresholds, disable) {
  if (invocation.signal?.aborted) return { kind: 'error', text: 'Threshold change cancelled.' }
  const parsed = parseThreshold(invocation.rawInput)
  if (parsed.kind === 'invalid') {
    return {
      kind: 'error',
      text: 'Usage: /autocompact [tokens | off] - for example /autocompact 500k',
    }
  }
  const sessionId = invocation.agent.session.id
  if (parsed.kind === 'off') {
    disable(sessionId)
    return { kind: 'success', text: 'Custom threshold disabled. The built-in policy still applies.' }
  }
  if (parsed.kind === 'show') {
    const current = thresholds.get(sessionId)
    if (current !== undefined) {
      return { kind: 'success', text: `Auto-compact threshold for this session: ${current} tokens.` }
    }
    return {
      kind: 'success',
      text: 'No auto-compact threshold set for this session. The built-in pressure policy applies.',
    }
  }
  if (!ctx.get('tokenMeter')?.measure || !compactionFor(ctx, invocation.agent)?.compactNow) {
    return { kind: 'error', text: 'Token measurement and compaction are required.' }
  }
  let measurement
  try { measurement = ctx.get('tokenMeter').measure(invocation.agent.session) } catch {}
  if (!Number.isFinite(measurement?.totalTokens)) return { kind: 'error', text: 'Token measurement unavailable.' }
  thresholds.set(sessionId, parsed.tokens)
  return {
    kind: 'success',
    text: `Auto-compact threshold for this session: ${parsed.tokens} tokens (current context: ~${measurement.totalTokens} tokens).`,
  }
}

async function maybeAutoCompact(ctx, agent, threshold, signal) {
  const compaction = compactionFor(ctx, agent)
  if (!compaction?.compactNow) return
  let measurement
  try {
    measurement = ctx.get('tokenMeter').measure(agent.session)
  } catch {
    return
  }
  if (!Number.isFinite(measurement?.totalTokens) || measurement.totalTokens < threshold || signal.aborted) return
  if (agent.status !== 'idle') return
  busy.add(agent)
  try {
    await compaction.compactNow(agent, signal)
  } catch {
    if (!signal.aborted) ctx.logger.warn('session-commands: automatic compaction failed.')
  } finally {
    busy.delete(agent)
  }
}

async function runClear(ctx, invocation) {
  if (invocation.rawInput.trim().length > 0) {
    return { kind: 'error', text: 'Usage: /clear (no arguments)' }
  }
  if (invocation.signal?.aborted) return { kind: 'error', text: 'Clear cancelled.' }
  // /clear is a Client command: it starts a new blank conversation through the
  // same UI navigation as New Session. This Host handler only covers direct
  // command calls and argument mistakes. It must never invoke the compactor.
  return {
    kind: 'error',
    text: 'Use /clear in the DSH chat window. It starts a fresh conversation without summarizing this one.',
  }
}
