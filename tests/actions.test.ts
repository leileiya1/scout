import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'
import { begin, check, configText, hello, HOME, log, OPEN, target, trace, world } from './world'
import { setLang } from '../hooks/i18n'

// These read the Chinese words; English is checked where a test says so.
setLang('zh')

const pane = {
  surface: 'desktop' as const, plugin: 'aiops-watch', component: 'Pane' as const, requestId: 'aiops-watch',
  props: { title: 'Scout', isFocused: false, bodyColumns: 120, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} },
}
const base = {
  files: { [`${HOME}/config.json`]: configText([target({ test: 'python3 -m unittest' })]) },
  remote: 'https://github.com/me/shop.git', ssh: { 'web-1': [[hello() + log(1, trace(5))]] },
}
const text = (t: string) => ({ type: 'Text' as const, text: new RegExp(t) })

// One incident with an open, judged PR #7. It lies open by itself, being the first that waits.
async function ready($: Engine, on: On, over: Parameters<typeof world>[1] = {}) {
  const w = world(on, { ...base, changed: ['1 1 shop/payment.py', '+9 0 tests/test_pay.py'], ...over })
  await $.session.start(begin)
  await w.clock.advance(60_000)
  const ui = await $.ui.mount(pane)
  const did = (what: string) => w.gh.filter(g => g.argv[2] === what)
  return { w, ui, did, i: () => w.state().incidents[0] }
}

test('merge is one press, waits five seconds in sight, then merges exactly the commit shown, the repository\'s own way', async ($, on) => {
  const { w, ui, did, i } = await ready($, on)
  await ui.press({ key: 'merge-1' })
  await w.clock.advance(100)
  expect(JSON.stringify(await ui.drawn())).toContain('合并到主分支')
  expect(await ui.find({ key: 'back-1' })).toBeDefined()
  await w.clock.advance(4_800)
  expect(did('merge')).toHaveLength(0)
  await w.clock.advance(30_000)
  expect(did('merge').map(g => g.argv)).toEqual([['gh', 'pr', 'merge', 'https://github.com/me/shop/pull/7', '--squash', '--delete-branch', '--match-head-commit', 'feedc0de']])
  expect(i().pr.state).toBe('merged')
  await ui.press({ key: 'tab-done' })
  expect(await ui.find(text('已合并 #7'))).toBeDefined()
  await ui.unmount()
})

for (const press of ['merge-1', 'close-1']) {
  test(`taken back within the five seconds, nothing happens: ${press}`, async ($, on) => {
    const { w, ui, did } = await ready($, on)
    await ui.press({ key: press })
    await w.clock.advance(3_000)
    await ui.press({ key: 'back-1' })
    await w.clock.advance(60_000)
    expect(did('merge')).toHaveLength(0)
    expect(did('close')).toHaveLength(0)
    expect(await ui.find({ key: 'merge-1' })).toBeDefined()
    await ui.unmount()
  })
}

test('pressing twice merges once', async ($, on) => {
  const { w, ui, did } = await ready($, on)
  await Promise.all([ui.press({ key: 'merge-1' }), ui.press({ key: 'merge-1' }).catch(() => {})])
  await w.clock.advance(60_000)
  expect(did('merge')).toHaveLength(1)
  await ui.unmount()
})

test('a big one says why beside the button', async ($, on) => {
  const { ui } = await ready($, on)
  expect(await ui.find(text('碰到支付'))).toBeDefined()
  await ui.unmount()
})

test('a small one can be merged from its row, without opening it', async ($, on) => {
  const { w, ui, did } = await ready($, on, { changed: ['2 0 shop/cart.py', '+9 0 tests/test_empty.py'] })
  await ui.press({ key: 'open-1' })
  expect(await ui.find({ key: 'rework-1' })).toBeUndefined()
  await ui.press({ key: 'merge-1' })
  await w.clock.advance(30_000)
  expect(did('merge')).toHaveLength(1)
  await ui.unmount()
})

