"use client";

import { createReactBlockSpec } from "@blocknote/react";
import { ArtifactWhiteboardPageCard } from "@/modules/artifacts/components/artifact-whiteboard-page-card";
import { parseWhiteboardPageHref, whiteboardPageUrl } from "@/modules/whiteboard/lib/whiteboard-page-link";

/** BlockNote block that renders a whiteboard page card; Markdown round-trip uses promote/demote. */
export const whiteboardPageLinkBlock = createReactBlockSpec(
  {
    type: "whiteboardPageLink",
    propSchema: {
      pageId: { default: "" },
      label: { default: "" }
    },
    content: "none"
  },
  {
    render: (props) => (
      <ArtifactWhiteboardPageCard pageId={props.block.props.pageId} label={props.block.props.label} />
    ),
    toExternalHTML: (props) => (
      <a href={whiteboardPageUrl(props.block.props.pageId)}>
        {props.block.props.label || props.block.props.pageId}
      </a>
    ),
    parse: (element) => {
      if (element.tagName !== "A") {
        return undefined;
      }
      const pageId = parseWhiteboardPageHref(element.getAttribute("href") ?? "");
      if (!pageId) {
        return undefined;
      }
      return { pageId, label: element.textContent ?? "" };
    }
  }
)();
