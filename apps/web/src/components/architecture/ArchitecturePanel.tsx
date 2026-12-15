import type { EnvironmentId, ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import { MinusIcon, PlusIcon, RefreshCwIcon } from "lucide-react";
import { revisionedQuery } from "@t3tools/client-runtime/state/revisionedQuery";
import { useGT } from "gt-react";
import { useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { useThreadCheckpointSummaries } from "~/state/entities";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQuery } from "~/state/query";

import { ArchitectureDiagram } from "./ArchitectureDiagram";
import { ArchitectureFileDiff, ArchitectureTurnDiff } from "./ArchitectureFileDiff";
import { ArchitectureFileSource } from "./ArchitectureFileSource";
import { layoutArchitectureDiagram } from "./architectureDiagram";
import {
  type ArchitectureReview,
  architectureForTurn,
  buildArchitectureReview,
} from "./architectureModel";

function Notice(props: { readonly title: string; readonly children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 p-6 text-sm">
      <p className="font-medium text-foreground">{props.title}</p>
      <div className="text-muted-foreground">{props.children}</div>
    </div>
  );
}

const MIN_DETAIL_HEIGHT = 96;
const MIN_DIAGRAM_HEIGHT = 120;
const DEFAULT_DETAIL_HEIGHT = 280;
const KEYBOARD_RESIZE_STEP = 24;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.25;

function ReviewBody(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly workspaceMutationId: string | null;
  readonly review: ArchitectureReview;
  /** The agent turn whose changes are marked; null marks everything changed up to now. */
  readonly turn: { readonly threadId: ThreadId; readonly turnCount: number } | null;
  /** Files the turn changed that belong to no part of the diagram. */
  readonly outsideDiagram: ReadonlyArray<string>;
  readonly detailHeight: number;
  readonly onDetailHeightChange: (height: number) => void;
  readonly zoom: number;
  readonly onZoomChange: (zoom: number) => void;
  readonly onOpenFile: (relativePath: string) => void;
}) {
  const gt = useGT();
  const { review } = props;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Remembers how each file stood at the last read, so a read that differs shows which files the
  // agent has just touched.
  const marks = JSON.stringify(
    review.changed.map((entry) => [entry.part.id, entry.part.linesAdded, entry.part.linesRemoved]),
  );
  const [seen, setSeen] = useState({ marks, fresh: new Set<string>() });
  if (seen.marks !== marks) {
    const before = new Map(
      (JSON.parse(seen.marks) as ReadonlyArray<[string, number, number]>).map(
        ([id, added, removed]) => [id, `${added}:${removed}`],
      ),
    );
    setSeen({
      marks,
      fresh: new Set(
        review.changed
          .filter(
            (entry) =>
              before.get(entry.part.id) !== `${entry.part.linesAdded}:${entry.part.linesRemoved}`,
          )
          .map((entry) => entry.part.id),
      ),
    });
  }
  const selected = selectedId === null ? null : (review.partsById.get(selectedId) ?? null);
  const [wholeFile, setWholeFile] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const resizeTo = (height: number) => {
    const available = container.current?.clientHeight ?? 0;
    props.onDetailHeightChange(
      Math.round(Math.min(Math.max(height, MIN_DETAIL_HEIGHT), available - MIN_DIAGRAM_HEIGHT)),
    );
  };
  const hasDiff =
    selected !== null &&
    selected.change !== "none" &&
    selected.file !== "" &&
    (props.turn !== null || review.comparedWith !== null);
  const canShowSource =
    selected !== null &&
    selected.file !== "" &&
    selected.change !== "removed" &&
    props.turn === null;
  return (
    <div ref={container} className="flex min-h-0 flex-1 flex-col">
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={canvas}
          className="scrollbar-gutter-both flex min-h-0 flex-1 cursor-grab flex-col gap-4 overflow-auto p-5 pb-16 active:cursor-grabbing"
          // The dotted paper is what tells a diagram you can move apart from a page you read.
          style={{
            backgroundImage: "radial-gradient(var(--border) 1px, transparent 1px)",
            backgroundSize: "18px 18px",
          }}
          onPointerDown={(event) => {
            // A press on a file is a click on it; a press on the empty canvas starts a drag.
            if (event.target instanceof Element && event.target.closest("[role=button],button")) {
              return;
            }
            drag.current = {
              x: event.clientX,
              y: event.clientY,
              left: event.currentTarget.scrollLeft,
              top: event.currentTarget.scrollTop,
            };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (drag.current === null || !event.currentTarget.hasPointerCapture(event.pointerId)) {
              return;
            }
            event.currentTarget.scrollLeft = drag.current.left - (event.clientX - drag.current.x);
            event.currentTarget.scrollTop = drag.current.top - (event.clientY - drag.current.y);
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
        >
          <div className="mx-auto mt-8 shrink-0" style={{ width: `${props.zoom * 100}%` }}>
            <ArchitectureDiagram
              review={review}
              layout={layoutArchitectureDiagram(review)}
              selectedId={selectedId}
              freshIds={seen.fresh}
              onSelect={(part) => {
                setSelectedId(part.id === selectedId ? null : part.id);
                setWholeFile(false);
              }}
            />
          </div>
        </div>
        <div className="pointer-events-none absolute top-3 left-3 flex max-w-2/3 flex-col items-start gap-1.5">
          <p className="rounded-full border border-border bg-popover/90 px-3 py-1 text-xs text-foreground shadow-sm backdrop-blur">
            {props.turn !== null
              ? gt(
                  "{count, plural, =0 {Turn {turn} changed nothing in the diagram.} one {Turn {turn} changed {count} file.} other {Turn {turn} changed {count} files.}}",
                  { count: review.changed.length, turn: props.turn.turnCount },
                )
              : review.comparedWith === null
                ? gt("Changes are not marked because this project has no Git commit yet.")
                : review.changed.length === 0
                  ? gt("Nothing has changed since {revision}.", { revision: review.comparedWith })
                  : gt(
                      "{count, plural, one {{count} file changed since {revision}.} other {{count} files changed since {revision}.}}",
                      { count: review.changed.length, revision: review.comparedWith },
                    )}
          </p>
          {props.outsideDiagram.length === 0 ? null : (
            <p className="rounded-lg border border-border bg-popover/90 px-3 py-1 text-2xs leading-relaxed text-muted-foreground shadow-sm backdrop-blur">
              {gt("Also changed, outside the diagram: {files}", {
                files: props.outsideDiagram.join(", "),
              })}
            </p>
          )}
        </div>
        <div className="absolute right-3 bottom-3 flex items-center gap-0.5 rounded-full border border-border bg-popover/90 p-0.5 shadow-md backdrop-blur">
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt("Zoom out")}
            disabled={props.zoom <= MIN_ZOOM}
            onClick={() => props.onZoomChange(Math.max(MIN_ZOOM, props.zoom - ZOOM_STEP))}
          >
            <MinusIcon />
          </Button>
          <Button
            size="xs"
            variant="ghost"
            aria-label={gt("Reset the zoom")}
            onClick={() => props.onZoomChange(1)}
          >
            {Math.round(props.zoom * 100)}%
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt("Zoom in")}
            disabled={props.zoom >= MAX_ZOOM}
            onClick={() => props.onZoomChange(Math.min(MAX_ZOOM, props.zoom + ZOOM_STEP))}
          >
            <PlusIcon />
          </Button>
        </div>
      </div>
      {selected === null ? null : (
        <>
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label={gt("Resize the code area")}
            aria-valuenow={props.detailHeight}
            tabIndex={0}
            className="group/handle flex h-2.5 shrink-0 cursor-row-resize touch-none items-center justify-center border-t border-border outline-none hover:bg-accent focus-visible:bg-accent"
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
              const bottom = container.current?.getBoundingClientRect().bottom ?? 0;
              resizeTo(bottom - event.clientY);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowUp") resizeTo(props.detailHeight + KEYBOARD_RESIZE_STEP);
              if (event.key === "ArrowDown") resizeTo(props.detailHeight - KEYBOARD_RESIZE_STEP);
            }}
          >
            <span className="h-0.5 w-8 rounded-full bg-border group-hover/handle:bg-muted-foreground" />
          </div>
          <section className="flex shrink-0 flex-col" style={{ height: props.detailHeight }}>
            <div className="flex items-center gap-1 border-b border-border bg-muted/40 px-3 py-1.5">
              <p className="min-w-0 flex-1 truncate font-mono text-xs font-medium text-foreground">
                {selected.file === "" ? selected.name : selected.file}
              </p>
              {hasDiff && canShowSource ? (
                <>
                  <Button
                    size="xs"
                    variant={wholeFile ? "ghost" : "secondary"}
                    aria-pressed={!wholeFile}
                    onClick={() => setWholeFile(false)}
                  >
                    {gt("Changes", { $context: "show only the changed lines of a file" })}
                  </Button>
                  <Button
                    size="xs"
                    variant={wholeFile ? "secondary" : "ghost"}
                    aria-pressed={wholeFile}
                    onClick={() => setWholeFile(true)}
                  >
                    {gt("Whole file")}
                  </Button>
                </>
              ) : null}
              {selected.file === "" || selected.change === "removed" ? null : (
                <Button size="xs" variant="ghost" onClick={() => props.onOpenFile(selected.file)}>
                  {gt("Open in a tab")}
                </Button>
              )}
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-auto">
              {hasDiff && props.turn !== null ? (
                <ArchitectureTurnDiff
                  key={selected.id}
                  environmentId={props.environmentId}
                  threadId={props.turn.threadId}
                  turnCount={props.turn.turnCount}
                  file={selected.file}
                />
              ) : hasDiff && !(wholeFile && canShowSource) && review.comparedWith !== null ? (
                <ArchitectureFileDiff
                  key={selected.id}
                  environmentId={props.environmentId}
                  cwd={props.cwd}
                  file={selected.file}
                  comparedWith={review.comparedWith}
                  workspaceMutationId={props.workspaceMutationId}
                />
              ) : canShowSource ? (
                <ArchitectureFileSource
                  key={selected.id}
                  environmentId={props.environmentId}
                  cwd={props.cwd}
                  file={selected.file}
                  workspaceMutationId={props.workspaceMutationId}
                />
              ) : (
                <p className="px-3 py-2 text-xs text-muted-foreground">
                  {selected.file === ""
                    ? gt("This is a package from outside the project.")
                    : gt("This turn did not change this file.")}
                </p>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

export function ArchitecturePanel(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  /** Changes whenever the agent or the user changes the project's files. */
  readonly workspaceMutationId: string | null;
  /** The thread whose agent turns the history lists. */
  readonly threadRef: ScopedThreadRef;
  readonly onOpenFile: (relativePath: string) => void;
}) {
  const gt = useGT();
  const turns = useThreadCheckpointSummaries(props.threadRef).toSorted(
    (left, right) => right.checkpointTurnCount - left.checkpointTurnCount,
  );
  const [turnCount, setTurnCount] = useState<number | null>(null);
  const turn = turns.find((summary) => summary.checkpointTurnCount === turnCount) ?? null;
  // Held here so the size the user dragged to survives a change of the step being shown.
  const [detailHeight, setDetailHeight] = useState(DEFAULT_DETAIL_HEIGHT);
  const [zoom, setZoom] = useState(1);
  const query = useEnvironmentQuery(
    revisionedQuery(
      projectEnvironment.readArchitecture({
        environmentId: props.environmentId,
        input: { cwd: props.cwd },
      }),
      props.workspaceMutationId ?? undefined,
    ),
  );
  const result = query.data;
  const allChanges = gt("All changes");
  const turnLabel = (count: number) =>
    gt("Turn {number}", { number: count, $context: "one request to the coding agent" });

  const body = () => {
    if (result === null) {
      return query.error === null ? (
        <Notice title={gt("Reading the project…")} />
      ) : (
        <Notice title={gt("The architecture could not be read.")}>{query.error}</Notice>
      );
    }
    switch (result.state) {
      case "no_archwire":
        return (
          <Notice title={gt("This project has no architecture file yet.")}>
            {gt(
              "The architecture view works for neojac projects. It reads a file named archwire.jac in the project folder, which lists the project's groups and what may use what.",
            )}
          </Notice>
        );
      case "neojac_not_found":
        return (
          <Notice title={gt("neojac is not installed on this machine.")}>
            {gt(
              "This project has an archwire.jac, but the neojac program that reads it was not found. Install neojac on the machine that runs this environment, then refresh.",
            )}
          </Notice>
        );
      case "wiring_errors":
        return (
          <Notice title={gt("The architecture file has mistakes, so neojac cannot describe it.")}>
            <p>
              {gt("This is what neojac reported. Fix these, or ask the agent to, then refresh.")}
            </p>
            <pre className="mt-2 overflow-x-auto rounded-md bg-muted p-3 font-mono text-2xs text-foreground">
              {result.diagnostics}
            </pre>
          </Notice>
        );
      case "ready": {
        const shown =
          turn === null
            ? { architecture: result.architecture, outsideDiagram: [] }
            : architectureForTurn(result.architecture, turn.files);
        return (
          <ReviewBody
            key={turn?.checkpointTurnCount ?? "now"}
            turn={
              turn === null
                ? null
                : { threadId: props.threadRef.threadId, turnCount: turn.checkpointTurnCount }
            }
            outsideDiagram={shown.outsideDiagram}
            environmentId={props.environmentId}
            cwd={props.cwd}
            workspaceMutationId={props.workspaceMutationId}
            review={buildArchitectureReview(shown.architecture)}
            detailHeight={detailHeight}
            onDetailHeightChange={setDetailHeight}
            zoom={zoom}
            onZoomChange={setZoom}
            onOpenFile={props.onOpenFile}
          />
        );
      }
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-1 border-b border-border px-3 py-2">
        <p className="mr-auto truncate text-sm font-medium text-foreground">
          {result?.state === "ready" ? result.architecture.title : gt("Architecture")}
        </p>
        {turns.length === 0 ? null : (
          <div className="w-40 shrink-0">
            <Select
              value={turn === null ? "now" : String(turn.checkpointTurnCount)}
              onValueChange={(value) => setTurnCount(value === "now" ? null : Number(value))}
            >
              <SelectTrigger size="sm" aria-label={gt("Which changes to mark on the diagram")}>
                <SelectValue>
                  {turn === null ? allChanges : turnLabel(turn.checkpointTurnCount)}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem value="now">{allChanges}</SelectItem>
                {turns.map((summary) => (
                  <SelectItem key={summary.runId} value={String(summary.checkpointTurnCount)}>
                    {turnLabel(summary.checkpointTurnCount)}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
        )}
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={gt("Refresh the architecture")}
          disabled={query.isPending}
          onClick={query.refresh}
        >
          <RefreshCwIcon />
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{body()}</div>
    </div>
  );
}
