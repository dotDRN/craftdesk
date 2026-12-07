import {
  $createParagraphNode,
  $createTextNode,
} from 'lexical';
import type { LexicalEditor, LexicalNode, TextNode, ElementNode } from 'lexical';
import { HeadingNode, QuoteNode, $createHeadingNode, $createQuoteNode } from '@lexical/rich-text';
import type { HeadingTagType } from '@lexical/rich-text';
import { ListNode, ListItemNode, $createListNode, $createListItemNode } from '@lexical/list';
import { CodeNode, $createCodeNode } from '@lexical/code';
import { lexer } from 'marked';
import type { Token, Tokens } from 'marked';

export type InlineFormat = 'bold' | 'italic' | 'code' | 'strikethrough' | 'underline';

export function createStyledTextNode(text: string, formats: InlineFormat[]): TextNode {
  const node = $createTextNode(text);
  const seen = new Set<InlineFormat>();
  for (const fmt of formats) {
    if (!seen.has(fmt)) {
      seen.add(fmt);
      node.toggleFormat(fmt);
    }
  }
  return node;
}

export function createFormattedLexicalTextNodes(
  tokens: Token[] | undefined,
  formats: InlineFormat[] = [],
): TextNode[] {
  if (!tokens || tokens.length === 0) return [];
  const result: TextNode[] = [];

  for (const token of tokens) {
    if (token.type === 'strong') {
      const strongToken = token as Tokens.Strong;
      result.push(
        ...createFormattedLexicalTextNodes(strongToken.tokens, [...formats, 'bold']),
      );
    } else if (token.type === 'em') {
      const emToken = token as Tokens.Em;
      result.push(
        ...createFormattedLexicalTextNodes(emToken.tokens, [...formats, 'italic']),
      );
    } else if (token.type === 'codespan') {
      result.push(
        createStyledTextNode(token.text, [...formats, 'code']),
      );
    } else if (token.type === 'del') {
      const delToken = token as Tokens.Del;
      result.push(
        ...createFormattedLexicalTextNodes(delToken.tokens, [...formats, 'strikethrough']),
      );
    } else if (token.type === 'link') {
      const linkToken = token as Tokens.Link;
      if (linkToken.tokens && linkToken.tokens.length > 0) {
        result.push(...createFormattedLexicalTextNodes(linkToken.tokens, formats));
      } else {
        result.push(createStyledTextNode(linkToken.text, formats));
      }
    } else if (token.type === 'br') {
      result.push(createStyledTextNode('\n', formats));
    } else if (token.type === 'text') {
      const textToken = token as Tokens.Text;
      if (textToken.tokens && textToken.tokens.length > 0) {
        result.push(...createFormattedLexicalTextNodes(textToken.tokens, formats));
      } else {
        result.push(createStyledTextNode(textToken.text, formats));
      }
    } else if ('text' in token && typeof (token as { text?: unknown }).text === 'string') {
      result.push(createStyledTextNode((token as { text: string }).text, formats));
    }
  }

  return result;
}

/**
 * Splits a multi-line text node list at newline boundaries so every line inside
 * a prose paragraph becomes a clean standalone Lexical ParagraphNode (avoiding
 * monolithic single-block overflow across paginated sheets and raw `\n` in DOCX).
 */
export function inlineNodesToParagraphs(textNodes: TextNode[]): ElementNode[] {
  const paragraphs: ElementNode[] = [];
  let current = $createParagraphNode();

  for (const tn of textNodes) {
    const rawText = tn.getTextContent();
    if (!rawText.includes('\n')) {
      current.append(tn);
      continue;
    }

    const formatFlags = tn.getFormat();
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
        current.append(segment);
      }
    });
  }

  paragraphs.push(current);
  return paragraphs.filter(
    (p, idx) => p.getTextContentSize() > 0 || paragraphs.length === 1 || idx === 0,
  );
}

export function editorSupportsRichBlocks(editor?: LexicalEditor | null): boolean {
  return Boolean(
    editor &&
      typeof editor.hasNodes === 'function' &&
      editor.hasNodes([HeadingNode, ListNode, ListItemNode, QuoteNode, CodeNode]),
  );
}

/**
 * Converts Markdown content into Lexical block nodes (headings, lists, blockquotes,
 * code blocks, and paragraphs with inline bold/italic/code/strikethrough formatting).
 */
export function markdownToLexicalBlocks(
  markdown: string,
  supportsRichBlocks: boolean,
): LexicalNode[] {
  const normalized = markdown.replace(/\r\n/g, '\n');
  const tokens = lexer(normalized);
  const blocks: LexicalNode[] = [];

  for (const token of tokens) {
    if (token.type === 'space') {
      continue;
    }

    if (token.type === 'heading') {
      const headingToken = token as Tokens.Heading;
      const inlineNodes = createFormattedLexicalTextNodes(headingToken.tokens);
      if (supportsRichBlocks) {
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
      if (supportsRichBlocks) {
        const quote = $createQuoteNode();
        const nestedTokens = quoteToken.tokens || [];
        let appended = false;
        for (const nt of nestedTokens) {
          if ('tokens' in nt && Array.isArray((nt as { tokens?: Token[] }).tokens)) {
            const inlineNodes = createFormattedLexicalTextNodes((nt as { tokens: Token[] }).tokens);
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

    if (token.type === 'code') {
      const codeToken = token as Tokens.Code;
      if (supportsRichBlocks) {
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
      if (supportsRichBlocks) {
        const listNode = $createListNode(listToken.ordered ? 'number' : 'bullet');
        for (const item of listToken.items) {
          const listItem = $createListItemNode();
          const itemInlineTokens =
            item.tokens?.flatMap((t) =>
              'tokens' in t && Array.isArray((t as { tokens?: Token[] }).tokens)
                ? (t as { tokens: Token[] }).tokens
                : [t],
            ) || [];
          const inlineNodes = createFormattedLexicalTextNodes(itemInlineTokens);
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
      const inlineNodes = createFormattedLexicalTextNodes(paraToken.tokens);
      if (inlineNodes.length > 0) {
        blocks.push(...inlineNodesToParagraphs(inlineNodes));
      } else if (paraToken.text) {
        blocks.push(...inlineNodesToParagraphs([$createTextNode(paraToken.text)]));
      }
      continue;
    }

    if (token.type === 'hr') {
      const p = $createParagraphNode();
      p.append($createTextNode('---'));
      blocks.push(p);
      continue;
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
