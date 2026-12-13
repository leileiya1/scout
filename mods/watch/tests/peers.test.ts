import { expect, test } from 'claude-code/testing'
import { setLang } from '../hooks/i18n'
import { prefixOf } from '../hooks/peers'
import { worries, type Machine } from '../hooks/view'

setLang('zh')

// cpu 是最近几次的读数（最后一个是当前），memory 和 disk 是当前百分比。
const server = (host: string, cpu: readonly number[], memory = 40, disk = 50, over: Partial<Machine> = {}): Machine => ({
  host, state: '已连接', isUp: true, isLost: false, boxes: [], statsAt: 0, forecast: null, checks: [], certs: [],
  stats: { cores: 4, cpu: cpu.at(-1) ?? null, memory, disk, memoryText: '', diskText: '', memoryLeft: '', diskLeft: '', diskUsed: 0, diskTotal: 0, cpuTrend: cpu, memoryTrend: Array(8).fill(memory), containers: [] },
  ...over,
})
const flat = (n: number) => Array(8).fill(n)
const said = (machines: Machine[]) => Object.fromEntries(worries({ machines, isPaused: false }).map(w => [w.machine.host, w.says]))

test('the group is the name without its number', () => {
  expect(['web-1', 'web_02', 'web.3', 'db', 'node7'].map(prefixOf)).toEqual(['web', 'web', 'web', 'db', 'node'])
})

test('a server well above the rest of its group is a worry, with what the group usually does', () => {
  const group = [server('web-1', flat(20)), server('web-2', flat(25)), server('web-3', flat(18)), server('web-7', flat(80))]
  expect(said(group)).toEqual({ 'web-7': 'CPU 80%，同组 web 一般 20%' })
})

test('memory and disk are compared the same way', () => {
  const group = [server('db-1', flat(10), 30, 40), server('db-2', flat(10), 85, 82), server('db-3', flat(10), 35, 45)]
  expect(said(group)).toEqual({ 'db-2': '内存 85%，同组 db 一般 33%，磁盘 82%，同组 db 一般 43%' })
})

test('CPU pinned for two minutes is a worry on its own, and is not said again as a comparison', () => {
  const group = [server('web-1', flat(20)), server('web-2', flat(20)), server('web-7', [91, 96, 97, 95, 99, 93, 96, 96])]
  expect(said(group)).toEqual({ 'web-7': 'CPU 2 分钟都在 91% 以上' })
  expect(said([server('solo', flat(95))])).toEqual({ solo: 'CPU 2 分钟都在 95% 以上' })
})

test('one spike, a busy group, a group too small, or too few readings say nothing', () => {
  const spike = [server('web-1', flat(20)), server('web-2', flat(20)), server('web-3', [20, 20, 20, 20, 20, 20, 20, 99])]
  expect(said(spike)).toEqual({})
  const busy = [server('web-1', flat(85)), server('web-2', flat(80)), server('web-3', flat(88))]
  expect(said(busy)).toEqual({})
  expect(said([server('web-1', flat(10)), server('web-2', flat(80))])).toEqual({})
  expect(said([server('web-1', flat(10)), server('web-2', flat(10)), server('web-3', [80, 80, 80])])).toEqual({})
})

test('a server that is lost is no peer, and what is full is said once', () => {
  const lost = server('web-1', flat(20), 40, 50, { isUp: false, isLost: true, stats: null })
  expect(said([lost, server('web-2', flat(20)), server('web-3', flat(80))])).toEqual({ 'web-1': '连不上，会自动重试' })
  const full = [server('db-1', flat(10), 40, 40), server('db-2', flat(10), 40, 45), server('db-3', flat(10), 40, 93)]
  expect(said(full)).toEqual({ 'db-3': '磁盘用了 93%' })
})

test('the words in English', () => {
  setLang('en')
  try {
    expect(said([server('web-1', flat(20)), server('web-2', flat(20)), server('web-7', flat(80))])).toEqual({ 'web-7': 'CPU 80%, web servers usually 20%' })
  } finally {
    setLang('zh')
  }
})
