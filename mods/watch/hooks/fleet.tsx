// The servers page: what needs a look, every server with its measures, every container on it, and servers not connected yet.
import type { ElementTable, RenderElement } from 'claude-code'
import { barSvg, blocks, cellsSvg, chipSvg, countdownSvg, columnsSvg, dialSvg, dottedSvg, driveSvg, heat, HUES, lineSvg, PAINT, ROOM, spinnerSvg, tileOf, tileSvg, type Line } from './art'
import { KEEP, type Container, type Stats } from './metrics'
import type { Advice, Box as Sent } from './ask'
import { gb, sayForecast, useOf } from './disk'
import { timeOf, type Logs } from './logs'
import { RESTART_MS } from './restart'
import { isFresh, nameOf, statusText, worries, type Act, type Machine, type View } from './view'

type Ui = ElementTable
type Svg = ElementTable<'desktop'>['Svg']
type Child = RenderElement | RenderElement[] | string | false | null | undefined

const EDGE = '#8080804d'
// Above this many servers, squares by project come first and only the opened ones are listed.
const FEW = 12
const STOPPED_SHOWN = 60

// Its color, and the same for a terminal.
function paint(m: Machine, isWorried: boolean): [string, 'success' | 'error' | 'inactive'] {
  return isWorried ? [PAINT.no, 'error'] : m.isUp ? [PAINT.ok, 'success'] : ['#8e8e93', 'inactive']
}
// As text: the colored emoji would not match the rest.
export const PLAY = '\u25b6\ufe0e'
export const PAUSE = '\u23f8\ufe0e'
const AGAIN = '\u21bb'

