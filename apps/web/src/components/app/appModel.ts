import type { ProjectAppCall } from "@t3tools/contracts";

export interface AppCallGroup {
  readonly title: string;
  readonly calls: ReadonlyArray<ProjectAppCall>;
}

/** The calls a caller reaches over HTTP, by the module that defines them, in the build's order. */
export function groupAppCalls(calls: ReadonlyArray<ProjectAppCall>): ReadonlyArray<AppCallGroup> {
  const groups = new Map<string, ProjectAppCall[]>();
  for (const call of calls) {
    if (call.by !== "http" || call.path === "") continue;
    const title = `${call.space} / ${call.module}`;
    const group = groups.get(title);
    if (group) group.push(call);
    else groups.set(title, [call]);
  }
  return [...groups].map(([title, grouped]) => ({ title, calls: grouped }));
}

export type AppCallBody =
  | { readonly ok: true; readonly body: string }
  | { readonly ok: false; readonly field: string };

/**
 * neojac takes a call's arguments by name under `args`. A text argument is sent as typed; any
 * other is read as JSON, so `3`, `true` and `["a"]` arrive as a number, a flag and a list.
 */
export function appCallBody(
  call: ProjectAppCall,
  values: Readonly<Record<string, string>>,
): AppCallBody {
  const args: Record<string, unknown> = {};
  for (const take of call.takes) {
    const raw = values[take.name] ?? "";
    if (raw === "" && !take.required) continue;
    if (take.type === "str") {
      args[take.name] = raw;
      continue;
    }
    try {
      args[take.name] = JSON.parse(raw);
    } catch {
      return { ok: false, field: take.name };
    }
  }
  return { ok: true, body: JSON.stringify({ args }) };
}

/** neojac reads where an app listens from JAC_<APP>_LISTEN; port 0 lets it take any free port. */
export function appListenVariable(appName: string): string {
  return `JAC_${appName.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_LISTEN`;
}

/** Shows a JSON response indented; anything else as it came. */
export function formatAppResponse(body: string): string {
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}
