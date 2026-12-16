'use strict'

const fs = require('node:fs')
const { join, resolve, dirname, extname, basename, isAbsolute, relative } = require('node:path')
const { hash, plugins, checkPackage } = require('./restore-dsh.cjs')
const tools = ['mcp-on-demand.cjs', 'profile.cjs', 'restore-dsh.cjs', 'make-recovery.cjs', 'recovery-guide.md']
const allowed = new Set(['.md', '.js', '.mjs', '.py', '.ps1', '.html', '.pdf', '.ttf', '.txt', '.svg', '.yml', '.json'])

function packageData(bytes) {
  // Avoid including fragments of a private document in JSON parse errors.
  try {
    return JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''), (key, value) => {
      if (/(?:^|[\/_:.-])(?:_?auth(?:token)?|api[-_]?key|password|secret|token)$/i.test(key) ||
          (typeof value === 'string' && /:\/\/[^/\s]+@/.test(value))) throw Error()
      return value
    })
  } catch { throw Error('Review invalid or sensitive package metadata before archiving') }
}

function inspectProfile(profile) {
  if (!isAbsolute(profile) || !fs.lstatSync(profile).isDirectory()) throw Error('Expected an absolute local profile directory')
  profile = fs.realpathSync(profile)
  if (fs.existsSync(join(profile, '.dsh-profile.lock'))) throw Error('Profile is busy. Close other installers first.')
  const file = join(profile, 'package.json')
  const info = fs.lstatSync(file)
  if (!info.isFile() || info.nlink !== 1 || info.size > 4 * 1024 * 1024) throw Error('Invalid profile file')
  const original = fs.readFileSync(file)
  let config
  try { config = JSON.parse(original.toString('utf8').replace(/^\uFEFF/, '')) }
  catch { throw Error('Invalid profile JSON') }
  const bundles = config?.dsh?.profile?.bundles
  if (!Array.isArray(bundles) || bundles.some(id => typeof id !== 'string')) throw Error('Invalid DSH profile')
  const active = bundles.filter(id => id.startsWith('@local/') && plugins.includes(id.slice(7))).map(id => id.slice(7))
  const roots = new Map()
  for (const name of active) {
    const dep = config.dependencies?.['@local/' + name]
    if (roots.has(name) || typeof dep !== 'string' || !dep.startsWith('link:')) throw Error('Unsupported or duplicate declaration for ' + name)
    const path = dep.slice(5).replace(/^~(?=[\\/])/, () => require('node:os').homedir())
    const root = resolve(profile, path)
    const link = join(profile, 'node_modules', '@local', name)
    if (!fs.lstatSync(root).isDirectory() ||
        !fs.lstatSync(dirname(root)).isDirectory() || !fs.lstatSync(dirname(link)).isDirectory() ||
        !fs.lstatSync(join(profile, 'node_modules')).isDirectory() || !fs.lstatSync(link).isSymbolicLink() ||
        relative(fs.realpathSync(link), root) || relative(fs.realpathSync(root), root)) throw Error('Unverified plugin link for ' + name)
    const pkg = join(root, 'package.json')
    if (!fs.lstatSync(pkg).isFile() || packageData(fs.readFileSync(pkg)).name !== '@local/' + name) throw Error('Unexpected package ' + name)
    roots.set(name, root)
  }
  return { active, roots, original }
}

function fromProfile(profile, out, extended = false) {
  if (!isAbsolute(profile)) throw Error('Use an absolute profile path')
  const home = resolve(profile, '../..')
  if (extended && (basename(home) !== '.dsh' || basename(dirname(profile)) !== 'profiles')) throw Error('Extended backup requires a .dsh/profiles/<name> layout')
  return build(out, home, profile, extended, __dirname)
}

