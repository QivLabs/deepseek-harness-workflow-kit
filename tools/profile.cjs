'use strict'

const fs = require('node:fs')
const { createHash, randomUUID } = require('node:crypto')
const { isAbsolute, join, relative, resolve, sep } = require('node:path')

const allowed = ['session-commands', 'session-memory', 'session-delete']
const usage = [
  'node tools/profile.cjs <absolute-profile-directory> [--remove] <plugin> [<plugin> ...] [--apply]',
  'node tools/profile.cjs <absolute-profile-directory> --rollback <backup-name>',
  'Available plugins: ' + allowed.join(', '),
].join('\n')
const stat = path => fs.lstatSync(path, { throwIfNoEntry: false })
const hash = data => createHash('sha256').update(data).digest('hex')
const defaultPlugins = resolve(__dirname, '..', 'plugins')
const same = (left, right) => relative(left, right) === ''

function directory(path, optional = false) {
  const info = stat(path)
  if (!info && optional) return false
  if (!info?.isDirectory() || info.isSymbolicLink()) throw Error('Expected a real directory at ' + path)
  return true
}

function regular(path) {
  const info = stat(path)
  if (!info?.isFile() || info.isSymbolicLink() || info.nlink !== 1) throw Error('Expected a regular file at ' + path)
  return info
}

function read(path) {
  if (regular(path).size > 4 * 1024 * 1024) throw Error('Manifest exceeds 4 MiB')
  return fs.readFileSync(path)
}

function json(data) {
  // Syntax errors can otherwise print sensitive fragments of the profile.
  try { return JSON.parse(data.toString('utf8').replace(/^\uFEFF/, '')) }
  catch { throw Error('Invalid manifest JSON') }
}

function selection(names) {
  if (!Array.isArray(names) || !names.length || !names.every(name => allowed.includes(name)) ||
      new Set(names).size !== names.length) throw Error(usage)
  return names
}

function profileAt(path) {
  if (!path || !isAbsolute(path) || (sep === '\\' && !/^(?:[a-z]:[\\/]|\\\\)/i.test(path))) throw Error(usage)
  directory(path)
  const root = fs.realpathSync(path)
  const modules = join(root, 'node_modules')
  const local = join(modules, '@local')
  directory(modules, true)
  directory(local, true)
  return { root, modules, local, file: join(root, 'package.json') }
}

function plugin(profile, name) {
  const plugins = profile.previewSource ?? profile.plugins
  const id = '@local/' + name
  const source = join(plugins, name)
  directory(plugins)
  directory(source)
  const pkg = json(read(join(source, 'package.json')))
  if (pkg.name !== id || pkg.dsh?.bundle?.patch !== './cordis.patch.yml' || pkg.exports?.['.'] !== './index.js') {
    throw Error('Invalid plugin manifest for ' + id)
  }
  const required = ['index.js', 'cordis.patch.yml', 'icon.svg', 'docs/DETAIL.md', 'locale/en.json']
  if (name === 'session-delete') required.push('client.js')
  if (pkg.files?.includes('context-history.js')) required.push('context-history.js')
  if (pkg.files?.includes('plan-mode.js')) required.push('plan-mode.js')
  if (name === 'session-commands') required.push('guidance.js', 'workflow.js', 'checkpoints.js',
    'session-verification.js', 'skill-routing.js', 'navigation-audit.js', 'playwright-audit.js', 'screenshots.js')
  for (const folder of ['docs', 'locale']) directory(join(source, folder))
  for (const file of required) if (!regular(join(source, file)).size) throw Error('Empty plugin file for ' + id)
  const target = profile.previewSource ? join(profile.plugins, name) : fs.realpathSync(source)
  const link = join(profile.local, name)
  const dependency = 'link:' + relative(profile.root, target).split(sep).join('/')
  return { id, name, target, link, dependency }
}

function linkIdentity(item) {
  const info = stat(item.link)
  if (!info?.isSymbolicLink() || !same(fs.realpathSync(item.link), item.target)) {
    throw Error('Foreign or missing plugin link for ' + item.id)
  }
  return hash(JSON.stringify([fs.readlinkSync(item.link), info.dev, info.ino, info.birthtimeMs, info.ctimeMs]))
}

