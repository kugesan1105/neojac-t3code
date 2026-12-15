import type { ProjectArchitecturePart } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useState } from "react";

import {
  type ArchitectureDiagramLayout,
  type DiagramBox,
  type DiagramFile,
  DOC_LINE_HEIGHT,
  FILE_ROW_HEIGHT,
  HEADER_HEIGHT,
} from "./architectureDiagram";
import type { ArchitectureReview } from "./architectureModel";

const CHARACTER_WIDTH = 7.3;

const fit = (text: string, width: number) => {
  const room = Math.max(4, Math.floor(width / CHARACTER_WIDTH));
  return text.length <= room ? text : `${text.slice(0, room - 1)}…`;
};

const labelOf = (part: ProjectArchitecturePart) => (part.file === "" ? part.name : part.file);

const FILE_GLYPH = "M2.5 1h4L9.5 4v7h-7z M6.5 1v3h3";

function FileLine(props: {
  readonly box: DiagramBox;
  readonly file: DiagramFile;
  readonly selected: boolean;
  readonly related: boolean;
  /** Changed by the agent's latest step, so it is the place to look right now. */
  readonly fresh: boolean;
  readonly onSelect: () => void;
  readonly onHover: (hovered: boolean) => void;
}) {
  const { box, file } = props;
  const { part } = file;
  const changed = part.change !== "none";
  const middle = file.y + FILE_ROW_HEIGHT / 2;
  const added = `+${part.linesAdded}`;
  const removed = `−${part.linesRemoved}`;
  const countsWidth = changed ? (added.length + removed.length + 1) * 6.6 + 8 : 0;
  return (
    <g
      role="button"
      tabIndex={0}
      aria-pressed={props.selected}
      className="group/file cursor-pointer outline-none"
      onClick={props.onSelect}
      onKeyDown={(event) => {
        if (event.key === "Enter") props.onSelect();
      }}
      onPointerEnter={() => props.onHover(true)}
      onPointerLeave={() => props.onHover(false)}
      onFocus={() => props.onHover(true)}
      onBlur={() => props.onHover(false)}
    >
      <rect
        x={box.x + 6}
        y={file.y + 2}
        width={box.width - 12}
        height={FILE_ROW_HEIGHT - 4}
        rx={8}
        strokeWidth={props.fresh || props.selected ? 1.5 : 0}
        className={
          props.fresh
            ? "fill-success/25 stroke-success"
            : props.selected
              ? "fill-primary/15 stroke-primary"
              : changed
                ? "fill-success/10 group-hover/file:fill-success/20"
                : props.related
                  ? "fill-accent"
                  : "fill-transparent group-hover/file:fill-accent group-focus-visible/file:fill-accent"
        }
      />
      {changed ? (
        <rect
          x={box.x + 6}
          y={file.y + 8}
          width={3}
          height={FILE_ROW_HEIGHT - 16}
          rx={1.5}
          className="fill-success"
        />
      ) : null}
      <path
        d={FILE_GLYPH}
        transform={`translate(${box.x + 16} ${middle - 6})`}
        fill="none"
        strokeWidth={1}
        strokeLinejoin="round"
        className={changed ? "stroke-success" : "stroke-muted-foreground"}
      />
      <text
        x={box.x + 33}
        y={middle}
        dominantBaseline="central"
        fontSize={12}
        className={
          changed ? "fill-foreground font-mono font-medium" : "fill-muted-foreground font-mono"
        }
      >
        {fit(labelOf(part), box.width - 46 - countsWidth)}
      </text>
      {changed ? (
        <text
          x={box.x + box.width - 14}
          y={middle}
          dominantBaseline="central"
          textAnchor="end"
          fontSize={11}
          className="font-mono"
        >
          <tspan className="fill-success">{added}</tspan>
          <tspan dx={5} className="fill-destructive">
            {removed}
          </tspan>
        </text>
      ) : null}
    </g>
  );
}

