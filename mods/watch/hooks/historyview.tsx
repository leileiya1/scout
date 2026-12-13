// 服务器卡片里的“历史”一节：CPU 和内存各一张图（6 小时 / 24 小时 / 7 天），发版和出问题的时间画成竖线，
// 好看出“昨晚 3 点那次 CPU 高是不是发版之后”。数据来自 series.ts，到上一个整 5 分钟为止。
import type { ElementTable, RenderElement } from 'claude-code'
import { historySvg, HUES, PAINT } from './art'
import type { Event } from './events'
import { RANGES, windowOf, type Range, type Slot } from './series'
import { kindOf } from './story'
import { t as tr } from './i18n'
import type { Act, Machine, View } from './view'

type Ui = ElementTable
type Svg = ElementTable<'desktop'>['Svg']

const NAMES: Record<Range, () => string> = { '6h': () => tr('6 小时', '6 h'), '24h': () => tr('24 小时', '24 h'), '7d': () => tr('7 天', '7 days') }
const two = (n: number) => String(n).padStart(2, '0')

/** 今天的只写时刻，昨天的写“昨天”，更早的写月-日。 */
export function sayWhen(at: number, now: number): string {
  const d = new Date(at)
  const hm = `${two(d.getHours())}:${two(d.getMinutes())}`
  const day = (x: number) => new Date(x).toDateString()
  return day(at) === day(now) ? hm : day(at) === day(now - 86_400_000) ? tr(`昨天 ${hm}`, `yesterday ${hm}`) : `${d.getMonth() + 1}-${d.getDate()} ${hm}`
}

const isDeploy = (e: Event) => kindOf(e) === 'redeployed' || kindOf(e) === 'recreated'

export function makeHistory(ui: Ui, Svg: Svg | undefined, v: Pick<View, 'now' | 'history' | 'historyRange' | 'events'>, columns: number, act: Pick<Act, 'historyRange'>) {
  const { Box, Text, Button } = ui
  const width = Math.max(160, Math.floor((columns - 10) * 7))
  const HEIGHT = 44

  // “平均 23% · 最高 87%，昨天 03:10”：最高值连同它在哪个时候。
  const summary = (slots: readonly Slot[], mean: (s: Slot) => number | null, top: (s: Slot) => number | null) => {
    const seen = slots.filter(s => mean(s) !== null)
    if (seen.length === 0) return ''
    const avg = Math.round(seen.reduce((n, s) => n + mean(s)!, 0) / seen.length)
    const most = seen.reduce((a, b) => ((top(b) ?? 0) > (top(a) ?? 0) ? b : a))
    return tr(`平均 ${avg}% · 最高 ${top(most)}%，${sayWhen(most.at, v.now)}`, `average ${avg}% · peak ${top(most)}% at ${sayWhen(most.at, v.now)}`)
  }

  const Chart = (label: string, says: string, values: readonly (number | null)[], top: readonly (number | null)[] | null, marks: readonly { at: number; color: string }[], color: string) => (
    <Box flexDirection="column" width="100%">
      <Box columnGap="sm" alignItems="center" width="100%">
        <Box flexShrink={0}><Text size="footnote" dimColor>{label}</Text></Box>
        <Box flexGrow={1} width={0} minWidth={0} justifyContent="flex-end"><Text size="caption" dimColor tabular wrap="truncate-end">{says}</Text></Box>
      </Box>
      {Svg
        ? <Svg source={historySvg(values, top, marks, width, HEIGHT, color)} width={width} height={HEIGHT} alt={`${label} ${says}`} />
        : <Text dimColor size="caption">{says}</Text>}
    </Box>
  )

  /** 一台服务器的历史。从没采到过数据时不显示。 */
  return (m: Machine): RenderElement | null => {
    const series = v.history[m.host]
    if (!series && !m.stats) return null
    const { from, to, slots } = windowOf(series, v.historyRange, v.now)
    const events = v.events.filter(e => e.host === m.host && e.at >= from && e.at < to && (isDeploy(e) || e.level === 'bad'))
    const marks = events.map(e => ({ at: (e.at - from) / (to - from), color: isDeploy(e) ? PAINT.now : PAINT.no }))
    const deploys = events.filter(isDeploy).length
    const isEmpty = slots.every(s => s.cpu === null && s.memory === null)
    return (
      <Box flexDirection="column" rowGap="xs" width="100%">
        <Box columnGap="md" alignItems="center" width="100%">
          <Box flexGrow={1}><Text dimColor size="caption" weight="semibold">{tr('历史', 'History')}</Text></Box>
          {(Object.keys(RANGES) as Range[]).map(range => (
            <Button key={`history-${m.host}-${range}`} label={tr(`看最近 ${NAMES[range]()}`, `Show the last ${NAMES[range]()}`)} plain onPress={() => act.historyRange(range)}>
              <Text size="caption" weight={range === v.historyRange ? 'semibold' : undefined} color={range === v.historyRange ? 'suggestion' : undefined} dimColor={range !== v.historyRange}>{NAMES[range]()}</Text>
            </Button>
          ))}
        </Box>
        {isEmpty
          ? <Text size="caption" dimColor>{tr('还在积累：每 5 分钟记一格，存 7 天', 'Still gathering: one point every 5 minutes, kept for 7 days')}</Text>
          : [
            Chart('CPU', summary(slots, s => s.cpu, s => s.peak), slots.map(s => s.cpu), slots.map(s => s.peak), marks, HUES.cpu),
            Chart(tr('内存', 'Memory'), summary(slots, s => s.memory, s => s.memory), slots.map(s => s.memory), null, marks, HUES.memory),
            <Box justifyContent="space-between" width="100%"><Text size="caption" dimColor tabular>{sayWhen(from, v.now)}</Text><Text size="caption" dimColor tabular>{sayWhen(to, v.now)}</Text></Box>,
            events.length > 0 && (
              <Box columnGap="md" width="100%" flexWrap="wrap">
                {deploys > 0 && <Text size="caption" color="suggestion">{tr(`│ 发版 ${deploys} 次`, `│ ${deploys} release${deploys === 1 ? '' : 's'}`)}</Text>}
                {events.length - deploys > 0 && <Text size="caption" color="error">{tr(`│ 出问题 ${events.length - deploys} 次`, `│ ${events.length - deploys} problem${events.length - deploys === 1 ? '' : 's'}`)}</Text>}
              </Box>
            ),
          ]}
      </Box>
    )
  }
}
