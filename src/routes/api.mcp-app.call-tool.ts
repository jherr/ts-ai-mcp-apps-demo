/**
 * /api/mcp-app/call-tool — the bridge call endpoint.
 *
 * The fretboard widget's interactive tool calls are brokered by the host bridge,
 * which POSTs an McpAppCallRequest here. We mount the official
 * `createMcpAppCallHandler` (@tanstack/ai-mcp/apps) over our own MCP server: it
 * resolves the server by `serverId`, reconnects per-call (stateless), enforces
 * that the server actually exposes the tool, and proxies `callTool`.
 *
 * The handler's built-in allowlist already rejects any tool the server doesn't
 * expose; `allowTool` narrows it further so a widget may ONLY call the pure
 * `evaluate_voicing` compute (never the model-driven show_voicing /
 * analyze_progression).
 */

import { createFileRoute } from '@tanstack/react-router'
import { createMCPClient } from '@tanstack/ai-mcp'
import { createMcpAppCallHandler } from '@tanstack/ai-mcp/apps'

import { SERVER_ID } from '#/mcp/server'

function isArgsRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

export const Route = createFileRoute('/api/mcp-app/call-tool')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: {
          threadId?: unknown
          serverId?: unknown
          toolName?: unknown
          args?: unknown
          messageId?: unknown
        }
        try {
          body = await request.json()
        } catch {
          return new Response('Bad request', { status: 400 })
        }
        if (
          typeof body.threadId !== 'string' ||
          typeof body.toolName !== 'string'
        ) {
          return new Response('threadId and toolName are required', {
            status: 400,
          })
        }

        const origin = new URL(request.url).origin
        const client = await createMCPClient({
          transport: { type: 'http', url: `${origin}/api/mcp` },
          prefix: SERVER_ID,
        })
        const handler = createMcpAppCallHandler({
          clients: client,
          allowTool: (req) => req.toolName === 'evaluate_voicing',
        })

        try {
          const result = await handler({
            threadId: body.threadId,
            serverId:
              typeof body.serverId === 'string' ? body.serverId : undefined,
            toolName: body.toolName,
            args: isArgsRecord(body.args) ? body.args : undefined,
            messageId:
              typeof body.messageId === 'string' ? body.messageId : undefined,
          })
          return Response.json(result)
        } finally {
          // The handler reconnects its own per-call client; this one is only
          // read for its descriptor (getInfo()), so close it to avoid leaks.
          await client.close().catch(() => {})
        }
      },
    },
  },
})
