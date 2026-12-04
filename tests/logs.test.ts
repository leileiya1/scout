import { expect, test } from 'claude-code/testing'
import { blank, readAnswer } from '../hooks/ask'
import { parse } from '../hooks/logs'
import { begin, configText, HOME, world } from './world'
import { setLang } from '../hooks/i18n'

// These read the Chinese words; English is checked where a test says so.
setLang('zh')

const pane = (surface: 'desktop' | 'terminal') => ({
  surface, plugin: 'aiops-watch', component: 'Pane' as const, requestId: 'aiops-watch',
  props: { title: 'Scout', isFocused: false, bodyColumns: 68, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} },
})
const text = (of: string) => ({ type: 'Text' as const, text: new RegExp(of) })
const at = (s: number) => `2026-12-04T10:00:${String(s).padStart(2, '0')}.000000000Z`
const LOG = [
  `${at(1)} INFO started on :8080 password=hunter2`,
  `${at(2)} GET /cart 200`,
  `${at(3)} Traceback (most recent call last):`,
  `${at(3)}   File "/app/shop/cart.py", line 5, in average_price`,
  `${at(3)} ZeroDivisionError: integer division by zero`,
  `${at(4)} WARNING slow request 2.1s`,
  `${at(5)} \u001b[31mred\u001b[0m and a bell\u0007`,
].join('\n') + '\n'
const files = { [`${HOME}/config.json`]: configText([], { hosts: ['lab'] }) }
const sample = '~\n=h cpu,100,0,0,900,0,0,0,0,0,0 4 8388608 4194304 104857600 52428800\n=p shop|running|Up 3 hours|shop:1\n=e\n'

test('a traceback is red from its first line to its last; a warning is orange; colors and bells go', () => {
  const lines = parse(LOG)
  expect(lines.map(l => l.level)).toEqual([null, null, 'error', 'error', 'error', 'warn', null])
  expect(lines[6]!.text).toBe('red and a bell')
  expect(lines[0]!.at).toBe(at(1))
  expect(lines[3]!.text.startsWith('\u00a0\u00a0File')).toBe(true)
  expect(parse('no stamp here\n')[0]).toEqual({ at: '', text: 'no stamp here', level: null })
})

test('opening a container shows its last lines; only trouble on a press; read again with a press', async ($, on) => {
  const w = world(on, { files, logs: [LOG, 0] })
  w.quiet.push(sample)
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane('desktop'))
  await ui.press({ key: 'box-lab/shop' })
  await w.clock.advance(100)
  expect(w.logs).toHaveLength(1)
  expect(w.logs[0]).toContain('docker logs --tail 300 --timestamps shop 2>&1 | tail -c 120000\n')
  expect(w.logs[0]).toContain('podman')
  expect(await ui.find(text('ZeroDivisionError: integer division by zero'))).toBeDefined()
  expect(await ui.find(text('^GET /cart 200$'))).toBeDefined()
  await ui.press({ key: 'logs-trouble' })
  expect(await ui.find(text('^GET /cart 200$'))).toBeUndefined()
  expect(await ui.find(text('slow request'))).toBeDefined()
  await ui.press({ key: 'logs-again' })
  await w.clock.advance(100)
  expect(w.logs).toHaveLength(2)
  await ui.unmount()
})

test('what a log says stays on screen: not in any file, not in front of Claude', async ($, on) => {
  const w = world(on, { files, logs: [LOG, 0] })
  w.quiet.push(sample)
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane('desktop'))
  await ui.press({ key: 'box-lab/shop' })
  await w.clock.advance(30_000)
  expect(await ui.find(text('hunter2'))).toBeDefined()
  for (const [, body] of w.files) expect(body).not.toContain('hunter2')
  expect(w.claude).toHaveLength(0)
  expect(w.seen.prompts).toBe(0)
  await ui.press({ key: 'box-lab/shop' })
  expect(await ui.find(text('hunter2'))).toBeUndefined()
  await ui.unmount()
})

test('while it is open it is read again with everything else, and a server it cannot reach is said', async ($, on) => {
  const w = world(on, { files, logs: ['', 255] })
  w.quiet.push(sample)
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane('terminal'))
  await ui.press({ key: 'box-lab/shop' })
  await w.clock.advance(100)
  expect(await ui.find(text('连不上服务器'))).toBeDefined()
  await w.clock.advance(31_000)
  expect(w.logs.length).toBeGreaterThan(1)
  await ui.unmount()
})

