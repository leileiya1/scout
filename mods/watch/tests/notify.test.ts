import { expect, test } from 'claude-code/testing'
import { gather, type Event } from '../hooks/events'
import { setLang } from '../hooks/i18n'
import { begin, configText, HOME, NOW, target, world } from './world'

setLang('zh')

const e = (host: string, text: string, box = '', level: Event['level'] = 'bad', incident: number | null = null): Event => ({ at: NOW, level, host, box, text, incident })
const news = (...all: Event[]) => all.map(x => ({ e: x, key: x.incident !== null ? `incident-${x.incident}` : x.box ? `${x.host}/${x.box}` : x.host }))

test('one server is said as before; the same on more within ten minutes becomes one notification that grows', () => {
  const open = new Map()
  expect(gather(news(e('web-1', '连不上')), NOW, open)).toEqual({ cancel: [], send: [{ text: 'web-1 连不上', title: 'Scout', key: 'web-1' }] })
  const second = gather(news(e('web-2', '连不上'), e('web-3', '连不上')), NOW + 30_000, open)
  expect(second.cancel).toEqual(['web-1'])
  expect(second.send).toEqual([{ text: '连不上：web-1、web-2、web-3（3 台）', title: 'Scout', key: 'same-["bad","","连不上"]' }])
  const third = gather(news(...['a', 'b', 'c'].map(h => e(h, '连不上'))), NOW + 60_000, open)
  expect(third.cancel).toEqual([])
  expect(third.send.map(n => [n.text, n.key])).toEqual([['连不上：web-1、web-2、web-3、a、b 等 6 台', 'same-["bad","","连不上"]']])
  // Ten minutes on, it starts afresh.
  expect(gather(news(e('web-9', '连不上')), NOW + 11 * 60_000, open).send.map(n => n.text)).toEqual(['web-9 连不上'])
})

test('only the very same words merge; a container is named once; mends merge too; errors stay as they are', () => {
  const open = new Map()
  const sent = gather(news(
    e('db-1', '磁盘用了 93%', '', 'warn'), e('db-2', '磁盘用了 91%', '', 'warn'),
    e('web-1', '停止了，退出码 137', 'shop-api'), e('web-2', '停止了，退出码 137', 'shop-api'), e('web-3', '停止了，退出码 1', 'shop-api'),
    e('web-4', '恢复连接', '', 'good'), e('web-5', '恢复连接', '', 'good'),
    e('web-1', 'KeyError a.py:1：出现异常', 'shop-api', 'bad', 7), e('web-2', 'KeyError a.py:1：出现异常', 'shop-api', 'bad', 7),
  ), NOW, open).send
  expect(sent.map(n => [n.title, n.text])).toEqual([
    ['Scout', 'KeyError a.py:1：出现异常'],
    ['Scout', 'KeyError a.py:1：出现异常'],
    ['Scout', 'db-1 磁盘用了 93%'],
    ['Scout', 'db-2 磁盘用了 91%'],
    ['Scout', 'shop-api 停止了，退出码 137：web-1、web-2（2 台）'],
    ['Scout', 'web-3 · shop-api 停止了，退出码 1'],
    ['Scout · 已恢复', '恢复连接：web-4、web-5（2 台）'],
  ])
})

test('the words in English', () => {
  setLang('en')
  try {
    expect(gather(news(e('web-1', 'cannot be reached'), e('web-2', 'cannot be reached')), NOW, new Map()).send[0]!.text).toBe('cannot be reached: web-1, web-2 (2 servers)')
  } finally {
    setLang('zh')
  }
})

test('three servers lost at once: one notification, not three', async ($, on) => {
  const told: { text: string; key?: string }[] = []
  const cancelled: string[] = []
  on('ui.notify', (_$, x) => {
    told.push({ text: x.text, key: x.key })
    return { value: { isSent: true as const, channel: 'client' as const } }
  })
  on('ui.cancelNotify', (_$, x) => {
    cancelled.push(x.key)
    return { value: { isSent: true } }
  })
  const hosts = ['s-0', 's-1', 's-2', 's-3']
  const w = world(on, { files: { [`${HOME}/config.json`]: configText(hosts.map(host => target({ host }))) }, ssh: Object.fromEntries(['s-1', 's-2', 's-3'].map(host => [host, Array.from({ length: 99 }, () => [])])) })
  await $.session.start(begin)
  await w.clock.advance(60_000)
  const lost = told.filter(n => n.text.includes('连不上'))
  expect(lost.at(-1)?.text).toMatch(/^连不上.*：s-1、s-2、s-3（3 台）$/)
  // What was said for one before the others joined was taken back, so only the one stays.
  for (const n of lost.slice(0, -1)) expect(n.key === lost.at(-1)!.key || cancelled.includes(n.key!)).toBe(true)
})
