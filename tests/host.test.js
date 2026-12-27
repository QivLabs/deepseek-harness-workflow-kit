import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { apply } from '../index.js'

function snapshot(id, options = {}) {
  const header = {
    id, createdAt: options.createdAt ?? 1, version: 4, isSeeded: false,
    ...(options.origin === undefined ? {} : { origin: options.origin }),
    ...(options.parentSession === undefined ? {} : { parentSession: options.parentSession }),
  }
  return {
    header,
    revision: options.revision ?? 'r1',
    ...(options.location === undefined ? {} : { location: options.location }),
  }
}

function live(id, options = {}) {
  return {
    header: {
      id, createdAt: options.createdAt ?? 1, version: 4, isSeeded: false,
      ...(options.origin === undefined ? {} : { origin: options.origin }),
      ...(options.parentSession === undefined ? {} : { parentSession: options.parentSession }),
    },
  }
}

function workspace(id, sessionIds, title = 'Test workspace') {
  return { id, title, defaultEnvironmentId: 'env-1', sessionIds: [...sessionIds] }
}

function deletionSet(state, rootId) {
  const headers = [
    ...state.snapshots.map(item => item.header),
    ...state.live.values().map(session => session.header),
  ]
  const children = new Map()
  for (const header of headers) {
    if (header.parentSession === undefined) continue
    if (header.origin !== 'subagent' && header.origin !== 'side') continue
    const list = children.get(header.parentSession) ?? []
    list.push(header.id)
    children.set(header.parentSession, list)
  }
  const result = [rootId]
  const seen = new Set(result)
  for (let index = 0; index < result.length; index += 1) {
    for (const child of children.get(result[index]) ?? []) {
      if (seen.has(child)) continue
      seen.add(child)
      result.push(child)
    }
  }
  return result
}

async function nativeDelete(state, rootId) {
  const headers = new Map([
    ...state.snapshots.map(item => [item.header.id, item.header]),
    ...Array.from(state.live.values()).map(session => [session.header.id, session.header]),
  ])
  const header = headers.get(rootId)
  if (header === undefined) {
    const error = new Error('unknown')
    error.name = 'WorkspaceUnknownSessionError'
    throw error
  }
  if (header.origin === 'subagent' && header.parentSession !== undefined && headers.has(header.parentSession)) {
    const error = new Error('origin')
    error.name = 'WorkspaceSessionDeleteOriginError'
    throw error
  }
  const ids = deletionSet(state, rootId)
  for (const id of [...ids].reverse()) {
    const item = state.snapshots.find(candidate => candidate.header.id === id)
    if (item?.location?.path !== undefined) {
      await rm(dirname(item.location.path), { recursive: true, force: true })
    }
    state.snapshots = state.snapshots.filter(candidate => candidate.header.id !== id)
    state.live.delete(id)
  }
  return ids
}

function harness(options = {}) {
  const state = {
    snapshots: options.snapshots ?? [],
    live: new Map((options.live ?? []).map(session => [session.header.id, session])),
    workspaces: new Map((options.workspaces ?? []).map(item => [item.id, item])),
    environments: new Map(options.environments ?? [['env-1', '/tmp/test-workspace']]),
    agents: new Map(options.agents ?? []),
    deleteSessionCalls: [],
    workspaceDeletes: [],
    cacheDeletes: [],
    flushCalls: 0,
    warnings: [],
  }
  let route
  const services = {
    connection: {
      fetch: {
        register(input) {
          route = input
          return async () => {}
        },
      },
    },
    // Deliberately no private root or acquireLease: these are the public
    // SessionPersistence members the plugin is allowed to use.
    sessionPersistence: {
      async list() { return [...state.snapshots] },
      async flush() {
        state.flushCalls += 1
        if (options.flushFailure) throw new Error('flush failed')
      },
    },
    workspaceRegistry: {
      get(id) { return state.workspaces.get(id) },
      list() { return [...state.workspaces.values()] },
      environments: { mainDirectory(id) { return state.environments.get(id) } },
      async delete(id) {
        state.workspaceDeletes.push(id)
        return state.workspaces.delete(id)
      },
      async deleteSession(id) {
        state.deleteSessionCalls.push(id)
        if (options.deleteSession) return options.deleteSession(id, state, nativeDelete)
        return nativeDelete(state, id)
      },
    },
    sessions: {
      get(id) { return state.live.get(id) },
      list() { return [...state.live.values()] },
      async flush() { state.flushCalls += 1 },
    },
    agents: {
      get(id) { return state.agents.get(id) },
    },
    sessionProjectionCache: {
      table: {
        async delete(id) { state.cacheDeletes.push(id) },
      },
    },
  }
  const ctx = {
    registry: options.registry,
    get(key) {
      if (key === 'registry') throw new Error('private registry service used')
      return services[key]
    },
    effect(fn) { return fn() },
    logger: { warn(message) { state.warnings.push(message) } },
  }
  apply(ctx)
  assert.ok(route, 'route registered')
  return { route, state, services }
}

