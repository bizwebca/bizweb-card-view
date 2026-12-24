import * as React from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Avatar, Badge, mergeClasses } from "@fluentui/react-components";
import type { BoardCard, CardFieldDef, ThemeDef } from "../services/types";
import { parseLookup } from "../services/grouping";
import type { CardActions } from "./Swimlane";
import { LookupLink } from "./LookupLink";
import { rgba } from "./theme";

// A single click waits this long so a double-click can open the full form instead.
const DOUBLE_CLICK_MS = 250;
const DRAG_TOLERANCE_PX = 6;

export interface CardProps {
  card: BoardCard;
  layout: CardFieldDef[];
  theme: ThemeDef;
  actions: CardActions;
  expandAll: { open: boolean };
}

const slot = (layout: CardFieldDef[], s: CardFieldDef["slot"]) => layout.find((f) => f.slot === s);

/** Pure visual representation of a card. Used both inside a lane (wrapped by Card)
 *  and inside the DragOverlay (rendered directly). Has no DnD hooks. */
export const CardVisual: React.FC<{
  card: BoardCard;
  layout: CardFieldDef[];
  theme: ThemeDef;
  asOverlay?: boolean;
  expandAll: { open: boolean };
  /** Omitted for the drag overlay, which is not interactive. */
  actions?: CardActions;
}> = ({ card, layout, theme, asOverlay, expandAll, actions }) => {
  const titleField = slot(layout, "title");
  const accentField = slot(layout, "accent");

  const accent =
    (card.accentColor && card.accentColor !== "" ? card.accentColor : null) ??
    (accentField ? String(card.fields[accentField.field]?.raw ?? "") : "") ??
    theme.accent;

  const title =
    card.title ||
    (titleField && titleField.field !== "_primary_"
      ? card.fields[titleField.field]?.formatted
      : "(untitled)");
  const subtitles = layout
    .filter((f) => f.slot === "subtitle" && card.fields[f.field]?.formatted)
    .map((f) => ({ field: f.field, ...card.fields[f.field] }));

  const [open, setOpen] = React.useState(expandAll.open);
  React.useEffect(() => setOpen(expandAll.open), [expandAll]);
  const shownSubtitles = open ? subtitles : subtitles.slice(0, 1);

  const pressRef = React.useRef<{ x: number; y: number } | null>(null);
  const clickTimerRef = React.useRef<number | undefined>(undefined);
  const onClick = (e: React.MouseEvent) => {
    const press = pressRef.current;
    pressRef.current = null;
    const dragged =
      press &&
      (Math.abs(e.clientX - press.x) > DRAG_TOLERANCE_PX || Math.abs(e.clientY - press.y) > DRAG_TOLERANCE_PX);
    if (dragged) return;
    window.clearTimeout(clickTimerRef.current);
    clickTimerRef.current = window.setTimeout(() => actions?.openDialog(card), DOUBLE_CLICK_MS);
  };
  const onDoubleClick = () => {
    window.clearTimeout(clickTimerRef.current);
    actions?.openForm(card);
  };

  const bodyFields = layout.filter((f) => f.slot === "body");
  const footerFields = layout.filter((f) => f.slot === "footer");

  return React.createElement(
    "div",
    {
      onPointerDown: (e: React.PointerEvent) => {
        pressRef.current = { x: e.clientX, y: e.clientY };
      },
      onClick,
      onDoubleClick,
      className: mergeClasses(
        "bwd-card",
        card.readOnly && "bwd-card--readonly",
        asOverlay && "bwd-card--overlay",
      ),
    },
    React.createElement("div", {
      className: "bwd-card__accent",
      style: {
        background: accent || theme.accent,
        boxShadow: `0 0 12px ${rgba(accent || theme.accent, 0.5)}`,
      },
    }),
    React.createElement(
      "div",
      { className: "bwd-card__body" },
      React.createElement(
        "div",
        { className: "bwd-card__titlerow" },
        React.createElement(
          "div",
          {
            className: "bwd-card__title bwd-card__title--action",
            role: "button",
            tabIndex: 0,
            onKeyDown: (e: React.KeyboardEvent) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.stopPropagation();
              e.preventDefault();
              actions?.openDialog(card);
            },
          },
          title,
        ),
        subtitles.length > 1 &&
          React.createElement(
            "button",
            {
              type: "button",
              className: "bwd-card__toggle",
              "aria-expanded": open,
              "aria-label": open ? "Collapse card" : "Expand card",
              onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
              onKeyDown: (e: React.KeyboardEvent) => e.stopPropagation(),
              onDoubleClick: (e: React.MouseEvent) => e.stopPropagation(),
              onClick: (e: React.MouseEvent) => {
                e.stopPropagation();
                setOpen(!open);
              },
            },
            React.createElement("span", { "aria-hidden": true }, open ? "\u2303" : "\u2304"),
          ),
      ),
      shownSubtitles.length > 0 &&
        React.createElement(
          "div",
          { className: "bwd-card__subtitles" },
          shownSubtitles.map((s) => {
            const lookup = parseLookup(s.raw);
            return React.createElement(
              "div",
              { key: s.field, className: "bwd-card__subtitle" },
              lookup && actions
                ? React.createElement(LookupLink, { text: s.formatted, lookup, onOpen: actions.openLookup })
                : s.formatted,
            );
          }),
        ),
      bodyFields.length > 0 &&
        React.createElement(
          "div",
          { className: "bwd-card__fields" },
          bodyFields.map((f) =>
            React.createElement(
              "div",
              { key: f.field, className: "bwd-card__field" },
              f.label && React.createElement("span", { className: "bwd-card__field-label" }, f.label),
              React.createElement(
                "span",
                { className: "bwd-card__field-value" },
                card.fields[f.field]?.formatted ?? "",
              ),
            ),
          ),
        ),
      footerFields.length > 0 &&
        React.createElement(
          "div",
          { className: "bwd-card__footer" },
          footerFields.map((f) => renderFooterField(f, card)),
        ),
    ),
    card.readOnly &&
      React.createElement(
        "div",
        { className: "bwd-card__lock", title: "Read-only" },
        "🔒",
      ),
  );
};

