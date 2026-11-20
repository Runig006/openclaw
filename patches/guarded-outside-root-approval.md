# "Ask me" asks before file tools leave the session folder

## Upstream behavior

The permission picker describes "Ask me" (`guarded`) as asking before doing anything outside the workspace, but the file tools (`read`, `ls`, `write`, `edit`) deny any path outside the session root with "Path escapes sandbox root" and never ask:

- `src/agents/session-permission-exec-mode.ts`, `resolveSessionPermissionCoreToolPolicy`: `workspaceOnly = mode !== "full"`.
- `src/agents/core-coding-tools.ts` wraps the file tools with `wrapToolWorkspaceRootGuardWithOptions` (`src/agents/agent-tools.read.ts`), which throws on an escape.
- `write`/`edit` (`createHostMutationOperations`) and the workspace-only `ls` listing (fs-safe root) also enforce the boundary inside the tool.
- "Agent default" (no session mode) uses `tools.fs.workspaceOnly` (default false): reads and writes outside the folder without asking.
- Tested 2026-11-18 on the Gateway and on an OV-5 node session: guarded denies read, ls and write outside; agent default allows all three.
- `docs/gateway/permission-modes.md` documents guarded as "Reads and writes under sessionRoot", so the code matches the docs and the picker text does not.

No upstream issue opened (our decision). Related upstream issue #173058 is about guarded reading the state dir, which it cannot.

## What the patch changes

Every change is marked `//Capri:`.

1. `src/agents/agent-tools.read.ts`:
   - New exported type `OutsideRootApproval`.
   - Two options on `wrapToolWorkspaceRootGuardWithOptions`: `outsideRootApproval` and `outsideRootTool`.
   - When the guard hits a host root escape (no bridge, no container mounts) and an approval is configured, it asks.
     - Allow: the path param becomes the absolute path and the call runs on `outsideRootTool` (or the same tool when none is given).
     - Deny, or any other error: the upstream error is thrown unchanged.
2. `src/agents/core-coding-tools.ts`:
   - New option `outsideRootApproval` on `CoreCodingToolsOptions`.
   - It is passed to the host (non-sandbox) guards of `read`, `ls`, `write` and `edit`.
   - Approved `write`/`edit` calls run on a second instance created with `workspaceOnly: false`. Approved `ls` calls run on a plain `createLsTool` with the default local listing. `read` has no internal boundary.
3. `src/agents/capri-outside-root-approval.ts` (new): `createOutsideRootApproval` sends the request through `requestDeferredPluginToolApproval` (the plugin approval card, no `pluginId`, allow-once and deny only).
4. `src/agents/agent-tools.assembly.ts`: Gateway turns get `outsideRootApproval` when the session mode is `guarded`, or when there is no session mode and `workspaceOnly` is on (`tools.fs.workspaceOnly: true`), and there is no sandbox.

Unchanged:
- `read-only` and `workspace` ("Auto review") still deny outside. `full` never guards.
- Sandboxed sessions keep the upstream behavior.

## Node (worker) sessions

The node builds its file tools in `src/worker/worker-placement-tools.ts` and asks the Gateway over the existing `worker.exec.approval` method with a new `file` operation, so no new method or protocol feature is registered.

1. `packages/gateway-protocol/src/schema/worker-exec-approval-schemas.ts`: params variant `{ operation: "file", toolCallId, toolName, path }` and result variant `{ operation: "file", decision: "allow-once" | "deny" }`. The compiled validators are regenerated with `node --import ./scripts/tsx.mjs scripts/generate-gateway-validators.mts` (changes `compiled/protocol.generated/predicates.js`).
2. `src/worker/worker-exec-approval.ts`:
   - New `requestWorkerFileApproval` sends the `file` operation and returns true only for allow-once.
   - The exec transport's internal `request` excludes the `file` variant and rejects a `file` result.
3. `src/worker/worker.runtime.ts` passes `requestFileApproval` into the turn. `src/worker/embedded-agent.runtime.ts` adds it to the turn params type.
4. `src/worker/worker-placement-tools.ts` gives `createCoreCodingTools` an `outsideRootApproval` when the session mode is `guarded`, or when there is no mode and `policy.workspaceOnly` is on.
5. `src/gateway/worker-environments/worker-turn-execution.ts`:
   - While preparing the turn's Gateway tools, it keeps the first tool's `before_tool_call` hook context (same source as the MCP patch).
   - It passes that context to `prepareWorkerExecApproval` as `fileApprovalContext`.
6. `src/gateway/worker-environments/worker-exec-approval.ts`:
   - The approval owner answers the `file` operation before any exec authority check, through `createOutsideRootApproval` (the same plugin card as Gateway sessions).
   - The RPC checks the file tool's turn authority instead of `exec`.
7. Test helpers `src/worker/worker-tool-surface.test-support.ts` and `src/worker/worker-connection-gateway-tools.suite.ts` narrow out the `file` variant so the typecheck passes.

The worker runtime bundle is delivered by the Gateway, so deploying the Gateway updates the node's worker code. The node's local package was reinstalled too.

## Config

`tools.fs.workspaceOnly: true` is set on the Gateway, so "Agent default" sessions are also guarded and ask outside instead of reading and writing freely. Runs with no approval surface (cron, non-interactive CLI) get the upstream denial.

## How to check whether upstream fixed it

- `grep -n "isSandboxRootEscapeError" src/agents/agent-tools.read.ts`: if the guard's catch around `assertSandboxPathWithinAnyRoot` now asks for approval upstream, drop this patch.
- `grep -rn "approval" src/agents/core-coding-tools.ts`: look for an upstream option for out-of-root approval.
- Live test: in an "Ask me" session ask the agent to `read` /etc/hostname with the file tool. A card means it asks. "Path escapes sandbox root" with no card means the bug is still there.
