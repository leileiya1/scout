import { expect, test } from 'claude-code/testing'
import { createHistory, forecastOf, parseUse, readHistory, sayForecast } from '../hooks/disk'
import { createJournal } from '../hooks/events'
import type { Machine } from '../hooks/view'
import { begin, configText, HOME, NOW, world } from './world'
import { setLang } from '../hooks/i18n'

// These read the Chinese words; English is checked where a test says so.
setLang('zh')

const H = 3_600_000
const TB = 1_000_000_000 // KiB
const pane = () => ({
  surface: 'desktop' as const, plugin: 'aiops-watch', component: 'Pane' as const, requestId: 'aiops-watch',
  props: { title: 'Scout', isFocused: false, bodyColumns: 68, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} },
})
const text = (of: string) => ({ type: 'Text' as const, text: new RegExp(of) })
// Every ten minutes for `hours`, from `used` KiB growing by `perHour`.
const points = (hours: number, used: number, perHour: number) => Array.from({ length: hours * 6 + 1 }, (_, n) => [NOW - (hours * 6 - n) * 600_000, used + (perHour * n) / 6, TB] as const)

test('the pace of the last days says when it will be full; too little time or no growth says so', () => {
  expect(forecastOf(points(2, TB / 2, 1e6), NOW)).toEqual({ state: 'learning', readyAt: NOW - 2 * H + 3 * H })
  const f = forecastOf(points(24, TB * 0.8, TB / 100 / 24), NOW)
  expect(f.state).toBe('filling')
  expect(f.state === 'filling' && Math.round(f.days)).toBe(19)
  expect(forecastOf(points(24, TB / 2, -1e6), NOW)).toEqual({ state: 'steady' })
  expect(forecastOf(points(24, TB / 2, 100), NOW)).toEqual({ state: 'steady' })
  expect(sayForecast({ state: 'filling', days: 0.3 }, NOW)).toBe('约 7 小时后写满')
  expect(sayForecast({ state: 'learning', readyAt: NOW + 2.5 * H }, NOW)).toBe('约 3 小时后能估算写满时间')
})

test('one point in ten minutes is kept, a week at most, and a disk that changed starts over', () => {
  const h = createHistory({})
  expect(h.add('lab', NOW, 1, TB)).toBe(true)
  expect(h.add('lab', NOW + 60_000, 2, TB)).toBe(false)
  expect(h.add('lab', NOW + 600_000, 3, TB)).toBe(true)
  expect(h.add('lab', NOW + 1_200_000, 4, TB * 2)).toBe(true)
  expect(readHistory(h.text()).lab).toEqual([[NOW + 1_200_000, 4, TB * 2]])
  expect(readHistory('{broken')).toEqual({})
  expect(readHistory('{"lab":[[1,2],[1,2,"x"],[1,2,3]]}')).toEqual({ lab: [[1, 2, 3]] })
})

test('what docker system df says, in the units people read', () => {
  expect(parseUse('Images|104.4GB|16.6GB (15%)\nContainers|5.387GB|5.381GB (99%)\nLocal Volumes|2.57GB|1.249GB (48%)\nBuild Cache|57GB|21.37GB\nnoise')).toEqual([
    { kind: '镜像', size: 104.4e9, free: 16.6e9 }, { kind: '容器', size: 5.387e9, free: 5.381e9 }, { kind: '卷', size: 2.57e9, free: 1.249e9 }, { kind: '构建缓存', size: 57e9, free: 21.37e9 },
  ])
})

test('a week to full is on the timeline once, a day to full again, red', () => {
  const j = createJournal([])
  const m = (forecast: Machine['forecast']): Machine => ({ host: 'lab', state: '', isUp: true, isLost: false, boxes: [], stats: null, statsAt: 0, forecast, checks: [], certs: [] })
  j.see([m({ state: 'learning', readyAt: NOW })], [], NOW)
  expect(j.see([m({ state: 'filling', days: 30 })], [], NOW + 1)).toEqual([])
  expect(j.see([m({ state: 'filling', days: 6 })], [], NOW + 2).map(e => [e.level, e.text])).toEqual([['warn', '磁盘按现在的速度约 6 天后写满']])
  expect(j.see([m({ state: 'filling', days: 5 })], [], NOW + 3)).toEqual([])
  expect(j.see([m({ state: 'filling', days: 0.5 })], [], NOW + 4).map(e => [e.level, e.text])).toEqual([['bad', '磁盘按现在的速度约 12 小时后写满']])
})

test('the history is kept across starts, and the panel says when the disk fills and what Docker keeps', async ($, on) => {
  const filling = Object.fromEntries([['lab', points(24, 700_000_000, 8_000_000)]])
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([], { hosts: ['lab'] }), [`${HOME}/disk.json`]: JSON.stringify(filling) }, df: 'Images|20GB|15GB (75%)\nBuild Cache|9GB|9GB\n' })
  w.quiet.push('~\n=h cpu,100,0,0,900,0,0,0,0,0,0 4 8388608 4194304 1000000000 892000000\n=e\n')
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane())
  await w.clock.advance(100)
  expect(await ui.find(text('^约 14 小时后写满$'))).toBeDefined()
  expect(await ui.find(text('^Docker 占 29.0 GB$'))).toBeDefined()
  expect(await ui.find(text('^镜像 20.0 GB · 构建缓存 9.0 GB$'))).toBeDefined()
  expect(await ui.find(text('可清理 24.0 GB'))).toBeDefined()
  expect(await ui.find(text('磁盘约 14 小时后写满'))).toBeDefined()
  expect(JSON.parse(w.files.get(`${HOME}/disk.json`)!).lab.length).toBe(145)
  await ui.unmount()
})
