// The files beside this window: its own folder in the person's home, what the window that listens left there, and the ssh config.
import type { EngineInterface } from 'claude-code'
import { knownServers, type Known } from './metrics'
import type { Machine } from './view'

export async function readText($: EngineInterface, path: string): Promise<string | null> {
  return (await $.fs.exists(path)) ? $.fs.read(path) : null
}

// Whole or not at all: a reader never sees half a file.
export async function writeText($: EngineInterface, folder: string, name: string, text: string) {
  await $.process.run(['mkdir', '-p', '-m', '700', folder])
  await $.fs.write(`${folder}/${name}.new`, text)
  await $.process.run(['mv', '-f', `${folder}/${name}.new`, `${folder}/${name}`])
}

// What the window that listens last wrote, if that was just now.
export async function reported($: EngineInterface, path: string, now: number): Promise<Machine[] | null> {
  const live = JSON.parse((await readText($, path)) ?? 'null') as { at: number; machines: Machine[] } | null
  // 旧版本写的 live.json 里没有 checks、certs：补成空的，免得另一个窗口读到就出错。
  return live && now - live.at < 60_000 ? live.machines.map(m => ({ ...m, checks: m.checks ?? [], certs: m.certs ?? [] })) : null
}

let known: { at: number; servers: Known[] } = { at: 0, servers: [] }
// Servers in the person's own ssh config that are not looked at. Read again now and then, for one added since.
export async function unconnected($: EngineInterface, connected: readonly string[], resting: readonly string[]): Promise<Known[]> {
  const now = await $.clock.now()
  if (now - known.at > 15_000) known = { at: now, servers: knownServers((await readText($, `${await $.env.get('HOME')}/.ssh/config`).catch(() => null)) ?? '') }
  const others = resting.filter(host => !known.servers.some(k => k.names.includes(host))).map(host => ({ name: host, names: [host], address: '' }))
  // Under the name it was connected by: that is the one its containers are kept under.
  return [...known.servers, ...others].filter(k => !k.names.some(n => connected.includes(n))).map(k => ({ ...k, name: k.names.find(n => resting.includes(n)) ?? k.name }))
}
