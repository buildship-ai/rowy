export interface TransitionTimeout {
  enter: number;
  exit: number;
}

export const MAX_SECTION_STAGGER_INDEX = 4;
export const MAX_TABLE_STAGGER_INDEX = 8;
export const SECTION_STAGGER_STEP_MS = 40;
export const TABLE_STAGGER_STEP_MS = 20;
export const MAX_ENTER_TIMEOUT_MS = 200;
export const DEFAULT_EXIT_TIMEOUT_MS = 120;
export const DEFAULT_COLLAPSE_TIMEOUT_MS = 150;
export const SEARCH_COLLAPSE_ENTER_TIMEOUT_MS = 100;

function clampIndex(index: number, max: number): number {
  if (!Number.isFinite(index) || index <= 0) return 0;
  return Math.min(Math.floor(index), max);
}

/**
 * Returns a bounded enter/exit transition timeout for a table section so
 * animation duration stays constant regardless of total section count.
 */
export function getSectionTransitionTimeout(
  sectionIndex: number,
  isSearching: boolean = false
): TransitionTimeout {
  if (isSearching) {
    return { enter: 0, exit: 0 };
  }

  const clampedSection = clampIndex(sectionIndex, MAX_SECTION_STAGGER_INDEX);
  const enter = Math.min(
    MAX_ENTER_TIMEOUT_MS,
    (clampedSection + 1) * SECTION_STAGGER_STEP_MS
  );
  return { enter, exit: DEFAULT_EXIT_TIMEOUT_MS };
}

/**
 * Returns a bounded enter/exit transition timeout for an individual table card.
 * Prevents O(N) animation delays (e.g. 6+ seconds with 170+ tables) while
 * keeping a subtle initial stagger for the first visible items.
 */
export function getTableItemTransitionTimeout(
  sectionIndex: number,
  tableIndex: number,
  isSearching: boolean = false
): TransitionTimeout {
  if (isSearching) {
    return { enter: 0, exit: 0 };
  }

  const clampedSection = clampIndex(sectionIndex, MAX_SECTION_STAGGER_INDEX);
  const clampedTable = clampIndex(tableIndex, MAX_TABLE_STAGGER_INDEX);
  const enter = Math.min(
    MAX_ENTER_TIMEOUT_MS,
    (clampedSection + 1) * SECTION_STAGGER_STEP_MS +
      clampedTable * TABLE_STAGGER_STEP_MS
  );
  return { enter, exit: DEFAULT_EXIT_TIMEOUT_MS };
}

/**
 * Returns a fast, bounded timeout for MUI Collapse wrappers around table
 * sections and list items. During search, exits complete immediately to avoid
 * mass height reflows across hundreds of non-matching items.
 */
export function getCollapseTransitionTimeout(
  isSearching: boolean = false
): TransitionTimeout {
  if (isSearching) {
    return { enter: SEARCH_COLLAPSE_ENTER_TIMEOUT_MS, exit: 0 };
  }
  return {
    enter: DEFAULT_COLLAPSE_TIMEOUT_MS,
    exit: DEFAULT_COLLAPSE_TIMEOUT_MS,
  };
}

function compareOptionalStrings(a?: string, b?: string): number {
  if (a === b) return 0;
  if (a === undefined) return 1;
  if (b === undefined) return -1;
  return a < b ? -1 : 1;
}

/**
 * Groups and sorts tables by section and name in O(N log N) and resolves
 * favorite tables in O(N + F) using a lookup map instead of repeated linear scans.
 */
export function buildTableSections<
  T extends { id: string; section?: string; name?: string }
>(tables: T[], favoriteIds: string[]): Record<string, T[]> {
  const byId = new Map<string, T>();
  for (const table of tables) {
    if (table && table.id) {
      byId.set(table.id, table);
    }
  }

  const favoriteTables: T[] = [];
  const seenFavoriteIds = new Set<string>();
  for (const id of favoriteIds) {
    if (seenFavoriteIds.has(id)) continue;
    const found = byId.get(id);
    if (found) {
      seenFavoriteIds.add(id);
      favoriteTables.push(found);
    }
  }

  const sorted = [...tables].sort((a, b) => {
    const bySection = compareOptionalStrings(a?.section, b?.section);
    if (bySection !== 0) return bySection;
    return compareOptionalStrings(a?.name, b?.name);
  });

  const sections: Record<string, T[]> = {
    Favorites: favoriteTables,
  };

  for (const table of sorted) {
    if (!table) continue;
    const key = String(table.section);
    if (key === "Favorites") {
      if (!seenFavoriteIds.has(table.id)) {
        seenFavoriteIds.add(table.id);
        sections.Favorites.push(table);
      }
      continue;
    }
    if (!Object.prototype.hasOwnProperty.call(sections, key)) {
      sections[key] = [];
    }
    sections[key].push(table);
  }

  return sections;
}
