import { describe, expect, it, vi } from "vitest";
import { WORKSPACE_INSPECTION_COMMAND } from "../../worker/workspace-inspection-protocol.js";
import {
  DEVICE_FOLDER_FILES_OFFLINE_MESSAGE,
  resolveDeviceFolderWorkspaceAccess,
} from "./session-device-folder-workspace-access.js";

const placement = {
  state: "active",
  generation: 3,
  environmentId: "env-1",
  activeOwnerEpoch: 7,
};

function setup(params: { state?: string; stdout?: string } = {}) {
  const runWorkspaceCommand = vi.fn(async () => ({
    termination: "exit",
    code: 0,
    stdout: params.stdout ?? JSON.stringify({ root: "/home/alex/projects/demo", files: [] }),
    stderr: "",
  }));
  const current = { ...placement, state: params.state ?? "active" };
  const context = {
    workerSessionPlacementService: {
      prepareSessionPlacement: vi.fn(async () => ({ current: () => current, release: vi.fn() })),
    },
    workerEnvironmentService: {
      get: vi.fn(() => ({ state: "attached", ownerEpoch: 7 })),
      startTunnel: vi.fn(async () => ({
        environmentId: "env-1",
        ownerEpoch: 7,
        runWorkspaceCommand,
      })),
    },
  };
  const loaded = {
    canonicalKey: "agent:main:demo",
    entry: {
      sessionId: "s-1",
      deviceFolder: { deviceId: "dev-1", paths: ["/home/alex/projects/demo"] },
    },
  };
  return { context, loaded, runWorkspaceCommand };
}

describe("resolveDeviceFolderWorkspaceAccess", () => {
  it("reads through the node's workspace inspection", async () => {
    const { context, loaded, runWorkspaceCommand } = setup();
    using access = await resolveDeviceFolderWorkspaceAccess(
      loaded as never,
      context as never,
      () => {},
    );
    const result = await access!.inspect("list", { files: [] } as never);
    expect(result).toMatchObject({ files: [] });
    expect(runWorkspaceCommand).toHaveBeenCalledWith(
      expect.objectContaining({
        argv: [WORKSPACE_INSPECTION_COMMAND],
        transportRetry: "idempotent",
      }),
    );
    const input = JSON.parse(
      (runWorkspaceCommand.mock.calls[0] as unknown as [{ input: string }])[0].input,
    );
    expect(input).toMatchObject({ operation: "list", sessionKey: "agent:main:demo" });
  });

  it("refuses writes", async () => {
    const { context, loaded, runWorkspaceCommand } = setup();
    using access = await resolveDeviceFolderWorkspaceAccess(
      loaded as never,
      context as never,
      () => {},
    );
    await expect(access!.inspect("set", {} as never)).rejects.toThrow(/read-only/);
    expect(runWorkspaceCommand).not.toHaveBeenCalled();
  });

  it("reports an unconnected device", async () => {
    const { context, loaded } = setup({ state: "local" });
    await expect(
      resolveDeviceFolderWorkspaceAccess(loaded as never, context as never, () => {}),
    ).rejects.toThrow(DEVICE_FOLDER_FILES_OFFLINE_MESSAGE);
  });

  it("ignores sessions without a device folder", async () => {
    const { context } = setup();
    expect(
      await resolveDeviceFolderWorkspaceAccess(
        { canonicalKey: "k", entry: { sessionId: "s" } } as never,
        context as never,
        () => {},
      ),
    ).toBeUndefined();
  });
});
