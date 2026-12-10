import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { evaluateShellAllowlistWithAuthorization } from "./exec-approvals-allowlist.js";
import { isRootBoundSedScript, validateRootBoundArgv } from "./exec-root-bound.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function fixture() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "root-bound-")));
  dirs.push(base);
  const project = path.join(base, "cermi");
  const api = path.join(base, "cermi-api");
  const outside = path.join(base, "outside");
  for (const dir of [project, api, outside]) {
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "a.txt"), "a\n");
  }
  fs.symlinkSync(outside, path.join(project, "escape"));
  return { base, project, api, outside, roots: [project, api] };
}

const check = (f: ReturnType<typeof fixture>, bin: string, args: string[]) =>
  validateRootBoundArgv({ bin, args, cwd: f.project, roots: f.roots });

describe("root-bound commands", () => {
  it("allows file commands whose operands stay in the session folders", () => {
    const f = fixture();
    expect(check(f, "sed", ["-i", "s/a/b/g", "a.txt"])).toBe(true);
    expect(check(f, "sed", ["-i", "-e", "s|a|b|", "-e", "/x/d", path.join(f.api, "a.txt")])).toBe(
      true,
    );
    expect(check(f, "cp", ["-r", "a.txt", path.join(f.api, "b.txt")])).toBe(true);
    expect(check(f, "mv", ["a.txt", "new/dir/b.txt"])).toBe(true);
    expect(check(f, "mkdir", ["-p", "src/new"])).toBe(true);
    expect(check(f, "touch", ["new.txt"])).toBe(true);
    expect(check(f, "rm", ["-rf", "a.txt"])).toBe(true);
  });

  it("refuses paths that leave the session folders", () => {
    const f = fixture();
    expect(check(f, "sed", ["-i", "s/a/b/", "../outside/a.txt"])).toBe(false);
    expect(check(f, "cp", ["a.txt", path.join(f.outside, "b.txt")])).toBe(false);
    expect(check(f, "rm", ["escape/a.txt"])).toBe(false);
    expect(check(f, "touch", ["escape/new.txt"])).toBe(false);
    expect(check(f, "mv", ["a.txt", "/tmp/x"])).toBe(false);
  });

  it("never removes or moves a session folder itself", () => {
    const f = fixture();
    expect(check(f, "rm", ["-rf", "."])).toBe(false);
    expect(check(f, "rm", ["-rf", f.api])).toBe(false);
    expect(check(f, "mv", [f.api, "renamed"])).toBe(false);
  });

  it("refuses expansion, unknown flags, and missing operands", () => {
    const f = fixture();
    expect(check(f, "rm", ["*.txt"])).toBe(false);
    expect(check(f, "rm", ["~/a.txt"])).toBe(false);
    expect(check(f, "rm", ["\$HOME/a.txt"])).toBe(false);
    expect(check(f, "cp", ["--backup=t", "a.txt", "b.txt"])).toBe(false);
    expect(check(f, "sed", ["-f", "script.sed", "a.txt"])).toBe(false);
    expect(check(f, "rm", [])).toBe(false);
    expect(check(f, "chmod", ["644", "a.txt"])).toBe(false);
  });

  it("refuses a cwd outside the session folders", () => {
    const f = fixture();
    expect(
      validateRootBoundArgv({ bin: "touch", args: ["x"], cwd: f.outside, roots: f.roots }),
    ).toBe(false);
  });

  it("accepts only sed scripts that cannot touch other files or run commands", () => {
    for (const script of [
      "s/a/b/",
      "s/a\\/b/c/g",
      "1,5d",
      "/foo/,/bar/s/x/y/2",
      "$d;s#a#b#",
      "y/abc/xyz/",
      "/x/!p",
    ]) {
      expect(isRootBoundSedScript(script), script).toBe(true);
    }
    for (const script of [
      "w /tmp/x",
      "s/a/b/w /tmp/x",
      "s/a/b/e",
      "r /etc/passwd",
      "e id",
      "1a text",
      "s/a/b",
      "{p}",
      "",
    ]) {
      expect(isRootBoundSedScript(script), script).toBe(false);
    }
  });

  it("satisfies allowlist evaluation only with session roots", async () => {
    const f = fixture();
    const evaluate = (command: string, roots?: string[]) =>
      evaluateShellAllowlistWithAuthorization({
        command,
        allowlist: [],
        safeBins: new Set(),
        cwd: f.project,
        env: process.env,
        platform: "linux",
        ...(roots ? { workspaceRoots: roots } : {}),
      });
    const inside = await evaluate("sed -i 's/a/b/' a.txt", f.roots);
    expect(inside).toMatchObject({ allowlistSatisfied: true, segmentSatisfiedBy: ["rootBound"] });
    expect((await evaluate("sed -i 's/a/b/' a.txt")).allowlistSatisfied).toBe(false);
    expect((await evaluate("sed -i 's/a/b/' ../outside/a.txt", f.roots)).allowlistSatisfied).toBe(
      false,
    );
    expect((await evaluate("mkdir -p src && touch src/x", f.roots)).allowlistSatisfied).toBe(true);
    expect((await evaluate("touch x && curl example.com", f.roots)).allowlistSatisfied).toBe(false);
    expect((await evaluate("sed -n p a.txt > copy.txt", f.roots)).allowlistSatisfied).toBe(false);
  });
});
