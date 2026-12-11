import type {
    CalloutType,
    CanonicalDocument,
    CanonicalNode,
    DocumentMeta,
    ElementNode,
    FootnoteRefNode,
    InlineNode,
    LinkInlineNode,
    Mark,
    TextAlign,
    TextStyle,
} from '../CanonicalDocument';
import { inputToText, type DocumentFormatAdapter, type FormatInputData } from '../FormatAdapter';
import { lexer, Lexer } from 'marked';
import type { Token, Tokens } from 'marked';

interface InlineFrame {
    tag: string;
    mark?: Mark;
    color?: string;
    backgroundColor?: string;
}

const TAG_TO_MARK: Record<string, Mark> = {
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

function extractFrontmatter(raw: string): { body: string; meta?: DocumentMeta } {
    if (!raw.startsWith('---')) {
        return { body: raw };
    }
    const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw);
    if (!match) {
        return { body: raw };
    }

    const yamlBlock = match[1];
    const body = raw.slice(match[0].length);
    const frontmatter: Record<string, unknown> = {};
    const meta: DocumentMeta = {
        frontmatterRaw: match[0].trimEnd(),
        frontmatter,
    };

    for (const line of yamlBlock.split(/\r?\n/)) {
        const colonIdx = line.indexOf(':');
        if (colonIdx <= 0) continue;
        const key = line.slice(0, colonIdx).trim();
        let val = line.slice(colonIdx + 1).trim();
        if (!key) continue;
        if (
            (val.startsWith('"') && val.endsWith('"')) ||
            (val.startsWith("'") && val.endsWith("'"))
        ) {
            val = val.slice(1, -1);
        }
        frontmatter[key] = val;
        if (key === 'page_size' && (val === 'A4' || val === 'Letter')) {
            meta.pageSize = val;
        } else if (key === 'default_font_family') {
            meta.defaultFontFamily = val;
        } else if (key === 'default_font_size') {
            meta.defaultFontSize = val;
        } else if (key === 'line_height') {
            const lh = parseFloat(val);
            if (Number.isFinite(lh) && lh > 0) meta.lineHeight = lh;
        } else if (key === 'header_text') {
            meta.headerText = val;
        } else if (key === 'footer_text') {
            meta.footerText = val;
        }
    }

    return { body, meta };
}

function serializeFrontmatter(meta?: DocumentMeta): string {
    if (!meta) return '';
    if (meta.frontmatterRaw && !meta.frontmatter) {
        return meta.frontmatterRaw;
    }

    const entries: Record<string, unknown> = { ...(meta.frontmatter || {}) };
    if (meta.pageSize) entries.page_size = meta.pageSize;
    if (meta.defaultFontFamily) entries.default_font_family = meta.defaultFontFamily;
    if (meta.defaultFontSize) entries.default_font_size = meta.defaultFontSize;
    if (meta.lineHeight) entries.line_height = meta.lineHeight;
    if (meta.headerText) entries.header_text = meta.headerText;
    if (meta.footerText) entries.footer_text = meta.footerText;

    const keys = Object.keys(entries).filter(
        (k) => entries[k] !== undefined && entries[k] !== null && entries[k] !== '',
    );
    if (keys.length === 0) {
        return meta.frontmatterRaw || '';
    }

    const lines = keys.map((k) => `${k}: ${String(entries[k])}`);
    return `---\n${lines.join('\n')}\n---`;
}

function extractFootnoteDefinitions(rawBody: string): {
    body: string;
    footnotes?: Record<string, InlineNode[]>;
} {
    if (!rawBody.includes('[^')) {
        return { body: rawBody };
    }
    const lines = rawBody.split(/\r?\n/);
    const keptLines: string[] = [];
    const footnotes: Record<string, InlineNode[]> = {};
    let foundAny = false;

    for (const line of lines) {
        const defMatch = /^\[\^([a-zA-Z0-9_-]+)\]:\s*(.+)$/.exec(line);
        if (defMatch) {
            const id = defMatch[1];
            const text = defMatch[2].trim();
            footnotes[id] = [{ type: 'text', text }];
            foundAny = true;
        } else {
            keptLines.push(line);
        }
    }

    if (!foundAny) {
        return { body: rawBody };
    }
    return { body: keptLines.join('\n').trimEnd(), footnotes };
}

