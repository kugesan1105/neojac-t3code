import type { EnvironmentId } from "@t3tools/contracts";
import { revisionedQuery } from "@t3tools/client-runtime/state/revisionedQuery";
import { useGT } from "gt-react";

import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQuery } from "~/state/query";

import ReadOnlySourcePreview from "../files/ReadOnlySourcePreview";

/** The whole file as it is on disk, for reading a part of the project without leaving the diagram. */
export function ArchitectureFileSource(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly file: string;
  readonly workspaceMutationId: string | null;
}) {
  const gt = useGT();
  const query = useEnvironmentQuery(
    revisionedQuery(
      projectEnvironment.readFile({
        environmentId: props.environmentId,
        input: { cwd: props.cwd, relativePath: props.file },
      }),
      props.workspaceMutationId ?? undefined,
    ),
  );
  if (query.data === null) {
    return (
      <p className="px-3 py-2 text-xs text-muted-foreground">
        {query.error === null ? gt("Reading the file…") : query.error}
      </p>
    );
  }
  return <ReadOnlySourcePreview name={props.file} text={query.data.contents} />;
}
