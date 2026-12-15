import { describe, expect, it } from "vite-plus/test";

import { callTargetOf, callsOf, modulePaths, toArchitecture } from "./ProjectArchitecture.ts";

const box = (
  id: string,
  extra: {
    members?: ReadonlyArray<string>;
    outside?: boolean;
    file?: string;
    change?: string;
    mark?: string;
  },
) => ({
  id,
  name: id.slice(id.lastIndexOf(":") + 1),
  members: extra.members ?? [],
  outside: extra.outside ?? false,
  ...(extra.file === undefined ? {} : { file: extra.file }),
  ...(extra.change === undefined ? {} : { change: extra.change }),
  ...(extra.mark === undefined ? {} : { mark: extra.mark }),
});

const overview = {
  title: "helpdesk",
  since: "main",
  boxes: [
    box("layer:service", { members: ["desk", "drafting"] }),
    box("layer:pages", { members: ["pages.index"] }),
    box("ecosystem:npm", { members: ["@jac/runtime"], outside: true }),
  ],
  arrows: [
    {
      flows: [
        { from: "module:desk", to: "module:pages.index", names: ["open_ticket"] },
        { from: "module:desk", to: "module:pages.index", names: ["close_ticket", "open_ticket"] },
      ],
    },
  ],
};

describe("toArchitecture", () => {
  it("takes each part's file and changes from the picture of its group", () => {
    const architecture = toArchitecture(
      overview,
      new Map([
        [
          "layer:service",
          {
            ...overview,
            boxes: [
              {
                ...box("module:desk", { file: "desk.jac", change: "changed", mark: "~ +12 −3" }),
                doc: "Keeps the tickets.",
              },
              box("module:drafting", {
                file: "drafting.jac",
                change: "added",
                mark: "+ new, +4 −0",
              }),
              box("layer:pages", { members: ["pages.index"], outside: true, change: "changed" }),
            ],
          },
        ],
      ]),
    );

    expect(architecture.comparedWith).toBe("main");
    expect(architecture.groups[0]?.parts).toEqual([
      {
        id: "module:desk",
        name: "desk",
        doc: "Keeps the tickets.",
        file: "desk.jac",
        change: "changed",
        linesAdded: 12,
        linesRemoved: 3,
      },
      {
        id: "module:drafting",
        name: "drafting",
        doc: "",
        file: "drafting.jac",
        change: "added",
        linesAdded: 4,
        linesRemoved: 0,
      },
    ]);
  });

  it("still lists the parts of a group neojac could not draw", () => {
    const architecture = toArchitecture(overview, new Map());

    expect(architecture.groups.map((group) => group.parts.map((part) => part.id))).toEqual([
      ["module:desk", "module:drafting"],
      ["module:pages.index"],
      ["package:npm:@jac/runtime"],
    ]);
  });

  it("joins repeated connections between two parts into one list of names", () => {
    expect(toArchitecture(overview, new Map()).links).toEqual([
      { from: "module:desk", to: "module:pages.index", names: ["open_ticket", "close_ticket"] },
    ]);
  });
});

describe("toArchitecture with a newer neojac", () => {
  it("draws a module outside every layer as a group of its own and skips a removed layer", () => {
    const architecture = toArchitecture(
      {
        title: "helpdesk",
        boxes: [
          { ...box("module:model", { file: "model.jac" }), doc: "The shapes of a ticket." },
          { ...box("layer:shared", { outside: true, change: "removed" }), kind: "layer" },
        ],
        arrows: [],
      },
      new Map(),
    );

    expect(architecture.groups).toEqual([
      {
        name: "model",
        doc: "The shapes of a ticket.",
        outside: false,
        parts: [
          {
            id: "module:model",
            name: "model",
            doc: "The shapes of a ticket.",
            file: "model.jac",
            change: "none",
            linesAdded: 0,
            linesRemoved: 0,
          },
        ],
      },
    ]);
  });
});

describe("modulePaths", () => {
  it("adds the places neojac reads a module's implementation from", () => {
    expect(modulePaths("pages/index.jac")).toEqual([
      "pages/index.jac",
      "pages/impl/index.impl.jac",
      "pages/impl/index.*.impl.jac",
      "pages/index.impl.jac",
      "pages/index.*.impl.jac",
      "pages/index.impl/index.impl.jac",
      "pages/index.impl/index.*.impl.jac",
    ]);
  });

  it("leaves a file that is not a module alone", () => {
    expect(modulePaths("styles/site.css")).toEqual(["styles/site.css"]);
  });
});

describe("callTargetOf", () => {
  it("calls a path on a running app on this machine", () => {
    expect(String(callTargetOf("http://127.0.0.1:8000/", "/__jac/call/api/desk/ask", 3773))).toBe(
      "http://127.0.0.1:8000/__jac/call/api/desk/ask",
    );
  });

  it("refuses anything but a loopback http address", () => {
    expect(callTargetOf("http://example.com:8000/", "/x", 3773)).toBe("not_loopback");
    expect(callTargetOf("https://127.0.0.1:8000/", "/x", 3773)).toBe("not_loopback");
    expect(callTargetOf("not a url", "/x", 3773)).toBe("not_loopback");
  });

  it("keeps a path from leaving the app's address", () => {
    expect(callTargetOf("http://127.0.0.1:8000/", "//example.com/x", 3773)).toBe("not_loopback");
    expect(callTargetOf("http://127.0.0.1:8000/", "http://example.com/x", 3773)).toBe(
      "not_loopback",
    );
  });

  it("refuses this server's own port", () => {
    expect(callTargetOf("http://localhost:3773", "/api/anything", 3773)).toBe("own_port");
  });
});

describe("callsOf", () => {
  it("reads a build's calls and fills what an older build leaves out", () => {
    const calls = callsOf(
      JSON.stringify({
        version: 1,
        calls: [
          {
            space: "api",
            module: "desk",
            name: "ask",
            access: "pub",
            by: "http",
            path: "/__jac/call/api/desk/ask",
            takes: [{ name: "question", type: "str", required: true, schema: { type: "string" } }],
            gives: { type: "str", schema: { type: "string" } },
          },
        ],
      }),
    );
    expect(calls).toEqual([
      {
        space: "api",
        module: "desk",
        name: "ask",
        kind: "function",
        access: "pub",
        by: "http",
        path: "/__jac/call/api/desk/ask",
        stream: false,
        takes: [{ name: "question", type: "str", required: true, schema: { type: "string" } }],
        gives: { type: "str", schema: { type: "string" } },
        file: "",
        line: 0,
      },
    ]);
  });

  it("gives null for a file that is not a build's calls", () => {
    expect(callsOf("{}")).toBeNull();
    expect(callsOf("not json")).toBeNull();
  });
});
