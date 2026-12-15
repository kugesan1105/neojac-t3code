import { useAtomValue } from "@effect/atom-react";
import type {
  EnvironmentId,
  ProjectApp,
  ProjectAppCall,
  ProjectCallAppResult,
  ScopedThreadRef,
} from "@t3tools/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { revisionedQuery } from "@t3tools/client-runtime/state/revisionedQuery";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useGT } from "gt-react";
import {
  ChevronRightIcon,
  CopyIcon,
  GlobeIcon,
  PlayIcon,
  RefreshCwIcon,
  SquareIcon,
  TerminalIcon,
} from "lucide-react";
import { useState } from "react";
import { create } from "zustand";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Spinner } from "~/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { writeTextToClipboard } from "~/hooks/useCopyToClipboard";
import { useThreadDiscoveredPorts } from "~/portDiscoveryState";
import { useRightPanelStore } from "~/rightPanelStore";
import { previewEnvironment } from "~/state/preview";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";

import { openDiscoveredPort } from "../preview/openDiscoveredPort";
import { useThreadTerminalActions } from "../terminal/useThreadTerminalActions";
import { appCallBody, appListenVariable, formatAppResponse, groupAppCalls } from "./appModel";

// Which terminal runs each app, so the panel finds a running app again after it is reopened.
const useAppRunStore = create<{
  readonly terminalIds: Readonly<Record<string, string>>;
  readonly set: (key: string, terminalId: string | null) => void;
}>((set) => ({
  terminalIds: {},
  set: (key, terminalId) =>
    set((state) => {
      const { [key]: _dropped, ...rest } = state.terminalIds;
      return { terminalIds: terminalId === null ? rest : { ...rest, [key]: terminalId } };
    }),
}));

function Notice(props: { readonly title: string; readonly children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 p-6 text-sm">
      <p className="font-medium text-foreground">{props.title}</p>
      <div className="text-muted-foreground">{props.children}</div>
    </div>
  );
}

