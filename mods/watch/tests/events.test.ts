import { expect, test } from 'claude-code/testing'
import { aloud, createJournal, readEvents, uptimeOf } from '../hooks/events'
import { createSampler } from '../hooks/metrics'
import { threadsOf } from '../hooks/timeline'
import type { Machine } from '../hooks/view'
import { begin, configText, hello, HOME, log, NOW, target, trace, world } from './world'
import { setLang } from '../hooks/i18n'

// These read the Chinese words; English is checked where a test says so.
setLang('zh')

const pane = (columns = 68) => ({
  surface: 'desktop' as const, plugin: 'aiops-watch', component: 'Pane' as const, requestId: 'aiops-watch',
  props: { title: 'Scout', isFocused: false, bodyColumns: columns, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} },
})
const text = (of: string) => ({ type: 'Text' as const, text: new RegExp(of) })
const sample = (boxes: string[], disk = 52428800) => ['=h cpu,100,0,0,900,0,0,0,0,0,0 4 8388608 4194304 104857600 ' + disk, ...boxes.map(b => `=p ${b}`), '=e'].join('\n') + '\n'
const machine = (boxes: string[], over: Partial<Machine> = {}, disk?: number): Machine => {
  const s = createSampler()
  for (const l of sample(boxes, disk).split('\n')) s.read(l)
  return { host: 'lab', state: '已连接', isUp: true, isLost: false, boxes: [], stats: s.stats(), statsAt: 0, forecast: null, checks: [], certs: [], ...over }
}
const UP = ['shop|running|Up 3 hours|s:1', 'db|running|Up 2 weeks|d:1', 'old|exited|Exited (0) 3 days ago|o:1']

test('what stopped before it was watched is no news; what changes while it is watched is', () => {
  const j = createJournal([])
  expect(j.see([machine(UP)], [], NOW)).toEqual([])
  const news = j.see([machine(['shop|exited|Exited (137) 1 second ago|s:1', 'db|running|Up 5 seconds|d:1', 'new|running|Up 1 second|n:1'], {}, 99614720)], [], NOW + 15_000)
  expect(news.map(e => [e.level, e.box, e.text])).toEqual([
    ['warn', '', '磁盘用了 95%'],
    ['warn', 'db', '重启了'], ['info', 'new', '新出现'], ['bad', 'shop', '停止了，退出码 137'], ['info', 'old', '被删除了'],
  ])
  expect(j.see([machine(['shop|running|Up 2 seconds|s:1', 'db|running|Up 30 seconds (unhealthy)|d:1', 'new|running|Up 20 seconds|n:1'])], [], NOW + 30_000).map(e => [e.level, e.box, e.text])).toEqual([
    ['good', '', '磁盘降到 50%'], ['bad', 'db', '不健康'], ['good', 'shop', '启动了'],
  ])
})

test('made again under the same name is a release, not a restart', () => {
  const j = createJournal([])
  j.see([machine(['shop|running|Up 3 hours|s:1|aaaaaaaaaaaa'])], [], NOW)
  expect(j.see([machine(['shop|running|Up 2 seconds|s:2|bbbbbbbbbbbb'])], [], NOW + 15_000).map(e => [e.level, e.text])).toEqual([['info', '重新部署了']])
  j.see([machine(['shop|running|Up 2 hours|s:2|bbbbbbbbbbbb'])], [], NOW + 20_000)
  expect(j.see([machine(['shop|running|Up 1 second|s:2|bbbbbbbbbbbb'])], [], NOW + 30_000).map(e => e.text)).toEqual(['重启了'])
})

test('a fix on its way to merge by itself says so once, not "可以合并" on the way', () => {
  const j = createJournal([])
  const i: any = { id: 1, title: '空购物车', name: 'E', places: ['lab/shop'], status: 'pushed', pr: { number: 7, state: 'open' }, verdict: { size: 'small' }, autoAt: NOW + 600_000, isAutoMerged: false, undo: null, deploy: null }
  j.see([], [{ ...i, autoAt: null, verdict: null }], NOW)
  expect(j.see([], [i], NOW + 1).map(e => e.text)).toEqual(['空购物车：小问题，10 分钟后自动合并'])
  expect(j.see([], [{ ...i, autoAt: null, isAutoMerged: true }], NOW + 2)).toEqual([])
  expect(j.see([], [{ ...i, autoAt: null, isAutoMerged: true, pr: { number: 7, state: 'merged' } }], NOW + 3).map(e => e.text)).toEqual(['空购物车：已自动合并 #7'])
})

test('a new one already in trouble when first seen says so', () => {
  const j = createJournal([])
  j.see([machine(UP)], [], NOW)
  const news = j.see([machine([...UP, 'sick|running|Up 21 seconds (unhealthy)|a:1', 'crash|exited|Exited (3) 2 seconds ago|a:1', 'done|exited|Exited (0) 2 seconds ago|a:1'])], [], NOW + 15_000)
  expect(news.map(e => [e.level, e.box, e.text])).toEqual([['bad', 'sick', '新出现，不健康'], ['bad', 'crash', '新出现，已退出，退出码 3'], ['info', 'done', '新出现']])
})

