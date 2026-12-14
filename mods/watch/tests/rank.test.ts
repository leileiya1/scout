import { expect, test } from 'claude-code/testing'
import { setLang } from '../hooks/i18n'
import { createSampler } from '../hooks/metrics'
import { createRanking, mbOf, rowsOf, type Ranked } from '../hooks/rank'
import type { Machine } from '../hooks/view'
import { begin, configText, HOME, NOW, world } from './world'

setLang('zh')

const pane = { surface: 'desktop' as const, plugin: 'aiops-watch', component: 'Pane' as const, requestId: 'aiops-watch', props: { title: 'Scout', isFocused: false, bodyColumns: 100, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} } }
const text = (of: string) => ({ type: 'Text' as const, text: new RegExp(of) })
// 一次采样里的容器：“名字|状态|说明|镜像”，以及 docker stats 的“名字|CPU|内存”。
const stats = (boxes: string[], use: string[]) => {
  const s = createSampler()
  for (const line of ['=h cpu,100,0,0,900,0,0,0,0,0,0 4 8388608 4194304 104857600 52428800', ...boxes.map(b => `=p ${b}`), ...use.map(u => `=s ${u}`), '=e']) s.read(line)
  return s.stats()
}
const machine = (host: string, boxes: string[], use: string[], over: Partial<Machine> = {}): Machine => ({ host, state: '已连接', isUp: true, isLost: false, boxes: [], stats: stats(boxes, use), statsAt: 0, forecast: null, checks: [], certs: [], ...over })
const row = (name: string, value: number, host = 'web-1'): Ranked => ({ host, name, value, cpu: value, memory: '' })
const names = (rows: readonly Ranked[]) => rows.map(r => r.name)

test('memory as the card writes it is read back into MB', () => {
  expect(['412 MB', '1.5 GB', '1.2 TB', '1 MB', '', '3 kB'].map(mbOf)).toEqual([412, 1536, 1.2 * 1_048_576, 1, null, null])
})

test('only running containers on connected servers, and only what has been measured', () => {
  const machines = [
    machine('web-1', ['shop|running|Up 1 hour|s:1', 'old|exited|Exited (0) 2 days ago|o:1'], ['shop|12.50%|540.1MiB / 1GiB', 'old|0.00%|0B / 0B']),
    machine('web-2', ['api|running|Up 1 hour|a:1'], ['api|250.00%|1.5GiB / 8GiB']),
    machine('db-1', ['db|running|Up 1 hour|d:1'], ['db|5.00%|2GiB / 8GiB'], { isUp: false }),
  ]
  expect(rowsOf(machines, 'cpu').map(r => [r.host, r.name, r.value])).toEqual([['web-1', 'shop', 12.5], ['web-2', 'api', 250]])
  expect(rowsOf(machines, 'memory').map(r => [r.name, r.value, r.memory])).toEqual([['shop', 540, '540 MB'], ['api', 1536, '1.5 GB']])
})

test('rows keep their places while the numbers only wobble, and move when they really change', () => {
  const rank = createRanking()
  expect(names(rank([row('a', 20), row('b', 30), row('c', 10)], 'cpu'))).toEqual(['b', 'a', 'c'])
  // 差 5 个百分点以内：名次不动，哪怕数字已经反过来了。
  expect(names(rank([row('a', 24), row('b', 26), row('c', 10)], 'cpu'))).toEqual(['b', 'a', 'c'])
  // 真变多了才换。
  expect(names(rank([row('a', 40), row('b', 26), row('c', 10)], 'cpu'))).toEqual(['a', 'b', 'c'])
  // 一样多时按名字；不在了的忘掉，回来时按新值排。
  expect(names(rank([row('z', 5), row('y', 5)], 'cpu'))).toEqual(['y', 'z'])
  expect(names(rank([row('a', 1), row('y', 5)], 'cpu'))).toEqual(['y', 'a'])
  // 内存按 10%（至少 16 MB）算“差得不多”；只列前几个。
  const memory = createRanking()
  expect(names(memory([row('a', 1000), row('b', 1050)], 'memory'))).toEqual(['b', 'a'])
  expect(names(memory([row('a', 1090), row('b', 1050)], 'memory'))).toEqual(['b', 'a'])
  expect(names(memory([row('a', 1300), row('b', 1050), row('c', 10)], 'memory', 2))).toEqual(['a', 'b'])
})

test('on the servers page: the busiest across servers, by CPU or memory, and a press opens the one it names', async ($, on) => {
  const live = { at: NOW, machines: [
    machine('web-1', ['shop|running|Up 1 hour|s:1', 'cache|running|Up 1 hour|c:1'], ['shop|12.50%|540.1MiB / 1GiB', 'cache|1.00%|3.2GiB / 8GiB']),
    machine('web-2', ['api|running|Up 1 hour|a:1'], ['api|250.00%|1.5GiB / 8GiB']),
  ] }
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([], { hosts: ['web-1', 'web-2'] }), [`${HOME}/live.json`]: JSON.stringify(live) }, isLocked: true })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane)
  const order = async () => (await ui.findAll({ type: 'Button' })).map(b => String(b.props.label ?? '')).filter(l => l.startsWith('展开 ') && l.includes(' 上的 '))
  expect(await order()).toEqual(['展开 web-2 上的 api', '展开 web-1 上的 shop', '展开 web-1 上的 cache'])
  expect(await ui.find(text('^资源排行$'))).toBeDefined()
  await ui.press({ key: 'rank-by-memory' })
  expect(await order()).toEqual(['展开 web-1 上的 cache', '展开 web-2 上的 api', '展开 web-1 上的 shop'])
  // 两台时卡片默认都收着；点一行展开 web-2 和它上面的 api，读 api 的日志。
  expect(await ui.find(text('^健康检查$'))).toBeUndefined()
  await ui.press({ key: 'rank-web-2-api' })
  expect(await ui.find(text('^健康检查$'))).toBeDefined()
  expect(w.logs.at(-1)).toContain('docker logs --tail 300 --timestamps api')
  await ui.unmount()
})
