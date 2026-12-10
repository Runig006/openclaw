import { isRecord } from "@openclaw/normalization-core/record-coerce";
import { slugifyWorktreeTitle } from "../agents/worktrees/name.js";
import {
  readConfigMachineStateAsync,
  writeConfigMachineStateAsync,
} from "../state/config-machine-state-async.js";

/** Machine-state key holding every device project; projects are few, so one JSON row is enough. */
export const DEVICE_PROJECTS_STATE_KEY = "projects.devices";

const PROJECT_ID_MAX_LENGTH = 64;

/** A project made of existing folders on one paired device, with or without Git. */
export type DeviceProjectRecord = {
  id: string;
  displayName: string;
  deviceId: string;
  /** Canonical folders on the device; the first one is where sessions start. */
  paths: string[];
  createdAtMs: number;
};

function readDeviceProject(value: unknown): DeviceProjectRecord | undefined {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.displayName !== "string" ||
    typeof value.deviceId !== "string" ||
    !Array.isArray(value.paths) ||
    value.paths.length === 0 ||
    !value.paths.every((entry): entry is string => typeof entry === "string" && entry.length > 0)
  ) {
    return undefined;
  }
  return {
    id: value.id,
    displayName: value.displayName,
    deviceId: value.deviceId,
    paths: [...value.paths],
    createdAtMs: typeof value.createdAtMs === "number" ? value.createdAtMs : 0,
  };
}

async function readDeviceProjects(): Promise<DeviceProjectRecord[]> {
  const value = await readConfigMachineStateAsync<unknown>(DEVICE_PROJECTS_STATE_KEY);
  return Array.isArray(value)
    ? value.flatMap((entry) => {
        const project = readDeviceProject(entry);
        return project ? [project] : [];
      })
    : [];
}

// One Gateway process owns this row; chaining keeps concurrent edits from losing each other.
let writeChain: Promise<unknown> = Promise.resolve();
function serializeWrite<T>(operation: () => Promise<T>): Promise<T> {
  const next = writeChain.then(operation, operation);
  writeChain = next.catch(() => undefined);
  return next;
}

export async function listDeviceProjects(): Promise<DeviceProjectRecord[]> {
  return await readDeviceProjects();
}

export async function resolveDeviceProject(id: string): Promise<DeviceProjectRecord | undefined> {
  return (await readDeviceProjects()).find((project) => project.id === id);
}

/**
 * Stores a device project whose folders the device already validated. The same device and
 * folders return the existing project. `takenIds` lists ids owned by other project registries.
 */
export async function addDeviceProject(
  input: { displayName: string; deviceId: string; paths: readonly string[] },
  takenIds: ReadonlySet<string>,
): Promise<DeviceProjectRecord> {
  return await serializeWrite(async () => {
    const projects = await readDeviceProjects();
    const same = projects.find(
      (project) =>
        project.deviceId === input.deviceId &&
        project.paths.length === input.paths.length &&
        project.paths.every((entry, index) => entry === input.paths[index]),
    );
    if (same) {
      return same;
    }
    const existing = new Set([...takenIds, ...projects.map((project) => project.id)]);
    const baseId = slugifyWorktreeTitle(input.displayName) ?? "project";
    let id = baseId;
    for (let suffixNumber = 2; existing.has(id); suffixNumber++) {
      const suffix = `-${suffixNumber}`;
      id = `${baseId.slice(0, PROJECT_ID_MAX_LENGTH - suffix.length).replace(/-+$/u, "")}${suffix}`;
    }
    const project: DeviceProjectRecord = {
      id,
      displayName: input.displayName,
      deviceId: input.deviceId,
      paths: [...input.paths],
      createdAtMs: Date.now(),
    };
    await writeConfigMachineStateAsync(DEVICE_PROJECTS_STATE_KEY, [...projects, project]);
    return project;
  });
}

export async function removeDeviceProject(id: string): Promise<boolean> {
  return await serializeWrite(async () => {
    const projects = await readDeviceProjects();
    const remaining = projects.filter((project) => project.id !== id);
    if (remaining.length === projects.length) {
      return false;
    }
    await writeConfigMachineStateAsync(DEVICE_PROJECTS_STATE_KEY, remaining);
    return true;
  });
}
