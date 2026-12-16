import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync, realpathSync, unlinkSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative } from 'node:path'
import { planRestricted } from './plan-mode.js'

const capture = 'mcp__playwright__browser_take_screenshot'
const temp = /^\.qa\/[a-z0-9][a-z0-9._-]{0,130}\.(?:png|jpe?g|webp)$/i
const generated = /^\.playwright-mcp\/page-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z\.(?:png|jpe?g|webp)$/i
const normalize = path => path.replaceAll('\\', '/')
const stat = path => lstatSync(path, { throwIfNoEntry: false, bigint: true })

function checkedDir(desktop, folder) {
  const dir = join(desktop, folder)
  for (const path of [desktop, dir]) {
    const info = stat(path)
    if (!info) return false
    if (!info.isDirectory() || info.isSymbolicLink() || relative(realpathSync(path), path)) throw Error('Linked screenshot directory')
  }
  return true
}

function signature(desktop, file) {
  if (!temp.test(file) && !generated.test(file)) return
  if (!checkedDir(desktop, dirname(file))) return
  const path = join(desktop, file)
  const info = stat(path)
  if (!info?.isFile() || info.nlink !== 1n || info.size === 0n || info.size > 32000000n) return
  const bytes = readFileSync(path)
  const image = bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ||
    bytes.subarray(0, 3).toString('hex') === 'ffd8ff' ||
    (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')
  if (!image) return
  return [info.dev, info.ino, info.birthtimeNs, info.mtimeNs, info.ctimeNs, info.size,
    createHash('sha256').update(bytes).digest('hex')].join('/')
}

export function registerScreenshots(scope) {
  const root = scope.get('sessionPersistence')?.root
  if (!root || basename(root) !== 'sessions') return
  // A relative MCP screenshot URL is ambiguous outside the active DSH profile.
  const desktop = scope.get('profileContext')?.dir
  if (!desktop || !isAbsolute(desktop) || relative(join(dirname(root), 'profiles'), dirname(desktop))) return
  const pending = new Map()
  const owned = new Map()
  const warn = () => scope.logger?.warn('Temporary screenshot could not be verified or released. File preserved.')
  function writable(session) {
    try {
      const mode = scope.get('sandboxPolicy')?.resolve({ session })?.mode
      const agent = scope.get('agents')?.get(session.id) ?? { session }
      return ['workspace-write', 'danger-full-access'].includes(mode) && !planRestricted(scope, agent) &&
        !scope.get('workingDirectory')?.host?.(session)
    } catch { return false }
  }

  scope.on('tools/execute', async (exec, next) => {
    const session = exec.agent?.session
    if (session && exec.name === capture && writable(session)) {
      try {
        const requested = exec.arguments?.filename
        if (typeof requested === 'string' && temp.test(normalize(requested))) {
          const file = normalize(requested)
          const lock = file.toLowerCase()
          const peers = [...pending.values()].filter(item => item.lock === lock)
          for (const peer of peers) peer.conflict = true
          const exists = checkedDir(desktop, '.qa') && stat(join(desktop, file))
          if (!exists) pending.set(exec.token, { session, file, lock, conflict: peers.length > 0 })
        } else if (requested === undefined) {
          const files = checkedDir(desktop, '.playwright-mcp') ? readdirSync(join(desktop, '.playwright-mcp')) : []
          pending.set(exec.token, { session, existing: new Set(files.map(s => s.toLowerCase())) })
        }
      } catch { warn() }
    }
    return next()
  })

  scope.on('tools/result', (exec, result) => {
    const item = pending.get(exec.token)
    pending.delete(exec.token)
    if (!item || item.conflict || result.isError || item.session !== exec.agent?.session) return
    try {
      const first = result.content?.find(b => b.type === 'text')?.text ?? ''
      const link = first.match(/^- \[Screenshot[^\]]*\]\(([^)\r\n]+)\)/m)?.[1]
      if (!link) return
      const file = normalize(link)
      if (item.file ? file !== item.file : !generated.test(file) || item.existing.has(basename(file).toLowerCase())) return
      const hash = signature(desktop, file)
      if (!hash) return
      if (!owned.has(item.session)) owned.set(item.session, new Map())
      owned.get(item.session).set(file, hash)
    } catch { warn() }
  })

  function finish(session) {
    for (const [key, item] of pending) if (item.session === session) pending.delete(key)
    const files = owned.get(session)
    owned.delete(session)
    if (!files || !writable(session)) return
    for (const [file, hash] of files) {
      try {
        if (signature(desktop, file) === hash) unlinkSync(join(desktop, file))
      } catch { warn() }
    }
  }

  scope.on('session/event', (session, event) => {
    if (['workspace-root/change', 'sandbox/mode', 'plan/mode'].includes(event.type)) {
      for (const [key, item] of pending) if (item.session === session) pending.delete(key)
      owned.delete(session)
      return
    }
    if (event.type === 'turn/end') return finish(session)
    if (!owned.size) return
    const paths = event.type === 'deliverables/presented' ? event.data.files.map(f => f.path) :
      event.type === 'assistant/message' ? event.data.message.content.filter(b => b.type === 'text').map(b => b.text) : []
    if (!paths.length) return
    const text = normalize(paths.join('\n')).toLowerCase()
    for (const files of owned.values()) for (const file of files.keys()) {
      if (text.includes(basename(file).toLowerCase())) files.delete(file)
    }
  })
  scope.on('session/disposed', finish)
}