async function call(instance, { scope, sessionId, workspaceId, token }) {
  const params = new URLSearchParams({ scope })
  if (sessionId !== undefined) params.set('sessionId', sessionId)
  if (workspaceId !== undefined) params.set('workspaceId', workspaceId)
  const response = await instance.route.fetch(new Request('http://127.0.0.1/api/session.delete?' + params, {
    method: 'POST',
    headers: token === undefined ? {} : { 'x-dsh-delete': token },
  }))
  return { status: response.status, body: await response.json() }
}

async function preview(instance, target) {
  const result = await call(instance, target)
  assert.equal(result.status, 200, JSON.stringify(result.body))
  assert.match(result.body.token, /^[0-9a-f-]{36}$/)
  return result.body
}

async function exists(path) {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

test('preview includes subagent and side descendants and uses public persistence', async () => {
  const root = 'session-root'
  const instance = harness({
    snapshots: [
      snapshot(root),
      snapshot('session-sub', { origin: 'subagent', parentSession: root }),
      snapshot('session-side', { origin: 'side', parentSession: root }),
      snapshot('session-sub-side', { origin: 'side', parentSession: 'session-sub' }),
      snapshot('session-fork', { parentSession: root }),
    ],
    live: [live(root)],
  })
  const result = await preview(instance, { scope: 'session', sessionId: root })
  assert.equal(result.count, 4)
  assert.equal(result.open, 1)
  assert.ok(instance.state.flushCalls >= 1)
  assert.deepEqual(instance.state.deleteSessionCalls, [])
})

test('session confirmation delegates to deleteSession once and cleans only derived data', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'session-delete-host-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const bucket = join(base, 'sessions', 'bucket')
  const root = 'session-root'
  const keep = 'session-keep'
  const ids = [root, 'session-sub', 'session-side']
  const location = (id) => ({ kind: 'jsonl', path: join(bucket, id, 'session.v4.jsonl') })
  for (const id of ids) {
    await mkdir(dirname(location(id).path), { recursive: true })
  }
  await mkdir(dirname(location(keep).path), { recursive: true })

  const onlyRoot = 'a'.repeat(64)
  const shared = 'b'.repeat(64)
  const imageLine = (hex) => JSON.stringify({
    type: 'user/message',
    data: { blocks: [{ type: 'image', attachmentId: 'sha256:' + hex, mediaType: 'image/png' }] },
  })
  await writeFile(location(root).path, imageLine(onlyRoot) + '\n' + imageLine(shared) + '\n')
  await writeFile(location('session-sub').path, '')
  await writeFile(location('session-side').path, '')
  await writeFile(location(keep).path, imageLine(shared) + '\n')
  for (const hex of [onlyRoot, shared]) {
    const path = join(base, 'attachments', 'v1', 'objects', hex.slice(0, 2), hex)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, 'attachment')
  }
  for (const id of [root, 'session-sub', 'session-side', keep]) {
    const path = join(base, 'artifacts', id, 'out.txt')
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, 'artifact')
  }

  const instance = harness({
    snapshots: [
      snapshot(root, { location: location(root) }),
      snapshot('session-sub', { origin: 'subagent', parentSession: root, location: location('session-sub') }),
      snapshot('session-side', { origin: 'side', parentSession: root, location: location('session-side') }),
      snapshot(keep, { location: location(keep) }),
    ],
  })
  const planned = await preview(instance, { scope: 'session', sessionId: root })
  assert.equal(planned.count, 3)
  const result = await call(instance, { scope: 'session', sessionId: root, token: planned.token })
  assert.equal(result.status, 200, JSON.stringify(result.body))
  assert.deepEqual(result.body.deleted, [root, 'session-sub', 'session-side'])
  assert.deepEqual(result.body.skipped, [])
  assert.deepEqual(result.body.warnings, [])
  assert.deepEqual(instance.state.deleteSessionCalls, [root])
  assert.deepEqual(instance.state.workspaceDeletes, [])
  for (const id of ids) assert.equal(await exists(join(bucket, id)), false, id + ' log removed')
  assert.equal(await exists(join(bucket, keep)), true)
  assert.equal(await exists(join(base, 'attachments', 'v1', 'objects', onlyRoot.slice(0, 2), onlyRoot)), false)
  assert.equal(await exists(join(base, 'attachments', 'v1', 'objects', shared.slice(0, 2), shared)), true)
  for (const id of ids) {
    assert.equal(await exists(join(base, 'artifacts', id)), false)
    assert.ok(instance.state.cacheDeletes.includes(id))
  }
  assert.equal(await exists(join(base, 'artifacts', keep)), true)
  assert.ok(instance.state.flushCalls >= 1)
})

