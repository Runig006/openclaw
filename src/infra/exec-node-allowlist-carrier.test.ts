import { afterEach, expect, it } from "vitest";
import {
  resetWorkerNodeExecAllowlistForTest,
  takeWorkerNodeExecAllowlist,
  WORKER_NODE_EXEC_ALLOWLIST_ENV,
} from "./exec-node-allowlist-carrier.js";

afterEach(() => resetWorkerNodeExecAllowlistForTest());

it("reads the carried allowlist once and removes it from the environment", () => {
  const env: NodeJS.ProcessEnv = {
    [WORKER_NODE_EXEC_ALLOWLIST_ENV]: JSON.stringify([
      { pattern: "git", argPattern: "^status$" },
      { pattern: "ls" },
    ]),
  };
  expect(takeWorkerNodeExecAllowlist(env)).toEqual([
    { pattern: "git", argPattern: "^status$" },
    { pattern: "ls" },
  ]);
  expect(env[WORKER_NODE_EXEC_ALLOWLIST_ENV]).toBeUndefined();
  expect(takeWorkerNodeExecAllowlist({})).toHaveLength(2);
});

it.each([
  ["not json", "{"],
  ["not an array", JSON.stringify({ pattern: "ls" })],
  ["empty pattern", JSON.stringify([{ pattern: " " }])],
  ["bad regex", JSON.stringify([{ pattern: "git", argPattern: "(" }])],
  ["extra entry shape", JSON.stringify([{ pattern: 1 }])],
])("ignores a malformed carried allowlist (%s)", (_name, raw) => {
  const env: NodeJS.ProcessEnv = { [WORKER_NODE_EXEC_ALLOWLIST_ENV]: raw };
  expect(takeWorkerNodeExecAllowlist(env)).toEqual([]);
  expect(env[WORKER_NODE_EXEC_ALLOWLIST_ENV]).toBeUndefined();
});
