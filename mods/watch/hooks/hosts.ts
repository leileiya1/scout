// What the person does to the servers list: connect one, leave one alone for now, and say which code a container runs,
// typed or found. Each goes through the same settings file and the same check as `/scout add`.
import type { EngineInterface } from 'claude-code'
import { reach } from './connect'
import { clone, forget, foundOf } from './discover'
import type { Config } from './targets'
import { isBusy, t } from './i18n'

// From the window's own state: notes by name, servers opened, and its writes.
export type Hosts = Readonly<{
  home: string
  notes: Map<string, string>
  openMachines: Set<string>
  change: (next: (c: Config) => Config) => Promise<unknown>
  add: (args: string) => Promise<string>
}>

// The person picks which of their servers to look at; from then on it connects by itself.
export async function connect($: EngineInterface, h: Hosts, host: string) {
  if (isBusy(h.notes.get(host))) return
  h.notes.set(host, t('正在连接…', 'Connecting…'))
  $.ui.invalidate('ui.render')
  const trouble = await reach($, host)
  if (trouble) h.notes.set(host, trouble.says)
  else h.notes.delete(host)
  if (trouble && !trouble.isUp) return $.ui.invalidate('ui.render')
  h.openMachines.add(host)
  forget(host)
  await h.change(c => ({ ...c, hosts: [...c.hosts.filter(x => x !== host), host], resting: c.resting.filter(x => x !== host) }))
}

// Until the person connects it again. Which containers to fix there is kept, and so is where their logs were read to.
export const disconnect = (h: Hosts, host: string) => h.change(c => ({ ...c, hosts: c.hosts.filter(x => x !== host), resting: [...c.resting.filter(x => x !== host), ...(c.targets.some(t => t.host === host) ? [host] : [])] }))

// "folder" or "folder -- test command": from here on this container's errors are fixed too.
export async function link($: EngineInterface, h: Hosts, host: string, box: string, text: string) {
  const id = `${host}/${box}`
  const [folder = '', ...test] = text.replaceAll('"', '').split(' -- ')
  h.notes.set(id, t('正在检查…', 'Checking…'))
  $.ui.invalidate('ui.render')
  h.notes.set(id, await h.add(`${host} ${box} "${folder.trim()}"${test.length > 0 ? ` -- ${test.join(' -- ').trim()}` : ''}`))
  $.ui.invalidate('ui.render')
}

// What was found on a server, linked to its code on this Mac; where there is none, that is downloaded first.
export async function adopt($: EngineInterface, h: Hosts, host: string, as: string) {
  for (const f of foundOf(host).filter(x => as === '*' || x.as === as)) {
    const id = `${host}/${f.as}`
    if (isBusy(h.notes.get(id))) continue
    h.notes.set(id, f.folder ? t('正在检查…', 'Checking…') : t('正在下载代码…', 'Downloading the code…'))
    $.ui.invalidate('ui.render')
    const folder = f.folder ?? (await clone($, `${h.home}/repos`, f.slug))
    h.notes.set(id, typeof folder === 'string' ? await h.add(`${host} ${f.kind === 'service' ? `service:${f.ref}` : f.ref} "${folder}"`) : folder.error)
    $.ui.invalidate('ui.render')
  }
}
