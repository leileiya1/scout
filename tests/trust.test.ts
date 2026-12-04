// Earned trust for merging by itself, taking back a fix that broke something, and a record of everything done.
import { expect, test } from 'claude-code/testing'
import { changed, readAudit } from '../hooks/audit'
import { followDeploys } from '../hooks/autopilot'
import type { Incident } from '../hooks/incidents'
import { sureOf, whySmall } from '../hooks/judge'
import { brokeAfter, fixBehind } from '../hooks/story'
import { parseConfig } from '../hooks/targets'
import { earned, toggleAuto, trustOf } from '../hooks/trust'
import { begin, configText, hello, HOME, log, NOW, target, trace, world } from './world'
import { setLang } from '../hooks/i18n'

// These read the Chinese words; English is checked where a test says so.
setLang('zh')

const pane = () => ({
  surface: 'desktop' as const, plugin: 'aiops-watch', component: 'Pane' as const, requestId: 'aiops-watch',
  props: { title: 'Scout', isFocused: false, bodyColumns: 120, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} },
})
const text = (of: string) => ({ type: 'Text' as const, text: new RegExp(of) })
const DAY = 86_400_000
const iso = (at: number) => new Date(at).toISOString()
const merged = (number: number) => ({ number, url: `https://github.com/me/shop/pull/${number}`, title: '', head: 'x', openedAt: 0, state: 'merged' as const, checks: 'pass' as const, isMergeable: true, isChanged: false, hasCi: true, mergedAs: 'c0ffee'.padEnd(40, '0') })
const incident = (id: number, over: Partial<Incident> = {}): Incident => ({
  id, key: `k${id}`, repo: '/code/shop', name: `E${id}`, finding: { kind: 'crash', error: `E${id}`, file: 'a.py', line: id, commit: null, at: iso(NOW - 10 * DAY) }, test: '', places: ['web-1/shop-a'], seen: {}, count: 1,
  firstAt: iso(NOW - 10 * DAY), lastAt: iso(NOW - 10 * DAY), status: 'pushed', attempts: 1, step: '', title: `问题 ${id}`, note: '', branch: '', changes: [], proof: 'proven', review: { isOk: true, summary: '' },
  pr: merged(id), verdict: null, undo: null, opinion: '', trouble: '', isAsked: false, isSeen: false, autoAt: null, isManual: false, isAutoMerged: false, deploy: null, ...over,
})
const config = (since = 0) => ({ autoMerge: ['/code/shop'], autoSince: (since ? { '/code/shop': since } : {}) as Record<string, number> })

test('a project earns merging by itself: a week of watching and three of the person\'s merges that held', () => {
  expect(trustOf('/code/shop', [], { autoMerge: [], autoSince: {} }, NOW).state).toBe('off')
  expect(trustOf('/code/shop', [incident(1, { firstAt: iso(NOW - DAY) })], config(), NOW).says).toBe('观察期：你再合并 2 个修好的，再观察 6 天，之后小问题才会自动合并')
  const three = [incident(1), incident(2), incident(3)]
  expect(trustOf('/code/shop', three, config(), NOW).state).toBe('on')
  // One taken back does not count as held.
  expect(trustOf('/code/shop', [...three.slice(0, 2), incident(3, { undo: { ...merged(9) } })], config(), NOW).state).toBe('learning')
  expect(earned({ ...parseConfig(null)!, ...config() }, three, NOW)).toEqual(['/code/shop'])
})

test('one that went wrong after merging by itself stops it, until it is turned off and on again', () => {
  const three = [incident(1), incident(2), incident(3)]
  const undone = incident(4, { isAutoMerged: true, mergedAt: NOW - DAY, undo: merged(9) })
  expect(trustOf('/code/shop', [...three, undone], config(NOW - 2 * DAY), NOW)).toMatchObject({ state: 'paused', says: expect.stringContaining('「问题 4」被撤销了') })
  const back = incident(5, { pr: null, status: 'waiting', deploy: { state: 'regressed', pr: 8, commit: 'abc1234', at: NOW - DAY, isAuto: true } })
  expect(trustOf('/code/shop', [...three, back], config(NOW - 2 * DAY), NOW).says).toContain('上线后又出现了')
  // Turned on again after it: watched anew from then.
  const again = toggleAuto('/code/shop', NOW)(toggleAuto('/code/shop', NOW)({ ...parseConfig(null)!, ...config(NOW - 2 * DAY) }))
  expect(again.autoSince['/code/shop']).toBe(NOW)
  expect(trustOf('/code/shop', [...three, undone, back], again, NOW).state).toBe('on')
})