function plan(profile, names, original, restore = false, remove = false) {
  const manifest = json(original)
  const bundles = manifest?.dsh?.profile?.bundles
  if (!Array.isArray(bundles) || bundles.some(id => typeof id !== 'string')) throw Error('Expected an existing DSH profile with a bundles array')
  if (manifest.dependencies === undefined) manifest.dependencies = {}
  if (!manifest.dependencies || typeof manifest.dependencies !== 'object' || Array.isArray(manifest.dependencies)) {
    throw Error('Expected a dependencies object')
  }
  const changes = []
  for (const name of selection(names)) {
    const item = plugin(profile, name)
    const { id, link, dependency } = item
    const existing = bundles.filter(value => value === id).length
    const declared = Object.hasOwn(manifest.dependencies, id)
    if (['peerDependencies', 'devDependencies', 'optionalDependencies'].some(key => Object.hasOwn(manifest[key] ?? {}, id))) {
      throw Error('Dependency collision for ' + id)
    }
    if (remove) {
      if (existing !== 1 || manifest.dependencies[id] !== dependency || (restore && stat(link))) {
        throw Error('Cannot remove a foreign or missing plugin: ' + id)
      }
      if (!restore) linkIdentity(item)
      bundles.splice(bundles.indexOf(id), 1)
      delete manifest.dependencies[id]
      changes.push(item)
      continue
    }
    if (!restore && existing === 1 && manifest.dependencies[id] === dependency && stat(link)) {
      linkIdentity(item)
      continue
    }
    // Only the self-contained installer may migrate a copy it recognizes.
    const previous = existing === 1 ? profile.previous?.(name, manifest.dependencies[id]) : undefined
    if (previous) {
      item.previous = plugin({ ...profile, plugins: previous, previewSource: undefined }, name)
      if (item.previous.dependency !== manifest.dependencies[id]) throw Error('Unexpected previous installation')
      if (!restore) item.previousIdentity = linkIdentity(item.previous)
      manifest.dependencies[id] = dependency
      changes.push(item)
      continue
    }
    if (existing || declared || (!restore && stat(link))) throw Error('Existing bundle, dependency or link for ' + id)
    manifest.dependencies[id] = dependency
    bundles.push(id)
    changes.push(item)
  }
  const output = Buffer.from(JSON.stringify(manifest, null, 2) + '\n')
  if (output.length > 4 * 1024 * 1024) throw Error('Updated profile exceeds 4 MiB')
  return { changes, output }
}

function writeNew(path, data) {
  fs.writeFileSync(path, data, { mode: 0o600, flag: 'wx' })
}

function replace(profile, expected, bytes) {
  const temp = join(profile.root, '.dsh-profile-' + randomUUID() + '.tmp')
  const mode = regular(profile.file).mode & 0o777
  writeNew(temp, bytes)
  try {
    if (process.platform !== 'win32') fs.chmodSync(temp, mode)
    if (!read(profile.file).equals(expected)) throw Error('Profile changed during operation')
    fs.renameSync(temp, profile.file)
  } catch (error) {
    fs.unlinkSync(temp)
    throw error
  }
}

function removeOwnLinks(changes, identities) {
  for (const item of changes) {
    if (linkIdentity(item) !== identities[item.name]) throw Error('Plugin link changed for ' + item.id)
    fs.unlinkSync(item.link)
  }
}

function linkPlugin(item) {
  fs.symlinkSync(item.target, item.link, process.platform === 'win32' ? 'junction' : 'dir')
}