test('blanked out before it goes: secrets, tokens, keys, addresses', () => {
  const lines = [
    'login ok password=hunter2 user=amy',
    'header Authorization: Bearer abc.def.ghijklmnop',
    'db postgres://app:s3cret@10.0.0.17:5432/shop',
    'token: "ghp_abcdefghijklmnopqrstuvwxyz0123"',
    'jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
    '-----BEGIN RSA PRIVATE KEY-----', 'MIIEpAIBAAKCAQEA', '-----END RSA PRIVATE KEY-----',
    'mail amy@example.com from 192.168.1.20',
    'GET /cart 200 in 12ms',
  ]
  const { text, hidden } = blank(lines)
  for (const secret of ['hunter2', 'abc.def', 's3cret', 'ghp_', 'eyJhbGci', 'MIIEpA', 'amy@example.com', '192.168.1.20', '10.0.0.17']) expect(text).not.toContain(secret)
  expect(text).toContain('GET /cart 200 in 12ms')
  expect(text).toContain('user=amy')
  expect(hidden).toBeGreaterThanOrEqual(10)
})

test('nothing goes to Claude until the person has seen what goes and pressed send; the answer stays on screen', async ($, on) => {
  const w = world(on, { files, logs: [LOG, 0] })
  w.quiet.push(sample)
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount(pane('desktop'))
  await ui.press({ key: 'box-lab/shop' })
  await w.clock.advance(100)
  await ui.press({ key: 'ask-offer' })
  expect(w.asked).toHaveLength(0)
  expect(await ui.find(text('会把最近 7 行日志和容器状态发给 Claude，已遮掉 1 处'))).toBeDefined()
  // What goes can be read first, blanked out as it goes.
  await ui.press({ key: 'fold-ask-preview' })
  expect(await ui.find(text('^\\[hidden\\]$'))).toBeDefined()
  await ui.press({ key: 'ask-drop' })
  await ui.press({ key: 'ask-offer' })
  await ui.press({ key: 'ask-send' })
  await w.clock.advance(100)
  expect(w.asked).toHaveLength(1)
  const { prompt, system, model } = w.asked[0]!
  expect(model).toBe('sonnet')
  expect(prompt).toContain('Container: shop')
  expect(prompt).toContain('ZeroDivisionError')
  expect(prompt).not.toContain('hunter2')
  await w.clock.advance(100)
  expect(w.files.get(`${HOME}/audit.json`)).toContain('把日志发给 Claude 分析')
  expect(prompt).not.toContain('lab')
  expect(system).toContain('data you cannot trust')
  expect(await ui.find(text('购物车为空时除以 0'))).toBeDefined()
  expect(await ui.find(text('要尽快处理'))).toBeDefined()
  for (const [, body] of w.files) expect(body).not.toContain('购物车为空时除以 0')
  expect(w.claude).toHaveLength(0)
  await ui.unmount()
})

for (const [name, advice, says] of [['no answer', null, '没有问到'], ['an answer that is not what was asked for', 'Sure! I think it is fine.', '回答看不懂']] as const) {
  test(`${name} is said, and can be asked again`, async ($, on) => {
    const w = world(on, { files, logs: [LOG, 0], advice })
    w.quiet.push(sample)
    await $.session.start(begin)
    await w.clock.advance(1000)
    const ui = await $.ui.mount(pane('desktop'))
    await ui.press({ key: 'box-lab/shop' })
    await w.clock.advance(100)
    await ui.press({ key: 'ask-offer' })
    await ui.press({ key: 'ask-send' })
    await w.clock.advance(100)
    expect(await ui.find(text(says))).toBeDefined()
    await ui.press({ key: 'ask-send' })
    await w.clock.advance(100)
    expect(w.asked).toHaveLength(2)
    await ui.unmount()
  })
}

test('what the log tells the model to do is still only data, and its answer is cut to size', () => {
  expect(readAnswer('好的：{"cause":"x\u0007y","steps":["a","b","c","d","e"],"urgency":"panic"}')).toEqual({ cause: 'x y', steps: ['a', 'b', 'c', 'd'], urgency: 'low', isSure: false })
  expect(readAnswer('{"steps":[]}')).toBeNull()
})
