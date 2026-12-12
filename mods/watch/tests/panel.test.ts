import { expect, test, type Engine } from 'claude-code/testing'
import type { On } from 'claude-code'
import { begin, cmd, configText, hello, HOME, log, NOW, OPEN, target, trace, world } from './world'
import { setLang } from '../hooks/i18n'

// These read the Chinese words; English is checked where a test says so.
setLang('zh')

const pane = (surface: 'desktop' | 'terminal' | 'vscode' | 'mobile', bodyColumns: number, placement: 'dock' | 'widget' = 'dock') => ({
  surface, plugin: 'aiops-watch', component: 'Pane' as const, requestId: 'aiops-watch',
  props: { title: 'Scout', isFocused: false, bodyColumns, placement, scroll: { offset: 0, bodyRows: 40 }, view: {} },
})
const files = { [`${HOME}/config.json`]: configText([target({ test: 'python3 -m unittest' }), target({ host: 'lab-2', container: 'shop-b' })]) }
const busy = { files, remote: 'https://github.com/me/shop.git', ssh: { 'web-1': [[hello() + '~\n' + log(1, trace(5))]] } }
const gone = (text: string) => ({ type: 'Text' as const, text: new RegExp(text) })

for (const [surface, columns] of [['desktop', 150], ['desktop', 100], ['desktop', 45], ['terminal', 60], ['vscode', 60]] as const) {
  test(`the first that waits lies open on ${surface} at ${columns} columns`, async ($, on) => {
    const w = world(on, busy)
    await $.session.start(begin)
    await w.clock.advance(60_000)
    const ui = await $.ui.mount(pane(surface, columns))
    expect(await ui.find(gone('可以直接合并'))).toBeDefined()
    expect((await ui.find({ key: 'open-1' }))?.text).toContain('空购物车打开页面会报错')
    expect(await ui.find(gone('修好后通过'))).toBeDefined()
    expect(await ui.find({ key: 'merge-1' })).toBeDefined()
    expect(await ui.find({ type: 'Link' })).toBeDefined()
    await ui.unmount()
  })
}

test('pointing at a row lights it and moves nothing: no hidden part of it opens', async ($, on) => {
  const w = world(on, busy)
  await $.session.start(begin)
  await w.clock.advance(60_000)
  const ui = await $.ui.mount(pane('desktop', 45))
  await ui.press({ key: 'open-1' })
  expect(JSON.stringify(await ui.drawn())).not.toContain('"display":"flex"')
  await ui.unmount()
})

test('one error on many servers is one row, with each server\'s count and version inside', async ($, on) => {
  const hosts = ['shop-1', 'shop-2', 'shop-3']
  const w = world(on, {
    files: { [`${HOME}/config.json`]: configText(hosts.map(host => target({ host, test: 'python3 -m unittest' }))) }, remote: 'https://github.com/me/shop.git',
    ssh: Object.fromEntries(hosts.map((host, n) => [host, [[hello('shop-a', `abc123${n}`) + log(1, trace(5)) + (n === 0 ? log(20, trace(5)) : '')]]])),
  })
  await $.session.start(begin)
  await w.clock.advance(60_000)
  const ui = await $.ui.mount(pane('desktop', 45))
  expect(await ui.findAll({ type: 'Button', text: /空购物车/ })).toHaveLength(1)
  expect(await ui.find(gone('3 台 4 次'))).toBeDefined()
  expect(await ui.find(gone('^2 次$'))).toBeDefined()
  expect(await ui.find(gone('^abc1232$'))).toBeDefined()
  await ui.unmount()
})

// 四十台：一行总览、每台一格，有问题的带原因排最前，其余一台一行；能搜、能分组，点一台就地展开。
// lost：一直连不上的那几台。
const forty = async ($: Engine, on: On, lost = ['s-3']) => {
  const many = Array.from({ length: 40 }, (_, n) => target({ host: `s-${n}`, repo: n < 30 ? '/code/shop' : '/code/member' }))
  const w = world(on, { files: { [`${HOME}/config.json`]: configText(many) }, ssh: Object.fromEntries(lost.map(host => [host, Array.from({ length: 99 }, () => [])])) })
  w.quiet.push('shop-a @2026-12-04T10:00:00.000000000Z abc1234\n~\n')
  await $.session.start(begin)
  await w.clock.advance(60_000)
  return w
}

