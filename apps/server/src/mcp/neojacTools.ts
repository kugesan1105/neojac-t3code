import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import type { McpProviderSessionTools } from "@t3tools/provider-core/server/mcpSession";
import { NEOJAC_MCP_SERVER_NAME } from "@t3tools/provider-core/server/orchestrationInstructions";
import { resolveCommandPath } from "@t3tools/shared/shell";

import { agentTools } from "./resolveAgentTools.ts";

const ARCHWIRE_FILE_NAME = "archwire.jac";

/**
 * Gives an agent neojac's own MCP server wherever neojac is installed, so it can look the language
 * up instead of guessing; a folder with an `archwire.jac` is a neojac project and is marked so the
 * agent gets the project's guidance. A server the user named `neojac` wins.
 */
export const withNeojacTools = Effect.fn("withNeojacTools")(function* (
  tools: McpProviderSessionTools,
  cwd: string | undefined,
) {
  if (cwd === undefined) return tools;
  if (tools.servers.some((server) => server.name === NEOJAC_MCP_SERVER_NAME)) return tools;
  const neojac = yield* resolveCommandPath("neojac").pipe(Effect.orElseSucceed(() => null));
  if (neojac === null) return tools;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const isNeojacProject = yield* fileSystem
    .exists(path.join(cwd, ARCHWIRE_FILE_NAME))
    .pipe(Effect.orElseSucceed(() => false));
  const neojacKind = isNeojacProject ? ("project" as const) : ("installed" as const);
  const withServer = agentTools(
    [
      ...tools.servers,
      {
        name: NEOJAC_MCP_SERVER_NAME,
        transport: {
          type: "stdio" as const,
          command: neojac,
          args: ["mcp", "--project", cwd],
          env: [],
        },
      },
    ].toSorted((left, right) => left.name.localeCompare(right.name)),
    tools.disabledSkills,
  );
  // The kind changes what the agent is told, so a project created mid-thread refreshes it too.
  return {
    ...withServer,
    neojac: neojacKind,
    fingerprint: `${withServer.fingerprint}:neojac-${neojacKind}`,
  };
});