test('a new error soon after a fix went out where it was seen points at that fix, and the fix is not counted as done', async () => {
  const fix = incident(1, { deploy: { state: 'deployed', pr: 1, commit: 'abc1234', at: NOW - 70 * 60_000, isAuto: true }, isAutoMerged: true, mergedAt: NOW - 80 * 60_000 })
  const after = incident(2, { firstAt: iso(NOW - 60 * 60_000), pr: null, status: 'failed' })
  const elsewhere = incident(3, { firstAt: iso(NOW - 60 * 60_000), pr: null, status: 'failed', places: ['lab/other'] })
  const late = incident(4, { firstAt: iso(NOW + 3 * 3600_000), pr: null, status: 'failed' })
  const all = [fix, after, elsewhere, late]
  expect([after, elsewhere, late].map(i => fixBehind(i, all)?.id ?? null)).toEqual([1, null, null])
  expect(brokeAfter(fix, all).map(i => i.id)).toEqual([2])
  expect(trustOf('/code/shop', all, config(NOW - DAY), NOW).says).toContain('上线后出现了新错误')
  await followDeploys(null as never, all, new Map(), NOW)
  expect(fix.deploy?.state).toBe('deployed')
})

test('a small fix says why it is small, and how sure the checks make it', () => {
  const small = incident(1, { pr: { ...merged(1), state: 'open' }, changes: [{ path: 'shop/cart.py', added: 2, removed: 0, isTest: false, isNew: false }] })
  expect(whySmall(small)[0]).toBe('只改了 1 个文件 2 行')
  expect(sureOf(small)).toBe('high')
  expect(sureOf({ ...small, changes: [...small.changes, { path: 'shop/b.py', added: 9, removed: 0, isTest: false, isNew: false }] })).toBe('medium')
  expect(sureOf({ ...small, review: { isOk: false, summary: '' } })).toBe('low')
})

test('the new error shows the fix that likely caused it, and one press takes that fix back', async ($, on) => {
  const fix = incident(101, { deploy: { state: 'deployed', pr: 101, commit: 'abc1234', at: NOW - 10 * 60_000 }, mergedAt: NOW - 20 * 60_000 })
  const after = incident(1, { firstAt: iso(NOW - 5 * 60_000), lastAt: iso(NOW - 5 * 60_000), pr: null, status: 'failed', note: '没修好。' })
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([target()]), [`${HOME}/state.json`]: JSON.stringify({ version: 1, nextId: 2, cursors: {}, starts: [], incidents: [fix, after] }) }, remote: 'https://github.com/me/shop.git' })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane())
  expect(await ui.find(text('可能是修复「问题 101」#101 引起的'))).toBeDefined()
  await ui.press({ key: 'rollback-101' })
  expect(w.gh.filter(g => g.argv[2] === 'revert')).toHaveLength(0)
  await w.clock.advance(6000)
  expect(w.gh.filter(g => g.argv[2] === 'revert').map(g => g.argv[3])).toEqual(['https://github.com/me/shop/pull/101'])
  await w.clock.advance(100)
  expect(readAudit(w.files.get(`${HOME}/audit.json`) ?? null, NOW).map(e => `${e.who} ${e.what}`)).toContain('you 撤销合并 PR #101')
  await ui.unmount()
})

test('what Scout, Claude and the person did is on record, and on a page of its own', async ($, on) => {
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([target({ test: 't' })]) }, remote: 'https://github.com/me/shop.git', ssh: { 'web-1': [[hello() + log(1, trace(5))]] } })
  await $.session.start(begin)
  await w.clock.advance(60_000)
  const ui = await $.ui.mount(pane())
  await ui.press({ key: 'fold-settings' })
  await ui.press({ key: 'set-auto-/code/shop' })
  await w.clock.advance(100)
  await ui.press({ key: 'fold-audit' })
  await w.clock.advance(100)
  const said = readAudit(w.files.get(`${HOME}/audit.json`) ?? null, NOW).map(e => `${e.who} ${e.what}`)
  expect(said).toEqual(['claude 开始修复 #1', 'claude 修好了，开了 PR #7', 'you 打开 shop 的小问题自动合并'])
  expect(await ui.find(text('^操作记录$'))).toBeDefined()
  expect(await ui.find(text('^开始修复 #1'))).toBeDefined()
  await ui.press({ key: 'fold-audit-back' })
  expect(await ui.find(text('^开始修复 #1'))).toBeUndefined()
  await ui.unmount()
})

test('a change of settings is said in words, and nothing for no change', () => {
  const was = parseConfig(null)!
  const now = { ...was, hosts: ['lab'], muted: ['lab/x'], isPaused: true, targets: [{ host: 'lab', container: 'api', repo: '/code/api', root: '/app', test: '' }] }
  expect(changed(was, now)).toEqual(['连接了 lab', '开启自动修 lab/api（代码在 /code/api）', '不再通知 lab/x', '暂停全部监听'])
  expect(changed(was, was)).toEqual([])
})
