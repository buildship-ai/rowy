import { get as _get, isEqual } from "lodash-es";

import { TableFilter, TableRow, TableSort } from "@src/types/table";
import { getDateRange, getTimeRange } from "@src/utils/date";
import { updateRowData } from "@src/utils/table";

type TimestampLike =
  | Date
  | { toDate: () => Date }
  | { seconds: number; nanoseconds?: number };

const toDateValue = (value: unknown): Date | null => {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "object") {
    const obj = value as TimestampLike;
    if ("toDate" in obj && typeof obj.toDate === "function") {
      const d = obj.toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
    }
    if ("seconds" in obj && typeof obj.seconds === "number") {
      const nanos = typeof obj.nanoseconds === "number" ? obj.nanoseconds : 0;
      const d = new Date(obj.seconds * 1000 + nanos / 1_000_000);
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }
  return null;
};

const toComparable = (value: unknown): number | string | boolean | null => {
  if (value === null || value === undefined) return null;
  const dateVal = toDateValue(value);
  if (dateVal) return dateVal.getTime();
  if (
    typeof value === "number" ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  return null;
};

const valuesEqual = (a: unknown, b: unknown): boolean => {
  const dateA = toDateValue(a);
  const dateB = toDateValue(b);
  if (dateA && dateB) {
    return dateA.getTime() === dateB.getTime();
  }
  return isEqual(a, b);
};

const compareValues = (a: unknown, b: unknown): number | null => {
  const compA = toComparable(a);
  const compB = toComparable(b);
  if (compA === null || compB === null) return null;
  if (typeof compA !== typeof compB) return null;
  if (compA < compB) return -1;
  if (compA > compB) return 1;
  return 0;
};

/**
 * Evaluates a single Rowy TableFilter against an in-memory TableRow,
 * mirroring the operator semantics of `tableFiltersToFirestoreFilters`.
 */
export const matchesTableFilter = (
  row: TableRow,
  filter: TableFilter
): boolean => {
  const { key, operator, value } = filter;

  if (operator === "id-equal") {
    return row._rowy_ref?.id === value;
  }

  if (operator === "color-equal") {
    const targetHex = value?.hex?.toString();
    if (targetHex === undefined) return true;
    return _get(row, `${key}.hex`) === targetHex;
  }

  if (operator === "color-not-equal") {
    const targetHex = value?.hex?.toString();
    if (targetHex === undefined) return true;
    const rowHex = _get(row, `${key}.hex`);
    return rowHex !== undefined && rowHex !== targetHex;
  }

  const rowValue = _get(row, key);

  if (operator.startsWith("date-")) {
    if (!value) return true;
    const filterDate = toDateValue(value);
    const rowDate = toDateValue(rowValue);
    if (!filterDate || !rowDate) return false;

    const [startDate, endDate] = getDateRange(filterDate);
    const rowMs = rowDate.getTime();
    const startMs = startDate.getTime();
    const endMs = endDate.getTime();

    if (operator === "date-equal") return rowMs >= startMs && rowMs <= endMs;
    if (operator === "date-before") return rowMs < startMs;
    if (operator === "date-after") return rowMs > endMs;
    if (operator === "date-before-equal") return rowMs <= endMs;
    if (operator === "date-after-equal") return rowMs >= startMs;
    return false;
  }

  if (operator === "time-minute-equal") {
    if (!value) return true;
    const filterDate = toDateValue(value);
    const rowDate = toDateValue(rowValue);
    if (!filterDate || !rowDate) return false;

    const [startDate, endDate] = getTimeRange(filterDate);
    const rowMs = rowDate.getTime();
    return rowMs >= startDate.getTime() && rowMs <= endDate.getTime();
  }

  if (operator === "is-empty") {
    return rowValue === "";
  }

  if (operator === "is-not-empty") {
    return rowValue !== undefined && rowValue !== "";
  }

  if (operator === "array-contains") {
    if (!value || (Array.isArray(value) && value.length === 0)) return true;
    const target = Array.isArray(value) ? value[0] : value;
    return (
      Array.isArray(rowValue) &&
      rowValue.some((item) => valuesEqual(item, target))
    );
  }

  if (operator === "array-contains-any") {
    if (!Array.isArray(value) || value.length === 0) return true;
    return (
      Array.isArray(rowValue) &&
      value.some((target) =>
        rowValue.some((item) => valuesEqual(item, target))
      )
    );
  }

  if (operator === "in") {
    if (!Array.isArray(value) || value.length === 0) return false;
    return value.some((target) => valuesEqual(rowValue, target));
  }

  if (operator === "not-in") {
    if (rowValue === undefined) return false;
    if (!Array.isArray(value) || value.length === 0) return true;
    return !value.some((target) => valuesEqual(rowValue, target));
  }

  if (operator === "==") {
    return valuesEqual(rowValue, value);
  }

  if (operator === "!=") {
    return rowValue !== undefined && !valuesEqual(rowValue, value);
  }

  if (
    operator === "<" ||
    operator === "<=" ||
    operator === ">" ||
    operator === ">="
  ) {
    const cmp = compareValues(rowValue, value);
    if (cmp === null) return false;
    if (operator === "<") return cmp < 0;
    if (operator === "<=") return cmp <= 0;
    if (operator === ">") return cmp > 0;
    return cmp >= 0;
  }

  return true;
};

/**
 * Evaluates all active table filters against a row using the configured join operator.
 */
export const matchesTableFilters = (
  row: TableRow,
  filters: TableFilter[],
  joinOperator: "AND" | "OR" = "AND"
): boolean => {
  if (!filters || filters.length === 0) return true;
  return joinOperator === "OR"
    ? filters.some((f) => matchesTableFilter(row, f))
    : filters.every((f) => matchesTableFilter(row, f));
};

/**
 * Sorts TableRows according to active TableSort rules, placing rows with
 * missing/null values at the end while preserving relative order on ties.
 */
export const sortTableRows = (
  rows: TableRow[],
  sorts: TableSort[]
): TableRow[] => {
  if (!sorts || sorts.length === 0 || rows.length <= 1) return rows;

  return [...rows].sort((rowA, rowB) => {
    for (const sort of sorts) {
      const valA = _get(rowA, sort.key);
      const valB = _get(rowB, sort.key);
      const aMissing = valA === null || valA === undefined;
      const bMissing = valB === null || valB === undefined;

      if (aMissing && bMissing) continue;
      if (aMissing) return 1;
      if (bMissing) return -1;

      const cmp = compareValues(valA, valB);
      if (cmp !== null && cmp !== 0) {
        return sort.direction === "desc" ? -cmp : cmp;
      }

      const strA = String(valA);
      const strB = String(valB);
      if (strA !== strB) {
        const strCmp = strA < strB ? -1 : 1;
        return sort.direction === "desc" ? -strCmp : strCmp;
      }
    }
    return 0;
  });
};

/**
 * Combines `tableRowsLocal` and `tableRowsDb`, ensuring local / out-of-order rows
 * respect active table filters and sorts instead of always bypassing them.
 */
export const mergeTableRows = (
  rowsDb: TableRow[],
  rowsLocal: TableRow[],
  filters: TableFilter[] = [],
  joinOperator: "AND" | "OR" = "AND",
  sorts: TableSort[] = []
): TableRow[] => {
  // Optimization: create Map of rowsDb by path to index for faster lookup
  const rowsDbMap = new Map<string, number>();
  rowsDb.forEach((row, i) => rowsDbMap.set(row._rowy_ref.path, i));

  // Loop through rowsLocal, which is usually the smaller of the two arrays
  const rowsLocalMerged = rowsLocal.map((row) => {
    // If row is in rowsDb, merge the two
    // and remove from rowsDb to prevent duplication
    if (rowsDbMap.has(row._rowy_ref.path)) {
      const index = rowsDbMap.get(row._rowy_ref.path)!;
      const merged = updateRowData({ ...rowsDb[index] }, row);
      rowsDbMap.delete(row._rowy_ref.path);
      return merged;
    }
    return row;
  });

  const rowsLocalFiltered =
    filters.length > 0
      ? rowsLocalMerged.filter((row) =>
          matchesTableFilters(row, filters, joinOperator)
        )
      : rowsLocalMerged;

  const mergedRows = [
    ...rowsLocalFiltered,
    ...rowsDb.filter((row) => rowsDbMap.has(row._rowy_ref.path)),
  ];

  // Only re-sort client-side when local rows are present alongside active sorts,
  // since rowsDb is already ordered by Firestore.
  if (sorts.length > 0 && rowsLocalFiltered.length > 0) {
    return sortTableRows(mergedRows, sorts);
  }

  return mergedRows;
};
