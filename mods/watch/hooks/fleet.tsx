// The servers page: what needs a look, every server with its measures, every container on it, and servers not connected yet.
// 台数多时整页换成 roster.tsx 的列表；这里的单台卡片同时用作列表里的详情。
import type { ElementTable, RenderElement } from 'claude-code'
import { barSvg, blocks, chipSvg, countdownSvg, columnsSvg, dialSvg, dottedSvg, driveSvg, heat, HUES, lineSvg, PAINT, ROOM, spinnerSvg, tileOf, tileSvg, type Line } from './art'
import { KEEP, SAMPLE_SECONDS, type Container, type Stats } from './metrics'
import type { Advice, Box as Sent } from './ask'
import { ICON_COLOR, makeIcons } from './icons'
import { INSET, LIT, ROW, SURFACE } from './look'
import { gb, sayForecast, useOf } from './disk'
import { timeOf, type Logs } from './logs'
import { CHECKS } from './probe'
import { RESTART_MS } from './restart'
import { sayMaintenance, statusText, worries, type Act, type Machine, type View } from './view'
import { isBusy as isBusyNote, t as tr } from './i18n'
import { drawRoster, MANY } from './roster'
import { sayHosts, spreads, type Spread } from './versions'
import { makeHealth } from './healthview'
import { makeCerts } from './certview'
import { makeHistory } from './historyview'
import { makeSearch } from './searchview'
import { makeRank } from './rankview'
import { makeStrips } from './strips'

type Ui = ElementTable
type Svg = ElementTable<'desktop'>['Svg']
type Child = RenderElement | RenderElement[] | string | false | null | undefined

const STOPPED_SHOWN = 60

// Its color, and the same for a terminal.
function paint(m: Machine, isWorried: boolean): [string, 'success' | 'error' | 'inactive'] {
  return isWorried ? [PAINT.no, 'error'] : m.isUp ? [PAINT.ok, 'success'] : ['#8e8e93', 'inactive']
}

/**
 * 服务器页的部件：按给定宽度（列数）画单台服务器的卡片等。
 *
 * 宽度是参数而不是整页宽度，因为列表视图把详情放在右侧一栏，那里的卡片要按那一栏的宽度画图。
 */
