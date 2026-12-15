import type { ProjectArchitecturePart } from "@t3tools/contracts";

import type { ArchitectureReview } from "./architectureModel";

export const DIAGRAM_WIDTH = 560;
const SIDE_LANE = 60;
const BOX_GAP = 20;
const BOX_MAX_WIDTH = 240;
export const HEADER_HEIGHT = 40;
export const FILE_ROW_HEIGHT = 30;
const BOX_PADDING_BOTTOM = 8;
const ROW_GAP = 84;
const CORNER = 18;

export interface DiagramFile {
  readonly part: ProjectArchitecturePart;
  readonly y: number;
}

export interface DiagramBox {
  readonly name: string;
  /** What the group says it owns, broken into the lines that fit its box. */
  readonly docLines: ReadonlyArray<string>;
  /** Where the list of files starts, below the name and the description. */
  readonly filesTop: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly changed: boolean;
  readonly files: ReadonlyArray<DiagramFile>;
}

export interface DiagramEdge {
  readonly key: string;
  readonly path: string;
  /** Names of the groups the line joins, so pointing at one can light up its lines. */
  readonly from: string;
  readonly to: string;
  readonly start: readonly [number, number];
  readonly end: readonly [number, number];
}

export interface ArchitectureDiagramLayout {
  readonly width: number;
  readonly height: number;
  readonly boxes: ReadonlyArray<DiagramBox>;
  readonly edges: ReadonlyArray<DiagramEdge>;
}

export const DOC_LINE_HEIGHT = 15;
const DOC_CHARACTER_WIDTH = 5.3;
const DOC_MAX_LINES = 4;

/** Breaks a sentence at spaces into lines of at most `room` characters. */
export function wrapWords(text: string, room: number): ReadonlyArray<string> {
  const lines: Array<string> = [];
  for (const word of text.split(/\s+/).filter((part) => part !== "")) {
    const last = lines.at(-1);
    if (last !== undefined && last.length + 1 + word.length <= room) {
      lines[lines.length - 1] = `${last} ${word}`;
    } else {
      lines.push(word);
    }
  }
  if (lines.length <= DOC_MAX_LINES) return lines;
  return [...lines.slice(0, DOC_MAX_LINES - 1), `${lines[DOC_MAX_LINES - 1]}…`];
}

type Point = readonly [number, number];

/** A path through right-angle turns, each turn rounded. */
function roundedPath(points: ReadonlyArray<Point>): string {
  const first = points[0];
  if (first === undefined) return "";
  let path = `M ${first[0]} ${first[1]}`;
  for (let index = 1; index < points.length; index++) {
    const [x, y] = points[index] as Point;
    const next = points[index + 1];
    const [fromX, fromY] = points[index - 1] as Point;
    if (next === undefined) {
      path += ` L ${x} ${y}`;
      continue;
    }
    const radius = Math.min(
      CORNER,
      (Math.abs(x - fromX) + Math.abs(y - fromY)) / 2,
      (Math.abs(next[0] - x) + Math.abs(next[1] - y)) / 2,
    );
    const inX = x - Math.sign(x - fromX) * radius;
    const inY = y - Math.sign(y - fromY) * radius;
    const outX = x + Math.sign(next[0] - x) * radius;
    const outY = y + Math.sign(next[1] - y) * radius;
    path += ` L ${inX} ${inY} Q ${x} ${y} ${outX} ${outY}`;
  }
  return path;
}

