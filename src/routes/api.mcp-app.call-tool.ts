/**
 * /api/mcp-app/call-tool — the bridge call endpoint.
 *
 * The fretboard widget (running in the sandboxed iframe) cannot talk to the MCP
 * server directly. Its interactive tool calls are brokered by
 * createMcpAppBridge, which POSTs here. We validate the tool is allowed to be
 * called from a widget, run it against the MCP server, and return the result.
 *
 * Contract expected by createMcpAppBridge: respond { ok: true, result } or
 * { ok: false, error }.
 */

import { createFileRoute } from '@tanstack/react-router'
import { createMCPClient } from '@tanstack/ai-mcp'

import { SERVER_ID } from '#/mcp/server'

// Only safe, pure tools may be invoked from inside a widget. show_voicing and
// analyze_progression are model-driven; the widget only ever needs the pure
// voice-leading compute.
const WIDGET_ALLOWED_TOOLS = new Set(['evaluate_voicing'])

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export const Route = createFileRoute('/api/mcp-app/call-tool')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let mcp: Awaited<ReturnType<typeof createMCPClient>> | undefined
        try {
          const { toolName, args } = (await request.json()) as {
            threadId?: string
            serverId?: string
            toolName: string
            args?: Record<string, unknown>
            messageId?: string
          }

          if (!WIDGET_ALLOWED_TOOLS.has(toolName)) {
            return json({ ok: false, error: `Tool "${toolName}" is not allowed from a widget.` })
          }

          const origin = new URL(request.url).origin
          mcp = await createMCPClient({
            transport: { type: 'http', url: `${origin}/api/mcp` },
            prefix: SERVER_ID,
            name: 'fretboard-bridge',
            version: '1.0.0',
          })
          const result = await mcp.callTool(toolName, args ?? {})
          return json({ ok: true, result })
        } catch (error: any) {
          return json({ ok: false, error: String(error?.message ?? error) })
        } finally {
          await mcp?.close().catch(() => {})
        }
      },
    },
  },
})
