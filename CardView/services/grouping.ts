import type { BoardCard, CardDetail, BoardConfig, LookupRef } from "./types";

/** Minimal structural shape of a PCF dataset that buildCards needs. */
export interface DatasetLike {
  sortedRecordIds: string[];
  records: Record<string, { getValue(col: string): any; getFormattedValue(col: string): string | null }>;
  columns?: { name: string; displayName?: string; order?: number; isHidden?: boolean; isPrimary?: boolean }[];
}

export const UNMATCHED_LANE = "__unmatched__";

const cleanId = (id: unknown) => String(id).replace(/[{}]/g, "").toLowerCase();

/** Read a dataset lookup value. The host returns { id: { guid }, etn, name }; older shapes use a plain id.
 *  Multi-party values (e.g. activity recipients) have no single target, so they return null. */
export function parseLookup(raw: any): LookupRef | null {
  const ref = Array.isArray(raw) && raw.length === 1 ? raw[0] : raw;
  const id = ref?.id?.guid ?? ref?.id;
  const entityName = ref?.etn ?? ref?.entityType;
  return typeof id === "string" && entityName ? { id: cleanId(id), entityName } : null;
}

function toLaneKey(raw: any): string {
  if (raw == null) return "__null__";
  if (typeof raw !== "object") return String(raw);
  return cleanId(raw.id?.guid ?? raw.id ?? raw.value ?? raw);
}

/** A value this board saved, kept until the host delivers something newer than `was`. */
export interface SavedValue {
  was: any;
  raw: any;
  formatted: string | null;
}
/** Record id, then column name. */
export type SavedValues = Record<string, Record<string, SavedValue>>;

/** Keep only the saved values the dataset has not caught up with. */
export function pruneSaved(dataset: DatasetLike, saved: SavedValues): SavedValues {
  const next: SavedValues = {};
  Object.entries(saved).forEach(([id, cols]) => {
    const rec = dataset.records[id];
    if (!rec) return;
    const stale = Object.entries(cols).filter(([col, s]) => toLaneKey(rec.getValue(col)) === toLaneKey(s.was));
    if (stale.length > 0) next[id] = Object.fromEntries(stale);
  });
  return next;
}

/** The dataset as it is in Dataverse after this board's own saves. */
export function withSaved(dataset: DatasetLike, saved: SavedValues): DatasetLike {
  const records = { ...dataset.records };
  Object.entries(pruneSaved(dataset, saved)).forEach(([id, cols]) => {
    const rec = dataset.records[id];
    records[id] = {
      getValue: (col) => (cols[col] ? cols[col].raw : rec.getValue(col)),
      getFormattedValue: (col) => (cols[col] ? cols[col].formatted : rec.getFormattedValue(col)),
    };
  });
  return { sortedRecordIds: dataset.sortedRecordIds, columns: dataset.columns, records };
}

/** Every visible view column of one record, in view order, for the hover card. */
export function buildDetails(dataset: DatasetLike, id: string): CardDetail[] {
  const rec = dataset.records[id];
  return (dataset.columns ?? [])
    .filter((c) => !c.isHidden && (c.order ?? 0) >= 0)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((c) => {
      const raw = rec.getValue(c.name);
      return {
        name: c.name,
        label: c.displayName || c.name,
        value: rec.getFormattedValue(c.name) || (raw == null || typeof raw === "object" ? "" : String(raw)),
        lookup: parseLookup(raw) ?? undefined,
      };
    });
}

/** Build BoardCard[] from a dataset + config. Pure transform (no React/PCF imports). */
export function buildCards(dataset: DatasetLike, config: BoardConfig): BoardCard[] {
  const records = dataset.sortedRecordIds ?? [];
  return records.map((id) => {
    const rec = dataset.records[id];
    const titleSlot = config.cardLayout.find((f) => f.slot === "title");
    const titleField =
      titleSlot?.field === "_primary_" || !titleSlot
        ? dataset.columns?.find((c) => c.isPrimary)?.name ?? "name"
        : titleSlot.field;

    const fields: Record<string, { raw: any; formatted: string }> = {};
    const allFields = new Set<string>();
    config.cardLayout.forEach((f) => allFields.add(f.field === "_primary_" ? titleField : f.field));
    allFields.add(config.swimlaneColumn);
    allFields.add(titleField);
    if (config.sortColumn) allFields.add(config.sortColumn);

    allFields.forEach((col) => {
      try {
        fields[col] = {
          raw: rec.getValue(col),
          formatted: rec.getFormattedValue(col) ?? String(rec.getValue(col) ?? ""),
        };
      } catch {
        fields[col] = { raw: null, formatted: "" };
      }
    });

    const laneRaw = fields[config.swimlaneColumn]?.raw;
    const laneKey = toLaneKey(laneRaw);

    const accentSlot = config.cardLayout.find((f) => f.slot === "accent");

    let sortValue: number | undefined;
    let sortText: string | undefined;
    if (config.sortColumn) {
      const { raw, formatted } = fields[config.sortColumn];
      if (config.sortKind === "text") {
        sortText = formatted ? formatted.toLowerCase() : undefined;
      } else if (raw != null) {
        const n = config.sortKind === "date" ? new Date(raw).getTime() : Number(raw);
        sortValue = Number.isFinite(n) ? n : undefined;
      }
    }

    return {
      id,
      entityName: config.entityName,
      title: fields[titleField]?.formatted ?? "",
      subtitle: undefined,
      laneKey,
      laneRawValue: laneRaw ?? null,
      accentColor: accentSlot ? String(fields[accentSlot.field]?.raw ?? "") : undefined,
      fields,
      // BPF active stage is read-only via the dataset API, so disable dragging for it.
      readOnly: config.swimlaneSourceType === "bpfstage",
      sortValue,
      sortText,
    };
  });
}

/** Group cards into lanes (by laneKey), add an Unmatched bucket, and sort within
 *  each lane by sortValue ascending (undefined to the bottom) with an id tiebreaker. */
export function groupByLane(cards: BoardCard[], config: BoardConfig): Map<string, BoardCard[]> {
  const map = new Map<string, BoardCard[]>();
  config.swimlanes.forEach((l) => map.set(String(l.value), []));
  map.set(UNMATCHED_LANE, []);

  cards.forEach((c) => {
    const list = map.get(c.laneKey);
    if (list) list.push(c);
    else map.get(UNMATCHED_LANE)?.push(c);
  });

  if (config.sortColumn) {
    map.forEach((list) => {
      list.sort((a, b) => {
        if (config.sortKind === "text" && a.sortText !== b.sortText) {
          if (a.sortText == null) return 1;
          if (b.sortText == null) return -1;
          return a.sortText.localeCompare(b.sortText);
        }
        const av = a.sortValue ?? Number.POSITIVE_INFINITY;
        const bv = b.sortValue ?? Number.POSITIVE_INFINITY;
        if (av !== bv) return av - bv;
        return a.id.localeCompare(b.id);
      });
    });
  }
  return map;
}
