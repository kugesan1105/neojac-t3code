import { FileDiff } from "@pierre/diffs/react";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { revisionedQuery } from "@t3tools/client-runtime/state/revisionedQuery";
import { useGT } from "gt-react";

import { useRenderedAppearance } from "~/hooks/useTheme";
import { getRenderablePatch, useDiffThemeName } from "~/lib/diffRendering";
import { PREFERRED_HIGHLIGHTER } from "~/lib/syntaxHighlighting";
import { orchestrationEnvironment } from "~/state/orchestration";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQuery } from "~/state/query";

import { DiffWorkerPoolProvider } from "../DiffWorkerPoolProvider";
import { DIFF_VIEW_UNSAFE_CSS } from "../diffs/StyledDiffCodeView";
import { moduleFileOf } from "./architectureModel";

function Quiet(props: { readonly children: React.ReactNode }) {
  return <p className="px-3 py-2 text-xs text-muted-foreground">{props.children}</p>;
}

/** Draws a patch, or only the files of it that belong to one module. */
function PatchView(props: {
  readonly patch: string;
  readonly cacheKey: string;
  readonly moduleFile?: string | undefined;
}) {
  const gt = useGT();
  const resolvedTheme = useRenderedAppearance();
  const diffThemeName = useDiffThemeName(resolvedTheme);
  const parsed = getRenderablePatch(props.patch, props.cacheKey);
  if (parsed === null) return <Quiet>{gt("No changes to show for this file.")}</Quiet>;
  if (parsed.kind === "raw") {
    return (
      <pre className="overflow-x-auto p-3 font-mono text-xs text-foreground">{parsed.text}</pre>
    );
  }
  const files =
    props.moduleFile === undefined
      ? parsed.files
      : parsed.files.filter((file) => moduleFileOf(file.name) === props.moduleFile);
  if (files.length === 0) return <Quiet>{gt("No changes to show for this file.")}</Quiet>;
  return (
    <DiffWorkerPoolProvider>
      {files.map((fileDiff) => (
        <FileDiff
          key={fileDiff.name}
          fileDiff={fileDiff}
          options={{
            diffStyle: "unified",
            lineDiffType: "none",
            overflow: "scroll",
            // A module's change can sit in its implementation files, so more than one file needs
            // its name shown.
            disableFileHeader: files.length === 1,
            theme: diffThemeName,
            themeType: resolvedTheme,
            preferredHighlighter: PREFERRED_HIGHLIGHTER,
            unsafeCSS: DIFF_VIEW_UNSAFE_CSS,
          }}
        />
      ))}
    </DiffWorkerPoolProvider>
  );
}

/** What changed in one module since the revision the project is compared with. */
export function ArchitectureFileDiff(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly file: string;
  readonly comparedWith: string;
  readonly workspaceMutationId: string | null;
}) {
  const gt = useGT();
  const query = useEnvironmentQuery(
    revisionedQuery(
      projectEnvironment.readArchitectureFileDiff({
        environmentId: props.environmentId,
        input: { cwd: props.cwd, file: props.file, comparedWith: props.comparedWith },
      }),
      props.workspaceMutationId ?? undefined,
    ),
  );
  if (query.data === null) {
    return <Quiet>{query.error === null ? gt("Reading the changes…") : query.error}</Quiet>;
  }
  return (
    <>
      <PatchView patch={query.data.patch} cacheKey={`architecture:now:${props.file}`} />
      {query.data.truncated ? (
        <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
          {gt("This change is too large to show in full here. Open the Diff tab to see all of it.")}
        </p>
      ) : null}
    </>
  );
}

/** What one agent turn changed in one module, from the checkpoints T3 Code saves around the turn. */
export function ArchitectureTurnDiff(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly turnCount: number;
  readonly file: string;
}) {
  const gt = useGT();
  // A thread's first turn has no checkpoint before it to count from; the thread's diff up to
  // that turn is the same thing.
  const query = useEnvironmentQuery(
    props.turnCount === 1
      ? orchestrationEnvironment.fullThreadDiff({
          environmentId: props.environmentId,
          input: { threadId: props.threadId, toTurnCount: 1 },
        })
      : orchestrationEnvironment.turnDiff({
          environmentId: props.environmentId,
          input: {
            threadId: props.threadId,
            fromTurnCount: props.turnCount - 1,
            toTurnCount: props.turnCount,
          },
        }),
  );
  if (query.data === null) {
    return <Quiet>{query.error === null ? gt("Reading the changes…") : query.error}</Quiet>;
  }
  return (
    <PatchView
      patch={query.data.diff}
      cacheKey={`architecture:turn:${props.threadId}:${props.turnCount}`}
      moduleFile={props.file}
    />
  );
}
