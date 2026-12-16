import { createRequire } from 'node:module'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { executable } from './shell-presets.js'

const runtime = createRequire(join(process.resourcesPath, 'app.asar', 'dsh', 'package.json'))
const { SandboxPwshExecutor } = await import(pathToFileURL(runtime.resolve('@deepseek-ai/dsh-pwsh-sandbox')).href)

export default class GitBashExecutor extends SandboxPwshExecutor {
  static inject = [...SandboxPwshExecutor.inject, 'agents', 'tools']

  constructor(ctx, config) {
    super(ctx, config)
    ctx.inject(['agentPresets'], scope => {
      scope.provide('windowsPresets', { register: preset => scope.agentPresets.register(preset) })
    })
    const masks = new Map()
    const select = agent => {
      if (!executable) return
      const mode = ctx.sandboxPolicy.resolve({ session: agent.session }).mode
      const preset = ctx.get('agentPresets')?.composedPreset(agent.ctx) ?? agent.session.header?.agentPreset
      const supported = ['standard', 'ptc', 'cordis'].includes(preset)
      const local = !ctx.get('workingDirectory')?.host?.(agent.session)
      const useBash = supported && local && mode === 'danger-full-access' && existsSync(executable)
      const deny = supported ? (useBash ? 'pwsh' : 'bash') : undefined
      const previous = masks.get(agent)
      if (previous?.deny === deny) return
      previous?.release()
      masks.delete(agent)
      // The PTC root exposes only run_code. Its shell bindings still use inherited registrations.
      if (!deny || (useBash && !ctx.tools.registered('bash', agent))) return
      if (ctx.tools.registered(deny, agent)) {
        const release = agent.ctx.get('tools').restrict({ deny: [deny] })
        masks.set(agent, { deny, release })
      }
    }
    ctx.on('agent/created', ({ agent }) => { select(agent) })
    ctx.on('agent/status', ({ agent, status }) => {
      if (status === 'running') select(agent)
    })
    ctx.on('session/event', (session, event) => {
      if (!['sandbox/mode', 'agent-preset/selected', 'workspace-root/change'].includes(event.type)) return
      const agent = ctx.agents.get(session.id)
      if (agent) select(agent)
    })
    ctx.on('agent/disposed', ({ agent }) => { masks.delete(agent) })
    ctx.effect(() => () => {
      for (const mask of masks.values()) mask.release()
      masks.clear()
    }, 'git-bash: tool visibility')
  }

  resolve(request) {
    const spec = super.resolve(request)
    if (!executable || spec.sandboxPolicy.mode !== 'danger-full-access') {
      throw new Error('Git Bash cannot initialize in the Windows restricted token. Use pwsh directly in this session.')
    }
    const script = request.command.replace(/\r\n/g, '\n')
    return { ...spec, stdin: Buffer.from(script + '\nexit $?\n', 'utf8') }
  }

  argv() {
    return [executable, '--noprofile', '--norc', '-s']
  }
}
