// The panel's drawings. Each is isolated from the app's theme, so every color reads on light and dark alike.
import type { Part } from './view'

export const PAINT: Record<Part, string> = { ok: '#34b35f', now: '#3b8cf5', no: '#dc5046', warn: '#f08a24', none: '#8e8e9355' }
const TRACK = '#8e8e9333'
// Each measure its own color while there is nothing wrong with it.
export const HUES = { cpu: '#3b8cf5', memory: '#8f6ff0', disk: '#20a9a0' } as const
const round = (n: number) => Math.round(n * 100) / 100
// 桌面端按 source 字符串认图：source 变了就重新加载这张图（短暂空白，动画从头开始）。所以 source 只能取决于画出来的样子：
// 循环动画不把当前时间写进去；读数图（条、表盘、柱）一律带着“从上一个值长到这个值”的动画，且数值先取整到整像素/整百分点，
// 两次采样之间的任何重绘都得到同一串标记、图片不动，只有画面真的变了才换图，换图时顺带播一次动画。
// 不再按“是否刚到”决定带不带动画：那样同一组数在 0.7 秒后会再换一次图，滚动时整页图表一起闪。
// 调用处必须给每张图固定 width/height，换图的那一瞬间才不会塌成 0 高、把下面的内容顶上顶下。要求减少动效的人看不到动画。
const moving = (css: string) => `<style>@media (prefers-reduced-motion:no-preference){${css}}</style>`
const endless = (name: string, seconds: number, how: string) => `animation:${name} ${seconds}s ${how} infinite`
const EASE = 'cubic-bezier(.2,.8,.2,1)'
const svg = (w: number, h: number, body: string, box = `0 0 ${w} ${h}`) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${box}">${body}</svg>`

// Cuts a small round place out of what is drawn, for a dot that stands on any background.
const notch = (size: number, x: number, y: number, r: number) => `<defs><mask id="n"><rect width="${size}" height="${size}" fill="#fff"/><circle cx="${x}" cy="${y}" r="${r}" fill="#000"/></mask></defs>`
const pulsing = (x: number, y: number, r: number, color: string) =>
  `${moving(`@keyframes p{from{r:${round(r)}px;opacity:.6}70%,to{r:${round(r * 1.9)}px;opacity:0}}.p{${endless('p', 1.6, 'ease-out')}}`)}<circle class="p" cx="${x}" cy="${y}" r="${r}" fill="${color}" opacity="0"/><circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>`

const arcs = (parts: readonly Part[], c: number, r: number, w: number) => parts.map((part, n) => {
  const [a, b] = [(n / 3 + 0.035) * 2 * Math.PI, ((n + 1) / 3 - 0.035) * 2 * Math.PI]
  const at = (x: number) => `${round(c + r * Math.sin(x))} ${round(c - r * Math.cos(x))}`
  return `<path${part === 'now' ? ' class="w"' : ''} d="M${at(a)}A${round(r)} ${round(r)} 0 0 1 ${at(b)}" fill="none" stroke="${PAINT[part]}" stroke-width="${round(w)}" stroke-linecap="round"/>`
}).join('')

// Three arcs: tests, review, CI. The one at work breathes.
export function ringSvg(parts: readonly Part[], size: number): string {
  const w = size * 0.135
  return svg(size, size, (parts.includes('now') ? moving(`@keyframes w{50%{opacity:.3}}.w{${endless('w', 1.6, 'ease-in-out')}}`) : '') + arcs(parts, size / 2, (size - w) / 2 - 0.5, w))
}

/**
 * Scout 的标志：雷达。外圈、淡淡的内圈、一扇扫过的区域和扫描线，左下一个亮点。画在 24×24 里，按需缩放。
 * `sweep`：给扫描线和扇区加的 class，欢迎页用它让扫描线转一圈再停下；其他地方不动。
 */
export const radar = (color: string, sweep = '') => `<circle cx="12" cy="12" r="9.6" fill="none" stroke="${color}" stroke-width="2.2"/>`
  + `<circle cx="12" cy="12" r="5" fill="none" stroke="${color}" stroke-width="1.5" opacity=".4"/>`
  + `<g${sweep ? ` class="${sweep}"` : ''}><path d="M12 12V2.4A9.6 9.6 0 0 1 20.3 7.2Z" fill="${color}" opacity=".3"/><path d="M12 12 20.3 7.2" stroke="${color}" stroke-width="2.2" stroke-linecap="round"/></g>`
  + `<circle cx="8" cy="15.6" r="1.8" fill="${color}"/>`

