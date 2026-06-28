// Sandbox proxy origin (host #1's separate-origin iframe sandbox).
//
// Serves the @mcp-ui/client sandbox proxy page (src/sandbox/sandbox_proxy.html)
// on its OWN origin (default http://localhost:3100), separate from the app on
// :3000. The separate origin is the whole point: the fretboard widget iframe is
// sandboxed exactly as a third-party widget would be, matching how Goose
// sandboxes it. Same-origin rendering would teach an insecure pattern.
//
// The proxy is the canonical mcp-ui relay (fetched from proxy.mcpui.dev, the
// build @mcp-ui/client@7.1.1 is paired with). @mcp-ui/client's AppFrame loads
// this page with `?contentType=rawhtml`, hands it the widget HTML over
// postMessage, and the page relays the MCP Apps protocol both ways.
//
// It must answer EVERY path/query with the proxy HTML, because AppFrame appends
// its own query string to the configured sandbox URL.

import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const PROXY_HTML = readFileSync(
  join(__dirname, '..', 'src', 'sandbox', 'sandbox_proxy.html'),
  'utf8',
)

const PORT = Number(process.env.SANDBOX_PORT ?? 3100)

const server = createServer((req, res) => {
  // The proxy page is the only thing this origin serves. It is loaded as an
  // iframe document, so it must NOT send X-Frame-Options/DENY (we send none).
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(PROXY_HTML)
})

server.listen(PORT, () => {
  console.log(`[sandbox] proxy origin listening on http://localhost:${PORT}`)
})
