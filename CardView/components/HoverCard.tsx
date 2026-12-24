import * as React from "react";
import { Popover, PopoverSurface } from "@fluentui/react-components";
import { buildDetails, type DatasetLike } from "../services/grouping";
import type { LookupRef } from "../services/types";
import { LookupLink } from "./LookupLink";

const SHOW_DELAY = 400;
// Long enough to move the pointer from the card onto the hover card and click a link.
const HIDE_DELAY = 250;

export interface HoverCardHandle {
  show: (recordId: string, anchor: HTMLElement) => void;
  scheduleHide: () => void;
  hideNow: () => void;
}

export interface HoverCardProps {
  dataset: DatasetLike;
  onOpenLookup: (ref: LookupRef) => void;
}

/** One shared hover card for the whole board, listing every visible column of the view.
 *  It keeps its own state so hovering never re-renders the board. */
export const HoverCard = React.forwardRef<HoverCardHandle, HoverCardProps>(function HoverCard(
  { dataset, onOpenLookup },
  ref,
) {
  const [target, setTarget] = React.useState<{ id: string; anchor: HTMLElement } | null>(null);
  const timer = React.useRef<number | undefined>(undefined);

  const schedule = (next: typeof target, delay: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setTarget(next), delay);
  };
  const cancel = () => window.clearTimeout(timer.current);
  const hideNow = () => {
    cancel();
    setTarget(null);
  };

  React.useEffect(() => cancel, []);
  React.useImperativeHandle(
    ref,
    () => ({
      show: (id, anchor) => schedule({ id, anchor }, SHOW_DELAY),
      scheduleHide: () => schedule(null, HIDE_DELAY),
      hideNow,
    }),
    [],
  );

  if (!target || !dataset.records[target.id]) return null;

  return (
    <Popover
      open
      positioning={{ target: target.anchor, position: "after", align: "top", offset: 6 }}
      unstable_disableAutoFocus
      onOpenChange={(_e, data) => {
        if (!data.open) hideNow();
      }}
    >
      <PopoverSurface
        className="bwd-hovercard"
        aria-label="Record details"
        onMouseEnter={cancel}
        onMouseLeave={() => schedule(null, HIDE_DELAY)}
      >
        <dl className="bwd-hovercard__list">
          {buildDetails(dataset, target.id).map((d) => (
            <div key={d.name} className="bwd-hovercard__row">
              <dt>{d.label}</dt>
              <dd>
                {d.lookup ? (
                  <LookupLink
                    text={d.value}
                    lookup={d.lookup}
                    onOpen={(l) => {
                      hideNow();
                      onOpenLookup(l);
                    }}
                  />
                ) : (
                  d.value || "-"
                )}
              </dd>
            </div>
          ))}
        </dl>
      </PopoverSurface>
    </Popover>
  );
});
