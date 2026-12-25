import test from "node:test";
import assert from "node:assert/strict";
import { buildCards, buildDetails, groupByLane, parseLookup, pruneSaved, withSaved } from "../CardView/services/grouping.ts";
import { resolveSortKind } from "../CardView/services/sorting.ts";
import type { BoardConfig } from "../CardView/services/types.ts";

const GUID = "11111111-AAAA-4111-8111-111111111111";
const account = { id: { guid: GUID }, etn: "account", name: "Contoso" };

const dataset = (rows: Record<string, unknown>[], columns: { name: string; [k: string]: unknown }[] = []) => ({
  sortedRecordIds: rows.map((_, i) => `r${i}`),
  records: Object.fromEntries(
    rows.map((row, i) => [
      `r${i}`,
      {
        getValue: (c: string) => row[c] ?? null,
        getFormattedValue: (c: string) => (row[c] as { name?: string })?.name ?? (row[c] == null ? null : String(row[c])),
      },
    ]),
  ),
  columns,
});

const config = (over: Partial<BoardConfig>): BoardConfig => ({
  entityName: "task",
  swimlaneColumn: "statuscode",
  swimlaneSourceType: "status",
  swimlanes: [{ value: 1, label: "Open", color: "#cccccc", order: 0 }],
  cardLayout: [{ field: "name", slot: "title" }],
  theme: { accent: "#000000" },
  sortKind: "none",
  cardsCollapsed: true,
  ...over,
});

test("parseLookup reads host lookups and ignores everything else", () => {
  assert.deepEqual(parseLookup(account), { id: GUID.toLowerCase(), entityName: "account" });
  assert.deepEqual(parseLookup([account]), { id: GUID.toLowerCase(), entityName: "account" });
  for (const raw of [null, "text", 5, new Date(), [account, account], []]) assert.equal(parseLookup(raw), null);
});

test("cards land in their status, choice or lookup lane, otherwise in Unmatched", () => {
  const byStatus = groupByLane(buildCards(dataset([{ statuscode: 1 }, { statuscode: 9 }, {}]), config({})), config({}));
  assert.equal(byStatus.get("1")?.length, 1);
  assert.equal(byStatus.get("__unmatched__")?.length, 2);

  const lookup = config({
    swimlaneColumn: "accountid",
    swimlanes: [{ value: GUID.toLowerCase(), label: "Contoso", color: "#cccccc", order: 0 }],
  });
  const byLookup = groupByLane(buildCards(dataset([{ accountid: account }]), lookup), lookup);
  assert.equal(byLookup.get(GUID.toLowerCase())?.length, 1);
});

test("text and date columns order cards, blanks last", () => {
  const order = (kind: "text" | "date", values: unknown[]) => {
    const c = config({ sortColumn: "s", sortKind: kind });
    return groupByLane(buildCards(dataset(values.map((s) => ({ statuscode: 1, s }))), c), c).get("1")?.map((x) => x.id);
  };
  assert.deepEqual(order("text", ["b", null, "A"]), ["r2", "r0", "r1"]);
  assert.deepEqual(order("date", ["2026-03-01", null, "2026-01-01"]), ["r2", "r0", "r1"]);
});

test("the hover card lists visible columns in view order, with lookups", () => {
  const ds = dataset(
    [{ name: "Call", accountid: account }],
    [
      { name: "accountid", displayName: "Account", order: 1 },
      { name: "secret", displayName: "Secret", order: 2, isHidden: true },
      { name: "name", displayName: "Subject", order: 0 },
      { name: "due", displayName: "Due", order: 3 },
    ],
  );
  const details = buildDetails(ds, "r0");
  assert.deepEqual(details.map((d) => [d.label, d.value]), [["Subject", "Call"], ["Account", "Contoso"], ["Due", ""]]);
  assert.equal(details[1].lookup?.entityName, "account");
});

test("only numeric sort columns allow manual ordering", () => {
  const cols = [
    { name: "n", dataType: "Decimal" },
    { name: "d", dataType: "DateAndTime.DateOnly" },
    { name: "t", dataType: "SingleLine.Text" },
  ];
  assert.deepEqual(["n", "d", "t", undefined].map((c) => resolveSortKind(cols, c)), ["number", "date", "text", "none"]);
});

test("saved values replace old data until the host delivers something newer", () => {
  const cols = [{ name: "statuscode", displayName: "Status Reason", order: 0 }];
  const saved = { r0: { statuscode: { was: 1, raw: 6, formatted: "Canceled" } } };
  const old = withSaved(dataset([{ statuscode: 1 }], cols), saved);
  assert.equal(buildCards(old, config({}))[0].laneKey, "6");
  assert.equal(buildDetails(old, "r0")[0].value, "Canceled");

  assert.equal(buildCards(withSaved(dataset([{ statuscode: 2 }], cols), saved), config({}))[0].laneKey, "2");
  assert.deepEqual(pruneSaved(dataset([{ statuscode: 2 }]), saved), {});
  assert.deepEqual(pruneSaved(dataset([]), saved), {});
});
