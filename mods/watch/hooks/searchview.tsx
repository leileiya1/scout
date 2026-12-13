// “服务器”页顶上的日志搜索：输入一个词，在选中的服务器上最近一段时间的日志里找，最新的在前；点一条看前后两行。
// 结果只在面板里：不写文件，不发给 Claude（search.ts）。
import type { ElementTable, RenderElement } from 'claude-code'
import { spinnerSvg } from './art'
import { INSET } from './look'
import { timeOf, type LogLine } from './logs'
import { SEARCH_RANGES, SEARCH_STEP, type Hit, type Place, type SearchRange } from './search'
import { t as tr } from './i18n'
import type { Act, Machine, View } from './view'

type Ui = ElementTable
type Svg = ElementTable<'desktop'>['Svg']

const NAMES: Record<SearchRange, () => string> = { '15m': () => tr('15 分钟', '15 min'), '1h': () => tr('1 小时', '1 hour'), '24h': () => tr('24 小时', '24 hours') }

/** 能搜的地方：连上的服务器上的每个容器（停了的也算），以及配置里的服务和日志文件。 */
export const placesOf = (machines: readonly Machine[]): Place[] => machines.filter(m => m.isUp).flatMap(m => m.boxes.map(b => ({ host: m.host, name: b.name, ...(b.source ? { source: b.source } : {}) })))

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function makeSearch(ui: Ui, Svg: Svg | undefined, v: Pick<View, 'search' | 'machines' | 'now'>, act: Pick<Act, 'search'>) {
  const { Box, Text, Button, Input } = ui
  const s = v.search
  const places = placesOf(v.machines)
  const hosts = [...new Set(places.map(p => p.host))]

  // 今天的只写时刻；别的日子前面加月-日。
  const when = (at: string) => {
    if (!at) return ''
    const d = new Date(at)
    return d.toDateString() === new Date(v.now).toDateString() ? timeOf(at) : `${d.getMonth() + 1}-${d.getDate()} ${timeOf(at)}`
  }

  // 搜到的词加粗着色，挡掉的地方标橙。
  const marked = (text: string) => {
    const parts = text.split(new RegExp(`(${escape(s.query)}|\\[hidden\\])`, 'gi'))
    return parts.map((part, n) => (n % 2 === 0 ? part : part === '[hidden]' ? <Text color="warning" weight="semibold">{part}</Text> : <Text color="suggestion" weight="semibold">{part}</Text>))
  }

  const Line = (x: LogLine, isHit: boolean) => (
    <Text mono size="caption" dimColor={!isHit} color={isHit && x.level === 'error' ? 'error' : isHit && x.level === 'warn' ? 'warning' : undefined}>{isHit ? marked(x.text) : x.text || ' '}</Text>
  )

  const Row = (hit: Hit) => {
    const isOpen = s.opened === hit.key
    const where = hosts.length > 1 && !s.host ? `${hit.host}/${hit.name}` : hit.name
    return (
      <Button key={`search-${hit.key}`} plain label={isOpen ? tr(`收起 ${where} 这条`, `Fold this line from ${where}`) : tr(`看 ${where} 这条的前后几行`, `Show the lines around this one from ${where}`)} onPress={() => { void act.search('open', hit.key) }}>
        <Box flexDirection="column" width="100%" paddingY="xs">
          <Box columnGap="sm" width="100%">
            {hit.line.at && <Box flexShrink={0}><Text size="caption" dimColor tabular>{when(hit.line.at)}</Text></Box>}
            <Box flexGrow={1} width={0} minWidth={0}><Text size="caption" dimColor wrap="truncate-end">{where}</Text></Box>
            <Text size="caption" dimColor>{isOpen ? '▾' : '▸'}</Text>
          </Box>
          {isOpen && hit.before.map(x => Line(x, false))}
          {Line(hit.line, true)}
          {isOpen && hit.after.map(x => Line(x, false))}
        </Box>
      </Button>
    )
  }

  const Chip = (key: string, label: string, isOn: boolean, onPress: () => void) => (
    <Button key={key} plain label={label} onPress={onPress}>
      <Text size="caption" weight={isOn ? 'semibold' : undefined} color={isOn ? 'suggestion' : undefined} dimColor={!isOn}>{label}</Text>
    </Button>
  )

  // 一句话说清这次搜得怎么样：在搜谁、找到几条、哪里没搜到。
  const status = (): string[] => {
    const range = NAMES[s.range]()
    const said = s.state === 'searching'
      ? tr(`正在搜 ${s.waiting.join('、')}…`, `Searching ${s.waiting.join(', ')}…`)
      : s.state === 'done' && s.hits.length === 0 ? tr(`最近 ${range}里没找到“${s.query}”`, `No “${s.query}” in the last ${range}`)
        : s.state === 'done' ? tr(`找到 ${s.hits.length} 条，最新的在前`, `${s.hits.length} found, newest first`) : ''
    return [
      said,
      s.isCut ? tr('太多了，只留了最近的；换个更具体的词或缩短时间', 'Too many: only the newest are kept. Try a more exact word or a shorter time') : '',
      s.lost.length > 0 ? tr(`${s.lost.join('、')} 连不上或太慢，没搜到`, `Could not search ${s.lost.join(', ')}: unreachable or too slow`) : '',
      s.late.length > 0 ? tr(`${s.late.join('、')} 超过 20 秒，只搜了一部分`, `${s.late.join(', ')} took over 20 s: only partly searched`) : '',
      s.unread.length > 0 ? tr(`读不到 ${s.unread.slice(0, 3).join('、')}${s.unread.length > 3 ? ` 等 ${s.unread.length} 个` : ''} 的日志`, `Cannot read the log of ${s.unread.slice(0, 3).join(', ')}${s.unread.length > 3 ? ` and ${s.unread.length - 3} more` : ''}`) : '',
    ].filter(Boolean)
  }

  /** 整个搜索区。还没有连上的服务器时不显示。 */
  return (): RenderElement | null => {
    if (places.length === 0) return null
    const shown = s.hits.slice(0, s.shown)
    const [first, ...rest] = status()
    return (
      <Box flexDirection="column" rowGap="xs" width="100%" marginTop="sm">
        <Box columnGap="sm" alignItems="center" width="100%">
          <Box flexGrow={1}><Text dimColor size="caption" weight="semibold">{tr('搜索日志', 'Search logs')}</Text></Box>
          {s.query !== '' && Chip('search-clear', tr('清除', 'Clear'), false, () => { void act.search('clear') })}
        </Box>
        <Input key="search-query" value={s.query} placeholder={tr('订单号、请求 ID、一句报错…', 'An order number, a request ID, an error…')} submitLabel={tr('搜索', 'Search')} onSubmit={text => { void act.search('run', text, places) }} />
        <Box columnGap="md" rowGap="xs" flexWrap="wrap" width="100%">
          {SEARCH_RANGES.map(range => Chip(`search-range-${range}`, NAMES[range](), s.range === range, () => { void act.search('range', range, places) }))}
        </Box>
        {hosts.length > 1 && (
          <Box columnGap="md" rowGap="xs" flexWrap="wrap" width="100%">
            {Chip('search-host-', tr('全部服务器', 'All servers'), s.host === '', () => { void act.search('host', '', places) })}
            {hosts.map(host => Chip(`search-host-${host}`, host, s.host === host, () => { void act.search('host', host, places) }))}
          </Box>
        )}
        {s.problem && <Text size="caption" color="warning">{s.problem}</Text>}
        {first && (
          <Box columnGap="xs" alignItems="center" width="100%">
            {s.state === 'searching' && Svg && <Svg source={spinnerSvg(14)} width={14} height={14} alt={tr('正在搜', 'Searching')} />}
            <Text size="caption" dimColor>{first}</Text>
          </Box>
        )}
        {rest.map(line => <Text size="caption" color="warning">{line}</Text>)}
        {shown.length > 0 && <Box flexDirection="column" width="100%" {...INSET} paddingX="sm">{shown.map(Row)}</Box>}
        {s.hits.length > shown.length && Chip('search-more', tr(`再显示 ${Math.min(SEARCH_STEP, s.hits.length - shown.length)} 条`, `${Math.min(SEARCH_STEP, s.hits.length - shown.length)} more`), false, () => { void act.search('more') })}
      </Box>
    )
  }
}
