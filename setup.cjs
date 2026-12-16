'use strict'
const fs = require('node:fs')
const { createHash } = require('node:crypto')
const { homedir } = require('node:os')
const { join, isAbsolute, dirname } = require('node:path')
const { main } = require('./tools/profile.cjs')

const commands = 'session-commands', memory = 'session-memory', deletion = 'session-delete'
const source = join(__dirname, 'plugins')
const common = ['package.json', 'cordis.patch.yml', 'icon.svg', 'docs/DETAIL.md', 'locale/en.json', 'locale/zh.json', 'index.js']
const files = new Map([
  [commands, [...common, 'client.js', 'workflow.js', 'plan-mode.js', 'checkpoints.js', 'context-history.js', 'skill-routing.js',
    'git-bash.js', 'shell-presets.js', 'lessons.js',
    'session-verification.js', 'navigation-audit.js', 'guidance.js', 'playwright-audit.js', 'screenshots.js']],
  [memory, [...common, 'auto-memory.js', 'context-history.js']],
  [deletion, [...common, 'client.js']],
])
const help = [
  'Usage: node setup.cjs [--profile <absolute path>] [--with-memory] [--with-delete] [--apply]',
  '       node setup.cjs [--profile <absolute path>] --remove [--with-memory] [--with-delete] [--apply]',
  '       node setup.cjs [--profile <absolute path>] --rollback <backup-name>',
  '       node setup.cjs [--profile <absolute path>] --interactive',
  '       node setup.cjs [--profile <absolute path>] --diagnose',
  '       node tools/make-recovery.cjs [--profile <absolute path>] <new-absolute-directory>',
  'Close DeepSeek Harness first. Omit --apply to preview. Install defaults to Session Commands.',
  'Removal defaults to all bundles linked by this version. Optional flags restrict removal.',
].join('\n')
const stat = path => fs.lstatSync(path, { throwIfNoEntry: false })
function directory(path) {
  const info = stat(path)
  if (!info?.isDirectory() || info.isSymbolicLink()) throw Error('Expected a local directory: ' + path)
}

// Copy data files only. Setup never loads executable code from the destination.
function readBundle(root, names, exact = false) {
  for (const dir of ['', 'docs', 'locale']) {
    const path = join(root, dir)
    directory(path)
    if (exact) {
      const expected = new Set(dir ? names.filter(n => n.startsWith(dir + '/')).map(n => n.slice(dir.length + 1))
        : [...names.filter(n => !n.includes('/')), 'docs', 'locale'])
      if (fs.readdirSync(path).some(n => !expected.has(n))) throw Error('Installed files differ in ' + path)
    }
  }
  return names.map(name => {
    const path = join(root, name)
    const info = stat(path)
    if (!info?.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size > 4 * 1024 * 1024) {
      throw Error('Unexpected or missing bundle file: ' + name)
    }
    return fs.readFileSync(path)
  })
}

// Known normalized file sets from Preview 1–4, including the repeated-patch fix on main.
const fingerprints = {
  "1/session-commands": [
    "576978bd30c7424a8904a5fb56153c7ab5828e1c97dcd37397f74c6f4b687104"
  ],
  "2/session-commands": [
    "aab589d9e7f4a23d83de03cf6d9a57ce87183148c102e03436120d8416a38962"
  ],
  "2/session-delete": [
    "98dd5a566a0e462bdbc528257726ad3be5ef9307b871be18a681de12bfa80544"
  ],
  "2/session-memory": [
    "09cf2b06e26fa5feb518b1968a73b7b1ec08957bddcea8c2ca4b00a65ca797ef"
  ],
  "3/session-commands": [
    "40426b201a1bf6d8430a4bd6519d7e949900607204ab25b8bec1fc803f8200b6"
  ],
  "3/session-delete": [
    "84d5615ff84a67b82b1f23db510b644d49e569cab5b88575df9779ab67f2cf92"
  ],
  "3/session-memory": [
    "78fa5be0b1b7acc60e4eb9fc275872946f7f12acc1eb422986851aa36f91cf19"
  ],
  "4/session-commands": [
    "bbef0f093cfecc69d1cba250b90d0306a174545acd18724357525cbd9cd0a047",
    "d045b5c66a451c8756edcb6c4afa81801e1eb1f8ee4ec4f07a2191a2db26640c"
  ],
  "4/session-delete": [
    "84d5615ff84a67b82b1f23db510b644d49e569cab5b88575df9779ab67f2cf92"
  ],
  "4/session-memory": [
    "78fa5be0b1b7acc60e4eb9fc275872946f7f12acc1eb422986851aa36f91cf19"
  ]
}
function previousPlugins(root, name, dependency) {
  const match = /^link:\.workflow-kit-preview-([1-4])\/(session-[a-z]+)$/.exec(dependency)
  if (!match || match[2] !== name) return
  const version = Number(match[1])
  const folder = join(root, '.workflow-kit-preview-' + version)
  directory(folder)
  const omitted = new Set()
  if (version < 4) for (const file of ['git-bash.js', 'shell-presets.js', 'lessons.js']) omitted.add(file)
  omitted.add('plan-mode.js')
  if (version < 3) {
    omitted.add('auto-memory.js')
    if (name === commands) omitted.add('client.js')
  }
  if (version === 1) omitted.add('context-history.js')
  const names = files.get(name).filter(file => !omitted.has(file)).sort()
  const data = readBundle(join(folder, name), names, true)
  const entries = names.map((file, i) => [file, data[i].toString('utf8').replaceAll('\r\n', '\n')])
  const digest = createHash('sha256').update(JSON.stringify(entries)).digest('hex')
  if (!fingerprints[version + '/' + name]?.includes(digest)) {
    throw Error('Preview ' + version + ' files differ. Keep the installation and inspect your edits.')
  }
  return folder
}

