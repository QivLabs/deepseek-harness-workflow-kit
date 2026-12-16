// Only classify evidence the host has already supplied. No project imports, probes or shell calls.
const stacks = [
  ['Gradle', /(?:\.(?:kt|kts|gradle|java)|(?:^|\/)gradlew(?:\.bat)?)$/, 'Gradle unit tests'],
  ['JS/TS', /(?:\.[cm]?[jt]sx?|(?:^|\/)(?:package|tsconfig)\.json)$/, 'project JS/TS tests'],
  ['PHP', /(?:\.php|(?:^|\/)composer\.json)$/, 'PHPUnit or project tests'],
  ['Python', /(?:\.pyi?|(?:^|\/)(?:pyproject\.toml|requirements\.txt))$/, 'pytest or unittest'],
  ['Rust', /(?:\.rs|(?:^|\/)cargo\.toml)$/, 'Cargo tests'],
  ['SQL', /\.(?:sql|ddl)$/, 'SQL lint or isolated migration tests'],
]

export function technology(path) {
  if (typeof path !== 'string') return
  const file = path.replaceAll('\\', '/').toLowerCase()
  return stacks.find(([, pattern]) => pattern.test(file))?.[0]
}

// Recognize single invocations only. A shell pipeline can mask a failing exit status.
const checks = [
  ['Gradle', 'test', /^(?:gradlew?(?:\.bat)?) (?:[\w:.-]+ )*(?:[\w.-]+:|:)*test\w*/],
  ['Gradle', 'build', /^gradlew?(?:\.bat)? (?:[\w:.-]+ )*(?:[\w.-]+:|:)*(?:assemble|build|compile)\w*/],
  ['Gradle', 'lint', /^gradlew?(?:\.bat)? (?:[\w:.-]+ )*(?:[\w.-]+:|:)*lint\w*/],
  ['JS/TS', 'test', /^(?:(?:npm|pnpm|yarn|bun)(?:\.cmd)? (?:run )?test(?:[:\-][\w-]+)?|node --test|(?:npx )?(?:vitest|jest|playwright test))/],
  ['JS/TS', 'build', /^(?:npm|pnpm|yarn|bun)(?:\.cmd)? (?:run )?build/],
  ['JS/TS', 'lint', /^(?:(?:npm|pnpm|yarn|bun)(?:\.cmd)? (?:run )?(?:lint|typecheck)|(?:npx )?(?:tsc|eslint))/],
  ['PHP', 'test', /^(?:composer (?:run )?test|php artisan test|(?:php )?(?:vendor\/bin\/)?phpunit(?:\.bat)?)/],
  ['PHP', 'lint', /^(?:php -l|(?:vendor\/bin\/)?phpstan(?:\.bat)? analyse)/],
  ['Python', 'test', /^(?:pytest|(?:python[\d.]*|py) -m (?:pytest|unittest))/],
  ['Python', 'lint', /^(?:ruff check|(?:python[\d.]*|py) -m (?:compileall|py_compile|ruff check))/],
  ['Rust', 'test', /^cargo (?:test|nextest run)/],
  ['Rust', 'build', /^cargo build/],
  ['Rust', 'lint', /^cargo (?:check|clippy)/],
  ['SQL', 'lint', /^sqlfluff lint/],
  ['SQL', 'test', /^(?:sqitch verify|dbt test)/],
]

function classify(command) {
  if (typeof command !== 'string' || command.length > 2048 || /[^\w \t.:=\\/@-]/.test(command)) return
  const text = command.trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/\s+/g, ' ')
  if (/(?:^| )--(?:list-tests|list-suites|exclude-task|dryrun|co)(?: |$|=)/i.test(text)) return
  if (/^gradlew?(?:\.bat)? /.test(text) && / (?:-x|-m|(?:[\w:.-]*:)?(?:testClasses|tasks|help))(?: |$)/.test(text)) return
  if (/(?:^| )(?:--(?:help|version|list\w*|collect-only|dry-run|no-run|if-present)|-[hV])(?: |$|=)/i.test(text)) return
  if (/(?:^| )--(?:setup-plan|setup-only|fixtures(?:-per-test)?|markers|show-?config|show-only|describe|print-config|collectonly|trace-config|debug|explain|plan|whatif|dryrun|test-list)(?: |$|=)/i.test(text)) return
  if (/ (?:--co|-h|--list-[\w-]+|--listTests|--listOnly|--show-[\w-]+)(?: |$|=)/i.test(text)) return
  return checks.find(([, , pattern]) => {
    const match = pattern.exec(text)
    return match && (match[0].length === text.length || text[match[0].length] === ' ')
  })
}

