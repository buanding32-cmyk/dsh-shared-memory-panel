import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { apply } from '../host.js'
import { optionsFromEnv, startDashboard } from '../server.mjs'

function request(url, endpoint = '', options) {
  return fetch(new URL(endpoint, url), options)
}

test('demo shows only synthetic Codex and DSH records and the sample artifact', async t => {
  const dashboard = await startDashboard()
  t.after(dashboard.close)
  const page = await request(dashboard.url)
  assert.equal(page.status, 200)
  assert.match(await page.text(), /协作看板/)
  const response = await request(dashboard.url, 'api/collaboration')
  const { mode, messages } = await response.json()
  assert.equal(mode, 'demo')
  assert.equal(messages.length, 5)
  assert.ok(messages.every(message => message.id.startsWith('demo-')))
  assert.match(await (await request(dashboard.url, 'api/file?id=demo-report')).text(), /虚构示例/)
  assert.equal((await request(dashboard.url, 'api/file?id=demo-missing')).status, 404)
  assert.equal((await request(dashboard.url, '/api/collaboration')).status, 404)
  assert.equal((await request(dashboard.url, 'api/collaboration', { method: 'POST' })).status, 404)
  assert.match(response.headers.get('referrer-policy'), /no-referrer/)
})

test('live compatibility, filters, artifact allowlist, and recovery after a bad update', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'panel test 中文 '))
  t.after(() => rm(root, { recursive: true, force: true }))
  const files = path.join(root, '成果 文件')
  const allowed = path.join(files, '核对.txt')
  const outside = path.join(root, 'outside.txt')
  const contexts = path.join(root, 'contexts.json')
  const agents = path.join(root, 'agents')
  await mkdir(files)
  await mkdir(agents)
  await writeFile(allowed, 'sample result')
  await writeFile(outside, 'should not be served')
  const store = { contexts: [
    { id: '11111111', agent: 'codex', type: 'handoff', to: 'dsh', createdAt: '2026-11-18T01:00:00Z',
      content: 'Legacy handoff', relatedFiles: [allowed, outside] },
    { id: '22222222', from: 'dsh', type: 'handoff', to: 'codex', timestamp: '2026-11-18T01:20:00Z',
      content: 'Completed handoff', replyTo: '11111111' },
    { id: '33333333', from: 'codex', kind: 'handoff', to: 'dsh', timestamp: '2026-11-18T01:30:00Z',
      content: 'Internal test', namespace: 'proj-setup-test' },
    null,
  ] }
  await writeFile(contexts, '\uFEFF' + JSON.stringify(store))
  await writeFile(path.join(agents, '2026-11-18.md'), [
    '## 09:22:00 | user → dsh | note', 'private user message',
    '## 09:23:00 | dsh → devin | note', 'other agent message',
    '## 09:24:00 | codex → dsh | decision', 'Confirmed decision', 'ref: 22222222',
  ].join('\n'))
  const dashboard = await startDashboard({ dataDir: root, artifactDirs: [files] })
  t.after(dashboard.close)
  async function read() {
    return request(dashboard.url, 'api/collaboration')
  }
  const data = await (await read()).json()
  assert.equal(data.mode, 'live')
  assert.deepEqual(data.messages.map(message => message.kind), ['handoff', 'answer', 'decision'])
  assert.equal(data.messages[1].replyTo, '11111111')
  const [included, excluded] = data.messages[0].files
  assert.equal(included.open, true)
  assert.equal(excluded.open, false)
  assert.equal((await request(dashboard.url, 'api/file?id=' + excluded.id)).status, 404)
  const download = await request(dashboard.url, 'api/file?id=' + included.id)
  assert.match(download.headers.get('content-disposition'), /^inline/)
  assert.equal(await download.text(), 'sample result')
  await writeFile(contexts, '')
  assert.equal((await read()).status, 503)
  await writeFile(contexts, JSON.stringify({ contexts: [] }))
  assert.equal((await read()).status, 200)
  assert.equal((await (await read()).json()).messages.length, 1)
})

test('empty or missing data and occupied ports are distinguished', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'panel empty '))
  t.after(() => rm(root, { recursive: true, force: true }))
  await assert.rejects(startDashboard({ dataDir: path.join(root, 'missing') }), /无法读取/)
  const dashboard = await startDashboard({ dataDir: root })
  t.after(dashboard.close)
  assert.equal((await request(dashboard.url, 'api/collaboration')).status, 503)
  await writeFile(path.join(root, 'contexts.json'), '{"contexts":[]}')
  assert.deepEqual(await (await request(dashboard.url, 'api/collaboration')).json(), { mode: 'live', messages: [] })
  await assert.rejects(startDashboard({ port: Number(new URL(dashboard.url).port) }), { code: 'EADDRINUSE' })
  assert.throws(() => optionsFromEnv({ DSH_COLLAB_PORT: 'NaN' }))
  assert.throws(() => optionsFromEnv({ DSH_COLLAB_PROJECT_ROOTS: '[]' }))
})

test('DSH route authenticates, starts one local server, and releases it', async () => {
  let handler
  let cleanup
  let routeRemoved = false
  apply({
    effect(callback) { cleanup = callback() },
    webServer: { register(route) {
      assert.equal(route.path, '/shared-memory-panel/open')
      handler = route.handler
      return () => { routeRemoved = true }
    } },
    connection: { requestRejection(req) { return req.authorized ? undefined : true } },
  })
  async function open(method, authorized) {
    let code
    let data
    await handler({ method, authorized }, {
      writeHead(status) { code = status },
      end(body) { data = JSON.parse(body) },
    })
    return { code, data }
  }
  let url
  try {
    assert.equal((await open('POST', false)).code, 403)
    assert.equal((await open('GET', true)).code, 405)
    const [first, second] = await Promise.all([open('POST', true), open('POST', true)])
    assert.equal(first.code, 200)
    assert.equal(first.data.url, second.data.url)
    url = first.data.url
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]{48}\/$/)
  } finally {
    cleanup()
  }
  assert.equal(routeRemoved, true)
  await new Promise(resolve => setImmediate(resolve))
  await assert.rejects(request(url))
})

test('Better Sidebar registers the expected tab', () => {
  let definition
  runInNewContext(readFileSync(new URL('../client.js', import.meta.url), 'utf8'), {
    window: { __ModuleLoader__: { load: value => { definition = value } } },
  })
  assert.equal(definition.id, 'dsh-shared-memory-panel')
  let tab
  definition.factory(() => assert.fail('eager client dependency')).apply({ inject(services, callback) {
    assert.equal(services.join(','), 'betterSidebar')
    callback({ effect: activate => activate(), betterSidebar: { registerTab(value) { tab = value } } })
  } })
  assert.equal(tab.id, 'shared-memory-panel:dashboard')
  assert.equal(typeof tab.component, 'function')
})