function collapseTocBlocks(rawBody: string): string {
    if (!rawBody.includes('<!-- toc -->')) return rawBody;
    return rawBody.replace(
        /<!--\s*toc\s*-->[\s\S]*?<!--\s*\/toc\s*-->/gi,
        '<!-- toc -->',
    );
}

function slugifyHeadingMd(text: string): string {
    return (
        text
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9\s-]/g, '')
            .replace(/\s+/g, '-')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '') || 'section'
    );
}

function extractNodePlainTextMd(nodes: CanonicalNode[]): string {
    return nodes
        .map((n) => {
            if (n.type === 'text') return n.text;
            if ('children' in n && Array.isArray(n.children)) {
                return extractNodePlainTextMd(n.children);
            }
            return '';
        })
        .join('');
}

function parseStyleAttr(attrString: string): { color?: string; backgroundColor?: string } {
    const out: { color?: string; backgroundColor?: string } = {};
    const styleMatch = /style\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrString);
    const styleVal = styleMatch?.[1] ?? styleMatch?.[2] ?? '';
    if (!styleVal) return out;

    for (const decl of styleVal.split(';')) {
        const colonIdx = decl.indexOf(':');
        if (colonIdx <= 0) continue;
        const prop = decl.slice(0, colonIdx).trim().toLowerCase();
        const val = decl.slice(colonIdx + 1).trim();
        if (!val) continue;
        if (prop === 'color') out.color = val;
        else if (prop === 'background-color') out.backgroundColor = val;
    }
    return out;
}

export class MarkdownFormatAdapter implements DocumentFormatAdapter {
    id = 'md';
    name = 'Markdown';
    extensions = ['.md', '.markdown'];
    mimeType = 'text/markdown';
    isBinary = false;

    capabilities = {
        readable: true,
        writable: true,
        editable: true,
        preservesFormatting: true,
        preservesStructure: true,
        supportsImages: true,
        supportsTables: true,
    };

    fidelity = 'HIGH' as const;

    async import(input: FormatInputData): Promise<CanonicalDocument> {
        const rawText = await inputToText(input);
        const { body: fmStripped, meta } = extractFrontmatter(rawText);
        const { body: fnStripped, footnotes } = extractFootnoteDefinitions(fmStripped);
        const body = collapseTocBlocks(fnStripped);

        const mergedMeta: DocumentMeta | undefined =
            meta || footnotes
                ? {
                      ...(meta || {}),
                      ...(footnotes ? { footnotes } : {}),
                  }
                : undefined;

        const tokens = lexer(body);
        const children = tokens
            .map((t) => this.parseToken(t, footnotes))
            .filter(Boolean) as ElementNode[];

        return {
            type: 'document',
            ...(mergedMeta ? { meta: mergedMeta } : {}),
            children: children.length ? children : [{ type: 'paragraph', children: [] }],
        };
    }

    private addMark(marks: Mark[], mark: Mark): Mark[] {
        return marks.includes(mark) ? marks : [...marks, mark];
    }

    private buildEffectiveMarksAndStyle(
        inheritedMarks: Mark[],
        frames: InlineFrame[],
    ): { marks: Mark[]; style?: TextStyle } {
        const marks = [...inheritedMarks];
        const style: TextStyle = {};
        for (const frame of frames) {
            if (frame.mark && !marks.includes(frame.mark)) {
                marks.push(frame.mark);
            }
            if (frame.color) style.color = frame.color;
            if (frame.backgroundColor) style.backgroundColor = frame.backgroundColor;
        }
        return {
            marks,
            style: Object.keys(style).length > 0 ? style : undefined,
        };
    }

