export type SwimlaneSourceType = "choice" | "status" | "lookup" | "bpfstage" | "boolean";

/** How the sort column orders cards. Only "number" is ever written back. */
export type SortKind = "none" | "number" | "text" | "date";

export interface LookupRef {
  id: string;
  entityName: string;
}

export interface CardDetail {
  name: string;
  label: string;
  value: string;
  lookup?: LookupRef;
}

export interface SwimlaneDef {
  /** Raw value stored in the source column (int for choice/status, GUID for lookup/bpf, bool for boolean). */
  value: string | number | boolean | null;
  label: string;
  /** Hex color for the lane header / background tint. */
  color: string;
  order: number;
  /** Parent statecode of a status reason; sent along when a card moves into this lane. */
  state?: number;
  wipLimit?: number;
  collapsed?: boolean;
  /** Optional description shown in lane header tooltip. */
  description?: string;
}

export interface CardFieldDef {
  /** Logical name of the column. */
  field: string;
  label?: string;
  /** "text" | "date" | "currency" | "user" | "tag" | "progress" */
  format?: "text" | "date" | "currency" | "user" | "tag" | "progress";
  /** Position in card: "title" | "subtitle" | "body" | "footer" | "accent". */
  slot?: "title" | "subtitle" | "body" | "footer" | "accent";
  /** Optional conditional color rules: [{ when: { eq: "High" }, color: "#e53e3e" }] */
  rules?: { when: Partial<Record<"eq" | "neq" | "lt" | "gt", string | number>>; color: string }[];
}

export interface ThemeDef {
  accent: string;
  surface?: string;
  text?: string;
  cardRadius?: number;
  cardElevation?: number;
  density?: "compact" | "comfortable";
}

export interface BoardConfig {
  entityName: string;
  swimlaneColumn: string;
  swimlaneSourceType: SwimlaneSourceType;
  swimlanes: SwimlaneDef[];
  cardLayout: CardFieldDef[];
  theme: ThemeDef;
  /** Optional column that stores the order within a lane. Empty = the view's own order. */
  sortColumn?: string;
  sortKind: SortKind;
  cardsCollapsed: boolean;
  /** Allow multi-select drag (Shift-click). Default true. */
  multiSelect?: boolean;
}

export interface BoardCard {
  id: string;
  entityName: string;
  title: string;
  subtitle?: string;
  /** Resolved swimlane key as string (we always stringify for keying). */
  laneKey: string;
  /** Raw value (number/string/bool) to send back when updating. */
  laneRawValue: string | number | boolean | null;
  accentColor?: string;
  /** Resolved per-field display values, keyed by logical name. */
  fields: Record<string, { raw: any; formatted: string }>;
  /** True when the current user cannot update this record's swimlane column. */
  readOnly?: boolean;
  /** Numeric value from the sort column, used to order cards within a lane. */
  sortValue?: number;
  /** Lower-cased text used instead of sortValue when sortKind is "text". */
  sortText?: string;
}
