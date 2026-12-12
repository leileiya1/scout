// English unless the person chooses Chinese; the choice is theirs from the first screen and from the settings.
import { expect, test } from 'claude-code/testing'
import { begin, configText, hello, HOME, log, target, trace, world } from './world'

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
  expect(await ui.find(text('^设置$'))).toBeDefined()
  expect(await ui.find(text('^待处理$'))).toBeUndefined()
  await ui.press({ key: 'fold-settings-done' })
  expect(await ui.find(text('^待处理$'))).toBeDefined()
  expect((await $.command.run({ command: 'scout', args: 'pause', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })).text).toContain('已暂停')
  await ui.unmount()
})

for (const [lang, name] of [['en', 'English'], ['zh', 'Simplified Chinese']] as const) {
  test(`Claude is told to write the fix and the review in the person's language: ${name}`, async ($, on) => {
    const w = world(on, { files: { [`${HOME}/config.json`]: configText([target({ test: 't' })], { lang }) }, ssh: { 'web-1': [[hello() + log(1, trace(5))]] } })
    await $.session.start(begin)
    await w.clock.advance(60_000)
    expect(w.claude).toHaveLength(2)
    for (const c of w.claude) {
      expect(c.input).toContain(`in ${name}`)
      expect(c.input.split('<diff>')[0]).not.toMatch(/[\u4e00-\u9fff]/)
    }
  })
}
