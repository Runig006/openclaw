import { expect, it } from "vitest";
import { withOpenClawTestState } from "../test-utils/openclaw-test-state.js";
import {
  addDeviceProject,
  listDeviceProjects,
  removeDeviceProject,
  resolveDeviceProject,
} from "./device-projects.js";

it("stores, reuses, and removes device projects", async () => {
  await withOpenClawTestState({ label: "device-projects" }, async () => {
    expect(await listDeviceProjects()).toEqual([]);
    const cermi = await addDeviceProject(
      {
        displayName: "Cermi",
        deviceId: "ov-doubledot",
        paths: ["/home/alex/projects/cermi", "/home/alex/projects/cermi-diario"],
      },
      new Set(),
    );
    expect(cermi).toMatchObject({
      id: "cermi",
      deviceId: "ov-doubledot",
      paths: ["/home/alex/projects/cermi", "/home/alex/projects/cermi-diario"],
    });
    // Same device and folders: the existing project, not a copy.
    const again = await addDeviceProject(
      { displayName: "Other name", deviceId: "ov-doubledot", paths: cermi.paths },
      new Set(),
    );
    expect(again.id).toBe("cermi");
    // Ids never collide with Git projects or other device projects.
    const second = await addDeviceProject(
      { displayName: "Cermi", deviceId: "ov-5", paths: ["A:/Projects/Cermi"] },
      new Set(["cermi-2"]),
    );
    expect(second.id).toBe("cermi-3");
    expect((await listDeviceProjects()).map((project) => project.id)).toEqual(["cermi", "cermi-3"]);
    expect(await resolveDeviceProject("cermi-3")).toMatchObject({ deviceId: "ov-5" });
    expect(await removeDeviceProject("cermi")).toBe(true);
    expect(await removeDeviceProject("cermi")).toBe(false);
    expect((await listDeviceProjects()).map((project) => project.id)).toEqual(["cermi-3"]);
  });
});

it("serializes concurrent additions", async () => {
  await withOpenClawTestState({ label: "device-projects-concurrent" }, async () => {
    await Promise.all(
      ["a", "b", "c"].map((name) =>
        addDeviceProject({ displayName: name, deviceId: "d", paths: [`/p/${name}`] }, new Set()),
      ),
    );
    expect((await listDeviceProjects()).map((project) => project.id).toSorted()).toEqual([
      "a",
      "b",
      "c",
    ]);
  });
});
