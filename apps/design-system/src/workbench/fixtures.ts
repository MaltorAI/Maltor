import type { ReactNode } from "react";

export type FixtureLayoutMode = "padded" | "fullscreen";

export interface FixtureCaseContext {
  readonly isolated: boolean;
}

export type FixtureCaseRenderer = (context: FixtureCaseContext) => ReactNode;

export interface FixtureCase {
  readonly name: string;
  readonly render: FixtureCaseRenderer;
}

export interface FixtureModule {
  readonly default: Readonly<Record<string, FixtureCaseRenderer>>;
  readonly toolbar?: (() => ReactNode) | undefined;
  readonly layout?: FixtureLayoutMode | undefined;
}

export interface DiscoveredFixture {
  readonly id: string;
  readonly group: string;
  readonly name: string;
  readonly label: string;
  readonly path: string;
  readonly previewPath: string;
  readonly layout: FixtureLayoutMode;
  readonly toolbar?: (() => ReactNode) | undefined;
  readonly cases: readonly FixtureCase[];
}

export interface FixtureGroup {
  readonly id: string;
  readonly label: string;
  readonly fixtures: readonly DiscoveredFixture[];
}

const KNOWN_GROUP_RANK = new Map<string, number>([
  ["foundations", 0],
  ["primitives", 1],
  ["components", 2],
  ["blocks", 3],
  ["layouts", 4],
]);

const FIXTURE_PATH_PATTERN =
  /(?:^|\/)fixtures\/(?<group>[^/]+)\/(?<name>[^/]+)\.fixture\.tsx$/u;

/** Formats a folder segment (e.g. `blocks` or `my-group`) into a clean Title Case sidebar header. */
export const formatGroupLabel = (group: string): string =>
  group
    .split("-")
    .filter((part) => part.length > 0)
    .map((part) => `${(part[0] ?? "").toUpperCase()}${part.slice(1)}`)
    .join(" ");

/** Extracts `{ group, name }` from a Vite `import.meta.glob` fixture module path. */
export const parseFixtureModulePath = (
  modulePath: string
): { readonly group: string; readonly name: string } | null => {
  const match = FIXTURE_PATH_PATTERN.exec(modulePath);
  const group = match?.groups?.group;
  const name = match?.groups?.name;
  if (group === undefined || name === undefined) {
    return null;
  }
  return { group, name };
};

const getGroupRank = (group: string): number =>
  KNOWN_GROUP_RANK.get(group) ?? KNOWN_GROUP_RANK.size;

/** Builds the sorted fixture list and grouped sidebar tree from raw globbed modules. */
export const buildFixtureCatalog = (
  modules: Readonly<Record<string, FixtureModule>>
): {
  readonly fixtures: readonly DiscoveredFixture[];
  readonly groups: readonly FixtureGroup[];
} => {
  const discovered: DiscoveredFixture[] = [];

  for (const [modulePath, mod] of Object.entries(modules)) {
    const parsed = parseFixtureModulePath(modulePath);
    if (parsed === null) {
      continue;
    }
    const cases: FixtureCase[] = Object.entries(mod.default)
      .filter(([, renderer]) => typeof renderer === "function")
      .map(([caseName, render]) => ({
        name: caseName,
        render,
      }));
    if (cases.length === 0) {
      continue;
    }
    const id = `${parsed.group}/${parsed.name}`;
    discovered.push({
      id,
      group: parsed.group,
      name: parsed.name,
      label: formatGroupLabel(parsed.name),
      path: `/${id}`,
      previewPath: `/preview/${id}`,
      layout: mod.layout ?? "padded",
      toolbar: mod.toolbar,
      cases,
    });
  }

  const sortedFixtures = discovered.toSorted((left, right) => {
    const rankDiff = getGroupRank(left.group) - getGroupRank(right.group);
    if (rankDiff !== 0) {
      return rankDiff;
    }
    const groupDiff = left.group.localeCompare(right.group);
    if (groupDiff !== 0) {
      return groupDiff;
    }
    return left.name.localeCompare(right.name);
  });

  const groupMap = new Map<string, DiscoveredFixture[]>();
  for (const fixture of sortedFixtures) {
    const existing = groupMap.get(fixture.group);
    if (existing === undefined) {
      groupMap.set(fixture.group, [fixture]);
    } else {
      existing.push(fixture);
    }
  }

  const groups: FixtureGroup[] = [...groupMap.entries()].map(
    ([groupId, items]) => ({
      id: groupId,
      label: formatGroupLabel(groupId),
      fixtures: items,
    })
  );

  return { fixtures: sortedFixtures, groups };
};

const rawFixtureModules = import.meta.glob<FixtureModule>(
  "../fixtures/**/*.fixture.tsx",
  { eager: true }
);

const catalog = buildFixtureCatalog(rawFixtureModules);

export const FIXTURES: readonly DiscoveredFixture[] = catalog.fixtures;
export const FIXTURE_GROUPS: readonly FixtureGroup[] = catalog.groups;

const FIXTURE_BY_ID = new Map<string, DiscoveredFixture>(
  FIXTURES.map((fixture) => [fixture.id, fixture])
);

/** Strict lookup by fixture ID (`<group>/<name>`); returns `null` when missing. */
export const findFixtureById = (
  id: string | null | undefined,
  fixtures: readonly DiscoveredFixture[] = FIXTURES
): DiscoveredFixture | null => {
  if (id === null || id === undefined || id.length === 0) {
    return null;
  }
  if (fixtures === FIXTURES) {
    return FIXTURE_BY_ID.get(id) ?? null;
  }
  return fixtures.find((fixture) => fixture.id === id) ?? null;
};

/** Resolves a fixture ID with deterministic fallback to the first discovered fixture. */
export const resolveFixture = (
  id: string | null | undefined,
  fixtures: readonly DiscoveredFixture[] = FIXTURES
): DiscoveredFixture | null =>
  findFixtureById(id, fixtures) ?? fixtures[0] ?? null;

/** Resolves a named case inside a fixture, falling back to its first case. */
export const resolveFixtureCase = (
  fixture: DiscoveredFixture,
  caseName: string | null | undefined
): FixtureCase | null => {
  if (caseName !== null && caseName !== undefined && caseName.length > 0) {
    const matched = fixture.cases.find((item) => item.name === caseName);
    if (matched !== undefined) {
      return matched;
    }
  }
  return fixture.cases[0] ?? null;
};
