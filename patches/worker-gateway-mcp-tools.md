# Gateway MCP tools in node (worker) sessions

## Upstream bug

Sessions that run on a paired node (worker turns, e.g. "Existing folder on <device>") never get the MCP servers configured on the Gateway (`mcp.servers`):

- `src/gateway/worker-environments/worker-turn-execution.ts`, `prepareTools`, builds the turn's tools with `createOpenClawCodingToolsInternalAsync` only.
- The Gateway-hosted path adds them in `src/agents/embedded-agent-runner/run/attempt-bundle-tools.ts` (`acquireSessionMcpRuntime` + `materializeBundleMcpToolsForRun`, then normalization and `wrapToolWithBeforeToolCallHook`). The worker path has no equivalent.
- `tools.effective` still lists the MCP tools for the session, so the UI suggests they are available.
- Evidence: run telemetry showed `sources {openclaw:62, mcp:0}` in a node session against `mcp:23` in a Gateway session with the same agent.

No upstream issue found as of 2026-11-18.

## What the patch changes

Only `src/gateway/worker-environments/worker-turn-execution.ts`, every change marked `//Capri:`:

1. In `prepareTools`, when `mcp.servers` is not empty: acquire the session MCP runtime and materialize its tools (reserving the names already prepared), apply `toolsAllow` and the final effective tool policy, then run them through `finalizeAgentTools` with the `before_tool_call` hook context borrowed from an already prepared Gateway tool, so they get the same schema normalization and plugin hooks as the other Gateway tools. The tools keep the default execution location (`gateway`): the node calls them through `worker.gatewayTool.invoke`.
2. The MCP runtime opened for the turn is disposed in the turn's outer `finally`.

## How to check whether upstream fixed it

- `grep -n "acquireSessionMcpRuntime\|materializeBundleMcpToolsForRun" src/gateway/worker-environments/*.ts`: no hit outside our `//Capri:` block means it is still missing.
- Live test: open a node session and ask the agent to list its tools, or look at the run telemetry `sources`. `mcp:0` with Gateway MCP servers configured means the bug is still there.

## Known limit (not fixed by this patch)

The node receives each MCP result plus a guest copy for Code Mode in one worker frame capped at 64 KB (`WORKER_PROTOCOL_MAX_PAYLOAD_BYTES`). A result over ~32 KB loses the guest copy and Code Mode fails with "MCP namespace tool result is missing its owned guest projection" (`src/agents/code-mode-bridge.ts`).
