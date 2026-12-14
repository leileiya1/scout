// Getting started in a minute, an error told with its cause, and less noise.
import { expect, test } from 'claude-code/testing'
import { digestOf } from '../hooks/digest'
import { parseFound, sshTrouble } from '../hooks/discover'
import { aloud, createJournal, isMuted, type Event } from '../hooks/events'
import { emptyBook, ignore, record, standing, takeNext } from '../hooks/incidents'
import { createSampler } from '../hooks/metrics'
import { causeOf, sayCause, trendOf } from '../hooks/story'
import type { Machine } from '../hooks/view'
import { at, begin, configText, HOME, NOW, target, world } from './world'
import { setLang } from '../hooks/i18n'

// These read the Chinese words; English is checked where a test says so.
setLang('zh')

const pane = (columns = 68) => ({
  surface: 'desktop' as const, plugin: 'scout', component: 'Pane' as const, requestId: 'scout',
  props: { title: 'Scout', isFocused: false, bodyColumns: columns, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} },
})
const text = (of: string) => ({ type: 'Text' as const, text: new RegExp(of) })
const crash = (when: string, commit = 'abc1234') => ({ kind: 'crash' as const, error: 'KeyError', file: 'shop/cart.py', line: 5, commit, at: when })
const event = (atMs: number, text: string, box = 'shop-a', level: Event['level'] = 'info'): Event => ({ at: atMs, level, host: 'web-1', box, text, incident: null })

test('what a server runs is matched to its GitHub project; a password in a remote is dropped with it', () => {
  const found = parseFound([
    '=c shop-api|https://github.com/acme/shop||',
    '=c worker||https://x-token:s3cret@github.com/acme/jobs.git',
    '=c db|||',
    '=c gitlab-app|https://gitlab.com/acme/app|',
    '=c -oProxy=x|https://github.com/acme/evil|',
    '=v billing.service|git@github.com:acme/billing.git',
    '=v bad;name.service|git@github.com:acme/x.git',
  ].join('\n'))
  expect(found).toEqual([
    { kind: 'container', ref: 'shop-api', as: 'shop-api', slug: 'acme/shop' },
    { kind: 'container', ref: 'worker', as: 'worker', slug: 'acme/jobs' },
    { kind: 'service', ref: 'billing', as: 'billing', slug: 'acme/billing' },
  ])
  expect(JSON.stringify(found)).not.toContain('s3cret')
})

test('a server that will not let this Mac in says what to do about it', () => {
  expect(sshTrouble('lab', 'Host key verification failed.')).toContain('ssh lab，核对后输入 yes')
  expect(sshTrouble('lab', '@@@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @@@')).toContain('ssh-keygen -R lab')
  expect(sshTrouble('lab', 'me@1.2.3.4: Permission denied (publickey).')).toContain('ssh-copy-id lab')
  expect(sshTrouble('lab', 'ssh: Could not resolve hostname lab: nodename nor servname provided')).toContain('HostName')
  expect(sshTrouble('lab', 'ssh: connect to host 1.2.3.4 port 22: Operation timed out')).toContain('VPN')
  expect(sshTrouble('lab', 'ssh: connect to host 1.2.3.4 port 22: Connection refused')).toContain('端口')
  expect(sshTrouble('lab', '')).toContain('连不上')
})

test('connecting tells the reason ssh gave', async ($, on) => {
  const w = world(on, { files: { '/h/.ssh/config': 'Host lab\n  HostName 10.0.0.18\n' }, reach: { lab: ['', 255, 'Host key verification failed.\n'] } })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane())
  await ui.press({ key: 'connect-lab' })
  await w.clock.advance(1000)
  expect(await ui.find(text('The host key of lab is not trusted yet'))).toBeDefined()
  await ui.unmount()
})

test('on a connected server, what was built from a GitHub project is offered; one press watches it with its clone here', async ($, on) => {
  const w = world(on, {
    files: { [`${HOME}/config.json`]: configText([], { hosts: ['web-1'] }) },
    discover: '=c shop-a|https://github.com/acme/shop||\n=c jobs|https://github.com/oven-sh/bun|git@github.com:acme/jobs.git\n=c es|https://github.com/elastic/elasticsearch|\n',
    upstream: ['elastic/elasticsearch', 'oven-sh/bun'],
    clones: '/h/code/shop/.git\n/h/old/shop/.git\n',
    remote: 'https://github.com/acme/shop.git',
  })
  w.quiet.push('~\n')
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane())
  await w.clock.advance(1000)
  expect(await ui.find(text('发现 2 个能对上 GitHub 项目'))).toBeDefined()
  expect(await ui.find(text('本机代码在 /h/code/shop'))).toBeDefined()
  // jobs is built on bun's image, but its checkout says acme/jobs; Elasticsearch is somebody else's and not offered.
  // It has no clone whose origin is acme/jobs: the git mock answers acme/shop for every folder.
  expect(await ui.find(text('本机还没有这个项目'))).toBeDefined()
  await ui.press({ key: 'adopt-web-1/shop-a' })
  await w.clock.advance(1000)
  expect(JSON.parse(w.files.get(`${HOME}/config.json`)!).targets).toMatchObject([{ host: 'web-1', container: 'shop-a', repo: '/h/code/shop', root: '/app' }])
  expect(await ui.find(text('发现 1 个'))).toBeDefined()
  await ui.press({ key: 'adopt-web-1/jobs' })
  await w.clock.advance(1000)
  expect(w.gh.some(g => g.argv.join(' ') === `gh repo clone acme/jobs ${HOME}/repos/acme/jobs -- --quiet`)).toBe(true)
  expect(JSON.parse(w.files.get(`${HOME}/config.json`)!).targets[1]).toMatchObject({ container: 'jobs', repo: `${HOME}/repos/acme/jobs` })
  await ui.unmount()
})

