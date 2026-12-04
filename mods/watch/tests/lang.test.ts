// English unless the person chooses Chinese; the choice is theirs from the first screen and from the settings.
import { expect, test } from 'claude-code/testing'
import { begin, configText, HOME, world } from './world'

const pane = () => ({
  surface: 'desktop' as const, plugin: 'aiops-watch', component: 'Pane' as const, requestId: 'aiops-watch',
  props: { title: 'Scout', isFocused: false, bodyColumns: 68, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} },
})
const text = (of: string) => ({ type: 'Text' as const, text: new RegExp(of) })

test('the first screen is in English, and one press there switches to Chinese', async ($, on) => {
  const w = world(on, { files: { '/h/.ssh/config': 'Host lab\n  HostName 10.0.0.18\n' } })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane())
  expect(await ui.find(text('^Welcome to Scout$'))).toBeDefined()
  expect(await ui.find(text('^Pick a server$'))).toBeDefined()
  await ui.press({ key: 'welcome-lang' })
  await w.clock.advance(100)
  expect(JSON.parse(w.files.get(`${HOME}/config.json`)!).lang).toBe('zh')
  expect(await ui.find(text('^欢迎使用 Scout$'))).toBeDefined()
  await ui.press({ key: 'welcome-lang' })
  await w.clock.advance(100)
  expect(await ui.find(text('^Welcome to Scout$'))).toBeDefined()
  await ui.unmount()
})

test('the language is a setting like the others, and the panel follows it at once', async ($, on) => {
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([], { hosts: ['lab'], lang: 'en' }) } })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane())
  expect(await ui.find(text('^To do$'))).toBeDefined()
  await ui.press({ key: 'fold-settings' })
  await ui.select({ key: 'set-lang', value: 'zh' })
  await w.clock.advance(100)
  expect(JSON.parse(w.files.get(`${HOME}/config.json`)!).lang).toBe('zh')
  expect(await ui.find(text('^待处理$'))).toBeDefined()
  expect((await $.command.run({ command: 'scout', args: 'pause', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })).text).toContain('已暂停')
  await ui.unmount()
})