// The mark of the whole thing, green while something is connected and grey when nothing is.
// What is wrong is a dot on its lower right corner, as on an app's icon; the corner is cut out so the dot reads on any background.
export function scoutSvg(isOn: boolean, alarm: 'no' | 'warn' | null, size: number): string {
  const mark = isOn ? radar(PAINT.ok) : `<g opacity=".55">${radar('#8e8e93')}</g>`
  if (!alarm) return svg(size, size, mark, '0 0 24 24')
  return svg(size, size, `${notch(24, 19.5, 19.5, 5)}<g mask="url(#n)">${mark}</g>${pulsing(19.5, 19.5, 3.4, PAINT[alarm])}`, '0 0 24 24')
}

export const spinnerSvg = (size: number) => svg(size, size, `${moving(`@keyframes s{to{transform:rotate(360deg)}}.s{transform-origin:center;${endless('s', 0.9, 'linear')}}`)}<circle cx="8" cy="8" r="6" fill="none" stroke="${TRACK}" stroke-width="2"/><path class="s" d="M8 2a6 6 0 0 1 6 6" fill="none" stroke="${PAINT.now}" stroke-width="2" stroke-linecap="round"/>`, '0 0 16 16')

// Nothing to do: the ring closes, then the check is drawn.
export const doneSvg = (size: number, isNew: boolean) => svg(size, size, `${isNew ? moving(`@keyframes d{from{stroke-dashoffset:100}}.d{animation:d .7s ${EASE} both}.e{animation:d .35s .5s ease-out both}`) : ''}<g fill="none" stroke="${PAINT.ok}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="100"><circle class="d" cx="32" cy="32" r="27" stroke-width="5" pathLength="100" transform="rotate(-90 32 32)"/><path class="e" d="m21 33 8 8 15-17" stroke-width="5.500" pathLength="100"/></g>`, '0 0 64 64')

// Under the tab that is open; the others keep the same place empty.
export const underSvg = (isOpen: boolean, isNew: boolean) => svg(20, 3, isOpen ? `${isNew ? moving(`@keyframes u{from{transform:scaleX(0)}}rect{transform-origin:center;animation:u .25s ${EASE}}`) : ''}<rect width="20" height="3" rx="1.500" fill="${PAINT.now}"/>` : '')

// Runs down by itself, from where it is by now: nothing else is drawn again for it.
export const countdownSvg = (width: number, seconds: number, left: number) => svg(width, 6, `${moving(`@keyframes c{from{width:${width}px}to{width:0}}.c{animation:c ${seconds}s linear ${round(left - seconds)}s both}`)}<rect width="${width}" height="6" rx="3" fill="${TRACK}"/><rect class="c" width="${width}" height="6" rx="3" fill="${PAINT.now}"/>`)

// The steps of an error's way: a dot each, joined; words under them where there is room.
type Stepped = Readonly<{ label: string; state: 'done' | 'now' | 'wait' | 'bad' | 'todo' | 'off' }>
const STEP_COLOR = { done: PAINT.ok, now: PAINT.now, wait: PAINT.warn, bad: PAINT.no, todo: TRACK, off: TRACK }
export function stepsSvg(steps: readonly Stepped[], width: number, withLabels: boolean): string {
  const shown = steps.filter(s => s.state !== 'off')
  const [r, top] = [4, 7]
  // Room at the ends for a word under the first and the last dot.
  const edge = withLabels ? 28 : r + 2
  const gap = (width - 2 * edge) / Math.max(1, steps.length - 1)
  const x = (n: number) => round(edge + n * gap)
  const lines = shown.slice(1).map((s, n) => `<path d="M${x(n) + r + 2} ${top}H${x(n + 1) - r - 2}" stroke="${s.state === 'todo' ? TRACK : STEP_COLOR[shown[n]!.state === 'todo' ? 'todo' : 'done']}" stroke-width="2" stroke-linecap="round"/>`).join('')
  const dots = shown.map((s, n) => (s.state === 'todo' ? `<circle cx="${x(n)}" cy="${top}" r="${r - 1}" fill="none" stroke="${TRACK}" stroke-width="2"/>` : `${s.state === 'now' ? `<circle cx="${x(n)}" cy="${top}" r="${r + 2.5}" fill="${PAINT.now}" opacity=".22"/>` : ''}<circle cx="${x(n)}" cy="${top}" r="${r}" fill="${STEP_COLOR[s.state]}"/>`)).join('')
  const labels = withLabels ? shown.map((s, n) => `<text x="${x(n)}" y="${top + 19}" text-anchor="middle" font-size="11" font-family="-apple-system,'PingFang SC',sans-serif" fill="${s.state === 'done' || s.state === 'todo' ? '#8e8e93' : STEP_COLOR[s.state]}">${s.label}</text>`).join('') : ''
  return svg(width, withLabels ? 32 : 14, lines + dots + labels)
}

