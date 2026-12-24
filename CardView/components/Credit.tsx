import * as React from "react";
import { Link } from "@fluentui/react-components";

export const Credit: React.FC = () =>
  React.createElement(
    "div",
    { className: "bwd-board__credit" },
    React.createElement(
      Link,
      { href: "https://www.bizweb.ca", target: "_blank", rel: "noopener noreferrer" },
      "bizweb.ca",
    ),
    React.createElement("span", { "aria-hidden": true }, "|"),
    React.createElement("span", null, "Developed by Hassan Kazemi"),
  );
