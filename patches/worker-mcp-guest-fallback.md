# Worker MCP results rebuild the missing guest copy

## Upstream bug

In node (worker) sessions, a Gateway MCP tool result larger than about half of the 64 KB worker frame fails in Code Mode with "MCP namespace tool result is missing its owned guest projection."

- Cause: `boundWorkerToolResult` in `src/gateway/worker-environments/worker-session-tool-result.ts` first tries the result plus `mcpGuestResult`. When that does not fit the frame (`WORKER_PROTOCOL_MAX_PAYLOAD_BYTES` in `packages/gateway-protocol/src/schema/worker-protocol-primitives.ts`), it sends the result alone.
- The Code Mode bridge (`src/agents/code-mode-bridge.ts`, namespace case) requires the guest copy, so the call fails.
- Found with the rules MCP: the dayton2 chain (about 61 KB) failed on OV-Doubledot on 2026-11-19, while small chains worked.

## What the patch changes

Only `src/worker/worker-gateway-tools.ts`, marked `//Capri:`:

- When `mcpGuestResult` is missing, the worker rebuilds it with `setMcpCodeModeGuestResultFromAgentResult(result)` (`{ content, isError }`).
- For text results this equals the Gateway copy. Only `structuredContent` of a too-large result is lost, which beats failing.
- The file is part of the worker bundle the Gateway delivers, so nodes need no reinstall.

## How to check whether upstream fixed it

- `grep -n "mcpGuestResult" src/worker/worker-gateway-tools.ts`: upstream still returns the bare result when it is missing, so the bug is still there.
- `grep -n "mcpGuestResult" src/gateway/worker-environments/worker-session-tool-result.ts`: a fix there could also be upstream's.
- Live test: in a node session, in Code Mode, call `MCP.mcpNasito.rulesGetRules({projects:["dayton2"]})`. The error above means the bug is back.
