import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

let captured
globalThis.window = {
  __ModuleLoader__: {
    load(definition) {
      captured = definition
    },
  },
}
await import(pathToFileURL(fileURLToPath(new URL('../client.js', import.meta.url))).href + '?test=1')
assert.equal(captured.id, '@local/session-delete')
const plugin = captured.factory(id => {
  if (id !== 'react') throw new Error('unexpected module: ' + id)
  return { createElement: (...args) => args }
})

function makeHarness() {
  const dictionaries = {}
  const slots = []
  const contributions = []
  const notices = []
  const sourceCalls = []
  const effects = []
  let refreshes = 0
  const sessions = {
    async refresh() {
      refreshes += 1
    },
  }
  const ctx = {
    effect(fn) {
      const disposer = fn()
      if (typeof disposer === 'function') effects.push(disposer)
      return disposer
    },
    locale: {
      register(ns, dicts) {
        dictionaries[ns] = dicts
        return () => {}
      },
      bind(ns) {
        return key => dictionaries[ns].en[key] ?? key
      },
    },
    slots: {
      inject(_key, callback) {
        return callback()
      },
      register(options, component) {
        slots.push({ options, component })
        return () => {}
      },
    },
    contextMenus: {
      register(contribution) {
        contributions.push(contribution)
        return () => {}
      },
      notify(text, success = false) {
        notices.push({ text, success })
      },
    },
    remoteAccess: {
      source(kind, id, action) {
        sourceCalls.push({ kind, id, action })
        return { getSnapshot: () => true }
      },
    },
    sessions,
    get(name) {
      if (name === 'registry') throw new Error('private registry must not be accessed')
      if (name === 'sessions') return sessions
      throw new Error('unexpected service: ' + name)
    },
  }
  plugin.apply(ctx)
  return { dictionaries, slots, contributions, notices, sourceCalls, effects, get refreshes() { return refreshes } }
}

test('client registers menus using only public plugin APIs', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /_disposables|ctx\.registry|getEffects\(|cordis\.effect|disableBuiltInWorkspaceDelete/)
  const harness = makeHarness()
  assert.equal(harness.slots.length, 1)
  assert.equal(harness.slots[0].options.name, 'contextMenu.icon')
  assert.equal(harness.slots[0].options.key, 'session-delete.trash')
  assert.equal(harness.contributions.length, 2)

  const sessionMenu = harness.contributions.find(item => item.target === 'session')
  const workspaceMenu = harness.contributions.find(item => item.target === 'workspace')
  assert.equal(workspaceMenu.order, 350)
  const sessionAction = sessionMenu.resolve({ sessionId: 'session-a', displayTitle: 'Chat' })[0]
  const workspaceAction = workspaceMenu.resolve({ workspaceId: 'ws-1', displayTitle: 'Project', path: 'C:/project' })[0]
  assert.equal(sessionAction.id, 'deletePermanently')
  assert.equal(sessionAction.label, 'Delete conversation permanently')
  assert.equal(workspaceAction.id, 'deletePermanently')
  assert.notEqual(workspaceAction.id, 'delete')
  assert.equal(workspaceAction.label, 'Delete workspace and conversations permanently')
  assert.equal(harness.dictionaries['session-delete'].en.busy.length > 0, true)
  assert.ok(harness.sourceCalls.some(call => call.kind === 'session' && call.action === 'workspace/archiveSession'))
  assert.ok(harness.sourceCalls.some(call => call.kind === 'workspace' && call.action === 'workspace/delete'))
})

test('workspace removal confirms the display title and refreshes the list', async () => {
  const harness = makeHarness()
  const menu = harness.contributions.find(item => item.target === 'workspace')
  const action = menu.resolve({ workspaceId: 'ws-1', displayTitle: 'Project display', path: 'C:/secret/path' })[0]
  const requests = []
  let confirmText
  const previousFetch = globalThis.fetch
  const previousConfirm = globalThis.window.confirm
  globalThis.fetch = async (url, options) => {
    requests.push({ url: String(url), headers: options.headers })
    if (requests.length === 1) {
      return new Response(JSON.stringify({
        token: 'token-1', count: 2, projects: 1, open: 0,
        title: 'Server title', path: 'C:/secret/path',
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return new Response(JSON.stringify({ deleted: ['session-a', 'session-a-side'], skipped: [], warnings: [] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    })
  }
  globalThis.window.confirm = text => {
    confirmText = text
    return true
  }
  try {
    await action.run()
  } finally {
    globalThis.fetch = previousFetch
    globalThis.window.confirm = previousConfirm
  }
  assert.match(confirmText, /Project display/)
  assert.doesNotMatch(confirmText, /secret\/path/)
  assert.equal(requests.length, 2)
  assert.equal(requests[0].headers['x-dsh-delete'], undefined)
  assert.equal(requests[1].headers['x-dsh-delete'], 'token-1')
  assert.equal(harness.notices.at(-1).text, 'Deleted conversations: 2.')
  assert.equal(harness.notices.at(-1).success, true)
  assert.equal(harness.refreshes, 1)
})

test('client maps busy errors to a localized message', async () => {
  const harness = makeHarness()
  const menu = harness.contributions.find(item => item.target === 'session')
  const action = menu.resolve({ sessionId: 'session-a', displayTitle: 'Chat' })[0]
  const previousFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'busy' }), {
    status: 409, headers: { 'content-type': 'application/json' },
  })
  try {
    await action.run()
  } finally {
    globalThis.fetch = previousFetch
  }
  assert.equal(harness.notices.at(-1).text, harness.dictionaries['session-delete'].en.busy)
  assert.equal(harness.notices.at(-1).success, false)
  assert.equal(harness.refreshes, 1)
})