    private splitTextWithFootnotes(
        text: string,
        eff: { marks: Mark[]; style?: TextStyle },
        footnotes?: Record<string, InlineNode[]>,
    ): CanonicalNode[] {
        if (!text.includes('[^')) {
            return [
                {
                    type: 'text',
                    text,
                    ...(eff.marks.length > 0 ? { marks: eff.marks } : {}),
                    ...(eff.style ? { style: eff.style } : {}),
                },
            ];
        }
        const out: CanonicalNode[] = [];
        const regex = /\[\^([a-zA-Z0-9_-]+)\]/g;
        let lastIdx = 0;
        let m: RegExpExecArray | null;
        while ((m = regex.exec(text)) !== null) {
            if (m.index > lastIdx) {
                out.push({
                    type: 'text',
                    text: text.slice(lastIdx, m.index),
                    ...(eff.marks.length > 0 ? { marks: eff.marks } : {}),
                    ...(eff.style ? { style: eff.style } : {}),
                });
            }
            const id = m[1];
            const fnContent = footnotes?.[id]
                ?.map((n) => (n.type === 'text' ? n.text : ''))
                .join('') || '';
            const fnNode: FootnoteRefNode = {
                type: 'footnote_ref',
                id,
                ...(fnContent ? { content: fnContent } : {}),
            };
            out.push(fnNode);
            lastIdx = m.index + m[0].length;
        }
        if (lastIdx < text.length) {
            out.push({
                type: 'text',
                text: text.slice(lastIdx),
                ...(eff.marks.length > 0 ? { marks: eff.marks } : {}),
                ...(eff.style ? { style: eff.style } : {}),
            });
        }
        return out;
    }