function ensureCopy(folder, name, create) {
  const names = files.get(name)
  const contents = readBundle(join(source, name), names)
  const target = join(folder, name)
  const check = path => {
    if (readBundle(path, names, true).some((bytes, i) => !bytes.equals(contents[i]))) {
      throw Error('Installed files differ. Use the matching installer or inspect your edits.')
    }
  }
  if (stat(folder)) directory(folder)
  if (stat(target)) return check(target)
  if (!create) return
  if (!stat(folder)) fs.mkdirSync(folder)
  directory(folder)
  const stage = fs.mkdtempSync(join(folder, '.stage-'))
  try {
    for (const dir of ['docs', 'locale']) fs.mkdirSync(join(stage, dir))
    names.forEach((file, i) => fs.writeFileSync(join(stage, file), contents[i], { flag: 'wx' }))
    check(stage)
    if (stat(target)) throw Error('Another installer created this folder. Retry after it exits.')
    fs.renameSync(stage, target)
  } catch (error) {
    if (dirname(stage) === folder && fs.realpathSync(stage) === stage) fs.rmSync(stage, { recursive: true })
    throw error
  }
}

function installed(root) {
  const path = join(root, 'package.json')
  const info = stat(path)
  if (!info?.isFile() || info.nlink !== 1 || info.size > 4 * 1024 * 1024) throw Error('Invalid profile file')
  let manifest
  try { manifest = JSON.parse(fs.readFileSync(path, 'utf8').replace(/^\uFEFF/, '')) }
  catch { throw Error('Invalid profile JSON') }
  return [...files.keys()].filter(name => manifest.dependencies?.['@local/' + name] === 'link:.workflow-kit-preview-5/' + name)
}

function execute(profile, action, apply = false, backup, selection) {
  if (!isAbsolute(profile) || !stat(join(profile, 'package.json'))) {
    throw Error('No initialized DSH profile found. Open DSH once, close it, or specify --profile <absolute path>.')
  }
  directory(profile)
  const root = fs.realpathSync(profile)
  const folder = join(root, '.workflow-kit-preview-5')
  const options = {
    previous: (name, dependency) => previousPlugins(root, name, dependency),
    previewSource: source,
    prepare(names) {
      for (const name of names) {
        ensureCopy(folder, name, action === 'install')
        if (!stat(join(folder, name))) throw Error('Missing installed copy of ' + name)
      }
    },
  }
  if (action === 'rollback') return main([root, '--rollback', backup], folder, options)
  const remove = action === 'remove'
  const selected = selection ?? (remove ? installed(root) : [commands])
  if (!selected.length) throw Error('No matching Preview 5 installation found.')
  const names = [...files.keys()].filter(name => selected.includes(name))
  if (names.length !== selected.length || (!remove && !names.includes(commands))) throw Error(help)
  const args = [root, ...(remove ? ['--remove'] : []), ...names]
  for (const name of names) {
    ensureCopy(folder, name, false)
    if (remove && !stat(join(folder, name))) throw Error('Missing installed copy of ' + name)
  }
  const preview = main(args, folder, options)
  if (!apply || !preview.startsWith('Preview only.')) return preview
  return main([...args, '--apply'], folder, options)
}

