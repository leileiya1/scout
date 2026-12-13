// 服务器多时的服务器页：一行总览加每台一格的热力图，有问题的排在最前，其余一台一行，可以搜索、排序、分组。
// 宽屏时选中那台的详情在右侧，窄屏时就地展开。这里的按钮只改变怎么看，不碰服务器。
import type { ElementTable, RenderElement } from 'claude-code'
import { cellsSize, cellsSvg } from './art'
import type { makeFleet } from './fleet'
import { LIT, ROW, WIDE } from './look'
import { prefixOf } from './peers'
import { nameOf, sameTrouble, sayMaintenance, type Act, type Machine, type Roster, type View } from './view'
import { t as tr } from './i18n'

type Ui = ElementTable
type Svg = ElementTable<'desktop'>['Svg']
type Child = RenderElement | RenderElement[] | string | false | null | undefined
type Fleet = ReturnType<typeof makeFleet>

// 超过这么多台，一台一张卡片就排不下了，换成列表。
export const MANY = 4
// 列表一次多显示这么多台；有问题的总是全部显示。
const PAGE = 40

/**
 * 画列表视图。
 *
 * `fleetAt(width)` 按给定列数做出单台服务器的部件：列表用整页宽度，右侧详情用那一栏的宽度。
 * 排序“最忙的在前”取 CPU、内存、磁盘里最高的一项，连不上和没连上的排在最前，同分按名字，所以顺序稳定。
 * 一台服务器属于几个项目时，按项目分组只归到它的第一个项目，免得同一台出现两次。
 */