test('forty servers: a count and a square each, trouble first with its reason, one row each, found, grouped, opened in place', async ($, on) => {
  const w = await forty($, on)
  const ui = await $.ui.mount(pane('desktop', 45))
  await ui.press({ key: 'tab-servers' })
  expect(await ui.find(gone('40 台服务器'))).toBeDefined()
  expect(await ui.find(gone('1 台连不上'))).toBeDefined()
  expect(JSON.stringify(await ui.drawn()).match(/height=\\"14\\" rx=/g)).toHaveLength(40)
  expect(await ui.find(gone('连不上，会自动重试'))).toBeDefined()
  // No card until one is opened: one row each, the one in trouble above the rest.
  expect(await ui.find({ key: 'machine-s-4' })).toBeUndefined()
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn.indexOf('"pick-s-3"')).toBeGreaterThan(-1)
  expect(drawn.indexOf('"pick-s-3"')).toBeLessThan(drawn.indexOf('"pick-s-0"'))
  expect(drawn).toContain('"pick-s-39"')
  await ui.input({ key: 'roster-find', kind: 'change', text: 's-3' })
  expect(await ui.find({ key: 'pick-s-35' })).toBeDefined()
  expect(await ui.find({ key: 'pick-s-4' })).toBeUndefined()
  await ui.input({ key: 'roster-find', kind: 'change', text: 'nothing-like-it' })
  expect(await ui.find(gone('没有找到'))).toBeDefined()
  await ui.input({ key: 'roster-find', kind: 'change', text: '' })
  await ui.select({ key: 'roster-group', value: 'project' })
  expect(await ui.find({ key: 'group-member' })).toBeDefined()
  expect(await ui.find({ key: 'group-shop' })).toBeDefined()
  await ui.select({ key: 'roster-group', value: 'none' })
  await ui.press({ key: 'pick-s-4' })
  expect(await ui.find({ key: 'machine-s-4' })).toBeDefined()
  expect(await ui.find({ key: 'pick-s-4' })).toBeUndefined()
  await ui.press({ key: 'machine-s-4' })
  expect(await ui.find({ key: 'machine-s-4' })).toBeUndefined()
  const tries = w.ssh.filter(s => s.host === 's-3').length
  await ui.press({ key: 'reconnect-s-3' })
  await w.clock.advance(500)
  expect(w.ssh.filter(s => s.host === 's-3').length).toBe(tries + 1)
  await ui.unmount()
})

test('the same trouble on several servers is one row, opened to show which, and the rest is as before', async ($, on) => {
  const w = await forty($, on, ['s-3', 's-4', 's-5'])
  const ui = await $.ui.mount(pane('desktop', 45))
  await ui.press({ key: 'tab-servers' })
  expect((await ui.find({ key: 'trouble-lost' }))?.text).toContain('连不上，会自动重试 · 3 台')
  expect(await ui.find(gone('s-3、s-4、s-5'))).toBeDefined()
  expect(await ui.find({ key: 'pick-s-3' })).toBeUndefined()
  await ui.press({ key: 'trouble-lost' })
  for (const host of ['s-3', 's-4', 's-5']) expect(await ui.find({ key: `pick-${host}` })).toBeDefined()
  const tries = w.ssh.filter(s => s.host === 's-4').length
  await ui.press({ key: 'reconnect-s-4' })
  await w.clock.advance(500)
  expect(w.ssh.filter(s => s.host === 's-4').length).toBe(tries + 1)
  await ui.press({ key: 'trouble-lost-icon' })
  expect(await ui.find({ key: 'pick-s-3' })).toBeUndefined()
  // A search that finds one of them shows it as its own row.
  await ui.input({ key: 'roster-find', kind: 'change', text: 's-5' })
  expect(await ui.find({ key: 'trouble-lost' })).toBeUndefined()
  expect(await ui.find({ key: 'pick-s-5' })).toBeDefined()
  await ui.unmount()
})

test('forty servers on a wide pane: the list on the left, the one picked on the right', async ($, on) => {
  await forty($, on)
  const ui = await $.ui.mount(pane('desktop', 120))
  await ui.press({ key: 'tab-servers' })
  expect(await ui.find(gone('点一台服务器看详情'))).toBeDefined()
  await ui.press({ key: 'pick-s-4' })
  expect(await ui.find({ key: 'machine-s-4' })).toBeDefined()
  expect(await ui.find({ key: 'pick-s-4' })).toBeDefined()
  await ui.press({ key: 'pick-s-4' })
  expect(await ui.find({ key: 'machine-s-4' })).toBeUndefined()
  await ui.unmount()
})

