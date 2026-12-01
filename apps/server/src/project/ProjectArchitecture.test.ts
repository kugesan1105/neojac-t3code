import { describe, expect, it } from "vite-plus/test";

import { modulePaths, toArchitecture } from "./ProjectArchitecture.ts";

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
              box("module:desk", { file: "desk.jac", change: "changed", mark: "~ +12 −3" }),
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
        file: "desk.jac",
        change: "changed",
        linesAdded: 12,
        linesRemoved: 3,
      },
      {
        id: "module:drafting",
        name: "drafting",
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