export function drawRoster(ui: Ui, Svg: Svg | undefined, v: View, columns: number, act: Act, fleetAt: (width: number) => Fleet): Child[] {
  const { Box, Text, Button, Input, Select } = ui
  const r = v.roster
  const isBeside = columns >= WIDE
  const listColumns = isBeside ? Math.floor(((columns - 4) * 2) / 5) : columns
  const f = fleetAt(listColumns)
  const set = (change: Partial<Roster>) => act.roster(change)

  const projectOf = (m: Machine) => (m.boxes[0] ? nameOf(m.boxes[0].project) : tr('只查看', 'Watched only'))
  const groupOf = (m: Machine) => (r.group === 'project' ? projectOf(m) : r.group === 'prefix' ? prefixOf(m.host) : '')
  const q = r.query.trim().toLowerCase()
  const matches = (m: Machine) => q === '' || [m.host, ...m.boxes.flatMap(b => [b.name, nameOf(b.project)]), ...(m.stats?.containers.map(c => c.name) ?? [])].some(s => s.toLowerCase().includes(q))
  // “最忙的在前”按 10 个百分点一档排，同档按名字：CPU 每次采样都抖一点，按精确值排会让行每 15 秒换一次位置，滚动时整列跳。
  const score = (m: Machine) => (m.isLost ? 1000 : !m.isUp ? 900 : Math.floor(Math.max(m.stats?.cpu ?? 0, m.stats?.memory ?? 0, m.stats?.disk ?? 0) / 10))
  const order = (a: Machine, b: Machine) => groupOf(a).localeCompare(groupOf(b)) || (r.sort === 'worst' ? score(b) - score(a) : 0) || a.host.localeCompare(b.host)
  const all = f.machines.toSorted(order)
  const found = all.filter(matches)
  const trouble = found.filter(m => f.worryOf(m))
  const rest = found.filter(m => !f.worryOf(m))
  const picked = f.machines.find(m => m.host === r.picked)
  const lost = f.machines.filter(m => m.isLost).length

  // --- 总览 ---

  const perRow = Math.max(8, Math.floor((listColumns * 7) / 18))
  const Summary = () => (
    <Box flexDirection="column" rowGap="xs" width="100%">
      <Box columnGap="md" alignItems="center" width="100%" flexWrap="wrap">
        <Text weight="semibold">{tr(`${f.machines.length} 台服务器`, `${f.machines.length} servers`)}</Text>
        {f.worried.length - lost > 0 && <Text size="footnote" color="error">{tr(`${f.worried.length - lost} 台有问题`, `${f.worried.length - lost} need a look`)}</Text>}
        {lost > 0 && <Text size="footnote" color="warning">{tr(`${lost} 台连不上`, `${lost} unreachable`)}</Text>}
        {f.worried.length === 0 && <Text size="footnote" color="success">{tr('都正常', 'All good')}</Text>}
      </Box>
      {Svg
        ? <Svg source={cellsSvg(all.map(m => f.colors(m)[0]), perRow)} width={cellsSize(all.length, perRow)[0]} height={cellsSize(all.length, perRow)[1]} alt={tr(`${all.length} 台服务器，${f.worried.length} 台有问题`, `${all.length} servers, ${f.worried.length} need a look`)} />
        : <Text>{all.map(m => <Text color={f.colors(m)[1]}>■</Text>)}</Text>}
    </Box>
  )

  const Controls = () => (
    <Box columnGap="sm" rowGap="xs" alignItems="center" width="100%" flexWrap="wrap">
      <Box flexGrow={1} width={0} minWidth={20}>
        <Input key="roster-find" value={r.query} placeholder={tr('找服务器、容器或项目', 'Find a server, container or project')} submitLabel={tr('找', 'Find')} onInput={query => set({ query, shown: PAGE })} onSubmit={query => set({ query, shown: PAGE })} />
      </Box>
      <Select key="roster-sort" value={r.sort} options={[{ value: 'worst', label: tr('最忙的在前', 'Busiest first') }, { value: 'name', label: tr('按名字', 'By name') }]} onSelect={sort => set({ sort: sort === 'name' ? 'name' : 'worst' })} />
      <Select key="roster-group" value={r.group} options={[{ value: 'none', label: tr('不分组', 'No groups') }, { value: 'project', label: tr('按项目', 'By project') }, { value: 'prefix', label: tr('按名字前缀', 'By name prefix') }]} onSelect={group => set({ group: group === 'project' || group === 'prefix' ? group : 'none', shown: PAGE })} />
    </Box>
  )

  // --- 一台一行 ---

  const Cell = (width: number, child: RenderElement) => <Box width={width} justifyContent="flex-end">{child}</Box>
  const Percent = (n: number | null | undefined) => (
    <Text size="footnote" tabular dimColor={n == null} color={n == null ? undefined : n >= 90 ? 'error' : n >= 75 ? 'warning' : undefined}>{n == null ? '—' : f.percent(n)}</Text>
  )
  const hasCount = listColumns >= 50
  const Header = () => (
    <Box columnGap="sm" width="100%" {...ROW}>
      <Box flexGrow={1} width={0} minWidth={0}><Text dimColor size="caption">{tr('服务器', 'Server')}</Text></Box>
      {Cell(6, <Text dimColor size="caption">CPU</Text>)}
      {Cell(6, <Text dimColor size="caption">{tr('内存', 'Memory')}</Text>)}
      {Cell(6, <Text dimColor size="caption">{tr('磁盘', 'Disk')}</Text>)}
      {hasCount && Cell(8, <Text dimColor size="caption">{tr('容器', 'Running')}</Text>)}
    </Box>
  )
  // inGroup：在合并的那一组里画时，组标题已经说过的那条不再重复，只留这台自己多出来的信息（如退出码）。
  const Row = (m: Machine, inGroup?: Readonly<{ label: string }>) => {
    // 窄屏时选中的那台就地展开成卡片。
    if (!isBeside && m === picked) return f.Card(m, true)
    const whole = f.worryOf(m)
    const says = whole?.reasons.filter((r, n) => !(inGroup && n === 0 && r.says.toLowerCase() === inGroup.label.toLowerCase())).map(r => r.says).join(tr('，', ', '))
    const worry = whole && says ? { says } : undefined
    const until = v.maintenance.get(m.host)
    const s = m.isUp ? m.stats : null
    const isPicked = m === picked
    return (
      <Box key={`row-${m.host}`} columnGap="sm" alignItems="center" width="100%" {...ROW} backgroundColor={isPicked ? LIT : undefined} hover={{ backgroundColor: LIT }}>
        <Text color={f.colors(m)[1]}>●</Text>
        <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}>
          <Box><Button key={`pick-${m.host}`} plain onPress={() => set({ picked: isPicked ? '' : m.host })}><Text weight={isPicked ? 'semibold' : 'regular'}>{m.host}</Text></Button></Box>
          {(worry || until || (!s && !inGroup)) && <Box paddingLeft={Svg ? 0.75 : 0}><Text size="caption" color={worry ? 'error' : until ? 'warning' : undefined} dimColor={!worry && !until} wrap="truncate-end">{worry?.says ?? (until ? sayMaintenance(until) : m.isUp ? tr('读取中', 'Reading') : m.state)}</Text></Box>}
        </Box>
        {m.isLost && v.isLeader && !isPicked && f.IconButton(`reconnect-${m.host}`, 'refresh', tr(`重新连接 ${m.host}`, `Reconnect ${m.host}`), () => act.reconnect(m.host))}
        {Cell(6, Percent(s?.cpu))}
        {Cell(6, Percent(s?.memory))}
        {Cell(6, Percent(s?.disk))}
        {hasCount && Cell(8, <Text dimColor size="footnote" tabular>{s ? String(s.containers.filter(c => c.isRunning).length) : ''}</Text>)}
      </Box>
    )
  }

  // 多台是同一个故障时合成一行（“连不上，会自动重试 · 12 台”），点开再看是哪几台；只有一台的照常一行。
  // 选中的那台在组里时，组自动展开，免得选中的看不见。
  const Trouble = () => sameTrouble(trouble.map(m => f.worryOf(m)!)).flatMap(group => {
    const members = group.worries.map(w => w.machine)
    if (members.length === 1) return [Row(members[0]!)]
    const fold = `trouble-${group.key}`
    const isOpen = v.folds.has(fold) || members.includes(picked!)
    const names = members.map(m => m.host).join(tr('、', ', '))
    return [
      <Box key={`trouble-row-${group.key}`} columnGap="sm" alignItems="center" width="100%" {...ROW} hover={{ backgroundColor: LIT }}>
        <Text color={f.colors(members[0]!)[1]}>●</Text>
        <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}>
          <Box><Button key={fold} plain onPress={() => act.fold(fold)}><Text weight="semibold">{group.label}</Text><Text dimColor>{tr(` · ${members.length} 台`, ` · ${members.length} servers`)}</Text></Button></Box>
          {!isOpen && <Box paddingLeft={Svg ? 0.75 : 0}><Text size="caption" dimColor wrap="truncate-end">{names}</Text></Box>}
        </Box>
        {f.IconButton(`${fold}-icon`, isOpen ? 'down' : 'right', isOpen ? tr('收起', 'Fold') : tr(`展开这 ${members.length} 台`, `Show these ${members.length}`), () => act.fold(fold))}
      </Box>,
      ...(isOpen ? [<Box flexDirection="column" width="100%" paddingLeft={2}>{members.map(m => Row(m, group))}</Box>] : []),
    ]
  })

  // 分组时每组一个小标题；分页只截“其余”，有问题的不受影响。
  const Rest = () => {
    const page = rest.slice(0, r.shown)
    const rows: Child[] = []
    let last: string | null = null
    for (const m of page) {
      const name = groupOf(m)
      if (r.group !== 'none' && name !== last) {
        const count = rest.filter(x => groupOf(x) === name).length
        rows.push(<Box key={`group-${name}`} justifyContent="space-between" width="100%" marginTop="xs" {...ROW}><Text dimColor size="caption" weight="semibold">{name}</Text><Text dimColor size="caption">{count}</Text></Box>)
        last = name
      }
      rows.push(Row(m))
    }
    if (rest.length > page.length) rows.push(<Box><Button key="roster-more" plain dimColor onPress={() => set({ shown: r.shown + PAGE })}>{tr(`再显示 ${Math.min(PAGE, rest.length - page.length)} 台（还有 ${rest.length - page.length} 台）`, `${Math.min(PAGE, rest.length - page.length)} more (${rest.length - page.length} left)`)}</Button></Box>)
    return rows
  }

  const list: Child[] = [
    Summary(),
    Controls(),
    found.length === 0 && <Text dimColor>{tr(`没有找到“${r.query.trim()}”`, `Nothing matches “${r.query.trim()}”`)}</Text>,
    found.length > 0 && Header(),
    trouble.length > 0 && f.Heading(tr('需要你看', 'Needs your look'), String(trouble.length)),
    ...Trouble(),
    trouble.length > 0 && rest.length > 0 && f.Heading(tr('其余', 'The rest'), String(rest.length)),
    ...Rest(),
  ]
  if (!isBeside) return list
  return [
    <Box columnGap="lg" alignItems="flex-start" width="100%">
      <Box flexDirection="column" rowGap="sm" flexGrow={2} width={0} minWidth={0}>{list}</Box>
      <Box flexDirection="column" flexGrow={3} width={0} minWidth={0}>
        {picked ? fleetAt(columns - listColumns - 4).Card(picked, true) : <Text dimColor>{tr('点一台服务器看详情', 'Pick a server to see it')}</Text>}
      </Box>
    </Box>,
  ]
}
