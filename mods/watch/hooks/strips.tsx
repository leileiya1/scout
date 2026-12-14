// 图上的悬停数值：一张图切成几条（art.ts 的 sliceSvg），指针放在哪条上，那条底色变浅灰，旁边出一个小气泡写这一段的数，移开就没了。
// 全靠宿主的 hover：不跑钩子、不重画，所以指针来回扫也不会闪。
import type { ElementTable, RenderElement } from 'claude-code'
import { sliceSvg } from './art'
import { LIT } from './look'

type Ui = ElementTable
type Svg = ElementTable<'desktop'>['Svg']

// 和卡片里其他气泡同样的样子：深灰底、浅色字，深浅主题下都看得清。
const BUBBLE = '#3a3a3c'

export type Strips = Readonly<{
  // 第 n 条的悬停组名。两张上下对齐的图用同一组名，指针在哪张上，两张的同一条一起亮。
  scopeOf: (n: number) => string
  source: string
  width: number
  height: number
  // 每条的气泡，一行一句；null 的条只亮不出气泡（比如还没采到数，或者气泡放在另一张图上）。
  tips: readonly (readonly string[] | null)[]
  // 气泡相对整张图的位置，单位是行：top 负数在上面，正数在图下面。
  place: { top: number } | { bottom: number }
  // 气泡贴哪边：默认左半边的段贴图的左边、右半边的贴右边，不出面板；图比气泡窄时（CPU 小柱子）固定贴左边。
  side?: 'left'
  tipWidth: number
  alt: string
}>

export function makeStrips(ui: Ui, Svg: Svg) {
  const { Box, Text } = ui
  return (s: Strips): RenderElement => (
    <Box flexShrink={0}>
      {sliceSvg(s.source, s.width, s.height, s.tips.length).map((slice, n) => (
        <Box hover={{ scope: s.scopeOf(n), backgroundColor: LIT }}>
          <Svg source={slice.source} width={slice.width} height={s.height} alt={n === 0 ? s.alt : ''} />
        </Box>
      ))}
      {/* 气泡挂在整张图上而不是那一条上：同一悬停组在哪都会一起显示，挂在图上才能贴着图的边，不伸出面板。 */}
      {s.tips.map((tip, n) => tip && (
        <Box position="absolute" {...s.place} {...(s.side === 'left' || n < s.tips.length / 2 ? { left: 0 } : { right: 0 })} width={s.tipWidth} flexDirection="column" display="none" hover={{ scope: s.scopeOf(n), display: 'flex' }} borderStyle="round" borderColor={BUBBLE} backgroundColor={BUBBLE} paddingX="xs">
          {tip.map(line => <Text color="#f5f5f7" size="caption" tabular wrap="truncate-end">{line}</Text>)}
        </Box>
      ))}
    </Box>
  )
}