function install(profile, names, apply, remove = false) {
  const original = read(profile.file)
  const { changes, output } = plan(profile, names, original, false, remove)
  if (!changes.length) return 'Selected plugins are already linked to this checkout.'
  const selected = changes.map(item => item.name)
  const summary = changes.map(item => (remove ? 'Remove ' : item.previous ? 'Upgrade ' : 'Link ') + item.id + ' -> ' + item.target).join('\n')
  if (!apply) return 'Preview only. No changes.\n' + summary
  const backupName = '.dsh-profile-backup-' + randomUUID()
  const backup = join(profile.root, backupName)
  fs.mkdirSync(backup, { mode: 0o700 })
  writeNew(join(backup, 'package.json'), original)
  const created = []
  const displaced = []
  const identities = {}
  try {
    for (const path of [profile.modules, profile.local]) {
      if (!directory(path, true)) fs.mkdirSync(path)
    }
    for (const item of changes) {
      if (item.previous) {
        removeOwnLinks([item.previous], { [item.name]: item.previousIdentity })
        displaced.push(item.previous)
      }
      if (!remove) linkPlugin(item)
      identities[item.name] = linkIdentity(item)
      if (!remove) created.push(item)
    }
    writeNew(join(backup, 'state.json'), JSON.stringify({
      version: 1, names: selected, remove, identities, before: hash(original), after: hash(output),
    }))
    replace(profile, original, output)
  } catch (error) {
    removeOwnLinks(created, identities)
    for (const item of displaced) linkPlugin(item)
    throw error
  }
  if (remove) removeOwnLinks(changes, identities)
  return 'Applied.\n' + summary + '\nBackup: ' + backupName + '\nRollback with --rollback ' + backupName
}

function rollback(profile, name) {
  if (!/^\.dsh-profile-backup-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(name)) throw Error('Invalid backup name')
  const backup = join(profile.root, name)
  directory(backup)
  const state = json(read(join(backup, 'state.json')))
  const original = read(join(backup, 'package.json'))
  const current = read(profile.file)
  if (state?.version !== 1 || hash(original) !== state.before || hash(current) !== state.after) {
    throw Error('Profile or backup changed. Rollback refused.')
  }
  // Rebuild every destination from the plugin allowlist, never from stored paths.
  profile.prepareRollback?.(selection(state.names))
  const { changes, output } = plan(profile, state.names, original, true, state.remove === true)
  if (!current.equals(output)) throw Error('Profile does not match this checkout')
  if (state.remove === true) {
    const restored = [], identities = {}
    try {
      for (const item of changes) {
        linkPlugin(item)
        identities[item.name] = linkIdentity(item)
        restored.push(item)
      }
      replace(profile, current, original)
    } catch (error) {
      removeOwnLinks(restored, identities)
      throw error
    }
    return 'Restored removed plugins and the original package.json. Retained backup: ' + name
  }
  for (const item of changes) {
    if (linkIdentity(item) !== state.identities?.[item.name]) throw Error('Plugin link changed for ' + item.id)
  }
  const upgrades = changes.filter(item => item.previous)
  const restored = []
  try {
    for (const item of upgrades) {
      removeOwnLinks([item], state.identities)
      try { linkPlugin(item.previous) } catch (error) {
        linkPlugin(item)
        throw error
      }
      restored.push({ item, identity: linkIdentity(item.previous) })
    }
    replace(profile, current, original)
  } catch (error) {
    for (const { item, identity } of restored) {
      removeOwnLinks([item.previous], { [item.name]: identity })
      linkPlugin(item)
    }
    throw error
  }
  removeOwnLinks(changes.filter(item => !item.previous), state.identities)
  return 'Restored the original package.json and removed the selected links. Retained backup: ' + name
}

function main(args, plugins = defaultPlugins, setup = {}) {
  if (args.length === 1 && args[0] === '--help') return usage
  const [path, ...options] = args
  const profile = profileAt(path)
  profile.plugins = plugins
  profile.previous = setup.previous
  const undo = options[0] === '--rollback'
  const remove = options[0] === '--remove'
  if (remove) options.shift()
  if (undo && options.length !== 2) throw Error(usage)
  const apply = options.at(-1) === '--apply'
  if (!undo) selection(apply ? options.slice(0, -1) : options)
  if (!apply && !undo) {
    profile.previewSource = setup.previewSource
    return install(profile, options, false, remove)
  }
  const lock = join(profile.root, '.dsh-profile.lock')
  fs.mkdirSync(lock, { mode: 0o700 })
  try {
    if (undo) profile.prepareRollback = setup.prepare
    else setup.prepare?.(options.slice(0, -1))
    if (undo) return rollback(profile, options[1])
    return install(profile, options.slice(0, -1), true, remove)
  } finally {
    fs.rmdirSync(lock)
  }
}

module.exports = { main }
if (require.main === module) {
  try { console.log(main(process.argv.slice(2))) }
  catch (error) { console.error(error.message); process.exitCode = 1 }
}
