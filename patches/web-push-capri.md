# Web Push notification text and icons

## Upstream limitation

- The agent-finished push body is a fixed string ("An agent completed its response.") even at the detailed level. `src/gateway/event-web-push.ts` only adds a completion label or the agent name. The code comment says "never infer a title from content", so upstream never shows the reply.
- The badge is `favicon-32.png`, a colour favicon. Android renders it as a blob.
- The agent icon is capped at 32 or 24 px by `readGatewayAvatarNotificationIcon` (`src/gateway/assistant-avatar-thumbnail.runtime.ts`). It looks pixelated on a phone.

## What the patch changes

Every change is marked `//Capri:`.

1. `src/gateway/event-web-push.ts`: the agent-finished notification carries a `detailedBody`, the cleaned final reply (sanitized, whitespace collapsed, 150 characters). Devices on the detailed level get that text, with the same label prefix as before. Identified and private devices keep the fixed body.
2. `src/gateway/event-web-push.test.ts`: tests for the detailed reply text, the unchanged identified and private bodies, and the fallback when there is no reply text.
3. `ui/public/sw.js`: the badge is `notification-badge.png` (white silhouette). The icon is always `notification-icon.png` (192 px). The 32 px avatar data-URL branch is removed.


## Round 2 (2026-12-03): agent name, Spanish copy, Capri icons

- `src/gateway/event-web-push.ts`, marked `//Capri:`: notifications carry an optional `namedTitle`. Outside the private level the title uses the agent identity name from config (`agents.entries.<id>.identity.name`, e.g. "Capri ha terminado"); private devices and agents without a name keep the generic "OpenClaw …" title. When the title names the agent, the body drops the `<agentId>: ` prefix. All copy is Spanish (question, agent finished, scheduled task failed, mention).
- `src/gateway/approval-web-push.ts`, marked `//Capri:`: same for approvals ("Capri pide aprobación", "Aprobación actualizada"), Spanish bodies.
- Tests: `event-web-push.test.ts` and `approval-web-push.test.ts` expect the Spanish copy; one new test each for the named title.
- `ui/public/notification-badge.png`: white visor-with-eyes silhouette (96×96) from Alex's eyes art; `notification-icon.png`: Alex's face art, 192×192.
- `ui/public/app-icon-192.png`, `app-icon-512.png`, `app-icon-maskable-512.png`: app icon from Alex's square art (deskewed, cropped). `ui/public/manifest.webmanifest` now names the app "Capri" and lists only these icons. `ui/index.html` title is "Capri".

Upstream check: `grep -n '"OpenClaw agent finished"' src/gateway/event-web-push.ts` — if it is back, the merge dropped this round.

Build note: on nasito run tests and builds in a capped user scope, never inside openclaw.service:
`systemd-run --user --scope -p MemoryMax=… -p MemorySwapMax=0 …`, vitest with `--pool=forks --maxWorkers=1`. An uncapped vitest froze the machine on 2026-12-03.
