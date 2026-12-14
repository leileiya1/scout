import { expect, test } from 'claude-code/testing'
import { sliceSvg } from '../hooks/art'
import { setLang } from '../hooks/i18n'
import { stripTips, STRIPS } from '../hooks/historyview'
import { createSampler } from '../hooks/metrics'
import { BUCKET_MS, windowOf } from '../hooks/series'
import type { Event } from '../hooks/events'
import { begin, configText, HOME, NOW, world } from './world'

setLang('zh')

const B = NOW / BUCKET_MS
const HOUR = 3_600_000
const pane = { surface: 'desktop' as const, plugin: 'aiops-watch', component: 'Pane' as const, requestId: 'aiops-watch', props: { title: 'Scout', isFocused: false, bodyColumns: 100, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} } }
const text = (of: string) => ({ type: 'Text' as const, text: new RegExp(of) })

test('a chart cut into strips is the same picture, each strip a window onto it', () => {
  const whole = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="20" viewBox="0 0 100 20"><rect width="100" height="20"/></svg>'
  const parts = sliceSvg(whole, 100, 20, 3)
  expect(parts.map(p => p.width)).toEqual([33, 33, 34])
  expect(parts.map(p => /viewBox="([^"]+)"/.exec(p.source)![1])).toEqual(['0 0 33 20', '33 0 33 20', '66 0 34 20'])
  expect(parts.every(p => p.source.includes('<rect width="100" height="20"/>'))).toBe(true)
})

test('each strip of the history says its hours, its numbers and what happened in it', () => {
  // 24 小时：最后 12 格（最后一小时）CPU 20、最高 50、内存 40，其余没数据；最后一小时里发了一次版、出了一次问题。
  const series = { from: B - 12, cpu: Array(12).fill(20), peak: [...Array(11).fill(30), 50], memory: Array(12).fill(40) }
  const { from, to, slots } = windowOf(series, '24h', NOW)
  const events = [
    { at: NOW - HOUR / 2, level: 'info', host: 'web-1', box: 'shop', text: '', incident: null, kind: 'redeployed' },
    { at: NOW - HOUR / 4, level: 'bad', host: 'web-1', box: 'shop', text: '', incident: 1, kind: 'incident:found' },
  ] as unknown as Event[]
  const tips = stripTips(slots, events, from, to, NOW)
  expect(tips).toHaveLength(STRIPS)
  expect(tips.at(-1)!.slice(1)).toEqual(['CPU 20%（最高 50%） · 内存 40%', '发版 1 次 · 出问题 1 次'])
  expect(tips.at(-1)![0]).toMatch(/^\d\d:\d\d–\d\d:\d\d$/)
  expect(tips[0]!.slice(1)).toEqual(['这段没有数据'])
  // 7 天一段 7 小时，6 小时一段 15 分钟：格数都能整除。
  expect(stripTips(windowOf(series, '7d', NOW).slots, [], NOW - 7 * 24 * HOUR, NOW, NOW)).toHaveLength(STRIPS)
  expect(stripTips(windowOf(series, '6h', NOW).slots, [], NOW - 6 * HOUR, NOW, NOW)).toHaveLength(STRIPS)
})

test('on the card: a bubble for every CPU column and every history strip, waiting for the pointer', async ($, on) => {
  const s = createSampler()
  for (const line of ['=h cpu,100,0,0,900,0,0,0,0,0,0 4 8388608 4194304 104857600 52428800', '=e', '=h cpu,130,0,0,970,0,0,0,0,0,0 4 8388608 4194304 104857600 52428800', '=e']) s.read(line)
  const live = { at: NOW, machines: [{ host: 'web-1', state: '已连接', isUp: true, isLost: false, boxes: [], stats: s.stats(), statsAt: NOW, forecast: null, checks: [], certs: [] }] }
  const metrics = { 'web-1': { from: B - 3, cpu: [10, 20, 30], peak: [10, 60, 30], memory: [40, 40, 40] } }
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([], { hosts: ['web-1'] }), [`${HOME}/metrics.json`]: JSON.stringify(metrics), [`${HOME}/live.json`]: JSON.stringify(live) }, isLocked: true })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane)
  // 最新一根柱子；气泡平时藏着（display none），指针放上去才显示。
  expect(await ui.find(text('^30% · 刚刚$'))).toBeDefined()
  expect(await ui.find(text('^CPU 20%（最高 60%） · 内存 40%$'))).toBeDefined()
  // 每段一个气泡，第一行是它的时间段。
  expect(await ui.findAll(text('–\\d\\d:\\d\\d$'))).toHaveLength(STRIPS)
  await ui.unmount()
})