/** What the hovered file takes from other files and what it hands to them. */
function HoverCard(props: {
  readonly review: ArchitectureReview;
  readonly layout: ArchitectureDiagramLayout;
  readonly box: DiagramBox;
  readonly file: DiagramFile;
}) {
  const gt = useGT();
  const { review, layout, box, file } = props;
  const nameOf = (id: string) => {
    const part = review.partsById.get(id);
    return part === undefined ? id : labelOf(part);
  };
  const gets = review.links.filter((link) => link.to === file.part.id);
  const gives = review.links.filter((link) => link.from === file.part.id);
  const wholeUses = gets.filter((link) => link.names.length === 0).map((link) => nameOf(link.from));
  const wholeUsers = gives.filter((link) => link.names.length === 0).map((link) => nameOf(link.to));
  const line = (key: string, lead: string, names: ReadonlyArray<string>) => (
    <div key={key} className="flex flex-col gap-1">
      <p className="text-2xs font-medium tracking-wide text-muted-foreground uppercase">{lead}</p>
      <p className="flex flex-wrap gap-1">
        {names.map((name) => (
          <code
            key={name}
            className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-2xs text-foreground"
          >
            {name}
          </code>
        ))}
      </p>
    </div>
  );
  return (
    <div
      className="pointer-events-none absolute z-10 flex w-72 max-w-full flex-col gap-2.5 rounded-xl border border-border bg-popover/95 p-3 text-xs shadow-xl backdrop-blur"
      style={{
        left: `${Math.min(box.x, layout.width - 290) * (100 / layout.width)}%`,
        top: `${(file.y + FILE_ROW_HEIGHT + 4) * (100 / layout.height)}%`,
      }}
    >
      <p className="font-mono font-medium text-foreground">{labelOf(file.part)}</p>
      {file.part.doc === "" ? null : (
        <p className="leading-relaxed text-foreground">{file.part.doc}</p>
      )}
      {gets.length === 0 && gives.length === 0 ? (
        <p className="text-muted-foreground">{gt("Not connected to any other file.")}</p>
      ) : null}
      {gets
        .filter((link) => link.names.length > 0)
        .map((link) =>
          line(`gets:${link.from}`, gt("From {file}", { file: nameOf(link.from) }), link.names),
        )}
      {wholeUses.length === 0 ? null : line("uses", gt("Also uses"), wholeUses)}
      {gives
        .filter((link) => link.names.length > 0)
        .map((link) =>
          line(`gives:${link.to}`, gt("To {file}", { file: nameOf(link.to) }), link.names),
        )}
      {wholeUsers.length === 0 ? null : line("users", gt("Used by"), wholeUsers)}
    </div>
  );
}

