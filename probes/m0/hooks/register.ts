import type { Register } from 'claude-code'

// Compatibility fixture only. No user-controlled executable, argument or data.
export const register: Register = (on) => {
  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'status', description: 'Return the constant M0 offline marker',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      isDeferred: false,
    })
    await $.command.register({ name: 'aiops-m0', description: 'Open the offline diagnostic probe' })
    await $.command.register({ name: 'aiops-check', description: 'Run bounded synthetic local API checks' })
    await $.command.register({ name: 'aiops-deadline', description: 'Observe the hook deadline (11 seconds)' })
    await $.command.register({ name: 'aiops-cancel', description: 'Observe cancellation of a bounded local sleep' })
    return next(e)
  })

  on('tool.call', { tool: 'mcp__aiops-m0__status' }, () => ({ result: 'M0-OFFLINE' }))
    .catch(() => ({ deny: 'Offline probe unavailable' }))

  on('command.run', { command: 'aiops-m0' }, async ($) => {
    try {
      const pane = await $.ui.open({ id: 'aiops-m0', title: 'AI Ops M0', closeOnEscape: true })
      if (pane.isPlaced) return {}
    } catch { /* No UI: no authority is granted by the text fallback. */ }
    return { text: 'M0-OFFLINE: pane unavailable', isTextDisplayOnly: true }
  })

  on('ui.render', { component: 'Pane' }, ($, e, next) => {
    if (e.requestId !== 'aiops-m0') return next(e)
    const { Text } = $.ui.resolve(e)
    return Text({ children: ['M0-PANE-' + e.props.placement + ' | No targets'] })
  })

  on('command.run', { command: 'aiops-deadline' }, async ($) => {
    await $.clock.sleep(11_000)
    return { text: 'M0-NO-TIMEOUT', isTextDisplayOnly: true }
  }).catch((_, _e, next) => ({ text: 'M0-HOOK-' + next.error.kind, isTextDisplayOnly: true }))

  on('command.run', { command: 'aiops-cancel' }, async ($) => {
    const child = $.process.spawn({ argv: ['/bin/sleep', '8.873'] })
    for await (const _ of child) { /* sleep has no output; no work after cancellation */ }
    return { text: 'M0-SLEEP-ENDED', isTextDisplayOnly: true }
  })

  on('command.run', { command: 'aiops-check' }, async ($) => {
    const file = await $.fs.read($.plugin.root + '/marker.txt', { length: 11 })
    const ref = { plugin: 'aiops-m0', key: 'checked' } as const
    const old = await $.state.get(ref)
    const changed = await $.state.set(ref, true, { ifVersion: old.version })
    let storeOK = false
    try {
      await $.store.set('m0-selfcheck', true)
      storeOK = await $.store.get('m0-selfcheck') === true
    } finally { await $.store.delete('m0-selfcheck') }
    // Only fixed local OS utilities. Never surface raw stdout, stderr or exceptions.
    const child = await $.process.run(['/bin/cat'], { stdin: 'M0-STDIN', timeoutMs: 1200 })
    const nonzero = await $.process.run(['/usr/bin/false'], { timeoutMs: 1200 })
    let timedOut = false
    try { await $.process.run(['/bin/sleep', '1'], { timeoutMs: 100 }) }
    catch { timedOut = true }
    const stream = $.process.spawn({ argv: ['/bin/cat'], input: 'M0-STREAM' })
    let contents = ''
    for await (const part of stream) contents += part.text
    const status = await $.tool.call({ tool: 'mcp__aiops-m0__status' })
    const safe = child.exitCode === 0 && child.stdout === 'M0-STDIN' && !child.isStdoutTruncated
    return { text: 'M0-CHECK stdin=' + safe + ' exit=' + nonzero.exitCode +
      ' sleepRejected=' + timedOut + ' stream=' + (contents === 'M0-STREAM') +
      ' tool=' + (status.result === 'M0-OFFLINE') + ' fs=' + (file === 'M0-FIXTURE\n') +
      ' state=' + changed.isSet + ' store=' + storeOK, isTextDisplayOnly: true }
  })
}
