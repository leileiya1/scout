import { expect, test } from 'claude-code/testing'
import { setLang } from '../hooks/i18n'
import type { Incident } from '../hooks/incidents'
import type { Machine } from '../hooks/view'
import { spreads, tagOf, versionSays } from '../hooks/versions'
import { begin, configText, hello, HOME, log, target, trace, world } from './world'

setLang('zh')

const pane = { surface: 'desktop' as const, plugin: 'aiops-watch', component: 'Pane' as const, requestId: 'aiops-watch', props: { title: 'Scout', isFocused: false, bodyColumns: 100, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} } }
const gone = (text: string) => ({ type: 'Text' as const, text: new RegExp(text) })

// 一台服务器：被监听的容器带提交号，其余容器只有镜像名。
const server = (host: string, watched: Record<string, string | null>, images: Record<string, string> = {}): Machine => ({
  host, state: '已连接', isUp: true, isLost: false, statsAt: 0, forecast: null, checks: [], certs: [],
  boxes: Object.entries(watched).map(([name, commit]) => ({ name, project: '/code/shop', state: '运行中', isUp: true, commit })),
  stats: { containers: Object.entries(images).map(([name, image]) => ({ name, image, isRunning: true, isUnhealthy: false, status: 'Up 1 hour', id: '', cpu: null, was: 0, memory: '' })) } as unknown as Machine['stats'],
})
const open = (places: string[]) => ({ places, isIgnored: false, status: 'waiting' }) as unknown as Incident

test('a tag is what follows the last colon of the name, not a port; latest and none say nothing', () => {
  expect(tagOf('registry:5000/shop/api:1.8.2@sha256:abc')).toBe('1.8.2')
  expect(tagOf('nginx:1.27-alpine')).toBe('1.27-alpine')
  expect(tagOf('registry:5000/shop/api')).toBeNull()
  expect(tagOf('redis:latest')).toBeNull()
  expect(tagOf('redis')).toBeNull()
})

test('by commit where every server has one, else by tag; mixed first, with where the errors are', () => {
  const machines = [
    server('web-1', { shop: 'aaa11112222' }, { nginx: 'nginx:1.27', redis: 'redis:7' }),
    server('web-2', { shop: 'aaa11113333' }, { nginx: 'nginx:1.27', redis: 'redis:7' }),
    server('web-3', { shop: 'bbb22224444' }, { nginx: 'nginx:1.25' }),
    server('db-1', {}, { postgres: 'postgres:16' }),
  ]
  const all = spreads(machines, [open(['web-3/shop'])])
  expect(all.map(s => [s.name, s.isMixed, s.groups.map(g => [g.version, g.hosts, g.failing])])).toEqual([
    ['nginx', true, [['1.27', ['web-1', 'web-2'], []], ['1.25', ['web-3'], []]]],
    ['shop', true, [['aaa1111', ['web-1', 'web-2'], []], ['bbb2222', ['web-3'], ['web-3']]]],
    ['redis', false, [['7', ['web-1', 'web-2'], []]]],
  ])
  // One server without a commit: the tags are compared instead, never a commit with a tag.
  const half = spreads([server('a', { shop: 'aaa1111' }, { shop: 'shop:2.0' }), server('b', { shop: null }, { shop: 'shop:2.0' })], [])
  expect(half.map(s => [s.name, s.isMixed, s.groups.map(g => g.version)])).toEqual([['shop', false, ['2.0']]])
})

test('the error said by version only where one version has it and another has not', () => {
  const machines = [server('web-1', { shop: 'aaa1111' }), server('web-2', { shop: 'aaa1111' }), server('web-3', { shop: 'bbb2222' })]
  const only = open(['web-1/shop', 'web-2/shop'])
  expect(versionSays(only, machines, [only])).toBe('只在跑 aaa1111 的 2 台上出现，跑 bbb2222 的 web-3 没有')
  const both = open(['web-1/shop', 'web-3/shop'])
  expect(versionSays(both, machines, [both])).toBeNull()
  const same = [server('web-1', { shop: 'aaa1111' }), server('web-2', { shop: 'aaa1111' })]
  expect(versionSays(only, same, [only])).toBeNull()
  setLang('en')
  expect(versionSays(only, machines, [only])).toBe('Only on 2 running aaa1111; not on web-3 on bbb2222')
  setLang('zh')
})

test('on the panel: the error says which version has it, and the servers page lists the versions', async ($, on) => {
  const hosts = ['web-1', 'web-2', 'web-3']
  const w = world(on, {
    files: { [`${HOME}/config.json`]: configText(hosts.map(host => target({ host }))) }, remote: 'https://github.com/me/shop.git',
    stay: Object.fromEntries(hosts.map((host, n) => [host, hello('shop-a', n < 2 ? 'aaa1111' : 'bbb2222') + '~\n' + (n < 2 ? log(1, trace(5)) : '')])),
  })
  await $.session.start(begin)
  await w.clock.advance(60_000)
  const ui = await $.ui.mount(pane)
  expect(await ui.find(gone('只在跑 aaa1111 的 2 台上出现，跑 bbb2222 的 web-3 没有'))).toBeDefined()
  await ui.press({ key: 'tab-servers' })
  expect(await ui.find(gone('^版本不一致$'))).toBeDefined()
  expect(await ui.find(gone('^2 台有报错$'))).toBeDefined()
  expect(await ui.find(gone('^web-1、web-2$'))).toBeDefined()
  await ui.unmount()
})