    private parseInlineTokens(
        tokens?: Token[],
        inheritedMarks: Mark[] = [],
        htmlStack: InlineFrame[] = [],
        footnotes?: Record<string, InlineNode[]>,
    ): CanonicalNode[] {
        if (!tokens || tokens.length === 0) return [];
        const result: CanonicalNode[] = [];

        for (const token of tokens) {
            if (token.type === 'html') {
                const rawHtml = (token as Tokens.HTML).raw || token.text || '';

                // Bookmark anchor: <a id="slug" data-bookmark="Label"></a>
                const bmSingleMatch = /^<a\b([^>]*?)>(?:\s*<\/a>)?$/i.exec(rawHtml.trim());
                if (bmSingleMatch && !/\bhref\s*=/i.test(bmSingleMatch[1])) {
                    const attrs = bmSingleMatch[1];
                    const idM = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
                    const lblM = /\bdata-bookmark\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
                    const bmId = idM?.[1] ?? idM?.[2];
                    if (bmId) {
                        result.push({
                            type: 'bookmark',
                            id: bmId,
                            label: lblM?.[1] ?? lblM?.[2] ?? bmId,
                        });
                        continue;
                    }
                }

                // Support multiple adjacent inline tags in a single html token
                const tagRegex = /<\s*(\/?)\s*([a-zA-Z0-9-]+)([^>]*)>/g;
                let lastIdx = 0;
                let match: RegExpExecArray | null;
                let matchedAnyTag = false;

                while ((match = tagRegex.exec(rawHtml)) !== null) {
                    const beforeText = rawHtml.slice(lastIdx, match.index);
                    if (beforeText) {
                        const eff = this.buildEffectiveMarksAndStyle(inheritedMarks, htmlStack);
                        result.push(...this.splitTextWithFootnotes(beforeText, eff, footnotes));
                    }
                    matchedAnyTag = true;
                    const isClose = match[1] === '/';
                    const tag = match[2].toLowerCase();
                    const attrs = match[3] || '';
                    const isSelfClosing = attrs.trim().endsWith('/') || tag === 'br';

                    if (tag === 'a' && !isClose && !/\bhref\s*=/i.test(attrs)) {
                        const idM = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
                        const lblM = /\bdata-bookmark\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
                        const bmId = idM?.[1] ?? idM?.[2];
                        if (bmId) {
                            result.push({
                                type: 'bookmark',
                                id: bmId,
                                label: lblM?.[1] ?? lblM?.[2] ?? bmId,
                            });
                            lastIdx = match.index + match[0].length;
                            continue;
                        }
                    }

                    if (tag === 'br') {
                        const eff = this.buildEffectiveMarksAndStyle(inheritedMarks, htmlStack);
                        result.push({
                            type: 'text',
                            text: '\n',
                            ...(eff.marks.length > 0 ? { marks: eff.marks } : {}),
                            ...(eff.style ? { style: eff.style } : {}),
                        });
                    } else if (!isClose && !isSelfClosing) {
                        const styles = parseStyleAttr(attrs);
                        const mark = TAG_TO_MARK[tag];
                        if (mark || styles.color || styles.backgroundColor) {
                            htmlStack.push({
                                tag,
                                mark,
                                color: styles.color,
                                backgroundColor: styles.backgroundColor,
                            });
                        }
                    } else if (isClose) {
                        for (let i = htmlStack.length - 1; i >= 0; i--) {
                            if (htmlStack[i].tag === tag) {
                                htmlStack.splice(i, 1);
                                break;
                            }
                        }
                    }

                    lastIdx = match.index + match[0].length;
                }

                const trailing = rawHtml.slice(lastIdx);
                if (trailing || !matchedAnyTag) {
                    const textVal = matchedAnyTag ? trailing : rawHtml;
                    if (textVal) {
                        const eff = this.buildEffectiveMarksAndStyle(inheritedMarks, htmlStack);
                        result.push(...this.splitTextWithFootnotes(textVal, eff, footnotes));
                    }
                }
                continue;
            }

            const eff = this.buildEffectiveMarksAndStyle(inheritedMarks, htmlStack);

            if (token.type === 'strong') {
                const strongToken = token as Tokens.Strong;
                result.push(
                    ...this.parseInlineTokens(
                        strongToken.tokens,
                        this.addMark(eff.marks, 'bold'),
                        htmlStack,
                        footnotes,
                    ),
                );
            } else if (token.type === 'em') {
                const emToken = token as Tokens.Em;
                result.push(
                    ...this.parseInlineTokens(
                        emToken.tokens,
                        this.addMark(eff.marks, 'italic'),
                        htmlStack,
                        footnotes,
                    ),
                );
            } else if (token.type === 'codespan') {
                result.push({
                    type: 'text',
                    text: token.text,
                    marks: this.addMark(eff.marks, 'code'),
                    ...(eff.style ? { style: eff.style } : {}),
                });
            } else if (token.type === 'del') {
                const delToken = token as Tokens.Del;
                result.push(
                    ...this.parseInlineTokens(
                        delToken.tokens,
                        this.addMark(eff.marks, 'strikethrough'),
                        htmlStack,
                        footnotes,
                    ),
                );
            } else if (token.type === 'text') {
                const textToken = token as Tokens.Text;
                if (textToken.tokens && textToken.tokens.length > 0) {
                    result.push(
                        ...this.parseInlineTokens(textToken.tokens, inheritedMarks, htmlStack, footnotes),
                    );
                } else {
                    result.push(...this.splitTextWithFootnotes(textToken.text, eff, footnotes));
                }
            } else if (token.type === 'escape') {
                result.push({
                    type: 'text',
                    text: token.text,
                    ...(eff.marks.length > 0 ? { marks: eff.marks } : {}),
                    ...(eff.style ? { style: eff.style } : {}),
                });
            } else if (token.type === 'link') {
                const linkToken = token as Tokens.Link;
                const linkChildren =
                    linkToken.tokens && linkToken.tokens.length > 0
                        ? this.parseInlineTokens(linkToken.tokens, inheritedMarks, htmlStack, footnotes)
                        : [
                              {
                                  type: 'text' as const,
                                  text: linkToken.text,
                                  ...(eff.marks.length > 0 ? { marks: eff.marks } : {}),
                                  ...(eff.style ? { style: eff.style } : {}),
                              },
                          ];
                const linkNode: LinkInlineNode = {
                    type: 'link',
                    url: linkToken.href,
                    ...(linkToken.title ? { title: linkToken.title } : {}),
                    children: linkChildren as LinkInlineNode['children'],
                };
                result.push(linkNode);
            } else if (token.type === 'br') {
                result.push({
                    type: 'text',
                    text: '\n',
                    ...(eff.marks.length > 0 ? { marks: eff.marks } : {}),
                    ...(eff.style ? { style: eff.style } : {}),
                });
            } else if ('text' in token && typeof (token as { text?: unknown }).text === 'string') {
                result.push(
                    ...this.splitTextWithFootnotes((token as { text: string }).text, eff, footnotes),
                );
            }
        }

        return result;
    }