test('an error that began right after a release says so, and how it goes', () => {
  const first = Date.parse(at(0))
  const i = { places: ['web-1/shop-a'], firstAt: at(0), finding: crash(at(0)) }
  const events = [event(first - 5 * 3600_000, '重新部署了'), event(first - 3 * 60_000, '重新部署了'), event(first - 60_000, '重新部署了', 'other'), event(first + 20_000, '重启了')]
  expect(causeOf(i, events)?.at).toBe(first - 3 * 60_000)
  expect(sayCause(i, events)).toMatch(/^\d\d:\d\d shop-a 重新部署（版本 abc1234）后 3 分钟开始出现$/)
  // Noticed with the next measure, a little after the error, still counts; a day before does not.
  expect(causeOf(i, [event(first + 30_000, '重新部署了')])).not.toBeNull()
  expect(causeOf(i, [event(first - 25 * 3600_000, '重新部署了')])).toBeNull()
  const now = first + 3600_000
  const rising = trendOf({ hits: [...Array(2)].map((_, n) => now - 90 * 60_000 + n).concat([...Array(6)].map((_, n) => now - 60_000 * (n + 1))), lastAt: new Date(now - 60_000).toISOString() }, now)
  expect(rising).toMatchObject({ hour: 6, before: 2, isRising: true, says: '最近一小时 6 次，在增加' })
  expect(rising.perHour).toHaveLength(24)
  expect(trendOf({ hits: [now - 40 * 60_000], lastAt: new Date(now - 40 * 60_000).toISOString() }, now).says).toBe('已经 40 分钟没再出现')
})

test('the same error is one incident, counted by the hour; left alone it is only counted', () => {
  const book = emptyBook()
  const t = target()
  const { incident } = record(book, t, crash(at(1)))
  record(book, t, crash(at(2)))
  expect(incident.hits).toHaveLength(2)
  expect(ignore(incident)).toBe(true)
  expect(standing(incident)).toBe('over')
  expect(takeNext(book, NOW)).toBeNull()
  // A new version of the code does not take it up again.
  record(book, t, crash(at(3), 'def5678'))
  expect(incident).toMatchObject({ count: 3, status: 'waiting', isIgnored: true })
  expect(ignore(incident)).toBe(true)
  expect(takeNext(book, NOW)?.id).toBe(incident.id)
  // Not while Claude is at it.
  expect(ignore(incident)).toBe(false)
})

test('busy is no news for a server that always is: only far above its usual, for a minute', () => {
  const s = createSampler()
  let idle = 0
  let busy = 0
  const machine = (n: number): Machine => ({ host: 'lab', state: '已连接', isUp: true, isLost: false, boxes: [], stats: s.stats(), statsAt: n, forecast: null, checks: [], certs: [] })
  const feed = (percent: number) => {
    busy += percent
    idle += 100 - percent
    s.read(`=h cpu,${busy},0,0,${idle},0,0,0,0,0,0 4 8388608 4194304 104857600 52428800`)
    s.read('=e')
  }
  const j = createJournal([])
  const said: string[] = []
  for (let n = 0; n < 200; n++) {
    feed(n % 2 ? 15 : 25)
    said.push(...j.see([machine(n)], [], NOW + n).map(e => e.text))
  }
  expect(said).toEqual([])
  for (let n = 200; n < 206; n++) {
    feed(90)
    said.push(...j.see([machine(n)], [], NOW + n).map(e => e.text))
  }
  expect(said).toHaveLength(1)
  expect(said[0]).toMatch(/^CPU 异常偏高 90%，平时约 2\d%$/)
  feed(22)
  expect(j.see([machine(300)], [], NOW).map(e => e.text)).toEqual(['CPU 回到 22%'])
})

