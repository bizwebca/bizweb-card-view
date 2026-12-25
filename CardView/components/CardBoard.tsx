import * as React from "react";
import { createPortal } from "react-dom";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  pointerWithin,
  rectIntersection,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { Button, Spinner } from "@fluentui/react-components";
import type { IInputs } from "../generated/ManifestTypes";
import type { BoardCard, BoardConfig, LookupRef } from "../services/types";
import { Swimlane, type CardActions } from "./Swimlane";
import { HoverCard, type HoverCardHandle } from "./HoverCard";
import { Credit } from "./Credit";
import { CardVisual } from "./Card";
import type { DataverseService } from "../services/DataverseService";
import { buildCards, groupByLane, pruneSaved, withSaved, type SavedValue, type SavedValues } from "../services/grouping";
import { computeDropUpdates } from "../services/sorting";

// Flip to true for verbose drag/paging diagnostics in the browser console.
const DEBUG = false;
const dbg = (...args: unknown[]): void => {
  if (DEBUG) console.log(...args);
};

export interface CardBoardProps {
  context: ComponentFramework.Context<IInputs>;
  config: BoardConfig;
  dataverse: DataverseService;
  onChange: () => void;
}

/** Prefer pointer-within when the pointer is over a droppable lane,
 *  fall back to rectIntersection otherwise. */
const boardCollision: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  if (pointerCollisions.length > 0) return pointerCollisions;
  return rectIntersection(args);
};