for (const [says, later] of [
  ['又有人改过', { ...OPEN, headRefOid: 'someone-else' }],
  ['CI 没有通过', { ...OPEN, statusCheckRollup: [check('FAILURE')] }],
  ['CI 还没跑完', { ...OPEN, statusCheckRollup: [{ status: 'QUEUED', conclusion: '' }] }],
  ['有冲突', { ...OPEN, mergeable: 'CONFLICTING' }],
] as const) {
  test(`what changed since it was shown stops the merge: ${says}`, async ($, on) => {
    const { w, ui, did } = await ready($, on, { github: [OPEN, later] })
    await w.clock.advance(60_000)
    await ui.press({ key: 'merge-1' })
    await w.clock.advance(6_000)
    expect(did('merge')).toHaveLength(0)
    expect(await ui.find(text(says))).toBeDefined()
    await ui.unmount()
  })
}

test('a merge GitHub refuses is said, and nothing is claimed', async ($, on) => {
  const { w, ui, i } = await ready($, on, { fails: a => a[2] === 'merge' })
  await ui.press({ key: 'merge-1' })
  await w.clock.advance(60_000)
  expect(i().pr.state).toBe('open')
  expect(await ui.find(text('GitHub 没有合并'))).toBeDefined()
  await ui.unmount()
})

test('undo opens the reverse PR and merges it after the same five seconds; after that it can be started over', async ($, on) => {
  const { w, ui, did, i } = await ready($, on)
  await ui.press({ key: 'merge-1' })
  await w.clock.advance(40_000)
  await ui.press({ key: 'tab-done' })
  await ui.press({ key: 'open-1' })
  await ui.press({ key: 'undo-1' })
  expect(did('revert')).toHaveLength(0)
  await w.clock.advance(30_000)
  expect(did('revert').map(g => g.argv[3])).toEqual(['https://github.com/me/shop/pull/7'])
  expect(did('merge').at(-1)!.argv).toEqual(expect.arrayContaining(['https://github.com/me/shop/pull/9', '--match-head-commit', 'beef']))
  expect(i()).toMatchObject({ pr: { state: 'merged' }, undo: { number: 9, state: 'merged' } })
  expect(await ui.find(text('合并后已撤销 #9'))).toBeDefined()
  await ui.press({ key: 'retry-1' })
  await w.clock.advance(60_000)
  expect(w.git.filter(g => g.startsWith('clone'))).toHaveLength(2)
  expect(i().undo).toBeNull()
  await ui.unmount()
})

test('an undo that cannot be merged yet stays with the person, and is not opened twice', async ($, on) => {
  let isProtected = true
  const { w, ui, did, i } = await ready($, on, { fails: a => a[2] === 'merge' && a[3]!.endsWith('/9') && isProtected })
  await ui.press({ key: 'merge-1' })
  await w.clock.advance(40_000)
  await ui.press({ key: 'tab-done' })
  await ui.press({ key: 'open-1' })
  await ui.press({ key: 'undo-1' })
  await w.clock.advance(60_000)
  expect(i().undo.state).toBe('open')
  expect((await $.command.run({ command: 'scout', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })).text).toContain('1 个等你处理')
  isProtected = false
  await ui.press({ key: 'tab-todo' })
  await ui.press({ key: 'undo-1' })
  await w.clock.advance(60_000)
  expect(did('revert')).toHaveLength(1)
  expect(i().undo.state).toBe('merged')
  await ui.unmount()
})

test('a revert that conflicts is said', async ($, on) => {
  const { w, ui, i } = await ready($, on, { fails: a => a[2] === 'revert' })
  await ui.press({ key: 'merge-1' })
  await w.clock.advance(40_000)
  await ui.press({ key: 'tab-done' })
  await ui.press({ key: 'open-1' })
  await ui.press({ key: 'undo-1' })
  await w.clock.advance(6000)
  expect(i().undo).toBeNull()
  expect(await ui.find(text('没能自动撤销'))).toBeDefined()
  await ui.unmount()
})

