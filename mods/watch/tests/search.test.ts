import { expect, test } from 'claude-code/testing'
import { setLang } from '../hooks/i18n'
import { isQuery, readHits, searchScript } from '../hooks/search'
import { begin, configText, HOME, NOW, world } from './world'

setLang('zh')

const pane = { surface: 'desktop' as const, plugin: 'aiops-watch', component: 'Pane' as const, requestId: 'aiops-watch', props: { title: 'Scout', isFocused: false, bodyColumns: 100, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} } }
const text = (of: string) => ({ type: 'Text' as const, text: new RegExp(of) })
const T = (s: number) => `2026-12-04T08:5${s}:00.000000000Z`
const box = (name: string, extra: object = {}) => ({ name, project: '', state: 'Up 2 hours', isUp: true, ...extra })
const machine = (host: string, boxes: object[]) => ({ host, state: '已连接', isUp: true, isLost: false, boxes, stats: null, statsAt: 0, forecast: null, checks: [], certs: [] })
// 另一个窗口在监听：这个窗口只读 live.json，不连 ssh 监听，搜索仍然自己连。
const files = (machines: object[], targets: object[] = []) => ({
  [`${HOME}/config.json`]: configText(targets, { hosts: machines.map(m => (m as { host: string }).host) }),
  [`${HOME}/live.json`]: JSON.stringify({ at: NOW, machines }),
})

test('a search is 2 to 100 characters on one line; whatever it holds, the shell only ever sees it in single quotes', () => {
  expect([isQuery('a'), isQuery('ab'), isQuery('x'.repeat(100)), isQuery('x'.repeat(101)), isQuery('a\nrm -rf /'), isQuery('a\u0000b'), isQuery('a\tb')]).toEqual([false, true, true, false, false, false, false])
  const nasty = `it's $(reboot) \`id\` "x" \\ ; rm -rf / # $HOME`
  const script = searchScript([{ host: 'web-1', name: 'shop-api' }], nasty, '1h')
  expect(script.split('\n')[0]).toBe(`Q='it'\\''s $(reboot) \`id\` "x" \\ ; rm -rf / # $HOME'`)
  // 只出现在那一行；之后只用 "$Q"，交给 grep -F -e。
  expect(script.split('\n').slice(1).join('\n')).not.toContain('reboot')
  expect(script).toContain('grep -n -F -i -C 2 -e "$Q"')
  expect(script).toContain('$T $D logs --since 1h --timestamps shop-api')
})

test('services and files are searched too, each by what it is; a file has no times, so its last 20 000 lines', () => {
  const script = searchScript([{ host: 'web-1', name: 'api', source: { kind: 'service', ref: 'api.service' } }, { host: 'web-1', name: 'app', source: { kind: 'file', ref: '/var/log/app.log' } }], 'boom', '24h')
  expect(script).toContain("$T journalctl -u 'api.service' --since=-24h")
  expect(script).toContain("if [ -r '/var/log/app.log' ]; then $T tail -n 20000 '/var/log/app.log' | look app")
})

test('the answer is read into hits with the lines around them; unreadable sources and running out of time are said', () => {
  const out = [
    `shop-api 7-${T(1)} GET /cart`,
    `shop-api 8-${T(2)} order=8812 start`,
    `shop-api 9:${T(3)} order=8812 failed: card declined`,
    `shop-api 10-${T(4)} rollback`,
    'shop-api --',
    `worker 3:${T(5)} retry order=8812`,
    '=x redis',
    '=l',
    'not ours at all',
  ].join('\n')
  const r = readHits('web-1', out, '8812')
  // 第 8 行是前后文（`8-`），不是命中。
  expect(r.hits.map(h => [h.key, h.line.text, h.before.map(x => x.text), h.after.map(x => x.text)])).toEqual([
    ['web-1/shop-api/9', 'order=8812 failed: card declined', ['GET /cart', 'order=8812 start'], ['rollback']],
    ['web-1/worker/3', 'retry order=8812', [], []],
  ])
  expect(r.hits[0]!.line.level).toBe('error')
  expect([r.unread, r.isLate, r.isCut]).toEqual([['redis'], true, false])
  expect(readHits('web-1', Array.from({ length: 150 }, (_, n) => `a ${n + 1}:x`).join('\n'), 'x').isCut).toBe(true)
})

