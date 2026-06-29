import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { Streamdown } from 'streamdown'
import { MCPAppResource } from '@tanstack/ai-react/mcp-apps'
import { useMcpAppBridge } from '@tanstack/ai-react'

import { useFretboardChat } from '#/lib/fretboard-chat'
import { chordToVoicing, parseChord } from '#/mcp/voicing'

// Recompute the seed voicing on the client from the tool-call arguments. This is
// the SAME pure function the server ran, so the seed is byte-identical — and it
// sidesteps the fact that the runtime exposes only the tool's text output (not
// its structuredContent) on the client message parts.
function seedFromArgs(args: any) {
  const chord = args?.chord
  if (typeof chord !== 'string') return undefined
  const parsed = parseChord(chord)
  return {
    chord: parsed.symbol,
    rootPc: parsed.rootPc,
    voicing: chordToVoicing(chord, typeof args.position === 'number' ? args.position : 0),
  }
}

const SANDBOX_ORIGIN =
  import.meta.env.VITE_SANDBOX_ORIGIN || 'http://localhost:3100'

const EXAMPLES = [
  'Show me a Cmaj7 voicing',
  'Show me an F#m barre chord',
  'Analyze the progression C Am F G',
]

function FretboardChat() {
  const [input, setInput] = useState('')
  const { messages, sendMessage, isLoading, stop } = useFretboardChat()

  // Stable per-session thread id for the bridge (not rendered → no hydration risk).
  const [threadId] = useState(() =>
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `thread-${Date.now()}`,
  )

  // The bridge brokers widget → host interactions: tool calls go to the
  // call-tool endpoint, prompts re-enter the chat, links open (allowlisted to
  // http/https/mailto — javascript: is rejected here, before onLink runs).
  // useMcpAppBridge keeps the bridge stable while always using the latest
  // sendMessage/onLink.
  const bridge = useMcpAppBridge({
    threadId,
    callEndpoint: '/api/mcp-app/call-tool',
    chat: { sendMessage: async (content) => void sendMessage(content) },
    onLink: (url) => window.open(url, '_blank', 'noopener'),
  })

  const send = (text: string) => {
    const t = text.trim()
    if (!t || isLoading) return
    sendMessage(t)
    setInput('')
  }

  return (
    <div className="mx-auto flex h-[calc(100vh-12rem)] min-h-[34rem] w-full max-w-3xl flex-col px-4">
      <div className="py-4">
        <h1 className="text-2xl font-bold">Fretboard Voicing Explorer</h1>
        <p className="text-sm text-[var(--muted,#8b949e)]">
          One MCP server, one <code>ui://</code> widget — rendered here and in
          Goose. Ask for a chord; drag a note on the fretboard to analyze the
          voice leading.
        </p>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pb-4">
        {messages.length === 0 && (
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                onClick={() => send(ex)}
                className="rounded-md border border-[var(--line,#2a323c)] px-3 py-2 text-sm hover:border-[var(--fret,#6b7785)]"
              >
                {ex}
              </button>
            ))}
          </div>
        )}

        {messages.map((message: any) => {
          // Correlate ui-resource parts with their tool-call arguments so we
          // can seed the widget with the computed voicing (via toolInput).
          const argsByCallId = new Map<string, any>()
          for (const part of message.parts) {
            if (part?.type === 'tool-call' && part.id) {
              argsByCallId.set(part.id, part.arguments)
            }
          }

          return (
            <div
              key={message.id}
              className={`rounded-lg p-3 ${
                message.role === 'assistant'
                  ? 'bg-[var(--chip-bg,#171c22)]'
                  : 'bg-transparent'
              }`}
            >
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted,#8b949e)]">
                {message.role}
              </div>
              {message.parts.map((part: any, i: number) => {
                if (part?.type === 'text' && part.content) {
                  return (
                    <div key={i} className="prose prose-sm max-w-none">
                      <Streamdown>{part.content}</Streamdown>
                    </div>
                  )
                }
                if (part?.type === 'ui-resource') {
                  const seed = seedFromArgs(argsByCallId.get(part.toolCallId))
                  return (
                    <div key={part.toolCallId} className="my-3">
                      <MCPAppResource
                        part={part}
                        bridge={bridge}
                        sandbox={{ url: new URL(SANDBOX_ORIGIN) }}
                        toolInput={seed ?? undefined}
                      />
                    </div>
                  )
                }
                return null
              })}
            </div>
          )
        })}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          send(input)
        }}
        className="sticky bottom-0 border-t border-[var(--line,#2a323c)] bg-[var(--header-bg,#0f1216)] py-3"
      >
        <div className="flex items-center gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder='Try "Show me a Cmaj7 voicing"'
            disabled={isLoading}
            className="flex-1 rounded-md border border-[var(--line,#2a323c)] bg-transparent px-3 py-2 text-sm outline-none"
          />
          {isLoading ? (
            <button
              type="button"
              onClick={stop}
              className="rounded-md border border-[var(--line,#2a323c)] px-4 py-2 text-sm"
            >
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="rounded-md bg-[var(--dot,#2f81f7)] px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              Send
            </button>
          )}
        </div>
      </form>
    </div>
  )
}

export const Route = createFileRoute('/fretboard')({
  component: FretboardChat,
})