function build(out, home = resolve(__dirname, '..'), profile = join(home, 'profiles', 'desktop'), extended = true, helpers = join(home, 'tools')) {
  if (!out || !isAbsolute(out) || fs.existsSync(out)) throw Error('Choose a new absolute destination directory')
  const files = []
  const skills = []
  function add(file, bytes) {
    files.push({ file, sha256: hash(bytes), bytes })
  }
  function copy(file, source) {
    const info = fs.lstatSync(source)
    if (!info.isFile() || info.nlink !== 1) throw Error('Unexpected input type for ' + file)
    add(file, fs.readFileSync(source))
  }
  function directory(dir) {
    if (!fs.lstatSync(dir).isDirectory()) throw Error('Expected a real directory: ' + basename(dir))
  }
  function tree(src, dest) {
    directory(src)
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
      const name = entry.name
      if (name.startsWith('.') || ['node_modules', '__pycache__', 'cache'].includes(name)) continue
      const file = dest + '/' + name
      if (entry.isSymbolicLink()) throw Error('Linked entry in ' + dest)
      if (entry.isDirectory()) tree(join(src, name), file)
      else if (file === 'payload/dsh/skills/claude-api/shared/token-counting.md') copy(file, join(src, name))
      else if (allowed.has(extname(name)) && !/(?:^|[-_.])(credentials?|private[-_]?key|secrets?|tokens?)(?:[-_.]|$)/i.test(name)) copy(file, join(src, name))
      else throw Error('Review unexpected file type in ' + dest)
    }
  }
  directory(home)
  directory(helpers)
  const { active, roots, original } = inspectProfile(profile)
  // Manual installations may also keep inactive bundles for later use.
  const manual = join(home, 'plugins')
  if (basename(home) === '.dsh' && fs.existsSync(manual)) {
    directory(manual)
    for (const name of plugins) {
      const dir = join(manual, name)
      if (!roots.has(name) && fs.existsSync(dir)) roots.set(name, dir)
    }
  }
  const archived = [...roots.keys()]
  if (!archived.length) throw Error('No installed Workflow Kit plugins found.')
  const skillRoots = extended ? [['dsh', join(home, 'skills')], ['agents', resolve(home, '../.agents/skills')]] : []
  for (const [prefix, root] of skillRoots) {
    if (!fs.existsSync(root)) continue
    directory(dirname(root))
    directory(root)
    for (const name of fs.readdirSync(root)) {
      if (!/^[a-z0-9-]+$/.test(name) || name === 'synced' || !fs.existsSync(join(root, name, 'SKILL.md'))) continue
      skills.push(prefix + '/' + name)
      tree(join(root, name), 'payload/' + prefix + '/skills/' + name)
    }
  }
  const dependencies = {}
  for (const name of archived) {
    const root = roots.get(name)
    directory(root)
    const prefix = 'payload/dsh/plugins/' + name + '/'
    copy(prefix + 'package.json', join(root, 'package.json'))
    const bytes = files.at(-1).bytes
    const manifest = packageData(bytes)
    // A runtime directory may also contain obsolete modules or local data.
    for (const entry of manifest.files) {
      if (entry === 'locale/*.json') {
        directory(join(root, 'locale'))
        for (const locale of ['en.json', 'zh.json']) {
          const file = 'locale/' + locale
          if (fs.existsSync(join(root, file))) copy(prefix + file, join(root, file))
        }
      } else if (entry === 'docs') {
        directory(join(root, 'docs'))
        copy(prefix + 'docs/DETAIL.md', join(root, 'docs/DETAIL.md'))
      } else if (/^(?:[a-z0-9-]+\.js|icon\.svg|cordis\.patch\.yml)$/.test(entry)) {
        copy(prefix + entry, join(root, entry))
      } else throw Error('Review unexpected plugin entry: ' + name)
    }
    checkPackage(name, bytes, files.filter(f => f.file.startsWith(prefix)).map(f => f.file.slice(prefix.length)))
    if (active.includes(name)) dependencies['@local/' + name] = 'link:../../plugins/' + name
  }
  if (extended) for (const file of ['AGENTS.md', 'fifxfornewupdate.md']) {
    if (fs.existsSync(join(home, file))) copy('payload/dsh/' + file, join(home, file))
  }
  for (const file of tools) copy('payload/dsh/tools/' + file, join(helpers, file))
  const fragment = { dependencies, dsh: { profile: { bundles: Object.keys(dependencies) } } }
  add('profile-local.json', Buffer.from(JSON.stringify(fragment, null, 2) + '\n'))
  if (extended && fs.existsSync(join(home, 'mcp/package-lock.json'))) {
    directory(join(home, 'mcp'))
    for (const file of ['package.json', 'package-lock.json']) copy('payload/dsh/mcp/' + file, join(home, 'mcp', file))
    packageData(files.at(-2).bytes)
    const lock = packageData(files.at(-1).bytes)
    if (Object.values(lock.packages).some(p => p.resolved && !/^https:\/\/registry\.npmjs\.org\/[a-zA-Z0-9/@._+-]+$/.test(p.resolved))) throw Error('Review dependency source')
    const mcp = ['# Manual template. Replace <DSH_HOME> and confirm that node is on PATH.', '- insert:']
    for (const [name, script, timeout] of [['context7', '@upstash/context7-mcp/dist/index.js', 60000], ['playwright', '@playwright/mcp/cli.js', 120000]]) {
      mcp.push('    - id: mcp-' + name, '      name: "@deepseek-ai/dsh-mcp-client"', '      config:',
        '        serverName: ' + name, '        transport: stdio', '        toolLoading: on-demand', '        command: node',
        '        args:', '          - "<DSH_HOME>/mcp/node_modules/' + script + '"')
      if (name === 'playwright') mcp.push('          - "--browser"', '          - "chrome"')
      mcp.push('        toolCallTimeoutMs: ' + timeout)
    }
    add('mcp.cordis.yml', Buffer.from(mcp.join('\n') + '\n'))
  }
  for (const [name, source] of [['restore.cjs', 'restore-dsh.cjs'], ['README.md', 'recovery-guide.md']]) {
    add(name, files.find(f => f.file === 'payload/dsh/tools/' + source).bytes)
  }
  if (new Set(files.map(f => f.file.toLowerCase())).size !== files.length) throw Error('Duplicate kit entry')
  const current = inspectProfile(profile)
  if (!original.equals(current.original) || active.some(name => current.roots.get(name) !== roots.get(name))) throw Error('Source profile changed. Retry.')
  fs.mkdirSync(out, { mode: 0o700 })
  for (const { file, bytes } of files) {
    const dest = join(out, file)
    fs.mkdirSync(dirname(dest), { recursive: true })
    fs.writeFileSync(dest, bytes, { flag: 'wx' })
  }
  const manifest = { format: 2, plugins: archived, skills, files: files.map(({ file, sha256 }) => ({ file, sha256 })) }
  fs.writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' })
  console.log(basename(out), 'files hashed', files.length, 'skills', skills.length, 'bytes', files.reduce((total, f) => total + f.bytes.length, 0))
}

module.exports = { build, tools, inspectProfile, fromProfile }
if (require.main === module) {
  try {
    const args = process.argv.slice(2)
    const local = resolve(__dirname, '..')
    const home = basename(local) === '.dsh' ? local : join(require('node:os').homedir(), '.dsh')
    let profile = join(home, 'profiles', 'desktop')
    if (args[0] === '--profile') { args.shift(); profile = args.shift() }
    const extended = args[0] === '--extended'
    if (extended) args.shift()
    if (!profile || args.length !== 1) throw Error('Usage: node tools/make-recovery.cjs [--profile <absolute path>] [--extended] <new absolute directory>')
    fromProfile(profile, args[0], extended)
  } catch (error) { console.error(error.message); process.exitCode = 1 }
}
