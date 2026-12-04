import { expect, test } from 'claude-code/testing'
import { createSampler, knownServers } from '../hooks/metrics'
import { statusText } from '../hooks/view'
import { begin, configText, hello, HOME, NOW, OPEN, target, trace, log, world } from './world'

const pane = (surface: 'desktop' | 'terminal', bodyColumns = 68) => ({
  surface, plugin: 'aiops-watch', component: 'Pane' as const, requestId: 'aiops-watch',
  props: { title: 'Scout', isFocused: false, bodyColumns, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} },
})
const text = (of: string) => ({ type: 'Text' as const, text: new RegExp(of) })

// One sample of a machine with 4 cores, 8 GB and a 100 GB disk; `busy` and `idle` are its counters so far.
const sample = (busy: number, idle: number, boxes: string[], use: string[] = [], free = 4194304) =>
  [`=h cpu,${busy},0,0,${idle},0,0,0,0,0,0 4 8388608 ${free} 104857600 52428800`, ...boxes.map(b => `=p ${b}`), ...use.map(u => `=s ${u}`), '=e'].join('\n') + '\n'
const BOXES = ['shop-api|running|Up 3 weeks (healthy)|shop:1', 'mysql|running|Up 2 hours|mysql:8', 'old-job|exited|Exited (137) 2 days ago|job:1']
const USE = ['shop-api|12.50%|540.1MiB / 1GiB', 'mysql|250.00%|1.5GiB / 8GiB']
const feed = (text: string) => {
  const s = createSampler()
  for (const line of text.split('\n')) s.read(line)
  return s.stats()
}
const SSH_CONFIG = `# mine
Host github.com
  HostName ssh.github.com
Host code
  HostName gitlab.com
Host *
  ServerAliveInterval 30
Host school-linux
  HostName 10.0.0.17
  User me
  IdentityFile ~/.ssh/id_ed25519
Host lab
  HostName=10.0.0.18
Host "lab-2" -oProxyCommand=x
  hostname lab.example.com
`
const files = (config: string | null = null) => ({ '/h/.ssh/config': SSH_CONFIG, ...(config ? { [`${HOME}/config.json`]: config } : {}) })

test('a sample is the machine against its last one, and every container with Docker\'s own numbers', () => {
  expect(feed(sample(100, 900, BOXES, USE))).toMatchObject({ cpu: null, memory: 50, disk: 50, cores: 4, memoryText: '4 / 8 GB' })
  const s = feed(sample(100, 900, BOXES, USE) + sample(130, 970, BOXES, USE))!
  expect(s.cpu).toBe(30)
  expect(s.cpuTrend).toEqual([30])
  expect(s.memoryTrend).toEqual([50, 50])
  // Where a bar starts from.
  expect(s.containers[0]!.was).toBe(250)
  expect(s.containers.map(c => [c.name, c.isRunning, c.cpu, c.memory])).toEqual([['mysql', true, 250, '1.5 GB'], ['shop-api', true, 12.5, '540 MB'], ['old-job', false, null, '']])
})

test('rows keep their places whatever each uses; only trouble goes first', () => {
  const order = (use: string[], boxes = BOXES) => feed(sample(1, 9, boxes, use))!.containers.map(c => c.name)
  expect(order(['shop-api|90%|1MiB / 1GiB', 'mysql|1%|1MiB / 1GiB'])).toEqual(order(['shop-api|1%|1MiB / 1GiB', 'mysql|90%|1MiB / 1GiB']))
  expect(order([], [...BOXES, 'zoo|running|Up 1 hour (unhealthy)|z:1'])[0]).toBe('zoo')
})

test('half a sample, a Mac without /proc and hostile names change nothing', () => {
  expect(feed(sample(1, 9, BOXES).replace('=e', ''))).toBeNull()
  expect(feed('=h  4 100 50\n=p a|running|Up|x\n=e\n')).toBeNull()
  const s = feed(sample(1, 9, ['$(id)|running|Up|x', 'a b|running|Up|x', '-x|running|Up|x', 'ok|running|Up \u001b[31m1 day|x\u0007y'], ['ghost|1%|1MiB / 1GiB']))!
  expect(s.containers.map(c => [c.name, c.status, c.image])).toEqual([['ok', 'Up [31m1 day', 'xy']])
})