export function layoutArchitectureDiagram(review: ArchitectureReview): ArchitectureDiagramLayout {
  // review.groups already lists a group after the groups it uses, so one pass settles the rows.
  const rowByGroup = new Map<string, number>();
  for (const group of review.groups) {
    const below = group.uses.flatMap((name) => rowByGroup.get(name) ?? []);
    rowByGroup.set(group.name, below.length === 0 ? 0 : Math.max(...below) + 1);
  }
  const rowCount = Math.max(0, ...rowByGroup.values()) + (review.groups.length === 0 ? 0 : 1);

  const boxes = new Map<string, DiagramBox & { readonly row: number }>();
  let y = 8;
  for (let row = 0; row < rowCount; row++) {
    const groups = review.groups.filter((group) => rowByGroup.get(group.name) === row);
    const width = Math.min(
      BOX_MAX_WIDTH,
      (DIAGRAM_WIDTH - 2 * SIDE_LANE - BOX_GAP * (groups.length - 1)) / groups.length,
    );
    const rowWidth = width * groups.length + BOX_GAP * (groups.length - 1);
    let x = (DIAGRAM_WIDTH - rowWidth) / 2;
    let rowHeight = 0;
    for (const group of groups) {
      const docLines = wrapWords(group.doc, Math.floor((width - 28) / DOC_CHARACTER_WIDTH));
      const filesOffset =
        HEADER_HEIGHT + (docLines.length === 0 ? 0 : docLines.length * DOC_LINE_HEIGHT + 8);
      const height = filesOffset + group.parts.length * FILE_ROW_HEIGHT + BOX_PADDING_BOTTOM;
      boxes.set(group.name, {
        name: group.name,
        docLines,
        filesTop: y + filesOffset,
        row,
        x,
        y,
        width,
        height,
        changed: group.parts.some((part) => part.change !== "none"),
        files: group.parts.map((part, index) => ({
          part,
          y: y + filesOffset + index * FILE_ROW_HEIGHT,
        })),
      });
      x += width + BOX_GAP;
      rowHeight = Math.max(rowHeight, height);
    }
    y += rowHeight + ROW_GAP;
  }

  const links = review.groups.flatMap((group) =>
    group.uses.flatMap((name) => {
      const from = boxes.get(name);
      const to = boxes.get(group.name);
      return from === undefined || to === undefined || from.row >= to.row ? [] : [{ from, to }];
    }),
  );
  const centre = (box: DiagramBox) => box.x + box.width / 2;
  type Link = (typeof links)[number];
  const skipsRows = (link: Link) => link.to.row > link.from.row + 1;
  const usesLeftLane = (link: Link) => centre(link.from) < DIAGRAM_WIDTH / 2;
  // Where a line heads once it leaves a box: a line that skips rows heads for its side lane.
  const heading = (link: Link, end: "from" | "to") => {
    if (skipsRows(link)) return usesLeftLane(link) ? -1 : DIAGRAM_WIDTH + 1;
    return centre(end === "from" ? link.to : link.from);
  };
  // Each line gets its own spot on a box edge, ordered by where it heads, so lines fan out
  // instead of crossing.
  const anchor = (link: Link, end: "from" | "to") => {
    const box = link[end];
    const ordered = links
      .filter((other) => other[end] === box)
      .toSorted((a, b) => heading(a, end) - heading(b, end));
    return box.x + (box.width * (ordered.indexOf(link) + 1)) / (ordered.length + 1);
  };

  let leftLanes = 0;
  let rightLanes = 0;
  const edges = links.map((link, index) => {
    const { from, to } = link;
    const startX = anchor(link, "from");
    const endX = anchor(link, "to");
    const startY = from.y + from.height;
    const endY = to.y;
    const stagger = 22 + (index % 3) * 10;
    const from_ = from.name;
    // Neighbouring rows are joined by one soft curve; a line that skips a row runs down the empty
    // lane beside the boxes, not behind them.
    const path = !skipsRows(link)
      ? `M ${startX} ${startY} C ${startX} ${(startY + endY) / 2}, ${endX} ${(startY + endY) / 2}, ${endX} ${endY}`
      : (() => {
          const lane = usesLeftLane(link)
            ? SIDE_LANE - 20 - leftLanes++ * 12
            : DIAGRAM_WIDTH - SIDE_LANE + 20 + rightLanes++ * 12;
          return roundedPath([
            [startX, startY],
            [startX, startY + stagger],
            [lane, startY + stagger],
            [lane, endY - stagger],
            [endX, endY - stagger],
            [endX, endY],
          ]);
        })();
    return {
      key: `${from_}\u0000${to.name}`,
      path,
      from: from_,
      to: to.name,
      start: [startX, startY] as const,
      end: [endX, endY] as const,
    };
  });

  return {
    width: DIAGRAM_WIDTH,
    height: Math.max(0, y - ROW_GAP) + 8,
    boxes: [...boxes.values()],
    edges,
  };
}
