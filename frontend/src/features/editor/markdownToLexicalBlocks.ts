import {
  $createParagraphNode,
  $createTextNode,
} from 'lexical';
import type { LexicalEditor, LexicalNode, TextNode, ElementNode } from 'lexical';
import { HeadingNode, QuoteNode, $createHeadingNode, $createQuoteNode } from '@lexical/rich-text';
import type { HeadingTagType } from '@lexical/rich-text';
import { ListNode, ListItemNode, $createListNode, $createListItemNode } from '@lexical/list';
import { CodeNode, $createCodeNode } from '@lexical/code';
import { LinkNode, $createLinkNode } from '@lexical/link';
import {
  HorizontalRuleNode,
  $createHorizontalRuleNode,
} from '@lexical/react/LexicalHorizontalRuleNode';
import {
  TableNode,
  TableRowNode,
  TableCellNode,
  $createTableNode,
  $createTableRowNode,
  $createTableCellNode,
  TableCellHeaderStates,
} from '@lexical/table';
import { lexer } from 'marked';
import type { Token, Tokens } from 'marked';
import { CalloutNode, $createCalloutNode } from '../../components/editor/nodes/CalloutNode';
import { PageBreakNode, $createPageBreakNode } from '../../components/editor/nodes/PageBreakNode';
import { ImageNode, $createImageNode } from '../../components/editor/nodes/ImageNode';
import { BookmarkNode, $createBookmarkNode } from '../../components/editor/nodes/BookmarkNode';
import { FootnoteRefNode, $createFootnoteRefNode } from '../../components/editor/nodes/FootnoteRefNode';
import { TableOfContentsNode, $createTableOfContentsNode } from '../../components/editor/nodes/TableOfContentsNode';
import type { CalloutType } from '../formats/CanonicalDocument';

export type InlineFormat =
  | 'bold'
  | 'italic'
  | 'code'
  | 'strikethrough'
  | 'underline'
  | 'subscript'
  | 'superscript'
  | 'highlight';

export interface RichBlockCapabilities {
  richBlocks: boolean;
  links: boolean;
  hr: boolean;
  tables: boolean;
  callouts: boolean;
  pageBreaks: boolean;
  images: boolean;
  bookmarks: boolean;
  footnotes: boolean;
  toc: boolean;
}

export function getEditorBlockCapabilities(editor?: LexicalEditor | null): RichBlockCapabilities {
  const has = (nodes: Parameters<LexicalEditor['hasNodes']>[0]) =>
    Boolean(editor && typeof editor.hasNodes === 'function' && editor.hasNodes(nodes));
  return {
    richBlocks: has([HeadingNode, ListNode, ListItemNode, QuoteNode, CodeNode]),
    links: has([LinkNode]),
    hr: has([HorizontalRuleNode]),
    tables: has([TableNode, TableRowNode, TableCellNode]),
    callouts: has([CalloutNode]),
    pageBreaks: has([PageBreakNode]),
    images: has([ImageNode]),
    bookmarks: has([BookmarkNode]),
    footnotes: has([FootnoteRefNode]),
    toc: has([TableOfContentsNode]),
  };
}

export function createStyledTextNode(
  text: string,
  formats: InlineFormat[],
  styleStr?: string,
): TextNode {
  const node = $createTextNode(text);
  const seen = new Set<InlineFormat>();
  for (const fmt of formats) {
    if (!seen.has(fmt)) {
      seen.add(fmt);
      node.toggleFormat(fmt);
    }
  }
  if (styleStr) {
    node.setStyle(styleStr);
  }
  return node;
}

const HTML_TAG_TO_FORMAT: Record<string, InlineFormat> = {
  u: 'underline',
  ins: 'underline',
  sub: 'subscript',
  sup: 'superscript',
  mark: 'highlight',
  s: 'strikethrough',
  del: 'strikethrough',
  strong: 'bold',
  b: 'bold',
  em: 'italic',
  i: 'italic',
  code: 'code',
};