test('passwords, tokens and keys are hidden before they are shown; what the person searched for stays when it stands alone', () => {
  const trace = '4bf92f3577b34da6a3ce929d0e0e4736'
  const out = [
    `api 1:${T(1)} trace=${trace} login password=hunter2 Authorization: Bearer abcdefgh12345678`,
    `api 2:${T(2)} key ghp_abcdefghijklmnopqrstuvwxyz0123456789`,
  ].join('\n')
  expect(readHits('web-1', out, trace).hits[0]!.line.text).toBe(`trace=${trace} login password=[hidden] Authorization: Bearer [hidden]`)
  // 搜的词只是一段秘密里的一截：整段照样挡掉。
  expect(readHits('web-1', out, 'mnop').hits[1]!.line.text).toBe('key [hidden]')
})

test('from the servers page: one ssh a server, newest first, the lines around one on a press, and never a name the server made up', async ($, on) => {
  const w = world(on, {
    files: files([machine('web-1', [box('shop-api'), box('bad;name')]), machine('web-2', [box('worker')])]),
    isLocked: true,
    search: {
      'web-1': [`shop-api 8-${T(1)} begin\nshop-api 9:${T(2)} order=8812 failed\nshop-api 10-${T(3)} rollback\n=x redis\n`],
      'web-2': [`worker 3:${T(4)} retry order=8812\n`],
    },
  })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane)
  await ui.press({ key: 'search-range-24h' })
  await ui.input({ key: 'search-query', text: '  8812 ' })
  await w.clock.advance(100)
  const scripts = w.ssh.filter(s => s.script.includes('grep -n -F -i'))
  expect(scripts.map(s => s.host).sort()).toEqual(['web-1', 'web-2'])
  expect(scripts.every(s => s.script.startsWith(`Q='8812'`) && s.script.includes('--since 24h'))).toBe(true)
  expect(scripts.some(s => s.script.includes('bad;name'))).toBe(false)
  expect(await ui.find(text('^找到 2 条，最新的在前$'))).toBeDefined()
  expect(await ui.find(text('读不到 web-1/redis 的日志'))).toBeDefined()
  // web-2 的那条更新，排在前面。
  const rows = (await ui.findAll({ type: 'Button' })).map(b => String(b.props.label ?? '')).filter(l => l.startsWith('看 '))
  expect(rows).toEqual(['看 web-2/worker 这条的前后几行', '看 web-1/shop-api 这条的前后几行'])
  expect(await ui.find(text('^rollback$'))).toBeUndefined()
  await ui.press({ key: 'search-web-1/shop-api/9' })
  expect(await ui.find(text('^rollback$'))).toBeDefined()
  // 只搜一台：已经搜过，换了就重搜。
  await ui.press({ key: 'search-host-web-2' })
  await w.clock.advance(100)
  expect(w.ssh.filter(s => s.script.includes('grep -n -F -i')).slice(2).map(s => s.host)).toEqual(['web-2'])
  expect(await ui.find(text('^找到 1 条，最新的在前$'))).toBeDefined()
  // 什么都不写进文件。
  expect([...w.files.values()].some(f => f.includes('8812'))).toBe(false)
  await ui.press({ key: 'search-clear' })
  expect(await ui.find(text('找到'))).toBeUndefined()
  await ui.unmount()
})

test('a server that does not answer is said, and a search too short asks for more', async ($, on) => {
  const w = world(on, { files: files([machine('web-1', [box('shop-api')])]), isLocked: true, search: { 'web-1': ['', 255] } })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane)
  await ui.input({ key: 'search-query', text: 'x' })
  expect(await ui.find(text('搜索词要 2 到 100 个字'))).toBeDefined()
  await ui.input({ key: 'search-query', text: 'boom' })
  await w.clock.advance(100)
  expect(await ui.find(text('web-1 连不上或太慢，没搜到'))).toBeDefined()
  expect(await ui.find(text('没找到“boom”'))).toBeDefined()
  await ui.unmount()
})
