# Node workers save Code Mode inner tool calls

## Upstream bug

Node (worker) sessions report Code Mode inner tool calls (web_fetch, exec, read...) to the UI with `args: null` and `result: null`, and never save them to the transcript. Gateway sessions save each inner call as a custom row of type `openclaw.nested-tool.v1` with its input and result.

- Cause: `executeTool` in `src/worker/embedded-agent-live.runtime.ts` sends only identities. Its comment reads "Forward identities only".
- The worker transcript commit policy and schema accept only the runtime-context and system-update custom rows, so nested rows would be rejected anyway.

## What the patch changes

- `packages/gateway-protocol/src/schema/worker-admission.ts`: adds `parentToolCallId` to live tool events and the `WorkerNestedToolActivityMessageSchema` transcript row (accepted in `WorkerTranscriptMessageSchema`).
- `src/worker/transcript-message.ts`: projects `openclaw.nested-tool.v1` rows for the transcript commit.
- `src/worker/embedded-agent-live.runtime.ts`: `executeTool` forwards input, result and parent id; live events forward `parentToolCallId`.
- `src/worker/embedded-agent.runtime.ts`: wraps `executeTool` so each inner call appends one nested activity row.
- `src/gateway/worker-environments/transcript-commit-policy.ts`: accepts nested activity rows in committed-message checks.
- `src/gateway/worker-environments/worker-turn-user-message.ts`: counts nested activity rows of the same run as owned output when a turn continues.

Validators must be regenerated after the schema change: `node --import ./scripts/tsx.mjs scripts/generate-gateway-validators.mts` (changes `compiled/protocol.generated/predicates.js`).

## How to check whether upstream fixed it

- `grep -n "Forward identities only" src/worker/embedded-agent-live.runtime.ts` and `grep -n "args: null" src/worker/embedded-agent-live.runtime.ts`: a match means upstream still sends `args: null`, so the bug is there.
- `grep -n "openclaw.nested-tool.v1" packages/gateway-protocol/src/schema/worker-admission.ts`: no match means `WorkerTranscriptMessageSchema` still rejects nested rows.
- Live test: in a node session, in Code Mode, run an inner call such as web_fetch. The UI should show its args and result, and the row should survive a reload.
