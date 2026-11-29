import { describe, expect, test } from "vitest";
import {
  DEFAULT_COLLAPSE_TIMEOUT_MS,
  DEFAULT_EXIT_TIMEOUT_MS,
  MAX_ENTER_TIMEOUT_MS,
  SEARCH_COLLAPSE_ENTER_TIMEOUT_MS,
  buildTableSections,
  getCollapseTransitionTimeout,
  getSectionTransitionTimeout,
  getTableItemTransitionTimeout,
} from "./tableTransition";

describe("tableTransition helpers", () => {
  test("getTableItemTransitionTimeout stays strictly bounded for 170+ tables", () => {
    const first = getTableItemTransitionTimeout(0, 0, false);
    expect(first.enter).toBeGreaterThan(0);
    expect(first.enter).toBeLessThanOrEqual(MAX_ENTER_TIMEOUT_MS);
    expect(first.exit).toBe(DEFAULT_EXIT_TIMEOUT_MS);

    const large = getTableItemTransitionTimeout(15, 170, false);
    expect(large.enter).toBeLessThanOrEqual(MAX_ENTER_TIMEOUT_MS);
    expect(large.exit).toBe(DEFAULT_EXIT_TIMEOUT_MS);

    const huge = getTableItemTransitionTimeout(100, 1000, false);
    expect(huge.enter).toBe(MAX_ENTER_TIMEOUT_MS);
    expect(huge.exit).toBe(DEFAULT_EXIT_TIMEOUT_MS);
  });

  test("getTableItemTransitionTimeout and getSectionTransitionTimeout remove stagger during search", () => {
    expect(getTableItemTransitionTimeout(0, 0, true)).toEqual({
      enter: 0,
      exit: 0,
    });
    expect(getTableItemTransitionTimeout(10, 170, true)).toEqual({
      enter: 0,
      exit: 0,
    });
    expect(getSectionTransitionTimeout(10, true)).toEqual({
      enter: 0,
      exit: 0,
    });
  });

  test("getSectionTransitionTimeout handles edge-case indices safely", () => {
    expect(getSectionTransitionTimeout(-5, false)).toEqual({
      enter: 40,
      exit: DEFAULT_EXIT_TIMEOUT_MS,
    });
    expect(getSectionTransitionTimeout(Number.NaN, false)).toEqual({
      enter: 40,
      exit: DEFAULT_EXIT_TIMEOUT_MS,
    });
    expect(getSectionTransitionTimeout(50, false)).toEqual({
      enter: MAX_ENTER_TIMEOUT_MS,
      exit: DEFAULT_EXIT_TIMEOUT_MS,
    });
  });

  test("getCollapseTransitionTimeout disables exit delay during search", () => {
    expect(getCollapseTransitionTimeout(false)).toEqual({
      enter: DEFAULT_COLLAPSE_TIMEOUT_MS,
      exit: DEFAULT_COLLAPSE_TIMEOUT_MS,
    });
    expect(getCollapseTransitionTimeout(true)).toEqual({
      enter: SEARCH_COLLAPSE_ENTER_TIMEOUT_MS,
      exit: 0,
    });
  });

  test("buildTableSections resolves favorites in O(N) and groups/sorts tables", () => {
    const tables = [
      { id: "t3", section: "Users", name: "Beta" },
      { id: "t1", section: "Content", name: "Stories" },
      { id: "t2", section: "Users", name: "Alpha" },
    ];

    const sections = buildTableSections(tables, ["t1", "missing_id", "t3"]);
    expect(sections.Favorites.map((t) => t.id)).toEqual(["t1", "t3"]);
    expect(sections.Content.map((t) => t.id)).toEqual(["t1"]);
    expect(sections.Users.map((t) => t.id)).toEqual(["t2", "t3"]);
  });

  test("buildTableSections scales cleanly to 200 tables", () => {
    const tables = Array.from({ length: 200 }, (_, i) => ({
      id: `table_${i}`,
      section: `Section ${i % 10}`,
      name: `Table ${String(200 - i).padStart(3, "0")}`,
    }));
    const favorites = ["table_0", "table_99", "table_199", "non_existent"];

    const sections = buildTableSections(tables, favorites);
    expect(sections.Favorites.map((t) => t.id)).toEqual([
      "table_0",
      "table_99",
      "table_199",
    ]);
    expect(Object.keys(sections)).toHaveLength(11);
    expect(sections["Section 0"]).toHaveLength(20);
  });

  test("buildTableSections deduplicates favorites and handles prototype-named sections safely", () => {
    const tables = [
      { id: "t1", section: "toString", name: "First" },
      { id: "t2", section: "Favorites", name: "Second" },
    ];
    const sections = buildTableSections(tables, ["t2", "t2", "t1"]);
    expect(sections.Favorites.map((t) => t.id)).toEqual(["t2", "t1"]);
    expect(sections.toString.map((t) => t.id)).toEqual(["t1"]);
  });
});