function CallRow(props: {
  readonly call: ProjectAppCall;
  readonly environmentId: EnvironmentId;
  /** Where the app listens; null while it is not running. */
  readonly baseUrl: string | null;
  readonly token: string;
  readonly canCall: boolean;
}) {
  const gt = useGT();
  const { call } = props;
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<
    | { readonly kind: "response"; readonly response: ProjectCallAppResult }
    | { readonly kind: "error"; readonly message: string }
    | null
  >(null);
  const callApp = useAtomCommand(projectEnvironment.callApp, { reportFailure: false });

  const send = async () => {
    if (props.baseUrl === null) return;
    const body = appCallBody(call, values);
    if (!body.ok) {
      setOutcome({
        kind: "error",
        message: gt("{field} is not valid JSON.", { field: body.field }),
      });
      return;
    }
    setPending(true);
    const result = await callApp({
      environmentId: props.environmentId,
      input: {
        baseUrl: props.baseUrl,
        path: call.path,
        body: body.body,
        ...(props.token.trim() === "" ? {} : { token: props.token.trim() }),
      },
    });
    setPending(false);
    if (result._tag === "Success") {
      setOutcome({ kind: "response", response: result.value });
      return;
    }
    if (isAtomCommandInterrupted(result)) return;
    const error = squashAtomCommandFailure(result);
    setOutcome({
      kind: "error",
      message: error instanceof Error ? error.message : gt("The call failed."),
    });
  };

  return (
    <div className="border-b border-border/60 last:border-b-0">
      <button
        type="button"
        className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-accent/50"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <ChevronRightIcon
          className={`size-3.5 shrink-0 text-muted-foreground ${open ? "rotate-90" : ""}`}
        />
        <Badge size="sm" variant="info">
          POST
        </Badge>
        <span className="truncate font-mono text-xs text-foreground">{call.name}</span>
        {call.access === "prot" ? (
          <Badge size="sm" variant="warning">
            {gt("Sign-in")}
          </Badge>
        ) : null}
        {call.stream ? (
          <Badge size="sm" variant="outline">
            {gt("Stream")}
          </Badge>
        ) : null}
        <span className="ml-auto truncate font-mono text-2xs text-muted-foreground">
          {call.path}
        </span>
      </button>
      {open ? (
        <div className="flex flex-col gap-2 px-3 pt-1 pb-3 pl-8">
          {call.takes.length === 0 ? (
            <p className="text-xs text-muted-foreground">{gt("Takes no arguments.")}</p>
          ) : (
            call.takes.map((take) => (
              <label key={take.name} className="flex flex-col gap-1">
                <span className="flex items-baseline gap-2 text-xs">
                  <span className="font-mono text-foreground">{take.name}</span>
                  <span className="font-mono text-2xs text-muted-foreground">
                    {take.type}
                    {take.required ? "" : " ?"}
                  </span>
                </span>
                <Input
                  size="compact"
                  value={values[take.name] ?? ""}
                  placeholder={take.type === "str" ? "" : gt("JSON, such as 3 or [1, 2]")}
                  onChange={(event) =>
                    setValues((current) => ({ ...current, [take.name]: event.target.value }))
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && props.canCall && props.baseUrl !== null) {
                      void send();
                    }
                  }}
                />
              </label>
            ))
          )}
          <div className="flex items-center gap-2">
            <Button
              size="xs"
              disabled={!props.canCall || props.baseUrl === null || pending}
              onClick={() => void send()}
            >
              {pending ? <Spinner className="size-3" /> : null}
              {gt("Call")}
            </Button>
            {props.baseUrl === null ? (
              <span className="text-2xs text-muted-foreground">
                {gt("Run the app to call it.")}
              </span>
            ) : null}
          </div>
          {outcome?.kind === "error" ? (
            <p className="text-xs text-destructive-foreground">{outcome.message}</p>
          ) : null}
          {outcome?.kind === "response" ? (
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2 text-2xs text-muted-foreground">
                <Badge size="sm" variant={outcome.response.status < 400 ? "success" : "error"}>
                  {outcome.response.status}
                </Badge>
                <span>{gt("{ms} ms", { ms: outcome.response.durationMs })}</span>
                {outcome.response.truncated ? <span>{gt("Shortened")}</span> : null}
              </div>
              <pre className="scrollbar-gutter-both max-h-64 overflow-auto rounded-md bg-muted p-2 font-mono text-2xs text-foreground">
                {formatAppResponse(outcome.response.body)}
              </pre>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function AppBody(props: {
  readonly app: ProjectApp;
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
}) {
  const gt = useGT();
  const { app, threadRef } = props;
  const [view, setView] = useState<"calls" | "openapi">("calls");
  const [token, setToken] = useState("");
  const runKey = `${scopedThreadKey(threadRef)}:${app.name}`;
  const terminalId = useAppRunStore((state) => state.terminalIds[runKey] ?? null);
  const setRun = useAppRunStore((state) => state.set);
  const terminals = useThreadTerminalActions(threadRef);
  const openPreview = useAtomCommand(previewEnvironment.open, { reportFailure: false });
  const canCall = useAtomValue(projectEnvironment.callApp.permissionAtom(props.environmentId));
  const port =
    useThreadDiscoveredPorts({
      environmentId: props.environmentId,
      threadId: threadRef.threadId,
    }).find((candidate) => terminalId !== null && candidate.terminal?.terminalId === terminalId) ??
    null;

  const run = async () => {
    const launched = terminals.launchTerminal({
      place: (id) => useRightPanelStore.getState().openTerminal(threadRef, id),
      extraEnv: { [appListenVariable(app.name)]: "127.0.0.1:0" },
    });
    if (!launched) return;
    setRun(runKey, launched.terminalId);
    const opened = await launched.result;
    if (opened._tag === "Failure") {
      setRun(runKey, null);
      return;
    }
    await terminals.writeToTerminal(launched.terminalId, `neojac run ${app.name}\r`);
  };
  const stop = () => {
    if (terminalId === null) return;
    terminals.closeTerminalSession(terminalId);
    setRun(runKey, null);
  };
  const groups = app.calls === null ? [] : groupAppCalls(app.calls);
  const needsToken = app.calls?.some((call) => call.access === "prot") ?? false;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        {terminalId === null ? (
          <Button size="xs" onClick={() => void run()}>
            <PlayIcon />
            {gt("Run")}
          </Button>
        ) : (
          <Button size="xs" variant="outline" onClick={stop}>
            <SquareIcon />
            {gt("Stop")}
          </Button>
        )}
        {terminalId === null ? null : (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => useRightPanelStore.getState().openTerminal(threadRef, terminalId)}
          >
            <TerminalIcon />
            {gt("Output")}
          </Button>
        )}
        {port === null ? null : (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => void openDiscoveredPort({ threadRef, port, openPreview })}
          >
            <GlobeIcon />
            {gt("Open page")}
          </Button>
        )}
        <span className="ml-auto truncate font-mono text-2xs text-muted-foreground">
          {terminalId === null ? gt("Not running") : port === null ? gt("Starting…") : port.url}
        </span>
      </div>
      {app.calls === null ? (
        <Notice title={gt("This app has not been built yet.")}>
          {gt(
            "Run it once and neojac builds it; its calls and OpenAPI document appear here after the build.",
          )}
        </Notice>
      ) : (
        <>
          <div className="flex items-center gap-2 px-3 py-2">
            <ToggleGroup
              size="segmented"
              variant="segmented"
              value={[view]}
              onValueChange={(next) => {
                const value = next[0];
                if (value === "calls" || value === "openapi") setView(value);
              }}
            >
              <ToggleGroupItem value="calls">{gt("Calls")}</ToggleGroupItem>
              <ToggleGroupItem value="openapi">{gt("OpenAPI")}</ToggleGroupItem>
            </ToggleGroup>
            {view === "calls" && needsToken ? (
              <Input
                size="compact"
                className="ml-auto max-w-56"
                type="password"
                autoComplete="off"
                aria-label={gt("Session token")}
                placeholder={gt("Session token for sign-in calls")}
                value={token}
                onChange={(event) => setToken(event.target.value)}
              />
            ) : null}
            {view === "openapi" && app.openApi !== null ? (
              <Button
                size="xs"
                variant="ghost"
                className="ml-auto"
                onClick={() => void writeTextToClipboard(app.openApi ?? "")}
              >
                <CopyIcon />
                {gt("Copy")}
              </Button>
            ) : null}
          </div>
          <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-auto px-3 pb-3">
            {view === "calls" ? (
              groups.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {gt("This app serves no calls over HTTP.")}
                </p>
              ) : (
                groups.map((group) => (
                  <section key={group.title} className="mb-3">
                    <h3 className="mb-1 font-mono text-2xs text-muted-foreground">{group.title}</h3>
                    <div className="rounded-md border border-border">
                      {group.calls.map((call) => (
                        <CallRow
                          key={call.path}
                          call={call}
                          environmentId={props.environmentId}
                          baseUrl={port?.url ?? null}
                          token={token}
                          canCall={canCall}
                        />
                      ))}
                    </div>
                  </section>
                ))
              )
            ) : app.openApi === null ? (
              <p className="text-xs text-muted-foreground">
                {gt("The build wrote no OpenAPI document.")}
              </p>
            ) : (
              <pre className="rounded-md bg-muted p-2 font-mono text-2xs text-foreground">
                {formatAppResponse(app.openApi)}
              </pre>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export function AppPanel(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly workspaceMutationId: string | null;
  readonly threadRef: ScopedThreadRef;
}) {
  const gt = useGT();
  const [selected, setSelected] = useState<string | null>(null);
  const query = useEnvironmentQuery(
    revisionedQuery(
      projectEnvironment.readApps({
        environmentId: props.environmentId,
        input: { cwd: props.cwd },
      }),
      props.workspaceMutationId ?? undefined,
    ),
  );
  const result = query.data;

  const body = () => {
    if (result === null) {
      return query.error === null ? (
        <Notice title={gt("Reading the project…")} />
      ) : (
        <Notice title={gt("The project's apps could not be read.")}>{query.error}</Notice>
      );
    }
    switch (result.state) {
      case "no_archwire":
        return (
          <Notice title={gt("This project has no architecture file yet.")}>
            {gt(
              "The App view works for neojac projects. It reads the apps that archwire.jac declares in the project folder.",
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
        const app = result.apps.find((entry) => entry.name === selected) ?? result.apps[0];
        if (!app) {
          return (
            <Notice title={gt("This project declares no app.")}>
              {gt(
                "An app in archwire.jac names the spaces it runs; once there is one, it shows here.",
              )}
            </Notice>
          );
        }
        return (
          <AppBody
            key={app.name}
            app={app}
            environmentId={props.environmentId}
            threadRef={props.threadRef}
          />
        );
      }
    }
  };

  const apps = result?.state === "ready" ? result.apps : [];
  const current = apps.find((entry) => entry.name === selected) ?? apps[0] ?? null;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        {apps.length > 1 ? (
          <Select
            value={current?.name ?? null}
            onValueChange={(value) => {
              if (typeof value === "string") setSelected(value);
            }}
          >
            <SelectTrigger size="sm" className="w-40" aria-label={gt("App")}>
              <SelectValue />
            </SelectTrigger>
            <SelectPopup>
              {apps.map((entry) => (
                <SelectItem key={entry.name} value={entry.name}>
                  {entry.name}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        ) : (
          <span className="text-sm font-medium text-foreground">{current?.name ?? gt("App")}</span>
        )}
        {current === null ? null : (
          <span className="truncate text-2xs text-muted-foreground">
            {current.spaces.join(" · ")}
          </span>
        )}
        <Button
          size="icon-xs"
          variant="ghost"
          className="ml-auto"
          aria-label={gt("Refresh the apps")}
          disabled={query.isPending}
          onClick={query.refresh}
        >
          <RefreshCwIcon />
        </Button>
      </div>
      {body()}
    </div>
  );
}
