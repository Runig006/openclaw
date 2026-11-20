# Worker payload limit raised to 16 MB

## Upstream bug

Upstream caps every worker protocol message (transcript commits, tool results, live events) at 64 KB through `WORKER_PROTOCOL_MAX_PAYLOAD_BYTES`, although the worker websocket already accepts 25 MB (`WORKER_PROTOCOL_MAX_MEDIA_PAYLOAD_BYTES`).

- On node (worker) sessions, a long model response fails with "Worker inference result exceeds the transcript message limit" and the turn's output is lost.
- Large tool results are dropped the same way.

## What the patch changes

- `packages/gateway-protocol/src/schema/worker-protocol-primitives.ts`, marked `//Capri:`: `WORKER_PROTOCOL_MAX_PAYLOAD_BYTES` goes from `64 * 1024` to `16 * 1024 * 1024`.
- Compiled validators must be regenerated: `node --import ./scripts/tsx.mjs scripts/generate-gateway-validators.mts`. This changes `compiled/protocol.generated/predicates.js`.

## How to check whether upstream fixed it

- `grep -n "WORKER_PROTOCOL_MAX_PAYLOAD_BYTES =" packages/gateway-protocol/src/schema/worker-protocol-primitives.ts`: `64 * 1024` means the bug is still there.
- Live test: on a node session, ask for a model response longer than 64 KB. The error above means the bug is back.