    private parseListToken(listToken: Tokens.List): ElementNode {
        const isChecklist = listToken.items.some((item) => Boolean(item.task));
        return {
            type: 'list',
            listType: isChecklist ? 'check' : listToken.ordered ? 'number' : 'bullet',
            children: listToken.items.map((item) => {
                const children: CanonicalNode[] = [];
                for (const t of item.tokens || []) {
                    if (t.type === 'list') {
                        children.push(this.parseListToken(t as Tokens.List));
                    } else if ('tokens' in t && Array.isArray((t as { tokens?: Token[] }).tokens)) {
                        children.push(
                            ...this.parseInlineTokens((t as { tokens: Token[] }).tokens),
                        );
                    } else if (t.type === 'text' || t.type === 'html') {
                        children.push(...this.parseInlineTokens([t]));
                    } else if ('text' in t && typeof (t as { text?: unknown }).text === 'string') {
                        children.push({ type: 'text', text: (t as { text: string }).text });
                    }
                }
                if (children.length === 0 && item.text) {
                    children.push({ type: 'text', text: item.text });
                }
                const listItem: ElementNode = {
                    type: 'listitem',
                    children,
                };
                if (item.task) {
                    listItem.checked = Boolean(item.checked);
                }
                return listItem;
            }),
        };
    }

    private parseAlignedHtmlBlock(raw: string): ElementNode | null {
        const trimmed = raw.trim();
        const alignedMatch =
            /^<(p|h[1-6]|blockquote)\b([^>]*)>([\s\S]*?)<\/\1>$/i.exec(trimmed);
        if (!alignedMatch) return null;

        const tag = alignedMatch[1].toLowerCase();
        const attrs = alignedMatch[2] || '';
        const innerHtml = alignedMatch[3] || '';

        const alignAttrMatch = /\balign\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
        const styleAlignMatch = /text-align\s*:\s*(left|center|right|justify)/i.exec(attrs);
        const alignVal = (
            alignAttrMatch?.[1] ||
            alignAttrMatch?.[2] ||
            styleAlignMatch?.[1] ||
            ''
        ).toLowerCase() as TextAlign | '';

        // Parse inner inline markdown/html tokens
        const inlineParsed = Lexer.lexInline(innerHtml);
        const inlineChildren = this.parseInlineTokens(inlineParsed);

        const alignProp =
            alignVal === 'center' || alignVal === 'right' || alignVal === 'justify'
                ? { align: alignVal }
                : {};

        if (tag.startsWith('h')) {
            return {
                type: 'heading',
                level: parseInt(tag.slice(1), 10) || 1,
                ...alignProp,
                children: inlineChildren,
            };
        }
        if (tag === 'blockquote') {
            return {
                type: 'quote',
                ...alignProp,
                children: inlineChildren,
            };
        }
        return {
            type: 'paragraph',
            ...alignProp,
            children: inlineChildren,
        };
    }

