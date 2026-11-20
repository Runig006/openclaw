//Capri: Approval card for guarded file tools that leave the session root.
import { requestDeferredPluginToolApproval } from "./agent-tools.before-tool-call.approval.js";
import type { HookContext } from "./agent-tools.before-tool-call.types.js";
import type { OutsideRootApproval } from "./agent-tools.read.js";

const DESCRIPTION_MAX_LENGTH = 500;

/** Ask the operator through the plugin approval surface; only allow-once is offered. */
export function createOutsideRootApproval(getContext: () => HookContext): OutsideRootApproval {
  return {
    request: async function requestOutsideRoot(params) {
      const description = `${params.toolName} wants to access ${params.path}, outside this session's folder.`;
      const outcome = await requestDeferredPluginToolApproval({
        deferredApproval: {
          approval: {
            //Capri: Agent runtime approvals need a signed owner; no installed plugin backs this one.
            pluginId: "Allow-External-Edit",
            title: `${params.toolName} outside the session folder`,
            description: description.slice(0, DESCRIPTION_MAX_LENGTH),
            severity: "warning",
            allowedDecisions: ["allow-once", "deny"],
          },
          toolName: params.toolName,
          toolCallId: params.toolCallId,
          ctx: getContext(),
          baseParams: params.args,
        },
        signal: params.signal,
      });
      return !outcome.blocked;
    },
  };
}
