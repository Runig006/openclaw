import { isRecord } from "@openclaw/normalization-core/record-coerce";

/** Existing folders on one paired device; `paths[0]` is where the session works. */
export type SessionDeviceFolder = { deviceId: string; paths: string[] };

/**
 * Reads a stored device folder. Entries written before multi-folder sessions carry a
 * single `path`; they are read as `paths: [path]`. Returns undefined when malformed.
 */
export function readSessionDeviceFolder(value: unknown): SessionDeviceFolder | undefined {
  if (!isRecord(value) || typeof value.deviceId !== "string" || !value.deviceId) {
    return undefined;
  }
  const paths: unknown = Array.isArray(value.paths)
    ? value.paths
    : typeof value.path === "string"
      ? [value.path]
      : undefined;
  if (
    !Array.isArray(paths) ||
    paths.length === 0 ||
    !paths.every((entry): entry is string => typeof entry === "string" && entry.length > 0)
  ) {
    return undefined;
  }
  return { deviceId: value.deviceId, paths: [...paths] };
}

export function sameSessionDeviceFolder(
  left: SessionDeviceFolder | undefined,
  right: SessionDeviceFolder | undefined,
): boolean {
  if (!left || !right) {
    return left === right;
  }
  return (
    left.deviceId === right.deviceId &&
    left.paths.length === right.paths.length &&
    left.paths.every((entry, index) => entry === right.paths[index])
  );
}
