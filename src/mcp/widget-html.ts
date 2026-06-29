// The wrapped fretboard widget HTML + its mime, in a module that is safe to
// import from BOTH the server (src/mcp/server.ts) and the client (the test
// harness route). Only depends on @mcp-ui/server's pure string helpers and the
// ?raw widget import — no MCP SDK, no Node APIs.

import { getAdapterMimeType, wrapHtmlWithAdapters } from '@mcp-ui/server'
import fretboardHtmlRaw from './widget/fretboard.html?raw'

/** The single ui:// resource URI for the fretboard widget. */
export const UI_URI = 'ui://fretboard/voicing'

// The "mcp-apps" adapter translates the widget's mcp-ui postMessage protocol
// to/from the MCP Apps (ext-apps) protocol both hosts speak.
const ADAPTERS = { mcpApps: { enabled: true } } as const

export const WIDGET_HTML = wrapHtmlWithAdapters(fretboardHtmlRaw, ADAPTERS)
export const WIDGET_MIME =
  getAdapterMimeType(ADAPTERS) ?? 'text/html;profile=mcp-app'
