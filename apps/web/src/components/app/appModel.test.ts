import type { ProjectAppCall } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { appCallBody, appListenVariable, groupAppCalls } from "./appModel";

const call = (name: string, extra: Partial<ProjectAppCall> = {}): ProjectAppCall => ({
  space: "api",
  module: "desk",
  name,
  kind: "function",
  access: "pub",
  by: "http",
  path: `/__jac/call/api/desk/${name}`,
  stream: false,
  takes: [],
  file: "desk.jac",
  line: 1,
  ...extra,
});

describe("groupAppCalls", () => {
  it("groups HTTP calls by module and leaves out the ones a page runs itself", () => {
    const groups = groupAppCalls([
      call("ask"),
      call("score", { by: "wasm", path: "" }),
      call("render", { space: "site", module: "web" }),
      call("claim", { access: "prot" }),
    ]);
    expect(groups.map((group) => [group.title, group.calls.map((entry) => entry.name)])).toEqual([
      ["api / desk", ["ask", "claim"]],
      ["site / web", ["render"]],
    ]);
  });
});

describe("appCallBody", () => {
  const ask = call("ask", {
    takes: [
      { name: "question", type: "str", required: true, schema: { type: "string" } },
      { name: "ids", type: "list[int]", required: true, schema: {} },
      { name: "priority", type: "int", required: false, schema: {} },
    ],
  });

  it("sends text as typed, reads other types as JSON and skips empty optional ones", () => {
    expect(appCallBody(ask, { question: "is it 3?", ids: "[1, 2]" })).toEqual({
      ok: true,
      body: JSON.stringify({ args: { question: "is it 3?", ids: [1, 2] } }),
    });
  });

  it("names the field that is not JSON", () => {
    expect(appCallBody(ask, { question: "hi", ids: "one" })).toEqual({ ok: false, field: "ids" });
  });
});

describe("appListenVariable", () => {
  it("names the variable neojac reads an app's address from", () => {
    expect(appListenVariable("helpdesk")).toBe("JAC_HELPDESK_LISTEN");
    expect(appListenVariable("help-desk")).toBe("JAC_HELP_DESK_LISTEN");
  });
});
