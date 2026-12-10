import { BlockNoteEditor, BlockNoteSchema, defaultBlockSpecs, defaultStyleSpecs } from "@blocknote/core";
import { whiteboardPageLinkBlock } from "@/modules/artifacts/components/artifact-whiteboard-page-block";
import {
  demoteWhiteboardPageLinks,
  promoteWhiteboardPageLinks,
  type MarkdownIoBlock
} from "@/modules/artifacts/lib/artifact-whiteboard-blocks";

/** Blocks Markdown can hold: no images, files, audio, video or toggle lists; plus whiteboard page cards. */
const { paragraph, heading, quote, codeBlock, bulletListItem, numberedListItem, checkListItem, table } =
  defaultBlockSpecs;

/** Styles Markdown can hold: no text or background colour, no underline. */
const { bold, italic, strike, code } = defaultStyleSpecs;

export const artifactSchema = BlockNoteSchema.create({
  blockSpecs: {
    paragraph,
    heading,
    quote,
    codeBlock,
    bulletListItem,
    numberedListItem,
    checkListItem,
    table,
    whiteboardPageLink: whiteboardPageLinkBlock
  },
  styleSpecs: { bold, italic, strike, code }
});

export type ArtifactEditor = BlockNoteEditor<
  typeof artifactSchema.blockSchema,
  typeof artifactSchema.inlineContentSchema,
  typeof artifactSchema.styleSchema
>;

/** A view-less editor that only converts between Markdown and blocks. */
export function createArtifactMarkdownConverter(): ArtifactEditor {
  return BlockNoteEditor.create({ schema: artifactSchema });
}

/** Replaces the document of `editor` with `markdown`. */
export function loadMarkdown(editor: ArtifactEditor, markdown: string): void {
  const parsed = editor.tryParseMarkdownToBlocks(markdown) as MarkdownIoBlock[];
  const blocks = promoteWhiteboardPageLinks(parsed);
  editor.replaceBlocks(editor.document, blocks as never);
}

export function exportMarkdown(editor: ArtifactEditor): string {
  const demoted = demoteWhiteboardPageLinks(editor.document as MarkdownIoBlock[]);
  return editor.blocksToMarkdownLossy(demoted as never);
}

/**
 * True when `next` is what the editor already showed: a load makes BlockNote normalise the document
 * (an empty tab becomes "\n"), and that is not an edit.
 */
export function isSameMarkdown(next: string, previous: string | null): boolean {
  return previous !== null && next.trimEnd() === previous.trimEnd();
}
