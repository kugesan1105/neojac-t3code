import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";

import {
  type ProjectApp,
  type ProjectAppCall,
  ProjectCallAppError,
  type ProjectCallAppInput,
  type ProjectCallAppResult,
  type ProjectReadAppsInput,
  type ProjectReadAppsResult,
  type ProjectArchitecture as ProjectArchitectureResult,
  type ProjectArchitectureChange,
  type ProjectArchitecturePart,
  ProjectReadArchitectureError,
  type ProjectReadArchitectureFileDiffInput,
  type ProjectReadArchitectureFileDiffResult,
  type ProjectReadArchitectureInput,
  type ProjectReadArchitectureResult,
} from "@t3tools/contracts";
import { isLoopbackHost } from "@t3tools/shared/preview";
import { resolveCommandPath } from "@t3tools/shared/shell";

import { ServerConfig } from "../config.ts";

import * as ProcessRunner from "../processRunner.ts";
import * as KnownWorkspaces from "../workspace/KnownWorkspaces.ts";

const ARCHWIRE_FILE_NAME = "archwire.jac";
// What neojac prints for a wiring error is a few lines per error; this keeps a broken project readable.
const DIAGNOSTICS_MAX_LENGTH = 4_000;
// One file's diff is for reading at a glance; a larger one belongs in the Diff panel.
const FILE_DIFF_MAX_BYTES = 256 * 1024;
// A revision goes to git as an argument, so it must not be able to read as an option.
const REVISION = /^[\w./][\w./-]*$/;
const ECOSYSTEM_PREFIX = "ecosystem:";
const MODULE_PREFIX = "module:";

// neojac compares with where the branch left the main branch. A project with no main branch has
// to name a revision, and one with no commit has nothing to compare with at all.
const COMPARISONS = [["--diff"], ["--diff", "--base", "HEAD"], []] as const;

const NeojacPicture = Schema.Struct({
  title: Schema.String,
  since: Schema.optional(Schema.String),
  boxes: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      // Older neojac has no kind for a box that is not a layer, and no docstrings at all.
      kind: Schema.optional(Schema.String),
      name: Schema.String,
      doc: Schema.optional(Schema.String),
      members: Schema.Array(Schema.String),
      outside: Schema.Boolean,
      file: Schema.optional(Schema.String),
      change: Schema.optional(Schema.String),
      mark: Schema.optional(Schema.String),
    }),
  ),
  arrows: Schema.Array(
    Schema.Struct({
      flows: Schema.Array(
        Schema.Struct({
          from: Schema.String,
          to: Schema.String,
          names: Schema.Array(Schema.String),
        }),
      ),
    }),
  ),
});
type NeojacPicture = typeof NeojacPicture.Type;
type NeojacBox = NeojacPicture["boxes"][number];

const decodePicture = Schema.decodeUnknownOption(Schema.fromJsonString(NeojacPicture));

const NeojacSpaces = Schema.Struct({
  boxes: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      kind: Schema.optional(Schema.String),
      members: Schema.Array(Schema.String),
    }),
  ),
});
const decodeSpaces = Schema.decodeUnknownOption(Schema.fromJsonString(NeojacSpaces));

const NeojacCalls = Schema.Struct({
  calls: Schema.Array(
    Schema.Struct({
      space: Schema.String,
      module: Schema.String,
      name: Schema.String,
      kind: Schema.optional(Schema.String),
      access: Schema.optional(Schema.String),
      by: Schema.optional(Schema.String),
      path: Schema.optional(Schema.String),
      stream: Schema.optional(Schema.Boolean),
      takes: Schema.optional(
        Schema.Array(
          Schema.Struct({
            name: Schema.String,
            type: Schema.optional(Schema.String),
            required: Schema.optional(Schema.Boolean),
            schema: Schema.optional(Schema.Unknown),
          }),
        ),
      ),
      gives: Schema.optional(
        Schema.Struct({
          type: Schema.optional(Schema.String),
          schema: Schema.optional(Schema.Unknown),
        }),
      ),
      file: Schema.optional(Schema.String),
      line: Schema.optional(Schema.Number),
    }),
  ),
});
const decodeCalls = Schema.decodeUnknownOption(Schema.fromJsonString(NeojacCalls));

