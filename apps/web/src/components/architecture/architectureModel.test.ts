import type { ProjectArchitecture, ProjectArchitecturePart } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { architectureForTurn, buildArchitectureReview, moduleFileOf } from "./architectureModel";

const part = (
  name: string,
  changed?: Partial<ProjectArchitecturePart>,
): ProjectArchitecturePart => ({
  id: `module:${name}`,
  name,
  doc: "",
  file: `${name}.jac`,
  change: "none",
  linesAdded: 0,
  linesRemoved: 0,
  ...changed,
});

const architecture: ProjectArchitecture = {
  title: "helpdesk",
  comparedWith: "main",
  groups: [
    { name: "pages", doc: "", outside: false, parts: [part("index"), part("staff")] },
    {
      name: "service",
      doc: "",
      outside: false,
      parts: [part("desk", { change: "changed", linesAdded: 12, linesRemoved: 3 })],
    },
    {
      name: "shared",
      doc: "",
      outside: false,
      parts: [part("model", { change: "added", linesAdded: 5 })],
    },
    {
      name: "npm",
      doc: "",
      outside: true,
      parts: [{ ...part("@jac/runtime"), id: "package:npm:@jac/runtime" }],
    },
  ],
  links: [
    { from: "module:desk", to: "module:index", names: ["open_ticket"] },
    { from: "module:desk", to: "module:staff", names: ["close_ticket"] },
    { from: "module:model", to: "module:desk", names: ["Ticket"] },
    { from: "package:npm:@jac/runtime", to: "module:index", names: [] },
  ],
};

describe("buildArchitectureReview", () => {
  it("lists what changed with the parts a change can break", () => {
    const review = buildArchitectureReview(architecture);

    expect(
      review.changed.map((entry) => [
        entry.part.name,
        entry.groupName,
        entry.usedBy.map((user) => user.name),
      ]),
    ).toEqual([
      ["desk", "service", ["index", "staff"]],
      ["model", "shared", ["desk"]],
    ]);
    expect([review.linesAdded, review.linesRemoved]).toEqual([17, 3]);
  });

  it("lists a group after every group it uses", () => {
    const review = buildArchitectureReview(architecture);

    expect(review.groups.map((group) => [group.name, group.uses])).toEqual([
      ["shared", []],
      ["service", ["shared"]],
      ["pages", ["service"]],
    ]);
    expect(review.outsideNames).toEqual(["@jac/runtime"]);
  });

  it("keeps every group when two groups use each other", () => {
    const review = buildArchitectureReview({
      title: "loop",
      comparedWith: null,
      groups: [
        { name: "a", doc: "", outside: false, parts: [part("a")] },
        { name: "b", doc: "", outside: false, parts: [part("b")] },
      ],
      links: [
        { from: "module:a", to: "module:b", names: [] },
        { from: "module:b", to: "module:a", names: [] },
      ],
    });

    expect(review.groups.map((group) => group.name)).toEqual(["a", "b"]);
  });
});

describe("moduleFileOf", () => {
  it("finds the module an implementation file belongs to", () => {
    expect(moduleFileOf("pages/impl/index.impl.jac")).toBe("pages/index.jac");
    expect(moduleFileOf("desk.impl.jac")).toBe("desk.jac");
    expect(moduleFileOf("scene.impl/scene.faces.impl.jac")).toBe("scene.jac");
    expect(moduleFileOf("styles/site.css")).toBe("styles/site.css");
  });
});

describe("architectureForTurn", () => {
  it("marks the parts one turn changed and lists the files the diagram does not draw", () => {
    const turn = architectureForTurn(architecture, [
      { path: "impl/index.impl.jac", additions: 4, deletions: 1 },
      { path: "index.jac", additions: 2, deletions: 0 },
      { path: "styles/site.css", additions: 9, deletions: 0 },
    ]);

    const review = buildArchitectureReview(turn.architecture);
    expect(review.changed.map((entry) => [entry.part.name, entry.part.linesAdded])).toEqual([
      ["index", 6],
    ]);
    expect(turn.outsideDiagram).toEqual(["styles/site.css"]);
  });
});
