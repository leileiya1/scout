// What a person meets first: what Scout is in three lines, and their own servers to start with, one press each.
import type { ElementTable, RenderElement } from 'claude-code'
import { tileSvg, type Tile } from './art'
import { INSET } from './look'

type Ui = ElementTable
type Svg = ElementTable<'desktop'>['Svg']

// The mark drawn as it appears: the three arcs one after another, then still.
const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" width="76" height="76" viewBox="0 0 76 76"><style>@media (prefers-reduced-motion:no-preference){@keyframes a{from{stroke-dashoffset:100}}.a{animation:a .7s cubic-bezier(.2,.8,.2,1) both}.b{animation-delay:.15s}.c{animation-delay:.3s}}</style>`
  + [['a', 'M44.700 9.300A30 30 0 0 1 67 50.100'], ['a b', 'M61.200 59.600A30 30 0 0 1 14.800 59.600'], ['a c', 'M9 50.100A30 30 0 0 1 31.300 9.300']]
    .map(([c, d]) => `<path class="${c}" d="${d}" fill="none" stroke="#34b35f" stroke-width="9" stroke-linecap="round" pathLength="100" stroke-dasharray="100"/>`).join('') + '</svg>'

const POINTS: readonly [Tile, string, string][] = [
  ['server', '看着每台服务器', 'CPU、内存、磁盘和每个容器，出问题第一时间告诉你'],
  ['brain', '出错了自动修', 'Claude 在后台改代码，自己跑测试，再请另一个 Claude 审查，然后开 PR'],
  ['gate', '你说了算', '合并、打回、撤销都在这里点；只有你允许的小问题才会自动合并'],
]

// `rest`: what to do next, in a card of its own where `isCard`.
export function drawWelcome({ Box, Text }: Ui, Svg: Svg | undefined, rest: readonly (RenderElement | RenderElement[] | string | false | null | undefined)[], isCard: boolean): RenderElement {
  return (
    <Box flexDirection="column" rowGap="md" width="100%" alignItems="center" paddingY="md">
      {Svg && <Svg source={LOGO} width={76} height={76} alt="Scout" />}
      <Box flexDirection="column" alignItems="center" rowGap="xs">
        <Text size="title" weight="bold">欢迎使用 Scout</Text>
        <Text dimColor>盯着你的服务器，出错了让 Claude 自动修好</Text>
      </Box>
      <Box flexDirection="column" width="100%" rowGap="sm" {...INSET} paddingX="md" paddingY="sm">
        {POINTS.map(([tile, title, says]) => (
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
