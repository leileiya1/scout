// The servers page: what needs a look, every server with its measures, every container on it, and servers not connected yet.
import type { ElementTable, RenderElement } from 'claude-code'
import { barSvg, blocks, cellsSvg, chipSvg, countdownSvg, columnsSvg, dialSvg, dottedSvg, driveSvg, heat, HUES, lineSvg, PAINT, ROOM, spinnerSvg, tileOf, tileSvg, type Line } from './art'
import { KEEP, type Container, type Stats } from './metrics'
import type { Advice, Box as Sent } from './ask'
import { ICON_COLOR, makeIcons } from './icons'
import { INSET, LIT, ROW, SURFACE } from './look'
import { gb, sayForecast, useOf } from './disk'
import { timeOf, type Logs } from './logs'
import { CHECKS } from './probe'
import { RESTART_MS } from './restart'
import { isFresh, nameOf, statusText, worries, type Act, type Machine, type View } from './view'

type Ui = ElementTable
type Svg = ElementTable<'desktop'>['Svg']
type Child = RenderElement | RenderElement[] | string | false | null | undefined

// Above this many servers, squares by project come first and only the opened ones are listed.
const FEW = 12
const STOPPED_SHOWN = 60

// Its color, and the same for a terminal.
function paint(m: Machine, isWorried: boolean): [string, 'success' | 'error' | 'inactive'] {
  return isWorried ? [PAINT.no, 'error'] : m.isUp ? [PAINT.ok, 'success'] : ['#8e8e93', 'inactive']
}