const APP_PREFIX = "app:";
// A build's files describe every call of an app; a few MiB is far more than any real one.
const BUILD_FILE_MAX_BYTES = 4 * 1024 * 1024;
// A response is shown for reading, not saved; this keeps a large one from flooding the socket.
const CALL_RESPONSE_MAX_BYTES = 256 * 1024;
const CALL_TIMEOUT = Duration.seconds(30);

export const callsOf = (json: string): ReadonlyArray<ProjectAppCall> | null => {
  const decoded = decodeCalls(json);
  if (Option.isNone(decoded)) return null;
  return decoded.value.calls.map((call) => ({
    space: call.space,
    module: call.module,
    name: call.name,
    kind: call.kind ?? "function",
    access: call.access ?? "",
    by: call.by ?? "http",
    path: call.path ?? "",
    stream: call.stream ?? false,
    takes: (call.takes ?? []).map((take) => ({
      name: take.name,
      type: take.type ?? "",
      required: take.required ?? false,
      schema: take.schema ?? {},
    })),
    ...(call.gives === undefined
      ? {}
      : { gives: { type: call.gives.type ?? "", schema: call.gives.schema ?? {} } }),
    file: call.file ?? "",
    line: call.line ?? 0,
  }));
};

// Only a running app on this machine may be called, and never this server itself: a call carries
// whatever the user typed, so it must not reach anything the user could not reach from a terminal.
export const callTargetOf = (
  baseUrl: string,
  path: string,
  ownPort: number,
): URL | "not_loopback" | "own_port" => {
  if (!URL.canParse(baseUrl) || !path.startsWith("/")) return "not_loopback";
  const base = new URL(baseUrl);
  if (base.protocol !== "http:" || !isLoopbackHost(base.hostname)) return "not_loopback";
  const port = Number(base.port || "80");
  if (port === ownPort) return "own_port";
  const target = new URL(path, base);
  return target.origin === base.origin ? target : "not_loopback";
};

const changeOf = (change: string | undefined): ProjectArchitectureChange => {
  if (change === "added" || change === "changed") return change;
  return change === "removed" || change === "gone" ? "removed" : "none";
};

// neojac writes a module's line counts only inside its mark, as in "~ +12 −3" (a real minus sign).
const linesOf = (mark: string | undefined) => {
  const counts = /\+(\d+) [−-](\d+)/.exec(mark ?? "");
  return {
    linesAdded: counts === null ? 0 : Number(counts[1]),
    linesRemoved: counts === null ? 0 : Number(counts[2]),
  };
};

const untouchedPart = (id: string, name: string): ProjectArchitecturePart => ({
  id,
  name,
  doc: "",
  file: "",
  change: "none",
  linesAdded: 0,
  linesRemoved: 0,
});

/**
 * Joins neojac's overview, which knows the groups and the connections, with its picture of each
 * group, which is the only place a part's file and its changes are written.
 */
export function toArchitecture(
  overview: NeojacPicture,
  groupPictures: ReadonlyMap<string, NeojacPicture>,
): ProjectArchitectureResult {
  const partOf = (box: NeojacBox): ProjectArchitecturePart => ({
    id: box.id,
    name: box.name,
    doc: box.doc ?? "",
    file: box.file ?? "",
    change: changeOf(box.change),
    ...linesOf(box.mark),
  });
  const groups = overview.boxes.flatMap((box: NeojacBox) => {
    if (box.outside) {
      // neojac also lists a layer the change removed; it is no package, and it holds nothing.
      if (!box.id.startsWith(ECOSYSTEM_PREFIX)) return [];
      const ecosystem = box.id.slice(ECOSYSTEM_PREFIX.length);
      return {
        name: box.name,
        doc: "",
        outside: true,
        parts: box.members.map((member) => untouchedPart(`package:${ecosystem}:${member}`, member)),
      };
    }
    // A module that stands outside every layer is a box of its own, holding only itself.
    if (box.id.startsWith(MODULE_PREFIX)) {
      return { name: box.name, doc: box.doc ?? "", outside: false, parts: [partOf(box)] };
    }
    const inside = groupPictures.get(box.id)?.boxes.filter((part) => !part.outside);
    return {
      name: box.name,
      doc: box.doc ?? "",
      outside: false,
      parts:
        inside === undefined
          ? box.members.map((member) => untouchedPart(`${MODULE_PREFIX}${member}`, member))
          : inside.flatMap((part) =>
              part.id.startsWith(MODULE_PREFIX)
                ? [partOf(part)]
                : // A layer inside the layer: its modules are still the group's, drawn flat.
                  part.members.map((member) => untouchedPart(`${MODULE_PREFIX}${member}`, member)),
            ),
    };
  });

  const namesByLink = new Map<string, { from: string; to: string; names: Set<string> }>();
  for (const arrow of overview.arrows) {
    for (const flow of arrow.flows) {
      const key = `${flow.from}\u0000${flow.to}`;
      const link = namesByLink.get(key) ?? { from: flow.from, to: flow.to, names: new Set() };
      for (const name of flow.names) link.names.add(name);
      namesByLink.set(key, link);
    }
  }

  return {
    title: overview.title,
    comparedWith: overview.since ?? null,
    groups,
    links: [...namesByLink.values()].map((link) => ({ ...link, names: [...link.names] })),
  };
}