// One square per server.
const [CELL, CELL_GAP] = [14, 4]
// 方格图的宽高：调用处拿它给 Svg 定尺寸，换图时不塌。
export const cellsSize = (count: number, perRow: number): [number, number] =>
  [Math.max(0, Math.min(count, perRow) * (CELL + CELL_GAP) - CELL_GAP), Math.max(0, Math.ceil(count / perRow) * (CELL + CELL_GAP) - CELL_GAP)]
export function cellsSvg(colors: readonly string[], perRow: number): string {
  const [size, gap] = [CELL, CELL_GAP]
  return svg(...cellsSize(colors.length, perRow),
    colors.map((color, n) => `<rect x="${(n % perRow) * (size + gap)}" y="${Math.floor(n / perRow) * (size + gap)}" width="${size}" height="${size}" rx="4" fill="${color}"/>`).join(''))
}

// --- icons: a white glyph on a tile lit from above ---

const TILES = {
  server: ['#8b93a3', '#5c6474', '<rect x="5" y="6" width="22" height="8.5" rx="2.6"/><rect x="5" y="17.5" width="22" height="8.5" rx="2.6"/><path d="M10 10.2h.1M10 21.7h.1M15 10.2h7M15 21.7h7"/>'],
  database: ['#5aa2f7', '#2468d8', '<ellipse cx="16" cy="8.5" rx="9.5" ry="3.8"/><path d="M6.5 8.5v15c0 2.100 4.200 3.800 9.500 3.800s9.500-1.700 9.500-3.800v-15M6.500 16c0 2.100 4.200 3.800 9.500 3.800s9.500-1.700 9.500-3.800"/>'],
  cache: ['#ff7d6e', '#d93a2f', '<path d="M18 4.500 7.500 18H15l-1.500 9.500L24.500 14H17Z"/>'],
  web: ['#4cc9dd', '#1688ab', '<circle cx="16" cy="16" r="11"/><path d="M5 16h22M16 5c3.500 3 5 6.800 5 11s-1.500 8-5 11c-3.500-3-5-6.800-5-11s1.500-8 5-11Z"/>'],
  queue: ['#ffb44d', '#e07c10', '<path d="M6 9h14M6 16h20M6 23h10"/><path d="m22 5.500 4 3.500-4 3.500"/>'],
  search: ['#b98af5', '#7a45d0', '<circle cx="14" cy="14" r="8.500"/><path d="m20.500 20.500 6.500 6.500"/>'],
  brain: ['#f58ac0', '#c9408c', '<path d="M16 5.500 18.600 13.400 26.500 16 18.600 18.600 16 26.500 13.400 18.600 5.500 16 13.400 13.400Z"/>'],
  storage: ['#63cf8b', '#2a9455', '<path d="M5 11 16 5l11 6v10l-11 6L5 21Z"/><path d="M5 11l11 6 11-6M16 17v10"/>'],
  chart: ['#7f8cf8', '#4650cc', '<path d="M6 26V15M13 26V6M20 26V12M27 26v-6"/>'],
  gate: ['#6fb6a8', '#37796c', '<path d="M16 4.500 26 8.500v7c0 6-4 10-10 12-6-2-10-6-10-12v-7Z"/><path d="m11.500 15.500 3.300 3.300 6-6.300"/>'],
  app: ['#7cb0ff', '#3f7be0', '<path d="m11 10-6 6 6 6M21 10l6 6-6 6M18 6.500 14 25.500"/>'],
  service: ['#9aa6b8', '#5b6a80', '<circle cx="16" cy="16" r="4"/><path d="M16 5v4M16 23v4M27 16h-4M9 16H5M23.800 8.200l-2.800 2.800M11 21l-2.800 2.800M23.800 23.800 21 21M11 11 8.200 8.200"/>'],
  file: ['#b8a58c', '#866f50', '<path d="M9 5h10l6 6v16H9Z"/><path d="M19 5v6h6M13 17h8M13 21h8"/>'],
} as const
export type Tile = keyof typeof TILES

