import { expect, test } from 'claude-code/testing'
import { autoMerges, followDeploys, VERIFY_MS } from '../hooks/autopilot'
import { emptyBook, record } from '../hooks/incidents'
import { begin, configText, hello, HOME, log, NOW, target, trace, world } from './world'
import { setLang } from '../hooks/i18n'

// These read the Chinese words; English is checked where a test says so.
setLang('zh')

const pane = () => ({
  surface: 'desktop' as const, plugin: 'aiops-watch', component: 'Pane' as const, requestId: 'aiops-watch',
  props: { title: 'Scout', isFocused: false, bodyColumns: 120, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} },
})
const text = (of: string) => ({ type: 'Text' as const, text: new RegExp(of) })
const shop = (over: object = {}) => ({ files: { [`${HOME}/config.json`]: configText([target({ test: 't' })], over) }, remote: 'https://github.com/me/shop.git', ssh: { 'web-1': [[hello() + log(1, trace(5))]] } })
// Ten days of history in which the person merged three fixes that held: the project has earned it.
const DAY = 86_400_000
const old = (id: number) => {
  const at = new Date(NOW - 10 * DAY).toISOString()
  return { id, key: `k${id}`, repo: '/code/shop', name: `E${id}`, finding: { kind: 'crash', error: `E${id}`, file: 'a.py', line: id, commit: null, at }, test: '', places: ['web-1/shop-a'], seen: {}, count: 1, firstAt: at, lastAt: at, status: 'pushed', attempts: 1, step: '', note: '',
    pr: { number: id, url: `https://github.com/me/shop/pull/${id}`, title: '', head: 'x', openedAt: 0, state: 'merged', checks: 'pass', isMergeable: true, isChanged: false, hasCi: true } }
}
const HISTORY = { [`${HOME}/state.json`]: JSON.stringify({ version: 1, nextId: 1, cursors: {}, starts: [], incidents: [old(101), old(102), old(103)] }) }
const earned = (over: object = {}) => { const o = shop(over); return { ...o, files: { ...o.files, ...HISTORY } } }
const fresh = (w: { state: () => { incidents: { id: number }[] } }) => w.state().incidents.find(i => i.id === 1) as any
const merges = (w: { gh: { argv: readonly string[] }[] }) => w.gh.filter(g => g.argv[2] === 'merge').length

test('off by default: a small fix waits for the person however long', async ($, on) => {
  const w = world(on, shop())
  await $.session.start(begin)
  await w.clock.advance(60 * 60_000)
  expect(w.state().incidents[0].verdict.size).toBe('small')
  expect(merges(w)).toBe(0)
})

test('where the project allows it, a small fix is merged ten minutes after it was judged, and said', async ($, on) => {
  const w = world(on, earned({ autoMerge: ['/code/shop'] }))
  await $.session.start(begin)
  await w.clock.advance(60_000)
  const ui = await $.ui.mount(pane())
  expect(await ui.find(text('分钟后自动合并'))).toBeDefined()
  await w.clock.advance(5 * 60_000)
  expect(merges(w)).toBe(0)
  await w.clock.advance(6 * 60_000)
  expect(merges(w)).toBe(1)
  expect(fresh(w)).toMatchObject({ isAutoMerged: true, pr: { state: 'merged', mergedAs: 'c0ffee'.padEnd(40, '0') }, deploy: { state: 'waiting' } })
  await w.clock.advance(30_000)
  expect(JSON.parse(w.files.get(`${HOME}/events.json`)!).map((e: { text: string }) => e.text).join('|')).toContain('已自动合并')
  await ui.unmount()
})

test('"不要自动合并" keeps it for the person; a big fix is never merged by itself', async ($, on) => {
  const w = world(on, earned({ autoMerge: ['/code/shop'] }))
  await $.session.start(begin)
  await w.clock.advance(60_000)
  const ui = await $.ui.mount(pane())
  await ui.press({ key: 'keep-1' })
  await w.clock.advance(30 * 60_000)
  expect(merges(w)).toBe(0)
  expect(fresh(w)).toMatchObject({ isManual: true, autoAt: null })
  await ui.unmount()
})