test('a server lost and back; a normal stop is not trouble', () => {
  const j = createJournal([])
  j.see([machine(UP)], [], NOW)
  expect(j.see([machine(UP, { isUp: false, isLost: true, stats: null })], [], NOW + 1)[0]).toMatchObject({ level: 'bad', text: '连不上' })
  expect(j.see([machine(['shop|exited|Exited (143) 1 second ago|s:1', ...UP.slice(1)])], [], NOW + 2).map(e => [e.level, e.text])).toEqual([['good', '恢复连接'], ['info', '停止了，退出码 143']])
})

test('docker\'s rounded uptimes, and a file that is old or broken', () => {
  expect([uptimeOf('Up 3 weeks (healthy)'), uptimeOf('Up About an hour'), uptimeOf('Up Less than a second'), uptimeOf('Exited (1) 2 days ago')]).toEqual([1814400, 3600, 0, null])
  expect(readEvents('{oops', NOW)).toEqual([])
  expect(readEvents(JSON.stringify([{ at: NOW - 4 * 86_400_000, level: 'bad', host: 'a', box: '', text: 'old', incident: null }, { at: NOW, level: 'bad', host: 'a', box: '', text: 'new', incident: null }]), NOW).map(e => e.text)).toEqual(['new'])
})

test('a drawer for each server: an error is one thread with all its news, a container one, the server one', () => {
  const e = (at: number, host: string, box: string, text: string, incident: number | null = null) => ({ at, level: 'info' as const, host, box, text, incident })
  const threads = threadsOf([e(NOW, 'lab', 'shop', '新出现'), e(NOW + 1, 'lab', 'shop', 'KeyError', 1), e(NOW + 2, 'lab', 'shop', '已修好', 1), e(NOW + 3, 'lab', '', '连不上'), e(NOW + 4, 'web', 'nginx', '重启了')], [{ id: 1 } as any])
  expect([...threads.keys()]).toEqual(['lab', 'web'])
  expect(threads.get('lab')!.map(t => [t.key, t.events.length, t.incident?.id ?? null])).toEqual([['·', 1, null], ['#1', 2, 1], ['shop', 1, null]])
})

test('an error and its fix are on the timeline, said aloud where the person is needed, and a press opens it', async ($, on) => {
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([target({ test: 't' })]) }, remote: 'https://github.com/me/shop.git', ssh: { 'web-1': [[hello() + '~\n' + log(1, trace(5))]] } })
  const told: { text: string; title?: string; key?: string }[] = []
  on('ui.notify', (_$, e) => {
    told.push({ text: e.text, title: e.title, key: e.key })
    return { value: { isSent: true as const, channel: 'client' as const } }
  })
  await $.session.start(begin)
  await w.clock.advance(120_000)
  const saved = readEvents(w.files.get(`${HOME}/events.json`) ?? null, NOW + 999_999)
  expect(saved.map(e => e.text).join('|')).toContain('空购物车打开页面会报错：小问题，可以合并')
  expect(told.some(t => t.text.includes('可以合并') && t.key === 'incident-1')).toBe(true)
  const ui = await $.ui.mount(pane())
  await ui.press({ key: 'tab-events' })
  expect(await ui.find(text('今天 \\d+ 条'))).toBeDefined()
  expect((await ui.find({ key: 'event-1' }))?.text).toContain('空购物车打开页面会报错')
  await ui.press({ key: 'event-1' })
  expect(await ui.find({ key: 'merge-1' })).toBeDefined()
  await ui.unmount()
})

test('notifications can be turned off from the timeline', async ($, on) => {
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([], { hosts: ['lab'] }) } })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane())
  await ui.press({ key: 'tab-events' })
  await ui.press({ key: 'quiet' })
  await w.clock.advance(100)
  expect(JSON.parse(w.files.get(`${HOME}/config.json`)!).isQuiet).toBe(true)
  expect((await ui.find({ key: 'quiet' }))?.text).toContain('通知：关')
  await ui.unmount()
})

test('said aloud once in a while for each thing, good news when it mends, never for what is only news', () => {
  const told = new Map()
  const e = (level: 'bad' | 'good' | 'info' | 'warn', text: string, box = '') => ({ at: NOW, level, host: 'lab', box, text, incident: null })
  const said = [
    aloud(e('bad', '连不上'), NOW, told), aloud(e('bad', '连不上'), NOW + 60_000, told),
    aloud(e('info', '新出现', 'x'), NOW + 60_000, told), aloud(e('good', '启动了', 'y'), NOW + 60_000, told),
    aloud(e('good', '恢复连接'), NOW + 120_000, told), aloud(e('bad', '连不上'), NOW + 180_000, told),
    aloud({ ...e('info', '空购物车：已修好，开了 PR，等 CI #4'), incident: 1, kind: 'incident:pr' }, NOW, told), aloud({ ...e('good', '空购物车：小问题，可以合并'), incident: 1, kind: 'incident:small' }, NOW, told),
  ]
  expect(said).toEqual(['lab', null, null, null, 'lab', 'lab', null, 'incident-1'])
  // An error, then the stop it caused, in one container: said once.
  expect([aloud({ ...e('bad', 'KeyError a.py:1：出现异常', 'shop'), incident: 2 }, NOW, told), aloud(e('bad', '停止了，退出码 1', 'shop'), NOW + 5000, told)]).toEqual(['lab/shop', null])
})