test('workspace confirmation deletes each owning session root then the workspace', async () => {
  const instance = harness({
    snapshots: [
      snapshot('session-a'),
      snapshot('session-a-side', { origin: 'side', parentSession: 'session-a' }),
      snapshot('session-b'),
      snapshot('session-b-sub', { origin: 'subagent', parentSession: 'session-b' }),
      snapshot('session-other'),
    ],
    workspaces: [workspace('ws-1', ['session-a', 'session-b'])],
  })
  const planned = await preview(instance, { scope: 'workspace', workspaceId: 'ws-1' })
  assert.equal(planned.count, 4)
  assert.equal(planned.projects, 1)
  const result = await call(instance, { scope: 'workspace', workspaceId: 'ws-1', token: planned.token })
  assert.equal(result.status, 200, JSON.stringify(result.body))
  assert.deepEqual(instance.state.deleteSessionCalls, ['session-a', 'session-b'])
  assert.deepEqual(instance.state.workspaceDeletes, ['ws-1'])
  assert.deepEqual(new Set(result.body.deleted), new Set(['session-a', 'session-a-side', 'session-b', 'session-b-sub']))
  assert.deepEqual(result.body.skipped, [])
  assert.equal(instance.state.workspaces.has('ws-1'), false)
  assert.ok(instance.state.snapshots.some(item => item.header.id === 'session-other'))
})

test('workspace registration stays when any owning session cannot be deleted', async () => {
  const instance = harness({
    snapshots: [
      snapshot('session-a'),
      snapshot('session-a-side', { origin: 'side', parentSession: 'session-a' }),
      snapshot('session-b'),
      snapshot('session-b-sub', { origin: 'subagent', parentSession: 'session-b' }),
    ],
    workspaces: [workspace('ws-1', ['session-a', 'session-b'])],
    deleteSession(id, state, native) {
      if (id === 'session-b') {
        const error = new Error('still releasing')
        error.name = 'WorkspaceSessionReleaseTimeoutError'
        throw error
      }
      return native(state, id)
    },
  })
  const planned = await preview(instance, { scope: 'workspace', workspaceId: 'ws-1' })
  const result = await call(instance, { scope: 'workspace', workspaceId: 'ws-1', token: planned.token })
  assert.equal(result.status, 200, JSON.stringify(result.body))
  assert.deepEqual(result.body.deleted, ['session-a', 'session-a-side'])
  assert.deepEqual(result.body.skipped, ['session-b', 'session-b-sub'])
  assert.ok(result.body.warnings.includes('session-busy'))
  assert.ok(result.body.warnings.includes('workspace-changed'))
  assert.deepEqual(instance.state.workspaceDeletes, [])
  assert.equal(instance.state.workspaces.has('ws-1'), true)
})

test('confirmation expires without deleting anything', async () => {
  const instance = harness({ snapshots: [snapshot('session-a')] })
  const realNow = Date.now
  let now = 1_000_000
  Date.now = () => now
  try {
    const planned = await preview(instance, { scope: 'session', sessionId: 'session-a' })
    now += 120001
    const result = await call(instance, { scope: 'session', sessionId: 'session-a', token: planned.token })
    assert.equal(result.status, 409)
    assert.equal(result.body.error, 'changed')
  } finally {
    Date.now = realNow
  }
  assert.deepEqual(instance.state.deleteSessionCalls, [])
})

test('changed history invalidates the confirmation', async () => {
  const instance = harness({ snapshots: [snapshot('session-a', { revision: 'r1' })] })
  const planned = await preview(instance, { scope: 'session', sessionId: 'session-a' })
  instance.state.snapshots[0].revision = 'r2'
  const result = await call(instance, { scope: 'session', sessionId: 'session-a', token: planned.token })
  assert.equal(result.status, 409)
  assert.equal(result.body.error, 'changed')
  assert.deepEqual(instance.state.deleteSessionCalls, [])
})