for (const [from, to] of [['Up 3 weeks (healthy)', '已运行 3 周'], ['Up About an hour', '已运行 1 小时'], ['Up Less than a second', '已运行 不到 1 秒'], ['Up 5 minutes (unhealthy)', '已运行 5 分钟，不健康'], ['Exited (137) 2 days ago', '退出码 137，2 天前'], ['Restarting (1) 3 seconds ago', '正在反复重启'], ['Created', '没有启动过']]) {
  test(`docker's "${from}" in Chinese`, () => { expect(statusText(from!)).toBe(to!) })
}

test('the ssh config gives servers by name: no code hosts, no patterns, nothing that reads as an option', () => {
  expect(knownServers(SSH_CONFIG).map(k => [k.name, k.address])).toEqual([['school-linux', '10.0.0.17'], ['lab', '10.0.0.18'], ['lab-2', 'lab.example.com']])
  expect(knownServers('Host a\n HostName 10.0.0.1\nHost b\n HostName 10.0.0.1\n')).toEqual([{ name: 'b', names: ['a', 'b'], address: '10.0.0.1' }])
  expect(knownServers('')).toEqual([])
})

test('servers in the ssh config are listed and left alone until pressed; then every container shows', async ($, on) => {
  const w = world(on, { files: files() })
  w.quiet.push('~\n' + sample(100, 900, BOXES, USE) + sample(130, 970, BOXES, USE))
  await $.session.start(begin)
  await w.clock.advance(60_000)
  const ui = await $.ui.mount(pane('desktop'))
  expect(await ui.find(text('^school-linux$'))).toBeDefined()
  expect(await ui.find(text('以后自动连接'))).toBeDefined()
  expect(await ui.find({ key: 'connect-code' })).toBeUndefined()
  expect(w.ssh).toHaveLength(0)
  await ui.press({ key: 'connect-school-linux' })
  await w.clock.advance(1000)
  expect(JSON.parse(w.files.get(`${HOME}/config.json`)!).hosts).toEqual(['school-linux'])
  expect(w.ssh.map(s => s.host)).toEqual(['school-linux'])
  expect(await ui.find({ key: 'connect-school-linux' })).toBeUndefined()
  for (const says of ['2 个运行中', '^250%$', '^540 MB$', '^30%$']) expect(await ui.find(text(says))).toBeDefined()
  await ui.press({ key: 'box-school-linux/shop-api' })
  expect(await ui.find(text('已运行 3 周'))).toBeDefined()
  expect(await ui.find({ key: 'box-school-linux/old-job' })).toBeUndefined()
  await ui.press({ key: 'stopped-school-linux' })
  await ui.press({ key: 'box-school-linux/old-job' })
  expect(await ui.find(text('退出码 137，2 天前'))).toBeDefined()
  // Looking at a server starts no Claude and says nothing to this one.
  expect(w.claude).toHaveLength(0)
  expect(w.seen.prompts).toBe(0)
  await ui.press({ key: 'disconnect-school-linux' })
  await w.clock.advance(1000)
  expect(JSON.parse(w.files.get(`${HOME}/config.json`)!).hosts).toEqual([])
  expect(await ui.find({ key: 'connect-school-linux' })).toBeDefined()
  await ui.unmount()
})

for (const [answer, says, isKept] of [[['', 255], '连不上。请先在终端运行一次 ssh lab', false], [['Darwin\n', 0], '不是 Linux', false], [['Linux\n', 0], '用不了 docker', true]] as const) {
  test(`connecting says what is wrong: ${says}`, async ($, on) => {
    const w = world(on, { files: files(), reach: { lab: answer } })
    await $.session.start(begin)
    await w.clock.advance(1000)
    const ui = await $.ui.mount(pane('desktop'))
    await ui.press({ key: 'connect-lab' })
    await w.clock.advance(1000)
    expect(await ui.find(text(says))).toBeDefined()
    expect(w.ssh).toHaveLength(isKept ? 1 : 0)
    await ui.unmount()
  })
}

test('a container gets its code folder in the panel, and is watched from then on', async ($, on) => {
  const w = world(on, { files: files(configText([], { hosts: ['school-linux'] })) })
  w.quiet.push('~\n' + sample(100, 900, BOXES, USE))
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane('desktop'))
  await ui.press({ key: 'box-school-linux/shop-api' })
  await ui.input({ key: 'link-school-linux/shop-api', kind: 'submit', text: '~/code/shop -- python3 -m unittest' })
  await w.clock.advance(1000)
  expect(JSON.parse(w.files.get(`${HOME}/config.json`)!)).toMatchObject({ hosts: ['school-linux'], targets: [{ host: 'school-linux', container: 'shop-api', repo: '/h/code/shop', test: 'python3 -m unittest' }] })
  expect(await ui.find(text('代码在 /h/code/shop'))).toBeDefined()
  await ui.unmount()
})

