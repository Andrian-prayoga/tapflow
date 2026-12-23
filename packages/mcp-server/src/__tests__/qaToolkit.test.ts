import { describe, it, expect, vi } from 'vitest'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { registerTools } from '../tools.js'
import type { TapflowClient } from '../client.js'

async function createConnectedClient(mockClient: Partial<TapflowClient>) {
  const server = new McpServer({ name: 'tapflow-test', version: '0.0.0' })
  registerTools(server, {
    reconnectIfClosed: async () => {},
    releasedByReconnect: () => undefined,
    listDevices: async () => [{ platform: 'android', devices: [{ sessionId: 'sess-1' }] }],
    ...mockClient,
  } as unknown as TapflowClient)
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  const client = new Client({ name: 'test-client', version: '0.0.0' })
  await client.connect(b)
  return client
}

describe('MCP qa_toolkit & query_ui_tree guardrails', () => {
  it('lists personas and generates mission briefs via qa_toolkit', async () => {
    const client = await createConnectedClient({})
    const personasRes = await client.callTool({
      name: 'qa_toolkit',
      arguments: { action: 'list_personas', platform: 'ios' },
    })
    const parsed = JSON.parse((personasRes.content as { text: string }[])[0]!.text) as { count: number }
    expect(parsed.count).toBe(10)

    const briefRes = await client.callTool({
      name: 'qa_toolkit',
      arguments: { action: 'mission_brief', briefKind: 'explore', personaId: 'sven', appId: 'com.demo.app' },
    })
    expect((briefRes.content as { text: string }[])[0]!.text).toContain('Persona: sven (ios)')
  })

  it('audits accessibility on the active session via qa_toolkit', async () => {
    const client = await createConnectedClient({
      queryUITreeWithTurn: vi.fn(async () => ({
        elements: [
          { role: 'button', label: '', enabled: true, frame: { x: 0.2, y: 0.3, width: 0.05, height: 0.04 } },
        ],
      })) as unknown as TapflowClient['queryUITreeWithTurn'],
    })
    const res = await client.callTool({
      name: 'qa_toolkit',
      arguments: { action: 'audit_a11y', sessionId: 'sess-1', platform: 'android', viewportWidth: 400, viewportHeight: 800 },
    })
    const parsed = JSON.parse((res.content as { text: string }[])[0]!.text) as {
      unnamedControls: unknown[]
      smallTouchTargets: unknown[]
    }
    expect(parsed.unnamedControls).toHaveLength(1)
    expect(parsed.smallTouchTargets).toHaveLength(1)
  })

  it('attaches crashDialog warning on query_ui_tree when an OS crash dialog appears', async () => {
    const client = await createConnectedClient({
      queryUITreeWithTurn: vi.fn(async () => ({
        elements: [
          { role: 'text', label: 'MyApp keeps stopping', enabled: true, frame: { x: 0.1, y: 0.4, width: 0.8, height: 0.1 } },
        ],
      })) as unknown as TapflowClient['queryUITreeWithTurn'],
    })
    const res = await client.callTool({
      name: 'query_ui_tree',
      arguments: { sessionId: 'sess-1' },
    })
    const parsed = JSON.parse((res.content as { text: string }[])[0]!.text) as { crashDialog?: string }
    expect(parsed.crashDialog).toBe('MyApp keeps stopping')
  })
})