    private parseToken(token: Token, footnotes?: Record<string, InlineNode[]>): ElementNode | null {
        if (token.type === 'paragraph') {
            const para = token as Tokens.Paragraph;
            // Standalone image paragraph -> ElementNode image block
            if (para.tokens && para.tokens.length === 1 && para.tokens[0].type === 'image') {
                const imgTok = para.tokens[0] as Tokens.Image;
                return {
                    type: 'image',
                    src: imgTok.href,
                    alt: imgTok.text || '',
                    ...(imgTok.title ? { caption: imgTok.title } : {}),
                    children: [],
                };
            }
            const inlineChildren = this.parseInlineTokens(para.tokens, [], [], footnotes);
            return {
                type: 'paragraph',
                children: inlineChildren.length
                    ? inlineChildren
                    : [{ type: 'text', text: para.text }],
            };
        }
        if (token.type === 'heading') {
            const heading = token as Tokens.Heading;
            const inlineChildren = this.parseInlineTokens(heading.tokens, [], [], footnotes);
            return {
                type: 'heading',
                level: heading.depth,
                children: inlineChildren.length
                    ? inlineChildren
                    : [{ type: 'text', text: heading.text }],
            };
        }
        if (token.type === 'list') {
            return this.parseListToken(token as Tokens.List);
        }
        if (token.type === 'blockquote') {
            const quote = token as Tokens.Blockquote;
            const rawText = quote.text || '';
            const alertMatch = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(?:\r?\n)?([\s\S]*)$/i.exec(rawText);
            if (alertMatch) {
                const calloutType = alertMatch[1].toLowerCase() as CalloutType;
                const bodyMd = (alertMatch[2] || '').trim();
                const bodyTokens = bodyMd ? lexer(bodyMd) : [];
                const bodyChildren = bodyTokens
                    .map((t) => this.parseToken(t))
                    .filter(Boolean) as ElementNode[];
                return {
                    type: 'callout',
                    calloutType,
                    children: bodyChildren.length > 0 ? bodyChildren : [{ type: 'paragraph', children: [] }],
                };
            }
            const tokens = quote.tokens?.flatMap((t) =>
                'tokens' in t && Array.isArray((t as { tokens?: Token[] }).tokens)
                    ? (t as { tokens: Token[] }).tokens
                    : [t],
            );
            const inlineChildren = this.parseInlineTokens(tokens);
            return {
                type: 'quote',
                children: inlineChildren.length
                    ? inlineChildren
                    : [{ type: 'text', text: quote.text }],
            };
        }
        if (token.type === 'table') {
            const tableTok = token as Tokens.Table;
            const colAlignments = (tableTok.align || []).map((a) =>
                a === 'left' || a === 'center' || a === 'right' ? a : null,
            );
            const headerCells: ElementNode[] = (tableTok.header || []).map((cell, idx) => ({
                type: 'tablecell',
                isHeader: true,
                ...(colAlignments[idx] ? { align: colAlignments[idx]! } : {}),
                children: this.parseInlineTokens(cell.tokens),
            }));
            const headerRow: ElementNode = {
                type: 'tablerow',
                isHeader: true,
                children: headerCells,
            };
            const bodyRows: ElementNode[] = (tableTok.rows || []).map((row) => ({
                type: 'tablerow',
                children: row.map((cell, idx) => ({
                    type: 'tablecell',
                    ...(colAlignments[idx] ? { align: colAlignments[idx]! } : {}),
                    children: this.parseInlineTokens(cell.tokens),
                })),
            }));
            return {
                type: 'table',
                ...(colAlignments.some(Boolean) ? { colAlignments } : {}),
                children: [headerRow, ...bodyRows],
            };
        }
        if (token.type === 'code') {
            const code = token as Tokens.Code;
            return {
                type: 'codeblock',
                language: code.lang || undefined,
                children: [{ type: 'text', text: code.text }],
            };
        }
        if (token.type === 'hr') {
            return {
                type: 'hr',
                children: [],
            };
        }
        if (token.type === 'html') {
            if (/^\s*<!--\s*pagebreak\s*-->\s*$/i.test(token.raw)) {
                return {
                    type: 'pagebreak',
                    children: [],
                };
            }
            if (/^\s*<!--\s*toc\s*-->\s*$/i.test(token.raw)) {
                return {
                    type: 'toc',
                    children: [],
                };
            }
            const imgMatch = /^\s*<img\b([^>]*?)\/?\s*>\s*$/i.exec(token.raw);
            if (imgMatch) {
                const attrs = imgMatch[1] || '';
                const srcM = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
                const altM = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
                const wM = /\bwidth\s*=\s*(?:"(\d+)"|'(\d+)'|(\d+))/i.exec(attrs);
                const src = srcM?.[1] ?? srcM?.[2] ?? '';
                const alt = altM?.[1] ?? altM?.[2] ?? '';
                const width = wM ? parseInt(wM[1] || wM[2] || wM[3], 10) : undefined;
                if (src) {
                    return {
                        type: 'image',
                        src,
                        alt,
                        ...(width && Number.isFinite(width) ? { width } : {}),
                        children: [],
                    };
                }
            }
            const aligned = this.parseAlignedHtmlBlock(token.raw);
            if (aligned) return aligned;

            const trimmed = token.raw.trim();
            if (!trimmed) return null;
            return {
                type: 'raw',
                rawFormat: 'html',
                raw: trimmed,
                children: [],
            };
        }
        if (token.type === 'space') return null;

        // fallback
        return {
            type: 'paragraph',
            children: [{ type: 'text', text: token.raw }],
        };
    }

