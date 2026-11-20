# Worker failures show the end of stderr, and the whole stderr is logged

## Upstream bug

When a node worker process exits with an error, the Gateway shows only the first 400 characters of its redacted stderr, and logs nothing else:

- `src/gateway/worker-environments/worker-turn-payload.ts`, `parseWorkerTurnProcessResult`: `truncateUtf16Safe(redactSensitiveText(stderr...), 400)`.
- The first characters are usually warnings, e.g. "[tools] effective session tool catalog contains 91 tools ... exceeds the advisory 64-tool threshold", so the real error, which comes last, is cut off.
- Example on 2026-11-18: UI and gateway.log showed "... [agents/code-mode] Code Mode execution failed sessionId=... sessionKey=worker:764b92". The full text, found only in the node's `state/state/openclaw.sqlite` (`node_worker_turns.error_text`), ended with "failurePhase=host ... worker admission rejected: invalid-frame".

No upstream issue opened (our decision).

## What the patch changes

Only `src/gateway/worker-environments/worker-turn-payload.ts`, marked `//Capri:`:

1. The whole redacted, whitespace-collapsed stderr is written to the Gateway log with `logWarn` ("worker process stderr (exit N): ...").
2. The failure message keeps the last 2000 characters (`WORKER_STDERR_DETAIL_MAX_LENGTH`), prefixed with "…" when cut, instead of the first 400.

## How to check whether upstream fixed it

- `grep -n "400" src/gateway/worker-environments/worker-turn-payload.ts`: if `parseWorkerTurnProcessResult` still truncates the head to 400 characters, the bug is still there.
- Live check: a failed node turn should show the real error at the end of "Cloud worker process failed before completing the turn: ...".

## Where else to find the full worker error

On the node: `state/state/openclaw.sqlite`, tables `node_worker_turns` and `node_worker_launches`, column `error_text`.
