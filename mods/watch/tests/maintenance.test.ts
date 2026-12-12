import { expect, test, type Engine } from 'claude-code/testing'
import type { On } from 'claude-code'
import { changed } from '../hooks/audit'
import { setLang } from '../hooks/i18n'
import { maintain, maintaining, readMaintenance } from '../hooks/maintenance'
import { parseConfig } from '../hooks/targets'
import { begin, cmd, configText, down, hello, HOME, log, NOW, target, trace, world } from './world'

setLang('zh')

const CONFIG = `${HOME}/config.json`
const MIN = 60_000
// 覆盖测试日志时间（10:00）的一段维护。
const AROUND_LOGS = { from: Date.parse('2026-12-04T09:59:00Z'), until: Date.parse('2026-12-04T10:30:00Z') }
const pane = { surface: 'desktop' as const, plugin: 'aiops-watch', component: 'Pane' as const, requestId: 'aiops-watch', props: { title: 'Scout', isFocused: false, bodyColumns: 100, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} } }

const listen = (on: On) => {
  const told: string[] = []
  on('ui.notify', (_$, x) => {
    told.push(x.text)
    return { value: { isSent: true as const, channel: 'client' as const } }
  })
  on('ui.cancelNotify', () => ({ value: { isSent: true } }))
  return told
}

test('under maintenance a container stopping is no error, a code error is still recorded and fixed, and neither pops up', async ($, on) => {
  const files = { [CONFIG]: configText([target(), target({ host: 'web-2' })], { maintenance: { 'web-1': AROUND_LOGS } }) }
  const w = world(on, { files, remote: 'https://github.com/me/shop.git', answer: { outcome: 'not_code', summary: '内存上限太低' }, ssh: {
    'web-1': [[hello() + log(1, trace(5)) + down(137, true)]],
    'web-2': [[hello() + log(1, ['loading']) + down(137, true, '2026-12-04T10:00:07')]],
  } })
  await $.session.start(begin)
  await w.clock.advance(60_000)
  const all = w.state().incidents
  expect(all.map((i: any) => [i.finding.kind, i.places])).toEqual([['crash', ['web-1/shop-a']], ['exit', ['web-2/shop-a']]])
  expect(w.toasts.some(x => x.includes('web-1'))).toBe(false)
  expect(w.toasts.some(x => x.includes('web-2'))).toBe(true)
})

test('an exit from before the maintenance began, read late, still counts', async ($, on) => {
  const files = { [CONFIG]: configText([target()], { maintenance: { 'web-1': { from: Date.parse('2026-12-04T10:00:10Z'), until: Date.parse('2026-12-04T10:30:00Z') } } }) }
  const w = world(on, { files, answer: { outcome: 'not_code', summary: '内存上限太低' }, ssh: { 'web-1': [[hello() + log(1, ['loading']) + down(137, true)]] } })
  await $.session.start(begin)
  await w.clock.advance(60_000)
  expect(w.state().incidents.map((i: any) => i.finding.kind)).toEqual(['exit'])
})

const lostTwo = async ($: Engine, on: On, until: number) => {
  const told = listen(on)
  const files = { [CONFIG]: configText([target({ host: 's-1' }), target({ host: 's-2' })], { maintenance: { 's-1': { from: NOW, until } } }) }
  const w = world(on, { files, ssh: Object.fromEntries(['s-1', 's-2'].map(host => [host, Array.from({ length: 99 }, () => [])])) })
  await $.session.start(begin)
  await w.clock.advance(60_000)
  return { w, told }
}

test('a server under maintenance that cannot be reached is not notified and is not among those that need a look', async ($, on) => {
  const { told } = await lostTwo($, on, NOW + 60 * MIN)
  expect(told.filter(x => x.includes('连不上'))).toEqual(['s-2 连不上'])
  const status = (await $.command.run(cmd(''))).text
  expect(status?.split('\n')[0]).toMatch(/^s-2 连不上，会自动重试/)
})

test('when the maintenance ends and the server is still unreachable, that is said once', async ($, on) => {
  const { w, told } = await lostTwo($, on, NOW + 2 * MIN)
  expect(told.some(x => x.startsWith('s-1'))).toBe(false)
  await w.clock.advance(3 * MIN)
  expect(told.filter(x => x.startsWith('s-1'))).toEqual(['s-1 维护结束了，但还连不上'])
  await w.clock.advance(3 * MIN)
  expect(told.filter(x => x.startsWith('s-1'))).toHaveLength(1)
})

test('a press on the card starts it, the card says until when, and a press ends it; both are on record', async ($, on) => {
  const w = world(on, { files: { [CONFIG]: configText([target()]) }, ssh: { 'web-1': [[hello() + '~\n']] } })
  await $.session.start(begin)
  await w.clock.advance(20_000)
  const ui = await $.ui.mount(pane)
  await ui.press({ key: 'tab-servers' })
  await ui.press({ key: 'maintain-web-1-60' })
  const set = parseConfig(w.files.get(CONFIG)!)!
  expect(set.maintenance['web-1']!.until - set.maintenance['web-1']!.from).toBe(60 * MIN)
  expect(await ui.find({ type: 'Text', text: /维护中，到 \d\d:\d\d/ })).toBeDefined()
  await ui.press({ key: 'maintain-web-1-0' })
  expect(maintaining(parseConfig(w.files.get(CONFIG)!), NOW + 30 * MIN).size).toBe(0)
  expect(await ui.find({ key: 'maintain-web-1-60' })).toBeDefined()
  const record = JSON.parse(w.files.get(`${HOME}/audit.json`) ?? '[]').map((e: any) => e.what)
  expect(record.some((x: string) => /^web-1 进入维护，到 \d\d:\d\d$/.test(x))).toBe(true)
  expect(record).toContain('结束 web-1 的维护')
})

test('starting, stretching, ending, all at once; old ones are cleared and nothing lasts past a day', () => {
  const base = parseConfig(configText([target(), target({ host: 'web-2' })]))!
  const on = maintain('web-1', 30, NOW)(base)
  expect(on.maintenance).toEqual({ 'web-1': { from: NOW, until: NOW + 30 * MIN } })
  // Again while on: from now on, from the same start.
  const longer = maintain('web-1', 120, NOW + 10 * MIN)(on)
  expect(longer.maintenance['web-1']).toEqual({ from: NOW, until: NOW + 130 * MIN })
  // Ended early: kept, so what is read late from those minutes is still known.
  const ended = maintain('web-1', 0, NOW + 20 * MIN)(longer)
  expect(ended.maintenance['web-1']).toEqual({ from: NOW, until: NOW + 20 * MIN })
  expect(maintain('web-2', 0, NOW)(base).maintenance).toEqual({})
  expect(Object.keys(maintain(null, 60, NOW)(base).maintenance)).toEqual(['web-1', 'web-2'])
  expect(maintain('web-2', 60, NOW + 25 * 60 * MIN)(ended).maintenance).toEqual({ 'web-2': { from: NOW + 25 * 60 * MIN, until: NOW + 26 * 60 * MIN } })
  expect(readMaintenance({ 'web-1': { from: NOW, until: NOW + 25 * 60 * MIN }, 'bad name': { from: NOW, until: NOW + MIN }, 'web-2': { from: NOW, until: NOW - 1 }, 'web-3': { from: NOW, until: NOW + MIN } })).toEqual({ 'web-3': { from: NOW, until: NOW + MIN } })
  expect(readMaintenance('nonsense')).toEqual({})
  expect(changed(base, base)).toEqual([])
})
