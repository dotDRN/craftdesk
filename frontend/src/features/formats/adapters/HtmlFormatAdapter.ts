import {
    createEmptyDocument,
    extractNodeText,
    type BookmarkInlineNode,
    type CalloutType,
    type CanonicalDocument,
    type CanonicalNode,
    type ElementNode,
    type FootnoteRefNode,
    type InlineNode,
    type LinkInlineNode,
    type Mark,
    type TextAlign,
    type TextNode,
    type TextStyle,
} from '../CanonicalDocument';
import { inputToText, type DocumentFormatAdapter, type FormatInputData } from '../FormatAdapter';

const INLINE_TAG_MARKS: Record<string, Mark> = {
    strong: 'bold',
    b: 'bold',
    em: 'italic',
    i: 'italic',
    u: 'underline',
    s: 'strikethrough',
    strike: 'strikethrough',
    del: 'strikethrough',
    code: 'code',
    sub: 'subscript',
    sup: 'superscript',
    mark: 'highlight',
};

function escapeHtmlText(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function escapeHtmlAttr(value: string): string {
    return escapeHtmlText(value).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function sanitizeUrl(url: string): string {
    const trimmed = url.trim();
    if (/^(?:javascript|vbscript|data:text\/html):/i.test(trimmed)) {
        return '#';
    }
    return trimmed;
}

function parseCssInlineStyle(el: HTMLElement): TextStyle | undefined {
    const styleAttr = el.getAttribute('style');
    if (!styleAttr) return undefined;
    const style: TextStyle = {};
    for (const decl of styleAttr.split(';')) {
        const colonIdx = decl.indexOf(':');
        if (colonIdx <= 0) continue;
        const prop = decl.slice(0, colonIdx).trim().toLowerCase();
        const val = decl.slice(colonIdx + 1).trim();
        if (!val) continue;
        if (prop === 'font-family') style.fontFamily = val;
        else if (prop === 'font-size') style.fontSize = val;
        else if (prop === 'color') style.color = val;
        else if (prop === 'background-color') style.backgroundColor = val;
    }
    return Object.keys(style).length > 0 ? style : undefined;
}

function parseBlockStyleAttrs(el: HTMLElement): {
    align?: TextAlign;
    indent?: number;
    lineHeight?: number;
} {
    const out: { align?: TextAlign; indent?: number; lineHeight?: number } = {};
    const alignAttr = (el.getAttribute('align') || '').trim().toLowerCase();
    const styleAttr = el.getAttribute('style') || '';

    if (alignAttr === 'left' || alignAttr === 'center' || alignAttr === 'right' || alignAttr === 'justify') {
        if (alignAttr !== 'left') out.align = alignAttr;
    }

    for (const decl of styleAttr.split(';')) {
        const colonIdx = decl.indexOf(':');
        if (colonIdx <= 0) continue;
        const prop = decl.slice(0, colonIdx).trim().toLowerCase();
        const val = decl.slice(colonIdx + 1).trim().toLowerCase();
        if (prop === 'text-align' && (val === 'center' || val === 'right' || val === 'justify')) {
            out.align = val;
        } else if (prop === 'margin-left' || prop === 'padding-left') {
            const pxMatch = /^(\d+(?:\.\d+)?)\s*px$/.exec(val);
            const remMatch = /^(\d+(?:\.\d+)?)\s*rem$/.exec(val);
            if (pxMatch) {
                const lvl = Math.round(parseFloat(pxMatch[1]) / 32);
                if (lvl > 0) out.indent = Math.min(6, lvl);
            } else if (remMatch) {
                const lvl = Math.round(parseFloat(remMatch[1]) / 2);
                if (lvl > 0) out.indent = Math.min(6, lvl);
            }
        } else if (prop === 'line-height') {
            const num = parseFloat(val);
            if (Number.isFinite(num) && num > 0) {
                out.lineHeight = num;
            }
        }
    }

    const dataIndent = el.getAttribute('data-indent');
    if (dataIndent) {
        const parsed = parseInt(dataIndent, 10);
        if (Number.isFinite(parsed) && parsed > 0) {
            out.indent = Math.min(6, parsed);
        }
    }

    return out;
}

export class HtmlFormatAdapter implements DocumentFormatAdapter {
    id = 'html';
    name = 'HTML';
    extensions = ['.html', '.htm'];
    mimeType = 'text/html';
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
        const text = await inputToText(input);
        if (!text.trim()) {
            return createEmptyDocument();
        }

        const parser = new DOMParser();
        const doc = parser.parseFromString(text, 'text/html');

        const footnotes: Record<string, InlineNode[]> = {};
        const fnSection = doc.body.querySelector('section.footnotes');
        if (fnSection) {
            fnSection.querySelectorAll('li[id^="fn-"]').forEach((li) => {
                const id = li.getAttribute('id')!.replace(/^fn-/, '');
                const parsedInline = this.parseInlineNodes(li);
                footnotes[id] = parsedInline as InlineNode[];
            });
            fnSection.remove();
        }

        const children: ElementNode[] = [];
        doc.body.childNodes.forEach((node) => {
            const parsed = this.parseBlockNode(node, footnotes);
            if (parsed) {
                if (Array.isArray(parsed)) {
                    children.push(...parsed);
                } else {
                    children.push(parsed);
                }
            }
        });

        const hasFootnotes = Object.keys(footnotes).length > 0;
        return {
            type: 'document',
            ...(hasFootnotes ? { meta: { footnotes } } : {}),
            children: children.length ? children : [{ type: 'paragraph', children: [] }],
        };
    }

    private parseInlineNodes(
        node: Node,
        activeMarks: Mark[] = [],
        activeStyle?: TextStyle,
        footnotes?: Record<string, InlineNode[]>,
    ): CanonicalNode[] {
        if (node.nodeType === Node.TEXT_NODE) {
            const raw = node.textContent ?? '';
            if (!raw) return [];
            const textNode: TextNode = { type: 'text', text: raw };
            if (activeMarks.length > 0) {
                textNode.marks = Array.from(new Set(activeMarks));
            }
            if (activeStyle && Object.keys(activeStyle).length > 0) {
                textNode.style = { ...activeStyle };
            }
            return [textNode];
        }

        if (node.nodeType !== Node.ELEMENT_NODE) {
            return [];
        }

        const el = node as HTMLElement;
        const tag = el.tagName?.toLowerCase();
        if (!tag) return [];

        if (tag === 'br') {
            return [
                {
                    type: 'text',
                    text: '\n',
                    ...(activeMarks.length ? { marks: Array.from(new Set(activeMarks)) } : {}),
                    ...(activeStyle && Object.keys(activeStyle).length > 0
                        ? { style: { ...activeStyle } }
                        : {}),
                },
            ];
        }

        if (tag === 'a') {
            const href = el.getAttribute('href');
            if (href !== null) {
                const title = el.getAttribute('title') || undefined;
                const linkChildren: CanonicalNode[] = [];
                el.childNodes.forEach((child) => {
                    linkChildren.push(...this.parseInlineNodes(child, activeMarks, activeStyle, footnotes));
                });
                const linkNode: LinkInlineNode = {
                    type: 'link',
                    url: href,
                    ...(title ? { title } : {}),
                    children: linkChildren as LinkInlineNode['children'],
                };
                return [linkNode];
            }
            const bmId = el.getAttribute('id');
            if (bmId) {
                const bmNode: BookmarkInlineNode = {
                    type: 'bookmark',
                    id: bmId,
                    label: el.getAttribute('data-bookmark') || bmId,
                };
                return [bmNode];
            }
        }

        if (tag === 'sup' && el.classList.contains('footnote-ref')) {
            const raw = (el.textContent || '1').replace(/[\[\]]/g, '').trim() || '1';
            const content = footnotes?.[raw]
                ?.map((n) => (n.type === 'text' ? n.text : ''))
                .join('') || '';
            const fnNode: FootnoteRefNode = {
                type: 'footnote_ref',
                id: raw,
                ...(content ? { content } : {}),
            };
            return [fnNode];
        }

        const nextMarks = INLINE_TAG_MARKS[tag]
            ? [...activeMarks, INLINE_TAG_MARKS[tag]]
            : activeMarks;

        const elStyle = parseCssInlineStyle(el);
        const mergedStyle = elStyle
            ? { ...(activeStyle || {}), ...elStyle }
            : activeStyle;

        const results: CanonicalNode[] = [];
        el.childNodes.forEach((child) => {
            results.push(...this.parseInlineNodes(child, nextMarks, mergedStyle, footnotes));
        });
        return results;
    }

    private parseListElement(el: HTMLElement, footnotes?: Record<string, InlineNode[]>): ElementNode {
        const tag = el.tagName.toLowerCase();
        const isChecklist =
            el.getAttribute('data-type') === 'checklist' || el.classList.contains('checklist');
        let detectedCheck = isChecklist;
        const items: ElementNode[] = [];

        el.childNodes.forEach((child) => {
            if (child.nodeType !== Node.ELEMENT_NODE) return;
            const childEl = child as HTMLElement;
            if (childEl.tagName.toLowerCase() !== 'li') return;

            const itemChildren: CanonicalNode[] = [];
            let checked: boolean | undefined;

            const checkedAttr = childEl.getAttribute('data-checked');
            if (checkedAttr === 'true' || checkedAttr === 'false') {
                checked = checkedAttr === 'true';
                detectedCheck = true;
            }

            childEl.childNodes.forEach((liChild) => {
                if (liChild.nodeType === Node.ELEMENT_NODE) {
                    const liEl = liChild as HTMLElement;
                    const liTag = liEl.tagName.toLowerCase();
                    if (liTag === 'input' && liEl.getAttribute('type') === 'checkbox') {
                        checked = liEl.hasAttribute('checked') || (liEl as HTMLInputElement).checked;
                        detectedCheck = true;
                        return;
                    }
                    if (liTag === 'ul' || liTag === 'ol') {
                        itemChildren.push(this.parseListElement(liEl, footnotes));
                        return;
                    }
                }
                itemChildren.push(...this.parseInlineNodes(liChild, [], undefined, footnotes));
            });

            const listItem: ElementNode = {
                type: 'listitem',
                children: itemChildren,
            };
            if (typeof checked === 'boolean') {
                listItem.checked = checked;
            }
            const liStyle = parseBlockStyleAttrs(childEl);
            if (liStyle.indent) listItem.indent = liStyle.indent;
            items.push(listItem);
        });

        const listType: ElementNode['listType'] = detectedCheck
            ? 'check'
            : tag === 'ol'
              ? 'number'
              : 'bullet';

        return {
            type: 'list',
            listType,
            children: items,
        };
    }

    private parseBlockNode(node: Node, footnotes?: Record<string, InlineNode[]>): ElementNode | ElementNode[] | null {
        if (node.nodeType === Node.TEXT_NODE) {
            const txt = node.textContent?.trim();
            if (!txt) return null;
            return {
                type: 'paragraph',
                children: [{ type: 'text', text: txt }],
            };
        }

        if (node.nodeType !== Node.ELEMENT_NODE) {
            return null;
        }

        const el = node as HTMLElement;
        const tag = el.tagName?.toLowerCase();
        if (!tag) return null;

        if (tag === 'hr') {
            return {
                type: 'hr',
                children: [],
            };
        }

        if (tag === 'nav' && (el.getAttribute('data-toc') === 'true' || el.classList.contains('table-of-contents'))) {
            return {
                type: 'toc',
                children: [],
            };
        }

        if (tag === 'div' && (el.getAttribute('data-page-break') === 'true' || el.classList.contains('page-break'))) {
            return {
                type: 'pagebreak',
                children: [],
            };
        }

        if (tag === 'aside' && el.hasAttribute('data-callout')) {
            const cType = (el.getAttribute('data-callout') || 'note').toLowerCase() as CalloutType;
            const innerBlocks: ElementNode[] = [];
            el.childNodes.forEach((child) => {
                const parsed = this.parseBlockNode(child, footnotes);
                if (parsed) {
                    if (Array.isArray(parsed)) innerBlocks.push(...parsed);
                    else innerBlocks.push(parsed);
                }
            });
            return {
                type: 'callout',
                calloutType: cType,
                children: innerBlocks.length > 0 ? innerBlocks : [{ type: 'paragraph', children: [] }],
            };
        }

        if (tag === 'figure') {
            const img = el.querySelector('img');
            if (img) {
                const src = img.getAttribute('src') || '';
                const alt = img.getAttribute('alt') || '';
                const wAttr = img.getAttribute('width');
                const width = wAttr ? parseInt(wAttr, 10) : undefined;
                const capEl = el.querySelector('figcaption');
                const caption = capEl?.textContent?.trim() || undefined;
                const figStyle = parseBlockStyleAttrs(el);
                return {
                    type: 'image',
                    src,
                    alt,
                    ...(caption ? { caption } : {}),
                    ...(width && Number.isFinite(width) ? { width } : {}),
                    ...(figStyle.align ? { align: figStyle.align } : {}),
                    children: [],
                };
            }
        }

        if (tag === 'img') {
            const src = el.getAttribute('src') || '';
            const alt = el.getAttribute('alt') || '';
            const wAttr = el.getAttribute('width');
            const width = wAttr ? parseInt(wAttr, 10) : undefined;
            return {
                type: 'image',
                src,
                alt,
                ...(width && Number.isFinite(width) ? { width } : {}),
                children: [],
            };
        }

        if (tag === 'table') {
            const rows: ElementNode[] = [];
            const colAlignments: ('left' | 'center' | 'right' | null)[] = [];
            const trEls = Array.from(el.querySelectorAll('tr'));
            for (const trEl of trEls) {
                const cells: ElementNode[] = [];
                let rowIsHeader = trEl.parentElement?.tagName.toLowerCase() === 'thead';
                const cellEls = Array.from(trEl.children).filter((c) => {
                    const t = c.tagName.toLowerCase();
                    return t === 'th' || t === 'td';
                }) as HTMLElement[];

                cellEls.forEach((cellEl, colIdx) => {
                    const isHeader = cellEl.tagName.toLowerCase() === 'th' || rowIsHeader;
                    if (cellEl.tagName.toLowerCase() === 'th') rowIsHeader = true;
                    const cellStyle = parseBlockStyleAttrs(cellEl);
                    const cellAlign =
                        cellStyle.align === 'left' || cellStyle.align === 'center' || cellStyle.align === 'right'
                            ? cellStyle.align
                            : undefined;

                    if (colIdx >= colAlignments.length) {
                        colAlignments.push(cellAlign ?? null);
                    } else if (!colAlignments[colIdx] && cellAlign) {
                        colAlignments[colIdx] = cellAlign;
                    }

                    const cellChildren: CanonicalNode[] = [];
                    cellEl.childNodes.forEach((child) => {
                        if (child.nodeType === Node.ELEMENT_NODE && (child as HTMLElement).tagName.toLowerCase() === 'p') {
                            if (cellChildren.length > 0) cellChildren.push({ type: 'text', text: '\n' });
                            cellChildren.push(...this.parseInlineNodes(child, [], undefined, footnotes));
                        } else {
                            cellChildren.push(...this.parseInlineNodes(child, [], undefined, footnotes));
                        }
                    });

                    cells.push({
                        type: 'tablecell',
                        ...(isHeader ? { isHeader: true } : {}),
                        ...(cellAlign ? { align: cellAlign } : {}),
                        children: cellChildren,
                    });
                });

                rows.push({
                    type: 'tablerow',
                    ...(rowIsHeader ? { isHeader: true } : {}),
                    children: cells,
                });
            }
            return {
                type: 'table',
                ...(colAlignments.some(Boolean) ? { colAlignments } : {}),
                children: rows,
            };
        }

        const blockStyle = parseBlockStyleAttrs(el);

        if (/^h[1-6]$/.test(tag)) {
            const level = parseInt(tag[1], 10);
            const headingId = el.getAttribute('id') || undefined;
            return {
                type: 'heading',
                level,
                ...(headingId ? { id: headingId } : {}),
                ...blockStyle,
                children: this.parseInlineNodes(el, [], undefined, footnotes),
            };
        }

        if (tag === 'blockquote') {
            const inlineChildren: CanonicalNode[] = [];
            el.childNodes.forEach((child) => {
                inlineChildren.push(...this.parseInlineNodes(child, [], undefined, footnotes));
            });
            return {
                type: 'quote',
                ...blockStyle,
                children: inlineChildren,
            };
        }

        if (tag === 'pre') {
            const codeEl = el.querySelector('code');
            const codeText = codeEl ? (codeEl.textContent ?? '') : (el.textContent ?? '');
            const classMatch = codeEl?.className.match(/language-([\w-]+)/);
            const lang = el.getAttribute('data-language') || classMatch?.[1] || undefined;
            return {
                type: 'codeblock',
                ...(lang ? { language: lang } : {}),
                children: codeText ? [{ type: 'text', text: codeText }] : [],
            };
        }

        if (tag === 'ul' || tag === 'ol') {
            return this.parseListElement(el, footnotes);
        }

        if (tag === 'div' || tag === 'section' || tag === 'article') {
            const nested: ElementNode[] = [];
            el.childNodes.forEach((child) => {
                const parsed = this.parseBlockNode(child, footnotes);
                if (parsed) {
                    if (Array.isArray(parsed)) nested.push(...parsed);
                    else nested.push(parsed);
                }
            });
            if (nested.length > 0) return nested;
        }

        const inlineChildren = this.parseInlineNodes(el, [], undefined, footnotes);
        return {
            type: 'paragraph',
            ...blockStyle,
            children: inlineChildren,
        };
    }

    async export(document: CanonicalDocument): Promise<string> {
        const bodyHtml = document.children.map((n) => this.serializeNode(n, document)).join('\n');

        const fnEntries = new Map<string, string>();
        if (document.meta?.footnotes) {
            for (const [id, nodes] of Object.entries(document.meta.footnotes)) {
                fnEntries.set(id, nodes.map((n) => this.serializeInline(n)).join(''));
            }
        }
        const collectInlineFns = (nodes: CanonicalNode[]) => {
            for (const n of nodes) {
                if (n.type === 'footnote_ref') {
                    if (!fnEntries.has(n.id) || (n.content && !fnEntries.get(n.id))) {
                        fnEntries.set(n.id, escapeHtmlText(n.content || ''));
                    }
                } else if ('children' in n && Array.isArray(n.children)) {
                    collectInlineFns(n.children);
                }
            }
        };
        collectInlineFns(document.children);

        const fnSection =
            fnEntries.size > 0
                ? `\n<section class="footnotes">\n<ol>\n${Array.from(fnEntries.entries())
                      .map(([id, html]) => `<li id="fn-${escapeHtmlAttr(id)}">${html}</li>`)
                      .join('\n')}\n</ol>\n</section>`
                : '';

        return `<!DOCTYPE html>\n<html>\n<head>\n<meta charset="utf-8">\n</head>\n<body>\n${bodyHtml}${fnSection}\n</body>\n</html>`;
    }

    private serializeStyleAttrs(node: ElementNode): string {
        const styles: string[] = [];
        if (node.align) styles.push(`text-align: ${node.align}`);
        if (typeof node.indent === 'number' && node.indent > 0) {
            styles.push(`margin-left: ${node.indent * 2}rem`);
        }
        if (typeof node.lineHeight === 'number' && node.lineHeight > 0) {
            styles.push(`line-height: ${node.lineHeight}`);
        }
        return styles.length > 0 ? ` style="${escapeHtmlAttr(styles.join('; '))}"` : '';
    }

    private serializeInline(n: CanonicalNode): string {
        if (n.type === 'text') {
            let txt = escapeHtmlText(n.text);
            if (n.marks?.includes('code')) txt = `<code>${txt}</code>`;
            if (n.marks?.includes('subscript')) txt = `<sub>${txt}</sub>`;
            if (n.marks?.includes('superscript')) txt = `<sup>${txt}</sup>`;
            if (n.marks?.includes('strikethrough')) txt = `<s>${txt}</s>`;
            if (n.marks?.includes('underline')) txt = `<u>${txt}</u>`;
            if (n.marks?.includes('italic')) txt = `<em>${txt}</em>`;
            if (n.marks?.includes('bold')) txt = `<strong>${txt}</strong>`;
            if (n.marks?.includes('highlight')) {
                const bg = n.style?.backgroundColor;
                txt = bg
                    ? `<mark style="background-color: ${escapeHtmlAttr(bg)}">${txt}</mark>`
                    : `<mark>${txt}</mark>`;
            }
            const spanStyles: string[] = [];
            if (n.style?.fontFamily) spanStyles.push(`font-family: ${n.style.fontFamily}`);
            if (n.style?.fontSize) spanStyles.push(`font-size: ${n.style.fontSize}`);
            if (n.style?.color) spanStyles.push(`color: ${n.style.color}`);
            if (n.style?.backgroundColor && !n.marks?.includes('highlight')) {
                spanStyles.push(`background-color: ${n.style.backgroundColor}`);
            }
            if (spanStyles.length > 0) {
                txt = `<span style="${escapeHtmlAttr(spanStyles.join('; '))}">${txt}</span>`;
            }
            return txt;
        }
        if (n.type === 'link') {
            const inner = (n.children || []).map((c) => this.serializeInline(c)).join('');
            const href = escapeHtmlAttr(sanitizeUrl(n.url));
            const titleAttr = n.title ? ` title="${escapeHtmlAttr(n.title)}"` : '';
            return `<a href="${href}"${titleAttr}>${inner}</a>`;
        }
        if (n.type === 'bookmark') {
            const labelAttr = n.label ? ` data-bookmark="${escapeHtmlAttr(n.label)}"` : '';
            return `<a id="${escapeHtmlAttr(n.id)}"${labelAttr}></a>`;
        }
        if (n.type === 'footnote_ref') {
            return `<sup class="footnote-ref"><a href="#fn-${escapeHtmlAttr(n.id)}">[${escapeHtmlText(n.id)}]</a></sup>`;
        }
        if ('children' in n && Array.isArray(n.children)) {
            return n.children.map((c) => this.serializeInline(c)).join('');
        }
        return '';
    }

    private serializeList(node: ElementNode): string {
        const isChecklist = node.listType === 'check';
        const tag = node.listType === 'number' ? 'ol' : 'ul';
        const listAttr = isChecklist ? ' data-type="checklist"' : '';
        const items = (node.children || [])
            .map((li) => {
                if (li.type !== 'listitem') return '';
                const inner = (li.children || [])
                    .map((child) =>
                        child.type === 'list'
                            ? this.serializeList(child)
                            : this.serializeInline(child),
                    )
                    .join('');
                if (isChecklist) {
                    const checkedBool = Boolean(li.checked);
                    return `<li data-checked="${checkedBool}"><input type="checkbox"${checkedBool ? ' checked' : ''} disabled /> ${inner}</li>`;
                }
                return `<li>${inner}</li>`;
            })
            .filter(Boolean)
            .join('\n');
        return `<${tag}${listAttr}>\n${items}\n</${tag}>`;
    }

    private serializeNode(node: ElementNode, document?: CanonicalDocument): string {
        if (node.type === 'hr') {
            return '<hr />';
        }
        if (node.type === 'pagebreak') {
            return '<div class="page-break" data-page-break="true" style="page-break-after: always;"></div>';
        }
        if (node.type === 'toc') {
            const maxDepth = node.maxDepth ?? 6;
            const items: string[] = [];
            for (const child of document?.children || []) {
                if (child.type === 'heading' && (child.level || 1) <= maxDepth) {
                    const txt = extractNodeText(child).trim();
                    if (txt) {
                        const slug =
                            txt
                                .toLowerCase()
                                .replace(/[^a-z0-9\s-]/g, '')
                                .replace(/\s+/g, '-') || 'section';
                        items.push(`<li><a href="#${escapeHtmlAttr(slug)}">${escapeHtmlText(txt)}</a></li>`);
                    }
                }
            }
            return `<nav class="table-of-contents" data-toc="true">\n<ul>\n${items.join('\n')}\n</ul>\n</nav>`;
        }
        if (node.type === 'image') {
            const srcAttr = escapeHtmlAttr(sanitizeUrl(node.src || ''));
            const altAttr = escapeHtmlAttr(node.alt || '');
            const widthAttr = node.width ? ` width="${node.width}"` : '';
            const figStyle = node.align ? ` style="text-align: ${node.align}"` : '';
            const imgHtml = `<img src="${srcAttr}" alt="${altAttr}"${widthAttr} />`;
            if (node.caption) {
                return `<figure${figStyle}>${imgHtml}<figcaption>${escapeHtmlText(node.caption)}</figcaption></figure>`;
            }
            return `<figure${figStyle}>${imgHtml}</figure>`;
        }
        if (node.type === 'callout') {
            const cType = node.calloutType || 'note';
            const inner = (node.children || []).map((c) => {
                if (c.type === 'text') return `<p>${escapeHtmlText(c.text)}</p>`;
                if ('children' in c) return this.serializeNode(c as ElementNode);
                return '';
            }).join('\n');
            return `<aside data-callout="${escapeHtmlAttr(cType)}" class="doc-callout doc-callout-${escapeHtmlAttr(cType)}">\n${inner}\n</aside>`;
        }
        if (node.type === 'table') {
            const rows = (node.children || []).filter((r) => r.type === 'tablerow') as ElementNode[];
            const headerRows = rows.filter((r) => r.isHeader);
            const bodyRows = rows.filter((r) => !r.isHeader);
            const renderRow = (r: ElementNode, defaultTag: 'th' | 'td') => {
                const cells = (r.children || [])
                    .map((cell) => {
                        if (cell.type !== 'tablecell') return '';
                        const tag = cell.isHeader ? 'th' : defaultTag;
                        const styles: string[] = [];
                        if (cell.align) styles.push(`text-align: ${cell.align}`);
                        if (cell.backgroundColor) styles.push(`background-color: ${cell.backgroundColor}`);
                        const styleStr = styles.length > 0 ? ` style="${escapeHtmlAttr(styles.join('; '))}"` : '';
                        const inner = (cell.children || []).map((c) => this.serializeInline(c)).join('');
                        return `<${tag}${styleStr}>${inner}</${tag}>`;
                    })
                    .join('');
                return `<tr>${cells}</tr>`;
            };
            const thead = headerRows.length > 0
                ? `<thead>\n${headerRows.map((r) => renderRow(r, 'th')).join('\n')}\n</thead>\n`
                : '';
            const tbody = `<tbody>\n${bodyRows.map((r) => renderRow(r, 'td')).join('\n')}\n</tbody>`;
            return `<table>\n${thead}${tbody}\n</table>`;
        }
        if (node.type === 'raw') {
            return node.raw || '';
        }

        const styleAttr = this.serializeStyleAttrs(node);
        const content = (node.children || []).map((c) => this.serializeInline(c)).join('');

        if (node.type === 'heading') {
            const lvl = Math.min(6, Math.max(1, node.level || 1));
            const idAttr = node.id ? ` id="${escapeHtmlAttr(node.id)}"` : '';
            return `<h${lvl}${idAttr}${styleAttr}>${content}</h${lvl}>`;
        }
        if (node.type === 'quote') {
            return `<blockquote${styleAttr}>${content}</blockquote>`;
        }
        if (node.type === 'codeblock') {
            const rawCode = (node.children || [])
                .map((c) => (c.type === 'text' ? escapeHtmlText(c.text) : ''))
                .join('');
            const langClass = node.language
                ? ` class="language-${escapeHtmlAttr(node.language)}"`
                : '';
            return `<pre><code${langClass}>${rawCode}</code></pre>`;
        }
        if (node.type === 'list') {
            return this.serializeList(node);
        }

        return `<p${styleAttr}>${content}</p>`;
    }
}
