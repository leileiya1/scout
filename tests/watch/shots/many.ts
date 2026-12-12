// 服务器多时的服务器页截图（用来检查列表视图），用编造的数据。从项目根目录运行：
//   bun --jsx-runtime=classic --jsx-factory=h tests/watch/shots/many.ts <输出目录>
import { chromium } from 'playwright-core@1.63.0'
import { CSS, html, X } from './page'
import { at, base, machine, panel } from './sample'
import { setLang } from '../../../mods/watch/hooks/i18n'
import type { Machine, View } from '../../../mods/watch/hooks/view'

const to = process.argv[2] ?? '.'
const roles = ['web', 'api', 'worker', 'db', 'cache']
const fleet: Machine[] = Array.from({ length: 86 }, (_, n) => {
  const host = `${roles[n % 5]}-${Math.floor(n / 5) + 1}`
  const [cpu, memory, disk] = [12 + ((n * 37) % 45), 30 + ((n * 53) % 40), 35 + ((n * 29) % 40)]
  const hot = host === 'web-7' ? [96, 62, 55] : host === 'db-2' ? [41, 70, 93] : [cpu, memory, disk]
  const m = machine(host, hot[0]!, hot[1]!, hot[2]!, null, [], [{ name: `${roles[n % 5]}`, project: n % 3 ? '/code/shop' : '/code/member', state: '', isUp: host !== 'worker-3' }])
  return host === 'api-12' ? { ...m, isUp: false, isLost: true, stats: null, state: '连不上' } : m
})
const browser = await chromium.launch()
const page = await browser.newPage()
setLang('zh')
for (const [name, columns, over] of [['narrow', 60, {}], ['wide', 130, { roster: { query: '', sort: 'worst', group: 'none', shown: 40, picked: 'web-7' } }]] as const) {
  const v: View = { ...base(at(14, 14)), machines: fleet, tab: 'servers', ...over } as View
  await page.setViewportSize({ width: Math.round(columns * X) + 48, height: 400 })
  await page.setContent(`<style>${CSS}body{background:none}</style><body><div id="all" style="background:var(--bg);border:1px solid var(--edge);border-radius:14px;padding:22px 23px 26px">${html(panel(v, columns))}</div>`)
  await page.locator('#all').screenshot({ path: `${to}/${name}.png` })
}
await browser.close()
