import { resolveExecApprovalsFromFileInternal } from "./exec-approvals-resolver.js";
//Capri: Carries the node's manual exec allowlist into its workers, whose state starts empty.
import {
  loadExecApprovalsReadOnlyAsync,
  updateExecApprovalsForMaintenance,
} from "./exec-approvals-store.js";
import type { AllowAlwaysPattern } from "./exec-approvals.types.js";

export const WORKER_NODE_EXEC_ALLOWLIST_ENV = "OPENCLAW_WORKER_NODE_EXEC_ALLOWLIST";
const MAX_ENTRIES = 256;
const MAX_TEXT = 4096;

function isEntry(value: unknown): value is AllowAlwaysPattern {
  if (!value || typeof value !== "object") {
    return false;
  }
  const { pattern, argPattern } = value as Record<string, unknown>;
  if (typeof pattern !== "string" || !pattern.trim() || pattern.length > MAX_TEXT) {
    return false;
  }
  if (argPattern === undefined) {
    return true;
  }
  if (typeof argPattern !== "string" || argPattern.length > MAX_TEXT) {
    return false;
  }
  try {
    new RegExp(argPattern, "u");
    return true;
  } catch {
    return false;
  }
}

/** Node side: the agent's hand-written allowlist entries; generated grants stay node-local. */
export async function readNodeExecAllowlistForWorker(
  agentId: string,
): Promise<AllowAlwaysPattern[]> {
  const file = await loadExecApprovalsReadOnlyAsync();
  const resolved = resolveExecApprovalsFromFileInternal({ file, agentId });
  return resolved.allowlist
    .filter((entry) => entry.source === undefined)
    .map((entry) => ({
      pattern: entry.pattern,
      ...(entry.argPattern ? { argPattern: entry.argPattern } : {}),
    }))
    .filter(isEntry)
    .slice(0, MAX_ENTRIES);
}

let taken: AllowAlwaysPattern[] | undefined;

/**
 * Worker side: reads the carried allowlist once and removes it from the environment,
 * so commands the worker runs never inherit it. Malformed data yields no entries.
 */
export function takeWorkerNodeExecAllowlist(
  env: NodeJS.ProcessEnv = process.env,
): AllowAlwaysPattern[] {
  if (taken !== undefined) {
    return taken;
  }
  const raw = env[WORKER_NODE_EXEC_ALLOWLIST_ENV];
  delete env[WORKER_NODE_EXEC_ALLOWLIST_ENV];
  taken = [];
  if (!raw) {
    return taken;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length <= MAX_ENTRIES && parsed.every(isEntry)) {
      taken = parsed.map(({ pattern, argPattern }) => ({
        pattern,
        ...(argPattern ? { argPattern } : {}),
      }));
    }
  } catch {
    taken = [];
  }
  return taken;
}

/** Worker side: adds the carried entries for every agent in the worker's own policy. */
export function seedWorkerExecAllowlist(entries: readonly AllowAlwaysPattern[]): void {
  if (entries.length === 0) {
    return;
  }
  try {
    updateExecApprovalsForMaintenance((file) => {
      const wildcard = file.agents?.["*"] ?? {};
      return {
        ...file,
        agents: {
          ...file.agents,
          "*": {
            ...wildcard,
            allowlist: [...(wildcard.allowlist ?? []), ...entries.map((entry) => ({ ...entry }))],
          },
        },
      };
    });
  } catch {
    // Without the seed every command keeps asking, which is the safe default.
  }
}

export function resetWorkerNodeExecAllowlistForTest(): void {
  taken = undefined;
}