export function createFormattedLexicalTextNodes(
  tokens: Token[] | undefined,
  formats: InlineFormat[] = [],
  caps?: RichBlockCapabilities,
): LexicalNode[] {
  if (!tokens || tokens.length === 0) return [];
  const result: LexicalNode[] = [];
  const tagStack: Array<{ tag: string; format?: InlineFormat; color?: string }> = [];

  const activeFormats = (): InlineFormat[] => {
    const out = [...formats];
    for (const f of tagStack) {
      if (f.format && !out.includes(f.format)) out.push(f.format);
    }
    return out;
  };

  const activeStyle = (): string | undefined => {
    const colors = tagStack.map((f) => f.color).filter(Boolean);
    return colors.length > 0 ? `color: ${colors[colors.length - 1]};` : undefined;
  };

  for (const token of tokens) {
    if (token.type === 'html') {
      const rawHtml = (token as Tokens.HTML).raw || token.text || '';
      const bmMatch = /^<a\b([^>]*?)>(?:\s*<\/a>)?$/i.exec(rawHtml.trim());
      if (bmMatch && !/\bhref\s*=/i.test(bmMatch[1])) {
        const attrs = bmMatch[1];
        const idM = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
        const lblM = /\bdata-bookmark\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
        const bmId = idM?.[1] ?? idM?.[2];
        if (bmId && caps?.bookmarks) {
          result.push($createBookmarkNode({ id: bmId, label: lblM?.[1] ?? lblM?.[2] ?? bmId }));
          continue;
        }
      }

      const tagRe = /<\s*(\/?)\s*([a-zA-Z0-9-]+)([^>]*)>/g;
      let lastIdx = 0;
      let m: RegExpExecArray | null;
      let matched = false;
      while ((m = tagRe.exec(rawHtml)) !== null) {
        if (m.index > lastIdx) {
          result.push(
            createStyledTextNode(
              rawHtml.slice(lastIdx, m.index),
              activeFormats(),
              activeStyle(),
            ),
          );
        }
        matched = true;
        const isClose = m[1] === '/';
        const tag = m[2].toLowerCase();
        const attrs = m[3] || '';
        if (tag === 'br') {
          result.push(createStyledTextNode('\n', activeFormats(), activeStyle()));
        } else if (!isClose) {
          const fmt = HTML_TAG_TO_FORMAT[tag];
          const colorM = /color\s*:\s*([^;"']+)/i.exec(attrs);
          if (fmt || colorM) {
            tagStack.push({ tag, format: fmt, color: colorM?.[1]?.trim() });
          }
        } else {
          for (let i = tagStack.length - 1; i >= 0; i--) {
            if (tagStack[i].tag === tag) {
              tagStack.splice(i, 1);
              break;
            }
          }
        }
        lastIdx = m.index + m[0].length;
      }
      if (!matched && rawHtml) {
        result.push(createStyledTextNode(rawHtml, activeFormats(), activeStyle()));
      } else if (lastIdx < rawHtml.length) {
        result.push(createStyledTextNode(rawHtml.slice(lastIdx), activeFormats(), activeStyle()));
      }
      continue;
    }

    const curFormats = activeFormats();
    const curStyle = activeStyle();

    if (token.type === 'strong') {
      const strongToken = token as Tokens.Strong;
      result.push(
        ...createFormattedLexicalTextNodes(strongToken.tokens, [...curFormats, 'bold'], caps),
      );
    } else if (token.type === 'em') {
      const emToken = token as Tokens.Em;
      result.push(
        ...createFormattedLexicalTextNodes(emToken.tokens, [...curFormats, 'italic'], caps),
      );
    } else if (token.type === 'codespan') {
      result.push(
        createStyledTextNode(token.text, [...curFormats, 'code'], curStyle),
      );
    } else if (token.type === 'del') {
      const delToken = token as Tokens.Del;
      result.push(
        ...createFormattedLexicalTextNodes(
          delToken.tokens,
          [...curFormats, 'strikethrough'],
          caps,
        ),
      );
    } else if (token.type === 'link') {
      const linkToken = token as Tokens.Link;
      const innerNodes =
        linkToken.tokens && linkToken.tokens.length > 0
          ? createFormattedLexicalTextNodes(linkToken.tokens, curFormats, caps)
          : [createStyledTextNode(linkToken.text, curFormats, curStyle)];
      if (caps?.links) {
        const linkNode = $createLinkNode(linkToken.href, {
          title: linkToken.title ?? null,
        });
        linkNode.append(...innerNodes);
        result.push(linkNode);
      } else {
        result.push(...innerNodes);
      }
    } else if (token.type === 'br') {
      result.push(createStyledTextNode('\n', curFormats, curStyle));
    } else if (token.type === 'text') {
      const textToken = token as Tokens.Text;
      if (textToken.tokens && textToken.tokens.length > 0) {
        result.push(
          ...createFormattedLexicalTextNodes(textToken.tokens, curFormats, caps),
        );
      } else if (textToken.text.includes('[^') && caps?.footnotes) {
        const fnRe = /\[\^([a-zA-Z0-9_-]+)\]/g;
        let last = 0;
        let fm: RegExpExecArray | null;
        while ((fm = fnRe.exec(textToken.text)) !== null) {
          if (fm.index > last) {
            result.push(
              createStyledTextNode(textToken.text.slice(last, fm.index), curFormats, curStyle),
            );
          }
          result.push($createFootnoteRefNode({ id: fm[1], content: '' }));
          last = fm.index + fm[0].length;
        }
        if (last < textToken.text.length) {
          result.push(
            createStyledTextNode(textToken.text.slice(last), curFormats, curStyle),
          );
        }
      } else {
        result.push(createStyledTextNode(textToken.text, curFormats, curStyle));
      }
    } else if ('text' in token && typeof (token as { text?: unknown }).text === 'string') {
      result.push(
        createStyledTextNode((token as { text: string }).text, curFormats, curStyle),
      );
    }
  }

  return result;
}

/**
 * Splits a multi-line text node list at newline boundaries so every line inside
 * a prose paragraph becomes a clean standalone Lexical ParagraphNode.
 */
export function inlineNodesToParagraphs(inlineNodes: LexicalNode[]): ElementNode[] {
  const paragraphs: ElementNode[] = [];
  let current = $createParagraphNode();

  for (const node of inlineNodes) {
    if (typeof (node as TextNode).getFormat !== 'function' || node.getType() !== 'text') {
      current.append(node);
      continue;
    }

    const tn = node as TextNode;
    const rawText = tn.getTextContent();
    if (!rawText.includes('\n')) {
      current.append(tn);
      continue;
    }

    const formatFlags = tn.getFormat();
    const styleStr = typeof tn.getStyle === 'function' ? tn.getStyle() : '';
    const parts = rawText.split('\n');
    parts.forEach((part, idx) => {
      if (idx > 0) {
        paragraphs.push(current);
        current = $createParagraphNode();
      }
      if (part.length > 0) {
        const segment = $createTextNode(part);
        if (formatFlags !== 0) {
          segment.setFormat(formatFlags);
        }
        if (styleStr) {
          segment.setStyle(styleStr);
        }
        current.append(segment);
      }
    });
  }

  paragraphs.push(current);
  return paragraphs.filter(
    (p, idx) => p.getTextContentSize() > 0 || p.getChildrenSize() > 0 || paragraphs.length === 1 || idx === 0,
  );
}

export function editorSupportsRichBlocks(editor?: LexicalEditor | null): boolean {
  return Boolean(
    editor &&
      typeof editor.hasNodes === 'function' &&
      editor.hasNodes([HeadingNode, ListNode, ListItemNode, QuoteNode, CodeNode]),
  );
}

function normalizeCapabilities(
  capsOrFlag: boolean | RichBlockCapabilities,
): RichBlockCapabilities {
  if (typeof capsOrFlag === 'boolean') {
    return {
      richBlocks: capsOrFlag,
      links: false,
      hr: false,
      tables: false,
      callouts: false,
      pageBreaks: false,
      images: false,
      bookmarks: false,
      footnotes: false,
      toc: false,
    };
  }
  return capsOrFlag;
}

/**
 * Converts Markdown content into Lexical block nodes (headings H1-H6, lists & checklists,
 * GFM tables, blockquotes, GitHub callouts, code blocks, links, bookmarks, HR, page breaks, TOC).
 */
export function markdownToLexicalBlocks(
  markdown: string,
  supportsRichBlocks: boolean | RichBlockCapabilities,
): LexicalNode[] {
  const caps = normalizeCapabilities(supportsRichBlocks);
  const normalized = markdown.replace(/\r\n/g, '\n');
  const tokens = lexer(normalized);
  const blocks: LexicalNode[] = [];

  for (const token of tokens) {
    if (token.type === 'space') {
      continue;
    }

    if (token.type === 'heading') {
      const headingToken = token as Tokens.Heading;
      const inlineNodes = createFormattedLexicalTextNodes(headingToken.tokens, [], caps);
      if (caps.richBlocks) {
        const clampedDepth = Math.min(Math.max(headingToken.depth, 1), 6);
        const heading = $createHeadingNode(`h${clampedDepth}` as HeadingTagType);
        if (inlineNodes.length > 0) {
          heading.append(...inlineNodes);
        } else {
          heading.append($createTextNode(headingToken.text));
        }
        blocks.push(heading);
      } else {
        const p = $createParagraphNode();
        p.append($createTextNode(headingToken.text));
        blocks.push(p);
      }
      continue;
    }

    if (token.type === 'blockquote') {
      const quoteToken = token as Tokens.Blockquote;
      const alertMatch = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(?:\r?\n)?([\s\S]*)$/i.exec(
        quoteToken.text || '',
      );
      if (alertMatch && caps.callouts) {
        const calloutType = alertMatch[1].toLowerCase() as CalloutType;
        const calloutNode = $createCalloutNode(calloutType);
        const innerMd = (alertMatch[2] || '').trim();
        if (innerMd) {
          const innerBlocks = markdownToLexicalBlocks(innerMd, caps);
          for (const ib of innerBlocks) {
            calloutNode.append(ib);
          }
        } else {
          calloutNode.append($createParagraphNode());
        }
        blocks.push(calloutNode);
        continue;
      }

      if (caps.richBlocks) {
        const quote = $createQuoteNode();
        const nestedTokens = quoteToken.tokens || [];
        let appended = false;
        for (const nt of nestedTokens) {
          if ('tokens' in nt && Array.isArray((nt as { tokens?: Token[] }).tokens)) {
            const inlineNodes = createFormattedLexicalTextNodes(
              (nt as { tokens: Token[] }).tokens,
              [],
              caps,
            );
            if (inlineNodes.length > 0) {
              quote.append(...inlineNodes);
              appended = true;
            }
          } else if ('text' in nt && typeof (nt as { text?: unknown }).text === 'string') {
            quote.append($createTextNode((nt as { text: string }).text));
            appended = true;
          }
        }
        if (!appended) {
          quote.append($createTextNode(quoteToken.text));
        }
        blocks.push(quote);
      } else {
        blocks.push(...inlineNodesToParagraphs([$createTextNode(quoteToken.text)]));
      }
      continue;
    }

    if (token.type === 'table') {
      const tableTok = token as Tokens.Table;
      if (caps.tables) {
        const tableNode = $createTableNode();
        const colAligns = tableTok.align || [];

        const buildRow = (cells: Tokens.TableCell[], isHeader: boolean) => {
          const rowNode = $createTableRowNode();
          cells.forEach((cell, idx) => {
            const cellNode = $createTableCellNode(
              isHeader ? TableCellHeaderStates.ROW : TableCellHeaderStates.NO_STATUS,
            );
            const p = $createParagraphNode();
            const align = colAligns[idx];
            if (align === 'left' || align === 'center' || align === 'right') {
              p.setFormat(align);
            }
            const inlineNodes = createFormattedLexicalTextNodes(cell.tokens, [], caps);
            if (inlineNodes.length > 0) {
              p.append(...inlineNodes);
            } else if (cell.text) {
              p.append($createTextNode(cell.text));
            }
            cellNode.append(p);
            rowNode.append(cellNode);
          });
          return rowNode;
        };

        tableNode.append(buildRow(tableTok.header || [], true));
        for (const r of tableTok.rows || []) {
          tableNode.append(buildRow(r, false));
        }
        blocks.push(tableNode);
      } else {
        const headerLine = (tableTok.header || []).map((c) => c.text).join(' | ');
        const p = $createParagraphNode();
        p.append($createTextNode(headerLine));
        blocks.push(p);
      }
      continue;
    }

    if (token.type === 'code') {
      const codeToken = token as Tokens.Code;
      if (caps.richBlocks) {
        const codeNode = $createCodeNode(codeToken.lang || undefined);
        codeNode.append($createTextNode(codeToken.text));
        blocks.push(codeNode);
      } else {
        blocks.push(...inlineNodesToParagraphs([$createTextNode(codeToken.text)]));
      }
      continue;
    }

    if (token.type === 'list') {
      const listToken = token as Tokens.List;
      if (caps.richBlocks) {
        const isCheck = listToken.items.some((item) => Boolean(item.task));
        const listNode = $createListNode(
          isCheck ? 'check' : listToken.ordered ? 'number' : 'bullet',
        );
        for (const item of listToken.items) {
          const listItem = $createListItemNode(item.task ? Boolean(item.checked) : undefined);
          if (item.task) {
            listItem.setChecked(Boolean(item.checked));
          }
          const itemInlineTokens =
            item.tokens?.flatMap((t) =>
              'tokens' in t && Array.isArray((t as { tokens?: Token[] }).tokens)
                ? (t as { tokens: Token[] }).tokens
                : [t],
            ) || [];
          const inlineNodes = createFormattedLexicalTextNodes(itemInlineTokens, [], caps);
          if (inlineNodes.length > 0) {
            listItem.append(...inlineNodes);
          } else {
            listItem.append($createTextNode(item.text));
          }
          listNode.append(listItem);
        }
        blocks.push(listNode);
      } else {
        for (const item of listToken.items) {
          const p = $createParagraphNode();
          p.append($createTextNode(`${listToken.ordered ? '• ' : '- '}${item.text}`));
          blocks.push(p);
        }
      }
      continue;
    }

    if (token.type === 'paragraph') {
      const paraToken = token as Tokens.Paragraph;
      if (
        caps.images &&
        paraToken.tokens &&
        paraToken.tokens.length === 1 &&
        paraToken.tokens[0].type === 'image'
      ) {
        const imgTok = paraToken.tokens[0] as Tokens.Image;
        blocks.push(
          $createImageNode({
            src: imgTok.href,
            alt: imgTok.text || '',
            caption: imgTok.title || undefined,
          }),
        );
        continue;
      }

      const inlineNodes = createFormattedLexicalTextNodes(paraToken.tokens, [], caps);
      if (inlineNodes.length > 0) {
        blocks.push(...inlineNodesToParagraphs(inlineNodes));
      } else if (paraToken.text) {
        blocks.push(...inlineNodesToParagraphs([$createTextNode(paraToken.text)]));
      }
      continue;
    }

    if (token.type === 'hr') {
      if (caps.hr) {
        blocks.push($createHorizontalRuleNode());
      } else {
        const p = $createParagraphNode();
        p.append($createTextNode('---'));
        blocks.push(p);
      }
      continue;
    }

    if (token.type === 'html') {
      if (caps.pageBreaks && /^\s*<!--\s*pagebreak\s*-->\s*$/i.test(token.raw)) {
        blocks.push($createPageBreakNode());
        continue;
      }
      if (caps.toc && /^\s*<!--\s*toc\s*-->\s*$/i.test(token.raw)) {
        blocks.push($createTableOfContentsNode(6));
        continue;
      }
    }

    if ('text' in token && typeof (token as { text?: unknown }).text === 'string') {
      const textVal = (token as { text: string }).text;
      if (textVal.trim()) {
        blocks.push(...inlineNodesToParagraphs([$createTextNode(textVal)]));
      }
    }
  }

  if (blocks.length === 0) {
    blocks.push($createParagraphNode());
  }

  return blocks;
}