export const CardBoard: React.FC<CardBoardProps> = ({ context, config, dataverse, onChange }) => {
  const dataset = context.parameters.records;

  // Tiny non-blocking error banner - no Fluent Toaster (its wrapper traps pointer
  // events on some hosts and blocks subsequent drags).
  const [errorBanner, setErrorBanner] = React.useState<string | null>(null);
  const errorTimerRef = React.useRef<number | null>(null);
  const showError = React.useCallback((msg: string) => {
    setErrorBanner(msg);
    if (errorTimerRef.current) window.clearTimeout(errorTimerRef.current);
    errorTimerRef.current = window.setTimeout(() => setErrorBanner(null), 4000);
  }, []);

  const requestedPageSize = (context.parameters as any).pageSize?.raw ?? 100;

  // Override the host's page size (usually 4-10 from the subgrid setting) and
  // explicitly trigger a refresh so the new size actually takes effect.
  const appliedPageSizeRef = React.useRef<number>(0);
  React.useEffect(() => {
    const paging = (dataset as any).paging;
    if (!paging) return;
    if (appliedPageSizeRef.current >= requestedPageSize) return;
    const current = paging.pageSize ?? 0;
    if (current >= requestedPageSize) {
      appliedPageSizeRef.current = current;
      return;
    }
    dbg(`[BizWeb Card View] increasing pageSize ${current} → ${requestedPageSize}, refreshing dataset`);
    paging.setPageSize(requestedPageSize);
    appliedPageSizeRef.current = requestedPageSize;
    try {
      (dataset as any).refresh?.();
    } catch (e) {
      console.warn("[BizWeb Card View] dataset.refresh threw", e);
    }
  }, [dataset, requestedPageSize]);

  const paging = (dataset as any).paging;
  const totalCount: number | null = paging?.totalResultCount ?? null;
  const loadedCount = (dataset.sortedRecordIds ?? []).length;
  const hasNextPage = !!paging?.hasNextPage;
  const isLoading = !!(dataset as any).loading;
  const canLoadMore = hasNextPage || (totalCount != null && totalCount > loadedCount);

  // Surface paging state so we can see if hasNextPage / totalResultCount are populated
  // and react properly when Load more is clicked.
  React.useEffect(() => {
    dbg(
      `[BizWeb Card View] paging state - pageSize=${paging?.pageSize} loaded=${loadedCount} total=${totalCount} hasNextPage=${hasNextPage} loading=${isLoading}`,
    );
  }, [paging?.pageSize, loadedCount, totalCount, hasNextPage, isLoading]);

  const [loadingMore, setLoadingMore] = React.useState(false);
  const onLoadMore = React.useCallback(() => {
    const pg = (dataset as any).paging;
    if (!pg) return;
    setLoadingMore(true);
    try {
      if (pg.hasNextPage && typeof pg.loadNextPage === "function") {
        // Preferred: append the next page.
        dbg("[BizWeb Card View] loadNextPage()");
        pg.loadNextPage();
      } else {
        // Fallback: enlarge the page window and refresh.
        const current = pg.pageSize ?? requestedPageSize;
        const next = current + 100;
        dbg(`[BizWeb Card View] enlarging pageSize ${current} → ${next} + refresh`);
        pg.setPageSize(next);
        appliedPageSizeRef.current = next;
        (dataset as any).refresh?.();
      }
    } catch (e) {
      console.warn("[BizWeb Card View] load more failed", e);
    } finally {
      setTimeout(() => setLoadingMore(false), 2000);
    }
  }, [dataset, requestedPageSize]);

  const canReorder = config.sortKind === "number";
  const [expandAll, setExpandAll] = React.useState({ open: !config.cardsCollapsed });
  const hasExpandableCards = config.cardLayout.filter((f) => f.slot === "subtitle").length > 1;

  // The host does not re-read a record after we save it, so remember what we saved.
  const [saved, setSaved] = React.useState<SavedValues>({});
  React.useEffect(() => setSaved((s) => (Object.keys(s).length > 0 ? pruneSaved(dataset, s) : s)), [dataset]);
  const current = React.useMemo(() => withSaved(dataset, saved), [dataset, saved]);
  const baseCards = React.useMemo(() => buildCards(current, config), [current, config]);

  // Optimistic moves: card.id → { laneKey, sortValue? } override.
  interface OptimisticEntry { laneKey: string; sortValue?: number }
  const [optimistic, setOptimistic] = React.useState<Record<string, OptimisticEntry>>({});
  const cards = React.useMemo(
    () =>
      baseCards.map((c) => {
        const o = optimistic[c.id];
        if (!o) return c;
        return { ...c, laneKey: o.laneKey, sortValue: o.sortValue ?? c.sortValue };
      }),
    [baseCards, optimistic],
  );

  const cardsByLane = React.useMemo(() => groupByLane(cards, config), [cards, config]);

  // The dialog can stay open across many updateView calls, so read the latest dataset when it closes.
  const datasetRef = React.useRef(dataset);
  datasetRef.current = dataset;
  const hoverRef = React.useRef<HoverCardHandle>(null);

  const [activeId, setActiveId] = React.useState<string | null>(null);

  const actions: CardActions = {
    openDialog: (card) => {
      hoverRef.current?.hideNow();
      void dataverse.openRecordDialog(card.entityName, card.id).then((closed) => {
        if (!closed) return null;
        // The record may have been edited in the dialog, so stop overriding it locally.
        setOptimistic(({ [card.id]: _edited, ...rest }) => rest);
        setSaved(({ [card.id]: _edited, ...rest }) => rest);
        datasetRef.current.refresh();
        return null;
      });
    },
    openForm: (card) => dataverse.openRecord(card.entityName, card.id),
    openLookup: (ref: LookupRef) => dataverse.openRecord(ref.entityName, ref.id),
    hoverStart: (card, anchor) => {
      if (activeId === null) hoverRef.current?.show(card.id, anchor);
    },
    hoverEnd: () => hoverRef.current?.scheduleHide(),
  };
  const [overLane, setOverLane] = React.useState<string | null>(null);

  const [setupWarning, setSetupWarning] = React.useState<string | null>(null);
  React.useEffect(() => {
    const cols = (dataset as any).columns ?? [];
    const colNames: string[] = cols.map((c: any) => c.name);
    const missing: string[] = [];
    if (!colNames.includes(config.swimlaneColumn)) missing.push(config.swimlaneColumn);
    if (config.sortColumn && !colNames.includes(config.sortColumn)) missing.push(config.sortColumn);

    const parts: string[] = [];
    if (missing.length > 0) {
      parts.push(
        `View is missing column(s): ${missing.join(", ")}. Add them to the view's column list ` +
          `(and sort the view by ${config.sortColumn ?? "the swimlane column"} ascending) for ` +
          `lanes and manual order to work correctly.`,
      );
    }
    // Honest limitation: BPF stage moves are not yet persisted as real stage transitions.
    if (config.swimlaneSourceType === "bpfstage") {
      parts.push(
        "Business Process Flow stages are read-only in this version - cards aren't draggable on a BPF-stage board.",
      );
    }

    if (parts.length > 0) {
      const msg = parts.join(" ");
      console.warn("[BizWeb Card View] " + msg);
      setSetupWarning(msg);
    } else {
      setSetupWarning(null);
    }
  }, [dataset, config.swimlaneColumn, config.sortColumn, config.swimlaneSourceType]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    // sortableKeyboardCoordinates → arrow keys move card-by-card (proper a11y reorder)
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  /** Remember where each active drag originated so a dropped-outside-any-lane
   *  release can roll the optimistic state back to the source lane. */
  const dragOriginRef = React.useRef<{ id: string; laneKey: string } | null>(null);

  const onDragStart = (e: DragStartEvent) => {
    const id = String(e.active.id);
    setActiveId(id);
    hoverRef.current?.hideNow();
    document.body.classList.add("bwd-board-dragging");
    const card = cards.find((c) => c.id === id);
    if (card) dragOriginRef.current = { id: card.id, laneKey: card.laneKey };
    dbg(
      `[BizWeb Card View] dragstart id=${id} fromLane=${card?.laneKey ?? "?"} title="${card?.title ?? ""}"`,
    );
  };

  const onDragOver = (e: DragOverEvent) => {
    const over = e.over;
    if (!over) {
      setOverLane(null);
      return;
    }
    const overData = over.data.current as any;
    let newOverLane: string | null = null;
    if (overData?.lane?.value != null) newOverLane = String(overData.lane.value);
    else if (overData?.laneKey != null) newOverLane = String(overData.laneKey);

    setOverLane(newOverLane);

    // Cross-lane placeholder: optimistically move the active card into the target
    // lane while the user is still dragging, so that lane's SortableContext renders
    // it as one of its items and the strategy shows the placeholder at the pointer
    // position. We only update when the lane actually changes - onDragOver fires
    // many times per second.
    if (newOverLane) {
      const activeId = String(e.active.id);
      const active = cards.find((c) => c.id === activeId);
      if (active && active.laneKey !== newOverLane) {
        setOptimistic((s) => {
          const existing = s[activeId];
          if (existing?.laneKey === newOverLane) return s;
          return {
            ...s,
            [activeId]: { laneKey: newOverLane, sortValue: existing?.sortValue },
          };
        });
      }
    }
  };

  const onDragEnd = async (e: DragEndEvent) => {
    document.body.classList.remove("bwd-board-dragging");
    const cardId = String(e.active.id);
    const overData = e.over?.data.current as any;
    const overId = e.over?.id != null ? String(e.over.id) : null;

    // Target lane: explicit `lane` data (lane-drop) wins, else infer from card-drop's laneKey,
    // else fall back to the lane recorded during onDragOver.
    const targetLaneKey =
      overData?.lane?.value != null
        ? String(overData.lane.value)
        : overData?.laneKey != null
          ? String(overData.laneKey)
          : overLane ?? null;

    setActiveId(null);
    setOverLane(null);

    const card = cards.find((c) => c.id === cardId);
    if (!card) {
      console.warn(`[BizWeb Card View] dragend: no card found for id ${cardId}`);
      return;
    }
    if (!targetLaneKey) {
      dbg("[BizWeb Card View] dragend: dropped outside any lane - rolling back");
      // Cancel the optimistic lane change we may have set in onDragOver.
      const origin = dragOriginRef.current;
      if (origin && origin.id === cardId) {
        setOptimistic((s) => {
          const copy = { ...s };
          delete copy[cardId];
          return copy;
        });
      }
      return;
    }

    const lane = config.swimlanes.find((l) => String(l.value) === targetLaneKey);
    if (!lane) {
      console.warn(`[BizWeb Card View] dragend: target lane "${targetLaneKey}" not in config`);
      return;
    }

    // Full target lane (may include the active card if same-lane or after dragOver
    // moved it there).
    const targetLaneFull = cardsByLane.get(targetLaneKey) ?? [];
    const targetLaneCards = targetLaneFull.filter((c) => c.id !== cardId);

    // Use the over item's SortableContext index. Dropping ON a card always inserts
    // BEFORE that card (the over card slides down). This matches the visual
    // placeholder @dnd-kit's sortable strategy renders, removes the top-half /
    // bottom-half ambiguity, and matches how Trello/Linear/Jira behave.
    // For drops at the very end, the user drops on the empty space below the last
    // card → e.over is the lane (no sortable.index) → targetIndex = lane length.
    let targetIndex = targetLaneFull.length;
    const sortableInfo = (e.over?.data.current as any)?.sortable;
    if (sortableInfo && typeof sortableInfo.index === "number") {
      targetIndex = sortableInfo.index;
    } else if (overData?.type === "card" && overId) {
      // Defensive fallback if sortable data is missing.
      const idx = targetLaneFull.findIndex((c) => c.id === overId);
      if (idx >= 0) targetIndex = idx;
    }
    dbg(`[BizWeb Card View] drop → targetIndex=${targetIndex} (lane length=${targetLaneFull.length})`);

    // Without a numeric sort column, only lane-changes are persisted (no manual reorder).
    // Detect no-op against the ORIGINAL lane (not the optimistic-applied one).
    const origin = dragOriginRef.current;
    if (!canReorder) {
      if (origin && origin.id === cardId && origin.laneKey === targetLaneKey) {
        dbg("[BizWeb Card View] dragend: same lane, no manual order - no-op");
        // roll back the dragOver-induced optimistic lane change if any
        setOptimistic((s) => {
          const copy = { ...s };
          delete copy[cardId];
          return copy;
        });
        return;
      }
    }

    // Decide record updates via the pure (unit-tested) sorting logic.
    let updates: { id: string; sortValue?: number; isMover: boolean }[];
    if (canReorder) {
      const result = computeDropUpdates(targetLaneCards, targetIndex, card.id);
      dbg(`[BizWeb Card View] drop mode=${result.mode}, ${result.updates.length} update(s)`);
      updates = result.updates;
    } else {
      updates = [{ id: card.id, isMover: true }];
    }

    dbg(
      `[BizWeb Card View] moving "${card.title}" → lane=${lane.label} idx=${targetIndex}; ` +
        `renumbering ${updates.length} card(s)`,
    );

    // Apply optimistic for every renumbered card.
    const applied: Record<string, OptimisticEntry> = {};
    setOptimistic((s) => {
      const next = { ...s };
      updates.forEach((u) => {
        const existingLane =
          u.isMover
            ? String(lane.value)
            : next[u.id]?.laneKey ?? cards.find((c) => c.id === u.id)?.laneKey ?? targetLaneKey;
        next[u.id] = applied[u.id] = { laneKey: existingLane, sortValue: u.sortValue };
      });
      return next;
    });
    // Leaves an override alone if a newer drag of the same card replaced it.
    const clearApplied = (ids: string[]) =>
      setOptimistic((s) => {
        const copy = { ...s };
        ids.forEach((id) => {
          if (copy[id] === applied[id]) delete copy[id];
        });
        return copy;
      });
    const markSaved = (u: { id: string; sortValue?: number; isMover: boolean }) => {
      const rec = datasetRef.current.records[u.id];
      if (rec) {
        const cols: Record<string, SavedValue> = {};
        const add = (col: string, raw: any, formatted: string | null) => {
          // Some hosts throw when asked for a column the view does not have.
          if (!datasetRef.current.columns.some((c) => c.name === col)) return;
          cols[col] = { was: rec.getValue(col), raw, formatted };
        };
        if (u.isMover) {
          const old = card.laneRawValue as any;
          const raw =
            config.swimlaneSourceType === "lookup"
              ? { id: { guid: lane.value }, etn: (Array.isArray(old) ? old[0] : old)?.etn, name: lane.label }
              : lane.value;
          add(config.swimlaneColumn, raw, lane.label);
          // The new status label is not known here, so show it blank instead of out of date.
          if (config.swimlaneColumn === "statuscode") add("statecode", null, null);
          if (cols.statecode && Number(cols.statecode.was) === lane.state) {
            cols.statecode.raw = cols.statecode.was;
            cols.statecode.formatted = rec.getFormattedValue("statecode");
          }
        }
        if (canReorder && config.sortColumn && typeof u.sortValue === "number") {
          add(config.sortColumn, u.sortValue, String(u.sortValue));
        }
        setSaved((s) => ({ ...s, [u.id]: { ...s[u.id], ...cols } }));
      }
      clearApplied([u.id]);
    };

    try {
      await Promise.all(
        updates.map(async (u) => {
          const payload: Record<string, any> = {};
          if (u.isMover) {
            // Lane change for the dragged card.
            if (config.swimlaneSourceType === "lookup") {
              // delegate to moveCard so it handles @odata.bind
              await dataverse.moveCard(
                config.entityName,
                u.id,
                config.swimlaneColumn,
                lane.value,
                config.swimlaneSourceType,
                canReorder ? config.sortColumn : undefined,
                u.sortValue,
              );
              markSaved(u);
              return;
            }
            payload[config.swimlaneColumn] = lane.value;
            // A status reason is only valid together with its own status.
            if (config.swimlaneColumn === "statuscode" && lane.state !== undefined) {
              payload.statecode = lane.state;
            }
          }
          if (canReorder && config.sortColumn && typeof u.sortValue === "number") {
            payload[config.sortColumn] = u.sortValue;
          }
          await dataverse.updateRecord(config.entityName, u.id, payload);
          markSaved(u);
        }),
      );
      dbg(`[BizWeb Card View] backend update OK for ${card.id}`);
      onChange();
      // No explicit dataset.refresh - it races with subsequent drags and can drop pages
      // added by "Load more". `saved` covers the gap until Dynamics re-fetches on its own.
    } catch (err) {
      console.error("[BizWeb Card View] move failed", err);
      clearApplied(updates.map((u) => u.id));
      showError(`Move failed: ${String((err as Error)?.message ?? err)}`);
    }
  };

  // Drop optimistic overrides only when the real dataset CONFIRMS them.
  // We deliberately do NOT drop overrides for records that are missing from baseCards -
  // a dataset can briefly miss records mid-refresh and we'd then "lose" a card the user
  // just moved.
  React.useEffect(() => {
    if (Object.keys(optimistic).length === 0) return;
    const cleaned: Record<string, OptimisticEntry> = {};
    Object.entries(optimistic).forEach(([id, entry]) => {
      const real = baseCards.find((c) => c.id === id);
      // Drop override when real data matches both lane and (if applicable) sort.
      if (real && real.laneKey === entry.laneKey) {
        if (entry.sortValue == null || real.sortValue === entry.sortValue) {
          dbg(`[BizWeb Card View] optimistic cleanup: confirmed ${id} → ${entry.laneKey}`);
          return;
        }
      }
      cleaned[id] = entry;
    });
    if (JSON.stringify(cleaned) !== JSON.stringify(optimistic)) setOptimistic(cleaned);
  }, [baseCards]);

  const activeCard = activeId ? cards.find((c) => c.id === activeId) ?? null : null;

  const footerText =
    totalCount != null && totalCount > loadedCount
      ? `Showing ${loadedCount} of ${totalCount}`
      : `${loadedCount} ${loadedCount === 1 ? "item" : "items"}`;

  return React.createElement(
    "div",
    { className: `bwd-board bwd-board--${config.theme.density ?? "comfortable"}` },
    hasExpandableCards &&
      React.createElement(
        "div",
        { className: "bwd-board__toolbar" },
        React.createElement(
          Button,
          {
            appearance: "secondary",
            className: "bwd-board__expandall",
            onClick: () => setExpandAll({ open: !expandAll.open }),
          },
          expandAll.open ? "Collapse all" : "Expand all",
        ),
      ),
    setupWarning &&
      React.createElement(
        "div",
        { className: "bwd-board__warn-banner", role: "status" },
        "⚠ ",
        setupWarning,
      ),
    errorBanner &&
      React.createElement(
        "div",
        { className: "bwd-board__error-banner", role: "alert" },
        errorBanner,
      ),
    React.createElement(
      DndContext,
      {
        sensors,
        collisionDetection: boardCollision,
        autoScroll: false,
        onDragStart,
        onDragOver,
        onDragEnd,
      },
      React.createElement(
        "div",
        { className: "bwd-board__lanes" },
        ...config.swimlanes.map((lane) =>
          React.createElement(Swimlane, {
            key: String(lane.value),
            lane,
            cards: cardsByLane.get(String(lane.value)) ?? [],
            layout: config.cardLayout,
            theme: config.theme,
            isDropTarget: overLane === String(lane.value),
            isAnyDragActive: activeId !== null,
            activeCardId: activeId,
            enableSort: canReorder,
            actions,
            expandAll,
          }),
        ),
        (cardsByLane.get("__unmatched__")?.length ?? 0) > 0 &&
          React.createElement(Swimlane, {
            key: "__unmatched__",
            lane: {
              value: "__unmatched__",
              label: "Unmatched",
              color: "#9ca3af",
              order: 9999,
              description: "Cards whose swimlane value is null or not in the configured set.",
            },
            cards: cardsByLane.get("__unmatched__") ?? [],
            layout: config.cardLayout,
            theme: config.theme,
            isDropTarget: false,
            isAnyDragActive: activeId !== null,
            activeCardId: activeId,
            enableSort: canReorder,
            actions,
            expandAll,
          }),
      ),
      // Footer: counts + Load more
      React.createElement(
        "div",
        { className: "bwd-board__footer" },
        React.createElement("span", { className: "bwd-board__count" }, footerText),
        isLoading && React.createElement(Spinner, { size: "extra-tiny", label: "Loading…" }),
        canLoadMore &&
          React.createElement(
            Button,
            {
              size: "small",
              appearance: "secondary",
              disabled: loadingMore || isLoading,
              onClick: onLoadMore,
            },
            loadingMore
              ? "Loading…"
              : totalCount != null
                ? `Load more (${Math.max(0, totalCount - loadedCount)} hidden)`
                : "Load more",
          ),
      ),
      // The host (Dynamics) has transformed ancestors above the board container,
      // which means `position: fixed` on a DragOverlay rendered inside the board
      // gets clipped by those ancestors' overflow. We portal it to document.body
      // so it lives OUTSIDE every transformed ancestor.
      // dropAnimation null because the snap target rect can also fall inside a
      // clipped container, producing the "card disappears" effect on drop.
      createPortal(
        React.createElement(
          DragOverlay,
          {
            dropAnimation: null,
            zIndex: 100000,
          },
          activeCard
            ? React.createElement(CardVisual, {
                card: activeCard,
                layout: config.cardLayout,
                theme: config.theme,
                expandAll,
                asOverlay: true,
              })
            : null,
        ),
        document.body,
      ),
    ),
    React.createElement(HoverCard, { ref: hoverRef, dataset: current, onOpenLookup: actions.openLookup }),
    React.createElement(Credit),
  );
};

