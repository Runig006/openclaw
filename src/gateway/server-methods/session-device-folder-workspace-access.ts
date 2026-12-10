import {
  parseWorkspaceInspectionResult,
  WORKSPACE_INSPECTION_COMMAND,
  type WorkspaceInspectionInput,
  type WorkspaceInspectionResult,
} from "../../worker/workspace-inspection-protocol.js";
import type { GatewaySessionEntryRead } from "../session-utils.js";
import type { WorkerSessionPlacementStore } from "../worker-environments/placement-store.js";
import { readSessionWorkerPlacementAsync } from "../worker-environments/session-placement-lifecycle.js";
import type { GatewayRequestContext } from "./types.js";

type Operation = WorkspaceInspectionInput["operation"];

//Capri: Device-folder files live only on their node; the Control UI reads them there, read-only.
export const DEVICE_FOLDER_FILES_OFFLINE_MESSAGE =
  "This folder lives on its paired device, which is not connected to this session. Send a message in the session so it reconnects, then retry.";

/** Read a device-folder session's files through its node, with the node's own inspection. */
export async function resolveDeviceFolderWorkspaceAccess(
  loaded: GatewaySessionEntryRead,
  context: GatewayRequestContext | undefined,
  assertCallerCurrent: () => void,
) {
  const entry = loaded.entry;
  const deviceFolder = entry?.deviceFolder;
  const sessionId = entry?.sessionId;
  if (!deviceFolder || !sessionId || entry.repositoryWorkspaceId) {
    return undefined;
  }
  const placements = context?.workerSessionPlacementService;
  const environments = context?.workerEnvironmentService;
  let placementRead:
    | Awaited<ReturnType<WorkerSessionPlacementStore["prepareSessionPlacement"]>>
    | undefined;
  let active = true;
  const release = () => {
    active = false;
    placementRead?.release();
  };
  try {
    placementRead = await placements?.prepareSessionPlacement?.(sessionId);
    const placement = placementRead
      ? placementRead.current()
      : await readSessionWorkerPlacementAsync({ context: context ?? {}, sessionId });
    assertCallerCurrent();
    if (placement?.state !== "active" || !environments) {
      throw new Error(DEVICE_FOLDER_FILES_OFFLINE_MESSAGE);
    }
    const assertCurrent = () => {
      assertCallerCurrent();
      if (!active) {
        throw new Error("The device folder file read was released.");
      }
      const current = placementRead
        ? placementRead.current()
        : placements?.getMany([sessionId]).get(sessionId);
      const environment = environments.get(placement.environmentId);
      if (
        current?.state !== "active" ||
        current.generation !== placement.generation ||
        current.environmentId !== placement.environmentId ||
        current.activeOwnerEpoch !== placement.activeOwnerEpoch ||
        environment?.state !== "attached" ||
        environment.ownerEpoch !== placement.activeOwnerEpoch
      ) {
        throw new Error("The device folder placement changed; refresh this session.");
      }
    };
    return {
      kind: "active" as const,
      deviceFolder: true as const,
      assertCurrent,
      [Symbol.dispose]: release,
      async inspect<T extends Operation>(
        operation: T,
        request: Omit<
          Extract<WorkspaceInspectionInput, { operation: T }>,
          "operation" | "sessionKey"
        >,
        authorize?: () => void,
      ): Promise<WorkspaceInspectionResult<T>> {
        if (operation === "set") {
          throw new Error("Device folder files are read-only from the Control UI.");
        }
        const assertOperation = () => {
          assertCurrent();
          authorize?.();
        };
        assertOperation();
        const tunnel = await environments.startTunnel({
          environmentId: placement.environmentId,
          ownerEpoch: placement.activeOwnerEpoch,
          authorize: assertOperation,
        });
        assertOperation();
        const result = await tunnel.runWorkspaceCommand({
          argv: [WORKSPACE_INSPECTION_COMMAND],
          input: JSON.stringify({ ...request, operation, sessionKey: loaded.canonicalKey }),
          transportRetry: "idempotent",
          assertCurrent: assertOperation,
          timeoutMs: 30_000,
        });
        assertOperation();
        if (result.termination !== "exit" || result.code !== 0 || result.outputLimitExceeded) {
          const detail = result.stderr?.trim();
          throw new Error(
            `Reading the device folder failed${detail ? `: ${detail.slice(0, 512)}` : "; retry once the device is connected."}`,
          );
        }
        return parseWorkspaceInspectionResult(operation, result.stdout);
      },
    };
  } catch (error) {
    release();
    throw error;
  }
}

export type DeviceFolderWorkspaceAccess = NonNullable<
  Awaited<ReturnType<typeof resolveDeviceFolderWorkspaceAccess>>
>;
