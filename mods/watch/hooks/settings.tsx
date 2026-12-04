// The few things the person may set, behind the gear: notifications, how many fixes an hour, which model, and which
// projects merge their small fixes by themselves. Each is written to config.json at once.
import type { ElementTable, RenderElement } from 'claude-code'
import { makeIcons } from './icons'
import { SURFACE } from './look'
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
      {projects.map(p => Row(nameOf(p), p, Switch(`auto-${p}`, v.autoMerge.includes(p), `${nameOf(p)} 自动合并`, () => act.auto(p))))}
      {Row('Scout 介绍', '第一次打开时的那页', <Button key="fold-welcome" label="看看介绍" plain onPress={() => act.fold('welcome')}><Text color="suggestion">看看</Text></Button>)}
      {Row(v.isPaused ? '已暂停全部监听' : '暂停全部监听', '暂停期间不读日志、不开始新修复，恢复后接着读', Switch('set-pause', !v.isPaused, '监听', act.pause))}
    </Box>
  )
}
