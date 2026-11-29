import {
  matchesTableFilter,
  matchesTableFilters,
  mergeTableRows,
  sortTableRows,
} from "./tableFilterSort";
import { TableFilter, TableRow, TableSort } from "@src/types/table";

const makeRow = (id: string, data: Record<string, any> = {}): TableRow => ({
  _rowy_ref: { id, path: `items/${id}` },
  ...data,
});

describe("tableFilterSort", () => {
  describe("mergeTableRows with filters", () => {
    test("excludes out-of-order local rows that do not match active filters", () => {
      const rowsDb: TableRow[] = [
        makeRow("db1", { percentage: 0.1, name: "A" }),
        makeRow("db2", { percentage: 0.1, name: "B" }),
      ];
      const rowsLocal: TableRow[] = [
        makeRow("local1", { percentage: 0, _rowy_outOfOrder: true }),
        makeRow("local2", { percentage: 0.2, _rowy_outOfOrder: true }),
        makeRow("local3", { percentage: 0.1, _rowy_outOfOrder: true }),
      ];
      const filters: TableFilter[] = [
        { id: "f1", key: "percentage", operator: "==", value: 0.1 },
      ];

      const merged = mergeTableRows(rowsDb, rowsLocal, filters, "AND", []);
      expect(merged.map((r) => r._rowy_ref.id)).toEqual([
        "local3",
        "db1",
        "db2",
      ]);
    });

    test("excludes a DB row merged with a local edit that no longer matches the filter", () => {
      const rowsDb: TableRow[] = [
        makeRow("r1", { percentage: 0.1 }),
        makeRow("r2", { percentage: 0.1 }),
      ];
      const rowsLocal: TableRow[] = [
        makeRow("r1", { percentage: 0, _rowy_outOfOrder: true }),
      ];
      const filters: TableFilter[] = [
        { id: "f1", key: "percentage", operator: "==", value: 0.1 },
      ];

      const merged = mergeTableRows(rowsDb, rowsLocal, filters, "AND", []);
      expect(merged.map((r) => r._rowy_ref.id)).toEqual(["r2"]);
    });

    test("supports OR join operator across multiple filters", () => {
      const rowsLocal: TableRow[] = [
        makeRow("l1", { status: "open", priority: 1 }),
        makeRow("l2", { status: "closed", priority: 5 }),
        makeRow("l3", { status: "closed", priority: 1 }),
      ];
      const filters: TableFilter[] = [
        { id: "f1", key: "status", operator: "==", value: "open" },
        { id: "f2", key: "priority", operator: ">=", value: 5 },
      ];

      const merged = mergeTableRows([], rowsLocal, filters, "OR", []);
      expect(merged.map((r) => r._rowy_ref.id)).toEqual(["l1", "l2"]);
    });

    test("preserves existing local-first order when no filters or sorts are active", () => {
      const rowsDb = [makeRow("db1", { score: 100 })];
      const rowsLocal = [
        makeRow("local1", { score: 1, _rowy_outOfOrder: true }),
      ];

      const merged = mergeTableRows(rowsDb, rowsLocal, [], "AND", []);
      expect(merged.map((r) => r._rowy_ref.id)).toEqual(["local1", "db1"]);
    });
  });

  describe("mergeTableRows with sorts", () => {
    test("places out-of-order local rows in sorted order alongside DB rows", () => {
      const rowsDb: TableRow[] = [
        makeRow("db1", { score: 10 }),
        makeRow("db2", { score: 30 }),
      ];
      const rowsLocal: TableRow[] = [
        makeRow("localMid", { score: 20, _rowy_outOfOrder: true }),
        makeRow("localMissing", { _rowy_outOfOrder: true }),
      ];
      const sorts: TableSort[] = [{ key: "score", direction: "asc" }];

      const merged = mergeTableRows(rowsDb, rowsLocal, [], "AND", sorts);
      expect(merged.map((r) => r._rowy_ref.id)).toEqual([
        "db1",
        "localMid",
        "db2",
        "localMissing",
      ]);

      const mergedDesc = mergeTableRows(rowsDb, rowsLocal, [], "AND", [
        { key: "score", direction: "desc" },
      ]);
      expect(mergedDesc.map((r) => r._rowy_ref.id)).toEqual([
        "db2",
        "localMid",
        "db1",
        "localMissing",
      ]);
    });

    test("handles multi-column sort tie-breaking", () => {
      const rows = [
        makeRow("a", { group: "b", rank: 2 }),
        makeRow("b", { group: "a", rank: 3 }),
        makeRow("c", { group: "a", rank: 1 }),
      ];
      const sorted = sortTableRows(rows, [
        { key: "group", direction: "asc" },
        { key: "rank", direction: "asc" },
      ]);
      expect(sorted.map((r) => r._rowy_ref.id)).toEqual(["c", "b", "a"]);
    });
  });

  describe("matchesTableFilter operators", () => {
    test("handles comparison, membership, array, empty, id, color, and date operators", () => {
      const targetDate = new Date(2024, 0, 22, 14, 30, 15);
      const row = makeRow("doc-42", {
        count: 10,
        tags: ["alpha", "beta"],
        label: "",
        color: { hex: "#ff0000" },
        createdAt: { seconds: Math.floor(targetDate.getTime() / 1000), nanoseconds: 0 },
        nested: { score: 5 },
      });

      expect(matchesTableFilter(row, { id: "1", key: "count", operator: ">", value: 5 })).toBe(true);
      expect(matchesTableFilter(row, { id: "2", key: "count", operator: "<=", value: 9 })).toBe(false);
      expect(matchesTableFilter(row, { id: "3", key: "count", operator: "in", value: [5, 10] })).toBe(true);
      expect(matchesTableFilter(row, { id: "4", key: "count", operator: "not-in", value: [1, 2] })).toBe(true);
      expect(matchesTableFilter(row, { id: "5", key: "tags", operator: "array-contains", value: ["beta"] })).toBe(true);
      expect(matchesTableFilter(row, { id: "6", key: "tags", operator: "array-contains-any", value: ["gamma", "alpha"] })).toBe(true);
      expect(matchesTableFilter(row, { id: "7", key: "label", operator: "is-empty", value: "" })).toBe(true);
      expect(matchesTableFilter(row, { id: "8", key: "label", operator: "is-not-empty", value: "" })).toBe(false);
      expect(matchesTableFilter(row, { id: "9", key: "", operator: "id-equal", value: "doc-42" })).toBe(true);
      expect(matchesTableFilter(row, { id: "10", key: "color", operator: "color-equal", value: { hex: "#ff0000" } })).toBe(true);
      expect(matchesTableFilter(row, { id: "11", key: "color", operator: "color-not-equal", value: { hex: "#00ff00" } })).toBe(true);
      expect(matchesTableFilter(row, { id: "12", key: "createdAt", operator: "date-equal", value: new Date(2024, 0, 22, 8, 0, 0) })).toBe(true);
      expect(matchesTableFilter(row, { id: "13", key: "createdAt", operator: "date-after", value: new Date(2024, 0, 21, 12, 0, 0) })).toBe(true);
      expect(matchesTableFilter(row, { id: "14", key: "createdAt", operator: "time-minute-equal", value: new Date(2024, 0, 22, 14, 30, 50) })).toBe(true);
      expect(matchesTableFilter(row, { id: "15", key: "nested.score", operator: "==", value: 5 })).toBe(true);
      expect(matchesTableFilters(row, [], "AND")).toBe(true);
    });
  });
});
