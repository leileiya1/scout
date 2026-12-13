import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { createHealth, isUrl, nameFor, parseCheck, probeScript, readChecks } from '../hooks/health'
import { setLang } from '../hooks/i18n'
import { parseConfig, watchScript } from '../hooks/targets'
import { worries } from '../hooks/view'
import { begin, cmd, configText, HOME, NOW, world } from './world'

setLang('zh')

const CONFIG = `${HOME}/config.json`
const MIN = 60_000
const API = { host: 'web-1', name: 'api', url: 'http://127.0.0.1:8080/health' }
const pane = { surface: 'desktop' as const, plugin: 'aiops-watch', component: 'Pane' as const, requestId: 'aiops-watch', props: { title: 'Scout', isFocused: false, bodyColumns: 100, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} } }
const text = (of: string) => ({ type: 'Text' as const, text: new RegExp(of) })
// 一次探测的结果行：curl 退出码、状态码、秒数。
const probe = (exit: number, code: string, seconds: string, name = 'api') => `=c ${name} ${exit} ${code} ${seconds}\n`

const listen = (on: On) => {
  const told: string[] = []
  on('ui.notify', (_$, x) => {
    told.push(x.text)
    return { value: { isSent: true as const, channel: 'client' as const } }
  })
  on('ui.cancelNotify', () => ({ value: { isSent: true } }))
  return told
}

test('only http and https addresses with plain characters: nothing the shell would read, no other scheme', () => {
  expect(isUrl('http://127.0.0.1:8080/health')).toBe(true)
  expect(isUrl('https://shop.example.com/healthz?deep=1&x=%20')).toBe(true)
  expect(isUrl('http://[::1]:9000/')).toBe(true)
  for (const bad of ["http://x/'; rm -rf / '", 'http://x/$(id)', 'http://x/a b', 'ftp://x/', 'file:///etc/passwd', 'http://x:70000/', 'http://x/`id`', 'http://x/"', 'http://x/\\'])
    expect([bad, isUrl(bad)]).toEqual([bad, false])
  expect(nameFor('http://127.0.0.1:8080/health')).toBe('port-8080')
  expect(nameFor('https://shop.example.com/healthz')).toBe('shop')
  expect(parseCheck('web-1 http://127.0.0.1:8080/health name=api')).toEqual(API)
  expect(parseCheck('web-1 http://x/a extra')).toBeNull()
  // 配置里不合格的丢掉，同名的只留第一个。
  expect(readChecks([API, { ...API, url: 'http://other/' }, { host: 'web-1', name: 'bad', url: "http://x/'" }, 'junk'])).toEqual([API])
  expect(parseConfig(configText([], { hosts: ['web-1'], checks: [API] }))!.checks).toEqual([API])
})

test('the address goes to curl in single quotes, on the server, every 30 s, in the one watching connection', () => {
  const script = watchScript([], {}, [API])
  expect(script).toContain(`probe api 'http://127.0.0.1:8080/health' &`)
  expect(script).toContain('sleep 30')
  expect(script).toContain('--max-time 10')
  expect(probeScript([])).toBe('')
  expect(watchScript([], {})).not.toContain('probe()')
})

test('down after two failures in a row, slow after three slow answers, up again at the first answer', () => {
  const h = createHealth([API])
  const state = () => h.states()[0]!
  expect(h.read(probe(0, '200', '0.085'), 1)).toBe(true)
  expect(state()).toMatchObject({ state: 'up', code: 200, ms: 85 })
  // 一次失败：什么都不改，面板上仍是上次成功的结果。
  h.read(probe(7, '000', '0.001'), 2)
  expect(state()).toMatchObject({ state: 'up', code: 200, ms: 85 })
  h.read(probe(7, '000', '0.001'), 3)
  expect(state()).toMatchObject({ state: 'down', why: '连接被拒绝', since: 3 })
  h.read(probe(0, '200', '0.090'), 4)
  expect(state()).toMatchObject({ state: 'up', since: 4 })
  for (const at of [5, 6]) h.read(probe(0, '200', '2.5'), at)
  expect(state().state).toBe('up')
  h.read(probe(0, '200', '2.5'), 7)
  expect(state()).toMatchObject({ state: 'slow', ms: 2500 })
  // 返回错误码也是失败；没有 curl 时直接说查不了。
  for (const at of [8, 9]) h.read(probe(0, '503', '0.01'), at)
  expect(state()).toMatchObject({ state: 'down', why: '返回 503' })
  h.read('=c api nocurl', 10)
  expect(state()).toMatchObject({ state: 'nocurl', why: '服务器上没有 curl，查不了' })
  // 别的行不认；不认识的检查名认得格式但不记。
  expect(h.read('=h cpu', 11)).toBe(false)
  expect(h.read(probe(0, '200', '0.1', 'other'), 11)).toBe(true)
})

