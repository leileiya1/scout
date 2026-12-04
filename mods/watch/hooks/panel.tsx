import type { ElementTable, RenderElement } from 'claude-code'
import type { Diff } from './actions'
import { canStartOver, standing, titleOf, type Incident } from './incidents'
import { isTestPath } from './judge'
import { USAGE } from './targets'
import { countdownSvg, doneSvg, lineSvg, PAINT, ringSvg, scoutSvg, spinnerSvg, underSvg, type Line } from './art'
import { drawFleet, PAUSE, PLAY } from './fleet'
import { drawTimeline } from './timeline'
import { alarm, clock, groups, headline, hostsOf, isFresh, look, nameOf, partsOf, worries, type Act, type Tab, type View } from './view'

// Columns of the pane's body. From WIDE the details lie beside the list, from ROOMY the navigation beside both.
export const WIDE = 84
export const ROOMY = 124
const SHOWN = 12
const EDGE = '#8080804d'

type Ui = ElementTable
type Svg = ElementTable<'desktop'>['Svg']
type Child = RenderElement | RenderElement[] | string | false | null | undefined

// The small form: the mark with its dot, and words only when there is something to say.
export function drawGlance({ Box, Text }: Ui, Svg: Svg | undefined, v: View) {
  const line = headline(v)
  const worried = worries(v).map(w => w.machine.host)
  const says = line.color === 'success' ? 'Scout' : worried.length === 1 && !v.problem ? `${worried[0]} 有问题` : line.text
  if (!Svg) return <Text><Text color={line.color}>{line.mark}</Text> Scout {line.text}</Text>
  return (
    <Box columnGap="sm" alignItems="center" width="100%">
      <Svg source={scoutSvg(v.machines.some(m => m.isUp), alarm(v), 26, v.now)} width={26} height={26} alt={line.text} />
      <Box flexGrow={1} width={0} minWidth={0}><Text weight="semibold" wrap="truncate-end">{says}</Text></Box>
    </Box>
  )
}

