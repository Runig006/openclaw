//Capri: Commands whose every file operand stays inside the session folders run without approval.
import fs from "node:fs";
import path from "node:path";

/** Executables with a known operand shape that may run unprompted inside the session folders. */
export const ROOT_BOUND_BINS = ["sed", "cp", "mv", "mkdir", "touch", "rm"] as const;
type RootBoundBin = (typeof ROOT_BOUND_BINS)[number];

// Path operands are literal; any shell-expansion shaped character asks instead.
const EXPANSION_CHARS = /[*?[\]{}~$`]/u;

type FlagSpec = {
  boolean: ReadonlySet<string>;
  withValue: ReadonlySet<string>;
  pathValue: ReadonlySet<string>;
};

const FLAGS: Record<Exclude<RootBoundBin, "sed">, FlagSpec> = {
  cp: {
    boolean: new Set([
      "-r",
      "-R",
      "-a",
      "-p",
      "-v",
      "-f",
      "-n",
      "-u",
      "-T",
      "--recursive",
      "--archive",
      "--verbose",
      "--force",
      "--no-clobber",
      "--update",
      "--no-target-directory",
      "--preserve",
    ]),
    withValue: new Set(),
    pathValue: new Set(["-t", "--target-directory"]),
  },
  mv: {
    boolean: new Set([
      "-f",
      "-n",
      "-v",
      "-u",
      "-T",
      "--force",
      "--no-clobber",
      "--verbose",
      "--update",
      "--no-target-directory",
    ]),
    withValue: new Set(),
    pathValue: new Set(["-t", "--target-directory"]),
  },
  mkdir: {
    boolean: new Set(["-p", "-v", "--parents", "--verbose"]),
    withValue: new Set(["-m", "--mode"]),
    pathValue: new Set(),
  },
  touch: {
    boolean: new Set(["-c", "-a", "-m", "--no-create"]),
    withValue: new Set(),
    pathValue: new Set(),
  },
  rm: {
    boolean: new Set([
      "-f",
      "-r",
      "-R",
      "-v",
      "-d",
      "--force",
      "--recursive",
      "--verbose",
      "--dir",
    ]),
    withValue: new Set(),
    pathValue: new Set(),
  },
};

const SED_BOOLEAN = new Set([
  "-i",
  "-E",
  "-r",
  "-n",
  "-s",
  "-z",
  "-u",
  "--in-place",
  "--regexp-extended",
  "--quiet",
  "--silent",
  "--separate",
  "--null-data",
  "--unbuffered",
  "--posix",
]);
const SED_SIMPLE_COMMANDS = new Set([
  "d",
  "D",
  "p",
  "P",
  "q",
  "Q",
  "=",
  "n",
  "N",
  "h",
  "H",
  "g",
  "G",
  "x",
  "l",
]);

function realRoot(root: string): string | undefined {
  try {
    return fs.realpathSync.native(root);
  } catch {
    return undefined;
  }
}

/** Resolves symlinks in the longest existing prefix; the rest must not climb out. */
function resolveOperand(operand: string, cwd: string): string | undefined {
  const absolute = path.resolve(cwd, operand);
  const pending: string[] = [];
  let current = absolute;
  for (;;) {
    try {
      const real = fs.realpathSync.native(current);
      return pending.length ? path.join(real, ...pending.toReversed()) : real;
    } catch {
      const parent = path.dirname(current);
      if (parent === current) {
        return undefined;
      }
      pending.push(path.basename(current));
      current = parent;
    }
  }
}

function inside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === "" || (relative.split(path.sep)[0] !== ".." && !path.isAbsolute(relative));
}

function operandAllowed(
  operand: string,
  ctx: { cwd: string; roots: string[]; allowRoot: boolean },
): boolean {
  if (!operand || EXPANSION_CHARS.test(operand) || operand.startsWith("-")) {
    return false;
  }
  const target = resolveOperand(operand, ctx.cwd);
  if (!target) {
    return false;
  }
  return ctx.roots.some((root) => inside(root, target) && (ctx.allowRoot || target !== root));
}

/** Reads one sed regex or replacement part, honoring backslash escapes. Returns the next index. */
function readSedPart(script: string, start: number, delimiter: string): number | undefined {
  for (let index = start; index < script.length; index++) {
    const char = script[index];
    if (char === "\\") {
      index++;
      continue;
    }
    if (char === "\n") {
      return undefined;
    }
    if (char === delimiter) {
      return index + 1;
    }
  }
  return undefined;
}

function readSedAddress(script: string, start: number): number | undefined {
  let index = start;
  const char = script[index];
  if (char === "$") {
    return index + 1;
  }
  if (char !== undefined && /[0-9]/u.test(char)) {
    while (index < script.length && /[0-9~]/u.test(script[index]!)) {
      index++;
    }
    return index;
  }
  if (char === "/") {
    const next = readSedPart(script, index + 1, "/");
    if (next === undefined) {
      return undefined;
    }
    index = next;
    while (script[index] === "I" || script[index] === "M") {
      index++;
    }
    return index;
  }
  return start;
}

/**
 * Accepts only substitution, transliteration, and simple print/delete commands.
 * Anything that can read or write other files or run commands (r, R, w, W, e, s///w, s///e)
 * or that this scanner does not understand is refused.
 */
export function isRootBoundSedScript(script: string): boolean {
  let index = 0;
  let sawCommand = false;
  while (index < script.length) {
    const char = script[index]!;
    if (char === ";" || char === "\n" || char === " " || char === "\t") {
      index++;
      continue;
    }
    const afterFirst = readSedAddress(script, index);
    if (afterFirst === undefined) {
      return false;
    }
    index = afterFirst;
    if (script[index] === ",") {
      const afterSecond = readSedAddress(script, index + 1);
      if (afterSecond === undefined || afterSecond === index + 1) {
        return false;
      }
      index = afterSecond;
    }
    while (script[index] === " ") {
      index++;
    }
    if (script[index] === "!") {
      index++;
    }
    const command = script[index];
    if (command === undefined) {
      return false;
    }
    if (command === "s" || command === "y") {
      const delimiter = script[index + 1];
      if (!delimiter || delimiter === "\\" || delimiter === "\n" || delimiter === " ") {
        return false;
      }
      const afterPattern = readSedPart(script, index + 2, delimiter);
      const afterReplacement =
        afterPattern === undefined ? undefined : readSedPart(script, afterPattern, delimiter);
      if (afterReplacement === undefined) {
        return false;
      }
      index = afterReplacement;
      if (command === "s") {
        while (index < script.length && /[gpiImM0-9]/u.test(script[index]!)) {
          index++;
        }
      }
    } else if (SED_SIMPLE_COMMANDS.has(command)) {
      index++;
    } else {
      return false;
    }
    const terminator = script[index];
    if (
      terminator !== undefined &&
      terminator !== ";" &&
      terminator !== "\n" &&
      terminator !== " " &&
      terminator !== "\t"
    ) {
      return false;
    }
    sawCommand = true;
  }
  return sawCommand;
}

function validateSed(args: string[], ctx: { cwd: string; roots: string[] }): boolean {
  const scripts: string[] = [];
  const files: string[] = [];
  let endOfOptions = false;
  for (let index = 0; index < args.length; index++) {
    const token = args[index]!;
    if (!endOfOptions && token === "--") {
      endOfOptions = true;
      continue;
    }
    if (!endOfOptions && token.startsWith("-") && token !== "-") {
      if (token === "-e" || token === "--expression") {
        const script = args[++index];
        if (script === undefined) {
          return false;
        }
        scripts.push(script);
        continue;
      }
      if (token.startsWith("--expression=")) {
        scripts.push(token.slice("--expression=".length));
        continue;
      }
      // -i.bak / --in-place=.bak keep the backup beside the edited file.
      const suffix = token.startsWith("--in-place=")
        ? token.slice("--in-place=".length)
        : /^-i[^-]/u.test(token)
          ? token.slice(2)
          : undefined;
      if (suffix !== undefined) {
        if (suffix.includes("/") || suffix.includes("\\") || EXPANSION_CHARS.test(suffix)) {
          return false;
        }
        continue;
      }
      if (!SED_BOOLEAN.has(token)) {
        return false;
      }
      continue;
    }
    if (
      scripts.length === 0 &&
      files.length === 0 &&
      !args
        .slice(0, index)
        .some((a) => a === "-e" || a === "--expression" || a.startsWith("--expression="))
    ) {
      scripts.push(token);
      continue;
    }
    files.push(token);
  }
  if (scripts.length === 0 || !scripts.every(isRootBoundSedScript)) {
    return false;
  }
  return files.every((file) => operandAllowed(file, { ...ctx, allowRoot: false }));
}

function validateFlagged(
  bin: Exclude<RootBoundBin, "sed">,
  args: string[],
  ctx: { cwd: string; roots: string[] },
): boolean {
  const spec = FLAGS[bin];
  const operands: string[] = [];
  let endOfOptions = false;
  for (let index = 0; index < args.length; index++) {
    const token = args[index]!;
    if (!endOfOptions && token === "--") {
      endOfOptions = true;
      continue;
    }
    if (!endOfOptions && token.startsWith("-") && token !== "-") {
      const [name, inlineValue] = token.startsWith("--")
        ? token.split(/=(.*)/su, 2)
        : [token, undefined];
      if (spec.boolean.has(name!) && inlineValue === undefined) {
        continue;
      }
      if (spec.withValue.has(name!) || spec.pathValue.has(name!)) {
        const value = inlineValue ?? args[++index];
        if (value === undefined) {
          return false;
        }
        if (spec.pathValue.has(name!)) {
          operands.push(value);
        } else if (EXPANSION_CHARS.test(value)) {
          return false;
        }
        continue;
      }
      // Combined short flags such as -rf.
      if (
        !token.startsWith("--") &&
        token.length > 2 &&
        [...token.slice(1)].every((flag) => spec.boolean.has(`-${flag}`))
      ) {
        continue;
      }
      return false;
    }
    operands.push(token);
  }
  if (operands.length === 0) {
    return false;
  }
  // The session folder itself may receive new entries, but is never moved or removed whole.
  const allowRoot = bin === "cp" || bin === "mkdir" || bin === "touch";
  return operands.every((operand, index) =>
    operandAllowed(operand, {
      ...ctx,
      allowRoot: allowRoot || (bin === "mv" && index === operands.length - 1),
    }),
  );
}

/**
 * True when argv (without the executable) only touches paths inside the session folders.
 * Callers must already have verified the executable is the trusted system binary.
 */
export function validateRootBoundArgv(params: {
  bin: string;
  args: readonly string[];
  cwd: string | undefined;
  roots: readonly string[];
}): boolean {
  if (!(ROOT_BOUND_BINS as readonly string[]).includes(params.bin) || !params.cwd) {
    return false;
  }
  const roots = params.roots.flatMap((root) => {
    const real = realRoot(root);
    return real ? [real] : [];
  });
  if (roots.length === 0) {
    return false;
  }
  const cwd = resolveOperand(params.cwd, "/");
  if (!cwd || !roots.some((root) => inside(root, cwd))) {
    return false;
  }
  const ctx = { cwd, roots };
  const args = [...params.args];
  return params.bin === "sed"
    ? validateSed(args, ctx)
    : validateFlagged(params.bin as Exclude<RootBoundBin, "sed">, args, ctx);
}
