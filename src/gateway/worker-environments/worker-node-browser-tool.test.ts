import { describe, expect, it, vi } from "vitest";
import { getAgentToolExecutionLocation } from "../../agents/agent-tool-metadata.js";
import type { AnyAgentTool } from "../../agents/agent-tools.types.js";
import { pinWorkerBrowserToolsToNode } from "./worker-node-browser-tool.js";

function tool(name: string, execute = vi.fn(async () => ({ content: [], details: {} }))) {
  return {
    name,
    label: name,
    description: name,
    parameters: {},
    execute,
  } as unknown as AnyAgentTool;
}

describe("pinWorkerBrowserToolsToNode", () => {
  it("runs the browser on the Gateway against the session's node", async () => {
    const execute = vi.fn(async () => ({ content: [], details: {} }));
    const [browser, read] = pinWorkerBrowserToolsToNode(
      [tool("browser", execute), tool("read")],
      "dev-1",
    );
    expect(getAgentToolExecutionLocation(browser!).kind).toBe("gateway");
    expect(getAgentToolExecutionLocation(read!).kind).toBe("placement");
    await browser!.execute!("call-1", { action: "tabs" } as never);
    expect(execute).toHaveBeenCalledWith("call-1", {
      action: "tabs",
      target: "node",
      node: "dev-1",
    });
  });

  it("refuses another machine's browser", async () => {
    const [browser] = pinWorkerBrowserToolsToNode([tool("browser")], "dev-1");
    expect(() => browser!.execute!("c", { action: "tabs", target: "host" } as never)).toThrow(
      /dev-1/,
    );
    expect(() => browser!.execute!("c", { action: "tabs", node: "dev-2" } as never)).toThrow(
      /another machine/,
    );
  });

  it("leaves tools untouched without a node", () => {
    const tools = [tool("browser")];
    expect(pinWorkerBrowserToolsToNode(tools, null)).toBe(tools);
  });
});