function renderFooterField(f: CardFieldDef, card: BoardCard): React.ReactElement {
  const v = card.fields[f.field];
  if (!v) return React.createElement("span", { key: f.field });
  if (f.format === "user") {
    return React.createElement(Avatar, { key: f.field, name: v.formatted, size: 24 });
  }
  if (f.format === "tag") {
    return React.createElement(
      Badge,
      { key: f.field, appearance: "tint", color: "informative" },
      v.formatted,
    );
  }
  return React.createElement("span", { key: f.field, className: "bwd-card__chip" }, v.formatted);
}

/** Card that lives inside a lane. Uses useDraggable. When a DragOverlay is mounted
 *  for the active id, useDraggable returns transform=null for the active item, so
 *  the in-lane card stays put while the overlay clone floats. */
export const Card: React.FC<CardProps> = ({ card, layout, theme, actions, expandAll }) => {
  // useSortable enables within-lane reordering visualisation: cards shift to make
  // room for the active card. DragOverlay handles the cross-lane floating clone.
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: card.id,
    disabled: card.readOnly,
    data: { laneKey: card.laneKey, type: "card" },
  });

  const outerStyle: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.35 : 1,
    cursor: card.readOnly ? "not-allowed" : "grab",
    touchAction: "none",
    position: "relative",
  };

  return React.createElement(
    "div",
    {
      ref: setNodeRef,
      ...attributes,
      ...listeners,
      style: outerStyle,
      className: "bwd-card-wrap",
      "data-bwd-card-id": card.id,
      onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
        // Touch has no hover: a tap opens the record straight away.
        if (e.pointerType === "mouse") actions.hoverStart(card, e.currentTarget);
      },
      onPointerLeave: actions.hoverEnd,
    },
    React.createElement(CardVisual, { card, layout, theme, actions, expandAll }),
  );
};
