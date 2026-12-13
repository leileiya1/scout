import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { certScript, createCerts, parseSite, readCert, readSites, sayDate, sayLeft, stageOf, tryCertScript, type Cert } from '../hooks/cert'
import { createJournal } from '../hooks/events'
import { setLang } from '../hooks/i18n'
import { watchScript } from '../hooks/targets'
import { worries, type Machine } from '../hooks/view'
import { begin, cmd, configText, HOME, NOW, world } from './world'

setLang('zh')

const CONFIG = `${HOME}/config.json`
const DAY = 86_400_000
const SHOP = { host: 'web-1', name: 'shop.example.com', port: 443 }
const pane = { surface: 'desktop' as const, plugin: 'aiops-watch', component: 'Pane' as const, requestId: 'aiops-watch', props: { title: 'Scout', isFocused: false, bodyColumns: 100, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} } }
const text = (of: string) => ({ type: 'Text' as const, text: new RegExp(of) })
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
// openssl 写出来的到期日：“Dec  4 09:00:00 2026 GMT”，日子是一位数时前面两个空格。
const notAfter = (at: number) => {
  const d = new Date(at)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `notAfter=${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, ' ')} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} ${d.getUTCFullYear()} GMT`
}
const line = (until: number, name = 'shop.example.com', port = 443) => `=t ${name} ${port} ${notAfter(until)} issuer=C = US, O = Let's Encrypt, CN = R11 \n`
const cert = (until: number | null, over: Partial<Cert> = {}): Cert => ({ name: 'shop.example.com', port: 443, state: until === null ? 'waiting' : 'read', until, issuer: "Let's Encrypt", ...over })
const machine = (certs: Cert[]): Machine => ({ host: 'web-1', state: '已连接', isUp: true, isLost: false, boxes: [], stats: null, statsAt: 0, forecast: null, checks: [], certs })
const listen = (on: On) => {
  const told: string[] = []
  on('ui.notify', (_$, x) => {
    told.push(x.text)
    return { value: { isSent: true as const, channel: 'client' as const } }
  })
  on('ui.cancelNotify', () => ({ value: { isSent: true } }))
  return told
}

test('a domain with an optional port, or a whole https address; nothing the shell would read', () => {
  expect(parseSite('web-1 shop.example.com')).toEqual(SHOP)
  expect(parseSite('web-1 https://Shop.Example.com:8443/health?x=1')).toEqual({ host: 'web-1', name: 'shop.example.com', port: 8443 })
  for (const bad of ['web-1 localhost', 'web-1 http://shop.example.com', 'web-1 shop.example.com:0', 'web-1 shop.example.com:70000', "web-1 x.com';id", 'web-1 $(id).example.com', 'web-1 -x.example.com', 'web-1 a.com extra', 'web-1', 'bad;host a.com']) expect(parseSite(bad)).toBeNull()
  // 同一台同域名同端口只留一个，每台最多 10 个。
  const many = Array.from({ length: 12 }, (_, n) => ({ host: 'web-1', name: `s${n}.example.com`, port: 443 }))
  expect(readSites([SHOP, { ...SHOP }, { ...SHOP, port: 8443 }, { host: 'web-1', name: "x.com'", port: 443 }, ...many])).toHaveLength(10)
  expect(readSites('nope')).toEqual([])
})

test('the scripts only handshake and read the dates; the domain goes in single quotes', () => {
  const script = certScript([SHOP, { ...SHOP, port: 8443 }])
  expect(script).toContain("seal 'shop.example.com' 443 &")
  expect(script).toContain("seal 'shop.example.com' 8443 &")
  expect(script).toContain('openssl s_client -connect "$1:$2" -servername "$1"')
  expect(script).toContain('openssl x509 -noout -enddate -issuer')
  expect(certScript([])).toBe('')
  expect(tryCertScript(SHOP)).toContain("-connect 'shop.example.com:443' -servername 'shop.example.com'")
  expect(watchScript([], {}, [], [SHOP])).toContain("seal 'shop.example.com' 443 &")
})