// Compare lexical paths only. Never inspect a project or run a command to infer coverage.
function canonical(path) {
  const clean = path.replaceAll('\\', '/')
  const parts = []
  for (const part of clean.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') { if (!parts.length) return null; parts.pop() }
    else parts.push(part)
  }
  const value = (clean.startsWith('/') ? '/' : '') + parts.join('/')
  return /^[a-z]:/i.test(value) ? value.toLowerCase() : value
}

const pythonValueOptions = new Set([
  '-k', '-m', '-c', '-o', '-p', '-W', '--tb', '--maxfail', '--rootdir', '--confcutdir', '--ignore',
  '--ignore-glob', '--deselect', '--basetemp', '--junitxml', '--junit-xml', '--result-log', '--durations',
  '--durations-min', '--color', '--code-highlight', '--override-ini', '--log-level', '--log-format',
  '--log-date-format', '--log-cli-level', '--log-cli-format', '--log-cli-date-format', '--junitprefix',
  '--import-mode', '--capture', '--show-capture', '--html', '--rootdir', '--pluggy', '--trace-config',
])
const nodeValueOptions = new Set([
  '--test-name-pattern', '--test-skip-pattern', '--test-reporter', '--test-reporter-destination',
  '--test-concurrency', '--test-timeout', '--test-isolation', '--import', '--require', '-r', '--loader',
  '--experimental-loader', '--conditions', '-C', '--env-file', '--input-type', '--inspect-port',
])

function targetRoots(command, root) {
  const text = command.trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/\s+/g, ' ')
  let tokens, options
  if (/^pytest(?: |$)/.test(text)) {
    tokens = text.split(' ').slice(1)
    options = pythonValueOptions
  } else if (/^(?:python[\d.]*|py) -m pytest(?: |$)/.test(text)) {
    tokens = text.replace(/^(?:python[\d.]*|py) -m pytest ?/, '').split(' ').filter(Boolean)
    options = pythonValueOptions
  } else if (/^node --test(?: |$)/.test(text)) {
    tokens = text.replace(/^node --test ?/, '').split(' ').filter(Boolean)
    options = nodeValueOptions
  } else return []
  const targets = []
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (!token) continue
    if (token === '--') {
      targets.push(...tokens.slice(i + 1))
      break
    }
    if (token.startsWith('-')) {
      const name = token.split('=', 1)[0]
      if (!token.includes('=') && options.has(name)) i++
      continue
    }
    targets.push(token.replace(/::.*$/, ''))
  }
  return targets.filter(Boolean).map(target => {
    const clean = target.replace(/^\.\//, '').replace(/\/+$/, '')
    const parts = clean.split('/').filter(Boolean)
    const marker = parts.findIndex(part => /^(?:tests?|specs?|src)$/i.test(part))
    if (marker === 0) return root
    if (marker > 0) return canonical(root + '/' + parts.slice(0, marker).join('/'))
    const directory = /\.[^./]+$/.test(parts.at(-1) ?? '') ? parts.slice(0, -1) : parts
    if (!directory.length) return root
    const absolute = /^(?:[a-z]:)?\//i.test(target)
    return canonical((root && !absolute ? root + '/' : '') + directory.join('/'))
  }).filter(Boolean)
}

function scopeOf(command, base, workdir) {
  const absolute = path => /^(?:[a-z]:)?[\\/]/i.test(path)
  if (typeof base !== 'string' || typeof workdir !== 'string') return null
  let root = canonical(workdir && absolute(workdir) ? workdir : [base, workdir].filter(Boolean).join('/'))
  if (root === null) return null
  const text = command.replaceAll('\\', '/')
  const module = / (?:-p|--package|--workspace|-w|--filter|--prefix|--project-dir)[ =]([\w./-]+)/.exec(text)?.[1] ??
    / :?([\w.-]+(?::[\w.-]+)*):test\w*/.exec(text)?.[1]?.replaceAll(':', '/') ??
    /^(?:python[\d.]*|py) -m pytest +(?:\.\/)?([\w.-]+)\/(?:tests?|src)(?:\/| |$)/.exec(text.trim())?.[1] ??
    /^pytest +(?:\.\/)?([\w.-]+)\/(?:tests?|src)(?:\/| |$)/.exec(text.trim())?.[1]
  if (module) root = canonical((root && !absolute(module) ? root + '/' : '') + module)
  const targets = targetRoots(command, root)
  return targets.length ? targets : [root]
}