const KINDS: readonly [RegExp, Tile][] = [
  [/mysql|maria|postgres|mongo|sqlite|oracle|clickhouse|etcd|influx/i, 'database'],
  [/redis|memcache|valkey/i, 'cache'],
  [/elastic|opensearch|solr|meili|search/i, 'search'],
  [/rabbit|kafka|nats|pulsar|mqtt|queue|worker|mediamtx/i, 'queue'],
  [/langchain|milvus|chroma|qdrant|ollama|llm|predict|model|(^|[-_/])ai([-_:]|$)|vllm|soulx/i, 'brain'],
  [/minio|registry|storage|ceph|nfs/i, 'storage'],
  [/grafana|prometheus|skywalking|jaeger|loki|oap|monitor/i, 'chart'],
  [/keycloak|auth|gateway|envoy|traefik|nacos|consul/i, 'gate'],
  [/nginx|caddy|httpd|frontend|web|console|dashboard/i, 'web'],
]
// By the name first: it says what the container is for, the image only what it is made of.
export const tileOf = (name: string, image: string): Tile => (KINDS.find(([k]) => k.test(name)) ?? KINDS.find(([k]) => k.test(image)))?.[1] ?? 'app'

// How much wider and taller a tile with room for a dot is. Those beside it take the same room, so names stand in one line.
export const ROOM = 8
export function dottedSvg(kind: Tile, size: number, isOff: boolean, dot: string | null): string {
  const [full, x, y, r] = [size + ROOM, size - 1, size + 1, size * 0.07 + 2.4]
  const tile = `<g transform="translate(0 ${ROOM / 2})">${tileSvg(kind, size, isOff)}</g>`
  if (!dot) return svg(full, full, tile)
  return svg(full, full, `${notch(full, x, y, r + 2)}<g mask="url(#n)">${tile}</g>${dot === PAINT.no ? pulsing(x, y, r, dot) : `<circle cx="${x}" cy="${y}" r="${r}" fill="${dot}"/>`}`)
}

export function tileSvg(kind: Tile, size: number, isOff = false): string {
  const [from, to, glyph] = TILES[kind]
  const id = `${kind}${size}`
  const r = size * 0.27
  return svg(size, size,
    `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${isOff ? '#a5a8b0' : from}"/><stop offset="1" stop-color="${isOff ? '#7f838d' : to}"/></linearGradient></defs>` +
    `<rect width="${size}" height="${size}" rx="${round(r)}" fill="url(#${id})"/><rect x=".5" y=".5" width="${size - 1}" height="${size - 1}" rx="${round(r - 0.5)}" fill="none" stroke="#ffffff" stroke-opacity=".22"/>` +
    `<g transform="translate(${round(size * 0.2)} ${round(size * 0.2)}) scale(${round((size * 0.6) / 32 * 100) / 100})" fill="none" stroke="#ffffff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">${glyph}</g>`)
}

// --- line icons for headings and labels ---

const LINES = {
  eye: '<path d="M1.500 8S4 3.500 8 3.500 14.500 8 14.500 8 12 12.500 8 12.500 1.500 8 1.500 8Z"/><circle cx="8" cy="8" r="2"/>',
  check: '<circle cx="8" cy="8" r="6"/><path d="M5.400 8.200 7.200 10l3.400-3.800"/>',
  tool: '<path d="M10 2.500a3.600 3.600 0 0 0-3.400 4.800L2.300 11.600a1.500 1.500 0 0 0 2.100 2.100l4.300-4.300A3.600 3.600 0 0 0 13.500 6L11.300 8 8 4.700Z"/>',
  alert: '<path d="M8 2.200 14.500 13.500h-13ZM8 6.500v3.200M8 11.700h.1"/>',
  link: '<path d="M6.800 9.200a2.800 2.800 0 0 0 4 0l2.400-2.400a2.800 2.800 0 0 0-4-4l-1 1M9.200 6.800a2.800 2.800 0 0 0-4 0L2.800 9.200a2.800 2.800 0 0 0 4 4l1-1"/>',
  cpu: '<rect x="4" y="4" width="8" height="8" rx="1.500"/><path d="M6.300 1.700V4M9.700 1.700V4M6.300 12v2.300M9.700 12v2.300M1.700 6.300H4M1.700 9.700H4M12 6.300h2.300M12 9.700h2.300"/>',
  memory: '<rect x="1.800" y="4.500" width="12.400" height="6" rx="1.200"/><path d="M4.500 6.700v1.600M8 6.700v1.600M11.500 6.700v1.600M3.800 10.500v1.700M8 10.500v1.700M12.200 10.500v1.700"/>',
  disk: '<rect x="2" y="3" width="12" height="10" rx="1.800"/><path d="M2 9.500h12M11 11.300h.1"/>',
  clock: '<circle cx="8" cy="8" r="6"/><path d="M8 4.700V8l2.300 1.500"/>',
} as const
export type Line = keyof typeof LINES
export const lineSvg = (kind: Line, size: number, color = '#8e8e93') => svg(size, size, `<g fill="none" stroke="${color}" stroke-width="1.500" stroke-linecap="round" stroke-linejoin="round">${LINES[kind]}</g>`, '0 0 16 16')