test('what openssl prints is read into a date and who issued it, old and new openssl alike', () => {
  expect(readCert("=t shop.example.com 443 notAfter=Mar  4 12:00:00 2027 GMT issuer=C = US, O = Let's Encrypt, CN = R11 ")).toEqual({ name: 'shop.example.com', port: 443, isNoOpenssl: false, until: Date.UTC(2027, 2, 4, 12), issuer: "Let's Encrypt" })
  expect(readCert("=t shop.example.com 443 issuer= /C=US/O=Let's Encrypt/CN=R3 notAfter=Dec 25 08:30:00 2026 GMT ")).toMatchObject({ until: Date.UTC(2026, 11, 25, 8, 30), issuer: "Let's Encrypt" })
  expect(readCert('=t shop.example.com 443 notAfter=Jan 10 00:00:00 2027 GMT issuer=CN = Internal CA')).toMatchObject({ issuer: 'Internal CA' })
  expect(readCert('=t shop.example.com 443 ')).toMatchObject({ until: null, isNoOpenssl: false })
  expect(readCert('=t shop.example.com 443 noopenssl')).toMatchObject({ isNoOpenssl: true })
  expect(readCert('=t shop.example.com 443 notAfter=Foo  4 12:00:00 2027 GMT')).toMatchObject({ until: null })
  expect(readCert('=c api 0 200 0.1')).toBeNull()
  // 读到过之后某次没读到：到期日照旧；从没读到才算读不到。
  const c = createCerts([SHOP])
  expect(c.read('=t shop.example.com 443 ')).toBe(true)
  expect(c.states()[0]!.state).toBe('failed')
  c.read(line(NOW + 30 * DAY))
  c.read('=t shop.example.com 443 ')
  expect(c.states()[0]).toMatchObject({ state: 'read', until: NOW + 30 * DAY, issuer: "Let's Encrypt" })
  expect(c.read(line(NOW, 'other.example.com'))).toBe(true)
  expect(c.read('=h cpu')).toBe(false)
})

test('fourteen days, three days, expired; each said once, not again after a restart, and a renewal said too', () => {
  expect([20, 14, 3, 0.5, -0.1].map(d => stageOf(cert(NOW + d * DAY), NOW))).toEqual(['ok', 'soon', 'urgent', 'urgent', 'expired'])
  expect(stageOf(cert(null), NOW)).toBeNull()
  expect(sayLeft(NOW + 10 * DAY - 1000, NOW)).toBe(`还有 10 天（${sayDate(NOW + 10 * DAY - 1000)}）`)
  expect(sayLeft(NOW + 3600_000, NOW)).toBe(`不到 1 天就到期（${sayDate(NOW + 3600_000)}）`)
  expect(sayLeft(NOW - 2 * DAY - 1000, NOW)).toBe(`已过期 3 天（${sayDate(NOW - 2 * DAY - 1000)}）`)
  const until = NOW + 10 * DAY
  const j = createJournal([])
  const soon = j.see([machine([cert(until)])], [], NOW)
  expect(soon.map(e => [e.level, e.box, e.kind, e.text])).toEqual([['warn', 'shop.example.com', 'cert-soon', `证书 10 天后到期（${sayDate(until)}）`]])
  expect(j.see([machine([cert(until)])], [], NOW + 60_000)).toEqual([])
  // 重开 Claude：内存里的结论没了，三天内说过的不再说。
  const again = createJournal(j.events())
  expect(again.see([machine([cert(until)])], [], NOW + 2 * DAY)).toEqual([])
  expect(again.see([machine([cert(until)])], [], NOW + 8 * DAY).map(e => [e.level, e.kind])).toEqual([['bad', 'cert-urgent']])
  // 没读到（等待中）不算变化；换了证书说一声。
  expect(again.see([machine([cert(null)])], [], NOW + 8 * DAY + 1)).toEqual([])
  expect(again.see([machine([cert(NOW + 98 * DAY)])], [], NOW + 8 * DAY + 2).map(e => [e.level, e.kind, e.text])).toEqual([['good', 'cert-renewed', `换了新证书，有效到 ${sayDate(NOW + 98 * DAY)}`]])
  // 第一次就是好的：没什么可说。
  expect(createJournal([]).see([machine([cert(NOW + 60 * DAY)])], [], NOW)).toEqual([])
  // 三天内的排在要留意的最前，两周内的排在最后。
  const w = worries({ machines: [machine([cert(NOW + 2 * DAY, { name: 'a.example.com' }), cert(NOW + 10 * DAY, { name: 'b.example.com' })])], isPaused: false, now: NOW })
  expect(w[0]!.reasons.map(r => r.key)).toEqual(['cert:a.example.com', 'cert-soon:b.example.com'])
})