test('a project can be looked at alone', async ($, on) => {
  const two = [target({ test: 't' }), target({ host: 'lab-2', container: 'shop-b', repo: '/code/member', test: 't' })]
  const w = world(on, { files: { [`${HOME}/config.json`]: configText(two) }, remote: 'https://github.com/me/shop.git',
    ssh: { 'web-1': [[hello() + log(1, trace(5))]], 'lab-2': [[hello('shop-b') + log(1, trace(9), 'shop-b')]] } })
  await $.session.start(begin)
  await w.clock.advance(120_000)
  const ui = await $.ui.mount(pane('desktop', 45))
  expect(await ui.findAll({ type: 'Button', text: /空购物车/ })).toHaveLength(2)
  await ui.select({ key: 'project', value: '/code/member' })
  expect(await ui.findAll({ type: 'Button', text: /空购物车/ })).toHaveLength(1)
  await ui.unmount()
})

test('what failed can be tried again or put aside', async ($, on) => {
  const w = world(on, { ...busy, answer: null })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane('desktop', 120))
  expect(await ui.find(gone('没修好'))).toBeDefined()
  await ui.press({ key: 'seen-1' })
  await w.clock.advance(100)
  expect(w.state().incidents[0]).toMatchObject({ status: 'failed', isSeen: true })
  await ui.press({ key: 'tab-done' })
  await ui.press({ key: 'open-1' })
  await ui.press({ key: 'retry-1' })
  await w.clock.advance(1000)
  expect(w.git.filter(g => g.startsWith('clone'))).toHaveLength(2)
  await ui.unmount()
})

test('pause from the panel', async ($, on) => {
  const w = world(on, { files })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane('desktop', 120))
  await ui.press({ key: 'pause' })
  await w.clock.advance(100)
  expect(JSON.parse(w.files.get(`${HOME}/config.json`)!).isPaused).toBe(true)
  expect(await ui.find(gone('已暂停'))).toBeDefined()
  await ui.unmount()
})

test('nothing wrong says so in two words', async ($, on) => {
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([target()]) }, ssh: {} })
  w.quiet.push(hello() + '~\n')
  await $.session.start(begin)
  await w.clock.advance(8000)
  const ui = await $.ui.mount(pane('desktop', 120))
  expect(await ui.find(gone('读取中'))).toBeDefined()
  await ui.press({ key: 'tab-todo' })
  expect(await ui.find(gone('一切正常'))).toBeDefined()
  await ui.unmount()
})

test('a PR still waiting is shown even when nothing is watched any more', async ($, on) => {
  const w = world(on, busy)
  await $.session.start(begin)
  await w.clock.advance(60_000)
  await $.command.run(cmd('remove web-1 shop-a'))
  await $.command.run(cmd('remove lab-2 shop-b'))
  const ui = await $.ui.mount(pane('desktop', 45))
  expect(await ui.find({ key: 'merge-1' })).toBeDefined()
  await ui.unmount()
})

test('with nothing to watch it says how to begin', async ($, on) => {
  world(on)
  await $.session.start(begin)
  const ui = await $.ui.mount(pane('desktop', 120))
  expect(await ui.find(gone('/scout add'))).toBeDefined()
  await ui.unmount()
})

test('a window that does not listen shows it all, and offers no press that acts', async ($, on) => {
  const incident = { id: 1, key: 'k', repo: '/code/shop', name: 'KeyError', title: '空购物车打开页面会报错', finding: { kind: 'crash', error: 'KeyError', file: 'a.py', line: 1, commit: null, at: '2026-12-04T08:00:00Z' }, test: '', places: ['lab-2/shop-b'], count: 1, firstAt: '2026-12-04T08:00:00Z', lastAt: '2026-12-04T08:00:00Z', status: 'pushed', attempts: 1, step: '', note: '改好了', branch: 'fix/x', changes: [], proof: 'proven', review: { isOk: true, summary: '' }, pr: { number: 7, url: 'https://github.com/me/shop/pull/7', title: '', head: 'x', openedAt: 0, state: 'open', checks: 'pass', isMergeable: true, isChanged: false, hasCi: true }, verdict: { size: 'small', reasons: [], at: 1 } }
  const w = world(on, { files: { ...files, [`${HOME}/state.json`]: JSON.stringify({ version: 1, nextId: 2, starts: [], cursors: {}, incidents: [incident] }) }, isLocked: true })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane('desktop', 45))
  expect((await ui.find({ key: 'open-1' }))?.text).toContain('空购物车')
  for (const key of ['merge-1', 'rework-1', 'close-1']) expect(await ui.find({ key })).toBeUndefined()
  expect(await ui.find({ key: 'claim' })).toBeDefined()
  await ui.unmount()
})