// --- measures ---

export const heat = (percent: number) => (percent >= 90 ? PAINT.no : percent >= 75 ? PAINT.warn : PAINT.ok)
const within = (percent: number) => Math.min(100, Math.max(0, percent))

// `was` is where it starts from, null to stand still.
export function barSvg(percent: number, was: number | null, width: number, height: number, color: string): string {
  const long = (p: number) => (p > 0 ? Math.max(height, Math.round((within(p) / 100) * width)) : 0)
  return svg(width, height, `${was === null ? '' : moving(`@keyframes b{from{width:${long(was)}px}}.b{animation:b .8s ${EASE}}`)}<rect width="${width}" height="${height}" rx="${height / 2}" fill="${TRACK}"/>` + (percent > 0 ? `<rect class="b" width="${long(percent)}" height="${height}" rx="${height / 2}" fill="${color}"/>` : ''))
}

// A small dial with what it measures inside.
export function dialSvg(line: Line, percent: number, was: number | null, size: number): string {
  const whole = (p: number) => Math.round(within(p))
  return svg(size, size, `${was === null ? '' : moving(`@keyframes g{from{stroke-dasharray:${whole(was)} 100}}.g{animation:g .8s ${EASE}}`)}<g fill="none" stroke-width="3" stroke-linecap="round"><circle cx="16" cy="16" r="14" stroke="${TRACK}"/>` +
    (percent > 0 ? `<circle class="g" cx="16" cy="16" r="14" pathLength="100" stroke-dasharray="${whole(percent)} 100" transform="rotate(-90 16 16)" stroke="${heat(percent)}"/>` : '') +
    `</g><g transform="translate(8.500 8.500) scale(.94)" fill="none" stroke="#8e8e93" stroke-width="1.500" stroke-linecap="round" stroke-linejoin="round">${LINES[line]}</g>`, '0 0 32 32')
}

// Three measures, three shapes of one size, each filled from 0 to 100 so that full looks full.

// What comes and goes: a column for each of the last minutes' measures, the newest at the right.
// 最新一列从右边滑进来；同一组数画出来永远是同一张图，所以只在新采样到达时滑一次。
export function columnsSvg(values: readonly number[], slots: number, width: number, height: number, color: string): string {
  const step = width / slots
  const wide = round(step * 0.62)
  const shown = values.slice(-slots)
  const column = (slot: number, v: number) => {
    const tall = Math.max(wide, Math.round((within(v) / 100) * height))
    return `<rect x="${round(slot * step + (step - wide) / 2)}" y="${round(height - tall)}" width="${wide}" height="${tall}" rx="${round(wide / 2)}"/>`
  }
  return svg(width, height,
    `${moving(`@keyframes t{from{transform:translateX(${round(step)}px)}}.t{animation:t .6s ${EASE}}`)}<g fill="${TRACK}" opacity=".6">${Array.from({ length: slots }, (_, n) => column(n, 100)).join('')}</g>` +
    `<g class="t" fill="${color}">${shown.map((v, n) => column(slots - shown.length + n, v)).join('')}</g>`)
}

// What is taken: cells of a memory chip, filled from the left.
export function chipSvg(percent: number, width: number, height: number, color: string): string {
  const [across, down, gap] = [10, 3, 3]
  const [w, t] = [(width - gap * (across - 1)) / across, (height - gap * (down - 1)) / down]
  const full = Math.round((within(percent) / 100) * across * down)
  return svg(width, height, Array.from({ length: across * down }, (_, n) =>
    `<rect x="${round(Math.floor(n / down) * (w + gap))}" y="${round((down - 1 - (n % down)) * (t + gap))}" width="${round(w)}" height="${round(t)}" rx="2.500" fill="${n < full ? color : TRACK}"/>`).join(''))
}

