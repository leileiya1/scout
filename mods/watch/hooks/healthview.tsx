// 服务器卡片里的“健康检查”一节：每个检查一行（状态点、名字、结果、删除），下面是地址；最后是加地址的输入框。
// 上下排而不是左右排：窄面板里地址和结果并排会互相挤。
import type { ElementTable, RenderElement } from 'claude-code'
import { MOST_CHECKS, sayHealth, type Health } from './health'
import { ICON_COLOR, makeIcons } from './icons'
import { isBusy, t as tr } from './i18n'
import type { Act, Machine, View } from './view'

type Ui = ElementTable
type Svg = ElementTable<'desktop'>['Svg']

const DOT = { up: ICON_COLOR.ok, slow: ICON_COLOR.warn, down: ICON_COLOR.no, waiting: ICON_COLOR.dim, nocurl: ICON_COLOR.dim } as const

export function makeHealth(ui: Ui, Svg: Svg | undefined, v: Pick<View, 'notes'>, act: Pick<Act, 'health'>) {
  const { Box, Text, Input } = ui
  const { IconButton, Mark } = makeIcons(ui, Svg)

  // 没有响应时带上从几点开始，好判断是刚抖了一下还是一直挂着。写时刻而不是“几分钟了”：状态不变时面板不重画，
  // 相对时间会停在旧数字上。
  const lasted = (c: Health) => {
    if (c.state !== 'down' || c.since <= 0) return ''
    const d = new Date(c.since)
    const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    return tr(` · ${hm} 起`, ` · since ${hm}`)
  }

  const Line = (m: Machine, c: Health): RenderElement => (
    <Box key={`health-${m.host}-${c.name}`} flexDirection="column" width="100%">
      <Box columnGap="xs" alignItems="center" width="100%">
        {Mark('check', DOT[c.state], 12)}
        <Box flexShrink={0}><Text size="footnote" weight="semibold">{c.name}</Text></Box>
        <Box flexGrow={1} width={0} minWidth={0} alignItems="flex-end">
          <Text size="caption" tabular wrap="truncate-end" color={c.state === 'down' ? 'error' : c.state === 'slow' ? 'warning' : undefined} dimColor={c.state === 'waiting' || c.state === 'nocurl' || c.state === 'up'}>{sayHealth(c) + lasted(c)}</Text>
        </Box>
        {IconButton(`health-remove-${m.host}-${c.name}`, 'close', tr(`删掉健康检查 ${c.name}`, `Remove health check ${c.name}`), () => act.health(m.host, 'remove', c.name))}
      </Box>
      <Box paddingLeft={Svg ? 2 : 0}><Text size="caption" dimColor mono wrap="truncate-end">{c.url}</Text></Box>
    </Box>
  )

  /** 一台服务器的健康检查。没有检查时只有一句说明和输入框。 */
  return (m: Machine): RenderElement => {
    const note = v.notes.get(`health-${m.host}`)
    return (
      <Box flexDirection="column" rowGap="xs" width="100%">
        <Text dimColor size="caption" weight="semibold">{tr('健康检查', 'Health checks')}</Text>
        {m.checks.length === 0 && <Text size="caption" dimColor>{tr('在服务器上每 30 秒请求一次这个地址：卡住、变慢、返回错误也能发现', 'Asks the address from the server every 30 s: catches a service that hangs, slows down or answers errors')}</Text>}
        {m.checks.map(c => Line(m, c))}
        {m.checks.length < MOST_CHECKS && !isBusy(note) && <Input key={`health-url-${m.host}`} placeholder={tr('健康检查地址，例如 http://127.0.0.1:8080/health', 'Health check address, e.g. http://127.0.0.1:8080/health')} submitLabel={tr('添加', 'Add')} onSubmit={text => { if (text.trim()) void act.health(m.host, 'add', text) }} />}
        {note && <Text size="caption" dimColor={isBusy(note)}>{note}</Text>}
      </Box>
    )
  }
}
