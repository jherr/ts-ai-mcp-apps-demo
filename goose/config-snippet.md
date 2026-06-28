# Adding the Fretboard server to Goose (host #2)

Goose consumes the **same** `/api/mcp` Streamable HTTP server the TanStack app
hosts. This is the cross-host portability claim: one server, one `ui://` widget,
two hosts.

> Verified against **Goose Desktop v1.39.0** (macOS app at `/Applications/Goose.app`).
> Goose Desktop reads `~/.config/goose/config.yaml` — the same file the `goose`
> CLI uses. (On this machine Goose is the desktop app, not the `goose` CLI.)

## 1. Make sure the app is running

```bash
pnpm dev          # starts the app + the sandbox proxy
```

Note the port the app prints. It tries **3000** first and falls back to **3001**
etc. if taken. Use the actual port below (examples assume `3000`).

## 2A. Add the extension via the config file

Add this block under `extensions:` in `~/.config/goose/config.yaml`
(mirrors the existing `streamable_http` entries):

```yaml
extensions:
  fretboard:
    enabled: true
    type: streamable_http
    name: fretboard
    uri: http://localhost:3000/api/mcp   # match the app's actual port
    envs: {}
    env_keys: []
    headers: {}
    timeout: 300
    bundled: null
    available_tools: []
```

## 2B. …or via the Goose Desktop UI

Settings → Extensions → **Add** → **Remote / Streamable HTTP** → Name `fretboard`,
URL `http://localhost:3000/api/mcp`, no auth header.

## 3. Restart Goose Desktop

Quit and reopen the app so it picks up the new extension.

## 4. Try the same chord

Ask Goose: **"Show me a Cmaj7 voicing."** Goose calls `show_voicing` on the same
server and renders the **same** `ui://fretboard/voicing` widget inside Goose,
seeded with the same computed voicing.

- Goose narrates with **its own** provider/model (this machine's Goose uses
  `ollama` / `gpt-oss:20b`), while the TanStack host narrates with Claude — same
  tool result, different narration.
- Dragging a note calls `evaluate_voicing` and returns a **byte-identical**
  analysis to the TanStack host (the tool is pure and host-agnostic).
- A `javascript:` link is rejected by Goose's scheme allowlist, exactly as in the
  TanStack host.

## Notes

- Auth is off for the demo. For production, add an `Authorization` header here and
  an OAuth 2.1 bearer check on the server (`src/mcp/server.ts`) — neither changes
  the widget or the `ui://` contract.
- If Goose can't reach the server, confirm the port and that `pnpm dev` is
  running; `curl http://localhost:3000/api/mcp` should respond (405/JSON), not
  connection-refused.