// What fills up: a drive with its level.
export function driveSvg(percent: number, width: number, height: number, color: string): string {
  const [edge, r] = [3, 9]
  const long = Math.round((within(percent) / 100) * (width - edge * 2))
  return svg(width, height, `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="${r}" fill="none" stroke="${TRACK}" stroke-width="2"/>` +
    (long > 0 ? `<rect x="${edge + 1}" y="${edge + 1}" width="${Math.max(6, long - 2)}" height="${height - edge * 2 - 2}" rx="${r - edge}" fill="${color}"/>` : ''))
}

// 一段时间里的一项读数：平均值是带浅色填充的线，最高值是虚线；没有数据的地方断开（Claude 没开、Mac 休眠）。
// `marks` 是竖线（发版、出问题），位置是 0–1 之间的比例。坐标都取整，同样的数据永远画成同一串标记。
export function historySvg(values: readonly (number | null)[], top: readonly (number | null)[] | null, marks: readonly Readonly<{ at: number; color: string }>[], width: number, height: number, color: string): string {
  const n = Math.max(1, values.length)
  const x = (i: number) => Math.round(((i + 0.5) / n) * width * 10) / 10
  const y = (v: number) => Math.round(height - 1 - (within(v) / 100) * (height - 2))
  const runs = (vs: readonly (number | null)[]) => vs.reduce<number[][]>((out, v, i) => (v === null ? out : i > 0 && vs[i - 1] !== null ? [...out.slice(0, -1), [...out.at(-1)!, i]] : [...out, [i]]), [])
  const line = (vs: readonly (number | null)[], run: readonly number[]) => run.map((i, k) => `${k ? 'L' : 'M'}${x(i)} ${y(vs[i]!)}`).join('')
  const filled = runs(values).map(run => run.length === 1
    ? `<circle cx="${x(run[0]!)}" cy="${y(values[run[0]!]!)}" r="1.5" fill="${color}"/>`
    : `<path d="${line(values, run)}L${x(run.at(-1)!)} ${height}L${x(run[0]!)} ${height}Z" fill="${color}" fill-opacity=".18"/><path d="${line(values, run)}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round"/>`).join('')
  const peaks = top ? runs(top).filter(run => run.length > 1).map(run => `<path d="${line(top, run)}" fill="none" stroke="${color}" stroke-opacity=".35" stroke-width="1" stroke-dasharray="2 2"/>`).join('') : ''
  const grid = `<path d="M0 ${y(50) + 0.5}H${width}M0 ${height - 0.5}H${width}" stroke="${TRACK}" stroke-width="1"/>`
  const ticks = marks.map(m => `<path d="M${Math.round(m.at * width) + 0.5} 0V${height}" stroke="${m.color}" stroke-width="1.5" stroke-opacity=".8"/>`).join('')
  return svg(width, height, grid + filled + peaks + ticks)
}

/**
 * 把一张图横着切成 n 条：每条是同一张图换了 viewBox，并排拼起来和整张一模一样，但每条能单独接住指针（悬停看这一段的数）。
 * 宽度按整像素切，余数给最后一条；图本身按 n 等分画的（柱、格）要让 width 是 n 的整数倍，切口才正好落在两段之间。
 */
export function sliceSvg(source: string, width: number, height: number, n: number): { source: string; width: number }[] {
  const body = source.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '')
  const step = Math.floor(width / n)
  return Array.from({ length: n }, (_, i) => {
    const w = i === n - 1 ? width - step * (n - 1) : step
    return { source: svg(w, height, body, `${step * i} 0 ${w} ${height}`), width: w }
  })
}

const BLOCKS = '▁▂▃▄▅▆▇█'
export const blocks = (values: readonly number[]) => values.slice(-12).map(v => BLOCKS[Math.min(7, Math.floor(v / 12.5))]!).join('')

// How often an error came in each of the last hours: a column for an hour it came, a faint line under every hour.
export function hitsSvg(counts: readonly number[], width: number, height: number, color: string): string {
  const step = width / counts.length
  const wide = round(step * 0.6)
  const most = Math.max(1, ...counts)
  const column = (n: number, count: number) => {
    const tall = Math.max(2, round((count / most) * (height - 2)))
    return `<rect x="${round(n * step + (step - wide) / 2)}" y="${round(height - 1 - tall)}" width="${wide}" height="${tall}" rx="${round(wide / 2)}"/>`
  }
  return svg(width, height, `<rect y="${height - 1}" width="${width}" height="1" fill="${TRACK}"/><g fill="${color}">${counts.map((c, n) => (c > 0 ? column(n, c) : '')).join('')}</g>`)
}