const JAC_EXTENSION = ".jac";

/**
 * A Jac module is its `.jac` file and the implementation files neojac reads with it, and neojac
 * counts a change to any of them as a change to the module. So a module's diff takes them all.
 */
export function modulePaths(file: string): ReadonlyArray<string> {
  if (!file.endsWith(JAC_EXTENSION) || file.endsWith(`.impl${JAC_EXTENSION}`)) return [file];
  const slash = file.lastIndexOf("/");
  const directory = slash === -1 ? "" : file.slice(0, slash + 1);
  const name = file.slice(slash + 1, -JAC_EXTENSION.length);
  return [
    file,
    ...[`${directory}impl/`, directory, `${directory}${name}.impl/`].flatMap((place) => [
      `${place}${name}.impl.jac`,
      `${place}${name}.*.impl.jac`,
    ]),
  ];
}

export class ProjectArchitecture extends Context.Service<
  ProjectArchitecture,
  {
    /** Reads a neojac project's architecture and what changed in it, by asking the neojac binary. */
    readonly read: (
      input: ProjectReadArchitectureInput,
    ) => Effect.Effect<ProjectReadArchitectureResult, ProjectReadArchitectureError>;
    /** One file's changes since the revision the architecture's change marks are counted from. */
    readonly readFileDiff: (
      input: ProjectReadArchitectureFileDiffInput,
    ) => Effect.Effect<ProjectReadArchitectureFileDiffResult, ProjectReadArchitectureError>;
    /** The project's apps, with the calls and OpenAPI document their last build wrote. */
    readonly readApps: (
      input: ProjectReadAppsInput,
    ) => Effect.Effect<ProjectReadAppsResult, ProjectReadArchitectureError>;
    /** Calls one endpoint of an app the user is running on this machine. */
    readonly callApp: (
      input: ProjectCallAppInput,
    ) => Effect.Effect<ProjectCallAppResult, ProjectCallAppError>;
  }
>()("t3/project/ProjectArchitecture") {}

