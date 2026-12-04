// Away from the panel: the row above the prompt, the phone's panel, and asking a server a question.
import { expect, test } from 'claude-code/testing'
import { readAudit } from '../hooks/audit'
import { CHECKS } from '../hooks/probe'
import { SHIM } from '../hooks/targets'
import { begin, configText, HOME, NOW, OPEN, target, world } from './world'
import { setLang } from '../hooks/i18n'

// These read the Chinese words; English is checked where a test says so.
setLang('zh')

const text = (of: string) => ({ type: 'Text' as const, text: new RegExp(of) })
const pane = (surface: 'desktop' | 'mobile', bodyColumns = 68) => ({
  surface, plugin: 'aiops-watch', component: 'Pane' as const, requestId: 'aiops-watch',
  props: { title: 'Scout', isFocused: false, bodyColumns, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} },
})
const band = (surface: 'terminal' | 'mobile' = 'terminal') => ({
  surface, plugin: 'aiops-watch', component: 'AbovePrompt' as const,
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 5, bodyColumns: 80, scroll: { offset: 0, bodyRows: 5 }, view: {} },
})
const iso = (at: number) => new Date(at).toISOString()
const open = { number: 7, url: 'https://github.com/me/shop/pull/7', title: '', head: 'feedc0de', openedAt: 0, state: 'open', checks: 'pass', isMergeable: true, isChanged: false, hasCi: true }
const waiting = (over: object = {}) => ({
  id: 1, key: 'k1', repo: '/code/shop', name: 'KeyError', finding: { kind: 'crash', error: 'KeyError', file: 'shop/cart.py', line: 5, commit: null, at: iso(NOW - 600_000) }, test: '', places: ['web-1/shop-a'], seen: {}, count: 3,
  firstAt: iso(NOW - 600_000), lastAt: iso(NOW - 60_000), status: 'pushed', attempts: 1, step: '', title: '空购物车打开页面会报错', note: '购物车为空时返回 0。', branch: 'fix/1',
  changes: [{ path: 'shop/cart.py', added: 2, removed: 0, isTest: false, isNew: false }], proof: 'proven', review: { isOk: true, summary: '' }, pr: open, verdict: { size: 'small', reasons: [], at: NOW - 300_000 }, ...over,
})
const files = (incidents: object[]) => ({ [`${HOME}/config.json`]: configText([target()]), [`${HOME}/state.json`]: JSON.stringify({ version: 1, nextId: 2, cursors: {}, starts: [], incidents }) })

test('a row above the prompt in any session while something waits; it opens the panel, and can be put off', async ($, on) => {
  const w = world(on, { files: files([waiting()]), remote: 'https://github.com/me/shop.git', github: [OPEN] })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const row = await $.ui.mount(band())
  expect(await row.find(text('1 个等你处理'))).toBeDefined()
  expect(await row.find(text('1 个可以直接合并'))).toBeDefined()
  await row.press({ key: 'band-open' })
  expect(w.opened).toContain('aiops-watch')
  await row.press({ key: 'band-later' })
  expect(await row.find({ key: 'band-open' })).toBeUndefined()
  await row.unmount()
})

test('no row while nothing waits for the person', async ($, on) => {
  const w = world(on, { files: files([]) })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const row = await $.ui.mount(band('mobile'))
  expect(await row.find({ key: 'band-open' })).toBeUndefined()
  await row.unmount()
})

test('on the phone: what waits, why it is small, and merge or send back in a press', async ($, on) => {
  const w = world(on, { files: files([waiting()]), remote: 'https://github.com/me/shop.git', github: [OPEN] })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane('mobile', 40))
  expect(await ui.find(text('^空购物车打开页面会报错$'))).toBeDefined()
  expect(await ui.find(text('^算小问题：只改了 1 个文件 2 行'))).toBeDefined()
  await ui.press({ key: 'rework-1' })
  expect(await ui.find({ key: 'opinion-1' })).toBeDefined()
  await ui.press({ key: 'unwrite-1' })
  await ui.press({ key: 'merge-1' })
  expect(await ui.find(text('秒后合并'))).toBeDefined()
  await w.clock.advance(6000)
  expect(w.gh.some(g => g.argv[2] === 'merge')).toBe(true)
  await ui.unmount()
})

test('a question for a server: Claude names checks, only listed ones run on a press, and what goes is blanked out', async ($, on) => {
  const w = world(on, {
    files: { [`${HOME}/config.json`]: configText([], { hosts: ['web-1'] }) },
    advice: ['{"checks":["cpu-top","rm -rf /","io"],"why":"先看谁占着 CPU"}', '{"cause":"java 进程占满了 CPU","steps":["看看它在做什么"],"urgency":"medium","sure":true}'],
  })
  w.quiet.push('~\n')
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane('desktop'))
  await ui.input({ key: 'probe-ask-web-1', kind: 'submit', text: '最近为什么变慢？' })
  await w.clock.advance(100)
  expect(w.asked[0]!.prompt).toContain('最近为什么变慢？')
  expect(w.asked[0]!.prompt).not.toContain('web-1')
  expect(await ui.find(text(`都是只读的：${CHECKS['cpu-top']!.says}、${CHECKS.io!.says}$`))).toBeDefined()
  // Nothing runs before the press.
  const before = w.seen.ssh.length
  await ui.press({ key: 'probe-run-web-1' })
  await w.clock.advance(100)
  expect(w.seen.ssh.length).toBe(before)
  expect(w.asked).toHaveLength(1)
  expect(await ui.find(text('已遮掉 2 处'))).toBeDefined()
  await ui.press({ key: 'probe-send-web-1' })
  await w.clock.advance(100)
  const sent = w.asked[1]!.prompt
  expect(sent).toContain('<check name="cpu-top"')
  expect(sent).toContain('[IP]')
  expect(sent).not.toContain('10.0.0.5')
  expect(sent).not.toContain('web-1')
  expect(await ui.find(text('^java 进程占满了 CPU$'))).toBeDefined()
  const said = readAudit(w.files.get(`${HOME}/audit.json`) ?? null, NOW).map(e => e.what)
  expect(said).toEqual(['问服务器', `在服务器上运行只读检查：${CHECKS['cpu-top']!.says}、${CHECKS.io!.says}`, '把检查结果发给 Claude 分析'])
  await ui.unmount()
})

test('every check is fixed text that takes nothing from outside', () => {
  for (const c of Object.values(CHECKS)) expect(c.script.replace(SHIM, '').replaceAll('2>/dev/null', '')).not.toMatch(/\$\{|\$1|\$@|\beval\b|\brm\s|\bsudo\b|>/)
})
