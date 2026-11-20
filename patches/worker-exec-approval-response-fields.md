# Node exec approvals no longer kill the worker with "invalid-frame"

## Upstream bug

On node (worker) sessions, any shell command that needs approval (e.g. Code Mode `exec({command: "git status"})`) killed the worker turn:

- Node error (full text only in the node's `state/state/openclaw.sqlite`, `node_worker_turns.error_text`): "Code Mode execution failed ... failurePhase=host ... worker admission rejected: invalid-frame".
- `src/gateway/worker-environments/worker-exec-approval.ts`, `createWorkerExecApprovalOwner`, forwarded the whole Gateway responses to the worker:
  - `request`: `{ operation: "request", binding, ...registration }`. The two-phase `exec.approval.request` response (`src/gateway/server-methods/approval-shared.ts`) also carries `status`, `deliveryRoute` and `createdAtMs`.
  - `wait`: `{ operation: "wait", binding, ...decision }`. The `exec.approval.waitDecision` response also carries `id` and `createdAtMs`.
- The worker validates the response against `WorkerExecApprovalResponseFrameSchema` (`packages/gateway-protocol/src/schema/worker-exec-approval-schemas.ts`). Its objects are closed, so the extra fields fail validation. The worker then closes the socket with 1008 "invalid-frame" (`src/worker/worker-connection-frames.ts`, `closeInvalidWorkerFrame`) and the turn dies.
- Seen on OV-5 (Windows) since 2026-11-18 01:03 UTC, before any of our patches, and on Doubledot (Linux). File reads in the same Code Mode runs worked.

No upstream issue opened (our decision).

## What the patch changes

Only `src/gateway/worker-environments/worker-exec-approval.ts`, marked `//Capri:`. The owner now returns only the fields the worker schema accepts:

- `request`: `operation`, `binding`, `id`, `expiresAtMs`, and `decision` when present.
- `wait`: `operation`, `binding`, `decision`, and `terminalReason` when present.

The node needs no update: the Gateway delivers the worker runtime bundle, and the fix is on the Gateway side anyway.

## How to check whether upstream fixed it

- `grep -n "\.\.\.registration\|\.\.\.decision" src/gateway/worker-environments/worker-exec-approval.ts`: a spread of the full response into the worker result means the bug is still there, unless the worker schema now accepts those fields.
- Live test: in a node session with "Ask me", have the agent run a shell command. An exec approval card means it works. A failed turn ending in "worker admission rejected: invalid-frame" means it does not.