test('the window the person is in can take over, and then acts', async ($, on) => {
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([target()]) }, isLocked: 'until asked' })
  await $.session.start(begin)
  await w.clock.advance(5000)
  const ui = await $.ui.mount(pane('desktop', 45))
  expect(w.ssh).toHaveLength(0)
  await ui.press({ key: 'claim' })
  await w.clock.advance(3000)
  expect(w.ssh).toHaveLength(1)
  expect(await ui.find({ key: 'claim' })).toBeUndefined()
  await ui.unmount()
})

test('the one that listens gives way to a later claim, not to an old one', async ($, on) => {
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([target()]), [`${HOME}/claim`]: String(NOW - 5000) } })
  await $.session.start(begin)
  await w.clock.advance(10_000)
  w.seen.beat()
  await w.clock.advance(100)
  expect((await $.command.run(cmd(''))).text).toContain('由这个窗口负责监听')
  w.files.set(`${HOME}/claim`, String(NOW + 10_000))
  w.seen.beat()
  await w.clock.advance(100)
  expect((await $.command.run(cmd(''))).text).toContain('由另一个 Claude 窗口负责监听')
})

test('a script\'s claude -p does not listen; a session the app shows does', async ($, on) => {
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([], { hosts: ['lab'] }) } })
  await $.session.start({ ...begin, isInteractive: false })
  await w.clock.advance(5000)
  expect(w.ssh).toHaveLength(0)
  await $.session.attach({ surface: 'desktop', clientId: 'a' })
  await w.clock.advance(1000)
  expect(w.ssh).toHaveLength(1)
})

test('pointing at a dial of a folded server says the number behind it', async ($, on) => {
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([], { hosts: ['lab', 'lab-2'] }) } })
  w.quiet.push('~\n=h cpu,100,0,0,900,0,0,0,0,0,0 4 8388608 4194304 104857600 52428800\n=e\n')
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane('desktop', 60))
  const drawn = JSON.stringify(await ui.drawn())
  for (const says of ['内存 50%，4 / 8 GB', '磁盘 50%，50 / 100 GB']) expect(drawn).toContain(says)
  expect(drawn).toContain('"scope":"dial-memory-lab","display":"flex"')
  await ui.unmount()
})

test('minimised on the desktop it is one line', async ($, on) => {
  const w = world(on, { ...busy, github: [OPEN] })
  await $.session.start(begin)
  await w.clock.advance(60_000)
  const ui = await $.ui.mount(pane('desktop', 30, 'widget'))
  expect((await ui.findAll({ type: 'Text' }))[0]?.text).toContain('1 个等你处理')
  await ui.unmount()
})

test('where servers are connected already the panel comes up small, and they connect by themselves', async ($, on) => {
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([], { hosts: ['web-1', 'lab'] }) } })
  await $.session.start(begin)
  await $.session.attach({ surface: 'desktop', clientId: 'a' })
  await w.clock.advance(1000)
  expect(w.seen.placed).toEqual(['widget'])
  expect(w.ssh.map(s => s.host).sort()).toEqual(['lab', 'web-1'])
})

test('small, trouble on a server is a red dot and its name; one break that mends at once is not', async ($, on) => {
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([], { hosts: ['lab'] }) }, ssh: { lab: Array.from({ length: 9 }, () => []) } })
  await $.session.start(begin)
  const ui = await $.ui.mount(pane('desktop', 30, 'widget'))
  const drawn = async () => JSON.stringify(await ui.drawn())
  await w.clock.advance(1000)
  expect(await drawn()).not.toContain('有问题')
  await w.clock.advance(30_000)
  expect(await drawn()).toContain('lab 有问题')
  expect(await drawn()).toContain('#dc5046')
  await ui.unmount()
})

for (const [name, attached, opens] of [['opens once the desktop app attaches, and only once', [], 1], ['opens on a reload where the app is attached already', ['desktop'], 1], ['leaves a terminal alone', ['terminal'], 0]] as const) {
  test(`the panel ${name}`, async ($, on) => {
    const w = world(on, { surfaces: [...attached] })
    await $.session.start(begin)
    if (attached.length === 0) {
      expect(w.opened).toHaveLength(0)
      await $.session.attach({ surface: 'desktop', clientId: 'a' })
      await $.session.attach({ surface: 'desktop', clientId: 'b' })
    }
    expect(w.opened).toHaveLength(opens)
  })
}