const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const runner = yield* ProcessRunner.ProcessRunner;
  const knownWorkspaces = yield* KnownWorkspaces.KnownWorkspaces;
  const httpClient = yield* HttpClient.HttpClient;
  const serverConfig = yield* ServerConfig;
  const context = yield* Effect.context<Effect.Services<ReturnType<typeof resolveCommandPath>>>();

  // Both operations run a program in `cwd`, so it has to be a folder this server already works in.
  const assertWorkspace = (cwd: string) =>
    knownWorkspaces
      .assertContains(cwd)
      .pipe(
        Effect.mapError(
          (cause) => new ProjectReadArchitectureError({ failure: "workspace_unreadable", cause }),
        ),
      );

  const read: ProjectArchitecture["Service"]["read"] = Effect.fn("ProjectArchitecture.read")(
    function* (input) {
      yield* assertWorkspace(input.cwd);
      const hasArchwire = yield* fileSystem
        .exists(path.join(input.cwd, ARCHWIRE_FILE_NAME))
        .pipe(
          Effect.mapError(
            (cause) => new ProjectReadArchitectureError({ failure: "workspace_unreadable", cause }),
          ),
        );
      if (!hasArchwire) return { state: "no_archwire" } as const;

      const neojacPath = yield* resolveCommandPath("neojac").pipe(Effect.provideContext(context));
      if (neojacPath === null) return { state: "neojac_not_found" } as const;

      const ask = Effect.fn("ProjectArchitecture.ask")(function* (args: ReadonlyArray<string>) {
        const output = yield* runner
          .run({
            command: neojacPath,
            args: ["arch", ...args, "--json"],
            cwd: input.cwd,
            timeout: Duration.seconds(20),
            maxOutputBytes: 4 * 1024 * 1024,
            timeoutBehavior: "timedOutResult",
          })
          .pipe(
            Effect.mapError(
              (cause) =>
                new ProjectReadArchitectureError({ failure: "neojac_failed_to_start", cause }),
            ),
          );
        if (output.timedOut) {
          return yield* new ProjectReadArchitectureError({ failure: "neojac_timed_out" });
        }
        return output;
      });
      const draw = Effect.fn("ProjectArchitecture.draw")(function* (args: ReadonlyArray<string>) {
        const output = yield* ask(args);
        if (output.code !== 0) return { drawn: false, diagnostics: output.stderr } as const;
        const picture = decodePicture(output.stdout);
        if (Option.isNone(picture)) {
          return yield* new ProjectReadArchitectureError({ failure: "neojac_output_invalid" });
        }
        return { drawn: true, picture: picture.value } as const;
      });
      let diagnostics = "";
      for (const comparison of COMPARISONS) {
        const overview = yield* draw(comparison);
        if (!overview.drawn) {
          diagnostics = overview.diagnostics;
          continue;
        }
        const ownGroups = overview.picture.boxes.filter(
          (box) => !box.outside && !box.id.startsWith(MODULE_PREFIX),
        );
        const groupPictures = yield* Effect.forEach(
          ownGroups,
          (group) =>
            draw([group.name, ...comparison]).pipe(
              Effect.map((drawn) => (drawn.drawn ? ([group.id, drawn.picture] as const) : null)),
            ),
          { concurrency: 4 },
        );
        return {
          state: "ready",
          architecture: toArchitecture(
            overview.picture,
            new Map(groupPictures.filter((entry) => entry !== null)),
          ),
        } as const;
      }
      // neojac draws nothing for a project whose wiring has errors: it prints them and exits 1.
      return {
        state: "wiring_errors",
        diagnostics: diagnostics.trim().slice(0, DIAGNOSTICS_MAX_LENGTH),
      } as const;
    },
  );

  const readFileDiff: ProjectArchitecture["Service"]["readFileDiff"] = Effect.fn(
    "ProjectArchitecture.readFileDiff",
  )(function* (input) {
    yield* assertWorkspace(input.cwd);
    const relative = path.relative(input.cwd, path.resolve(input.cwd, input.file));
    if (
      relative === "" ||
      relative.startsWith("..") ||
      path.isAbsolute(relative) ||
      !REVISION.test(input.comparedWith)
    ) {
      return yield* new ProjectReadArchitectureError({ failure: "file_outside_project" });
    }

    const git = (args: ReadonlyArray<string>) =>
      runner
        .run({
          command: "git",
          args,
          cwd: input.cwd,
          timeout: Duration.seconds(20),
          maxOutputBytes: FILE_DIFF_MAX_BYTES,
          outputMode: "truncate",
          timeoutBehavior: "timedOutResult",
        })
        .pipe(
          Effect.mapError(
            (cause) => new ProjectReadArchitectureError({ failure: "git_failed", cause }),
          ),
        );

    // neojac counts from where the branch left `comparedWith`, which is their merge base.
    const mergeBase = yield* git(["merge-base", input.comparedWith, "HEAD"]);
    const base = mergeBase.code === 0 ? mergeBase.stdout.trim() : input.comparedWith;
    const tracked = yield* git([
      "diff",
      "--no-color",
      "--no-ext-diff",
      base,
      "--",
      ...modulePaths(relative),
    ]);
    if (tracked.code !== 0) {
      return yield* new ProjectReadArchitectureError({ failure: "git_failed" });
    }
    if (tracked.stdout !== "") {
      return { patch: tracked.stdout, truncated: tracked.stdoutTruncated };
    }
    // git diff says nothing about a file it does not track yet, which is what a new file is.
    const untracked = yield* git([
      "diff",
      "--no-color",
      "--no-ext-diff",
      "--no-index",
      "--",
      "/dev/null",
      relative,
    ]);
    return { patch: untracked.stdout, truncated: untracked.stdoutTruncated };
  });

  const readApps: ProjectArchitecture["Service"]["readApps"] = Effect.fn(
    "ProjectArchitecture.readApps",
  )(function* (input) {
    yield* assertWorkspace(input.cwd);
    const unreadable = (cause: unknown) =>
      new ProjectReadArchitectureError({ failure: "workspace_unreadable", cause });
    const hasArchwire = yield* fileSystem
      .exists(path.join(input.cwd, ARCHWIRE_FILE_NAME))
      .pipe(Effect.mapError(unreadable));
    if (!hasArchwire) return { state: "no_archwire" } as const;

    const neojacPath = yield* resolveCommandPath("neojac").pipe(Effect.provideContext(context));
    if (neojacPath === null) return { state: "neojac_not_found" } as const;

    const output = yield* runner
      .run({
        command: neojacPath,
        args: ["arch", "--view", "spaces", "--json"],
        cwd: input.cwd,
        timeout: Duration.seconds(20),
        maxOutputBytes: 4 * 1024 * 1024,
        timeoutBehavior: "timedOutResult",
      })
      .pipe(
        Effect.mapError(
          (cause) => new ProjectReadArchitectureError({ failure: "neojac_failed_to_start", cause }),
        ),
      );
    if (output.timedOut) {
      return yield* new ProjectReadArchitectureError({ failure: "neojac_timed_out" });
    }
    if (output.code !== 0) {
      return {
        state: "wiring_errors",
        diagnostics: output.stderr.trim().slice(0, DIAGNOSTICS_MAX_LENGTH),
      } as const;
    }
    const spaces = decodeSpaces(output.stdout);
    if (Option.isNone(spaces)) {
      return yield* new ProjectReadArchitectureError({ failure: "neojac_output_invalid" });
    }

    // A build file that is missing or too large to read just means the app has no build to show.
    const readBuildFile = (name: string, file: string) => {
      const filePath = path.join(input.cwd, ".jac", "build", name, file);
      return fileSystem.stat(filePath).pipe(
        Effect.flatMap((info) =>
          Number(info.size) > BUILD_FILE_MAX_BYTES
            ? Effect.succeed(null)
            : fileSystem.readFileString(filePath),
        ),
        Effect.orElseSucceed(() => null),
      );
    };
    const apps = yield* Effect.forEach(
      spaces.value.boxes.filter((box) => box.kind === "app" && box.id.startsWith(APP_PREFIX)),
      Effect.fnUntraced(function* (box) {
        const name = box.id.slice(APP_PREFIX.length);
        const calls = yield* readBuildFile(name, "calls.json");
        const openApi = yield* readBuildFile(name, "openapi.json");
        return {
          name,
          spaces: box.members,
          calls: calls === null ? null : callsOf(calls),
          openApi,
        } satisfies ProjectApp;
      }),
      { concurrency: 4 },
    );
    return { state: "ready", apps } as const;
  });

  const callApp: ProjectArchitecture["Service"]["callApp"] = Effect.fn(
    "ProjectArchitecture.callApp",
  )(function* (input) {
    const target = callTargetOf(input.baseUrl, input.path, serverConfig.port);
    if (typeof target === "string") {
      return yield* new ProjectCallAppError({ failure: target });
    }
    const started = yield* Clock.currentTimeMillis;
    const request = HttpClientRequest.post(target.toString()).pipe(
      HttpClientRequest.setHeader("content-type", "application/json"),
      input.token ? HttpClientRequest.bearerToken(input.token) : (request) => request,
      HttpClientRequest.bodyText(input.body, "application/json"),
    );
    const response = yield* httpClient.execute(request).pipe(
      Effect.flatMap((response) =>
        response.text.pipe(Effect.map((body) => ({ status: response.status, body }))),
      ),
      Effect.scoped,
      Effect.timeoutOption(CALL_TIMEOUT),
      Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
      Effect.mapError((cause) => new ProjectCallAppError({ failure: "request_failed", cause })),
    );
    if (Option.isNone(response)) {
      return yield* new ProjectCallAppError({ failure: "timed_out" });
    }
    const { status, body } = response.value;
    return {
      status,
      durationMs: (yield* Clock.currentTimeMillis) - started,
      body: body.slice(0, CALL_RESPONSE_MAX_BYTES),
      truncated: body.length > CALL_RESPONSE_MAX_BYTES,
    };
  });

  return ProjectArchitecture.of({ read, readFileDiff, readApps, callApp });
});

export const layer = Layer.effect(ProjectArchitecture, make).pipe(
  Layer.provide(ProcessRunner.layer),
);
