'use strict'

const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { createHash, randomUUID } = require('node:crypto')
const { join, resolve, dirname } = path
const hash = data => createHash('sha256').update(data).digest('hex')
const plugins = ['session-commands', 'session-delete', 'session-memory']
const stat = file => fs.lstatSync(file, { throwIfNoEntry: false })
const prefix = plugin => 'payload/dsh/plugins/' + plugin + '/'
const usage = 'Usage: node restore.cjs [--kit <absolute-kit-directory>] [--home <absolute-user-directory>] [--profile <name>] [--with-memory] [--with-delete] [--apply]'

function parse(data, label) {
  try { return JSON.parse(data.toString('utf8').replace(/^\uFEFF/, '')) }
  catch { throw Error('Invalid JSON in ' + label) }
}

function read(source, label, expected) {
  const info = stat(source)
  if (!info?.isFile() || info.nlink !== 1) throw Error('Expected an unlinked file: ' + label)
  const data = fs.readFileSync(source)
  if (expected !== undefined && hash(data) !== expected) throw Error('Backup checksum mismatch: ' + label)
  return data
}

function checkPackage(name, data, files) {
  const manifest = parse(data, name)
  const required = ['package.json', 'index.js', 'cordis.patch.yml']
  if (manifest?.name !== '@local/' + name || !Array.isArray(manifest.files) ||
      manifest.dsh?.bundle?.patch !== './cordis.patch.yml') throw Error('Invalid plugin manifest: ' + name)
  // Both generations use literal names, a docs directory and one locale glob.
  for (const file of [...required, ...manifest.files, ...Object.values(manifest.exports ?? {})]) {
    if (typeof file !== 'string') throw Error('Invalid plugin entry: ' + name)
    const entry = file.replace(/^\.\//, '')
    const present = entry === 'locale/*.json' ? files.some(f => /^locale\/[\w-]+\.json$/.test(f))
      : files.includes(entry === 'docs' ? 'docs/DETAIL.md' : entry)
    if (!present) throw Error('Incomplete plugin ' + name + ': ' + entry)
  }
}

function target(base, relative) {
  const parts = relative.split('/')
  let file = base
  for (const part of parts) {
    if (!part || /[. ]$|[<>:"|?*\\\x00-\x1f]|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part)) throw Error('Invalid path in backup')
    file = join(file, part)
    if (stat(file)?.isSymbolicLink()) throw Error('Link in file path: ' + relative)
  }
  return file
}

function plan(kit, user, profileName = 'desktop', legacyOptions = []) {
  if (!path.isAbsolute(kit) || !path.isAbsolute(user) || !profileName || typeof profileName !== 'string' || /[\/\\]/.test(profileName)) throw Error(usage)
  const base = fs.realpathSync(user)
  if (!fs.statSync(base).isDirectory()) throw Error(usage)
  const manifest = parse(read(target(kit, 'manifest.json'), 'manifest.json'), 'manifest.json')
  if (![1, 2].includes(manifest.format) || !Array.isArray(manifest.files) || !manifest.files.length) throw Error('Unknown or empty kit')
  const seen = new Set()
  const packages = new Map()
  let declared = manifest.plugins, selection
  const rows = manifest.files.map(({ file, sha256 }) => {
    if (typeof file !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) throw Error('Invalid manifest entry')
    if (seen.has(file.toLowerCase())) throw Error('Duplicate manifest entry: ' + file)
    seen.add(file.toLowerCase())
    if (!/^(?:payload\/(?:dsh\/(?:skills\/|plugins\/session-(?:commands|delete|memory)\/|tools\/|mcp\/package(?:-lock)?\.json$|AGENTS\.md$|fifxfornewupdate\.md$)|agents\/skills\/)|README\.md$|restore\.cjs$|profile-local\.json$|mcp\.cordis\.yml$)/.test(file)) throw Error('Unexpected backup entry')
    const source = target(kit, file)
    const data = read(source, file, sha256)
    if (file === 'profile-local.json') {
      const bundles = parse(data, file)?.dsh?.profile?.bundles
      if (!Array.isArray(bundles)) throw Error('Invalid bundle list')
      const names = bundles.map(id => id.replace(/^@local\//, ''))
      if (manifest.format === 2) {
        if (new Set(names).size !== names.length || names.some((name, i) => bundles[i] !== '@local/' + name || !plugins.includes(name))) throw Error('Invalid active selection')
        selection = names
      } else if (declared && (!Array.isArray(declared) || declared.length !== names.length ||
        names.some(name => !declared.includes(name)))) throw Error('Inconsistent plugin list')
      if (manifest.format === 1) declared = names
    }
    if (/^payload\/dsh\/plugins\/[^/]+\/package\.json$/.test(file)) packages.set(file.split('/')[3], data)
    if (!file.startsWith('payload/')) return { file, status: 'support' }
    const relative = file.replace(/^payload\/dsh\//, '.dsh/').replace(/^payload\/agents\//, '.agents/')
    const destination = target(base, relative)
    const info = stat(destination)
    const status = !info ? 'missing' : info.isFile() && info.nlink === 1 && hash(fs.readFileSync(destination)) === sha256 ? 'same' : 'different'
    return { file, source, destination, status, sha256, relative }
  })
  const included = plugins.filter(name => rows.some(row => row.file.startsWith(prefix(name))))
  if (declared !== undefined && (!Array.isArray(declared) || declared.length !== included.length ||
      included.some(name => !declared.includes(name)))) throw Error('Incomplete plugin list')
  if (manifest.format === 2 && (!selection || !declared || selection.some(name => !included.includes(name)) || legacyOptions.length)) {
    throw Error('Missing or inconsistent active selection. Optional flags are for legacy kits only.')
  }
  const active = selection ?? included.filter(name => name === 'session-commands' || legacyOptions.includes(name))
  const blocked = new Set()
  for (const plugin of included) {
    const entries = rows.filter(row => row.file.startsWith(prefix(plugin)))
    if (!packages.has(plugin)) throw Error('Incomplete plugin ' + plugin)
    checkPackage(plugin, packages.get(plugin), entries.map(r => r.file.slice(prefix(plugin).length)))
    if (entries.some(r => r.status === 'different')) blocked.add(plugin)
  }
  const root = '.dsh/profiles/' + profileName
  const profileFile = target(base, root + '/package.json')
  const profile = stat(profileFile) ? read(profileFile, 'profile') : null
  const json = profile ? parse(profile, 'profile') : null
  const bundles = json?.dsh?.profile?.bundles
  const links = []
  let changed = false
  if (Array.isArray(bundles)) {
    if (json.dependencies === undefined) json.dependencies = {}
    if (!json.dependencies || typeof json.dependencies !== 'object' || Array.isArray(json.dependencies) ||
        bundles.some(id => typeof id !== 'string')) throw Error('Invalid profile dependencies or bundles')
    for (const plugin of active) {
      const id = '@local/' + plugin
      const dir = target(base, '.dsh/plugins/' + plugin)
      const parent = target(base, root + '/node_modules/@local')
      const file = join(parent, plugin)
      const info = stat(file)
      const dependency = json.dependencies[id]
      const supported = dependency === undefined || (typeof dependency === 'string' && dependency.startsWith('link:') &&
        path.relative(resolve(dirname(profileFile), dependency.slice(5)), dir) === '')
      let linked = false
      if (info?.isSymbolicLink()) {
        try { linked = path.relative(fs.realpathSync(file), fs.realpathSync(dir)) === '' } catch {}
      }
      const conflict = !supported || (info && !linked) || blocked.has(plugin) ||
        bundles.filter(name => name === id).length > 1 ||
        ['peerDependencies', 'devDependencies', 'optionalDependencies'].some(key => Object.hasOwn(json[key] ?? {}, id))
      if (conflict) blocked.add(plugin)
      if (!conflict) {
        if (!bundles.includes(id)) { bundles.push(id); changed = true }
        if (dependency === undefined) { json.dependencies[id] = 'link:../../plugins/' + plugin; changed = true }
      }
      links.push({ id, dir, file, status: conflict ? 'review' : linked ? 'same' : 'missing' })
    }
  }
  return { rows, active, included, legacy: !selection, profile, profileFile, json, links, changed, blocked, base, root }
}

function restore(kit, user, apply = false, profileName = 'desktop', legacyOptions = []) {
  const result = plan(kit, user, profileName, legacyOptions)
  const { rows, links, changed, profileFile } = result
  const missing = rows.filter(r => r.status === 'missing')
  const different = rows.filter(r => r.status === 'different')
  console.log('Checksum OK', rows.length, 'missing', missing.length, 'different', different.length)
  if (result.legacy) console.log('Legacy kit: original selection unknown. Use --with-memory or --with-delete to opt in.')
  console.log('Archived:', result.included.join(', ') || 'none')
  console.log('Selected for activation:', result.active.join(', ') || 'none', '(existing registrations are preserved)')
  for (const row of different) console.log('Preserve and compare', row.file)
  for (const link of links) console.log(link.id, link.status)
  if (!links.length) console.log('No compatible profile or no plugins to link. No profile edits.')
  if (changed) console.log('Missing plugin declarations in the profile.')
  if (!apply) return result
  // Serialize profile edits with the profile installer. Re-check the plan after acquiring the lock.
  const lock = links.length ? join(dirname(profileFile), '.dsh-profile.lock') : null
  if (lock) fs.mkdirSync(lock, { mode: 0o700 })
  try {
    applyMissing(kit, lock ? plan(kit, user, profileName, legacyOptions) : result)
  } finally {
    if (lock) fs.rmdirSync(lock)
  }
  return restore(kit, user, false, profileName)
}

function applyMissing(kit, result) {
  const { rows, links, changed, profileFile, profile, json, blocked, base, root } = result
  const missing = rows.filter(r => r.status === 'missing')
  const mcpConflict = rows.some(row => row.status === 'different' && row.file.startsWith('payload/dsh/mcp/'))
  for (const row of missing) {
    if ([...blocked].some(plugin => row.file.startsWith(prefix(plugin)))) continue
    if (mcpConflict && row.file.startsWith('payload/dsh/mcp/')) continue
    const bytes = read(target(kit, row.file), row.file, row.sha256)
    target(base, row.relative)
    fs.mkdirSync(dirname(row.destination), { recursive: true })
    fs.writeFileSync(row.destination, bytes, { flag: 'wx', mode: 0o600 })
  }
  for (const row of rows) {
    if (!row.file.startsWith('payload/dsh/plugins/') || blocked.has(row.file.split('/')[3])) continue
    read(target(base, row.relative), row.file, row.sha256)
  }
  for (const link of links.filter(l => l.status === 'missing')) {
    target(base, root + '/node_modules/@local')
    fs.mkdirSync(dirname(link.file), { recursive: true })
    fs.symlinkSync(link.dir, link.file, process.platform === 'win32' ? 'junction' : 'dir')
  }
  if (changed) {
    const copy = profileFile + '.before-dsh-' + randomUUID()
    target(base, root + '/package.json')
    fs.writeFileSync(copy, profile, { flag: 'wx', mode: 0o600 })
    fs.writeFileSync(copy + '.new', JSON.stringify(json, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    try {
      if (!read(profileFile, 'profile').equals(profile)) throw Error('Profile changed during restore')
      fs.renameSync(copy + '.new', profileFile)
    } catch (error) {
      fs.unlinkSync(copy + '.new')
      throw error
    }
  }
}

module.exports = { restore, plan, hash, plugins, checkPackage }
if (require.main === module) {
  try {
    if (path.basename(__filename) !== 'restore.cjs' && !process.argv.includes('--kit')) throw Error('Run restore.cjs in the recovery kit')
    const args = process.argv.slice(2)
    const options = new Map()
    while (args.length) {
      const key = args.shift()
      if (options.has(key) || !['--kit', '--home', '--profile', '--apply', '--with-memory', '--with-delete'].includes(key)) throw Error(usage)
      const value = key === '--apply' || key.startsWith('--with-') ? true : args.shift()
      if (!value || value.toString().startsWith('--')) throw Error(usage)
      options.set(key, value)
    }
    console.log(options.has('--apply') ? 'Restore missing files only' : 'Preview only')
    restore(options.get('--kit') ?? __dirname, options.get('--home') ?? os.homedir(), options.has('--apply'), options.get('--profile'),
      ['memory', 'delete'].filter(name => options.has('--with-' + name)).map(name => 'session-' + name))
  } catch (error) { console.error(error.message); process.exitCode = 1 }
}
