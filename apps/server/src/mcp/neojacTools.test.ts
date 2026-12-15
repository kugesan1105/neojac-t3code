import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as HostProcess from "@t3tools/shared/HostProcess";

import { agentTools } from "./resolveAgentTools.ts";
import { withNeojacTools } from "./neojacTools.ts";

const userServer = {
  name: "acme",
  transport: { type: "stdio" as const, command: "acme", args: [], env: [] },
};

// The lookup runs as on Linux, so the fake below is found by its name alone.
// A folder with a fake `neojac` on PATH, and a project folder that is or is not a neojac project.
const setup = Effect.fn(function* (neojacProject: boolean) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const bin = yield* fileSystem.makeTempDirectoryScoped();
  const neojac = path.join(bin, "neojac");
  yield* fileSystem.writeFileString(neojac, "#!/bin/sh\n");
  yield* fileSystem.chmod(neojac, 0o755);
  const project = yield* fileSystem.makeTempDirectoryScoped();
  if (neojacProject) yield* fileSystem.writeFileString(path.join(project, "archwire.jac"), "");
  return { neojac, project, env: { PATH: bin } };
});

it.layer(NodeServices.layer)("withNeojacTools", (it) => {
  it.effect("gives a neojac project neojac's MCP server, started for that project", () =>
    Effect.gen(function* () {
      const { neojac, project, env } = yield* setup(true);
      const tools = yield* withNeojacTools(agentTools([userServer], []), project).pipe(
        Effect.provideService(HostProcess.Environment, env),
        Effect.provideService(HostProcess.Platform, "linux"),
      );
      assert.deepStrictEqual(tools.servers, [
        userServer,
        {
          name: "neojac",
          transport: {
            type: "stdio",
            command: neojac,
            args: ["mcp", "--project", project],
            env: [],
          },
        },
      ]);
      assert.notStrictEqual(tools.fingerprint, agentTools([userServer], []).fingerprint);
    }).pipe(Effect.scoped),
  );

  it.effect("gives any other folder the same server, marked as neojac being only installed", () =>
    Effect.gen(function* () {
      const { project, env } = yield* setup(false);
      const tools = yield* withNeojacTools(agentTools([userServer], []), project).pipe(
        Effect.provideService(HostProcess.Environment, env),
        Effect.provideService(HostProcess.Platform, "linux"),
      );
      assert.deepStrictEqual(
        tools.servers.map((server) => server.name),
        ["acme", "neojac"],
      );
      assert.strictEqual(tools.neojac, "installed");
      const asProject = yield* setup(true);
      const projectTools = yield* withNeojacTools(
        agentTools([userServer], []),
        asProject.project,
      ).pipe(
        Effect.provideService(HostProcess.Environment, asProject.env),
        Effect.provideService(HostProcess.Platform, "linux"),
      );
      // Creating a project in the folder changes what the agent is told, so the session must see it.
      assert.notStrictEqual(
        tools.fingerprint.replace(project, ""),
        projectTools.fingerprint.replace(asProject.project, ""),
      );
    }).pipe(Effect.scoped),
  );

  it.effect("adds nothing when neojac is not installed", () =>
    Effect.gen(function* () {
      const { project } = yield* setup(true);
      const before = agentTools([], []);
      const tools = yield* withNeojacTools(before, project).pipe(
        Effect.provideService(HostProcess.Environment, { PATH: "/nonexistent" }),
        Effect.provideService(HostProcess.Platform, "linux"),
      );
      assert.strictEqual(tools, before);
    }).pipe(Effect.scoped),
  );
});
