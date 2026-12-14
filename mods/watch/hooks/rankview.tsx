// “服务器”页的资源排行：所有服务器上正在运行的容器按 CPU 或内存排，列前 10 个；点一个就展开它所在的服务器和它自己。
// 只用文字不画图：数字每 15 秒变，图片换源会闪一下，文字不会。
import type { ElementTable, RenderElement } from 'claude-code'
import { createRanking, rowsOf, TOP, type Metric, type Ranked } from './rank'
import { t as tr } from './i18n'
import type { Act, View } from './view'

type Ui = ElementTable

// 每个窗口一份，跨重画保留名次（rank.ts 的 createRanking）。
const ranking = createRanking()

const percent = (n: number | null) => (n === null ? '…' : `${n < 10 ? n.toFixed(1) : Math.round(n)}%`)

export function makeRank(ui: Ui, v: Pick<View, 'machines' | 'rankBy'>, act: Pick<Act, 'rankBy' | 'reveal'>) {
  const { Box, Text, Button } = ui
  const NAMES: Record<Metric, string> = { cpu: 'CPU', memory: tr('内存', 'Memory') }

  const Switch = (metric: Metric) => (
    <Button key={`rank-by-${metric}`} plain label={tr(`按${NAMES[metric]}排`, `Rank by ${NAMES[metric]}`)} onPress={() => act.rankBy(metric)}>
      <Text size="caption" weight={v.rankBy === metric ? 'semibold' : undefined} color={v.rankBy === metric ? 'suggestion' : undefined} dimColor={v.rankBy !== metric}>{NAMES[metric]}</Text>
    </Button>
  )

  // 两项都写，排序用的那项正常色，另一项淡一些；列宽和卡片里的容器行一样。
  const Row = (r: Ranked, n: number, isMany: boolean) => (
    <Button key={`rank-${r.host}-${r.name}`} plain label={tr(`展开 ${r.host} 上的 ${r.name}`, `Open ${r.name} on ${r.host}`)} onPress={() => act.reveal(r.host, r.name)}>
      <Box columnGap="sm" alignItems="center" width="100%" paddingY="xs">
        <Box width={2} justifyContent="flex-end" flexShrink={0}><Text size="caption" dimColor tabular>{n + 1}</Text></Box>
        <Box flexGrow={1} width={0} minWidth={0} columnGap="xs" alignItems="center">
          <Box flexShrink={1} minWidth={0}><Text size="footnote" wrap="truncate-end">{r.name}</Text></Box>
          {isMany && <Box flexShrink={2} minWidth={0}><Text size="caption" dimColor wrap="truncate-end">{r.host}</Text></Box>}
        </Box>
        <Box width={6} justifyContent="flex-end" flexShrink={0}><Text size="footnote" tabular dimColor={v.rankBy !== 'cpu'}>{percent(r.cpu)}</Text></Box>
        <Box width={8} justifyContent="flex-end" flexShrink={0}><Text size="footnote" tabular dimColor={v.rankBy !== 'memory'}>{r.memory || '…'}</Text></Box>
      </Box>
    </Button>
  )

  /** 整个排行。量到的运行中容器不到 2 个时不显示：排不出什么。 */
  return (): RenderElement | null => {
    const all = rowsOf(v.machines, v.rankBy)
    if (all.length < 2) return null
    const isMany = new Set(all.map(r => r.host)).size > 1
    return (
      <Box flexDirection="column" width="100%" marginTop="sm">
        {/* 两个切换按钮放进和行里数字同宽的格子、右对齐，正好在各自那列数字上方。 */}
        <Box columnGap="sm" alignItems="center" width="100%">
          <Box flexGrow={1}><Text dimColor size="caption" weight="semibold">{tr('资源排行', 'Top containers')}</Text></Box>
          <Box width={6} justifyContent="flex-end" flexShrink={0}>{Switch('cpu')}</Box>
          <Box width={8} justifyContent="flex-end" flexShrink={0}>{Switch('memory')}</Box>
        </Box>
        {ranking(all, v.rankBy).map((r, n) => Row(r, n, isMany))}
        {all.length > TOP && <Text size="caption" dimColor>{tr(`共 ${all.length} 个运行中的容器，列出前 ${TOP} 个`, `${all.length} running containers; the top ${TOP} are listed`)}</Text>}
      </Box>
    )
  }
}
