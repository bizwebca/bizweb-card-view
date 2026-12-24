import * as React from "react";
import { Link } from "@fluentui/react-components";
import type { LookupRef } from "../services/types";

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

/** Link to a related record. Swallows its events so the card underneath neither drags nor opens. */
export const LookupLink: React.FC<{
  text: string;
  lookup: LookupRef;
  onOpen: (ref: LookupRef) => void;
}> = ({ text, lookup, onOpen }) =>
  React.createElement(
    Link,
    {
      as: "button",
      className: "bwd-lookup",
      onPointerDown: stop,
      onKeyDown: stop,
      onDoubleClick: stop,
      onClick: (e: React.MouseEvent) => {
        e.stopPropagation();
        onOpen(lookup);
      },
    },
    text || "(unnamed)",
  );
