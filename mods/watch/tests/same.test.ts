import { expect, test } from 'claude-code/testing'
import { setLang } from '../hooks/i18n'
import { headline, sameTrouble, worries, type Machine, type View } from '../hooks/view'

setLang('zh')

const server = (host: string, over: Partial<Machine> = {}): Machine => ({ host, state: '已连接', isUp: true, isLost: false, boxes: [], stats: null, statsAt: 0, forecast: null, checks: [], certs: [], ...over })
const lost = (host: string) => server(host, { isUp: false, isLost: true, state: '连不上' })
const down = (host: string, name: string) => server(host, { boxes: [{ name, project: '/code/shop', state: '退出码 137', isUp: false } as Machine['boxes'][number]] })
const view = (machines: Machine[]) => ({ machines, isPaused: false, problem: '', incidents: [], isLeader: true }) as unknown as View

test('servers are grouped by their first trouble, each in one group, in the order given', () => {
  const machines = [lost('a-1'), down('b-1', 'shop-api'), lost('a-2'), down('b-2', 'shop-api'), down('c-1', 'mail')]
  const groups = sameTrouble(worries({ machines, isPaused: false }))
  expect(groups.map(g => [g.key, g.label, g.worries.map(w => w.machine.host)])).toEqual([
    ['lost', '连不上，会自动重试', ['a-1', 'a-2']],
    ['down:shop-api', 'shop-api 停了', ['b-1', 'b-2']],
    ['down:mail', 'mail 停了', ['c-1']],
  ])
})

test('the headline names the one trouble many servers share, and counts when they differ', () => {
  expect(headline(view([lost('a-1'), lost('a-2'), lost('a-3')])).text).toBe('连不上，会自动重试：3 台')
  expect(headline(view([lost('a-1'), down('b-1', 'shop-api')])).text).toBe('2 台服务器有问题')
  expect(headline(view([lost('a-1')])).text).toBe('a-1 连不上，会自动重试')
})
