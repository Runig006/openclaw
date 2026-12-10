import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { useAutoCleanupTempDirTracker } from "../../test/helpers/temp-dir.js";
import { createCoreCodingTools } from "./core-coding-tools.js";

const tempDirs = useAutoCleanupTempDirTracker(afterEach);

function fileTools(root: string, additionalWorkspaceRoots?: readonly string[]) {
  const tools = createCoreCodingTools({
    codingRoot: root,
    containmentRoot: root,
    additionalWorkspaceRoots,
    includeBaseCodingTools: true,
    shellTools: "patch-only",
    readOnly: false,
    applyPatchEnabled: true,
    applyPatchWorkspaceOnly: true,
    applyPatchContainmentSource: "config",
    workspaceOnly: true,
    execDefaults: {},
    processDefaults: {},
  });
  return async (name: string, args: Record<string, unknown>) =>
    tools.find((entry) => entry.name === name)!.execute(name, args);
}

async function fixture() {
  const base = await fs.realpath(tempDirs.make("openclaw-additional-roots-"));
  const main = path.join(base, "cermi");
  const api = path.join(base, "cermi-api");
  const outside = path.join(base, "outside");
  for (const folder of [main, api, outside]) {
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, "seed.txt"), "fixture\n");
  }
  return { main, api, outside };
}

it("lets host file tools read, list, write, and edit in every session folder", async () => {
  const { main, api } = await fixture();
  const execute = fileTools(main, [api]);
  const target = path.join(api, "seed.txt");
  const read = await execute("read", { path: target });
  expect(read.content).toEqual(
    expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining("fixture") })]),
  );
  const listed = await execute("ls", { path: api });
  expect(JSON.stringify(listed.content)).toContain("seed.txt");
  await execute("write", { path: path.join(api, "new.txt"), content: "created\n" });
  await expect(fs.readFile(path.join(api, "new.txt"), "utf8")).resolves.toBe("created\n");
  await execute("edit", { path: target, edits: [{ oldText: "fixture", newText: "changed" }] });
  await expect(fs.readFile(target, "utf8")).resolves.toBe("changed\n");
  await execute("write", { path: path.join(main, "main.txt"), content: "main\n" });
  await expect(fs.readFile(path.join(main, "main.txt"), "utf8")).resolves.toBe("main\n");
});

it("keeps folders outside the session folders out of reach", async () => {
  const { main, api, outside } = await fixture();
  const execute = fileTools(main, [api]);
  const target = path.join(outside, "seed.txt");
  await expect(execute("read", { path: target })).rejects.toThrow(/Path escapes sandbox root/);
  await expect(execute("write", { path: target, content: "changed\n" })).rejects.toThrow(
    /Path escapes sandbox root/,
  );
  await expect(
    execute("edit", { path: target, edits: [{ oldText: "fixture", newText: "changed" }] }),
  ).rejects.toThrow(/Path escapes sandbox root/);
  await expect(fs.readFile(target, "utf8")).resolves.toBe("fixture\n");
});

it("does not widen a single-folder session", async () => {
  const { main, api } = await fixture();
  const execute = fileTools(main);
  await expect(
    execute("write", { path: path.join(api, "new.txt"), content: "created\n" }),
  ).rejects.toThrow(/Path escapes sandbox root/);
});
