/**
 * /api/mcp — the Streamable HTTP MCP server endpoint.
 *
 * Served straight from a TanStack Start route using the MCP SDK's
 * Web-standard transport (Request -> Response), so the same endpoint works for
 * BOTH consumers: the app's own chat route (via @tanstack/ai-mcp) and Goose.
 *
 * Stateless mode: a fresh McpServer + transport per request. No session state
 * is kept between requests, which is the simplest correct model for a demo and
 * for serverless deploys. (Auth is off; an OAuth 2.1 bearer check would slot in
 * here without touching the widget — see server.ts.)
 */

import { createFileRoute } from '@tanstack/react-router'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'

import { createFretboardMcpServer } from '#/mcp/server'

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, mcp-session-id, mcp-protocol-version, last-event-id, authorization',
  'Access-Control-Expose-Headers': 'mcp-session-id, mcp-protocol-version',
}

function withCors(response: Response): Response {
  const headers = new Headers(response.headers)
  for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v)
  // Preserve the (possibly streaming) body and status.
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

async function handleMcp(request: Request): Promise<Response> {
  // Concise request log so cross-host traffic is visible: any MCP client (this
  // app's chat route AND Goose) shows up here as it initializes and calls tools.
  try {
    const peek: any = await request.clone().json()
    const tool = peek?.params?.name ? ` ${peek.params.name}` : ''
    if (peek?.method) console.log(`[mcp] ${peek.method}${tool}`)
  } catch {
    // GET/SSE or empty body — nothing to log.
  }

  // Stateless: new server + transport per request (sessionIdGenerator omitted).
  const server = createFretboardMcpServer()
  const transport = new WebStandardStreamableHTTPServerTransport()
  await server.connect(transport)
  const response = await transport.handleRequest(request)
  return withCors(response)
}

export const Route = createFileRoute('/api/mcp')({
  server: {
    handlers: {
      POST: ({ request }) => handleMcp(request),
      GET: ({ request }) => handleMcp(request),
      DELETE: ({ request }) => handleMcp(request),
      OPTIONS: () => new Response(null, { status: 204, headers: CORS_HEADERS }),
    },
  },
})