test('a disk full in a week waits for the daily note; a muted container is not said aloud', () => {
  const told = new Map()
  expect(aloud(event(NOW, '磁盘按现在的速度约 6 天后写满', '', 'warn'), NOW, told)).toBeNull()
  expect(aloud(event(NOW, '磁盘按现在的速度约 1 天后写满', '', 'bad'), NOW, told)).not.toBeNull()
  expect(aloud(event(NOW, 'CPU 异常偏高 90%，平时约 20%', '', 'warn'), NOW, told)).toBe('web-1-cpu')
  expect([isMuted(event(NOW, '停止了', 'noisy'), ['web-1/noisy']), isMuted(event(NOW, '停止了', 'shop-a'), ['web-1/noisy']), isMuted(event(NOW, '连不上', ''), ['web-1/'])]).toEqual([true, false, false])
})

test('a container is muted from the timeline with one press, and unmuted with another', async ($, on) => {
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([], { hosts: ['web-1'] }), [`${HOME}/events.json`]: JSON.stringify([event(NOW - 60_000, '重启了', 'noisy', 'warn')]) } })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane())
  await ui.press({ key: 'tab-events' })
  await ui.press({ key: 'mute-web-1/noisy' })
  await w.clock.advance(100)
  expect(JSON.parse(w.files.get(`${HOME}/config.json`)!).muted).toEqual(['web-1/noisy'])
  await ui.press({ key: 'mute-web-1/noisy' })
  await w.clock.advance(100)
  expect(JSON.parse(w.files.get(`${HOME}/config.json`)!).muted).toEqual([])
  await ui.unmount()
})

test('the day in one note: new problems, what was fixed, what waits, and what was not worth a notification', () => {
  const book = emptyBook()
  const { incident } = record(book, target(), crash(new Date(NOW - 3600_000).toISOString()))
  incident.status = 'failed'
  const events = [event(NOW - 2 * 3600_000, '连不上', '', 'bad'), event(NOW - 3600_000, '磁盘按现在的速度约 6 天后写满', '', 'warn')]
  expect(digestOf(events, book.incidents, NOW)).toBe('过去一天：1 个新问题；1 个等你处理；服务器出了 1 次状况；web-1 磁盘按现在的速度约 6 天后写满')
  expect(digestOf([], [], NOW)).toBe('过去一天一切正常')
})

test('the daily note comes once a day from nine, and not on the first day', async ($, on) => {
  const sent: string[] = []
  on('ui.notify', (_$, e) => {
    sent.push(`${e.title} ${e.text}`)
    return { value: { isSent: true as const, channel: 'client' as const } }
  })
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([], { hosts: ['web-1'] }) } })
  w.quiet.push('~\n')
  await $.session.start(begin)
  await w.clock.advance(60_000)
  expect(sent).toEqual([])
  expect(w.files.get(`${HOME}/digest`)).toBe(new Date(NOW).toDateString())
  w.files.set(`${HOME}/digest`, 'Mon Jan 01 2001')
  await w.clock.advance(15_000)
  await w.clock.advance(15_000)
  expect(sent).toEqual(new Date(NOW).getHours() >= 9 ? ['Scout 日报 过去一天一切正常'] : [])
})

test('an error can be left alone from its details, and taken up again', async ($, on) => {
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([target()]) }, answer: { outcome: 'analysed', summary: '数据库连不上，不是代码问题。' }, ssh: { 'web-1': [['shop-a @' + at(0) + ' abc1234\n~\n' + 'shop-a !exited 1 false 2026-12-04T10:00:05.123Z\n']] } })
  await $.session.start(begin)
  await w.clock.advance(60_000)
  const ui = await $.ui.mount(pane())
  await ui.press({ key: 'tab-todo' })
  await ui.press({ key: 'ignore-1' })
  await w.clock.advance(100)
  expect(w.state().incidents[0].isIgnored).toBe(true)
  await ui.press({ key: 'tab-done' })
  await ui.press({ key: 'open-1' })
  expect(await ui.find(text('不用管，只记次数'))).toBeDefined()
  await ui.press({ key: 'ignore-1' })
  await w.clock.advance(100)
  expect(w.state().incidents[0].isIgnored).toBe(false)
  await ui.unmount()
})

test('an earlier version kept its files in ~/.aiops-watch: the first start moves them to ~/.scout, once', async ($, on) => {
  const config = configText([], { hosts: ['web-1'] })
  const w = world(on, { files: { '/h/.aiops-watch/config.json': config, '/h/.aiops-watch/state.json': '{"incidents":[]}', '/h/.aiops-watch/repos/shop/README': 'x' } })
  await $.session.start(begin)
  await w.clock.advance(1000)
  expect([w.files.get(`${HOME}/config.json`), w.files.has(`${HOME}/state.json`), w.files.has('/h/.aiops-watch/config.json')]).toEqual([config, true, false])
  // 子目录留在原处（下载的仓库）；新目录有了设置，以后不再搬。
  expect(w.files.has('/h/.aiops-watch/repos/shop/README')).toBe(true)
})
