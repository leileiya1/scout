// What a person meets first: what Scout is in three lines, and their own servers to start with, one press each.
import type { ElementTable, RenderElement } from 'claude-code'
import { tileSvg, type Tile } from './art'
import { INSET } from './look'
import { langOf, t, type Lang } from './i18n'

type Ui = ElementTable
type Svg = ElementTable<'desktop'>['Svg']

// The mark drawn as it appears: the three arcs one after another, then still.
const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" width="76" height="76" viewBox="0 0 76 76"><style>@media (prefers-reduced-motion:no-preference){@keyframes a{from{stroke-dashoffset:100}}.a{animation:a .7s cubic-bezier(.2,.8,.2,1) both}.b{animation-delay:.15s}.c{animation-delay:.3s}}</style>`
  + [['a', 'M44.700 9.300A30 30 0 0 1 67 50.100'], ['a b', 'M61.200 59.600A30 30 0 0 1 14.800 59.600'], ['a c', 'M9 50.100A30 30 0 0 1 31.300 9.300']]
    .map(([c, d]) => `<path class="${c}" d="${d}" fill="none" stroke="#34b35f" stroke-width="9" stroke-linecap="round" pathLength="100" stroke-dasharray="100"/>`).join('') + '</svg>'

const points = (): readonly [Tile, string, string][] => [
  ['server', t('看着每台服务器', 'Watches every server'), t('CPU、内存、磁盘和每个容器，出问题第一时间告诉你', 'CPU, memory, disk and every container; you hear of trouble first')],
  ['brain', t('出错了自动修', 'Fixes errors by itself'), t('Claude 在后台改代码，自己跑测试，再请另一个 Claude 审查，然后开 PR', 'Claude changes the code in the background, runs the tests, has a second Claude review it, then opens a PR')],
  ['gate', t('你说了算', 'You decide'), t('合并、打回、撤销都在这里点；只有你允许的小问题才会自动合并', 'Merge, send back or undo from here; only small fixes you allow merge by themselves')],
]

// `rest`: what to do next, in a card of its own where `isCard`. `setLang`: the language switch, top right, so a person
// who reads the other one can change it before anything else.
export function drawWelcome({ Box, Text, Button }: Ui, Svg: Svg | undefined, rest: readonly (RenderElement | RenderElement[] | string | false | null | undefined)[], isCard: boolean, setLang: (lang: Lang) => unknown): RenderElement {
  const other: Lang = langOf() === 'zh' ? 'en' : 'zh'
  return (
    <Box flexDirection="column" rowGap="md" width="100%" alignItems="center" paddingY="md">
      <Box width="100%" justifyContent="flex-end"><Button key="welcome-lang" label={other === 'zh' ? 'Switch to Chinese' : '切换到英文'} plain dimColor onPress={() => { void setLang(other) }}>{other === 'zh' ? '中文' : 'English'}</Button></Box>
      {Svg && <Svg source={LOGO} width={76} height={76} alt="Scout" />}
      <Box flexDirection="column" alignItems="center" rowGap="xs">
        <Text size="title" weight="bold">{t('欢迎使用 Scout', 'Welcome to Scout')}</Text>
        <Text dimColor>{t('盯着你的服务器，出错了让 Claude 自动修好', 'It watches your servers, and has Claude fix what breaks')}</Text>
      </Box>
      <Box flexDirection="column" width="100%" rowGap="sm" {...INSET} paddingX="md" paddingY="sm">
        {points().map(([tile, title, says]) => (
          <Box columnGap="md" alignItems="center" width="100%">
            {Svg ? <Svg source={tileSvg(tile, 32)} width={32} height={32} alt="" /> : <Text>•</Text>}
            <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}>
              <Text weight="semibold">{title}</Text>
              <Text dimColor size="footnote">{says}</Text>
            </Box>
          </Box>
        ))}
      </Box>
      <Box flexDirection="column" width="100%" rowGap="xs" {...(isCard ? INSET : {})} paddingX={isCard ? 'md' : undefined} paddingY={isCard ? 'sm' : undefined}>{rest}</Box>
    </Box>
  )
}