test('a fix not wanted is closed, and the same error does not bring it back', async ($, on) => {
  const { w, ui, did, i } = await ready($, on)
  await ui.press({ key: 'close-1' })
  expect(did('close')).toHaveLength(0)
  await w.clock.advance(400_000)
  expect(i().pr.state).toBe('closed')
  expect(w.git.filter(g => g.startsWith('clone'))).toHaveLength(1)
  await ui.unmount()
})

test('sent back with an opinion: the same PR gets one more commit, proven and reviewed again', async ($, on) => {
  const { w, ui, did, i } = await ready($, on)
  const { branch } = i()
  await ui.press({ key: 'rework-1' })
  await ui.input({ key: 'opinion-1', kind: 'submit', text: '空购物车显示“无”，不要显示 0' })
  await w.clock.advance(1000)
  const [prompt, review] = w.claude.slice(-2).map(c => c.input)
  expect(prompt).toContain('空购物车显示“无”')
  expect(prompt).toContain('<diff-so-far>')
  expect(review).toContain('空购物车显示“无”')
  expect(did('create')).toHaveLength(1)
  expect(w.git.filter(g => g.includes(' push ')).at(-1)).toContain(`feedc0de2:refs/heads/${branch}`)
  expect(w.git.some(g => /push.*(-f|--force)/.test(g))).toBe(false)
  // The opinion is the person's own words: it is not published.
  expect(w.gh.map(g => g.body + g.argv.join()).join()).not.toContain('不要显示 0')
  expect(w.gh.find(g => g.argv[1] === 'api')!.argv).toEqual(expect.arrayContaining(['PATCH', 'repos/me/shop/pulls/7']))
  expect(i()).toMatchObject({ status: 'pushed', opinion: '', verdict: null, pr: { number: 7, head: 'feedc0de2' } })
  await w.clock.advance(120_000)
  expect(i().verdict.size).toBe('big')
  await ui.unmount()
})

test('a rework that comes to nothing leaves the PR as it was, and says so', async ($, on) => {
  const { w, ui, i } = await ready($, on)
  const before = i()
  w.later.answer = { outcome: 'unsure', summary: '接口规定必须返回数字' }
  await ui.press({ key: 'rework-1' })
  await ui.input({ key: 'opinion-1', kind: 'submit', text: '显示“无”' })
  await w.clock.advance(1000)
  expect(i()).toMatchObject({ status: 'pushed', note: before.note, branch: before.branch, pr: { head: 'feedc0de' }, trouble: expect.stringContaining('接口规定必须返回数字') })
  expect(await ui.find(text('没有按意见改成'))).toBeDefined()
  await ui.unmount()
})

test('an empty opinion sends nothing back', async ($, on) => {
  const { w, ui, i } = await ready($, on)
  await ui.press({ key: 'rework-1' })
  await ui.input({ key: 'opinion-1', kind: 'submit', text: '  \n ' })
  await w.clock.advance(1000)
  expect(i().status).toBe('pushed')
  expect(w.claude).toHaveLength(2)
  await ui.unmount()
})

test('the change lies open in the panel, fetched once', async ($, on) => {
  const { w, ui, did } = await ready($, on)
  await w.clock.advance(20_000)
  expect(JSON.stringify(await ui.drawn())).toContain('@@ -1,1 +1,2 @@\\n a\\n+b')
  expect(did('diff')).toHaveLength(1)
  await ui.unmount()
})

test('no command merges, closes or undoes', async ($, on) => {
  const { w, ui } = await ready($, on)
  for (const args of ['merge 1', 'close 1', 'undo 1']) await $.command.run({ command: 'scout', args, origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
  await w.clock.advance(10_000)
  expect(w.gh.filter(g => ['merge', 'close', 'revert'].includes(g.argv[2]!))).toHaveLength(0)
  await ui.unmount()
})
