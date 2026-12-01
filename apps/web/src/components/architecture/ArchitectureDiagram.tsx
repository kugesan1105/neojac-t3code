import type { ProjectArchitecturePart } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useState } from "react";

import {
  type ArchitectureDiagramLayout,
  type DiagramBox,
  type DiagramFile,
  FILE_ROW_HEIGHT,
} from "./architectureDiagram";
import type { ArchitectureReview } from "./architectureModel";

const CHARACTER_WIDTH = 7.3;

const fit = (text: string, width: number) => {
  const room = Math.max(4, Math.floor(width / CHARACTER_WIDTH));
  return text.length <= room ? text : `${text.slice(0, room - 1)}…`;
};

const labelOf = (part: ProjectArchitecturePart) => (part.file === "" ? part.name : part.file);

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
  const counts = changed ? `+${part.linesAdded} −${part.linesRemoved}` : "";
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
        x={box.x + 4}
        y={file.y}
        width={box.width - 8}
        height={FILE_ROW_HEIGHT}
        rx={5}
        strokeWidth={props.fresh ? 2 : 1}
        className={
          props.fresh
            ? "fill-success/20 stroke-success"
            : props.selected
              ? "fill-accent stroke-ring"
              : props.related
                ? "fill-accent stroke-transparent"
                : "fill-transparent stroke-transparent group-hover/file:fill-accent group-focus-visible/file:fill-accent"
        }
      />
      <text
        x={box.x + 14}
        y={file.y + FILE_ROW_HEIGHT / 2}
        dominantBaseline="central"
        fontSize={12}
        className={changed ? "fill-success font-mono font-medium" : "fill-foreground font-mono"}
      >
        {fit(labelOf(part), box.width - 26 - counts.length * CHARACTER_WIDTH)}
      </text>
      {changed ? (
        <text
          x={box.x + box.width - 10}
          y={file.y + FILE_ROW_HEIGHT / 2}
          dominantBaseline="central"
          textAnchor="end"
          fontSize={11}
          className="fill-success font-mono"
        >
          {counts}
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
    <p key={key} className="leading-relaxed">
      <span className="text-muted-foreground">{lead}</span>{" "}
      <span className="font-mono text-foreground">{names.join(", ")}</span>
    </p>
  );
  return (
    <div
      className="pointer-events-none absolute z-10 flex w-72 max-w-full flex-col gap-1 rounded-lg border border-border bg-popover p-3 text-xs shadow-lg"
      style={{
        left: `${Math.min(box.x, layout.width - 290) * (100 / layout.width)}%`,
        top: `${(file.y + FILE_ROW_HEIGHT + 4) * (100 / layout.height)}%`,
      }}
    >
      <p className="font-mono font-medium text-foreground">{labelOf(file.part)}</p>
      {gets.length === 0 && gives.length === 0 ? (
        <p className="text-muted-foreground">{gt("Not connected to any other file.")}</p>
      ) : null}
      {gets
        .filter((link) => link.names.length > 0)
        .map((link) =>
          line(
            `gets:${link.from}`,
            gt("Gets from {file}:", { file: nameOf(link.from) }),
            link.names,
          ),
        )}
      {wholeUses.length === 0
        ? null
        : line("uses", gets.length > wholeUses.length ? gt("Also uses:") : gt("Uses:"), wholeUses)}
      {gives
        .filter((link) => link.names.length > 0)
        .map((link) =>
          line(`gives:${link.to}`, gt("Gives to {file}:", { file: nameOf(link.to) }), link.names),
        )}
      {wholeUsers.length === 0 ? null : line("users", gt("Used by:"), wholeUsers)}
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
  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="w-full"
        role="group"
        aria-label={gt("Diagram of the project's groups and what each one uses")}
      >
        <defs>
          <marker
            id="architecture-arrow"
            markerWidth="8"
            markerHeight="8"
            refX="7"
            refY="4"
            orient="auto"
          >
            <path d="M 0 0 L 8 4 L 0 8 z" className="fill-primary" />
          </marker>
        </defs>
        {layout.edges.map((edge) => (
          <path
            key={edge.key}
            d={edge.path}
            fill="none"
            strokeWidth={1.5}
            className="stroke-primary/70"
            markerEnd="url(#architecture-arrow)"
          />
        ))}
        {layout.boxes.map((box) => (
          <g key={box.name}>
            <rect
              x={box.x}
              y={box.y}
              width={box.width}
              height={box.height}
              rx={10}
              strokeWidth={1.5}
              className="fill-card stroke-primary/60"
            />
            <text
              x={box.x + 14}
              y={box.y + 17}
              dominantBaseline="central"
              fontSize={12}
              className="fill-primary font-semibold"
            >
              {box.name}
            </text>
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
        ))}
      </svg>
      {hovered === null ? null : (
        <HoverCard review={review} layout={layout} box={hovered.box} file={hovered.file} />
      )}
    </div>
  );
}
