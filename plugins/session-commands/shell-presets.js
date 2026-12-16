import { statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

// Avoid resolving executables relative to a project-controlled working directory.
export function findGitBash(env = process.env, platform = process.platform) {
  if (platform !== 'win32') return
  for (const dir of [env.ProgramW6432, env.ProgramFiles, env['ProgramFiles(x86)'],
    env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs')]) {
    if (!dir || !isAbsolute(dir)) continue
    const file = join(dir, 'Git', 'bin', 'bash.exe')
    try { if (statSync(file).isFile()) return file } catch {}
  }
}

export const executable = findGitBash()
export const inject = ['windowsPresets']

export function desktopPreset(preset) {
  if (!['standard', 'ptc', 'cordis'].includes(preset.id)) return preset
  const plugins = preset.plugins.map(row => {
    if (row.id === 'tool-skill' && row.name === '@deepseek-ai/dsh-tool-skill' && row.config?.catalogDescriptionMaxLength === undefined) {
      return { ...row, config: { ...row.config, catalogDescriptionMaxLength: 96 } }
    }
    if (row.id !== 'tool-bash' || row.name !== '@deepseek-ai/dsh-tool-bash') return row
    if (!executable) return row
    if (row.disabled?.__jsExpr !== "process.platform === 'win32'") return row
    return { ...row, disabled: false, isolate: { ...row.isolate, shell: 'git-bash' } }
  })
  return { ...preset, plugins }
}

export function apply(ctx) {
  ctx.provide('agentPresets', {
    register: preset => ctx.windowsPresets.register(desktopPreset(preset))
  })
}
