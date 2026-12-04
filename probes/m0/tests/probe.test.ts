import { expect, test } from 'claude-code/testing'

test('registration has only one closed-schema tool and the local probes', async ($, on) => {
  const tools: string[] = []
  const commands: string[] = []
  on('tool.register', (_, e) => {
    expect(e.inputSchema).toEqual({ type: 'object', properties: {}, additionalProperties: false })
    tools.push(e.name)
    return { value: { tool: 'mcp__aiops-m0__status' } }
  })
  on('command.register', (_, e) => { commands.push(e.name); return { value: { command: e.name } } })
  on('session.start', () => ({ cwd: '/fixture' }))
  await $.session.start({ cwd: '/fixture', surface: 'terminal', isInteractive: true })
  expect(tools).toEqual(['status'])
  expect(commands.sort()).toEqual(['aiops-cancel','aiops-check','aiops-deadline','aiops-m0'])
})

test('tool returns a constant without host services', async ($) => {
  expect((await $.tool.call({ tool: 'mcp__aiops-m0__status' })).result).toBe('M0-OFFLINE')
})

test('unplaced pane falls back to display-only text', async ($, on) => {
  on('ui.open', () => ({ value: { isPlaced: false, reason: 'test: no surface' } }))
  const out = await $.command.run({ command: 'aiops-m0', args: '',
    origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
  expect(out.text).toBe('M0-OFFLINE: pane unavailable')
  expect(out.isTextDisplayOnly).toBe(true)
})

test('pane tree uses the placement supplied by the host', async ($) => {
  for (const placement of ['inline', 'dock'] as const) {
    const view = await $.ui.mount({
      surface: 'terminal', component: 'Pane', plugin: 'aiops-m0', requestId: 'aiops-m0',
      viewport: { columns: 160, rows: 40 },
      props: { title: 'Probe', isFocused: true, placement, bodyColumns: 60,
        scroll: { offset: 0, bodyRows: 10 }, view: {} },
    })
    expect(await view.find({ type: 'Text', text: 'M0-PANE-' + placement + ' | No targets' })).toBeDefined()
    await view.unmount()
  }
})
