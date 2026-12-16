import { randomUUID } from 'node:crypto'

// Each bundle can be installed alone. Keep both copies of this adapter identical.
export function contextCleanup(ctx, name) {
  const pending = new WeakSet()

  // rc.3 refreshes contributions synchronously just before request assembly.
  // When either contribution changes, DSH will publish the whole snapshot again.
  const rendered = new WeakMap()
  const kit = new Set(['local:session-memory', 'local:continuity'])
  function retire(session, refresh = false) {
    pending.add(session)
    const changes = []
    for (const seq of session.surface?.nodes ?? []) {
      const event = session.eventAt(seq)
      if (event?.type !== 'user/message' || event.data.source?.kind !== 'runtime-context') continue
      const { sections } = event.data.source
      if (!Array.isArray(sections) || !sections.some(section => refresh ? kit.has(section.name) : section.name === name)) continue
      const kept = sections.filter(section => refresh ? !kit.has(section.name) : section.name !== name)
      const body = kept.map(section => section.text).join('\n\n').replace(/<\/system-reminder\s*>/gi, tag => '<\\' + tag.slice(1))
      const text = '<system-reminder>\n' + (body || 'Earlier session context cleared.') + '\n</system-reminder>'
      // Replace just this runtime reminder on the model surface. DSH keeps
      // the original event in the append-only log for replay and inspection.
      changes.push(['user/message', {
        id: randomUUID(), role: 'user', content: [{ type: 'text', text }],
        source: { kind: 'runtime-context', form: 'snapshot', sections: kept },
      }, { surfaceOp: { op: 'replace', startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] }])
    }
    if (changes.length) session.append(changes)
    pending.delete(session)
  }

  ctx.on?.('session/event', (session, event) => {
    if (event.type !== 'workspace-root/change') return
    // SessionStore forbids reentrant appends during event publication.
    pending.add(session)
    queueMicrotask(() => {
      if (!pending.has(session)) return
      try { retire(session) } catch { /* Retry before dispatch or block the call. */ }
    })
  })
  ctx.on?.('agent/created', ({ agent }) => {
    if (agent.session.firstLiveSeq) pending.add(agent.session)
  })
  ctx.on?.('agent/request', ({ agent }, next) => {
    if (pending.has(agent.session)) retire(agent.session)
    return next()
  })
  retire.provider = render => input => {
    const text = render(input)
    const session = input.agent?.session
    if (!session) return text
    if (rendered.has(session) && rendered.get(session) !== text) retire(session, true)
    rendered.set(session, text)
    return text
  }
  return retire
}
