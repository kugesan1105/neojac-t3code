import type {
  ProjectArchitecture,
  ProjectArchitectureLink,
  ProjectArchitecturePart,
} from "@t3tools/contracts";

export interface ChangedPart {
  readonly part: ProjectArchitecturePart;
  readonly groupName: string;
  /** Parts that use something this one provides, so a change here can break them. */
  readonly usedBy: ReadonlyArray<ProjectArchitecturePart>;
}

export interface ReviewGroup {
  readonly name: string;
  /** What the group says it owns; empty when it says nothing. */
  readonly doc: string;
  /** Names of the project's other groups this one uses. */
  readonly uses: ReadonlyArray<string>;
  readonly parts: ReadonlyArray<ProjectArchitecturePart>;
}

export interface ArchitectureReview {
  readonly title: string;
  readonly comparedWith: string | null;
  readonly changed: ReadonlyArray<ChangedPart>;
  readonly linesAdded: number;
  readonly linesRemoved: number;
  /** The project's own groups, ordered so that a group only uses groups listed before it. */
  readonly groups: ReadonlyArray<ReviewGroup>;
  readonly outsideNames: ReadonlyArray<string>;
  /** Every part, the project's own and the packages from outside it. */
  readonly partsById: ReadonlyMap<string, ProjectArchitecturePart>;
  readonly links: ReadonlyArray<ProjectArchitectureLink>;
}

function providersFirst<
  Group extends { readonly name: string; readonly uses: ReadonlyArray<string> },
>(groups: ReadonlyArray<Group>): ReadonlyArray<Group> {
  const ordered: Array<Group> = [];
  const remaining = new Set(groups);
  while (remaining.size > 0) {
    const waiting = new Set([...remaining].map((group) => group.name));
    const ready = [...remaining].filter((group) => group.uses.every((name) => !waiting.has(name)));
    // Groups that use each other cannot be ordered; keep what is left in the order neojac gave it.
    for (const group of ready.length > 0 ? ready : remaining) {
      ordered.push(group);
      remaining.delete(group);
    }
  }
  return ordered;
}

export function buildArchitectureReview(architecture: ProjectArchitecture): ArchitectureReview {
  const partsById = new Map<string, ProjectArchitecturePart>();
  const ownGroupByPartId = new Map<string, string>();
  for (const group of architecture.groups) {
    for (const part of group.parts) {
      partsById.set(part.id, part);
      if (!group.outside) ownGroupByPartId.set(part.id, group.name);
    }
  }

  const ownGroups = architecture.groups.filter((group) => !group.outside);
  const groups = ownGroups.map((group) => {
    const ids = new Set(group.parts.map((part) => part.id));
    const uses = new Set<string>();
    for (const link of architecture.links) {
      const provider = ownGroupByPartId.get(link.from);
      if (ids.has(link.to) && provider !== undefined && provider !== group.name) uses.add(provider);
    }
    return { name: group.name, doc: group.doc, uses: [...uses], parts: group.parts };
  });

  const changed = ownGroups.flatMap((group) =>
    group.parts
      .filter((part) => part.change !== "none")
      .map((part) => ({
        part,
        groupName: group.name,
        usedBy: architecture.links
          .filter((link) => link.from === part.id)
          .flatMap((link) => partsById.get(link.to) ?? []),
      })),
  );

  return {
    title: architecture.title,
    comparedWith: architecture.comparedWith,
    changed,
    linesAdded: changed.reduce((total, entry) => total + entry.part.linesAdded, 0),
    linesRemoved: changed.reduce((total, entry) => total + entry.part.linesRemoved, 0),
    partsById,
    links: architecture.links,
    groups: providersFirst(groups),
    outsideNames: architecture.groups
      .filter((group) => group.outside)
      .flatMap((group) => group.parts.map((part) => part.name)),
  };
}

const IMPLEMENTATION_SUFFIX = ".impl.jac";

/**
 * The module a file belongs to. neojac reads a module's implementation from files beside it or in
 * an `impl` folder, and a change to one of those is a change to the module.
 */
export function moduleFileOf(path: string): string {
  const slash = path.lastIndexOf("/");
  const directory = path.slice(0, slash + 1);
  const base = path.slice(slash + 1);
  if (!base.endsWith(IMPLEMENTATION_SUFFIX)) return path;
  const name = base.slice(0, base.indexOf("."));
  const owner = [`${name}.impl/`, "impl/"].find(
    (folder) => directory === folder || directory.endsWith(`/${folder}`),
  );
  const home = owner === undefined ? directory : directory.slice(0, -owner.length);
  return `${home}${name}.jac`;
}

export interface TurnFileChange {
  readonly path: string;
  readonly additions: number;
  readonly deletions: number;
}

/**
 * The architecture with its change marks replaced by what one agent turn changed, and the files
 * that turn changed which belong to no part of the diagram.
 */
export function architectureForTurn(
  architecture: ProjectArchitecture,
  files: ReadonlyArray<TurnFileChange>,
): { readonly architecture: ProjectArchitecture; readonly outsideDiagram: ReadonlyArray<string> } {
  const totals = new Map<string, { added: number; removed: number }>();
  for (const file of files) {
    const owner = moduleFileOf(file.path);
    const total = totals.get(owner) ?? { added: 0, removed: 0 };
    totals.set(owner, {
      added: total.added + file.additions,
      removed: total.removed + file.deletions,
    });
  }
  const drawn = new Set<string>();
  const groups = architecture.groups.map((group) => ({
    ...group,
    parts: group.parts.map((part) => {
      const total = group.outside || part.file === "" ? undefined : totals.get(part.file);
      if (total !== undefined) drawn.add(part.file);
      return {
        ...part,
        change: total === undefined ? ("none" as const) : ("changed" as const),
        linesAdded: total?.added ?? 0,
        linesRemoved: total?.removed ?? 0,
      };
    }),
  }));
  return {
    architecture: { ...architecture, groups },
    outsideDiagram: files.map((file) => file.path).filter((path) => !drawn.has(moduleFileOf(path))),
  };
}
