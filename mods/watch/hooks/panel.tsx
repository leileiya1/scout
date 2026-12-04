import type { ElementTable, RenderElement } from 'claude-code'
import type { Diff } from './actions'
import { canStartOver, standing, titleOf, type Incident } from './incidents'
import { isTestPath, sureOf, whySmall } from './judge'
import { USAGE } from './targets'
import { countdownSvg, doneSvg, hitsSvg, lineSvg, PAINT, ringSvg, scoutSvg, spinnerSvg, stepsSvg, underSvg, type Line } from './art'
import { drawFleet } from './fleet'
import { ICON_COLOR, makeIcons } from './icons'
import { INSET, LIT, ROW, SURFACE } from './look'
import { drawAudit, drawSettings } from './settings'
import { brokeAfter, fixBehind, sayCause, sayWhere, span, trendOf } from './story'
import { trustOf } from './trust'
import { drawTimeline } from './timeline'
import { drawWelcome } from './welcome'
import { alarm, clock, groups, headline, hostsOf, isFresh, look, nameOf, partsOf, stepsOf, worries, type Act, type Tab, type View } from './view'

// Columns of the pane's body. From WIDE the details lie beside the list, from ROOMY the navigation beside both.
export const WIDE = 84
export const ROOMY = 124
const SHOWN = 12
const TONE: Record<string, string> = { success: '#34b35f', warning: '#f08a24', error: '#dc5046', suggestion: '#3b8cf5' }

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
  const { IconButton, Mark: Glyph, Disclosure, Chip } = makeIcons(ui, Svg)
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
    const one = (isOk: boolean | null, label: string, says: string) => <Box columnGap="xs" alignItems="center">{Glyph(isOk === null ? 'wait' : isOk ? 'check' : 'alert', isOk === null ? ICON_COLOR.dim : isOk ? ICON_COLOR.ok : ICON_COLOR.warn)}<Text size="footnote">{label} <Text dimColor>{says}</Text></Text></Box>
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
      <Box flexDirection="column" width="100%" {...INSET} paddingX="sm" paddingY="xs">
        <Box justifyContent="space-between" columnGap="md"><Text dimColor mono size="caption" wrap="truncate-end">{f.path}</Text><Text dimColor mono size="caption">{size(f.path)}</Text></Box>
        {f.hunks === '' ? <Text dimColor size="footnote">没有可显示的文字改动</Text> : <Code source={f.hunks} format="diff" path={f.path} />}
      </Box>
    )
    const tests = diff.filter(f => isTestPath(f.path))
    const code = diff.filter(f => !isTestPath(f.path))
    return (
      <Box flexDirection="column" rowGap="xs" width="100%">
        {code.map(File)}
        {tests.length > 0 && Disclosure(`tests-${i.id}`, v.areTestsShown, `测试 ${tests.length} 个文件，${size(tests[0]!.path)}`, act.tests, true)}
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
        {v.isLeader && !i.isIgnored && ['waiting', 'failed', 'analysed'].includes(i.status) && quiet(`ignore-${i.id}`, '这个不用管', () => act.ignore(i.id))}
        {v.isLeader && i.isIgnored && button(`ignore-${i.id}`, '恢复处理', () => act.ignore(i.id))}
        {i.pr && <Link href={(i.undo ?? i.pr).url}>#{(i.undo ?? i.pr).number}</Link>}
      </Box>
    )
  }

  // What happens without a press: a merge on its way, and what became of a merged fix on the servers.
  const Pilot = (i: Incident) => {
    const d = i.deploy
    if (i.autoAt !== null) {
      const minutes = Math.max(1, Math.ceil((i.autoAt - v.now) / 60_000))
      return <Box columnGap="sm" alignItems="center">{Doing(`约 ${minutes} 分钟后自动合并`)}{v.isLeader && quiet(`keep-${i.id}`, '不要自动合并', () => act.keep(i.id))}</Box>
    }
    const isSmall = i.pr?.state === 'open' && i.verdict?.size === 'small'
    const trust = trustOf(i.repo, v.incidents, v, v.now)
    if (isSmall && v.isLeader && trust.state === 'off') return quiet(`auto-${i.repo}`, `以后 ${nameOf(i.repo)} 的小问题自动合并`, () => act.auto(i.repo))
    if (isSmall && (trust.state === 'learning' || trust.state === 'paused')) return <Box columnGap="xs" alignItems="center">{Glyph(trust.state === 'paused' ? 'alert' : 'wait', trust.state === 'paused' ? ICON_COLOR.warn : ICON_COLOR.dim)}<Text size="footnote" dimColor={trust.state === 'learning'} color={trust.state === 'paused' ? 'warning' : undefined}>{trust.says}</Text></Box>
    if (i.pr?.state !== 'merged' || !d) return null
    if (d.state === 'waiting') return Doing(i.pr.mergedAs ? '已合并，等新版本上线（看镜像里的提交号）' : '已合并')
    if (d.state === 'deployed') return Doing(`新版本已上线（${d.commit?.slice(0, 7)}），观察中，约 ${Math.max(1, Math.ceil((d.at + 3_600_000 - v.now) / 60_000))} 分钟后确认`)
    if (d.state === 'verified') return <Box columnGap="xs" alignItems="center">{Glyph('check', ICON_COLOR.ok)}<Text size="footnote" color="success">上线后一小时没再出现，修好了</Text></Box>
    return null
  }

  // A long text shows its first sentence; the rest on a press.
  const Fold = (key: string, text: string, size?: 'footnote') => {
    const first = /^.{20,}?[。！？]/s.exec(text)?.[0] ?? text
    if (first.length >= text.length - 2) return <Text size={size}>{text}</Text>
    const isOpen = v.folds.has(key)
    return (
      <Box flexDirection="column" width="100%">
        <Text size={size} maxLines={isOpen ? undefined : 2}>{isOpen ? text : first}</Text>
        <Box><Button key={`fold-${key}`} plain dimColor onPress={() => act.fold(key)}>{isOpen ? '收起' : '展开全文'}</Button></Box>
      </Box>
    )
  }

  // In a sentence: what it began after, where, how often, and how it goes.
  const Story = (i: Incident) => {
    const cause = sayCause(i, v.events)
    const t = trendOf(i, v.now)
    return (
      <Box flexDirection="column" rowGap="xs" width="100%">
        {cause && <Box columnGap="xs" alignItems="center" width="100%">{Mark('clock', 14, PAINT.warn)}<Box flexGrow={1} width={0} minWidth={0}><Text size="footnote" weight="semibold">{cause}</Text></Box></Box>}
        <Box columnGap="sm" alignItems="center" width="100%">
          <Box flexGrow={1} width={0} minWidth={0}><Text size="footnote" dimColor>{[sayWhere(i), `共 ${i.count} 次`, t.says].join(' · ')}</Text></Box>
          {Svg && (i.hits?.length ?? 0) > 1 && <Svg source={hitsSvg(t.perHour, 96, 18, t.isRising ? PAINT.no : '#8e8e93')} width={96} height={18} alt="最近一天每小时出现的次数" />}
        </Box>
      </Box>
    )
  }

  // Why it may go in without a long look, and how sure the checks make it.
  const SURE = { high: ['把握高', ICON_COLOR.ok], medium: ['把握中等', ICON_COLOR.warn], low: ['把握低', ICON_COLOR.no] } as const
  const Why = (i: Incident) => {
    if (i.pr?.state !== 'open' || !i.verdict) return null
    const [label, color] = SURE[sureOf(i)]
    return (
      <Box columnGap="sm" alignItems="flex-start" width="100%">
        {Svg ? Chip(label, color) : <Text size="footnote" weight="semibold">{label}</Text>}
        {i.verdict.size === 'small' && <Box flexGrow={1} width={0} minWidth={0}><Text size="footnote" dimColor>算小问题：{whySmall(i).join(' · ')}</Text></Box>}
      </Box>
    )
  }

  // A fix that went out where a new error came soon after: likely the cause, and one press takes it back.
  const Rollback = (i: Incident) => {
    const fix = fixBehind(i, v.incidents)
    const broke = fix ? [] : brokeAfter(i, v.incidents)
    const target = fix ?? (broke.length > 0 ? i : null)
    if (!target?.pr || !target.deploy) return null
    const says = fix
      ? `可能是修复「${titleOf(fix)}」#${fix.pr!.number} 引起的：它上线后 ${span(Math.max(0, Date.parse(i.firstAt) - fix.deploy!.at))}，这里开始出现这个错误`
      : `这个修复上线后，同一处出现了新错误「${titleOf(broke[0]!)}」${broke.length > 1 ? ` 等 ${broke.length} 个` : ''}，可能是它引起的`
    const doing = v.busy.get(target.id)
    return (
      <Box flexDirection="column" rowGap="xs" width="100%" {...INSET} paddingX="sm" paddingY="xs">
        <Box columnGap="xs" alignItems="flex-start" width="100%">{Glyph('alert', ICON_COLOR.warn)}<Box flexGrow={1} width={0} minWidth={0}><Text size="footnote" color="warning">{says}</Text></Box></Box>
        {doing ? Doing(doing) : v.pending.has(target.id) ? Pending(target) : v.isLeader && (
          <Box columnGap="sm" alignItems="center">
            {button(`rollback-${target.id}`, `撤回修复 #${target.pr.number}`, () => act.later(target.id, 'undo'), 'primary')}
            {fix ? quiet(`see-${fix.id}`, '看那个修复', () => act.open(fix.id)) : quiet(`see-${broke[0]!.id}`, '看新错误', () => act.open(broke[0]!.id))}
          </Box>
        )}
        {v.said.has(target.id) && <Text size="footnote" color="warning">{v.said.get(target.id)}</Text>}
      </Box>
    )
  }

  const Details = (i: Incident) => {
    const trouble = v.said.get(i.id) ?? i.trouble
    const isBig = i.pr?.state === 'open' && i.verdict?.size === 'big'
    // What the line of checks says already is not said again.
    const reasons = (i.verdict?.reasons ?? []).filter(r => !/审查|CI|测试/.test(r))
    return (
      <Box flexDirection="column" rowGap="sm" width="100%">
        {Svg && <Svg source={stepsSvg(stepsOf(i), 300, true)} width={300} height={32} alt={look(i).says} />}
        {Story(i)}
        {Rollback(i)}
        {i.note !== '' && Fold(`note-${i.id}`, i.note)}
        {isBig && reasons.length > 0 && <Text size="footnote" color="warning">{reasons.join('；')}</Text>}
        {Checks(i)}
        {Why(i)}
        {Pilot(i)}
        {Changes(i, v.diff)}
        {i.opinion !== '' && <Text dimColor size="footnote">你的意见：{i.opinion}</Text>}
        {trouble && <Text size="footnote" color="warning">{trouble}</Text>}
        {!isWide && Actions(i)}
        {Where(i)}
        {i.review && (isWide || !i.review.isOk) && <Box flexDirection="column" rowGap="xs"><Text size="footnote" weight="semibold" color={i.review.isOk ? undefined : 'warning'}>审查意见</Text>{Fold(`review-${i.id}`, i.review.summary, 'footnote')}</Box>}
      </Box>
    )
  }

  const Begin = () => <Box flexDirection="column" rowGap="xs" paddingY="md"><Text weight="semibold">添加第一个容器</Text><Text dimColor>在输入框里输入下面这条，会先检查能不能连上：</Text><Text mono size="footnote">{USAGE}</Text></Box>

  // --- the list ---

  const row = (i: Incident) => {
    const isOpen = v.opened === i.id
    const hosts = hostsOf(i).size
    const where = (hosts > 1 ? `，${hosts} 台 ${i.count} 次` : i.count > 1 ? `，${i.count} 次` : '') + (standing(i) !== 'over' && trendOf(i, v.now).isRising ? '，在增加' : '')
    const scope = `incident-${i.id}`
    const isQuick = !isOpen && v.isLeader && g.small.includes(i)
    return (
      <Box flexDirection="column" width="100%" rowGap="sm" {...(isOpen && isWide ? { ...SURFACE, borderColor: '#3b8cf566', paddingX: 'sm' as const } : ROW)} hover={isOpen ? { scope } : { scope, backgroundColor: LIT }}>
        <Box columnGap="sm" alignItems="center" width="100%">
          {Ring(i)}
          <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}>
            <Button key={`open-${i.id}`} plain onPress={() => act.open(i.id)}><Text weight="semibold">{titleOf(i)}</Text></Button>
            <Box paddingLeft={inset} columnGap="xs" alignItems="center">
              {projects.length > 1 && <Text dimColor size="footnote">{nameOf(i.repo)}</Text>}
              {Svg && look(i).color !== 'inactive' ? Chip(look(i).says, TONE[look(i).color] ?? ICON_COLOR.dim) : <Text dimColor size="footnote">{look(i).says}</Text>}
              {where && <Text dimColor size="footnote">{where.slice(1)}</Text>}
            </Box>
          </Box>
          {isQuick && !v.pending.has(i.id) && !v.busy.has(i.id) ? button(`merge-${i.id}`, '合并', () => act.later(i.id, 'merge')) : <Text dimColor size="footnote" tabular>{clock(i.lastAt, v.now)}</Text>}
        </Box>
        {!isOpen && v.pending.has(i.id) && Pending(i)}
        {!isOpen && v.busy.has(i.id) && Doing(v.busy.get(i.id)!)}
        {!isOpen && v.said.has(i.id) && <Text color="warning" size="footnote">{v.said.get(i.id)}</Text>}
        {isOpen && !isWide && <Box {...INSET} paddingX="md" paddingY="sm" marginBottom="sm" width="100%">{Details(i)}</Box>}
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
      section('需要你看', g.look, 'eye', PAINT.warn), section('可以直接合并', g.small, 'check', PAINT.ok), section('没修好', g.failed, 'alert', PAINT.no), section('不是代码问题，看建议', g.advice, 'eye', PAINT.warn), section('进行中', g.working, 'tool', PAINT.now),
    ]
  }
  // The last three days in sight; what is older, behind one press.
  const Done = () => {
    if (g.over.length === 0) return [<Box flexDirection="column" alignItems="center" rowGap="sm" paddingY="xl" width="100%">{Svg && <Svg source={doneSvg(56, false)} width={56} height={56} alt="" />}<Text weight="semibold">还没有处理完的</Text><Text dimColor size="footnote">合并、关闭或撤销过的修复会出现在这里</Text></Box>]
    const recent = g.over.filter(i => v.now - Date.parse(i.lastAt) < 3 * 86_400_000)
    const older = g.over.filter(i => !recent.includes(i))
    const isOpen = v.folds.has('done-older')
    return [Heading('最近三天', `${recent.length} 个`, 'clock'), ...recent.slice(0, SHOWN * 2).map(row),
      older.length > 0 && Disclosure('fold-done-older', isOpen, `更早的 ${older.length} 个`, () => act.fold('done-older'), true),
      ...(isOpen ? older.slice(0, SHOWN * 2).map(row) : [])]
  }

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
  const Gear = () => IconButton('fold-settings', 'gear', v.folds.has('settings') ? '收起设置' : '设置', () => act.fold('settings'), v.folds.has('settings') ? ICON_COLOR.now : undefined)
  const Pause = () => (v.machines.length > 1 || v.isPaused) && IconButton('pause', v.isPaused ? 'play' : 'pause', v.isPaused ? '全部恢复' : '全部暂停', act.pause)
  const alert = v.problem ? <Text color="error">{v.problem}</Text> : v.isPaused ? <Text color="warning" size="footnote">已暂停，恢复后从这里接着看</Text> : null
  // The mark carries the dot only where the tabs beside it do not say it already.
  const Name = () => <Box columnGap="sm" alignItems="center">{Svg && <Svg source={scoutSvg(v.machines.some(m => m.isUp), null, 24, v.now)} width={24} height={24} alt="" />}<Text size="heading" weight="bold">Scout</Text></Box>
  // Only one window acts at a time; any other can take that over.
  const Claim = () => !v.isLeader && v.machines.length + v.incidents.length > 0 && (v.isClaiming ? Doing('正在接管') : button('claim', '在这里操作', act.claim))
  const page: Child[] = v.folds.has('audit') ? drawAudit(ui, Svg, v, act) : v.tab === 'todo' ? Todo().flat() : v.tab === 'done' ? Done() : v.tab === 'events' ? drawTimeline(ui, Svg, v, act) : drawFleet(ui, Svg, v, isRoomy ? columns - 24 : columns, act, Begin)
  const top = (
    <Box columnGap="sm" alignItems="center" width="100%">
      {Name()}
      {Projects()}
      <Box flexGrow={1} />
      {Claim()}
      {Pause()}
      {Gear()}
    </Box>
  )
  // Nothing connected, nothing on record: the first meeting, with the person's own servers to start from.
  if ((v.machines.length === 0 && v.incidents.length === 0 && !v.problem) || v.folds.has('welcome')) {
    return <Box flexDirection="column" rowGap="sm" width="100%">{v.machines.length > 0 && top}{drawWelcome(ui, Svg, v.machines.length > 0 ? [<Box alignSelf="center">{button('fold-welcome', '回到面板', () => act.fold('welcome'), 'primary')}</Box>] : drawFleet(ui, Svg, v, columns, act, Begin), v.machines.length === 0)}</Box>
  }
  if (!isWide) return <Box flexDirection="column" rowGap="sm" width="100%">{top}{alert}{Tabs('row')}{v.folds.has('settings') && drawSettings(ui, Svg, v, act)}{page}</Box>

  // The details beside the list only where there is a list: an empty page, or the record, has the whole width to itself.
  const isList = !v.folds.has('audit') && (v.tab === 'todo' ? g.yours.length + g.working.length > 0 : v.tab === 'done' && g.over.length > 0)
  const shown = isList ? v.incidents.find(i => i.id === v.opened) : undefined
  const beside = shown
    ? <Box flexDirection="column" rowGap="sm" width="100%">{Actions(shown)}<Text size="title" weight="bold">{titleOf(shown)}</Text><Box {...INSET} paddingX="md" paddingY="sm" width="100%">{Details(shown)}</Box></Box>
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
          <Box columnGap="xs">{Pause()}{Gear()}</Box>
        </Box>
      )}
      {/* The settings over the list and the details both, not squeezed into the list's column. */}
      <Box flexDirection="column" rowGap="sm" flexGrow={1} width={0} minWidth={0}>
        {!isRoomy && top}{alert}{!isRoomy && Tabs('row')}{v.folds.has('settings') && drawSettings(ui, Svg, v, act)}
        <Box columnGap="lg" alignItems="flex-start" width="100%">
          <Box flexDirection="column" rowGap="sm" flexGrow={isList ? 2 : 1} width={0} minWidth={0}>{page}</Box>
          {isList && <Box flexDirection="column" flexGrow={3} width={0} minWidth={0}>{beside}</Box>}
        </Box>
      </Box>
    </Box>
  )
}
