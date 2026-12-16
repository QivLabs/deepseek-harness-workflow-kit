// Plan Mode is mounted inside each Agent preset. Its service is not visible on
// the host plugin context or on the Agent's parent context, so resolve the
// scoped instance first and keep the direct lookup for smaller compositions.
export function planState(ctx, agent) {
  if (!agent) return
  const scoped = ctx.get('agentPresets')?.serviceFor?.(agent, 'planMode')
  return (scoped ?? agent.ctx?.get?.('planMode') ?? ctx.get('planMode'))?.get?.(agent)
}

export function planRestricted(ctx, agent) {
  const plan = planState(ctx, agent)
  return Boolean(plan?.active || plan?.pending)
}