export function ArchitectureDiagram(props: {
  readonly review: ArchitectureReview;
  readonly layout: ArchitectureDiagramLayout;
  readonly selectedId: string | null;
  readonly freshIds: ReadonlySet<string>;
  readonly onSelect: (part: ProjectArchitecturePart) => void;
}) {
  const gt = useGT();
  const { review, layout } = props;
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const relatedIds = new Set(
    hoveredId === null
      ? []
      : review.links.flatMap((link) =>
          link.from === hoveredId ? [link.to] : link.to === hoveredId ? [link.from] : [],
        ),
  );
  const hovered =
    hoveredId === null
      ? null
      : (layout.boxes
          .flatMap((box) => box.files.map((file) => ({ box, file })))
          .find((entry) => entry.file.part.id === hoveredId) ?? null);
  const hoveredGroup = hovered?.box.name ?? null;
  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="w-full overflow-visible"
        role="group"
        aria-label={gt("Diagram of the project's groups and what each one uses")}
      >
        <defs>
          <marker
            id="architecture-arrow"
            markerWidth="7"
            markerHeight="7"
            refX="5.5"
            refY="3.5"
            orient="auto"
          >
            <path
              d="M 1 1 L 5.5 3.5 L 1 6"
              fill="none"
              strokeWidth={1.2}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="stroke-muted-foreground"
            />
          </marker>
          <marker
            id="architecture-arrow-lit"
            markerWidth="7"
            markerHeight="7"
            refX="5.5"
            refY="3.5"
            orient="auto"
          >
            <path
              d="M 1 1 L 5.5 3.5 L 1 6"
              fill="none"
              strokeWidth={1.2}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="stroke-primary"
            />
          </marker>
        </defs>
        {layout.edges.map((edge) => {
          const lit =
            hoveredGroup !== null && (edge.from === hoveredGroup || edge.to === hoveredGroup);
          return (
            <g key={edge.key} opacity={hoveredGroup === null || lit ? 1 : 0.25}>
              <path
                d={edge.path}
                fill="none"
                strokeWidth={lit ? 1.75 : 1.25}
                strokeLinecap="round"
                className={lit ? "stroke-primary" : "stroke-muted-foreground/70"}
                markerEnd={lit ? "url(#architecture-arrow-lit)" : "url(#architecture-arrow)"}
              />
              <circle
                cx={edge.start[0]}
                cy={edge.start[1]}
                r={3}
                strokeWidth={1.25}
                className={
                  lit
                    ? "fill-background stroke-primary"
                    : "fill-background stroke-muted-foreground/70"
                }
              />
            </g>
          );
        })}
        {layout.boxes.map((box) => {
          const changedCount = box.files.filter((file) => file.part.change !== "none").length;
          return (
            <g key={box.name}>
              <rect
                x={box.x}
                y={box.y}
                width={box.width}
                height={box.height}
                rx={14}
                strokeWidth={1}
                style={{ filter: "drop-shadow(0 6px 14px rgb(0 0 0 / 0.18))" }}
                className={
                  box.name === hoveredGroup
                    ? "fill-card stroke-primary/60"
                    : "fill-card stroke-border"
                }
              />
              <rect
                x={box.x + 14}
                y={box.y + 14}
                width={12}
                height={12}
                rx={4}
                className="fill-primary"
              />
              <text
                x={box.x + 34}
                y={box.y + 20}
                dominantBaseline="central"
                fontSize={13}
                className="fill-foreground font-semibold"
              >
                {box.name}
              </text>
              <text
                x={box.x + box.width - 14}
                y={box.y + 20}
                dominantBaseline="central"
                textAnchor="end"
                fontSize={11}
                className={changedCount > 0 ? "fill-success font-medium" : "fill-muted-foreground"}
              >
                {changedCount > 0
                  ? gt("{count} changed", { count: changedCount })
                  : gt("{count, plural, one {{count} file} other {{count} files}}", {
                      count: box.files.length,
                    })}
              </text>
              {box.docLines.map((line, index) => (
                <text
                  key={line}
                  x={box.x + 14}
                  y={box.y + HEADER_HEIGHT + 4 + index * DOC_LINE_HEIGHT}
                  dominantBaseline="central"
                  fontSize={11}
                  className="fill-muted-foreground"
                >
                  {line}
                </text>
              ))}
              <line
                x1={box.x + 1}
                x2={box.x + box.width - 1}
                y1={box.filesTop - 3}
                y2={box.filesTop - 3}
                className="stroke-border"
              />
              {box.files.map((file) => (
                <FileLine
                  key={file.part.id}
                  box={box}
                  file={file}
                  selected={file.part.id === props.selectedId}
                  related={relatedIds.has(file.part.id)}
                  fresh={props.freshIds.has(file.part.id)}
                  onSelect={() => props.onSelect(file.part)}
                  onHover={(isHovered) =>
                    setHoveredId((current) =>
                      isHovered ? file.part.id : current === file.part.id ? null : current,
                    )
                  }
                />
              ))}
            </g>
          );
        })}
      </svg>
      {hovered === null ? null : (
        <HoverCard review={review} layout={layout} box={hovered.box} file={hovered.file} />
      )}
    </div>
  );
}