    async export(document: CanonicalDocument): Promise<string> {
        const frontmatter = serializeFrontmatter(document.meta);
        const body = document.children
            .map((node) => this.serializeNode(node, document))
            .filter((s) => s !== null)
            .join('\n\n');

        const fnDefs = new Map<string, string>();
        if (document.meta?.footnotes) {
            for (const [id, nodes] of Object.entries(document.meta.footnotes)) {
                fnDefs.set(id, nodes.map((n) => this.serializeInline(n)).join(''));
            }
        }
        const collectInlineFns = (nodes: CanonicalNode[]) => {
            for (const n of nodes) {
                if (n.type === 'footnote_ref') {
                    if (!fnDefs.has(n.id) || (n.content && !fnDefs.get(n.id))) {
                        fnDefs.set(n.id, n.content || '');
                    }
                } else if ('children' in n && Array.isArray(n.children)) {
                    collectInlineFns(n.children);
                }
            }
        };
        collectInlineFns(document.children);

        const fnLines = Array.from(fnDefs.entries()).map(
            ([id, text]) => `[^${id}]: ${text}`,
        );
        const withFootnotes =
            fnLines.length > 0
                ? `${body}\n\n${fnLines.join('\n')}`
                : body;

        if (frontmatter) {
            return withFootnotes ? `${frontmatter}\n\n${withFootnotes}` : frontmatter;
        }
        return withFootnotes;
    }

    private serializeInline(n: CanonicalNode): string {
        if (n.type === 'text') {
            const txt = n.text;
            if (!txt) return '';
            const hasMarks = Boolean(n.marks && n.marks.length > 0);
            const hasColor = Boolean(n.style?.color);
            const hasBg = Boolean(n.style?.backgroundColor);
            if (!hasMarks && !hasColor && !hasBg) return txt;

            const match = txt.match(/^(\s*)(.*?)(\s*)$/s);
            if (!match) return txt;
            const [, leading, core, trailing] = match;
            if (!core) return txt;

            let formatted = core;
            const marks = n.marks || [];
            if (marks.includes('code')) formatted = `\`${formatted}\``;
            if (marks.includes('strikethrough')) formatted = `~~${formatted}~~`;
            if (marks.includes('italic')) formatted = `*${formatted}*`;
            if (marks.includes('bold')) formatted = `**${formatted}**`;
            if (marks.includes('underline')) formatted = `<u>${formatted}</u>`;
            if (marks.includes('subscript')) formatted = `<sub>${formatted}</sub>`;
            if (marks.includes('superscript')) formatted = `<sup>${formatted}</sup>`;
            if (marks.includes('highlight')) {
                formatted = hasBg
                    ? `<mark style="background-color:${n.style!.backgroundColor}">${formatted}</mark>`
                    : `<mark>${formatted}</mark>`;
            } else if (hasBg) {
                formatted = `<mark style="background-color:${n.style!.backgroundColor}">${formatted}</mark>`;
            }
            if (hasColor) {
                formatted = `<span style="color:${n.style!.color}">${formatted}</span>`;
            }
            return `${leading}${formatted}${trailing}`;
        }

        if (n.type === 'link') {
            const label = (n.children || []).map((c) => this.serializeInline(c)).join('');
            const titlePart = n.title ? ` "${n.title.replace(/"/g, '\\"')}"` : '';
            return `[${label}](${n.url}${titlePart})`;
        }

        if (n.type === 'bookmark') {
            const labelAttr = n.label ? ` data-bookmark="${n.label.replace(/"/g, '&quot;')}"` : '';
            return `<a id="${n.id}"${labelAttr}></a>`;
        }

        if (n.type === 'footnote_ref') {
            return `[^${n.id}]`;
        }

        if ('children' in n && Array.isArray(n.children)) {
            return n.children.map((c) => this.serializeInline(c)).join('');
        }
        return '';
    }

    private serializeList(node: ElementNode, depth = 0): string {
        const indentPad = '  '.repeat(depth);
        const lines: string[] = [];

        let orderedIdx = 1;
        for (const li of node.children || []) {
            if (li.type !== 'listitem') continue;

            const prefix =
                node.listType === 'number'
                    ? `${orderedIdx++}.`
                    : node.listType === 'check'
                      ? li.checked
                          ? '- [x]'
                          : '- [ ]'
                      : '-';

            const inlineParts: string[] = [];
            const nestedLists: string[] = [];
            for (const child of li.children || []) {
                if (child.type === 'list') {
                    nestedLists.push(this.serializeList(child, depth + 1));
                } else {
                    inlineParts.push(this.serializeInline(child));
                }
            }
            lines.push(`${indentPad}${prefix} ${inlineParts.join('')}`);
            for (const nl of nestedLists) {
                if (nl) lines.push(nl);
            }
        }

        return lines.join('\n');
    }

