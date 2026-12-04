import { expect, test } from 'claude-code/testing'
import { readEvents } from '../hooks/events'
import { begin, cmd, configText, HOME, NOW, world } from './world'
import { setLang } from '../hooks/i18n'

// These read the Chinese words; English is checked where a test says so.
setLang('zh')

const pane = (surface: 'desktop' | 'terminal' = 'desktop') => ({
  surface, plugin: 'aiops-watch', component: 'Pane' as const, requestId: 'aiops-watch',
  props: { title: 'Scout', isFocused: false, bodyColumns: 68, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} },
})
const text = (of: string) => ({ type: 'Text' as const, text: new RegExp(of) })
const sample = (status: string, state = 'running') => `=h cpu,100,0,0,900,0,0,0,0,0,0 4 8388608 4194304 104857600 52428800\n=p shop|${state}|${status}|s:1\n=p db|running|Up 2 weeks|d:1\n=e\n`
const files = { [`${HOME}/config.json`]: configText([], { hosts: ['lab'] }) }

async function opened($: any, on: any, over: object = {}) {
  const w = world(on, { files, ...over })
  w.quiet.push('~\n' + sample('Up 3 hours'))
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane())
  await ui.press({ key: 'box-lab/shop' })
  return { w, ui }
}

test('a restart waits five seconds in sight, then restarts exactly the container open, and says so', async ($, on) => {
  const { w, ui } = await opened($, on)
  await ui.press({ key: 'restart' })
  expect(await ui.find(text('马上重启 shop'))).toBeDefined()
  await w.clock.advance(4000)
  expect(w.restarts).toHaveLength(0)
  await w.clock.advance(1100)
  expect(w.restarts).toHaveLength(1)
  expect(w.restarts[0]).toContain('docker restart -t 10 shop 2>&1 | tail -c 300\n')
  expect(await ui.find(text('已重启'))).toBeDefined()
  await ui.unmount()
})

test('taken back within the five seconds, nothing is restarted; pressed twice, once', async ($, on) => {
  const { w, ui } = await opened($, on)
  await ui.press({ key: 'restart' })
  await ui.press({ key: 'restart-cancel' })
  await w.clock.advance(10_000)
  expect(w.restarts).toHaveLength(0)
  await ui.press({ key: 'restart' })
  await w.clock.advance(6000)
  expect(w.restarts).toHaveLength(1)
  await ui.unmount()
})

test('what failed is said in its own words; a stopped one is started instead', async ($, on) => {
  const { w, ui } = await opened($, on, { restart: ['Error response from daemon: Cannot restart container shop: permission denied\n', 0] })
  await ui.press({ key: 'restart' })
  await w.clock.advance(6000)
  expect(await ui.find(text('重启没有成功：Error response from daemon: Cannot restart'))).toBeDefined()
  await ui.unmount()
})

test('a stopped one is started instead', async ($, on) => {
  const w = world(on, { files })
  w.quiet.push('~\n' + sample('Exited (1) 3 minutes ago', 'exited'))
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane('terminal'))
  await ui.press({ key: 'stopped-lab' })
  await ui.press({ key: 'box-lab/shop' })
  expect((await ui.find({ key: 'restart' }))?.text).toContain('启动')
  await ui.press({ key: 'restart' })
  await w.clock.advance(6000)
  expect(w.restarts).toHaveLength(1)
  expect(await ui.find(text('已启动'))).toBeDefined()
  await ui.unmount()
})

test('the person\'s restart is on the timeline as theirs, and its stop and start raise no alarm', async ($, on) => {
  const told: string[] = []
  on('ui.notify', (_$, e) => {
    told.push(e.text)
    return { value: { isSent: true as const, channel: 'client' as const } }
  })
  const { w, ui } = await opened($, on)
  await w.clock.advance(20_000)
  await ui.press({ key: 'restart' })
  await w.clock.advance(6000)
  w.quiet.push(sample('Exited (137) 1 second ago', 'exited') + sample('Up 2 seconds'))
  await w.clock.advance(40_000)
  const saved = readEvents(w.files.get(`${HOME}/events.json`) ?? null, NOW + 999_999)
  expect(saved.map(e => e.text)).toContain('你重启了它')
  expect(saved.some(e => /停止了|重启了$|启动了/.test(e.text))).toBe(false)
  expect(told).toEqual([])
  await ui.unmount()
})

test('no command restarts anything, and names that are not a container\'s are refused', async ($, on) => {
  const w = world(on, { files })
  await $.session.start(begin)
  for (const args of ['restart lab shop', 'restart', 'docker restart shop']) expect((await $.command.run(cmd(args))).text).not.toContain('重启')
  await w.clock.advance(10_000)
  expect(w.restarts).toHaveLength(0)
})
