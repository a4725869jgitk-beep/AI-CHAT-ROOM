# AGENTS.md — working on AI聊天室

For AI coding agents modifying this repository. (Installing or operating it for a user? Read `docs/AGENT-INSTALL.md` and use `Agent.cmd` instead.)

## Stack and commands

- Node 24 (`>=24.19 <25`; uses built-in `node:sqlite` with FTS5), Fastify 5, React 19 + Vite, no other runtime services
- `npm ci` → `npm run build` (tsc + vite + PWA manifest) → `npm test` (`node --test test/*.test.mjs`, fully offline, ~1 min)
- `npm run check` = build + test. Keep it green; add a test for every behaviour change
- Windows host only for real use (DPAPI key vault, `.cmd` launchers). Tests run on Linux/macOS too

## Layout

| Path | What |
|---|---|
| `server/app.mjs` | HTTP routes: pairing/devices, rooms, turns (streaming via SSE), members, memory, snapshots, models |
| `server/store.mjs` | SQLite schema + additive migrations; member directory helpers; app name |
| `server/providers/` | User-added models: `models.mjs` (model rows, validation, history, examples), `ledger.mjs` (usage, limits, top-ups, reservations), `keys.mjs` (DPAPI key store), `http-connector.mjs` (OpenAI-compatible streaming), `cli-connector.mjs` (Claude Code / Grok CLI / Codex CLI; a reply ends at the CLI's final event), `messages.mjs` (prompt assembly), `index.mjs` (wiring + resolver) |
| `server/connectors/router.mjs` | Routes a member's turn to the mock or to the model's connector; per-model queue |
| `server/system/` | Backups/restore, personas (versioned), member contexts (multi-file import), media, rooms lifecycle, memory batches, transcript export |
| `server/security/` | Local sessions, Windows DPAPI vault |
| `server/network-config.mjs` | Exact-origin allowlist (`network.json`), additive phone origin |
| `app/` | React UI (`main.tsx` shell; panels per page: `ModelPanel`, `DevicePanel`/`PhoneQR`, `ContextPanel`, …) |
| `scripts/` | `agent.mjs` (the `Agent.cmd` JSON CLI), `provider-setup.mjs` (Setup-Providers), `phone-setup.mjs` (Setup-Phone), packaging (`package-portable.mjs`), launcher helpers (`*.ps1`) |
| `test/` | `node:test` suites |

## Invariants (do not break)

1. **Never delete user data.** Rooms/messages/members/models are archived or soft-deleted; model history, top-ups, persona and context versions are append-only; destructive purges back up first; restore goes to a new folder; launchers rename partial folders aside; `network.json` is copied before it changes.
2. **Nothing is preset.** No code may assume fixed member or model ids. Members and models are user-defined. Under `node --test` (`NODE_TEST_CONTEXT` set) the store seeds six neutral fixture members (`TEST_MEMBERS` in `server/store.mjs`); a real install starts empty. `MODEL_EXAMPLES` are form fill-ins only and carry no prices.
3. **Models are not tied to members.** A member's `config.provider` is a model id (or `mock`); the model row decides the model id and billing.
4. **Secrets never travel through the UI, the API or chat.** API keys are entered only in `Setup-Providers.cmd` (which reads the model list read-only from the database), encrypted with DPAPI, never backed up. Personas/memory reject secret-looking text.
5. **Real models need the local owner.** Adding, editing, topping up and assigning models require a loopback owner (the host's own window or `Agent.cmd`). Limits are the owner's choice per model (none / monthly USD with prices / calls per day or month) and are enforced before sending; top-ups only extend the current period. Phones need the model's explicit permission plus a first successful host send.
6. **Bounded turns.** Group rounds run members one after another; 自動接話 (`followUp` on a message) adds at most 6 more replies inside the same turn, stops on cancel or on a failed reply, and only uses members that this device could have sent to directly. Independent rounds never chain.
7. **No silent retries or fallbacks.** A reply is finished only on the service's final event (Claude `result`, Codex `turn.completed`, HTTP `[DONE]`/`finish_reason`); otherwise it is marked unfinished. A cancel is honoured before anything is started or sent, and the sender's device and model permission are checked again right before dispatch (after any queue wait). A searching model cannot use a USD budget (no enforceable bound on search cost). Priced requests reserve the worst-case cost (including web-search fees) before sending; failures map to fixed error codes (`app/error-text.ts` explains each in Chinese; `docs/TROUBLESHOOTING.md` lists them all — a test keeps them in sync).
8. **Loopback only.** The server binds 127.0.0.1; remote access is via a private HTTPS proxy (Tailscale Serve) plus an exact origin allowlist (`network.json` / `CHATROOM_ORIGINS`). External model URLs must be HTTPS; plain HTTP is allowed only for loopback model servers.
9. **Local agent access is loopback-only and revocable.** `Agent.cmd` authenticates with a per-run token (`<data>/agent-token.txt`, `x-agent-token` header) that is refused from any proxy or non-loopback address; it acts as the owner device `local-agent`, which the owner can revoke and only a human owner can re-allow. The CLI must never gain a way to enter API keys. Its stdout stays one ASCII-only JSON line.
10. **Prompt cache friendliness.** `messages.mjs` orders stable parts first (rules → persona → imported context → memory → conversation); the app name is never part of prompts. The imported-context window only changes when the owner imports.
11. **Docs are part of the product.** Every `Agent.cmd` command, every `.cmd` launcher and every error code must be documented (`test/docs.test.mjs`).
12. **Subscriptions are personal.** Official CLIs run unmodified, signed in through their own flow; the app never reads, stores or relays subscription credentials, and nothing may route other people's requests through a user's subscription. 網路搜尋 opens only the search tools (Claude: WebSearch/WebFetch; Codex: live web search) and stays off unless the user turns it on per model.

## Packaging

`node scripts/package-portable.mjs [--node-exe <win-x64 node.exe> --node-sha256 <official hash>] [--node-mode parts|embed]` after `npm run build`. Output goes to `release/` and is refused if it already exists. Dependencies ship as `runtime/node_modules.tar.gz` (unpacked on first start by `scripts/unpack-modules.ps1`); every other file is listed in `runtime/MANIFEST-SHA256.txt` and checked by `scripts/verify-files.ps1`.
