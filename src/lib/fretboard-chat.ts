import {
  createChatClientOptions,
  fetchServerSentEvents,
  useChat,
} from '@tanstack/ai-react'
import type { InferChatMessages } from '@tanstack/ai-react'

// The MCP tools execute server-side (in /api/fretboard/chat), so the client
// declares no tools here — it just consumes the SSE stream, whose assistant
// messages carry reconciled `ui-resource` parts.
const chatOptions = createChatClientOptions({
  connection: fetchServerSentEvents('/api/fretboard/chat'),
})

export type FretboardMessages = InferChatMessages<typeof chatOptions>

export const useFretboardChat = () => useChat(chatOptions)
