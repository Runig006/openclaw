import {
  attachInternalToolExecutionPreparer,
  getInternalToolExecutionPreparer,
} from "../../../packages/agent-core/src/internal-hooks.js";
import {
  bindAgentToolExecutionLocation,
  copyAgentToolMetadata,
  getAgentToolExecutionLocation,
} from "../../agents/agent-tool-metadata.js";
import type { AnyAgentTool } from "../../agents/agent-tools.types.js";

//Capri: A session placed on a paired node uses that node's own browser through its browser proxy.
function pinBrowserArgs(args: unknown, nodeId: string): Record<string, unknown> {
  const record =
    args && typeof args === "object" && !Array.isArray(args)
      ? (args as Record<string, unknown>)
      : {};
  if (record.target !== undefined && record.target !== "node") {
    throw new Error(
      `This session runs on node ${nodeId}; its browser is that node's browser. Omit target or use target="node".`,
    );
  }
  if (record.node !== undefined && record.node !== nodeId) {
    throw new Error(
      `This session runs on node ${nodeId}; it cannot use the browser of another machine.`,
    );
  }
  return { ...record, target: "node", node: nodeId };
}

/** Run the Gateway browser tool on the session's node instead of withholding it. */
export function pinWorkerBrowserToolToNode(tool: AnyAgentTool, nodeId: string): AnyAgentTool {
  const execute = tool.execute;
  const pinned: AnyAgentTool = {
    ...tool,
    ...(execute
      ? {
          execute: (toolCallId, args, ...rest) =>
            execute(toolCallId, pinBrowserArgs(args, nodeId) as never, ...rest),
        }
      : {}),
  };
  copyAgentToolMetadata(tool, pinned, (source) => pinWorkerBrowserToolToNode(source, nodeId));
  const sourcePreparer = getInternalToolExecutionPreparer(tool);
  if (sourcePreparer) {
    attachInternalToolExecutionPreparer(pinned, async (params) =>
      sourcePreparer({ ...params, args: pinBrowserArgs(params.args, nodeId) }),
    );
  }
  bindAgentToolExecutionLocation(pinned, { kind: "gateway" });
  return pinned;
}

/** Pin the browser tool to the placement node when the placement has no browser of its own. */
export function pinWorkerBrowserToolsToNode(
  tools: AnyAgentTool[],
  nodeId: string | null | undefined,
): AnyAgentTool[] {
  if (!nodeId) {
    return tools;
  }
  return tools.map((tool) =>
    tool.name === "browser" && getAgentToolExecutionLocation(tool).kind === "placement"
      ? pinWorkerBrowserToolToNode(tool, nodeId)
      : tool,
  );
}
