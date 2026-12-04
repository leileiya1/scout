// The few things the person may set, behind the gear: notifications, how many fixes an hour, which model, and which
// projects merge their small fixes by themselves. Each is written to config.json at once.
import type { ElementTable, RenderElement } from 'claude-code'
import type { Who } from './audit'
import { ICON_COLOR, makeIcons } from './icons'
import { ROW, SURFACE } from './look'
import { trustOf } from './trust'
import { nameOf, type Act, type View } from './view'

type Ui = ElementTable
type Svg = ElementTable<'desktop'>['Svg']

const PER_HOUR = ['3', '5', '10', '20']
const MODELS = [['sonnet', 'Sonnet（默认）'], ['opus', 'Opus（更强，更慢更贵）'], ['haiku', 'Haiku（最快最省）']] as const

export function drawSettings(ui: Ui, Svg: Svg | undefined, v: View, act: Act): RenderElement {
  const { Box, Text, Button, Select } = ui
  const { Mark } = makeIcons(ui, Svg)
  const projects = [...new Set([...v.machines.flatMap(m => m.boxes.map(b => b.project)), ...v.autoMerge])].sort()
  const Row = (label: string, hint: string, control: RenderElement) => (
    <Box columnGap="md" alignItems="center" width="100%">
      <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}><Text size="footnote">{label}</Text>{hint && <Text dimColor size="caption">{hint}</Text>}</Box>
      {control}
    </Box>
  )
  const Switch = (key: string, isOn: boolean, says: string, press: () => unknown) => (
    <Button key={key} label={`${says}：${isOn ? '开，点一下关闭' : '关，点一下打开'}`} plain onPress={() => { void press() }}><Text color={isOn ? 'success' : undefined} dimColor={!isOn} weight="semibold">{isOn ? '开' : '关'}</Text></Button>
  )
  return (
    <Box flexDirection="column" width="100%" rowGap="sm" {...SURFACE} paddingX="md" paddingY="sm">
      <Box columnGap="xs" alignItems="center">{Mark('gear', undefined, 15)}<Text size="footnote" weight="semibold">设置</Text></Box>
      {Row('系统通知', '服务器出问题、修复等你处理时弹通知', Switch('set-quiet', !v.isQuiet, '系统通知', act.quiet))}
      {Row('每小时最多开始几个修复', '多出来的排队，你点的“重新处理”不受限制', <Select key="set-per-hour" value={String(v.fixesPerHour)} options={PER_HOUR.map(n => ({ value: n, label: `${n} 个` }))} onSelect={n => { void act.set({ fixesPerHour: Number(n) }) }} />)}
      {Row('修复和“问 Claude”用的模型', '', <Select key="set-model" value={v.model} options={MODELS.map(([value, label]) => ({ value, label }))} onSelect={m => { void act.set({ model: m }) }} />)}
      {projects.length > 0 && <Text dimColor size="caption" weight="semibold">小问题自动合并</Text>}
      {projects.map(p => Row(nameOf(p), v.autoMerge.includes(p) ? trustOf(p, v.incidents, v, v.now).says : p, Switch(`set-auto-${p}`, v.autoMerge.includes(p), `${nameOf(p)} 自动合并`, () => act.auto(p))))}
      {Row('操作记录', '合并、重启、发给 Claude 的内容都有记录', <Button key="fold-audit" label="看看操作记录" plain onPress={() => act.fold('audit')}><Text color="suggestion">看看</Text></Button>)}
      {Row('Scout 介绍', '第一次打开时的那页', <Button key="fold-welcome" label="看看介绍" plain onPress={() => act.fold('welcome')}><Text color="suggestion">看看</Text></Button>)}
      {Row('监听全部服务器', v.isPaused ? '已暂停：不读日志、不开始新修复，打开后接着读' : '关掉就暂停：不读日志、不开始新修复', Switch('set-pause', !v.isPaused, '监听', act.pause))}
    </Box>
  )
}

// Everything done that changed something, the newest first, by day.
const WHO: Record<Who, readonly [string, string]> = { you: ['你', ICON_COLOR.now], scout: ['Scout', ICON_COLOR.ok], claude: ['Claude', '#d97757'] }
const SHOWN = 200
const two = (n: number) => String(n).padStart(2, '0')

export function drawAudit(ui: Ui, Svg: Svg | undefined, v: View, act: Act): RenderElement[] {
  const { Box, Text, Button } = ui
  const { Chip } = makeIcons(ui, Svg)
  const all = v.audit.toReversed().slice(0, SHOWN)
  const day = (at: number) => { const d = new Date(at); return new Date(v.now).toDateString() === d.toDateString() ? '今天' : `${d.getMonth() + 1} 月 ${d.getDate()} 日` }
  const time = (at: number) => { const d = new Date(at); return `${two(d.getHours())}:${two(d.getMinutes())}` }
  const days = [...new Set(all.map(e => day(e.at)))]
  return [
    <Box columnGap="sm" alignItems="center" width="100%">
      <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}>
        <Text weight="semibold">操作记录</Text>
        <Text dimColor size="caption">最近 90 天。发给 Claude 的日志只记行数和遮掉几处，日志本身不落盘</Text>
      </Box>
      <Button key="fold-audit-back" label="回到面板" onPress={() => act.fold('audit')} />
    </Box>,
    ...(all.length === 0 ? [<Text dimColor size="footnote">还没有记录。合并、重启、开关自动合并、发给 Claude 分析时都会记在这里</Text>] : []),
    ...days.flatMap(d => [
      <Text dimColor size="caption" weight="semibold">{d}</Text>,
      ...all.filter(e => day(e.at) === d).map(e => (
        <Box columnGap="sm" alignItems="flex-start" width="100%" {...ROW}>
          <Box width={6} flexShrink={0}><Text dimColor mono size="caption" tabular>{time(e.at)}</Text></Box>
          <Box width={8} flexShrink={0}>{Svg ? Chip(WHO[e.who][0], WHO[e.who][1]) : <Text size="caption" weight="semibold">{WHO[e.who][0]}</Text>}</Box>
          <Box flexDirection="column" flexGrow={1} width={0} minWidth={0}>
            <Text size="footnote">{e.what}{e.where ? <Text dimColor> · {e.where}</Text> : ''}</Text>
            {e.detail && <Text dimColor size="caption">{e.detail}</Text>}
          </Box>
        </Box>
      )),
    ]),
  ]
}