export function drawFleet(ui: Ui, Svg: Svg | undefined, v: View, columns: number, act: Act, Begin: () => RenderElement): Child[] {
  const { Box, Text, Button, Input } = ui
  const { IconButton, Mark, Disclosure, Chip } = makeIcons(ui, Svg)
  const machines = v.machines.filter(m => v.project === '' || m.boxes.some(b => b.project === v.project))
  const worried = worries({ ...v, machines })
  const worryOf = (m: Machine) => worried.find(w => w.machine === m)
  const colors = (m: Machine) => paint(m, worryOf(m) !== undefined)
  const isOpen = (m: Machine) => v.openMachines.has(m.host) || (v.machines.length === 1 && !v.closedMachines.has(m.host))
  const percent = (n: number | null) => (n === null ? '…' : `${n < 10 ? n.toFixed(1) : Math.round(n)}%`)

  const Heading = (title: string, aside = '') => <Box justifyContent="space-between" marginTop="sm"><Text dimColor size="caption" weight="semibold">{title}</Text><Text dimColor size="caption">{aside}</Text></Box>
  const Busy = () => (Svg ? <Svg source={spinnerSvg(18, v.now)} width={18} height={18} alt="请稍等" /> : <Text dimColor>…</Text>)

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
    const kind = watched?.source?.kind
    const note = v.notes.get(id)
    const isBusy = note?.startsWith('正在') ?? false
    const hint = watched ? undefined : v.found.get(m.host)?.find(f => f.as === c.name)
    return (
      <Box flexDirection="column" width="100%" rowGap="xs">
        <Box columnGap="xs" alignItems="center" width="100%" {...ROW} hover={{ scope: `row-${id}`, backgroundColor: LIT }}>
          {Svg
            ? <Svg source={dottedSvg(kind ?? tileOf(c.name, c.image), 24, !c.isRunning, c.isUnhealthy ? PAINT.no : null, v.now)} width={24 + ROOM} height={24 + ROOM} alt="" />
            : <Text color={c.isUnhealthy ? 'error' : c.isRunning ? 'success' : 'inactive'}>●</Text>}
          <Box flexGrow={1} width={0} minWidth={0} alignItems="center" columnGap="xs">
            <Button key={`box-${id}`} plain onPress={() => act.box(id)}><Text dimColor={!c.isRunning}>{c.name}</Text></Button>
            {watched && (Svg ? <Svg source={lineSvg('tool', 14, PAINT.now)} width={14} height={14} alt="报错会自动修" /> : <Text color="suggestion">自动修</Text>)}
            {Svg && <Box display="none" hover={{ scope: `row-${id}`, display: 'flex' }} flexGrow={1} width={0} minWidth={0}><Text dimColor size="caption" wrap="truncate-end">{statusText(c.status)}</Text></Box>}
          </Box>
          {c.isRunning && !kind && Svg && <Svg source={barSvg(c.cpu ?? 0, isFresh(v, m.statsAt) ? c.was : null, 54, 6, HUES.cpu)} width={54} height={6} alt="" />}
          {kind && <Text dimColor size="caption">{kind === 'service' ? 'systemd 服务' : '日志文件'}</Text>}
          {c.isRunning && !kind && <Box width={6} justifyContent="flex-end"><Text size="footnote" tabular>{percent(c.cpu)}</Text></Box>}
          {c.isRunning && !kind && <Box width={8} justifyContent="flex-end"><Text dimColor size="footnote" tabular>{c.memory || '…'}</Text></Box>}
        </Box>
        {v.openBox === id && (
          <Box flexDirection="column" paddingLeft={5} paddingBottom="sm" rowGap="xs" width="100%">
            <Text size="footnote" dimColor={!c.isUnhealthy} color={c.isUnhealthy ? 'error' : undefined}>{kind ? c.status : statusText(c.status)}</Text>
            <Text dimColor mono size="caption" wrap="truncate-end">{c.image}</Text>
            {!kind && Restart(c)}
            {watched && <Text size="footnote">报错会自动修，代码在 {watched.project}</Text>}
            {watched && <Box columnGap="sm" alignItems="center"><Text dimColor size="footnote">小问题自动合并</Text><Button key={`auto-${watched.project}`} label={v.autoMerge.includes(watched.project) ? '自动合并已开，点一下关闭' : '自动合并已关，点一下打开'} plain onPress={() => { void act.auto(watched.project) }}><Text size="footnote" color={v.autoMerge.includes(watched.project) ? 'success' : undefined} dimColor={!v.autoMerge.includes(watched.project)}>{v.autoMerge.includes(watched.project) ? '开' : '关'}</Text></Button></Box>}
            {hint && !isBusy && <Box columnGap="sm" alignItems="center"><Text size="footnote">对应 GitHub 项目 {hint.slug}</Text><Button key={`adopt-${id}`} label="开启自动修" variant="primary" onPress={() => { void act.adopt(m.host, c.name) }} /></Box>}
            {!watched && (isBusy ? <Box columnGap="sm" alignItems="center">{Busy()}<Text dimColor size="footnote">{note}</Text></Box> : <Input key={`link-${id}`} placeholder={hint ? '或者填别的代码目录' : '填代码目录，报错就自动修，例如 ~/code/shop'} submitLabel="开启" onSubmit={text => { if (text.trim()) void act.link(m.host, c.name, text) }} />)}
            {note && !isBusy && !watched && <Text size="footnote" color="warning">{note}</Text>}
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
    if (!job) return <Box><Button key="restart" label={`${what}这个容器`} onPress={() => { void act.restart('later', !c.isRunning) }}>{what}</Button></Box>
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
    return <Box columnGap="xs" alignItems="center">{Mark(job.state === 'done' ? 'check' : 'alert', job.state === 'done' ? ICON_COLOR.ok : ICON_COLOR.warn)}<Text size="footnote" color={job.state === 'done' ? 'success' : 'warning'}>{job.state === 'done' ? job.says : `${job.isStart ? '启动' : '重启'}没有成功：${job.says}`}</Text></Box>
  }

  // The newest at the bottom, as a terminal has them; what went wrong in red.
  const Log = (l: Logs, box: Sent) => {
    const trouble = l.lines.filter(x => x.level)
    const lines = (l.onlyTrouble ? trouble : l.lines).slice(-l.shown)
    const hidden = (l.onlyTrouble ? trouble : l.lines).length - lines.length
    return (
      <Box flexDirection="column" width="100%" {...INSET} paddingX="sm" paddingY="xs" marginTop="xs">
        <Box columnGap="sm" alignItems="center" width="100%">
          <Box flexGrow={1} width={0} minWidth={0} columnGap="xs" alignItems="center">
            <Text size="caption" weight="semibold">日志</Text>
            {l.isLoading ? Busy() : <Text dimColor size="caption">最近 {l.lines.length} 行</Text>}
          </Box>
          {trouble.length > 0 && <Button key="logs-trouble" plain onPress={() => { void act.logs('trouble') }}><Text size="caption" color={l.onlyTrouble ? 'error' : undefined} dimColor={!l.onlyTrouble} weight={l.onlyTrouble ? 'semibold' : 'regular'}>只看报错 {trouble.length}</Text></Button>}
          {l.lines.length > 0 && !v.advice && <Button key="ask-offer" plain onPress={() => { void act.ask('offer', box) }}><Text size="caption" color="suggestion">问 Claude</Text></Button>}
          {IconButton('logs-again', 'refresh', '重新读取日志', () => act.logs('again'))}
        </Box>
        {l.problem && <Text size="footnote" color="warning">{l.problem}</Text>}
        {hidden > 0 && <Button key="logs-more" plain dimColor onPress={() => { void act.logs('more') }}>再往前 {Math.min(40, hidden)} 行</Button>}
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
      <Box flexDirection="column" rowGap="xs" width="100%" {...INSET} paddingX="sm" paddingY="xs" marginTop="xs">
        <Text size="footnote">会把最近 {a.lines} 行日志和容器状态发给 Claude{a.hidden > 0 ? `，已遮掉 ${a.hidden} 处像密码、密钥、邮箱或 IP 的内容` : ''}。服务器名不发。</Text>
        {Disclosure('fold-ask-preview', v.folds.has('ask-preview'), '看看要发的内容', () => act.fold('ask-preview'), true)}
        {v.folds.has('ask-preview') && (
          <Box flexDirection="column" width="100%" paddingX="xs">
            {a.sent.split('\n').map(line => <Text mono size="caption">{line.split(/(\[已遮掉\]|\[IP\]|\[邮箱\])/).map((part, n) => (n % 2 ? <Text color="warning" weight="semibold">{part}</Text> : part)) || ' '}</Text>)}
          </Box>
        )}
        <Box columnGap="sm" alignItems="center"><Button key="ask-send" label="发送" variant="primary" onPress={() => { void act.ask('send') }} /><Button key="ask-drop" label="取消" plain dimColor onPress={() => { void act.ask('drop') }} /></Box>
      </Box>
    )
    return (
      <Box flexDirection="column" rowGap="xs" width="100%" {...INSET} paddingX="sm" paddingY="xs" marginTop="xs">
        <Box columnGap="sm" alignItems="center" width="100%">
          {Svg && <Svg source={tileSvg('brain', 20)} width={20} height={20} alt="" />}
          <Box flexGrow={1} width={0} minWidth={0}><Text size="footnote" weight="semibold">Claude 的看法</Text></Box>
          {a.state === 'answered' && (Svg ? Chip(level, color) : <Text size="caption" color={a.urgency === 'high' ? 'error' : a.urgency === 'medium' ? 'warning' : 'success'}>● {level}</Text>)}
          {IconButton('ask-drop', 'close', '收起 Claude 的看法', () => act.ask('drop'))}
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

  // A question for the whole server: Claude picks from fixed read-only checks; each step waits for a press.
  const Ask = (m: Machine) => {
    const p = v.probes.get(m.host)
    const key = (what: string) => `probe-${what}-${m.host}`
    const Head = (says: string, aside?: RenderElement | false) => (
      <Box columnGap="sm" alignItems="center" width="100%">
        {Svg && <Svg source={tileSvg('brain', 20)} width={20} height={20} alt="" />}
        <Box flexGrow={1} width={0} minWidth={0}><Text size="footnote" weight="semibold">{says}</Text></Box>
        {aside}
      </Box>
    )
    const drop = (label = '取消') => <Button key={key('drop')} label={label} plain dimColor onPress={() => { void act.probe(m.host, 'drop') }} />
    const waiting = (says: string) => <Box columnGap="sm" alignItems="center">{Busy()}<Text dimColor size="footnote">{says}</Text></Box>
    const body = !p
      ? [
        <Input key={key('ask')} placeholder="问问这台服务器，比如：最近为什么变慢？" submitLabel="问" onSubmit={text => { if (text.trim()) void act.probe(m.host, 'ask', text) }} />,
        <Text dimColor size="caption">Claude 只能从 {Object.keys(CHECKS).length} 项固定的只读检查里挑，不会执行别的命令。服务器名不发</Text>,
      ]
      : [
        <Text size="footnote">“{p.question}”</Text>,
        p.state === 'planning' && waiting('Claude 在挑要看哪几项…'),
        p.state === 'planned' && [
          <Text size="footnote">Claude 想看这几项，都是只读的：{p.checks.map(id => CHECKS[id]!.says).join('、')}</Text>,
          p.why && <Text dimColor size="caption">{p.why}</Text>,
          <Box columnGap="sm" alignItems="center"><Button key={key('run')} label="运行这几项" variant="primary" onPress={() => { void act.probe(m.host, 'run') }} />{drop()}</Box>,
        ],
        p.state === 'running' && waiting('正在服务器上运行…'),
        (p.state === 'ran' || p.state === 'asking' || (p.state === 'failed' && p.outputs.length > 0)) && p.outputs.map(o => {
          const fold = `probe-${m.host}-${o.id}`
          return [
            Disclosure(`fold-${fold}`, v.folds.has(fold), `${o.says} · ${o.text.split('\n').length} 行`, () => act.fold(fold), true),
            v.folds.has(fold) && <Box flexDirection="column" width="100%" paddingX="xs">{o.text.split('\n').slice(-60).map(line => <Text mono size="caption">{line.split(/(\[已遮掉\]|\[IP\]|\[邮箱\])/).map((part, n) => (n % 2 ? <Text color="warning" weight="semibold">{part}</Text> : part))}</Text>)}</Box>,
          ]
        }),
        p.state === 'ran' && [
          <Text size="footnote">会把你的问题、整机数字和这些结果发给 Claude{p.hidden > 0 ? `，已遮掉 ${p.hidden} 处像密码、密钥、邮箱或 IP 的内容` : ''}。服务器名不发。</Text>,
          <Box columnGap="sm" alignItems="center"><Button key={key('send')} label="发送" variant="primary" onPress={() => { void act.probe(m.host, 'send') }} />{drop()}</Box>,
        ],
        p.state === 'asking' && waiting('Claude 正在看…'),
        p.state === 'failed' && <Box columnGap="sm" alignItems="center"><Text size="footnote" color="warning">{p.problem}</Text>{p.outputs.length > 0 && <Button key={key('send')} label="再发一次" plain onPress={() => { void act.probe(m.host, 'send') }} />}{drop(p.outputs.length > 0 ? '取消' : '换个问法')}</Box>,
        p.state === 'answered' && p.answer && [
          <Text>{p.answer.cause}</Text>,
          ...p.answer.steps.map((step, n) => <Box columnGap="xs" width="100%"><Text dimColor tabular>{n + 1}.</Text><Box flexGrow={1} width={0} minWidth={0}><Text size="footnote">{step}</Text></Box></Box>),
          <Text dimColor size="caption">{p.answer.isSure ? '' : '没有把握，仅供参考。'}根据 {p.outputs.length} 项检查，Claude 也会看错，动手前先确认。</Text>,
        ],
      ]
    const level = p?.answer ? { high: ['要尽快处理', PAINT.no], medium: ['需要留意', PAINT.warn], low: ['不急', PAINT.ok] }[p.answer.urgency] : null
    return (
      <Box flexDirection="column" rowGap="xs" width="100%" {...INSET} paddingX="sm" paddingY="xs">
        {Head(p?.state === 'answered' ? 'Claude 的看法' : '问问这台服务器', <Box columnGap="sm" alignItems="center">{level && (Svg ? Chip(level[0]!, level[1]!) : <Text size="caption">{level[0]}</Text>)}{p?.state === 'answered' && IconButton(key('close'), 'close', '收起，再问一个', () => act.probe(m.host, 'drop'))}</Box>)}
        {body}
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

  // What runs there and was built from a GitHub project: one press and its errors are fixed too.
  const Found = (m: Machine) => {
    const items = v.found.get(m.host) ?? []
    if (items.length === 0) return null
    const noteOf = (as: string) => v.notes.get(`${m.host}/${as}`)
    const short = (folder: string) => folder.replace(/^\/(Users|home)\/[^/]+/, '~')
    return (
      <Box flexDirection="column" width="100%" {...INSET} paddingX="sm" paddingY="xs" rowGap="xs">
        <Box columnGap="sm" alignItems="center" width="100%">
          {Svg && <Svg source={lineSvg('tool', 16, PAINT.now)} width={16} height={16} alt="" />}
          <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}>
            <Text size="footnote" weight="semibold">{`发现 ${items.length} 个能对上 GitHub 项目`}</Text>
            <Text dimColor size="caption">开启后，它们报错就让 Claude 自动修</Text>
          </Box>
          {items.length > 1 && items.some(f => !noteOf(f.as)?.startsWith('正在')) && <Button key={`adopt-${m.host}-all`} label="全部开启" onPress={() => { void act.adopt(m.host, '*') }} />}
        </Box>
        {items.map(f => {
          const note = noteOf(f.as)
          const isBusy = note?.startsWith('正在')
          return (
            <Box columnGap="sm" alignItems="center" width="100%" {...ROW}>
              {Svg && <Svg source={tileSvg(f.kind === 'service' ? 'service' : tileOf(f.as, f.slug), 22)} width={22} height={22} alt="" />}
              <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}>
                <Text size="footnote">{f.as} <Text dimColor>· {f.slug}</Text></Text>
                <Text size="caption" dimColor={!note || isBusy} color={note && !isBusy ? 'warning' : undefined} wrap="truncate-end">{isBusy ? note : note ?? (f.folder ? `本机代码在 ${short(f.folder)}` : '本机还没有这个项目，开启时会先下载')}</Text>
              </Box>
              {isBusy ? Busy() : <Button key={`adopt-${m.host}/${f.as}`} label="开启" onPress={() => { void act.adopt(m.host, f.as) }} />}
            </Box>
          )
        })}
      </Box>
    )
  }

  const Card = (m: Machine) => {
    const s = m.isUp ? m.stats : null
    const open = isOpen(m)
    const on = s?.containers.filter(c => c.isRunning) ?? []
    // What is watched and is no container: a service, a log file. Shown from what its connection says.
    const others: Container[] = m.boxes.filter(b => b.source).map(b => ({ name: b.name, image: b.source!.ref, isRunning: b.isUp, isUnhealthy: false, status: b.state, id: '', cpu: null, was: 0, memory: '' }))
    const off = s?.containers.filter(c => !c.isRunning) ?? []
    const worry = worryOf(m)
    const advice = v.incidents.find(i => i.finding.kind === 'exit' && i.places.some(p => m.boxes.some(b => !b.isUp && p === `${m.host}/${b.name}`)))
    const [color, key] = colors(m)
    const isNew = isFresh(v, m.statsAt)
    const was = (trend: readonly number[]) => (isNew ? trend.at(-2) ?? 0 : null)
    return (
      <Box flexDirection="column" width="100%" {...SURFACE} paddingX="md" paddingY="sm" rowGap="sm">
        <Box columnGap="md" alignItems="center" width="100%">
          {Svg ? <Svg source={dottedSvg('server', 34, !m.isUp, color, v.now)} width={34 + ROOM} height={34 + ROOM} alt={worry ? worry.says : m.state} /> : <Text color={key}>●</Text>}
          <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}>
            <Box columnGap="xs" alignItems="center"><Button key={`machine-${m.host}`} plain onPress={() => act.unfoldMachine(m.host)}><Text weight="semibold">{m.host}</Text></Button>{IconButton(`machine-${m.host}-icon`, open ? 'down' : 'right', open ? '收起' : '展开', () => act.unfoldMachine(m.host))}</Box>
            <Box paddingLeft={Svg ? 0.75 : 0}>{worry && Svg ? Chip(worry.says, ICON_COLOR.no) : <Text size="footnote" dimColor={!worry} color={worry ? 'error' : undefined}>{worry?.says ?? v.notes.get(m.host) ?? (s ? (s.containers.length === 0 ? '没有容器，只看整机' : `${on.length} 个运行中`) : m.isUp ? '读取中' : m.state)}</Text>}</Box>
          </Box>
          {/* The dials and the buttons keep together, apart from the name. */}
          <Box columnGap="sm" alignItems="center" flexShrink={0}>
          {!open && s && (Svg
            ? ([['cpu', s.cpu ?? 0, was(s.cpuTrend), `CPU ${percent(s.cpu)}，${s.cores} 核`], ['memory', s.memory, was(s.memoryTrend), `内存 ${percent(s.memory)}，${s.memoryText}`], ['disk', s.disk, null, [`磁盘 ${percent(s.disk)}，${s.diskText}`, m.forecast?.state === 'filling' ? sayForecast(m.forecast, v.now) : ''].filter(Boolean).join('，')]] as const).map(([line, now, before, says]) => (
              <Box hover={{ scope: `dial-${line}-${m.host}` }}>
                <Svg source={dialSvg(line, now, before, 28)} width={28} height={28} alt={says} />
                {Tip(`dial-${line}-${m.host}`, says, 'right', { top: -1.9 })}
              </Box>
            ))
            : <Text dimColor>CPU {percent(s.cpu)} 内存 {percent(s.memory)} 磁盘 {percent(s.disk)}</Text>)}
          {advice && <Button key={`advice-${m.host}`} label="看建议" onPress={() => act.open(advice.id)} />}
          {m.isLost && v.isLeader && IconButton(`reconnect-${m.host}`, 'refresh', `重新连接 ${m.host}`, () => act.reconnect(m.host))}
          {IconButton(`disconnect-${m.host}`, 'pause', `先不看 ${m.host}`, () => act.disconnect(m.host))}
          </Box>
        </Box>
        {open && m.isUp && !s && Busy()}
        {open && s && Vitals(m, s, isNew)}
        {open && s && Docker(m.host, s)}
        {open && Found(m)}
        {open && on.length > 0 && <Box flexDirection="column" width="100%">{Columns()}{on.map(c => Row(m, c))}</Box>}
        {open && others.length > 0 && <Box flexDirection="column" width="100%"><Text dimColor size="caption" weight="semibold">服务和日志文件</Text>{others.map(c => Row(m, c))}</Box>}
        {open && off.length > 0 && Disclosure(`stopped-${m.host}`, v.openStopped.has(m.host), `已停止 ${off.length}`, () => act.unfoldStopped(m.host), true)}
        {open && v.openStopped.has(m.host) && <Box flexDirection="column" width="100%">{off.slice(0, STOPPED_SHOWN).map(c => Row(m, c))}</Box>}
        {open && m.isUp && Ask(m)}
      </Box>
    )
  }

  // --- the page ---

  // Where there is room, folded servers two to a row; an opened one has the whole width.
  const grid = (all: Machine[]) => {
    if (columns < 100) return all.map(Card)
    const rows: RenderElement[] = []
    let pair: Machine[] = []
    const flush = () => {
      if (pair.length > 0) rows.push(<Box columnGap="md" width="100%" alignItems="flex-start">{pair.map(m => <Box flexGrow={1} width={0} minWidth={0}>{Card(m)}</Box>)}{pair.length === 1 && <Box flexGrow={1} width={0} />}</Box>)
      pair = []
    }
    for (const m of all) {
      if (isOpen(m)) {
        flush()
        rows.push(Card(m))
      } else if (pair.push(m) === 2) flush()
    }
    flush()
    return rows
  }

  const Squares = () => {
    const projects = [...new Set(machines.flatMap(m => m.boxes.map(b => b.project)))].sort()
    const groups: [string, string, Machine[]][] = [...projects.map(p => [p, nameOf(p), machines.filter(m => m.boxes.some(b => b.project === p))] as [string, string, Machine[]]), ['', '只查看', machines.filter(m => m.boxes.length === 0)]]
    return [...worried.map(w => Card(w.machine)), ...groups.filter(([, , mine]) => mine.length > 0).flatMap(([id, name, mine]) => [
      <Box columnGap="md" alignItems="center" width="100%">
        {Disclosure(`project-${id}`, v.openProjects.has(id), <Text weight="semibold">{name}</Text>, () => act.unfold(id))}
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
      <Box key={`known-${k.name}`} columnGap="sm" alignItems="center" width="100%" {...ROW} paddingX={isFirst ? 'xs' : 'md'} hover={{ backgroundColor: LIT }}>
        {Svg && <Svg source={tileSvg('server', 28, true)} width={28} height={28} alt="" />}
        <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}><Text dimColor={!isFirst}>{k.name}</Text>{note && !isBusy && <Text size="footnote" color="warning">{note}</Text>}</Box>
        {isBusy ? Busy() : isFirst ? <Button key={`connect-${k.name}`} label="连接" variant="primary" onPress={() => { void act.connect(k.name) }} /> : IconButton(`connect-${k.name}`, 'play', `连接 ${k.name}`, () => act.connect(k.name), ICON_COLOR.now)}
      </Box>
    )
  })

  return [
    ...(machines.length > FEW ? Squares() : grid([...worried.map(w => w.machine), ...machines.filter(m => !worryOf(m))])),
    v.known.length > 0 && Heading(isFirst ? '选一台服务器' : '其他服务器'),
    ...Known(),
    v.known.length > 0 && isFirst && <Text dimColor size="footnote">用你现有的 SSH 密钥，只看不改。以后自动连接。</Text>,
    isFirst && v.known.length === 0 && Begin(),
  ]
}
