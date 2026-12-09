import { useEffect } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $createParagraphNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $nodesOfType,
  COMMAND_PRIORITY_EDITOR,
  type LexicalNode,
} from 'lexical';
import { $createCalloutNode, INSERT_CALLOUT_COMMAND } from '../nodes/CalloutNode';
import { $createPageBreakNode, INSERT_PAGE_BREAK_COMMAND } from '../nodes/PageBreakNode';
import { $createImageNode, INSERT_IMAGE_COMMAND } from '../nodes/ImageNode';
import {
  BookmarkNode,
  $createBookmarkNode,
  INSERT_BOOKMARK_COMMAND,
  REMOVE_BOOKMARK_COMMAND,
} from '../nodes/BookmarkNode';
import {
  FootnoteRefNode,
  $createFootnoteRefNode,
  INSERT_FOOTNOTE_COMMAND,
} from '../nodes/FootnoteRefNode';
import {
  $createTableOfContentsNode,
  INSERT_TOC_COMMAND,
} from '../nodes/TableOfContentsNode';

function insertTopLevelBlock(node: LexicalNode): void {
  const selection = $getSelection();
  if ($isRangeSelection(selection)) {
    const top = selection.anchor.getNode().getTopLevelElement();
    if (top && top.isAttached()) {
      top.insertAfter(node);
      return;
    }
  }
  $getRoot().append(node);
}

function insertInlineAtCursor(node: LexicalNode): void {
  const selection = $getSelection();
  if ($isRangeSelection(selection)) {
    selection.insertNodes([node]);
    return;
  }
  const root = $getRoot();
  const last = root.getLastChild();
  if (last && 'append' in last && typeof (last as any).append === 'function') {
    (last as any).append(node);
  } else {
    const p = $createParagraphNode();
    p.append(node);
    root.append(p);
  }
}

export const RichBlocksCommandPlugin = (): null => {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    const unregCallout = editor.registerCommand(
      INSERT_CALLOUT_COMMAND,
      (calloutType) => {
        editor.update(() => {
          const callout = $createCalloutNode(calloutType || 'note');
          const p = $createParagraphNode();
          callout.append(p);
          insertTopLevelBlock(callout);
          p.select();
        });
        return true;
      },
      COMMAND_PRIORITY_EDITOR,
    );

    const unregPageBreak = editor.registerCommand(
      INSERT_PAGE_BREAK_COMMAND,
      () => {
        editor.update(() => {
          const pb = $createPageBreakNode();
          insertTopLevelBlock(pb);
          const trailing = $createParagraphNode();
          pb.insertAfter(trailing);
          trailing.select();
        });
        return true;
      },
      COMMAND_PRIORITY_EDITOR,
    );

    const unregImage = editor.registerCommand(
      INSERT_IMAGE_COMMAND,
      (payload) => {
        editor.update(() => {
          const img = $createImageNode(payload);
          insertTopLevelBlock(img);
          const trailing = $createParagraphNode();
          img.insertAfter(trailing);
          trailing.select();
        });
        return true;
      },
      COMMAND_PRIORITY_EDITOR,
    );

    const unregBookmark = editor.registerCommand(
      INSERT_BOOKMARK_COMMAND,
      (payload) => {
        editor.update(() => {
          const bm = $createBookmarkNode(payload);
          insertInlineAtCursor(bm);
        });
        return true;
      },
      COMMAND_PRIORITY_EDITOR,
    );

    const unregRemoveBookmark = editor.registerCommand(
      REMOVE_BOOKMARK_COMMAND,
      (bookmarkId) => {
        editor.update(() => {
          for (const bm of $nodesOfType(BookmarkNode)) {
            if (bm.getBookmarkId() === bookmarkId) {
              bm.remove();
            }
          }
        });
        return true;
      },
      COMMAND_PRIORITY_EDITOR,
    );

    const unregFootnote = editor.registerCommand(
      INSERT_FOOTNOTE_COMMAND,
      (payload) => {
        editor.update(() => {
          const existingIds = new Set(
            $nodesOfType(FootnoteRefNode).map((n) => n.getFootnoteId()),
          );
          let nextId = payload?.id;
          if (!nextId) {
            let num = existingIds.size + 1;
            while (existingIds.has(String(num))) num++;
            nextId = String(num);
          }
          const fn = $createFootnoteRefNode({
            id: nextId,
            content: payload?.content || '',
          });
          insertInlineAtCursor(fn);
        });
        return true;
      },
      COMMAND_PRIORITY_EDITOR,
    );

    const unregToc = editor.registerCommand(
      INSERT_TOC_COMMAND,
      (maxDepth) => {
        editor.update(() => {
          const toc = $createTableOfContentsNode(maxDepth ?? 6);
          const first = $getRoot().getFirstChild();
          const selection = $getSelection();
          if ($isRangeSelection(selection)) {
            insertTopLevelBlock(toc);
          } else if (first) {
            first.insertBefore(toc);
          } else {
            $getRoot().append(toc);
          }
        });
        return true;
      },
      COMMAND_PRIORITY_EDITOR,
    );

    return () => {
      unregCallout();
      unregPageBreak();
      unregImage();
      unregBookmark();
      unregRemoveBookmark();
      unregFootnote();
      unregToc();
    };
  }, [editor]);

  return null;
};
