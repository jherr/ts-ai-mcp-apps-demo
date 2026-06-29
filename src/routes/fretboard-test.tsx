// TEMP debug harness: renders the fretboard widget via MCPAppResource with a
// hardcoded part + seed and NO chat/SSE, so the page reaches idle and the
// widget↔adapter↔proxy↔AppBridge handshake can be observed in isolation.

import { useMemo, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { MCPAppResource } from '@tanstack/ai-react/mcp-apps'
import { createMcpAppBridge } from '@tanstack/ai-client'

import { UI_URI, WIDGET_HTML, WIDGET_MIME } from '#/mcp/widget-html'
import { chordToVoicing, parseChord } from '#/mcp/voicing'

const SANDBOX_ORIGIN =
  import.meta.env.VITE_SANDBOX_ORIGIN || 'http://localhost:3100'

function FretboardTest() {
  const [threadId] = useState(() => 'test-thread')

  const part = useMemo(
    () => ({
      type: 'ui-resource' as const,
      resource: { uri: UI_URI, mimeType: WIDGET_MIME, text: WIDGET_HTML },
      serverId: 'fretboard',
      toolCallId: 'test-call',
      toolName: 'show_voicing',
    }),
    [],
  )

  const seed = useMemo(() => {
    const parsed = parseChord('Cmaj7')
    return {
      chord: parsed.symbol,
      rootPc: parsed.rootPc,
      voicing: chordToVoicing('Cmaj7', 0),
    }
  }, [])

  const bridge = useMemo(
    () =>
      createMcpAppBridge({
        threadId,
        callEndpoint: '/api/mcp-app/call-tool',
        chat: {
          sendMessage: async (content: string) => {
            // eslint-disable-next-line no-console
            console.log('[TEST] prompt:', content)
          },
        },
        onLink: (url: string) => {
          // eslint-disable-next-line no-console
          console.log('[TEST] link:', url)
        },
      }),
    [threadId],
  )

  return (
    <div className="mx-auto max-w-3xl p-4">
      <h1 className="mb-2 text-xl font-bold">Fretboard widget — isolated test</h1>
      <p className="mb-4 text-sm opacity-70">
        Hardcoded Cmaj7 seed, real bridge, no chat. Seed:{' '}
        {JSON.stringify(seed.voicing)}
      </p>
      <MCPAppResource
        part={part}
        bridge={bridge}
        sandbox={{ url: new URL(SANDBOX_ORIGIN) }}
        toolInput={seed}
      />
    </div>
  )
}

export const Route = createFileRoute('/fretboard-test')({
  component: FretboardTest,
})
