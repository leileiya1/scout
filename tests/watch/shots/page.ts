// Turns the panel's own tree into a page, by rules close to the desktop app's: the app itself cannot be photographed
// without somebody's real servers in it.
;(globalThis as any).h = (t: any, p: any, ...c: any[]) => ({ t, p: p ?? {}, c: c.length ? c : [p?.children] })

export const X = 7.6
const Y = 20
const STEPS: any = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 }
const SIZE: any = { caption: 11.5, footnote: 12.5, body: 14, heading: 16, title: 20 }
const WEIGHT: any = { regular: 400, medium: 500, semibold: 600, bold: 700 }
const COLOR: any = { success: 'var(--ok)', warning: 'var(--warn)', error: 'var(--no)', suggestion: 'var(--blue)', inactive: 'var(--soft)' }
const sp = (v: any, u: number) => (typeof v === 'number' ? v * u : STEPS[v] ?? 0)
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
// What moves stands still where it is by now, so every picture is the same each time.
const still = (svg: string) => svg.replace('</style>', '*{animation-play-state:paused!important}</style>')

export function html(n: any): string {
  if (n === null || n === undefined || n === true || n === false || n === '') return ''
  if (Array.isArray(n)) return n.map(html).join('')
  if (typeof n !== 'object') return esc(String(n))
  const { t, p, c } = n
  const kids = html(c)
  const s: string[] = []
  if (t === 'Box') {
    if (p.display === 'none') return ''
    s.push(`position:${p.position ?? 'relative'}`, 'display:flex', 'box-sizing:border-box', `flex-direction:${p.flexDirection ?? 'row'}`)
    if (p.backgroundColor) s.push(`background:${p.backgroundColor}`, 'border-radius:6px')
    for (const [k, u] of [['top', Y], ['left', X], ['right', X], ['bottom', Y]] as const) if (p[k] !== undefined) s.push(`${k}:${p[k] * u}px`)
    for (const k of ['alignItems', 'justifyContent', 'flexWrap', 'flexGrow', 'flexShrink', 'alignSelf']) if (p[k] !== undefined) s.push(`${k.replace(/[A-Z]/g, m => '-' + m.toLowerCase())}:${p[k]}`)
    for (const [k, css, u] of [['width', 'width', X], ['minWidth', 'min-width', X], ['height', 'height', Y]] as const) if (p[k] !== undefined) s.push(`${css}:${typeof p[k] === 'number' ? p[k] * u + 'px' : p[k]}`)
    for (const [k, css, u] of [['columnGap', 'column-gap', X], ['rowGap', 'row-gap', Y], ['paddingLeft', 'padding-left', X], ['paddingBottom', 'padding-bottom', Y], ['marginTop', 'margin-top', Y], ['marginBottom', 'margin-bottom', Y]] as const) if (p[k] !== undefined) s.push(`${css}:${sp(p[k], u)}px`)
    if (p.paddingX !== undefined) s.push(`padding-left:${sp(p.paddingX, X)}px`, `padding-right:${sp(p.paddingX, X)}px`)
    if (p.paddingY !== undefined) s.push(`padding-top:${sp(p.paddingY, Y)}px`, `padding-bottom:${sp(p.paddingY, Y)}px`)
    if (p.borderStyle) s.push(`border:1px solid ${COLOR[p.borderColor] ?? p.borderColor}`, 'border-radius:10px', 'padding-top:10px', 'padding-bottom:10px')
    return `<div style="${s.join(';')}">${kids}</div>`
  }
  if (t === 'Text') {
    if (p.size) s.push(`font-size:${SIZE[p.size]}px`)
    if (p.weight) s.push(`font-weight:${WEIGHT[p.weight]}`)
    if (p.dimColor) s.push('color:var(--soft)')
    if (p.color) s.push(`color:${COLOR[p.color] ?? p.color}`)
    if (p.mono) s.push('font-family:ui-monospace,Menlo')
    if (p.tabular) s.push('font-variant-numeric:tabular-nums')
    if (p.wrap) s.push('white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block')
    if (p.maxLines) s.push(`display:-webkit-box;-webkit-line-clamp:${p.maxLines};-webkit-box-orient:vertical;overflow:hidden`)
    return `<span style="${s.join(';')}">${kids}</span>`
  }
  if (t === 'Button') return `<button data-key="${esc(p.key ?? '')}" class="${p.plain ? 'plain' : p.variant === 'primary' ? 'primary' : ''}" style="${p.dimColor ? 'color:var(--soft)' : ''}">${kids || esc(p.label ?? '')}</button>`
  if (t === 'Link') return `<a>${kids}</a>`
  if (t === 'Svg') return `<img alt="" style="display:block;max-width:100%;flex:none" ${p.width ? `width=${p.width}` : ''} src="data:image/svg+xml;utf8,${encodeURIComponent(still(p.source))}">`
  if (t === 'Select') return `<button>${esc(p.options.find((o: any) => o.value === p.value)?.label ?? '')} <span style="color:var(--soft)">⌄</span></button>`
  if (t === 'Input') return `<div class="input">${esc(p.placeholder ?? '')}</div>`
  if (t === 'Code') return `<pre>${esc(p.source.trimEnd()).split('\n').map((l: string) => `<div class="${l[0] === '+' ? 'add' : l[0] === '-' ? 'cut' : l[0] === '@' ? 'at' : ''}">${l || ' '}</div>`).join('')}</pre>`
  return kids
}

export const ui = Object.fromEntries(['Box', 'Text', 'Button', 'Link', 'Input', 'Select', 'Code', 'Progress', 'Svg'].map(k => [k, k])) as any
export const act = new Proxy({}, { get: () => () => {} }) as any

export const CSS = `
:root{--ok:#1e8e4a;--warn:#a85a08;--no:#c5291c;--blue:#2f6fe0;--soft:#73726c;--bg:#fff;--text:#1f1e1d;--key:#fff;--edge:#00000021;--main:#1f1e1d;--on:#fff;--code:#f7f6f3;--back:#eeece6;color-scheme:light}
.dark{--ok:#7ab573;--warn:#dc9a3c;--no:#e0776d;--blue:#7f9ff0;--soft:#9c9a92;--bg:#1a1a19;--text:#f2f1ed;--key:#3a3a38;--edge:#ffffff14;--main:#f2f1ed;--on:#1a1a19;--code:#141413;--back:#0d0d0c;color-scheme:dark}
*{box-sizing:border-box}body{margin:0;font:14px/1.45 -apple-system,"PingFang SC",sans-serif;background:var(--back);color:var(--text);-webkit-font-smoothing:antialiased}
button{font:inherit;font-size:13px;min-height:28px;padding:0 10px;border-radius:8px;border:1px solid var(--edge);background:var(--key);color:inherit;flex:none}
.plain{border:0;background:none;padding:0 6px;min-height:24px;flex-shrink:1;text-align:left;font-size:14px}.primary{background:var(--main);color:var(--on);border-color:var(--main)}
pre{margin:6px 0 2px;padding:9px 12px;border-radius:8px;background:var(--code);font:12px/1.65 ui-monospace,Menlo;width:100%;white-space:pre-wrap}.add{color:var(--ok)}.cut{color:var(--no)}.at{color:#a77bdc}
.input{width:100%;font-size:13px;border-radius:8px;border:1px solid var(--edge);padding:6px 10px;color:var(--soft)}a{color:var(--blue)}`