export function drawPanel(ui: Ui, Svg: Svg | undefined, v: View, columns: number, act: Act) {
  const { Box, Text, Button, Link, Input, Select, Code, Progress } = ui
  const isWide = columns >= WIDE
  const isRoomy = columns >= ROOMY
  // A button on the desktop has room around its words; what stands under one is moved in by as much.
  const inset = Svg ? 0.75 : 0
  const g = groups(v)
  const projects = [...new Set([...v.machines.flatMap(m => m.boxes.map(b => b.project)), ...v.incidents.map(i => i.repo)])].sort()
  const machines = v.machines.filter(m => v.project === '' || m.boxes.some(b => b.project === v.project))
  const worried = worries({ ...v, machines })

  const button = (key: string, label: string, onPress: () => unknown, variant?: 'primary') => <Button key={key} label={label} variant={variant} onPress={() => { void onPress() }} />
  const quiet = (key: string, label: string, onPress: () => unknown) => <Button key={key} label={label} plain dimColor onPress={() => { void onPress() }} />
  const Mark = (line: Line, size: number, color?: string) => Svg && <Svg source={lineSvg(line, size, color)} width={size} height={size} alt="" />
  const Heading = (title: string, aside = '', line?: Line, color?: string) => (
    <Box columnGap="xs" alignItems="center" marginTop="sm" width="100%">{line && Mark(line, 15, color)}<Box flexGrow={1} width={0} minWidth={0}><Text dimColor size="caption" weight="semibold">{title}</Text></Box><Text dimColor size="caption">{aside}</Text></Box>
  )
  const Ring = (i: Incident) => {
    const l = look(i)
    return Svg ? <Svg source={ringSvg(partsOf(i), 24, v.now)} width={24} height={24} alt={l.says} /> : <Text color={l.color}>{l.mark}</Text>
  }
  const Dot = (color: string, key: 'success' | 'warning' | 'error' | 'inactive') => <Text color={Svg ? color : key}>●</Text>

  const Doing = (what: string) => <Box columnGap="sm" alignItems="center">{Svg && <Svg source={spinnerSvg(16, v.now)} width={16} height={16} alt="" />}<Text color="suggestion" size="footnote">{what}</Text></Box>

  // --- one incident ---

  const Pending = (i: Incident) => {
    const p = v.pending.get(i.id)!
    const what = { merge: '合并到主分支', close: '关闭这个 PR', undo: '撤销合并' }[p.kind]
    return (
      <Box columnGap="md" alignItems="center" width="100%">
        <Box flexDirection="column" rowGap="xs" flexGrow={1} width={0} minWidth={0}>
          {Svg ? [<Text size="footnote">马上{what}</Text>, <Svg source={countdownSvg(240, 5, p.left / 1000)} alt="" />] : <Progress label={`5 秒后${what}`} />}
        </Box>
        {button(`back-${i.id}`, '取消', () => act.takeBack(i.id))}
      </Box>
    )
  }

  const Checks = (i: Incident) => {
    const one = (isOk: boolean | null, label: string, says: string) => <Text size="footnote"><Text color={isOk === null ? 'inactive' : isOk ? 'success' : 'warning'}>{isOk === null ? '○' : isOk ? '✓' : '!'}</Text> {label} <Text dimColor>{says}</Text></Text>
    const ci = { pass: '通过', fail: '没有通过', pending: '进行中', none: i.pr?.hasCi ? '一直没有启动' : '仓库没有 CI' }
    return (
      <Box columnGap="md" rowGap="xs" flexWrap="wrap">
        {i.proof && one(i.proof === 'proven', '测试', { proven: '修好后通过', not_reproduced: '没证明复现了问题', untested: '没有配置测试命令' }[i.proof])}
        {i.proof && one(i.review?.isOk ?? false, '审查', i.review ? (i.review.isOk ? '没有问题' : '有意见') : '没有完成')}
        {i.pr && one(i.pr.checks === 'pending' ? null : i.pr.checks === 'pass', 'CI', ci[i.pr.checks])}
      </Box>
    )
  }

  const Changes = (i: Incident, diff: Diff | string | null) => {
    if (diff === null || !i.pr) return null
    if (typeof diff === 'string') return <Text dimColor size="footnote">{diff}</Text>
    const size = (path: string) => {
      const c = i.changes.find(x => x.path === path)
      return c ? `${c.isNew ? '新文件，' : ''}+${c.added} −${c.removed}` : ''
    }
    const File = (f: Diff[number]) => (
      <Box flexDirection="column" width="100%" borderStyle="round" borderColor={EDGE} paddingX="sm" paddingY="xs">
        <Box justifyContent="space-between" columnGap="md"><Text dimColor mono size="caption" wrap="truncate-end">{f.path}</Text><Text dimColor mono size="caption">{size(f.path)}</Text></Box>
        {f.hunks === '' ? <Text dimColor size="footnote">没有可显示的文字改动</Text> : <Code source={f.hunks} format="diff" path={f.path} />}
      </Box>
    )
    const tests = diff.filter(f => isTestPath(f.path))
    const code = diff.filter(f => !isTestPath(f.path))
    return (
      <Box flexDirection="column" rowGap="xs" width="100%">
        {code.map(File)}
        {tests.length > 0 && <Button key={`tests-${i.id}`} plain dimColor onPress={act.tests}>{v.areTestsShown ? '▾' : '▸'} 测试 {tests.length} 个文件，{size(tests[0]!.path)}</Button>}
        {v.areTestsShown && tests.map(File)}
      </Box>
    )
  }

  const Where = (i: Incident) => {
    const rows = Object.entries(i.seen).sort(([, a], [, b]) => b.count - a.count)
    if (rows.length === 0 || (rows.length === 1 && !isWide)) return null
    const cell = (text: string, grow: number, dim = true) => <Box flexGrow={grow} width={0} minWidth={0}><Text size="footnote" dimColor={dim} tabular wrap="truncate-end">{text}</Text></Box>
    return (
      <Box flexDirection="column" width="100%" rowGap="xs">
        <Box columnGap="xs" alignItems="center">{Mark('link', 14)}<Text size="footnote" weight="semibold">出现在哪</Text></Box>
        {rows.slice(0, SHOWN).map(([place, s]) => {
          const [host = '', box = ''] = place.split('/')
          return <Box columnGap="sm" width="100%">{cell(host, 3, false)}{cell(box, 3)}{cell(`${s.count} 次`, 1)}{cell(clock(s.lastAt, v.now), 2)}{cell(s.commit?.slice(0, 7) ?? '版本未知', 2)}</Box>
        })}
        {rows.length > SHOWN && <Text dimColor size="footnote">还有 {rows.length - SHOWN} 处</Text>}
      </Box>
    )
  }

  const Actions = (i: Incident) => {
    const doing = v.busy.get(i.id)
    if (doing) return Doing(doing)
    if (v.pending.has(i.id)) return Pending(i)
    const isOpen = i.status === 'pushed' && i.pr?.state === 'open'
    if (v.isWriting && isOpen) {
      return (
        <Box flexDirection="column" rowGap="xs" width="100%">
          <Input key={`opinion-${i.id}`} rows={3} autoFocus placeholder="想怎么改？例如：没有手续费时，顺便记一条日志" submitLabel="发给 Claude" onSubmit={text => { void act.opinion(i.id, text) }} />
          <Box columnGap="sm" alignItems="center">{quiet(`unwrite-${i.id}`, '取消', act.write)}<Text dimColor size="footnote">按回车发送，在同一个 PR 上改</Text></Box>
        </Box>
      )
    }
    return (
      <Box columnGap="sm" rowGap="xs" flexWrap="wrap" alignItems="center" width="100%">
        {v.isLeader && isOpen && i.verdict && button(`merge-${i.id}`, '合并', () => act.later(i.id, 'merge'), 'primary')}
        {v.isLeader && isOpen && button(`rework-${i.id}`, '打回重改', act.write)}
        {v.isLeader && i.pr?.state === 'merged' && i.undo?.state !== 'merged' && button(`undo-${i.id}`, i.undo?.state === 'open' ? '再试合并撤销' : '撤销合并', () => act.later(i.id, 'undo'))}
        {v.isLeader && canStartOver(i) && button(`retry-${i.id}`, '重新处理', () => act.retry(i.id))}
        {v.isLeader && standing(i) === 'yours' && !i.pr && button(`seen-${i.id}`, '知道了', () => act.seen(i.id))}
        {v.isLeader && isOpen && quiet(`close-${i.id}`, '不要了', () => act.later(i.id, 'close'))}
        {i.pr && <Link href={(i.undo ?? i.pr).url}>#{(i.undo ?? i.pr).number}</Link>}
      </Box>
    )
  }

  const Details = (i: Incident) => {
    const trouble = v.said.get(i.id) ?? i.trouble
    const isBig = i.pr?.state === 'open' && i.verdict?.size === 'big'
    return (
      <Box flexDirection="column" rowGap="sm" width="100%">
        {i.note !== '' && <Text>{i.note}</Text>}
        {isBig && i.verdict!.reasons.map(reason => <Text size="footnote" color="warning">{reason}</Text>)}
        {Checks(i)}
        {Changes(i, v.diff)}
        {i.opinion !== '' && <Text dimColor size="footnote">你的意见：{i.opinion}</Text>}
        {trouble && <Text size="footnote" color="warning">{trouble}</Text>}
        {!isWide && Actions(i)}
        {Where(i)}
        {i.review && (isWide || !i.review.isOk) && <Box flexDirection="column" rowGap="xs"><Text size="footnote" weight="semibold">审查意见</Text><Text size="footnote">{i.review.summary}</Text></Box>}
      </Box>
    )
  }

  const Begin = () => <Box flexDirection="column" rowGap="xs" paddingY="md"><Text weight="semibold">添加第一个容器</Text><Text dimColor>在输入框里输入下面这条，会先检查能不能连上：</Text><Text mono size="footnote">{USAGE}</Text></Box>

  // --- the list ---

  const row = (i: Incident) => {
    const isOpen = v.opened === i.id
    const hosts = hostsOf(i).size
    const where = hosts > 1 ? `，${hosts} 台 ${i.count} 次` : i.count > 1 ? `，${i.count} 次` : ''
    const scope = `incident-${i.id}`
    const isQuick = !isOpen && v.isLeader && g.small.includes(i)
    const pr = i.pr && `PR #${i.pr.number}，${i.changes.length} 个文件，+${i.changes.reduce((n, c) => n + c.added, 0)} −${i.changes.reduce((n, c) => n + c.removed, 0)}`
    return (
      <Box flexDirection="column" width="100%" rowGap="sm" hover={{ scope }} {...(isOpen && isWide ? { borderStyle: 'round', borderColor: 'suggestion', paddingX: 'sm' as const } : {})}>
        <Box columnGap="sm" alignItems="center" width="100%">
          {Ring(i)}
          <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}>
            <Button key={`open-${i.id}`} plain onPress={() => act.open(i.id)}><Text weight="semibold">{titleOf(i)}</Text></Button>
            <Box paddingLeft={inset}><Text dimColor size="footnote">{projects.length > 1 ? `${nameOf(i.repo)}，` : ''}{look(i).says}{where}</Text></Box>
            {pr && !isOpen && <Box display="none" hover={{ scope, display: 'flex' }} flexDirection="column" paddingLeft={inset}><Text dimColor size="footnote">{pr}</Text>{Checks(i)}</Box>}
          </Box>
          {isQuick && !v.pending.has(i.id) && !v.busy.has(i.id) ? button(`merge-${i.id}`, '合并', () => act.later(i.id, 'merge')) : <Text dimColor size="footnote" tabular>{clock(i.lastAt, v.now)}</Text>}
        </Box>
        {!isOpen && v.pending.has(i.id) && Pending(i)}
        {!isOpen && v.busy.has(i.id) && Doing(v.busy.get(i.id)!)}
        {!isOpen && v.said.has(i.id) && <Text color="warning" size="footnote">{v.said.get(i.id)}</Text>}
        {isOpen && !isWide && <Box paddingLeft={3} paddingBottom="sm" width="100%">{Details(i)}</Box>}
      </Box>
    )
  }
  const section = (title: string, all: readonly Incident[], line: Line, color?: string) => all.length > 0 && [Heading(title, all.length > SHOWN ? `共 ${all.length} 个，显示最近 ${SHOWN} 个` : '', line, color), ...all.slice(0, SHOWN).map(row)]

  const Todo = () => {
    const isEmpty = g.yours.length + g.working.length === 0
    if (isEmpty && v.machines.length === 0) return drawFleet(ui, Svg, v, columns, act, Begin)
    const line = headline(v)
    return [
      isEmpty && <Box flexDirection="column" paddingY="xl" rowGap="sm" alignItems="center" width="100%">{Svg && <Svg source={line.color === 'success' ? doneSvg(64, isFresh(v, v.turnedAt)) : scoutSvg(false, alarm(v), 64, v.now)} width={64} height={64} alt="" />}<Text weight="semibold">{!Svg && <Text color={line.color}>{line.mark} </Text>}{line.text}</Text></Box>,
      section('需要你看', g.look, 'eye', PAINT.warn), section('可以直接合并', g.small, 'check', PAINT.ok), section('没修好', g.stuck, 'alert', PAINT.no), section('进行中', g.working, 'tool', PAINT.now),
    ]
  }
  const Done = () => (g.over.length > 0 ? [Heading('最近', `${g.over.length} 个`, 'clock'), ...g.over.slice(0, SHOWN * 2).map(row)] : [<Text dimColor>还没有处理完的</Text>])

  // --- the frame ---

  const count: Record<Tab, string> = { todo: String(g.yours.length + g.working.length || ''), done: '', servers: String(machines.length || ''), events: '' }
  const names: readonly (readonly [Tab, string])[] = [['todo', '待处理'], ['done', '已完成'], ['servers', '服务器'], ['events', '动态']]
  const tabLabel = (tab: Tab, name: string) => [<Text weight={v.tab === tab ? 'semibold' : 'regular'} dimColor={v.tab !== tab} underline={v.tab === tab && !Svg}>{name}</Text>, tab === 'servers' && worried.length > 0 ? <Text color="error"> ●</Text> : count[tab] && <Text dimColor> {count[tab]}</Text>]
  const Tabs = (direction: 'row' | 'column') => (
    <Box flexDirection={direction} columnGap="sm" rowGap="xs" width="100%" alignItems="flex-start">
      {names.map(([tab, name]) => (
        <Box flexDirection="column" alignItems="center">
          <Button key={`tab-${tab}`} plain onPress={() => act.tab(tab)}>{tabLabel(tab, name)}</Button>
          {Svg && <Svg source={underSvg(v.tab === tab, isFresh(v, v.turnedAt))} width={20} height={3} alt="" />}
        </Box>
      ))}
    </Box>
  )
  const Projects = () => projects.length > 1 && <Select key="project" value={v.project || 'all'} options={[{ value: 'all', label: '全部项目' }, ...projects.map(p => ({ value: p, label: nameOf(p) }))]} onSelect={p => act.project(p === 'all' ? '' : p)} />
  // One server has its own.
  const Pause = () => (v.machines.length > 1 || v.isPaused) && <Button key="pause" label={v.isPaused ? '全部恢复' : '全部暂停'} plain dimColor onPress={() => { void act.pause() }}>{v.isPaused ? PLAY : PAUSE}</Button>
  const alert = v.problem ? <Text color="error">{v.problem}</Text> : v.isPaused ? <Text color="warning" size="footnote">已暂停，恢复后从这里接着看</Text> : null
  // The mark carries the dot only where the tabs beside it do not say it already.
  const Name = () => <Box columnGap="sm" alignItems="center">{Svg && <Svg source={scoutSvg(v.machines.some(m => m.isUp), null, 24, v.now)} width={24} height={24} alt="" />}<Text size="heading" weight="bold">Scout</Text></Box>
  // Only one window acts at a time; any other can take that over.
  const Claim = () => !v.isLeader && v.machines.length + v.incidents.length > 0 && (v.isClaiming ? Doing('正在接管') : button('claim', '在这里操作', act.claim))
  const page: Child[] = v.tab === 'todo' ? Todo().flat() : v.tab === 'done' ? Done() : v.tab === 'events' ? drawTimeline(ui, Svg, v, act) : drawFleet(ui, Svg, v, isRoomy ? columns - 24 : columns, act, Begin)
  const top = (
    <Box columnGap="sm" alignItems="center" width="100%">
      {Name()}
      {Projects()}
      <Box flexGrow={1} />
      {Claim()}
      {Pause()}
    </Box>
  )
  if (!isWide) return <Box flexDirection="column" rowGap="sm" width="100%">{top}{alert}{Tabs('row')}{page}</Box>

  const isList = v.tab === 'todo' || v.tab === 'done'
  const shown = isList ? v.incidents.find(i => i.id === v.opened) : undefined
  const beside = shown
    ? <Box flexDirection="column" rowGap="sm" width="100%">{Actions(shown)}<Text size="title" weight="bold">{titleOf(shown)}</Text>{Details(shown)}</Box>
    : <Text dimColor>点一个问题看详情</Text>
  return (
    <Box columnGap="lg" alignItems="flex-start" width="100%">
      {isRoomy && (
        <Box flexDirection="column" rowGap="sm" width={20} flexShrink={0}>
          {Name()}
          {Tabs('column')}
          {projects.length > 1 && Heading('项目')}
          {Projects()}
          {Claim()}
          {Pause()}
        </Box>
      )}
      <Box flexDirection="column" rowGap="sm" flexGrow={isList ? 2 : 1} width={0} minWidth={0}>{!isRoomy && top}{alert}{!isRoomy && Tabs('row')}{page}</Box>
      {isList && <Box flexDirection="column" flexGrow={3} width={0} minWidth={0}>{beside}</Box>}
    </Box>
  )
}