export function drawFleet(ui: Ui, Svg: Svg | undefined, v: View, columns: number, act: Act, Begin: () => RenderElement): Child[] {
  const { Box, Text, Button, Input } = ui
  const machines = v.machines.filter(m => v.project === '' || m.boxes.some(b => b.project === v.project))
  const worried = worries({ ...v, machines })
  const worryOf = (m: Machine) => worried.find(w => w.machine === m)
  const colors = (m: Machine) => paint(m, worryOf(m) !== undefined)
  const isOpen = (m: Machine) => v.openMachines.has(m.host) || (v.machines.length === 1 && !v.closedMachines.has(m.host))
  const percent = (n: number | null) => (n === null ? '…' : `${n < 10 ? n.toFixed(1) : Math.round(n)}%`)

  const Heading = (title: string, aside = '') => <Box justifyContent="space-between" marginTop="sm"><Text dimColor size="caption" weight="semibold">{title}</Text><Text dimColor size="caption">{aside}</Text></Box>
  const Busy = () => (Svg ? <Svg source={spinnerSvg(18, v.now)} width={18} height={18} alt="请稍等" /> : <Text dimColor>…</Text>)
  // One sign on a button; its words are for who cannot see it.
  const Sign = (key: string, sign: string, says: string, press: () => unknown) => <Button key={key} label={says} plain dimColor onPress={() => { void press() }}>{sign}</Button>

  // Words for what the pointer is on, beside it and clear of everything else. A width of its own: in the room of what it
  // belongs to each character would stand on a line.
  const Tip = (scope: string, says: string, side: 'left' | 'right', place: { top: number } | { bottom: number }) => Svg && (
    <Box position="absolute" {...place} {...{ [side]: 0 }} width={25} justifyContent="center" display="none" hover={{ scope, display: 'flex' }} borderStyle="round" borderColor="#3a3a3c" backgroundColor="#3a3a3c" paddingX="xs">
      <Text color="#f5f5f7" size="caption" tabular wrap="truncate-end">{says}</Text>
    </Box>
  )
  const recent = (trend: readonly number[]) => `最近最高 ${percent(Math.max(0, ...trend))}，平均 ${percent(trend.reduce((a, b) => a + b, 0) / Math.max(1, trend.length))}`

  // --- a server's measures: three alike, so they line up whatever they show ---

  const Vital = (line: keyof typeof HUES, label: string, value: number | null, trend: readonly number[], isNew: boolean, detail: string, scope: string, tip: string, more?: { says: string; color?: 'warning' | 'error' }) => {
    const [width, height] = [Math.max(90, Math.floor(((columns - 12) / 3) * 7)), 34]
    const color = value !== null && value >= 75 ? heat(value) : HUES[line]
    const draw = { cpu: () => columnsSvg(trend, KEEP, width, height, color, isNew), memory: () => chipSvg(value ?? 0, width, height, color), disk: () => driveSvg(value ?? 0, width, height, color) }
    return (
      <Box flexDirection="column" flexGrow={1} width={0} minWidth={0} rowGap="xs" hover={{ scope }}>
        {Tip(scope, tip, line === 'disk' ? 'right' : 'left', { bottom: -1.3 })}
        <Box columnGap="xs" alignItems="center" width="100%">
          {Svg && <Svg source={lineSvg(line, 16, color)} width={16} height={16} alt="" />}
          <Box flexGrow={1} width={0} minWidth={0}><Text dimColor size="footnote">{label}</Text></Box>
          <Text weight="semibold" tabular color={value !== null && value >= 90 ? 'error' : value !== null && value >= 75 ? 'warning' : undefined}>{percent(value)}</Text>
        </Box>
        {Svg
          ? <Svg source={draw[line]()} alt={`${label} ${percent(value)}`} />
          : <Text>{blocks(trend)}</Text>}
        <Text dimColor size="caption" tabular wrap="truncate-end">{detail}</Text>
        {more?.says && <Text size="caption" dimColor={!more.color} color={more.color} wrap="truncate-end">{more.says}</Text>}
      </Box>
    )
  }
  const ahead = (m: Machine): { says: string; color?: 'warning' | 'error' } => {
    const f = m.forecast
    return { says: sayForecast(f, v.now), color: f?.state === 'filling' ? (f.days <= 1 ? 'error' : f.days <= 14 ? 'warning' : undefined) : undefined }
  }
  const Vitals = (m: Machine, s: Stats, isNew: boolean) => (
    <Box columnGap="md" width="100%" alignItems="flex-start">
      {Vital('cpu', 'CPU', s.cpu, s.cpuTrend, isNew, `${s.cores} 核`, `cpu-${m.host}`, recent(s.cpuTrend))}
      {Vital('memory', '内存', s.memory, s.memoryTrend, isNew, s.memoryText, `memory-${m.host}`, `还剩 ${s.memoryLeft}`)}
      {Vital('disk', '磁盘', s.disk, [s.disk], isNew, s.diskText, `disk-${m.host}`, `还剩 ${s.diskLeft}`, ahead(m))}
    </Box>
  )

  // --- its containers: one line each, the rest on a press ---

  const Columns = () => {
    const over = (line: Line, label: string, width: number) => <Box width={width} justifyContent="flex-end">{Svg ? <Svg source={lineSvg(line, 14)} width={14} height={14} alt={label} /> : <Text dimColor>{label}</Text>}</Box>
    return <Box columnGap="sm" width="100%" justifyContent="flex-end">{over('cpu', 'CPU', 6)}{over('memory', '内存', 8)}</Box>
  }
  const Row = (m: Machine, c: Container) => {
    const id = `${m.host}/${c.name}`
    const watched = m.boxes.find(b => b.name === c.name)
    const note = v.notes.get(id)
    return (
      <Box flexDirection="column" width="100%" rowGap="xs">
        <Box columnGap="xs" alignItems="center" width="100%" hover={{ scope: `row-${id}` }}>
          {Svg
            ? <Svg source={dottedSvg(tileOf(c.name, c.image), 24, !c.isRunning, c.isUnhealthy ? PAINT.no : null, v.now)} width={24 + ROOM} height={24 + ROOM} alt="" />
            : <Text color={c.isUnhealthy ? 'error' : c.isRunning ? 'success' : 'inactive'}>●</Text>}
          <Box flexGrow={1} width={0} minWidth={0} alignItems="center" columnGap="xs">
            <Button key={`box-${id}`} plain onPress={() => act.box(id)}><Text dimColor={!c.isRunning}>{c.name}</Text></Button>
            {watched && (Svg ? <Svg source={lineSvg('tool', 14, PAINT.now)} width={14} height={14} alt="报错会自动修" /> : <Text color="suggestion">自动修</Text>)}
            {Svg && <Box display="none" hover={{ scope: `row-${id}`, display: 'flex' }} flexGrow={1} width={0} minWidth={0}><Text dimColor size="caption" wrap="truncate-end">{statusText(c.status)}</Text></Box>}
          </Box>
          {c.isRunning && Svg && <Svg source={barSvg(c.cpu ?? 0, isFresh(v, m.statsAt) ? c.was : null, 54, 6, HUES.cpu)} width={54} height={6} alt="" />}
          {c.isRunning && <Box width={6} justifyContent="flex-end"><Text size="footnote" tabular>{percent(c.cpu)}</Text></Box>}
          {c.isRunning && <Box width={8} justifyContent="flex-end"><Text dimColor size="footnote" tabular>{c.memory || '…'}</Text></Box>}
        </Box>
        {v.openBox === id && (
          <Box flexDirection="column" paddingLeft={5} paddingBottom="sm" rowGap="xs" width="100%">
            <Text size="footnote" dimColor={!c.isUnhealthy} color={c.isUnhealthy ? 'error' : undefined}>{statusText(c.status)}</Text>
            <Text dimColor mono size="caption" wrap="truncate-end">{c.image}</Text>
            {Restart(c)}
            {watched && <Text size="footnote">报错会自动修，代码在 {watched.project}</Text>}
            {!watched && (note === '正在检查…' ? Busy() : <Input key={`link-${id}`} placeholder="填代码目录，报错就自动修，例如 ~/code/shop" submitLabel="开启" onSubmit={text => { if (text.trim()) void act.link(m.host, c.name, text) }} />)}
            {note && note !== '正在检查…' && !watched && <Text size="footnote" color="warning">{note}</Text>}
            {v.advice && Said(v.advice)}
            {v.logs && Log(v.logs, { name: c.name, image: c.image, status: c.status })}
          </Box>
        )}
      </Box>
    )
  }

  // The one press that changes a server: five seconds in sight, and it can be taken back.
  const Restart = (c: Container) => {
    const job = v.restart
    const what = c.isRunning ? '重启' : '启动'
    if (!job) return <Box><Button key="restart" label={`${what}这个容器`} onPress={() => { void act.restart('later', !c.isRunning) }}>{`${c.isRunning ? AGAIN : PLAY} ${what}`}</Button></Box>
    if (job.state === 'waiting') {
      const left = Math.max(0, job.at - v.now)
      return (
        <Box columnGap="md" alignItems="center" width="100%">
          <Box flexDirection="column" rowGap="xs" flexGrow={1} width={0} minWidth={0}>
            {Svg ? [<Text size="footnote">马上{job.isStart ? '启动' : '重启'} {c.name}</Text>, <Svg source={countdownSvg(200, RESTART_MS / 1000, left / 1000)} alt="" />] : <Text size="footnote">5 秒后{job.isStart ? '启动' : '重启'} {c.name}</Text>}
          </Box>
          <Button key="restart-cancel" label="取消" onPress={() => { void act.restart('cancel', false) }} />
        </Box>
      )
    }
    if (job.state === 'doing') return <Box columnGap="sm" alignItems="center">{Busy()}<Text size="footnote" color="suggestion">正在{job.isStart ? '启动' : '重启'}…</Text></Box>
    return <Text size="footnote" color={job.state === 'done' ? 'success' : 'warning'}>{job.state === 'done' ? `✓ ${job.says}` : `${job.isStart ? '启动' : '重启'}没有成功：${job.says}`}</Text>
  }

  // The newest at the bottom, as a terminal has them; what went wrong in red.
  const Log = (l: Logs, box: Sent) => {
    const trouble = l.lines.filter(x => x.level)
    const lines = (l.onlyTrouble ? trouble : l.lines).slice(-l.shown)
    const hidden = (l.onlyTrouble ? trouble : l.lines).length - lines.length
    return (
      <Box flexDirection="column" width="100%" borderStyle="round" borderColor={EDGE} paddingX="sm" paddingY="xs" marginTop="xs">
        <Box columnGap="sm" alignItems="center" width="100%">
          <Box flexGrow={1} width={0} minWidth={0} columnGap="xs" alignItems="center">
            <Text size="caption" weight="semibold">日志</Text>
            {l.isLoading ? Busy() : <Text dimColor size="caption">最近 {l.lines.length} 行</Text>}
          </Box>
          {trouble.length > 0 && <Button key="logs-trouble" plain onPress={() => { void act.logs('trouble') }}><Text size="caption" color={l.onlyTrouble ? 'error' : undefined} dimColor={!l.onlyTrouble} weight={l.onlyTrouble ? 'semibold' : 'regular'}>只看报错 {trouble.length}</Text></Button>}
          {l.lines.length > 0 && !v.advice && <Button key="ask-offer" plain onPress={() => { void act.ask('offer', box) }}><Text size="caption" color="suggestion">问 Claude</Text></Button>}
          {Sign('logs-again', AGAIN, '重新读取日志', () => act.logs('again'))}
        </Box>
        {l.problem && <Text size="footnote" color="warning">{l.problem}</Text>}
        {hidden > 0 && <Button key="logs-more" plain dimColor onPress={() => { void act.logs('more') }}>↑ 再往前 {Math.min(40, hidden)} 行</Button>}
        {lines.length === 0 && !l.isLoading && !l.problem && <Text dimColor size="footnote">{l.onlyTrouble ? '没有报错' : '没有日志'}</Text>}
        {lines.map(x => (
          <Box columnGap="sm" width="100%" alignItems="flex-start">
            {x.at && <Text dimColor mono size="caption" tabular>{timeOf(x.at)}</Text>}
            <Box flexGrow={1} width={0} minWidth={0}><Text mono size="caption" color={x.level === 'error' ? 'error' : x.level === 'warn' ? 'warning' : undefined}>{x.text || ' '}</Text></Box>
          </Box>
        ))}
      </Box>
    )
  }

  // What goes to Claude is said before it goes; what came back stays here.
  const Said = (a: Advice) => {
    const color = { high: PAINT.no, medium: PAINT.warn, low: PAINT.ok }[a.urgency]
    const level = { high: '要尽快处理', medium: '需要留意', low: '不急' }[a.urgency]
    if (a.state === 'offered') return (
      <Box flexDirection="column" rowGap="xs" width="100%" borderStyle="round" borderColor={EDGE} paddingX="sm" paddingY="xs" marginTop="xs">
        <Text size="footnote">会把最近 {a.lines} 行日志和容器状态发给 Claude{a.hidden > 0 ? `，已遮掉 ${a.hidden} 处像密码、密钥、邮箱或 IP 的内容` : ''}。服务器名不发。</Text>
        <Box columnGap="sm" alignItems="center"><Button key="ask-send" label="发送" variant="primary" onPress={() => { void act.ask('send') }} /><Button key="ask-drop" label="取消" plain dimColor onPress={() => { void act.ask('drop') }} /></Box>
      </Box>
    )
    return (
      <Box flexDirection="column" rowGap="xs" width="100%" borderStyle="round" borderColor={EDGE} paddingX="sm" paddingY="xs" marginTop="xs">
        <Box columnGap="sm" alignItems="center" width="100%">
          {Svg && <Svg source={tileSvg('brain', 20)} width={20} height={20} alt="" />}
          <Box flexGrow={1} width={0} minWidth={0}><Text size="footnote" weight="semibold">Claude 的看法</Text></Box>
          {a.state === 'answered' && <Text size="caption" color={Svg ? color : a.urgency === 'high' ? 'error' : a.urgency === 'medium' ? 'warning' : 'success'}>● {level}</Text>}
          {Sign('ask-drop', '✕', '收起 Claude 的看法', () => act.ask('drop'))}
        </Box>
        {a.state === 'asking' && <Box columnGap="sm" alignItems="center">{Busy()}<Text dimColor size="footnote">正在看最近 {a.lines} 行日志…</Text></Box>}
        {a.state === 'failed' && <Box columnGap="sm" alignItems="center"><Text size="footnote" color="warning">{a.problem}</Text><Button key="ask-send" label="再问一次" plain onPress={() => { void act.ask('send') }} /></Box>}
        {a.state === 'answered' && [
          <Text>{a.cause}</Text>,
          ...a.steps.map((step, n) => <Box columnGap="xs" width="100%"><Text dimColor tabular>{n + 1}.</Text><Box flexGrow={1} width={0} minWidth={0}><Text size="footnote">{step}</Text></Box></Box>),
          <Text dimColor size="caption">{a.isSure ? '' : '没有把握，仅供参考。'}根据最近 {a.lines} 行日志，Claude 也会看错，动手前先确认。</Text>,
        ]}
      </Box>
    )
  }

  // What Docker keeps on the disk, and how much of it could go.
  const Docker = (host: string, s: Stats) => {
    const use = useOf(host)
    if (!use) return null
    const free = use.parts.reduce((n, p) => n + p.free, 0)
    const isMuch = free > s.diskTotal * 1024 * 0.05
    return (
      <Box flexDirection="column" width="100%">
        <Box columnGap="xs" alignItems="center" width="100%">
          {Svg && <Svg source={lineSvg('disk', 14, HUES.disk)} width={14} height={14} alt="" />}
          <Box flexGrow={1} width={0} minWidth={0}><Text dimColor size="caption">Docker 占 {gb(use.parts.reduce((n, p) => n + p.size, 0))}</Text></Box>
          {free >= 1e9 && <Text size="caption" color={isMuch ? 'warning' : undefined} dimColor={!isMuch}>可清理 {gb(free)}</Text>}
        </Box>
        <Box paddingLeft={Svg ? 2.5 : 0}><Text dimColor size="caption">{use.parts.filter(p => p.size >= 1e8).toSorted((a, b) => b.size - a.size).map(p => `${p.kind} ${gb(p.size)}`).join(' · ')}</Text></Box>
      </Box>
    )
  }

  const Card = (m: Machine) => {
    const s = m.isUp ? m.stats : null
    const open = isOpen(m)
    const on = s?.containers.filter(c => c.isRunning) ?? []
    const off = s?.containers.filter(c => !c.isRunning) ?? []
    const worry = worryOf(m)
    const advice = v.incidents.find(i => i.finding.kind === 'exit' && i.places.some(p => m.boxes.some(b => !b.isUp && p === `${m.host}/${b.name}`)))
    const [color, key] = colors(m)
    const isNew = isFresh(v, m.statsAt)
    const was = (trend: readonly number[]) => (isNew ? trend.at(-2) ?? 0 : null)
    return (
      <Box flexDirection="column" width="100%" borderStyle="round" borderColor={EDGE} paddingX="md" paddingY="sm" rowGap="sm">
        <Box columnGap="sm" alignItems="center" width="100%">
          {Svg ? <Svg source={dottedSvg('server', 34, !m.isUp, color, v.now)} width={34 + ROOM} height={34 + ROOM} alt={worry ? worry.says : m.state} /> : <Text color={key}>●</Text>}
          <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}>
            <Button key={`machine-${m.host}`} plain onPress={() => act.unfoldMachine(m.host)}><Text weight="semibold">{m.host}</Text> <Text dimColor>{open ? '▾' : '▸'}</Text></Button>
            <Box paddingLeft={Svg ? 0.75 : 0}><Text size="footnote" dimColor={!worry} color={worry ? 'error' : undefined}>{worry?.says ?? v.notes.get(m.host) ?? (s ? `${on.length} 个运行中` : m.isUp ? '读取中' : m.state)}</Text></Box>
          </Box>
          {!open && s && (Svg
            ? ([['cpu', s.cpu ?? 0, was(s.cpuTrend), `CPU ${percent(s.cpu)}，${s.cores} 核`], ['memory', s.memory, was(s.memoryTrend), `内存 ${percent(s.memory)}，${s.memoryText}`], ['disk', s.disk, null, [`磁盘 ${percent(s.disk)}，${s.diskText}`, m.forecast?.state === 'filling' ? sayForecast(m.forecast, v.now) : ''].filter(Boolean).join('，')]] as const).map(([line, now, before, says]) => (
              <Box hover={{ scope: `dial-${line}-${m.host}` }}>
                <Svg source={dialSvg(line, now, before, 28)} width={28} height={28} alt={says} />
                {Tip(`dial-${line}-${m.host}`, says, 'right', { top: -1.9 })}
              </Box>
            ))
            : <Text dimColor>CPU {percent(s.cpu)} 内存 {percent(s.memory)} 磁盘 {percent(s.disk)}</Text>)}
          {advice && <Button key={`advice-${m.host}`} label="看建议" onPress={() => act.open(advice.id)} />}
          {m.isLost && v.isLeader && Sign(`reconnect-${m.host}`, AGAIN, `重新连接 ${m.host}`, () => act.reconnect(m.host))}
          {Sign(`disconnect-${m.host}`, PAUSE, `先不看 ${m.host}`, () => act.disconnect(m.host))}
        </Box>
        {open && m.isUp && !s && Busy()}
        {open && s && Vitals(m, s, isNew)}
        {open && s && Docker(m.host, s)}
        {open && on.length > 0 && <Box flexDirection="column" width="100%">{Columns()}{on.map(c => Row(m, c))}</Box>}
        {open && off.length > 0 && <Button key={`stopped-${m.host}`} plain dimColor onPress={() => act.unfoldStopped(m.host)}>{v.openStopped.has(m.host) ? '▾' : '▸'} 已停止 {off.length}</Button>}
        {open && v.openStopped.has(m.host) && <Box flexDirection="column" width="100%">{off.slice(0, STOPPED_SHOWN).map(c => Row(m, c))}</Box>}
      </Box>
    )
  }

  // --- the page ---

  const Squares = () => {
    const projects = [...new Set(machines.flatMap(m => m.boxes.map(b => b.project)))].sort()
    const groups: [string, string, Machine[]][] = [...projects.map(p => [p, nameOf(p), machines.filter(m => m.boxes.some(b => b.project === p))] as [string, string, Machine[]]), ['', '只查看', machines.filter(m => m.boxes.length === 0)]]
    return [...worried.map(w => Card(w.machine)), ...groups.filter(([, , mine]) => mine.length > 0).flatMap(([id, name, mine]) => [
      <Box columnGap="md" alignItems="center" width="100%">
        <Button key={`project-${id}`} plain onPress={() => act.unfold(id)}>{v.openProjects.has(id) ? '▾' : '▸'} <Text weight="semibold">{name}</Text></Button>
        <Box flexGrow={1} width={0} minWidth={0}>{Svg ? <Svg source={cellsSvg(mine.map(m => colors(m)[0]), Math.max(8, Math.floor(columns / 4)))} alt={`${mine.length} 台服务器`} /> : <Text>{mine.map(m => <Text color={colors(m)[1]}>■</Text>)}</Text>}</Box>
        <Text dimColor size="footnote">{mine.length} 台</Text>
      </Box>,
      ...(v.openProjects.has(id) ? mine.filter(m => !worryOf(m)).map(Card) : []),
    ])]
  }

  const isFirst = machines.length === 0
  const Known = () => v.known.map(k => {
    const note = v.notes.get(k.name)
    const isBusy = note === '正在连接…'
    return (
      <Box columnGap="sm" alignItems="center" width="100%" paddingX={isFirst ? undefined : 'md'}>
        {Svg && <Svg source={tileSvg('server', 28, true)} width={28} height={28} alt="" />}
        <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}><Text dimColor={!isFirst}>{k.name}</Text>{note && !isBusy && <Text size="footnote" color="warning">{note}</Text>}</Box>
        {isBusy ? Busy() : isFirst ? <Button key={`connect-${k.name}`} label="连接" variant="primary" onPress={() => { void act.connect(k.name) }} /> : Sign(`connect-${k.name}`, PLAY, `连接 ${k.name}`, () => act.connect(k.name))}
      </Box>
    )
  })

  return [
    ...(machines.length > FEW ? Squares() : [...worried.map(w => w.machine), ...machines.filter(m => !worryOf(m))].map(Card)),
    v.known.length > 0 && Heading(isFirst ? '选一台服务器' : '其他服务器'),
    ...Known(),
    v.known.length > 0 && isFirst && <Text dimColor size="footnote">用你现有的 SSH 密钥，只看不改。以后自动连接。</Text>,
    isFirst && v.known.length === 0 && Begin(),
  ]
}