test('the switch is in the panel, per project', async ($, on) => {
  const w = world(on, earned())
  await $.session.start(begin)
  await w.clock.advance(60_000)
  const ui = await $.ui.mount(pane())
  await ui.press({ key: 'auto-/code/shop' })
  await w.clock.advance(100)
  const config = JSON.parse(w.files.get(`${HOME}/config.json`)!)
  expect(config.autoMerge).toEqual(['/code/shop'])
  expect(config.autoSince['/code/shop']).toBeGreaterThanOrEqual(NOW + 60_000)
  await w.clock.advance(15_000)
  expect(fresh(w).autoAt).not.toBeNull()
  await ui.unmount()
})

test('big, unsure, or reworked: none is let go by itself', () => {
  const base = { id: 1, repo: '/r', status: 'pushed', pr: { state: 'open' }, verdict: { size: 'small' }, trouble: '', undo: null, autoAt: null, isManual: false }
  const all: any[] = [base, { ...base, id: 2, verdict: { size: 'big' } }, { ...base, id: 3, verdict: null }, { ...base, id: 4, isManual: true }, { ...base, id: 5, repo: '/other' }, { ...base, id: 6, trouble: 'x' }]
  autoMerges(all, ['/r'], NOW)
  expect(all.map(i => i.autoAt)).toEqual([NOW + 600_000, null, null, null, null, null])
  expect(autoMerges(all, ['/r'], NOW + 600_000).map(i => i.id)).toEqual([1])
  expect(autoMerges(all, [], NOW + 600_000)).toEqual([])
})

test('a merged fix is followed to the server: running there, then an hour without the error, then done', async () => {
  const merged = 'c0ffee'.padEnd(40, '0')
  const i: any = { places: ['lab/shop'], pr: { number: 7, url: 'https://github.com/me/shop/pull/7', state: 'merged', mergedAs: merged }, undo: null, deploy: null }
  // GitHub says the old commit is behind the merge.
  const none = { process: { run: async () => ({ exitCode: 0, stdout: 'behind\n' }) } } as any
  expect(await followDeploys(none, [i], new Map([['lab/shop', 'abc1234']]), NOW)).toBe(true)
  expect(i.deploy).toMatchObject({ state: 'waiting', pr: 7 })
  await followDeploys(none, [i], new Map([['lab/shop', merged]]), NOW + 60_000)
  expect(i.deploy).toMatchObject({ state: 'deployed', commit: merged })
  await followDeploys(none, [i], new Map([['lab/shop', merged]]), NOW + 60_000 + VERIFY_MS)
  expect(i.deploy.state).toBe('verified')
})

test('the error back on the code that holds the fix: fixed again once, then left to the person', () => {
  const book = emptyBook()
  const t = target()
  const crash = (commit: string, at: string) => ({ kind: 'crash' as const, error: 'ZeroDivisionError', file: 'shop/cart.py', line: 5, commit, at })
  const { incident } = record(book, t, crash('old1234', '2026-12-04T10:00:00Z'))
  Object.assign(incident, { status: 'pushed', pr: { number: 7, state: 'merged' }, deploy: { state: 'deployed', pr: 7, commit: 'new5678', at: NOW } })
  record(book, t, crash('old1234', '2026-12-04T10:01:00Z'))
  expect(incident.status).toBe('pushed')
  record(book, t, crash('new5678', '2026-12-04T10:02:00Z'))
  expect(incident).toMatchObject({ status: 'waiting', pr: null, regressions: 1, deploy: { state: 'regressed' } })
  Object.assign(incident, { status: 'pushed', pr: { number: 8, state: 'merged' }, deploy: { state: 'verified', pr: 8, commit: 'new9999', at: NOW } })
  record(book, t, crash('new9999', '2026-12-04T10:03:00Z'))
  expect(incident).toMatchObject({ status: 'failed', regressions: 2 })
})
