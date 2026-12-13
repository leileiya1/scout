import { expect, test } from 'claude-code/testing'
import { historySvg } from '../hooks/art'
import { setLang } from '../hooks/i18n'
import { BUCKET_MS, createSeries, KEEP_BUCKETS, readSeries, windowOf } from '../hooks/series'
import { begin, configText, HOME, NOW, world } from './world'

setLang('zh')

const MIN = 60_000
const B = NOW / BUCKET_MS
const pane = { surface: 'desktop' as const, plugin: 'aiops-watch', component: 'Pane' as const, requestId: 'aiops-watch', props: { title: 'Scout', isFocused: false, bodyColumns: 100, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} } }
const text = (of: string) => ({ type: 'Text' as const, text: new RegExp(of) })
// 一次采样：busy/idle 是 CPU 计数器，free 是空闲内存（KiB，总共 8 GB）。
const sample = (busy: number, idle: number, free = 4194304) => `=h cpu,${busy},0,0,${idle},0,0,0,0,0,0 4 8388608 ${free} 104857600 52428800\n=e\n`

test('a cell each five minutes: the mean and the peak of what came in it, written down once it is full', () => {
  const s = createSeries({})
  expect(s.add('web-1', NOW, null, 40)).toBe(false)
  expect(s.add('web-1', NOW + 15_000, 20, 50)).toBe(false)
  expect(s.add('web-1', NOW + 30_000, 40, 60)).toBe(false)
  expect(s.all()).toEqual({})
  // 下一格的第一次采样把上一格收起来。
  expect(s.add('web-1', NOW + 5 * MIN, 10, 50)).toBe(true)
  expect(s.all()['web-1']).toEqual({ from: B, cpu: [30], peak: [40], memory: [50] })
  // 时间倒退的不算。
  expect(s.add('web-1', NOW, 99, 99)).toBe(false)
  // 中间隔了 15 分钟没采样（Mac 休眠）：空格是 null，画出来是断开的。
  expect(s.add('web-1', NOW + 25 * MIN, 70, 50)).toBe(true)
  expect(s.add('web-1', NOW + 30 * MIN, 70, 50)).toBe(true)
  expect(s.all()['web-1']).toEqual({ from: B, cpu: [30, 10, null, null, null, 70], peak: [40, 10, null, null, null, 70], memory: [50, 50, null, null, null, 50] })
  expect(readSeries(s.text(), NOW)).toEqual(s.all())
})

test('seven days are kept; older cells go, a server not seen for a week goes, and a broken file is nothing', () => {
  const s = createSeries({ 'web-1': { from: B - KEEP_BUCKETS + 1, cpu: Array(KEEP_BUCKETS - 1).fill(5), peak: Array(KEEP_BUCKETS - 1).fill(9), memory: Array(KEEP_BUCKETS - 1).fill(50) } })
  s.add('web-1', NOW, 20, 50)
  s.add('web-1', NOW + 5 * MIN, 20, 50)
  const kept = s.all()['web-1']!
  expect(kept.cpu).toHaveLength(KEEP_BUCKETS)
  expect([kept.from, kept.cpu.at(-1)]).toEqual([B - KEEP_BUCKETS + 1, 20])
  expect(Object.keys(readSeries(s.text(), NOW + 8 * 24 * 60 * MIN))).toEqual([])
  expect(readSeries('{"web-1":{"from":1,"cpu":[1],"peak":[],"memory":[1]},"lab":{"from":1,"cpu":[101],"peak":[1],"memory":[1]}}', 0)).toEqual({})
  expect(readSeries('not json', NOW)).toEqual({})
})

test('a chart ends at the last full five minutes; a week is in half hours, its peak the highest of them', () => {
  const series = { from: B - 12, cpu: [10, 20, 30, 40, 50, 60, null, null, null, null, null, 80], peak: [15, 25, 35, 45, 55, 90, null, null, null, null, null, 85], memory: Array(12).fill(50) }
  const day = windowOf(series, '24h', NOW + 2 * MIN)
  expect(day.to).toBe(NOW)
  expect(day.slots).toHaveLength(288)
  expect(day.slots.slice(-2).map(s => s.cpu)).toEqual([null, 80])
  const week = windowOf(series, '7d', NOW + 2 * MIN)
  expect(week.slots).toHaveLength(336)
  expect(week.slots.slice(-2).map(s => [s.cpu, s.peak])).toEqual([[35, 90], [80, 85]])
})

test('the same numbers draw the same picture; a gap breaks the line, and marks stand where they happened', () => {
  const a = historySvg([10, 20, null, 30, 40], [15, 25, null, 35, 45], [{ at: 0.5, color: '#f00' }], 200, 44, '#00f')
  expect(historySvg([10, 20, null, 30, 40], [15, 25, null, 35, 45], [{ at: 0.5, color: '#f00' }], 200, 44, '#00f')).toBe(a)
  // 两段平均值各一块填充一条线，最高值两段虚线。
  expect(a.match(/fill-opacity/g)).toHaveLength(2)
  expect(a.match(/stroke-dasharray/g)).toHaveLength(2)
  expect(a).toContain('M100.5 0V44')
})

test('the listening window keeps a cell each five minutes in metrics.json, and the card draws it', async ($, on) => {
  // 每次断线重连都再采一次样；第 6 次重连在 6 分多钟后，落进下一格，上一格就写下来。
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([], { hosts: ['web-1'] }) }, ssh: { 'web-1': [[sample(100, 900) + sample(130, 970)], [sample(160, 1040)], [sample(190, 1110)], [sample(220, 1180)], [sample(250, 1250)], [sample(280, 1320)]] } })
  await $.session.start(begin)
  await w.clock.advance(1000)
  expect(w.files.has(`${HOME}/metrics.json`)).toBe(false)
  await w.clock.advance(7 * MIN)
  const saved = JSON.parse(w.files.get(`${HOME}/metrics.json`)!)
  expect(saved['web-1']).toMatchObject({ from: B, cpu: [30], peak: [30], memory: [50] })
  const ui = await $.ui.mount(pane)
  expect(await ui.find(text('^平均 30% · 最高 30%，'))).toBeDefined()
  await ui.press({ key: 'history-web-1-7d' })
  expect((await ui.find({ key: 'history-web-1-7d' }))?.text).toBe('7 天')
  expect((await ui.findAll({ type: 'Svg' })).some(e => String(e.props.alt).startsWith('CPU 平均 30%'))).toBe(true)
  await ui.unmount()
})

test('a window that does not listen draws the history the other one wrote', async ($, on) => {
  const metrics = { 'web-1': { from: B - 3, cpu: [10, 20, 30], peak: [10, 60, 30], memory: [40, 40, 40] } }
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([], { hosts: ['web-1'] }), [`${HOME}/metrics.json`]: JSON.stringify(metrics), [`${HOME}/live.json`]: JSON.stringify({ at: NOW, machines: [{ host: 'web-1', state: '已连接', isUp: true, isLost: false, boxes: [], stats: null, statsAt: 0, forecast: null, checks: [], certs: [] }] }) }, isLocked: true })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane)
  expect(await ui.find(text('^平均 20% · 最高 60%，'))).toBeDefined()
  expect(w.ssh).toHaveLength(0)
  await ui.unmount()
})