test('a certificate read on the server: on the card, among the servers that need a look, on the timeline and notified once', async ($, on) => {
  const told = listen(on)
  const until = NOW + 10 * DAY
  const w = world(on, { files: { [CONFIG]: configText([], { hosts: ['web-1'], certs: [SHOP] }) }, stay: { 'web-1': '~\n' + line(until) } })
  await $.session.start(begin)
  await w.clock.advance(1000)
  expect(w.ssh[0]!.script).toContain("seal 'shop.example.com' 443 &")
  const ui = await $.ui.mount(pane)
  expect(await ui.find(text(`^还有 10 天（${sayDate(until)}）$`))).toBeDefined()
  expect(await ui.find(text("^Let's Encrypt 签发$"))).toBeDefined()
  expect(await ui.find(text(`shop.example.com 证书 10 天后到期`))).toBeDefined()
  const events = JSON.parse(w.files.get(`${HOME}/events.json`)!) as { box: string; kind: string }[]
  expect(events.filter(e => e.kind.startsWith('cert-')).map(e => [e.box, e.kind])).toEqual([['shop.example.com', 'cert-soon']])
  expect(told.filter(x => x.includes('证书'))).toEqual([`web-1 · shop.example.com 证书 10 天后到期（${sayDate(until)}）`])
  await ui.unmount()
})

test('/scout cert reads once, only on a connected server; the panel adds and takes one away, and both are recorded', async ($, on) => {
  const until = NOW + 63 * DAY
  const w = world(on, { files: { [CONFIG]: configText([], { hosts: ['web-1'] }) }, cert: line(until) })
  const config = () => JSON.parse(w.files.get(CONFIG)!)
  await $.session.start(begin)
  await w.clock.advance(1000)
  expect((await $.command.run(cmd('cert web-1 https://shop.example.com/health'))).text).toBe(`已添加证书提醒 web-1/shop.example.com：还有 63 天（${sayDate(until)}），Let's Encrypt 签发。之后每 6 小时读一次，剩 14 天和 3 天时提醒`)
  expect(config().certs).toEqual([SHOP])
  expect(w.ssh.find(s => s.script.includes('openssl s_client'))!.script).toContain("-connect 'shop.example.com:443'")
  expect((await $.command.run(cmd('cert lab shop.example.com'))).text).toContain('lab 还没连接')
  expect((await $.command.run(cmd("cert web-1 x.com';id"))).text).toContain('写法不对')
  // 换了证书，连接重连，新脚本里带上它。
  await w.clock.advance(1000)
  expect(w.ssh.filter(s => s.script.includes('seal()')).at(-1)!.script).toContain("seal 'shop.example.com' 443 &")
  const ui = await $.ui.mount(pane)
  await ui.input({ key: 'cert-domain-web-1', text: 'api.example.com:8443' })
  await w.clock.advance(20_000)
  expect(config().certs).toEqual([SHOP, { host: 'web-1', name: 'api.example.com', port: 8443 }])
  await ui.press({ key: 'cert-remove-web-1-shop.example.com' })
  await w.clock.advance(20_000)
  expect(config().certs).toEqual([{ host: 'web-1', name: 'api.example.com', port: 8443 }])
  expect((await $.command.run(cmd('cert remove web-1 api.example.com:8443'))).text).toBe('已删除证书提醒 web-1/api.example.com:8443')
  const audit = w.files.get(`${HOME}/audit.json`) ?? ''
  expect(audit).toContain('加了证书提醒 web-1/shop.example.com')
  expect(audit).toContain('删掉了证书提醒 web-1/shop.example.com')
  await ui.unmount()
})