    private serializeNode(node: ElementNode, document?: CanonicalDocument): string {
        if (node.type === 'hr') {
            return '---';
        }
        if (node.type === 'pagebreak') {
            return '<!-- pagebreak -->';
        }
        if (node.type === 'toc') {
            const maxDepth = node.maxDepth ?? 6;
            const tocLines: string[] = [];
            for (const child of document?.children || []) {
                if (child.type === 'heading' && (child.level || 1) <= maxDepth) {
                    const txt = extractNodePlainTextMd(child.children || []).trim();
                    if (txt) {
                        const pad = '  '.repeat(Math.max(0, (child.level || 1) - 1));
                        tocLines.push(`${pad}- [${txt}](#${slugifyHeadingMd(txt)})`);
                    }
                }
            }
            return tocLines.length > 0
                ? `<!-- toc -->\n${tocLines.join('\n')}\n<!-- /toc -->`
                : '<!-- toc -->\n<!-- /toc -->';
        }
        if (node.type === 'image') {
            const src = node.src || '';
            const alt = node.alt || '';
            if (node.width) {
                return `<img src="${src}" alt="${alt.replace(/"/g, '&quot;')}" width="${node.width}" />`;
            }
            const titlePart = node.caption ? ` "${node.caption.replace(/"/g, '\\"')}"` : '';
            return `![${alt}](${src}${titlePart})`;
        }
        if (node.type === 'callout') {
            const tag = (node.calloutType || 'note').toUpperCase();
            const body = (node.children || [])
                .map((c) => {
                    if (c.type === 'text') return c.text;
                    return this.serializeNode(c as ElementNode);
                })
                .filter(Boolean)
                .join('\n\n');
            const quotedLines = body
                ? body.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n')
                : '>';
            return `> [!${tag}]\n${quotedLines}`;
        }
        if (node.type === 'table') {
            const rows = (node.children || []).filter((r) => r.type === 'tablerow') as ElementNode[];
            if (rows.length === 0) return '';
            const colCount = Math.max(...rows.map((r) => (r.children || []).length), 1);
            const colAligns = node.colAlignments || [];

            const formatRow = (row: ElementNode) => {
                const cells = row.children || [];
                const padded: string[] = [];
                for (let c = 0; c < colCount; c++) {
                    const cell = cells[c] as ElementNode | undefined;
                    const text = cell
                        ? (cell.children || [])
                              .map((n) => this.serializeInline(n))
                              .join('')
                              .replace(/\|/g, '\\|')
                              .replace(/\r?\n/g, ' ')
                        : '';
                    padded.push(text);
                }
                return `| ${padded.join(' | ')} |`;
            };

            const sepCells: string[] = [];
            for (let c = 0; c < colCount; c++) {
                const a = colAligns[c];
                if (a === 'center') sepCells.push(':---:');
                else if (a === 'right') sepCells.push('---:');
                else if (a === 'left') sepCells.push(':---');
                else sepCells.push('---');
            }

            const lines = [formatRow(rows[0]), `| ${sepCells.join(' | ')} |`];
            for (let r = 1; r < rows.length; r++) {
                lines.push(formatRow(rows[r]));
            }
            return lines.join('\n');
        }
        if (node.type === 'raw') {
            return node.raw || '';
        }

        const content = (node.children || []).map((c) => this.serializeInline(c)).join('');

        if (node.type === 'heading') {
            const lvl = Math.min(6, Math.max(1, node.level || 1));
            if (node.align && node.align !== 'left') {
                return `<h${lvl} align="${node.align}">${content}</h${lvl}>`;
            }
            return `${'#'.repeat(lvl)} ${content}`;
        }
        if (node.type === 'quote') {
            if (node.align && node.align !== 'left') {
                return `<blockquote align="${node.align}">${content}</blockquote>`;
            }
            return `> ${content}`;
        }
        if (node.type === 'codeblock') {
            return `\`\`\`${node.language || ''}\n${content}\n\`\`\``;
        }
        if (node.type === 'list') {
            return this.serializeList(node, 0);
        }

        if (node.align && node.align !== 'left') {
            return `<p align="${node.align}">${content}</p>`;
        }
        return content;
    }
}
