// The pictures and the moving picture in the README, with made-up data. Run from the project's root:
//   bun --jsx-runtime=classic --jsx-factory=h tests/watch/shots/make.ts [folder, default mods/watch/docs]
import { mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { chromium, type Page } from 'playwright-core@1.63.0'
import { CSS, html, X } from './page'
import { answered, at, base, cart, CART, cartDiff, machines, measureDocker, others, panel, pastDay, type Stage } from './sample'
import { setLang, t } from '../../../mods/watch/hooks/i18n'
import { doing } from '../../../mods/watch/hooks/actions'
import { scoutSvg } from '../../../mods/watch/hooks/art'
import type { View } from '../../../mods/watch/hooks/view'

const to = process.argv[2] ?? 'mods/watch/docs'
mkdirSync(to, { recursive: true })
const browser = await chromium.launch()

// --- the pictures ---

const shots = (now = at(14, 14)): Record<string, [View, number]> => ({
  fixes: [{ ...base(now), incidents: [cart('ready', now), ...others(now)], opened: CART, diff: cartDiff }, 131],
  servers: [{ ...base(now), ...pastDay(now), machines: machines(97), tab: 'servers', incidents: [cart('ready', now), ...others(now)], openMachines: new Set(['web-1']), probes: answered() }, 108],
})
async function still(page: Page, name: string, v: View, columns: number, dark: boolean) {
  const width = Math.round(columns * X)
  await page.setViewportSize({ width: width + 48, height: 400 })
  await page.setContent(`<style>${CSS}body{background:none}</style><body class="${dark ? 'dark' : ''}"><div id="all" style="background:var(--bg);border:1px solid var(--edge);border-radius:14px;padding:22px 23px 26px">${html(panel(v, columns))}</div>`)
  await page.locator('#all').screenshot({ path: `${to}/${name}${dark ? '-dark' : ''}.png`, omitBackground: true })
}

// --- the story: what is on the panel and what is said beside it, second by second ---

const [W, H] = [1000, 640]
const FPS = 12.5
// `press`: the button the pointer goes to. `down`: how far the page is scrolled, from 0 to 1.
type Scene = Readonly<{ seconds: number; chapter: number; view: (seconds: number) => View; press?: string; down?: (seconds: number) => number }>
const ease = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3
const story = (): Scene[] => {
  const todo = (now: number, stage: Stage, over: Partial<View> = {}): View => ({ ...base(now), incidents: [cart(stage, now)], opened: CART, ...over })
  const ready = at(14, 14)
  return [
    { seconds: 3.6, chapter: 0, view: s => ({ ...base(at(14, 1) + s * 1000), tab: 'servers', openMachines: new Set(['web-1']) }) },
    { seconds: 2.8, chapter: 1, view: s => todo(at(14, 6) + s * 1000, 'fixing') },
    { seconds: 1.4, chapter: 1, view: s => todo(at(14, 9) + s * 1000, 'testing') },
    { seconds: 1.4, chapter: 1, view: s => todo(at(14, 11) + s * 1000, 'reviewing') },
    { seconds: 5.6, chapter: 2, view: s => todo(ready + s * 1000, 'ready', { diff: cartDiff }), down: s => ease((s - 3) / 0.9) },
    { seconds: 1.4, chapter: 3, view: s => todo(ready + s * 1000, 'ready', { diff: cartDiff }), press: `merge-${CART}`, down: () => 1 },
    { seconds: 2.2, chapter: 3, view: s => todo(ready + s * 1000, 'ready', { diff: cartDiff, pending: new Map([[CART, { kind: 'merge', left: Math.max(0, 5000 - s * 2300) }]]) }), down: () => 1 },
    { seconds: 1.4, chapter: 3, view: s => todo(ready + s * 1000, 'ready', { diff: cartDiff, busy: new Map([[CART, doing('merge')]]) }), down: () => 1 },
    { seconds: 5.4, chapter: 4, view: s => todo(at(15, 25) + s * 1000, 'verified', { tab: 'done' }) },
  ]
}
const chapters = () => [
  [t('连上服务器', 'Connect your servers'), t('用你自己的 SSH，服务器上不装任何东西。', 'Over your own SSH. Nothing is installed on them.')],
  [t('报错了，Claude 去修', 'An error comes, Claude fixes it'), t('在一份临时克隆里：先写一个会失败的测试，再改代码。', 'In a temporary clone: first a test that fails, then the change.')],
  [t('检查三遍', 'Checked three times'), t('你的测试、另一个 Claude 的审查、CI。', 'Your tests, a second Claude, and CI.')],
  [t('你点合并', 'You press Merge'), t('有 5 秒可以反悔。', 'With five seconds to change your mind.')],
  [t('盯着它上线', 'Watched after the release'), t('一小时没再出现，才算修好。', 'An hour without the error, and it counts as fixed.')],
]
const beside = (chapter: number) => chapters().map(([title, says], n) => `<div style="display:flex;gap:14px;margin-bottom:${n === chapter ? 22 : 18}px;opacity:${n === chapter ? 1 : 0.42}">
  <div style="width:24px;height:24px;border-radius:12px;flex:none;display:grid;place-items:center;font-size:12px;font-weight:600;background:${n < chapter ? '#34b35f' : n === chapter ? '#3b8cf5' : '#ffffff26'};color:#fff">${n < chapter ? '✓' : n + 1}</div>
  <div style="padding-top:1px"><div style="font-size:15.5px;font-weight:600">${title}</div>${n === chapter ? `<div style="font-size:13.5px;line-height:1.5;color:var(--soft);margin-top:5px">${says}</div>` : ''}</div></div>`).join('')
const POINTER = `<svg id="pointer" width="26" height="26" viewBox="0 0 24 24" style="position:absolute;left:0;top:0;display:none"><path d="M5 2.500v17l4.500-4.200 2.900 6.700 3-1.300-2.900-6.500H19Z" fill="#000" stroke="#fff" stroke-width="1.500" stroke-linejoin="round"/></svg>`

async function film(page: Page, name: string) {
  const frames = `${tmpdir()}/scout-${name}`
  rmSync(frames, { recursive: true, force: true })
  mkdirSync(frames)
  await page.setViewportSize({ width: W, height: H })
  await page.setContent(`<style>${CSS}</style><body class="dark" style="width:${W}px;height:${H}px;overflow:hidden;position:relative">
    <div style="position:absolute;left:36px;top:44px;width:276px"><div style="display:flex;gap:12px;align-items:center;margin-bottom:40px"><img src="data:image/svg+xml;utf8,${encodeURIComponent(scoutSvg(true, null, 34))}"><span style="font-size:24px;font-weight:700">Scout</span></div><div id="beside"></div></div>
    <div style="position:absolute;left:350px;top:24px;right:24px;bottom:24px;background:var(--bg);border:1px solid var(--edge);border-radius:14px;padding:20px 22px;overflow:hidden"><div id="panel"></div></div>${POINTER}`)
  let n = 0
  let drawn = ''
  for (const scene of story()) {
    const columns = Math.floor((W - 350 - 24 - 46) / X)
    for (let f = 0; f < Math.round(scene.seconds * FPS); f++) {
      const s = f / FPS
      const next = html(panel(scene.view(s), columns))
      if (next !== drawn) {
        await page.evaluate(async ([inner, words]) => {
          const el = document.getElementById('panel')!
          el.innerHTML = inner!
          document.getElementById('beside')!.innerHTML = words!
          await Promise.all([...el.querySelectorAll('img')].map(i => i.decode()))
        }, [next, beside(scene.chapter)])
        drawn = next
      }
      await page.evaluate(([key, part, down]) => {
        const inner = document.getElementById('panel')!
        const room = inner.parentElement!.clientHeight - 44
        inner.style.transform = `translateY(${-Math.round(Math.max(0, inner.offsetHeight - room) * (down as number))}px)`
        const pointer = document.getElementById('pointer')!
        pointer.style.display = key ? 'block' : 'none'
        if (!key) return
        const r = document.querySelector(`[data-key="${key}"]`)!.getBoundingClientRect()
        const e = 1 - (1 - Math.min(1, (part as number) / 0.75)) ** 3
        const [x, y] = [r.left + r.width / 2, r.top + r.height / 2]
        pointer.style.transform = `translate(${x + (1 - e) * 190 - 5}px,${y + (1 - e) * 110 - 3}px) scale(${(part as number) > 0.85 ? 0.86 : 1})`
      }, [scene.press ?? '', f / (scene.seconds * FPS), scene.down?.(s) ?? 0] as const)
      await page.screenshot({ path: `${frames}/${String(n++).padStart(4, '0')}.png` })
    }
  }
  const made = Bun.spawnSync(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', `${frames}/%04d.png`, '-vf', 'split[a][b];[a]palettegen=max_colors=200:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', '-loop', '0', `${to}/${name}.gif`])
  if (made.exitCode !== 0) throw new Error(made.stderr.toString())
  rmSync(frames, { recursive: true })
  console.log(name, n, 'frames')
}

for (const lang of ['en', 'zh'] as const) {
  setLang(lang)
  await measureDocker()
  const end = lang === 'zh' ? '-zh' : ''
  const page = await browser.newPage({ deviceScaleFactor: 2 })
  for (const [name, [v, columns]] of Object.entries(shots())) for (const dark of [false, true]) await still(page, name + end, v, columns, dark)
  const small = await browser.newPage({ deviceScaleFactor: 1.5 })
  if (!process.env.ONLY_STILLS) await film(small, `demo${end}`)
}
await browser.close()