function statusOf(result, command) {
  const value = result.value
  if (value?.timedOut || value?.timeout === true) return 'timeout'
  if (result.isError || value?.cancelled || value?.signal) return 'failed'
  if (value?.kind === 'background' || value?.background || !Number.isInteger(value?.exitCode)) return 'unknown'
  if (value.exitCode !== 0) return 'failed'
  if (value.truncated || value.stdoutTruncated || value.stderrTruncated || value.isTruncated || value.outputTruncated || value.incomplete || value.completed === false) return 'unknown'
  const output = [value.stdout, value.stderr, value.output, ...(Array.isArray(result.content) ? result.content.map(b => b?.text) : [])]
    .filter(s => typeof s === 'string').join('\n').replace(/\x1b\[[\d;]*m/g, '')
  if (/\b(?:[1-9]\d* failed|failures?:\s*[1-9]|tests? failed|build failed|fail [1-9]\d*)\b/i.test(output)) return 'failed'
  if (/\b(?:output truncated|timed out|interrupted)\b/i.test(output)) return 'unknown'
  const cancellations = /\bcancell?ed\b/gi
  for (let match = cancellations.exec(output); match; match = cancellations.exec(output)) {
    const before = output.slice(Math.max(0, match.index - 8), match.index)
    const after = output.slice(match.index + match[0].length, match.index + match[0].length + 8)
    if (!/(?:^|\D)0\s*$/.test(before) && !/^\s*[:=]?\s*0(?:\D|$)/.test(after)) return 'unknown'
  }
  const positive = /\b(?:[1-9]\d* (?:passed|successful)|pass [1-9]\d*|ran [1-9]\d* tests?)\b/i.test(output)
  if (!positive && /--(?:passwithnotests|test-only)\b/i.test(command)) return 'unknown'
  if (!positive && /\b(?:no tests?|no test cases|no test files|0 (?:tests?|passed|collected)|tests?(?: run)?[: ]+\s*0|collected 0 items|ran 0 tests?|empty test suite|pass 0|no-source)\b/i.test(output)) return 'no tests'
  return 'exit 0'
}

export function createVerification() {
  const changed = new Map(), evidence = new Map()
  let revision = 0

  function edit(path) {
    revision++
    const stack = technology(path)
    if (!stack) return
    if (!changed.has(stack)) changed.set(stack, new Map())
    const files = changed.get(stack)
    if (files.size >= 256) files.set(null, revision)
    else files.set(canonical(path), revision)
  }

  function observe(command, result, started = revision, base = '', workdir = '') {
    const check = classify(command)
    if (!check) return
    const [stack, type] = check
    const roots = scopeOf(command, base, workdir)
    if (roots === null) return
    const key = JSON.stringify([stack, type, roots])
    if (started < (evidence.get(key)?.revision ?? 0)) return
    if (evidence.size >= 64 && !evidence.has(key)) evidence.delete(evidence.keys().next().value)
    evidence.delete(key)
    evidence.set(key, { stack, type, status: statusOf(result, command), revision: started, roots })
  }

  function summary() {
    const lines = []
    let pending = false
    for (const [stack, , hint] of stacks) {
      const files = changed.get(stack)
      if (!files) continue
      const entries = [...evidence.values()].filter(item => item.stack === stack)
      const states = new Set()
      let missing = false
      for (const [file, edited] of files) {
        const latest = new Map()
        for (const item of entries) {
          if (file === null) continue
          const absolute = /^(?:[a-z]:)?\//i.test(file)
          if (!item.roots.some(root => !root || !(absolute || file.includes('/')) ||
              file === root || file.startsWith(root.endsWith('/') ? root : root + '/'))) continue
          const prior = latest.get(item.type)
          if (!prior || prior.revision <= item.revision) latest.set(item.type, item)
        }
        let tested = false
        for (const item of latest.values()) {
          const stale = item.revision < edited
          states.add(item.type + ' ' + item.status + (stale ? ' before last edit' : ''))
          if (stale) continue
          if (item.type === 'test' || (stack === 'SQL' && item.type === 'lint')) tested = true
          if (item.status !== 'exit 0') pending = true
        }
        if (!tested) missing = true
      }
      if (missing) { states.add(hint + ' unverified'); pending = true }
      lines.push(stack + ': ' + [...states].join(', '))
    }
    return { text: lines.join('. '), pending }
  }
  return { edit, observe, summary, revision: () => revision }
}
