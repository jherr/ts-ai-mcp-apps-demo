/**
 * The Fretboard Voicing Explorer MCP server.
 *
 * One server, three tools, consumed by TWO hosts (the TanStack app's own chat
 * route via @tanstack/ai-mcp, and Goose) over the same Streamable HTTP endpoint
 * at /api/mcp. The `ui://` fretboard widget is authored once here and is
 * host-agnostic.
 *
 *   show_voicing        — UI tool: returns a ui:// fretboard + text fallback.
 *   evaluate_voicing    — pure compute: voice-leading analysis (portability
 *                         anchor; byte-identical across hosts).
 *   analyze_progression — plain text analysis.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { getAdapterMimeType, wrapHtmlWithAdapters } from '@mcp-ui/server'
import { z } from 'zod'
// Vite ?raw import: the widget bundle is inlined as a string at build time.
import fretboardHtmlRaw from './widget/fretboard.html?raw'

import {
  analyzeProgression,
  chordToVoicing,
  describeVoicing,
  evaluateVoicing,
  parseChord,
  type Voicing,
} from './voicing'

/**
 * serverId: the pool prefix used to route a widget's interactive tool calls
 * back to the right MCP server. There's only one server today, but keeping the
 * id explicit means adding a second server later won't break widget routing.
 */
export const SERVER_ID = 'fretboard'

/** The single ui:// resource URI for the fretboard widget. */
export const UI_URI = 'ui://fretboard/voicing'

// The widget speaks the simple mcp-ui postMessage protocol. The "mcp-apps"
// adapter injects a runtime that translates that to/from the MCP Apps
// (ext-apps) protocol BOTH hosts speak — this is what makes "one widget, two
// hosts" real. The adapter also fixes the mimeType to text/html;profile=mcp-app.
const ADAPTERS = { mcpApps: { enabled: true } } as const
const WIDGET_HTML = wrapHtmlWithAdapters(fretboardHtmlRaw, ADAPTERS)
export const WIDGET_MIME =
  getAdapterMimeType(ADAPTERS) ?? 'text/html;profile=mcp-app'

// ---- zod schemas (shared by tools) ----------------------------------------

const StringVoicingSchema = z.union([
  z.null(),
  z.object({
    fret: z.number().int().min(0).max(24),
    finger: z.number().int().min(1).max(4).optional(),
  }),
])

const VoicingSchema = z
  .array(StringVoicingSchema)
  .length(6)
  .describe('Six strings low→high (E A D G B e); null = muted.')

/** Build the structured seed payload the widget reads to draw itself. */
export function buildVoicingPayload(chord: string, position = 0) {
  const parsed = parseChord(chord)
  const voicing = chordToVoicing(chord, position)
  return {
    chord: parsed.symbol,
    root: parsed.root,
    rootPc: parsed.rootPc,
    quality: parsed.quality,
    position,
    voicing,
    description: describeVoicing(parsed.symbol, voicing),
  }
}

/**
 * Construct a fresh McpServer with all three tools and the ui:// resource.
 * In stateless Streamable HTTP mode we build one per request.
 */
export function createFretboardMcpServer(): McpServer {
  const server = new McpServer(
    { name: 'fretboard-voicing-explorer', version: '1.0.0' },
    {
      instructions:
        'Guitar voicing tools. Use show_voicing to display an interactive ' +
        'fretboard for a chord; evaluate_voicing for voice-leading analysis ' +
        'between two voicings; analyze_progression for a chord sequence.',
    },
  )

  // The ui:// resource. The reconciler (and Goose) fetch this by URI after
  // seeing the tool's _meta.ui.resourceUri link. The returned content.uri MUST
  // equal UI_URI so the host matches it to the link.
  //
  // AUTH NOTE: this demo serves the resource unauthenticated. In production an
  // OAuth 2.1 bearer check would slot in here (and on the tool handlers) without
  // changing the widget HTML or the ui:// contract.
  server.registerResource(
    'fretboard-widget',
    UI_URI,
    {
      title: 'Interactive fretboard',
      description: 'A draggable 6-string fretboard voicing widget.',
      mimeType: WIDGET_MIME,
    },
    async () => ({
      contents: [
        {
          uri: UI_URI,
          mimeType: WIDGET_MIME,
          text: WIDGET_HTML,
          _meta: {
            // Frame-size hint honored by hosts that support it.
            'mcpui.dev/ui-preferred-frame-size': ['680px', '560px'],
          },
        },
      ],
    }),
  )

  // show_voicing — UI tool. Links to the ui:// resource via _meta. Returns a
  // mandatory text + structured fallback so text-only hosts still work.
  server.registerTool(
    'show_voicing',
    {
      title: 'Show chord voicing',
      description:
        'Display an interactive fretboard for a chord (e.g. "Cmaj7"), seeded ' +
        'with a computed voicing. Optional position selects among shapes.',
      inputSchema: {
        chord: z.string().describe('Chord symbol, e.g. "Cmaj7", "F#m", "G7".'),
        position: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe('Voicing/shape index (0 = lowest, most playable).'),
      },
      _meta: {
        // Read by @tanstack/ai-mcp to link this tool to its ui:// resource.
        ui: { resourceUri: UI_URI },
        // Read by Goose / Apps SDK hosts for the same purpose.
        'openai/outputTemplate': UI_URI,
      },
    },
    async ({ chord, position }) => {
      const payload = buildVoicingPayload(chord, position ?? 0)
      return {
        content: [{ type: 'text', text: payload.description }],
        structuredContent: payload,
      }
    },
  )

  // evaluate_voicing — PURE compute. No ui:// resource. This result must be
  // byte-identical across hosts (it's the demo's portability anchor).
  server.registerTool(
    'evaluate_voicing',
    {
      title: 'Evaluate voice leading',
      description:
        'Analyze the voice leading from a previous voicing to a new one: ' +
        'which voices moved, common tones, total movement, smoothness, leaps.',
      inputSchema: {
        voicing: VoicingSchema,
        previous: VoicingSchema.optional(),
      },
    },
    async ({ voicing, previous }) => {
      const analysis = evaluateVoicing({
        voicing: voicing as Voicing,
        previous: previous as Voicing | undefined,
      })
      return {
        content: [{ type: 'text', text: JSON.stringify(analysis) }],
        structuredContent: analysis,
      }
    },
  )

  // analyze_progression — plain tool the model narrates.
  server.registerTool(
    'analyze_progression',
    {
      title: 'Analyze progression',
      description:
        'Analyze the voice leading across a chord progression, e.g. ' +
        '["C","Am","F","G"].',
      inputSchema: {
        chords: z.array(z.string()).min(1).describe('Chord symbols in order.'),
      },
    },
    async ({ chords }) => {
      const analysis = analyzeProgression({ chords })
      return {
        content: [{ type: 'text', text: analysis.summary }],
        structuredContent: analysis,
      }
    },
  )

  return server
}