export function makeFleet(ui: Ui, Svg: Svg | undefined, v: View, columns: number, act: Act) {
  const { Box, Text, Button, Input } = ui
  const { IconButton, Mark, Disclosure, Chip } = makeIcons(ui, Svg)
  const Strips = Svg && makeStrips(ui, Svg)
  const Health = makeHealth(ui, Svg, v, act)
  const Certs = makeCerts(ui, Svg, v, act)
  const History = makeHistory(ui, Svg, v, columns, act)
  const machines = v.machines.filter(m => v.project === '' || m.boxes.some(b => b.project === v.project))
  const worried = worries({ ...v, machines })
  const worryOf = (m: Machine) => worried.find(w => w.machine === m)
  const colors = (m: Machine) => paint(m, worryOf(m) !== undefined)
  const isOpen = (m: Machine) => v.openMachines.has(m.host) || (v.machines.length === 1 && !v.closedMachines.has(m.host))
  const percent = (n: number | null) => (n === null ? '…' : `${n < 10 ? n.toFixed(1) : Math.round(n)}%`)

  const Heading = (title: string, aside = '') => <Box justifyContent="space-between" marginTop="sm"><Text dimColor size="caption" weight="semibold">{title}</Text><Text dimColor size="caption">{aside}</Text></Box>
  const Busy = () => (Svg ? <Svg source={spinnerSvg(18)} width={18} height={18} alt={tr('请稍等', 'Please wait')} /> : <Text dimColor>…</Text>)

  // Words for what the pointer is on, beside it and clear of everything else. A width of its own: in the room of what it
  // belongs to each character would stand on a line.
  const Tip = (scope: string, says: string, side: 'left' | 'right', place: { top: number } | { bottom: number }) => Svg && (
    <Box position="absolute" {...place} {...{ [side]: 0 }} width={25} justifyContent="center" display="none" hover={{ scope, display: 'flex' }} borderStyle="round" borderColor="#3a3a3c" backgroundColor="#3a3a3c" paddingX="xs">
      <Text color="#f5f5f7" size="caption" tabular wrap="truncate-end">{says}</Text>
    </Box>
  )
  // CPU 小柱子上每根的气泡：“12% · 45 秒前”。柱子从右往左是越来越早的采样，15 秒一根。
  const ago = (seconds: number) => (seconds === 0 ? tr('刚刚', 'now') : seconds < 60 ? tr(`${seconds} 秒前`, `${seconds} s ago`) : tr(`${Math.floor(seconds / 60)} 分钟前`, `${Math.floor(seconds / 60)} min ago`))
  const columnTips = (trend: readonly number[]) => {
    const shown = trend.slice(-KEEP)
    return Array.from({ length: KEEP }, (_, n) => {
      const at = n - (KEEP - shown.length)
      return at < 0 ? null : [`${percent(shown[at]!)} · ${ago((shown.length - 1 - at) * SAMPLE_SECONDS)}`]
    })
  }
  const recent = (trend: readonly number[]) => tr(`最近最高 ${percent(Math.max(0, ...trend))}，平均 ${percent(trend.reduce((a, b) => a + b, 0) / Math.max(1, trend.length))}`, `lately at most ${percent(Math.max(0, ...trend))}, on average ${percent(trend.reduce((a, b) => a + b, 0) / Math.max(1, trend.length))}`)

  // --- a server's measures: three alike, so they line up whatever they show ---

  const Vital = (line: keyof typeof HUES, label: string, value: number | null, trend: readonly number[], detail: string, scope: string, tip: string, more?: { says: string; color?: 'warning' | 'error' }) => {
    const [width, height] = [Math.max(90, Math.floor(((columns - 12) / 3) * 7)), 34]
    const color = value !== null && value >= 75 ? heat(value) : HUES[line]
    const draw = { cpu: () => columnsSvg(trend, KEEP, width, height, color), memory: () => chipSvg(value ?? 0, width, height, color), disk: () => driveSvg(value ?? 0, width, height, color) }
    return (
      <Box flexDirection="column" flexGrow={1} width={0} minWidth={0} rowGap="xs" hover={{ scope }}>
        {Tip(scope, tip, line === 'disk' ? 'right' : 'left', { bottom: -1.3 })}
        <Box columnGap="xs" alignItems="center" width="100%">
          {Svg && <Svg source={lineSvg(line, 16, color)} width={16} height={16} alt="" />}
          <Box flexGrow={1} width={0} minWidth={0}><Text dimColor size="footnote">{label}</Text></Box>
          <Text weight="semibold" tabular color={value !== null && value >= 90 ? 'error' : value !== null && value >= 75 ? 'warning' : undefined}>{percent(value)}</Text>
        </Box>
        {Svg && Strips && line === 'cpu'
          // 宽度取 KEEP 的整数倍，每根柱子正好一条悬停区。
          ? Strips({ scopeOf: n => `${scope}-${n}`, source: columnsSvg(trend, KEEP, Math.floor(width / KEEP) * KEEP, height, color), width: Math.floor(width / KEEP) * KEEP, height, tips: columnTips(trend), place: { top: -1.9 }, side: 'left', tipWidth: 14, alt: `${label} ${percent(value)}` })
          : Svg
            ? <Svg source={draw[line]()} width={width} height={height} alt={`${label} ${percent(value)}`} />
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
  const Vitals = (m: Machine, s: Stats) => (
    <Box columnGap="md" width="100%" alignItems="flex-start">
      {Vital('cpu', 'CPU', s.cpu, s.cpuTrend, tr(`${s.cores} 核`, `${s.cores} cores`), `cpu-${m.host}`, recent(s.cpuTrend))}
      {Vital('memory', tr('内存', 'Memory'), s.memory, s.memoryTrend, s.memoryText, `memory-${m.host}`, tr(`还剩 ${s.memoryLeft}`, `${s.memoryLeft} free`))}
      {Vital('disk', tr('磁盘', 'Disk'), s.disk, [s.disk], s.diskText, `disk-${m.host}`, tr(`还剩 ${s.diskLeft}`, `${s.diskLeft} free`), ahead(m))}
    </Box>
  )

  // --- its containers: one line each, the rest on a press ---

  const Columns = () => {
    const over = (line: Line, label: string, width: number) => <Box width={width} justifyContent="flex-end">{Svg ? <Svg source={lineSvg(line, 14)} width={14} height={14} alt={label} /> : <Text dimColor>{label}</Text>}</Box>
    // 和容器行同样的间距和左右留白，图标才正好落在数字的右端上方。
    return <Box columnGap="xs" width="100%" justifyContent="flex-end" {...ROW}>{over('cpu', 'CPU', 6)}{over('memory', tr('内存', 'Memory'), 8)}</Box>
  }
  const Row = (m: Machine, c: Container) => {
    const id = `${m.host}/${c.name}`
    const watched = m.boxes.find(b => b.name === c.name)
    const kind = watched?.source?.kind
    const note = v.notes.get(id)
    const isBusy = isBusyNote(note)
    const hint = watched ? undefined : v.found.get(m.host)?.find(f => f.as === c.name)
    return (
      <Box flexDirection="column" width="100%" rowGap="xs">
        <Box columnGap="xs" alignItems="center" width="100%" {...ROW} hover={{ scope: `row-${id}`, backgroundColor: LIT }}>
          {Svg
            ? <Svg source={dottedSvg(kind ?? tileOf(c.name, c.image), 24, !c.isRunning, c.isUnhealthy ? PAINT.no : null)} width={24 + ROOM} height={24 + ROOM} alt="" />
            : <Text color={c.isUnhealthy ? 'error' : c.isRunning ? 'success' : 'inactive'}>●</Text>}
          <Box flexGrow={1} width={0} minWidth={0} alignItems="center" columnGap="xs">
            <Button key={`box-${id}`} plain onPress={() => act.box(id)}><Text dimColor={!c.isRunning}>{c.name}</Text></Button>
            {watched && (Svg ? <Svg source={lineSvg('tool', 14, PAINT.now)} width={14} height={14} alt={tr('报错会自动修', 'Its errors are fixed')} /> : <Text color="suggestion">{tr('自动修', 'auto-fix')}</Text>)}
            {Svg && <Box display="none" hover={{ scope: `row-${id}`, display: 'flex' }} flexGrow={1} width={0} minWidth={0}><Text dimColor size="caption" wrap="truncate-end">{statusText(c.status)}</Text></Box>}
          </Box>
          {c.isRunning && !kind && Svg && <Svg source={barSvg(c.cpu ?? 0, c.was, 54, 6, HUES.cpu)} width={54} height={6} alt="" />}
          {kind && <Text dimColor size="caption">{kind === 'service' ? tr('systemd 服务', 'systemd service') : tr('日志文件', 'log file')}</Text>}
          {c.isRunning && !kind && <Box width={6} justifyContent="flex-end"><Text size="footnote" tabular>{percent(c.cpu)}</Text></Box>}
          {c.isRunning && !kind && <Box width={8} justifyContent="flex-end"><Text dimColor size="footnote" tabular>{c.memory || '…'}</Text></Box>}
        </Box>
        {v.openBox === id && (
          <Box flexDirection="column" paddingLeft={5} paddingBottom="sm" rowGap="xs" width="100%">
            <Text size="footnote" dimColor={!c.isUnhealthy} color={c.isUnhealthy ? 'error' : undefined}>{kind ? c.status : statusText(c.status)}</Text>
            <Text dimColor mono size="caption" wrap="truncate-end">{c.image}</Text>
            {!kind && Restart(c)}
            {watched && <Text size="footnote">{tr(`报错会自动修，代码在 ${watched.project}`, `Errors are fixed; code in ${watched.project}`)}</Text>}
            {watched && <Box columnGap="sm" alignItems="center"><Text dimColor size="footnote">{tr('小问题自动合并', 'Auto-merge small fixes')}</Text><Button key={`auto-${watched.project}`} label={v.autoMerge.includes(watched.project) ? tr('自动合并已开，点一下关闭', 'Auto-merge is on; press to turn it off') : tr('自动合并已关，点一下打开', 'Auto-merge is off; press to turn it on')} plain onPress={() => { void act.auto(watched.project) }}><Text size="footnote" color={v.autoMerge.includes(watched.project) ? 'success' : undefined} dimColor={!v.autoMerge.includes(watched.project)}>{v.autoMerge.includes(watched.project) ? tr('开', 'On') : tr('关', 'Off')}</Text></Button></Box>}
            {hint && !isBusy && <Box columnGap="sm" alignItems="center"><Text size="footnote">{tr(`对应 GitHub 项目 ${hint.slug}`, `Built from ${hint.slug} on GitHub`)}</Text><Button key={`adopt-${id}`} label={tr('开启自动修', 'Turn on auto-fix')} variant="primary" onPress={() => { void act.adopt(m.host, c.name) }} /></Box>}
            {!watched && (isBusy ? <Box columnGap="sm" alignItems="center">{Busy()}<Text dimColor size="footnote">{note}</Text></Box> : <Input key={`link-${id}`} placeholder={hint ? tr('或者填别的代码目录', 'Or type another code folder') : tr('填代码目录，报错就自动修，例如 ~/code/shop', 'Its code folder, to fix its errors, e.g. ~/code/shop')} submitLabel={tr('开启', 'Turn on')} onSubmit={text => { if (text.trim()) void act.link(m.host, c.name, text) }} />)}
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
    const what = c.isRunning ? tr('重启', 'Restart') : tr('启动', 'Start')
    if (!job) return <Box><Button key="restart" label={c.isRunning ? tr('重启这个容器', 'Restart this container') : tr('启动这个容器', 'Start this container')} onPress={() => { void act.restart('later', !c.isRunning) }}>{what}</Button></Box>
    if (job.state === 'waiting') {
      const left = Math.max(0, job.at - v.now)
      return (
        <Box columnGap="md" alignItems="center" width="100%">
          <Box flexDirection="column" rowGap="xs" flexGrow={1} width={0} minWidth={0}>
            {Svg ? [<Text size="footnote">{job.isStart ? tr(`马上启动 ${c.name}`, `Starting ${c.name} in a moment`) : tr(`马上重启 ${c.name}`, `Restarting ${c.name} in a moment`)}</Text>, <Svg source={countdownSvg(200, RESTART_MS / 1000, left / 1000)} width={200} height={6} alt="" />] : <Text size="footnote">{job.isStart ? tr(`5 秒后启动 ${c.name}`, `Starting ${c.name} in 5 seconds`) : tr(`5 秒后重启 ${c.name}`, `Restarting ${c.name} in 5 seconds`)}</Text>}
          </Box>
          <Button key="restart-cancel" label={tr('取消', 'Cancel')} onPress={() => { void act.restart('cancel', false) }} />
        </Box>
      )
    }
    if (job.state === 'doing') return <Box columnGap="sm" alignItems="center">{Busy()}<Text size="footnote" color="suggestion">{job.isStart ? tr('正在启动…', 'Starting…') : tr('正在重启…', 'Restarting…')}</Text></Box>
    return <Box columnGap="xs" alignItems="center">{Mark(job.state === 'done' ? 'check' : 'alert', job.state === 'done' ? ICON_COLOR.ok : ICON_COLOR.warn)}<Text size="footnote" color={job.state === 'done' ? 'success' : 'warning'}>{job.state === 'done' ? job.says : job.isStart ? tr(`启动没有成功：${job.says}`, `Starting did not work: ${job.says}`) : tr(`重启没有成功：${job.says}`, `Restarting did not work: ${job.says}`)}</Text></Box>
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
            <Text size="caption" weight="semibold">{tr('日志', 'Log')}</Text>
            {l.isLoading ? Busy() : <Text dimColor size="caption">{tr(`最近 ${l.lines.length} 行`, `last ${l.lines.length} lines`)}</Text>}
          </Box>
          {trouble.length > 0 && <Button key="logs-trouble" plain onPress={() => { void act.logs('trouble') }}><Text size="caption" color={l.onlyTrouble ? 'error' : undefined} dimColor={!l.onlyTrouble} weight={l.onlyTrouble ? 'semibold' : 'regular'}>{tr(`只看报错 ${trouble.length}`, `Errors only ${trouble.length}`)}</Text></Button>}
          {l.lines.length > 0 && !v.advice && <Button key="ask-offer" plain onPress={() => { void act.ask('offer', box) }}><Text size="caption" color="suggestion">{tr('问 Claude', 'Ask Claude')}</Text></Button>}
          {IconButton('logs-again', 'refresh', tr('重新读取日志', 'Read the log again'), () => act.logs('again'))}
        </Box>
        {l.problem && <Text size="footnote" color="warning">{l.problem}</Text>}
        {hidden > 0 && <Button key="logs-more" plain dimColor onPress={() => { void act.logs('more') }}>{tr(`再往前 ${Math.min(40, hidden)} 行`, `${Math.min(40, hidden)} lines earlier`)}</Button>}
        {lines.length === 0 && !l.isLoading && !l.problem && <Text dimColor size="footnote">{l.onlyTrouble ? tr('没有报错', 'No errors') : tr('没有日志', 'No log')}</Text>}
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
    const level = { high: tr('要尽快处理', 'Act soon'), medium: tr('需要留意', 'Keep an eye on it'), low: tr('不急', 'Not urgent') }[a.urgency]
    if (a.state === 'offered') return (
      <Box flexDirection="column" rowGap="xs" width="100%" {...INSET} paddingX="sm" paddingY="xs" marginTop="xs">
        <Text size="footnote">{tr(`会把最近 ${a.lines} 行日志和容器状态发给 Claude${a.hidden > 0 ? `，已遮掉 ${a.hidden} 处像密码、密钥、邮箱或 IP 的内容` : ''}。服务器名不发。`, `The last ${a.lines} log lines and the container's state go to Claude${a.hidden > 0 ? `, with ${a.hidden} places that look like passwords, keys, emails or IPs hidden` : ''}. The server's name does not go.`)}</Text>
        {Disclosure('fold-ask-preview', v.folds.has('ask-preview'), tr('看看要发的内容', 'See what goes'), () => act.fold('ask-preview'), true)}
        {v.folds.has('ask-preview') && (
          <Box flexDirection="column" width="100%" paddingX="xs">
            {a.sent.split('\n').map(line => <Text mono size="caption">{line.split(/(\[hidden\]|\[IP\]|\[email\])/).map((part, n) => (n % 2 ? <Text color="warning" weight="semibold">{part}</Text> : part)) || ' '}</Text>)}
          </Box>
        )}
        <Box columnGap="sm" alignItems="center"><Button key="ask-send" label={tr('发送', 'Send')} variant="primary" onPress={() => { void act.ask('send') }} /><Button key="ask-drop" label={tr('取消', 'Cancel')} plain dimColor onPress={() => { void act.ask('drop') }} /></Box>
      </Box>
    )
    return (
      <Box flexDirection="column" rowGap="xs" width="100%" {...INSET} paddingX="sm" paddingY="xs" marginTop="xs">
        <Box columnGap="sm" alignItems="center" width="100%">
          {Svg && <Svg source={tileSvg('brain', 20)} width={20} height={20} alt="" />}
          <Box flexGrow={1} width={0} minWidth={0}><Text size="footnote" weight="semibold">{tr('Claude 的看法', 'What Claude thinks')}</Text></Box>
          {a.state === 'answered' && (Svg ? Chip(level, color) : <Text size="caption" color={a.urgency === 'high' ? 'error' : a.urgency === 'medium' ? 'warning' : 'success'}>● {level}</Text>)}
          {IconButton('ask-drop', 'close', tr('收起 Claude 的看法', 'Close what Claude thinks'), () => act.ask('drop'))}
        </Box>
        {a.state === 'asking' && <Box columnGap="sm" alignItems="center">{Busy()}<Text dimColor size="footnote">{tr(`正在看最近 ${a.lines} 行日志…`, `Reading the last ${a.lines} log lines…`)}</Text></Box>}
        {a.state === 'failed' && <Box columnGap="sm" alignItems="center"><Text size="footnote" color="warning">{a.problem}</Text><Button key="ask-send" label={tr('再问一次', 'Ask again')} plain onPress={() => { void act.ask('send') }} /></Box>}
        {a.state === 'answered' && [
          <Text>{a.cause}</Text>,
          ...a.steps.map((step, n) => <Box columnGap="xs" width="100%"><Text dimColor tabular>{n + 1}.</Text><Box flexGrow={1} width={0} minWidth={0}><Text size="footnote">{step}</Text></Box></Box>),
          <Text dimColor size="caption">{a.isSure ? '' : tr('没有把握，仅供参考。', 'Not sure; take it as a hint. ')}{tr(`根据最近 ${a.lines} 行日志，Claude 也会看错，动手前先确认。`, `From the last ${a.lines} log lines. Claude can be wrong: check before you act.`)}</Text>,
        ]}
      </Box>
    )
  }

  // A question for the whole server: Claude picks from fixed read-only checks; each step waits for a press.
  // 维护：计划内重启、迁移前按一下，到点自己结束。期间不弹通知、容器退出不算异常，代码报错照常记、照常修。
  const Maintenance = (m: Machine) => {
    const until = v.maintenance.get(m.host)
    const Pick = (minutes: number, label: string) => <Button key={`maintain-${m.host}-${minutes}`} label={tr(`${m.host} 维护 ${label}`, `Maintenance on ${m.host} for ${label}`)} plain onPress={() => { void act.maintain(m.host, minutes) }}><Text size="footnote" color="suggestion">{label}</Text></Button>
    // 一行：小标题“维护”和时长按钮并排，和“健康检查”“证书”同样的小标题；维护期间不报警、容器退出不算异常，这些写在 README。
    // 维护中时卡片标题下已经写了“维护中，到几点”，这里只放“结束维护”。
    return (
      <Box columnGap="md" alignItems="center" width="100%" flexWrap="wrap">
        <Text dimColor size="caption" weight="semibold">{tr('维护', 'Maintenance')}</Text>
        {until
          ? <Button key={`maintain-${m.host}-0`} label={tr(`结束 ${m.host} 的维护`, `End maintenance on ${m.host}`)} onPress={() => { void act.maintain(m.host, 0) }}>{tr('结束维护', 'End')}</Button>
          : [Pick(30, tr('30 分钟', '30 min')), Pick(60, tr('1 小时', '1 hour')), Pick(120, tr('2 小时', '2 hours'))]}
      </Box>
    )
  }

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
    const drop = (label = tr('取消', 'Cancel')) => <Button key={key('drop')} label={label} plain dimColor onPress={() => { void act.probe(m.host, 'drop') }} />
    const waiting = (says: string) => <Box columnGap="sm" alignItems="center">{Busy()}<Text dimColor size="footnote">{says}</Text></Box>
    const body = !p
      ? [
        <Input key={key('ask')} placeholder={tr('最近为什么变慢？', 'Why is it slow lately?')} submitLabel={tr('问', 'Ask')} onSubmit={text => { if (text.trim()) void act.probe(m.host, 'ask', text) }} />,
        <Text dimColor size="caption">{tr('只读检查，服务器名不发给 Claude', 'Read-only checks; the server name is not sent to Claude')}</Text>,
      ]
      : [
        <Text size="footnote">“{p.question}”</Text>,
        p.state === 'planning' && waiting(tr('Claude 在挑要看哪几项…', 'Claude is picking checks…')),
        p.state === 'planned' && [
          <Text size="footnote">{tr('Claude 想看这几项，都是只读的：', 'Claude wants these read-only checks: ')}{p.checks.map(id => CHECKS[id]!.says).join(tr('、', ', '))}</Text>,
          p.why && <Text dimColor size="caption">{p.why}</Text>,
          <Box columnGap="sm" alignItems="center"><Button key={key('run')} label={tr('运行这几项', 'Run them')} variant="primary" onPress={() => { void act.probe(m.host, 'run') }} />{drop()}</Box>,
        ],
        p.state === 'running' && waiting(tr('正在服务器上运行…', 'Running on the server…')),
        (p.state === 'ran' || p.state === 'asking' || (p.state === 'failed' && p.outputs.length > 0)) && p.outputs.map(o => {
          const fold = `probe-${m.host}-${o.id}`
          return [
            Disclosure(`fold-${fold}`, v.folds.has(fold), `${o.says} · ${tr(`${o.text.split('\n').length} 行`, `${o.text.split('\n').length} lines`)}`, () => act.fold(fold), true),
            v.folds.has(fold) && <Box flexDirection="column" width="100%" paddingX="xs">{o.text.split('\n').slice(-60).map(line => <Text mono size="caption">{line.split(/(\[hidden\]|\[IP\]|\[email\])/).map((part, n) => (n % 2 ? <Text color="warning" weight="semibold">{part}</Text> : part))}</Text>)}</Box>,
          ]
        }),
        p.state === 'ran' && [
          <Text size="footnote">{tr(`会把你的问题、整机数字和这些结果发给 Claude${p.hidden > 0 ? `，已遮掉 ${p.hidden} 处像密码、密钥、邮箱或 IP 的内容` : ''}。服务器名不发。`, `Your question, the machine's numbers and these results go to Claude${p.hidden > 0 ? `, with ${p.hidden} places that look like passwords, keys, emails or IPs hidden` : ''}. The server's name does not go.`)}</Text>,
          <Box columnGap="sm" alignItems="center"><Button key={key('send')} label={tr('发送', 'Send')} variant="primary" onPress={() => { void act.probe(m.host, 'send') }} />{drop()}</Box>,
        ],
        p.state === 'asking' && waiting(tr('Claude 正在看…', 'Claude is looking…')),
        p.state === 'failed' && <Box columnGap="sm" alignItems="center"><Text size="footnote" color="warning">{p.problem}</Text>{p.outputs.length > 0 && <Button key={key('send')} label={tr('再发一次', 'Send again')} plain onPress={() => { void act.probe(m.host, 'send') }} />}{drop(p.outputs.length > 0 ? tr('取消', 'Cancel') : tr('换个问法', 'Ask another way'))}</Box>,
        p.state === 'answered' && p.answer && [
          <Text>{p.answer.cause}</Text>,
          ...p.answer.steps.map((step, n) => <Box columnGap="xs" width="100%"><Text dimColor tabular>{n + 1}.</Text><Box flexGrow={1} width={0} minWidth={0}><Text size="footnote">{step}</Text></Box></Box>),
          <Text dimColor size="caption">{p.answer.isSure ? '' : tr('没有把握，仅供参考。', 'Not sure; take it as a hint. ')}{tr(`根据 ${p.outputs.length} 项检查，Claude 也会看错，动手前先确认。`, `From ${p.outputs.length} checks. Claude can be wrong: check before you act.`)}</Text>,
        ],
      ]
    const level = p?.answer ? { high: [tr('要尽快处理', 'Act soon'), PAINT.no], medium: [tr('需要留意', 'Keep an eye on it'), PAINT.warn], low: [tr('不急', 'Not urgent'), PAINT.ok] }[p.answer.urgency] : null
    return (
      <Box flexDirection="column" rowGap="xs" width="100%" {...INSET} paddingX="sm" paddingY="xs">
        {Head(p?.state === 'answered' ? tr('Claude 的看法', 'What Claude thinks') : tr('问问这台服务器', 'Ask this server'), <Box columnGap="sm" alignItems="center">{level && (Svg ? Chip(level[0]!, level[1]!) : <Text size="caption">{level[0]}</Text>)}{p?.state === 'answered' && IconButton(key('close'), 'close', tr('收起，再问一个', 'Close, ask another'), () => act.probe(m.host, 'drop'))}</Box>)}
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
          <Box flexGrow={1} width={0} minWidth={0}><Text dimColor size="caption">{tr(`Docker 占 ${gb(use.parts.reduce((n, p) => n + p.size, 0))}`, `Docker uses ${gb(use.parts.reduce((n, p) => n + p.size, 0))}`)}</Text></Box>
          {free >= 1e9 && <Text size="caption" color={isMuch ? 'warning' : undefined} dimColor={!isMuch}>{tr(`可清理 ${gb(free)}`, `${gb(free)} can be cleaned`)}</Text>}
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
            <Text size="footnote" weight="semibold">{tr(`发现 ${items.length} 个能对上 GitHub 项目`, `Found ${items.length} built from GitHub projects`)}</Text>
            <Text dimColor size="caption">{tr('开启后，它们报错就让 Claude 自动修', 'Turn them on and Claude fixes their errors')}</Text>
          </Box>
          {items.length > 1 && items.some(f => !isBusyNote(noteOf(f.as))) && <Button key={`adopt-${m.host}-all`} label={tr('全部开启', 'Turn all on')} onPress={() => { void act.adopt(m.host, '*') }} />}
        </Box>
        {items.map(f => {
          const note = noteOf(f.as)
          const isBusy = isBusyNote(note)
          return (
            <Box columnGap="sm" alignItems="center" width="100%" {...ROW}>
              {Svg && <Svg source={tileSvg(f.kind === 'service' ? 'service' : tileOf(f.as, f.slug), 22)} width={22} height={22} alt="" />}
              <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}>
                <Text size="footnote">{f.as} <Text dimColor>· {f.slug}</Text></Text>
                <Text size="caption" dimColor={!note || isBusy} color={note && !isBusy ? 'warning' : undefined} wrap="truncate-end">{isBusy ? note : note ?? (f.folder ? tr(`本机代码在 ${short(f.folder)}`, `Code here in ${short(f.folder)}`) : tr('本机还没有这个项目，开启时会先下载', 'Not on this Mac yet; it is downloaded first'))}</Text>
              </Box>
              {isBusy ? Busy() : <Button key={`adopt-${m.host}/${f.as}`} label={tr('开启', 'Turn on')} onPress={() => { void act.adopt(m.host, f.as) }} />}
            </Box>
          )
        })}
      </Box>
    )
  }

  // asDetail：作为列表里选中那台的详情来画，总是展开，收起即取消选中。
  const Card = (m: Machine, asDetail = false) => {
    const s = m.isUp ? m.stats : null
    const open = asDetail || isOpen(m)
    const fold = () => (asDetail ? act.roster({ picked: '' }) : act.unfoldMachine(m.host))
    const on = s?.containers.filter(c => c.isRunning) ?? []
    // What is watched and is no container: a service, a log file. Shown from what its connection says.
    const others: Container[] = m.boxes.filter(b => b.source).map(b => ({ name: b.name, image: b.source!.ref, isRunning: b.isUp, isUnhealthy: false, status: b.state, id: '', cpu: null, was: 0, memory: '' }))
    const off = s?.containers.filter(c => !c.isRunning) ?? []
    const worry = worryOf(m)
    const until = v.maintenance.get(m.host)
    const advice = v.incidents.find(i => i.finding.kind === 'exit' && i.places.some(p => m.boxes.some(b => !b.isUp && p === `${m.host}/${b.name}`)))
    const [color, key] = colors(m)
    const was = (trend: readonly number[]) => trend.at(-2) ?? 0
    return (
      <Box flexDirection="column" width="100%" {...SURFACE} paddingX="md" paddingY="sm" rowGap="sm">
        <Box columnGap="md" alignItems="center" width="100%">
          {Svg ? <Svg source={dottedSvg('server', 34, !m.isUp, color)} width={34 + ROOM} height={34 + ROOM} alt={worry ? worry.says : m.state} /> : <Text color={key}>●</Text>}
          <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}>
            <Button key={`machine-${m.host}`} plain onPress={fold}><Text weight="semibold" wrap="truncate-end">{m.host}</Text></Button>
            <Box paddingLeft={Svg ? 0.75 : 0}>{worry && Svg ? Chip(worry.says, ICON_COLOR.no) : <Text size="footnote" dimColor={!worry && !until} color={worry ? 'error' : until ? 'warning' : undefined}>{worry?.says ?? (until ? sayMaintenance(until) : null) ?? v.notes.get(m.host) ?? (s ? (s.containers.length === 0 ? tr('没有容器，只看整机', 'No containers; the machine only') : tr(`${on.length} 个运行中`, `${on.length} running`)) : m.isUp ? tr('读取中', 'Reading') : m.state)}</Text>}</Box>
          </Box>
          {/* The dials and the buttons keep together, apart from the name. */}
          <Box columnGap="sm" alignItems="center" flexShrink={0}>
          {!open && s && (Svg
            ? ([['cpu', s.cpu ?? 0, was(s.cpuTrend), tr(`CPU ${percent(s.cpu)}，${s.cores} 核`, `CPU ${percent(s.cpu)}, ${s.cores} cores`)], ['memory', s.memory, was(s.memoryTrend), tr(`内存 ${percent(s.memory)}，${s.memoryText}`, `Memory ${percent(s.memory)}, ${s.memoryText}`)], ['disk', s.disk, null, [tr(`磁盘 ${percent(s.disk)}，${s.diskText}`, `Disk ${percent(s.disk)}, ${s.diskText}`), m.forecast?.state === 'filling' ? sayForecast(m.forecast, v.now) : ''].filter(Boolean).join(tr('，', ', '))]] as const).map(([line, now, before, says]) => (
              <Box hover={{ scope: `dial-${line}-${m.host}` }}>
                <Svg source={dialSvg(line, now, before, 28)} width={28} height={28} alt={says} />
                {Tip(`dial-${line}-${m.host}`, says, 'right', { top: -1.9 })}
              </Box>
            ))
            : <Text dimColor>{tr(`CPU ${percent(s.cpu)} 内存 ${percent(s.memory)} 磁盘 ${percent(s.disk)}`, `CPU ${percent(s.cpu)} memory ${percent(s.memory)} disk ${percent(s.disk)}`)}</Text>)}
          {advice && <Button key={`advice-${m.host}`} label={tr('看建议', 'See the advice')} onPress={() => act.open(advice.id)} />}
          {m.isLost && v.isLeader && IconButton(`reconnect-${m.host}`, 'refresh', tr(`重新连接 ${m.host}`, `Reconnect ${m.host}`), () => act.reconnect(m.host))}
          {/* 收起时有指标环就不放“先不看”：窄面板里给名字留地方，展开后再出现。 */}
          {(open || !s) && IconButton(`disconnect-${m.host}`, 'pause', tr(`先不看 ${m.host}`, `Stop watching ${m.host}`), () => act.disconnect(m.host))}
          {/* 展开箭头固定在最右：每张卡位置一致，也不会贴着名字后面的指标环。 */}
          {IconButton(`machine-${m.host}-icon`, open ? 'down' : 'right', open ? tr('收起', 'Fold') : tr('展开', 'Unfold'), fold)}
          </Box>
        </Box>
        {open && m.isUp && !s && Busy()}
        {open && s && Vitals(m, s)}
        {open && History(m)}
        {open && s && Docker(m.host, s)}
        {open && Found(m)}
        {open && on.length > 0 && <Box flexDirection="column" width="100%">{Columns()}{on.map(c => Row(m, c))}</Box>}
        {open && others.length > 0 && <Box flexDirection="column" width="100%"><Text dimColor size="caption" weight="semibold">{tr('服务和日志文件', 'Services and log files')}</Text>{others.map(c => Row(m, c))}</Box>}
        {open && off.length > 0 && Disclosure(`stopped-${m.host}`, v.openStopped.has(m.host), tr(`已停止 ${off.length}`, `${off.length} stopped`), () => act.unfoldStopped(m.host), true)}
        {open && v.openStopped.has(m.host) && <Box flexDirection="column" width="100%">{off.slice(0, STOPPED_SHOWN).map(c => Row(m, c))}</Box>}
        {open && Health(m)}
        {open && Certs(m)}
        {open && Maintenance(m)}
        {open && m.isUp && Ask(m)}
      </Box>
    )
  }

  // --- the page ---

  // Where there is room, folded servers two to a row; an opened one has the whole width.
  const grid = (all: Machine[]) => {
    if (columns < 100) return all.map(m => Card(m))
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

  const isFirst = machines.length === 0
  const Known = () => v.known.map(k => {
    const note = v.notes.get(k.name)
    const isBusy = isBusyNote(note)
    return (
      <Box key={`known-${k.name}`} columnGap="sm" alignItems="center" width="100%" {...ROW} paddingX={isFirst ? 'xs' : 'md'} hover={{ backgroundColor: LIT }}>
        {Svg && <Svg source={tileSvg('server', 28, true)} width={28} height={28} alt="" />}
        <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}><Text dimColor={!isFirst}>{k.name}</Text>{note && !isBusy && <Text size="footnote" color="warning">{note}</Text>}</Box>
        {isBusy ? Busy() : isFirst ? <Button key={`connect-${k.name}`} label={tr('连接', 'Connect')} variant="primary" onPress={() => { void act.connect(k.name) }} /> : IconButton(`connect-${k.name}`, 'play', tr(`连接 ${k.name}`, `Connect ${k.name}`), () => act.connect(k.name), ICON_COLOR.now)}
      </Box>
    )
  })

  // 版本：同一个容器在 2 台以上服务器上跑时，各台跑哪个版本。不一致的每个一块列出来，并标出哪个版本上有报错；
  // 各台一致的收成一行，点开再看。
  const Versions = (): Child[] => {
    const all = spreads(machines, v.incidents)
    if (all.length === 0) return []
    const mixed = all.filter(x => x.isMixed)
    const same = all.filter(x => !x.isMixed)
    const isSameOpen = v.folds.has('versions-same')
    const Spread = (x: Spread) => (
      <Box key={`version-${x.name}`} flexDirection="column" width="100%" {...ROW}>
        <Box columnGap="sm" alignItems="center"><Text size="footnote" weight="semibold">{x.name}</Text>{x.isMixed && <Text size="caption" color="warning">{tr('版本不一致', 'versions differ')}</Text>}</Box>
        {x.groups.map(g => (
          <Box columnGap="sm" alignItems="center" width="100%" paddingLeft={2}>
            <Box width={10} flexShrink={0}><Text size="footnote" mono dimColor={g.version === null} wrap="truncate-end">{g.version ?? tr('版本未知', 'unknown')}</Text></Box>
            <Box flexGrow={1} width={0} minWidth={0}><Text size="footnote" dimColor wrap="truncate-end">{sayHosts(g.hosts)}</Text></Box>
            {g.failing.length > 0 && <Text size="caption" color="error">{tr(`${g.failing.length} 台有报错`, `errors on ${g.failing.length}`)}</Text>}
          </Box>
        ))}
      </Box>
    )
    return [
      Heading(tr('版本', 'Versions'), mixed.length > 0 ? tr(`${mixed.length} 个不一致`, `${mixed.length} differ`) : tr('各台一致', 'all the same')),
      ...mixed.map(Spread),
      same.length > 0 && Disclosure('versions-same', isSameOpen, tr(`其余 ${same.length} 个各台版本一致`, `${same.length} more, the same everywhere`), () => act.fold('versions-same'), true),
      ...(isSameOpen ? same.map(Spread) : []),
    ]
  }

  return { machines, worried, worryOf, colors, percent, Card, grid, Heading, Known, isFirst, IconButton, Versions }
}

// 整页：台数少时一台一张卡片，多时换成列表；最后是还没连接的服务器。
export function drawFleet(ui: Ui, Svg: Svg | undefined, v: View, columns: number, act: Act, Begin: () => RenderElement): Child[] {
  const { Text } = ui
  const { machines, worried, worryOf, grid, Heading, Known, isFirst, Versions } = makeFleet(ui, Svg, v, columns, act)
  return [
    makeSearch(ui, Svg, v, act)(),
    ...(machines.length > MANY ? drawRoster(ui, Svg, v, columns, act, width => makeFleet(ui, Svg, v, width, act)) : grid([...worried.map(w => w.machine), ...machines.filter(m => !worryOf(m))])),
    makeRank(ui, v, act)(),
    ...Versions(),
    v.known.length > 0 && Heading(isFirst ? tr('选一台服务器', 'Pick a server') : tr('其他服务器', 'Other servers')),
    ...Known(),
    v.known.length > 0 && isFirst && <Text dimColor size="footnote">{tr('用你现有的 SSH 密钥，只看不改。以后自动连接。', 'Uses your SSH keys. It looks and changes nothing. It reconnects by itself from then on.')}</Text>,
    isFirst && v.known.length === 0 && Begin(),
  ]
}
