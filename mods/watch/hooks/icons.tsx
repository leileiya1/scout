// The panel's small icons, drawn, not typed: a chevron, pause, play, refresh, close, and the marks of a check.
// On the desktop an icon that does something carries a button laid over it; elsewhere the button shows a character.
import type { ElementTable, RenderElement } from 'claude-code'
import { PAINT } from './art'
import { t } from './i18n'

type Ui = ElementTable
type Svg = ElementTable<'desktop'>['Svg']
type Child = RenderElement | RenderElement[] | string | false | null | undefined

const DIM = '#8e8e93'
const PATHS = {
  right: '<path d="m6.200 3.800 4.200 4.200-4.200 4.200"/>',
  down: '<path d="m3.800 6.200 4.200 4.200 4.200-4.200"/>',
  pause: '<rect x="4.200" y="3.200" width="2.400" height="9.600" rx="1" fill="currentColor" stroke="none"/><rect x="9.400" y="3.200" width="2.400" height="9.600" rx="1" fill="currentColor" stroke="none"/>',
  play: '<path d="M5 3.600v8.800a.8.8 0 0 0 1.200.700l7-4.400a.8.8 0 0 0 0-1.400l-7-4.400A.8.8 0 0 0 5 3.600Z" fill="currentColor" stroke="none"/>',
  refresh: '<path d="M13 8a5 5 0 1 1-1.500-3.600"/><path d="M13 3.200V6h-2.800"/>',
  close: '<path d="m4.500 4.500 7 7M11.500 4.500l-7 7"/>',
  check: '<circle cx="8" cy="8" r="6.200" fill="currentColor" stroke="none"/><path d="m5.400 8.200 1.800 1.800 3.500-3.800" stroke="#fff"/>',
  alert: '<circle cx="8" cy="8" r="6.200" fill="currentColor" stroke="none"/><path d="M8 4.900v3.500M8 10.900h.01" stroke="#fff"/>',
  wait: '<circle cx="8" cy="8" r="5.600"/><path d="M8 5.200V8l1.800 1.200"/>',
  filter: '<path d="M2.800 4h10.400M4.800 8h6.400M6.800 12h2.400"/>',
  gear: '<path d="M2.500 4.800h4.300M10.700 4.800h2.800M2.500 11.200h1.800M8.200 11.200h5.300"/><circle cx="8.800" cy="4.800" r="1.900"/><circle cx="6.200" cy="11.200" r="1.900"/>',
  bell: '<path d="M4.200 11V7.400a3.800 3.800 0 0 1 7.600 0V11l1 1.300H3.200Z"/><path d="M6.600 13.800a1.500 1.500 0 0 0 2.800 0"/>',
  quiet: '<path d="M4.200 11V7.400a3.800 3.800 0 0 1 6.400-2.800M11.800 7.400V11l1 1.300H5.400M6.600 13.800a1.500 1.500 0 0 0 2.800 0M2.600 2.600l10.800 10.800"/>',
} as const
export type Icon = keyof typeof PATHS
const GLYPH: Record<Icon, string> = { right: '›', down: '⌄', pause: 'Ⅱ', play: '▶︎', refresh: '↻', close: '×', check: '✓', alert: '!', wait: '…', filter: '≡', gear: '⚙︎', bell: '♪', quiet: '×' }

export const iconSvg = (icon: Icon, size: number, color = DIM) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 16 16" color="${color}"><g fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round">${PATHS[icon]}</g></svg>`

export const ICON_COLOR = { ok: PAINT.ok, warn: PAINT.warn, no: PAINT.no, now: PAINT.now, dim: DIM }

export function makeIcons({ Box, Text, Button }: Ui, Svg: Svg | undefined) {
  // A press on the icon. The words are its name for who cannot see it, and on a surface without drawings.
  const IconButton = (key: string, icon: Icon, says: string, press: () => unknown, color = DIM, size = 16): RenderElement => {
    if (!Svg) return <Button key={key} label={says} plain dimColor onPress={() => { void press() }}>{GLYPH[icon]}</Button>
    return (
      <Box position="relative" width={2.6} height={1.3} alignItems="center" justifyContent="center" flexShrink={0}>
        <Svg source={iconSvg(icon, size, color)} width={size} height={size} alt="" />
        <Box position="absolute" top={0} left={0} right={0} bottom={0} justifyContent="center">
          <Button key={key} label={says} plain onPress={() => { void press() }}>{'\u2003\u2002'}</Button>
        </Box>
      </Box>
    )
  }
  const Mark = (icon: Icon, color = DIM, size = 14): RenderElement => (Svg ? <Svg source={iconSvg(icon, size, color)} width={size} height={size} alt="" /> : <Text color={color === PAINT.ok ? 'success' : color === PAINT.no ? 'error' : color === PAINT.warn ? 'warning' : 'inactive'}>{GLYPH[icon]}</Text>)
  // A heading that opens and shuts what is under it: the chevron and the words both do.
  const Disclosure = (key: string, isOpen: boolean, label: Child, press: () => unknown, isDim = false): RenderElement => (
    <Box columnGap="xs" alignItems="center">
      {IconButton(`${key}-icon`, isOpen ? 'down' : 'right', isOpen ? t('收起', 'Fold') : t('展开', 'Unfold'), press)}
      <Button key={key} plain dimColor={isDim} onPress={() => { void press() }}>{label}</Button>
    </Box>
  )
  // A word on a soft pill of its color: a state, a size, a count.
  // 放不下时截断而不是伸出卡片：服务器标题下那句可能列着好几件事。
  const Chip = (text: string, color = DIM): RenderElement => (
    <Box backgroundColor={`${color}24`} paddingX="xs" flexShrink={1} minWidth={0}>
      <Text size="caption" color={color} weight="medium" wrap="truncate-end">{text}</Text>
    </Box>
  )
  return { IconButton, Mark, Disclosure, Chip }
}
