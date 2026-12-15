import type { ProjectArchitecturePart } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { DIAGRAM_WIDTH, layoutArchitectureDiagram, wrapWords } from "./architectureDiagram";
import { buildArchitectureReview } from "./architectureModel";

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

const review = buildArchitectureReview({
  title: "helpdesk",
  comparedWith: "main",
  groups: [
    { name: "shared", doc: "", outside: false, parts: [part("model")] },
    { name: "ui", doc: "", outside: false, parts: [part("drafting")] },
    {
      name: "service",
      doc: "",
      outside: false,
      parts: [part("desk", { change: "changed", linesAdded: 2 })],
    },
    { name: "pages", doc: "", outside: false, parts: [part("index"), part("staff")] },
  ],
  links: [
    { from: "module:model", to: "module:desk", names: [] },
    { from: "module:model", to: "module:index", names: [] },
    { from: "module:drafting", to: "module:index", names: [] },
    { from: "module:desk", to: "module:staff", names: [] },
  ],
});

describe("layoutArchitectureDiagram", () => {
  it("puts a group in the row below every group it uses", () => {
    const layout = layoutArchitectureDiagram(review);
    const top = (name: string) => layout.boxes.find((box) => box.name === name)?.y ?? -1;

    expect(top("shared")).toBe(top("ui"));
    expect(top("service")).toBeGreaterThan(top("shared"));
    expect(top("pages")).toBeGreaterThan(top("service"));
  });

  it("keeps boxes from overlapping and inside the drawing", () => {
    const layout = layoutArchitectureDiagram(review);

    for (const box of layout.boxes) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(DIAGRAM_WIDTH);
      expect(box.y + box.height).toBeLessThanOrEqual(layout.height);
      for (const other of layout.boxes) {
        if (other === box || other.y !== box.y) continue;
        expect(box.x + box.width <= other.x || other.x + other.width <= box.x).toBe(true);
      }
    }
  });

  it("draws one line per pair of groups", () => {
    const layout = layoutArchitectureDiagram(review);

    expect(layout.edges.map((edge) => edge.key.replace("\u0000", ">"))).toEqual([
      "shared>service",
      "shared>pages",
      "ui>pages",
      "service>pages",
    ]);
  });
});

describe("wrapWords", () => {
  it("breaks at spaces and cuts a long description off after four lines", () => {
    expect(wrapWords("Keeps the tickets and sends replies", 18)).toEqual([
      "Keeps the tickets",
      "and sends replies",
    ]);
    expect(wrapWords("one two three four five six", 5)).toEqual(["one", "two", "three", "four…"]);
    expect(wrapWords("", 20)).toEqual([]);
  });
});
