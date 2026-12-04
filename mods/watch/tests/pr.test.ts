import { expect, test } from 'claude-code/testing'
import { judge } from '../hooks/judge'
import type { Incident } from '../hooks/incidents'
import { begin, check, cmd, configText, hello, HOME, log, OPEN, target, trace, world } from './world'
import { setLang } from '../hooks/i18n'

// These read the Chinese words; English is checked where a test says so.
setLang('zh')

const files = { [`${HOME}/config.json`]: configText([target({ test: 'python3 -m unittest' })]) }
const github = { files, remote: 'https://github.com/me/shop.git', ssh: { 'web-1': [[hello() + log(1, trace(5))]] } }

test('a fix is proven by running the tests, reviewed by a second Claude, then opened as a PR', async ($, on) => {
  const w = world(on, { ...github, answer: { outcome: 'fixed', summary: '谢谢 @octocat，空购物车返回 0' } })
  await $.session.start(begin)
  await w.clock.advance(60_000)
  expect(w.sandboxed).toHaveLength(2)
  expect(w.sandboxed[0]!.at(-1)).toBe('python3 -m unittest')
  expect(w.claude[1]!.argv).not.toContain('Edit')
  expect(w.claude[1]!.argv).not.toContain('Bash')
  const made = w.gh.find(g => g.argv[2] === 'create')!
  expect(made.argv).toEqual(expect.arrayContaining(['--repo', 'me/shop', '--base', 'main']))
  expect(made.body).toContain('新测试在修复前失败，修复后通过')
  // A mention would notify a stranger.
  expect(made.body).not.toContain('@octocat')
  expect(made.body).not.toMatch(/web-1|shop-a/)
  const [i] = w.state().incidents
  expect(i).toMatchObject({ proof: 'proven', review: { isOk: true }, pr: { number: 7, checks: 'pass' }, verdict: { size: 'small', reasons: [] } })
})

test('trial run: nothing is ever merged, however small', async ($, on) => {
  const w = world(on, github)
  await $.session.start(begin)
  await w.clock.advance(3_600_000)
  expect(w.state().incidents[0].verdict.size).toBe('small')
  expect(w.gh.every(g => g.argv[2] === 'create' || g.argv[2] === 'view')).toBe(true)
  expect(w.git.some(g => / merge |refs\/heads\/main/.test(g))).toBe(false)
})

test('the verdict waits for CI', async ($, on) => {
  const running = { ...OPEN, statusCheckRollup: [{ status: 'IN_PROGRESS', conclusion: '' }] }
  const w = world(on, { ...github, github: [{ ...OPEN, statusCheckRollup: [] }, running, running, { ...OPEN, statusCheckRollup: [check('SUCCESS'), check('FAILURE')] }] })
  await $.session.start(begin)
  await w.clock.advance(70_000)
  expect(w.state().incidents[0].verdict).toBeNull()
  expect(w.toasts.filter(t => t.includes('等你'))).toHaveLength(0)
  await w.clock.advance(60_000)
  expect(w.state().incidents[0].verdict).toMatchObject({ size: 'big', reasons: ['CI 没有通过'] })
  expect(w.toasts.filter(t => t.includes('等你'))).toHaveLength(1)
})

for (const [hasCi, minutes] of [[true, 30], [false, 2]] as const) {
  test(`no checks yet is waited for: ${minutes} minutes where the repository ${hasCi ? 'has' : 'has no'} workflows; a late run still counts`, async ($, on) => {
    const none = { ...OPEN, statusCheckRollup: [] }
    const w = world(on, { ...github, hasCi, github: [...Array.from({ length: hasCi ? 61 : 5 }, () => none), OPEN] })
    await $.session.start(begin)
    await w.clock.advance((minutes - 1) * 60_000)
    expect(w.state().incidents[0].verdict).toBeNull()
    await w.clock.advance(2 * 60_000)
    expect(w.state().incidents[0].verdict.size).toBe('big')
    await w.clock.advance(25 * 60_000)
    expect(w.state().incidents[0].verdict.size).toBe('small')
  })
}

test('tests that fail after the fix stop it before anything is pushed', async ($, on) => {
  const w = world(on, { ...github, tests: [false, false] })
  await $.session.start(begin)
  await w.clock.advance(10_000)
  expect(w.state().incidents[0]).toMatchObject({ status: 'failed', note: expect.stringContaining('没有通过') })
  expect(w.git.some(g => g.includes(' push '))).toBe(false)
  expect(w.gh).toHaveLength(0)
})

