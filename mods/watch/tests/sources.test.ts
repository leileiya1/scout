import { expect, test } from 'claude-code/testing'
import { parseAdd, parseConfig, watchScript } from '../hooks/targets'
import { begin, cmd, configText, HOME, log, NOW, trace, world } from './world'
import { setLang } from '../hooks/i18n'

// These read the Chinese words; English is checked where a test says so.
setLang('zh')

const at = (n: number) => `2026-12-04T10:00:00.${String(n).padStart(9, '0')}Z`

test('a systemd service or a log file is added by its kind, named after itself; a file needs its code folder named', () => {
  expect(parseAdd('lab service:api.service /code/api root=/srv/api -- pytest', '/h')).toMatchObject({ container: 'api', source: { kind: 'service', ref: 'api.service' }, root: '/srv/api', test: 'pytest' })
  expect(parseAdd('lab file:/var/log/shop/app.log /code/shop root=/srv/shop name=shop-log', '/h')).toMatchObject({ container: 'shop-log', source: { kind: 'file', ref: '/var/log/shop/app.log' } })
  expect(parseAdd('lab file:/var/log/app.log /code/shop', '/h')).toBeNull()
  for (const bad of ["lab file:/var/log/a';x /c root=/s", 'lab file:/var/../etc/shadow /c root=/s', 'lab service:a;b /c', 'lab file:relative.log /c root=/s']) expect(parseAdd(bad, '/h')).toBeNull()
  expect(parseConfig(configText([{ host: 'lab', container: 'x', repo: '/c', root: '/s', source: { kind: 'file', ref: '/var/$(id)' } }]))).toBeNull()
})

test('each kind is followed its own way on one connection; a container where there is no Docker, through Podman', () => {
  const script = watchScript([
    { host: 'lab', container: 'api', repo: '/c', root: '/srv/api', test: '', source: { kind: 'service', ref: 'api.service' } },
    { host: 'lab', container: 'app', repo: '/c', root: '/srv', test: '', source: { kind: 'file', ref: '/var/log/app.log' } },
    { host: 'lab', container: 'web', repo: '/c', root: '/app', test: '' },
  ], {})
  expect(script).toContain("follow_unit api 'api.service' &")
  expect(script).toContain("follow_file app '/var/log/app.log' &")
  expect(script).toContain("follow web '' &")
  expect(script).toContain('docker() { podman "$@"; }')
})

test('a traceback in a service\'s journal is fixed like one in a container; its stop is seen', async ($, on) => {
  const service = { host: 'lab', container: 'api', repo: '/code/shop', root: '/app', test: 't', source: { kind: 'service', ref: 'api.service' } }
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([service]) }, ssh: { lab: [[`api @${at(0)} \n` + log(1, trace(5), 'api') + `api !exited 3 false 2026-12-04T10:00:05\n`]] } })
  await $.session.start(begin)
  await w.clock.advance(5000)
  const [first, stop] = w.state().incidents
  expect(first).toMatchObject({ name: 'ZeroDivisionError', places: ['lab/api'], status: 'pushed' })
  expect(w.ssh[0]!.script).toContain("follow_unit api 'api.service'")
  expect(stop).toBeUndefined()
  expect(w.claude[0]!.input).not.toContain('api.service')
})

test('adding a service checks it is there, and says what it cannot do', async ($, on) => {
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([]) }, check: 'ok active /srv/api ' })
  await $.session.start(begin)
  const said = (await $.command.run(cmd('add lab service:api.service /code/shop -- python3 -m unittest'))).text
  expect(said).toContain('已添加 lab/api')
  expect(said).toContain('没法确认修复上线')
  expect(JSON.parse(w.files.get(`${HOME}/config.json`)!).targets[0]).toMatchObject({ container: 'api', root: '/srv/api', source: { kind: 'service', ref: 'api.service' } })
  void NOW
})

test('the gear opens the settings; each is written at once', async ($, on) => {
  const w = world(on, { files: { [`${HOME}/config.json`]: configText([{ host: 'lab', container: 'shop', repo: '/code/shop', root: '/app', test: '' }]) } })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const ui = await $.ui.mount({ surface: 'desktop', plugin: 'aiops-watch', component: 'Pane', requestId: 'aiops-watch', props: { title: 'Scout', isFocused: false, bodyColumns: 68, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} } })
  expect(await ui.find({ key: 'set-model' })).toBeUndefined()
  await ui.press({ key: 'fold-settings' })
  await ui.select({ key: 'set-per-hour', value: '10' })
  await ui.select({ key: 'set-model', value: 'opus' })
  await ui.press({ key: 'set-auto-/code/shop' })
  await ui.press({ key: 'set-quiet' })
  await w.clock.advance(500)
  expect(JSON.parse(w.files.get(`${HOME}/config.json`)!)).toMatchObject({ fixesPerHour: 10, model: 'opus', autoMerge: ['/code/shop'], isQuiet: true })
  await ui.unmount()
})

test('the first time, a welcome with the person\'s own servers to connect; it can be seen again from the settings', async ($, on) => {
  const w = world(on, { files: { '/h/.ssh/config': 'Host lab\n  HostName 10.0.0.9\n' } })
  await $.session.start(begin)
  await w.clock.advance(1000)
  const pane = { surface: 'desktop' as const, plugin: 'aiops-watch', component: 'Pane' as const, requestId: 'aiops-watch', props: { title: 'Scout', isFocused: false, bodyColumns: 68, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} } }
  const ui = await $.ui.mount(pane)
  expect(await ui.find({ type: 'Text', text: /Welcome to Scout/ })).toBeDefined()
  await ui.press({ key: 'connect-lab' })
  await w.clock.advance(1000)
  expect(await ui.find({ type: 'Text', text: /Welcome to Scout/ })).toBeUndefined()
  await ui.press({ key: 'fold-settings' })
  await ui.press({ key: 'fold-welcome' })
  expect(await ui.find({ type: 'Text', text: /Welcome to Scout/ })).toBeDefined()
  await ui.press({ key: 'fold-welcome' })
  expect(await ui.find({ type: 'Text', text: /Welcome to Scout/ })).toBeUndefined()
  await ui.unmount()
})