test('two open previews keep independent tokens', async () => {
  const instance = harness({ snapshots: [snapshot('session-a'), snapshot('session-b')] })
  const first = await preview(instance, { scope: 'session', sessionId: 'session-a' })
  await preview(instance, { scope: 'session', sessionId: 'session-b' })
  const result = await call(instance, { scope: 'session', sessionId: 'session-a', token: first.token })
  assert.equal(result.status, 200, JSON.stringify(result.body))
  assert.deepEqual(result.body.deleted, ['session-a'])
  assert.deepEqual(instance.state.deleteSessionCalls, ['session-a'])
  assert.ok(instance.state.snapshots.some(item => item.header.id === 'session-b'))
})

test('a second confirmation is rejected while one is running', async () => {
  let release
  const gate = new Promise(resolve => { release = resolve })
  let entered
  const started = new Promise(resolve => { entered = resolve })
  const instance = harness({
    snapshots: [snapshot('session-a'), snapshot('session-b')],
    async deleteSession(id, state, native) {
      if (id === 'session-a') {
        entered()
        await gate
      }
      return native(state, id)
    },
  })
  const first = await preview(instance, { scope: 'session', sessionId: 'session-a' })
  const second = await preview(instance, { scope: 'session', sessionId: 'session-b' })
  const running = call(instance, { scope: 'session', sessionId: 'session-a', token: first.token })
  await started
  const blocked = await call(instance, { scope: 'session', sessionId: 'session-b', token: second.token })
  assert.equal(blocked.status, 409)
  assert.equal(blocked.body.error, 'busy')
  release()
  const done = await running
  assert.equal(done.status, 200, JSON.stringify(done.body))
  assert.deepEqual(instance.state.deleteSessionCalls, ['session-a'])
})

test('an idle live session is released before the official deletion', async () => {
  const effectSymbol = Symbol.for('cordis.effect')
  let canceled
  let instance
  const disposeLifecycle = async () => {
    instance.state.live.delete('session-live')
  }
  disposeLifecycle[effectSymbol] = { label: 'agentLoop.lifecycle(session-live)' }
  const registry = {
    *values() {
      yield {
        fibers: [{
          getEffects: () => [{ label: 'agentLoop.lifecycle(session-live)' }],
          _disposables: [disposeLifecycle],
        }],
      }
    },
  }
  instance = harness({
    snapshots: [snapshot('session-live')],
    live: [live('session-live')],
    agents: [['session-live', { cancel(cause) { canceled = cause } }]],
    registry,
  })
  const planned = await preview(instance, { scope: 'session', sessionId: 'session-live' })
  assert.equal(planned.open, 1)
  const result = await call(instance, { scope: 'session', sessionId: 'session-live', token: planned.token })
  assert.equal(result.status, 200, JSON.stringify(result.body))
  assert.deepEqual(result.body.deleted, ['session-live'])
  assert.deepEqual(result.body.skipped, [])
  assert.deepEqual(canceled, { kind: 'disposed' })
  assert.equal(instance.state.live.has('session-live'), false)
  assert.deepEqual(instance.state.deleteSessionCalls, ['session-live'])
})

test('a live session without a resolvable Agent stays open and is not deleted', async () => {
  const instance = harness({ snapshots: [snapshot('session-live')], live: [live('session-live')] })
  const planned = await preview(instance, { scope: 'session', sessionId: 'session-live' })
  const result = await call(instance, { scope: 'session', sessionId: 'session-live', token: planned.token })
  assert.equal(result.status, 409)
  assert.equal(result.body.error, 'session-open')
  assert.deepEqual(result.body.open, ['session-live'])
  assert.deepEqual(instance.state.deleteSessionCalls, [])
})

test('preview reports invalid and missing targets', async () => {
  const instance = harness({ snapshots: [snapshot('session-a')] })
  assert.deepEqual(await call(instance, { scope: 'other' }), { status: 400, body: { error: 'invalid' } })
  assert.deepEqual(await call(instance, { scope: 'session', sessionId: 'session-missing' }), { status: 404, body: { error: 'missing' } })
  assert.deepEqual(await call(instance, { scope: 'workspace', workspaceId: 'ws-missing' }), { status: 404, body: { error: 'missing' } })
})