test('a service that stops answering: on the card, among the servers that need a look, on the timeline and notified once', async ($, on) => {
  const told = listen(on)
  const w = world(on, { files: { [CONFIG]: configText([], { hosts: ['web-1'], checks: [API] }) }, stay: { 'web-1': '~\n' + probe(0, '200', '0.085') + probe(28, '000', '10.0') + probe(28, '000', '10.0') } })
  await $.session.start(begin)
  await w.clock.advance(1000)
  expect(w.ssh[0]!.script).toContain(`probe api 'http://127.0.0.1:8080/health' &`)
  // 只有一台时卡片本来就是展开的。
  const ui = await $.ui.mount(pane)
  expect(await ui.find(text('api 没有响应（10 秒没响应）'))).toBeDefined()
  expect(await ui.find(text('^http://127.0.0.1:8080/health$'))).toBeDefined()
  const events = JSON.parse(w.files.get(`${HOME}/events.json`)!) as { host: string; box: string; text: string; kind: string }[]
  expect(events.filter(e => e.kind.startsWith('check-')).map(e => [e.host, e.box, e.text])).toEqual([['web-1', 'api', '没有响应（10 秒没响应）']])
  expect(told.filter(x => x.includes('api'))).toEqual(['web-1 · api 没有响应（10 秒没响应）'])
  const d = new Date(NOW)
  expect(await ui.find(text(`^没有响应 · 10 秒没响应 · ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} 起$`))).toBeDefined()
  await ui.unmount()
})

test('under maintenance a check that fails is shown but not notified, and the server is not among those that need a look', async ($, on) => {
  const told = listen(on)
  const maintenance = { 'web-1': { from: NOW - MIN, until: NOW + 60 * MIN } }
  const w = world(on, { files: { [CONFIG]: configText([], { hosts: ['web-1'], checks: [API], maintenance }) }, stay: { 'web-1': '~\n' + probe(7, '000', '0') + probe(7, '000', '0') } })
  await $.session.start(begin)
  await w.clock.advance(1000)
  expect(told).toEqual([])
  const ui = await $.ui.mount(pane)
  expect(await ui.find(text('^没有响应 · 连接被拒绝 · '))).toBeDefined()
  await ui.unmount()
  const down = { host: 'web-1', state: '', isUp: true, isLost: false, boxes: [], stats: null, statsAt: 0, forecast: null, certs: [], checks: [{ name: 'api', url: API.url, state: 'down' as const, code: 0, ms: null, why: '连接被拒绝', since: 1 }] }
  expect(worries({ machines: [down], isPaused: false, maintenance: new Map([['web-1', NOW]]) })).toEqual([])
  expect(worries({ machines: [down], isPaused: false })[0]!.reasons[0]!.key).toBe('check:api')
})

test('/scout health tries the address once, only on a connected server, and the panel can take one away', async ($, on) => {
  const w = world(on, { files: { [CONFIG]: configText([], { hosts: ['web-1'] }) }, health: probe(0, '200', '0.012') })
  const config = () => JSON.parse(w.files.get(CONFIG)!)
  await $.session.start(begin)
  await w.clock.advance(1000)
  expect((await $.command.run(cmd('health web-1 http://127.0.0.1:8080/health name=api'))).text).toBe('已添加健康检查 web-1/api：现在返回 200，12 ms。之后每 30 秒查一次')
  expect(config().checks).toEqual([API])
  // 试探的那一次也只把地址放在单引号里交给 curl。
  expect(w.ssh.find(s => s.script.includes('%{http_code}'))!.script).toContain(`'http://127.0.0.1:8080/health'`)
  // 换了检查，连接重连，新脚本里带上它。
  await w.clock.advance(1000)
  expect(w.ssh.filter(s => s.script.includes('probe()')).at(-1)!.script).toContain(`probe api 'http://127.0.0.1:8080/health' &`)
  expect((await $.command.run(cmd('health lab http://127.0.0.1/'))).text).toContain('lab 还没连接')
  expect((await $.command.run(cmd("health web-1 http://x/'$(id)'"))).text).toContain('写法不对')
  expect(config().checks).toEqual([API])
  const ui = await $.ui.mount(pane)
  await ui.press({ key: 'health-remove-web-1-api' })
  await w.clock.advance(20_000)
  expect(config().checks).toEqual([])
  const audit = w.files.get(`${HOME}/audit.json`) ?? ''
  expect(audit).toContain('加了健康检查 web-1/api（http://127.0.0.1:8080/health）')
  expect(audit).toContain('删掉了健康检查 web-1/api')
  await ui.unmount()
})
