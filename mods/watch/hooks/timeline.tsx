// The 动态 page: what happened lately, newest first, by day. What repeats close together is one line with a count.
import type { ElementTable, RenderElement } from 'claude-code'
import { PAINT } from './art'
import type { Event, Level } from './events'
import type { Act, View } from './view'

type Ui = ElementTable
type Svg = ElementTable<'desktop'>['Svg']

const SHOWN = 150
const TOGETHER_MS = 30 * 60_000
const COLOR: Record<Level, string> = { bad: PAINT.no, warn: PAINT.warn, good: PAINT.ok, info: '#8e8e93' }
const KEY: Record<Level, 'error' | 'warning' | 'success' | 'inactive'> = { bad: 'error', warn: 'warning', good: 'success', info: 'inactive' }
const two = (n: number) => String(n).padStart(2, '0')
const hhmm = (at: number) => { const d = new Date(at); return `${two(d.getHours())}:${two(d.getMinutes())}` }
const dayOf = (at: number) => new Date(at).toDateString()

type Row = { first: Event; last: Event; count: number }

// Newest first; one row for the same thing said again within half an hour.
export function rowsOf(events: readonly Event[]): Row[] {
  const rows: Row[] = []
  for (const e of [...events].reverse()) {
    const row = rows.at(-1)
    if (row && row.first.host === e.host && row.first.box === e.box && row.first.text === e.text && row.first.at - e.at < TOGETHER_MS) {
      row.first = e
      row.count++
    } else rows.push({ first: e, last: e, count: 1 })
  }
  return rows.slice(0, SHOWN)
}

export function drawTimeline({ Box, Text, Button }: Ui, Svg: Svg | undefined, v: View, act: Act): RenderElement[] {
  const today = dayOf(v.now)
  const yesterday = dayOf(v.now - 86_400_000)
  const label = (at: number) => { const d = dayOf(at); return d === today ? '今天' : d === yesterday ? '昨天' : `${new Date(at).getMonth() + 1}-${new Date(at).getDate()}` }
  const todays = v.events.filter(e => dayOf(e.at) === today)
  const bad = rowsOf(todays).filter(r => r.last.level === 'bad' || r.last.level === 'warn').length
  const good = rowsOf(todays).filter(r => r.last.level === 'good').length
  const rows = rowsOf(v.events)

  const Dot = (level: Level) => (Svg ? <Svg source={`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle cx="5" cy="5" r="4" fill="${COLOR[level]}"/></svg>`} width={10} height={10} alt="" /> : <Text color={KEY[level]}>●</Text>)
  const Line = (r: Row) => {
    const e = r.last
    const what = <Text color={e.level === 'bad' ? 'error' : undefined}>{e.text}</Text>
    const inset = Svg ? 0.75 : 0
    return (
      <Box columnGap="sm" alignItems="center" width="100%">
        <Box width={5} flexShrink={0}><Text dimColor mono size="caption" tabular>{hhmm(e.at)}</Text></Box>
        {Dot(e.level)}
        <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}>
          {e.incident !== null ? <Button key={`event-${e.at}-${e.incident}`} plain onPress={() => act.open(e.incident!)}>{what}</Button> : <Box paddingLeft={inset}>{what}</Box>}
          <Box paddingLeft={inset}><Text dimColor size="caption" wrap="truncate-end">{[e.host, e.box, r.count > 1 ? `${hhmm(r.first.at)} 起 ${r.count} 次` : ''].filter(Boolean).join(' · ')}</Text></Box>
        </Box>
      </Box>
    )
  }

  const out: RenderElement[] = [
    <Box columnGap="sm" alignItems="center" width="100%">
      <Box flexGrow={1} width={0} minWidth={0}><Text size="footnote">今天 <Text color={bad > 0 ? 'error' : undefined} weight="semibold">{bad}</Text> 件要留意，<Text color={good > 0 ? 'success' : undefined} weight="semibold">{good}</Text> 件恢复或修好</Text></Box>
      <Button key="quiet" label={v.isQuiet ? '通知已关，点一下打开' : '通知已开，点一下关闭'} plain dimColor={v.isQuiet} onPress={() => { void act.quiet() }}>{v.isQuiet ? '通知：关' : '通知：开'}</Button>
    </Box>,
  ]
  if (rows.length === 0) out.push(<Box paddingY="lg"><Text dimColor>最近三天没有动静</Text></Box>)
  let day = ''
  for (const r of rows) {
    const d = label(r.last.at)
    if (d !== day) out.push(<Box marginTop="sm"><Text dimColor size="caption" weight="semibold">{d}</Text></Box>)
    day = d
    out.push(Line(r))
  }
  return out
}
