/**
 * /api/fretboard/chat — the chat route.
 *
 * The app consuming its OWN MCP server: it creates an @tanstack/ai-mcp client
 * pointed at this same app's /api/mcp, hands the discovered tools to chat(), and
 * streams the result back as SSE. When show_voicing runs, @tanstack/ai-mcp
 * stamps the tool's ui:// link and the runtime reconciles it into a
 * UIResourcePart on the assistant message.
 *
 * MCP tool execution is server-side only — createMCPClient lives here, never in
 * the browser.
 */

import { createFileRoute } from '@tanstack/react-router'
import { chat, maxIterations, toServerSentEventsResponse } from '@tanstack/ai'
import { anthropicText } from '@tanstack/ai-anthropic'
import { createMCPClient } from '@tanstack/ai-mcp'

import { SERVER_ID } from '#/mcp/server'

const SYSTEM_PROMPT = `You are a guitar voicing assistant.

- When the user asks to SEE, SHOW, or PLAY a chord, call show_voicing with the
  chord symbol. It renders an interactive fretboard inline — do NOT describe the
  shape in text yourself; let the widget do it. Add a one-sentence intro.
- For questions about how one voicing moves to another, call evaluate_voicing.
- For a chord progression, call analyze_progression.
- When asked "what comes next", suggest a chord and offer to show it.`

export const Route = createFileRoute('/api/fretboard/chat')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const requestSignal = request.signal
        if (requestSignal.aborted) return new Response(null, { status: 499 })

        const abortController = new AbortController()
        let mcp: Awaited<ReturnType<typeof createMCPClient>> | undefined

        try {
          const { messages } = await request.json()

          // Connect to our OWN MCP server, on whatever origin this request hit
          // (port-agnostic). prefix === SERVER_ID keeps widget routing correct.
          const origin = new URL(request.url).origin
          mcp = await createMCPClient({
            transport: { type: 'http', url: `${origin}/api/mcp` },
            prefix: SERVER_ID,
            name: 'fretboard-host',
            version: '1.0.0',
          })

          const stream = chat({
            adapter: anthropicText('claude-sonnet-4-6'),
            systemPrompts: [SYSTEM_PROMPT],
            agentLoopStrategy: maxIterations(5),
            messages,
            mcp: { clients: [mcp] },
            abortController,
          })

          return toServerSentEventsResponse(stream, { abortController })
        } catch (error: any) {
          if (error?.name === 'AbortError' || abortController.signal.aborted) {
            return new Response(null, { status: 499 })
          }
          await mcp?.close().catch(() => {})
          return new Response(
            JSON.stringify({ error: 'Failed to process chat request' }),
            { status: 500, headers: { 'Content-Type': 'application/json' } },
          )
        }
      },
    },
  },
})