test('a merge on GitHub is noticed, and it is no longer the person\'s to do', async ($, on) => {
  const w = world(on, { ...github, github: [OPEN, { ...OPEN, state: 'MERGED' }] })
  w.quiet.push('~\n')
  await $.session.start(begin)
  await w.clock.advance(20_000)
  expect((await $.command.run(cmd(''))).text).toContain('1 个等你处理')
  await w.clock.advance(400_000)
  expect((await $.command.run(cmd(''))).text).toContain('一切正常')
})

test('a PR that cannot be opened is said, and the branch is kept', async ($, on) => {
  const w = world(on, { ...github, fails: a => a[0] === 'gh' })
  await $.session.start(begin)
  await w.clock.advance(30_000)
  expect(w.state().incidents[0]).toMatchObject({ status: 'pushed', pr: null, note: expect.stringContaining('PR 没能打开') })
})

test('a dropped connection does not lose a finished fix, nor open two PRs', async ($, on) => {
  let pushes = 0
  let opens = 0
  const w = world(on, { ...github, fails: a => (a.includes('push') && ++pushes < 3) || (a[2] === 'create' && ++opens < 2) })
  await $.session.start(begin)
  await w.clock.advance(60_000)
  expect(w.state().incidents[0]).toMatchObject({ status: 'pushed', pr: { number: 7 } })
  expect(opens).toBe(1)
  expect(w.git.filter(g => g.startsWith('clone'))).toHaveLength(1)
})

const good = (over: object = {}) => ({
  changes: [{ path: 'shop/cart.py', added: 2, removed: 1, isTest: false, isNew: false }, { path: 'tests/test_x.py', added: 40, removed: 0, isTest: true, isNew: true }],
  proof: 'proven', review: { isOk: true, summary: '' }, verdict: null,
  pr: { number: 1, url: '', title: '', head: 'x', openedAt: 0, state: 'open', checks: 'pass', isMergeable: true, isChanged: false, hasCi: false }, ...over,
}) as unknown as Incident
const change = (path: string, added = 1, removed = 0, isTest = false) => ({ path, added, removed, isTest, isNew: false })
const pr = (over: object) => ({ pr: { ...good().pr, ...over } })

test('small: every rule holds', () => {
  expect(judge(good(), [], 1)).toEqual({ size: 'small', reasons: [], at: 1 })
})

for (const [says, over] of [
  ['超过 30 行', { changes: [change('a.py', 20, 11)] }],
  ['超过 2 个', { changes: ['a.py', 'b.py', 'c.py'].map(p => change(p)) }],
  ['登录或权限', { changes: [change('app/auth/session.py')] }],
  ['登录或权限', { changes: [change('app/user_permission.py')] }],
  ['支付或金额', { changes: [change('shop/payment.py')] }],
  ['数据库结构', { changes: [change('db/migrations/0002_add.py')] }],
  ['依赖', { changes: [change('requirements-dev.txt')] }],
  ['依赖', { changes: [change('package-lock.json')] }],
  ['部署或配置', { changes: [change('Dockerfile')] }],
  ['部署或配置', { changes: [change('app/settings.py')] }],
  ['已有的测试', { changes: [change('a.py'), change('tests/test_a.py', 1, 3, true)] }],
  ['没有改业务代码', { changes: [change('tests/test_a.py', 1, 0, true)] }],
  ['没法验证', { proof: 'untested' }],
  ['没有证明', { proof: 'not_reproduced' }],
  ['没有完成独立审查', { review: null }],
  ['审查有意见', { review: { isOk: false, summary: '' } }],
  ['仓库没有 CI', pr({ checks: 'none' })],
  ['CI 一直没有启动', pr({ checks: 'none', hasCi: true })],
  ['冲突', pr({ isMergeable: false })],
  ['又有人改过', pr({ isChanged: true })],
] as const) {
  test(`big: ${says} ${JSON.stringify(over).slice(0, 60)}`, () => {
    const v = judge(good(over), [], 1)!
    expect(v.size).toBe('big')
    expect(v.reasons.join()).toContain(says)
  })
}

test('big: the fourth small one in a day', () => {
  const earlier = [1, 2, 3].map(at => good({ verdict: { size: 'small', reasons: [], at } }))
  expect(judge(good(), earlier, 10)!.reasons.join()).toContain('今天已经有 3 个')
  expect(judge(good(), earlier, 10 + 24 * 3_600_000)!.size).toBe('small')
})
