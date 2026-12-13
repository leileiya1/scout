// 服务器卡片里的“证书”一节：每个域名一行（状态点、域名、还剩几天、删除），下面是签发方；最后是加域名的输入框。
// 版式和健康检查一节一样，上下排，窄面板里不互相挤。
import type { ElementTable, RenderElement } from 'claude-code'
import { labelOf, MOST_SITES, sayCert, stageOf, type Cert } from './cert'
import { ICON_COLOR, makeIcons } from './icons'
import { isBusy, t as tr } from './i18n'
import type { Act, Machine, View } from './view'

type Ui = ElementTable
type Svg = ElementTable<'desktop'>['Svg']

const DOT = { ok: ICON_COLOR.ok, soon: ICON_COLOR.warn, urgent: ICON_COLOR.no, expired: ICON_COLOR.no } as const

export function makeCerts(ui: Ui, Svg: Svg | undefined, v: Pick<View, 'notes' | 'now'>, act: Pick<Act, 'cert'>) {
  const { Box, Text, Input } = ui
  const { IconButton, Mark } = makeIcons(ui, Svg)

  const Line = (m: Machine, c: Cert): RenderElement => {
    const stage = stageOf(c, v.now)
    const name = labelOf(c)
    return (
      <Box key={`cert-${m.host}-${name}`} flexDirection="column" width="100%">
        <Box columnGap="xs" alignItems="center" width="100%">
          {Mark('check', stage ? DOT[stage] : ICON_COLOR.dim, 12)}
          <Box flexShrink={1} minWidth={0}><Text size="footnote" weight="semibold" wrap="truncate-end">{name}</Text></Box>
          <Box flexGrow={1} width={0} minWidth={0} alignItems="flex-end">
            <Text size="caption" tabular wrap="truncate-end" color={stage === 'urgent' || stage === 'expired' ? 'error' : stage === 'soon' ? 'warning' : undefined} dimColor={!stage || stage === 'ok'}>{sayCert(c, v.now)}</Text>
          </Box>
          {IconButton(`cert-remove-${m.host}-${name}`, 'close', tr(`删掉 ${name} 的证书提醒`, `Remove the certificate reminder for ${name}`), () => act.cert(m.host, 'remove', name))}
        </Box>
        {c.issuer && <Box paddingLeft={Svg ? 2 : 0}><Text size="caption" dimColor wrap="truncate-end">{tr(`${c.issuer} 签发`, `issued by ${c.issuer}`)}</Text></Box>}
      </Box>
    )
  }

  /** 一台服务器的证书提醒。没有时只有一句说明和输入框。 */
  return (m: Machine): RenderElement => {
    const note = v.notes.get(`cert-${m.host}`)
    return (
      <Box flexDirection="column" rowGap="xs" width="100%">
        <Text dimColor size="caption" weight="semibold">{tr('证书', 'Certificates')}</Text>
        {m.certs.length === 0 && <Text size="caption" dimColor>{tr('从这台服务器读域名的 HTTPS 证书，剩 14 天和 3 天时提醒', 'Reads the HTTPS certificate of a domain from this server; you hear at 14 and 3 days left')}</Text>}
        {m.certs.map(c => Line(m, c))}
        {m.certs.length < MOST_SITES && !isBusy(note) && <Input key={`cert-domain-${m.host}`} placeholder={tr('域名，例如 shop.example.com', 'A domain, e.g. shop.example.com')} submitLabel={tr('添加', 'Add')} onSubmit={text => { if (text.trim()) void act.cert(m.host, 'add', text) }} />}
        {note && <Text size="caption" dimColor={isBusy(note)}>{note}</Text>}
      </Box>
    )
  }
}