async function start(argv) {
  if (Number(process.versions.node.split('.')[0]) < 24) throw Error('Use Node.js 24 or the tested DSH Desktop runtime.')
  if (argv.length === 1 && argv[0] === '--help') return console.log(help)
  let profile = join(homedir(), '.dsh', 'profiles', 'desktop')
  if (argv[0] === '--profile') {
    argv.shift()
    profile = argv.shift()
    if (!profile || !isAbsolute(profile)) throw Error(help)
  }
  if (argv.length === 1 && argv[0] === '--diagnose') {
    const { inspectProfile } = require('./tools/make-recovery.cjs')
    const { active, roots } = inspectProfile(profile)
    let version = 'unknown (choose V in Start.cmd with DSH installed or check About)'
    try {
      if (process.versions.electron) {
        const file = join(process.resourcesPath, 'app.asar', 'package.json')
        version = JSON.parse(fs.readFileSync(file, 'utf8')).version
      }
    } catch {}
    console.log('Workflow Kit', require('./package.json').version, '| DSH', version)
    for (const name of files.keys()) {
      if (!active.includes(name)) { console.log(name, 'inactive'); continue }
      const dir = roots.get(name)
      const location = dirname(dir)
      const type = /^\.workflow-kit-preview-\d+$/.test(require('node:path').basename(location))
        ? require('node:path').basename(location) : 'manual link'
      console.log(name, JSON.parse(fs.readFileSync(join(dir, 'package.json'), 'utf8')).version, type)
    }
    return
  }
  if (argv.length === 1 && argv[0] === '--interactive') {
    console.log('  Workflow Kit / Preview 5 | DSH Desktop 0.3.0-rc.3')
    console.log('  Profile: ' + profile)
    console.log('  Close DSH first. Setup backs up the profile before changes.')
    console.log('  [I] Install or upgrade Session Commands')
    console.log('  [M] Commands + Memory    [D] Commands + Delete    [A] All three')
    console.log('  Memory saves plaintext notes. Delete adds permanent deletion to the workspace menu.')
    console.log('  [U] Uninstall all Preview 5 plugins    [RM] Remove Memory    [RD] Remove Delete')
    console.log('  [B] Back up active plugins to a new folder   [V] Show versions')
    console.log('  [Enter] Exit without changes')
    const ui = require('node:readline/promises').createInterface({ input: process.stdin, output: process.stdout })
    try {
      const choice = (await ui.question('  > ')).trim().toUpperCase()
      if (choice === 'V') return start(['--profile', profile, '--diagnose'])
      if (choice === 'B') {
        const destination = (await ui.question('  New absolute backup directory (without quotes): ')).trim()
        if (destination) require('./tools/make-recovery.cjs').fromProfile(profile, destination)
        return
      }
      const menu = new Map([['I', [commands]], ['M', [commands, memory]], ['D', [commands, deletion]],
        ['A', [commands, memory, deletion]], ['U', undefined], ['RM', [memory]], ['RD', [deletion]]])
      if (!menu.has(choice)) return
      const action = ['U', 'RM', 'RD'].includes(choice) ? 'remove' : 'install'
      const selected = menu.get(choice) ?? installed(profile)
      const preview = execute(profile, action, false, undefined, selected)
      console.log(preview)
      if (!preview.startsWith('Preview only.')) return
      if ((await ui.question('  Type YES to ' + action + ': ')).trim() !== 'YES') return
      console.log(execute(profile, action, true, undefined, selected))
      console.log(action === 'install' ? 'Restart DSH. Try /checkpoint status in a new session.' : 'Restart DSH. Backups and copies are retained for rollback.')
    } finally { ui.close() }
    return
  }
  if (argv.length === 2 && argv[0] === '--rollback') return console.log(execute(profile, 'rollback', true, argv[1]))
  if (new Set(argv).size !== argv.length || argv.some(arg => !['--remove', '--apply', '--with-memory', '--with-delete'].includes(arg))) throw Error(help)
  const remove = argv.includes('--remove')
  const names = remove ? [] : [commands]
  if (argv.includes('--with-memory')) names.push(memory)
  if (argv.includes('--with-delete')) names.push(deletion)
  console.log(execute(profile, remove ? 'remove' : 'install', argv.includes('--apply'), undefined, names.length ? names : undefined))
}

module.exports = { execute }
if (require.main === module) start(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1 })