test('measures move when they come, once; any later drawing of them stands still, and nothing new draws nothing', async ($, on) => {
  const w = world(on, { files: files(configText([], { hosts: ['school-linux', 'lab'] })) })
  w.quiet.push('~\n' + sample(100, 900, BOXES, USE) + sample(130, 970, BOXES, USE))
  await $.session.start(begin)
  await w.clock.advance(1)
  const ui = await $.ui.mount(pane('desktop'))
  await ui.press({ key: 'machine-school-linux' })
  expect(JSON.stringify(await ui.drawn())).toContain('@keyframes t')
  await w.clock.advance(1000)
  await ui.press({ key: 'stopped-school-linux' })
  expect(await ui.find(text('^250%$'))).toBeDefined()
  expect(JSON.stringify(await ui.drawn())).not.toContain('@keyframes')
  await w.clock.advance(20_000)
  const before = w.seen.redraws
  await w.clock.advance(120_000)
  expect(w.seen.redraws).toBe(before)
  await ui.unmount()
})

test('a server put to rest keeps what is watched on it, and goes on from there when connected again', async ($, on) => {
  const w = world(on, { files: files(configText([target()], { hosts: ['lab'] })) })
  const config = () => JSON.parse(w.files.get(`${HOME}/config.json`)!)
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane('desktop'))
  await ui.press({ key: 'disconnect-school-linux' })
  await w.clock.advance(1000)
  expect(config()).toMatchObject({ hosts: ['lab'], resting: ['school-linux'], targets: [{ container: 'shop-a' }] })
  expect(await ui.find({ key: 'machine-school-linux' })).toBeUndefined()
  expect(w.ssh).toHaveLength(2)
  await ui.press({ key: 'connect-school-linux' })
  await w.clock.advance(1000)
  expect(config().resting).toEqual([])
  expect(w.ssh.at(-1)?.script).toContain('follow shop-a')
  await ui.unmount()
})

test('what is nearly full or unhealthy is put on top', async ($, on) => {
  const w = world(on, { files: files(configText([], { hosts: ['school-linux'] })) })
  w.quiet.push('~\n' + sample(1, 9, ['shop-api|running|Up 1 hour (unhealthy)|shop:1'], [], 100000))
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane('desktop'))
  expect(await ui.find(text('shop-api 不健康，内存用了 99%'))).toBeDefined()
  await ui.unmount()
})

test('a window that does not listen shows what the other last saw', async ($, on) => {
  const stats = feed(sample(100, 900, BOXES, USE))
  const live = { at: NOW - 5000, machines: [{ host: 'school-linux', state: '已连接', isUp: true, isLost: false, boxes: [], stats }] }
  const w = world(on, { files: { ...files(configText([], { hosts: ['school-linux'] })), [`${HOME}/live.json`]: JSON.stringify(live) }, isLocked: true })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane('desktop'))
  expect(await ui.find(text('^250%$'))).toBeDefined()
  expect(w.ssh).toHaveLength(0)
  await ui.unmount()
})

test('a terminal has the same page in characters', async ($, on) => {
  const w = world(on, { files: files(configText([], { hosts: ['school-linux'] })) })
  w.quiet.push('~\n' + sample(100, 900, BOXES, USE))
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane('terminal'))
  expect(await ui.find(text('^250%$'))).toBeDefined()
  expect(JSON.stringify(await ui.drawn())).not.toContain('<svg')
  await ui.unmount()
})

test('a fix judged already stays so while GitHub works out anew whether it can be merged', async ($, on) => {
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([target({ test: 't' })]) }, remote: 'https://github.com/me/shop.git', ssh: { 'school-linux': [[hello() + log(1, trace(5))]] }, github: [OPEN, { ...OPEN, mergeable: 'UNKNOWN' }] })
  await $.session.start(begin)
  await w.clock.advance(60_000)
  expect(w.state().incidents[0].verdict.size).toBe('small')
  await w.clock.advance(400_000)
  expect(w.state().incidents[0].pr.isMergeable).toBeNull()
  expect(w.state().incidents[0].verdict.size).toBe('small')
})
