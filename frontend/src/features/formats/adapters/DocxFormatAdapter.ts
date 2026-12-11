import mammoth from 'mammoth';
import {
    AlignmentType,
    Bookmark,
    BorderStyle,
    Document,
    ExternalHyperlink,
    FootnoteReferenceRun,
    HeadingLevel,
    ImageRun,
    InternalHyperlink,
    LevelFormat,
    Packer,
    PageBreak,
    Paragraph,
    ShadingType,
    Table,
    TableCell,
    TableOfContents,
    TableRow,
    TextRun,
    WidthType,
    type ParagraphChild,
} from 'docx';
import { readWorkspaceAssetBytes } from '../../../core/filesystem/WorkspaceAssetManager';
import {
    createEmptyDocument,
    type CanonicalDocument,
    type CanonicalNode,
    type ElementNode,
    type Mark,
    type TextAlign,
    type TextNode,
    type TextStyle,
} from '../CanonicalDocument';
import {
    inputToArrayBuffer,
    type DocumentFormatAdapter,
    type FormatInputData,
} from '../FormatAdapter';
import { HtmlFormatAdapter } from './HtmlFormatAdapter';

const HEADING_LEVEL_MAP: Record<number, (typeof HeadingLevel)[keyof typeof HeadingLevel]> = {
    1: HeadingLevel.HEADING_1,
    2: HeadingLevel.HEADING_2,
    3: HeadingLevel.HEADING_3,
    4: HeadingLevel.HEADING_4,
    5: HeadingLevel.HEADING_5,
    6: HeadingLevel.HEADING_6,
};

const ALIGNMENT_MAP: Record<TextAlign, (typeof AlignmentType)[keyof typeof AlignmentType]> = {
    left: AlignmentType.LEFT,
    center: AlignmentType.CENTER,
    right: AlignmentType.RIGHT,
    justify: AlignmentType.JUSTIFIED,
};

const MAMMOTH_STYLE_MAP = [
    'u => u',
    'strike => s',
    'sub => sub',
    'sup => sup',
    'p.Quote => blockquote:fresh',
    'p.IntenseQuote => blockquote:fresh',
    "p[style-name='Quote'] => blockquote:fresh",
    "p[style-name='Intense Quote'] => blockquote:fresh",
    "p[style-name='Block Text'] => blockquote:fresh",
    'p.CodeBlock => pre:fresh',
    "p[style-name='Code Block'] => pre:fresh",
    "p[style-name='HTML Preformatted'] => pre:fresh",
    'r.InlineCode => code',
    "r[style-name='Inline Code'] => code",
    "r[style-name='HTML Code'] => code",
];

function cssColorToHex(raw?: string): string | undefined {
    if (!raw) return undefined;
    const trimmed = raw.trim();
    const hex6 = /^#([0-9a-fA-F]{6})$/.exec(trimmed);
    if (hex6) return hex6[1].toUpperCase();
    const hex3 = /^#([0-9a-fA-F]{3})$/.exec(trimmed);
    if (hex3) {
        const [r, g, b] = hex3[1].split('');
        return `${r}${r}${g}${g}${b}${b}`.toUpperCase();
    }
    const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(trimmed);
    if (rgb) {
        const toHex = (n: string) =>
            Math.min(255, Math.max(0, parseInt(n, 10)))
                .toString(16)
                .padStart(2, '0')
                .toUpperCase();
        return `${toHex(rgb[1])}${toHex(rgb[2])}${toHex(rgb[3])}`;
    }
    return undefined;
}

function cssFontSizeToHalfPoints(raw?: string): number | undefined {
    if (!raw) return undefined;
    const m = /^(\d+(?:\.\d+)?)\s*(pt|px)?$/i.exec(raw.trim());
    if (!m) return undefined;
    const val = parseFloat(m[1]);
    if (!Number.isFinite(val) || val <= 0) return undefined;
    const unit = (m[2] || 'pt').toLowerCase();
    const pt = unit === 'px' ? val * 0.75 : val;
    return Math.round(pt * 2);
}

function primaryFontName(raw?: string): string | undefined {
    if (!raw) return undefined;
    const first = raw.split(',')[0]?.trim().replace(/^['"]|['"]$/g, '');
    return first || undefined;
}

export class DocxFormatAdapter implements DocumentFormatAdapter {
    id = 'docx';
    name = 'Word Document';
    extensions = ['.docx'];
    mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    isBinary = true;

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

    private htmlAdapter = new HtmlFormatAdapter();

    async import(input: FormatInputData): Promise<CanonicalDocument> {
        const arrayBuffer = await inputToArrayBuffer(input);
        if (!arrayBuffer || arrayBuffer.byteLength === 0) {
            return createEmptyDocument();
        }

        const mammothInput = {
            arrayBuffer,
            buffer: arrayBuffer as unknown as Buffer,
        };

        const result = await mammoth.convertToHtml(mammothInput, {
            styleMap: MAMMOTH_STYLE_MAP,
        });

        return await this.htmlAdapter.import(result.value);
    }

    async export(document: CanonicalDocument): Promise<Uint8Array> {
        const footnoteNumericMap = new Map<string, number>();
        const docxFootnotes: Record<string, { children: Paragraph[] }> = {};
        let nextFnNum = 1;

        const registerFootnote = (id: string, fallbackContent?: string) => {
            if (!footnoteNumericMap.has(id)) {
                const num = nextFnNum++;
                footnoteNumericMap.set(id, num);
                const metaNodes = document.meta?.footnotes?.[id];
                const text =
                    metaNodes && metaNodes.length > 0
                        ? metaNodes.map((n) => (n.type === 'text' ? n.text : '')).join('')
                        : fallbackContent || '';
                docxFootnotes[String(num)] = {
                    children: [new Paragraph({ children: [new TextRun({ text })] })],
                };
            }
        };

        const scanFootnotes = (nodes: CanonicalNode[]) => {
            for (const n of nodes) {
                if (n.type === 'footnote_ref') {
                    registerFootnote(n.id, n.content);
                } else if ('children' in n && Array.isArray(n.children)) {
                    scanFootnotes(n.children);
                }
            }
        };
        scanFootnotes(document.children);

        const bodyElements: (Paragraph | Table | TableOfContents)[] = [];

        for (const block of document.children) {
            bodyElements.push(...(await this.convertBlockToDocxElements(block, footnoteNumericMap)));
        }

        const defaultFont = primaryFontName(document.meta?.defaultFontFamily);
        const defaultHalfPoints = cssFontSizeToHalfPoints(document.meta?.defaultFontSize);

        const doc = new Document({
            ...(Object.keys(docxFootnotes).length > 0 ? { footnotes: docxFootnotes } : {}),
            numbering: {
                config: [
                    {
                        reference: 'ordered-list',
                        levels: [0, 1, 2, 3, 4].map((lvl) => ({
                            level: lvl,
                            format: LevelFormat.DECIMAL,
                            text: `%${lvl + 1}.`,
                            alignment: AlignmentType.START,
                            style: {
                                paragraph: {
                                    indent: { left: 720 * (lvl + 1), hanging: 360 },
                                },
                            },
                        })),
                    },
                ],
            },
            styles: {
                ...(defaultFont || defaultHalfPoints
                    ? {
                          default: {
                              document: {
                                  run: {
                                      ...(defaultFont ? { font: defaultFont } : {}),
                                      ...(defaultHalfPoints ? { size: defaultHalfPoints } : {}),
                                  },
                              },
                          },
                      }
                    : {}),
                paragraphStyles: [
                    {
                        id: 'Quote',
                        name: 'Quote',
                        basedOn: 'Normal',
                        next: 'Normal',
                        run: { italics: true },
                    },
                    {
                        id: 'CodeBlock',
                        name: 'Code Block',
                        basedOn: 'Normal',
                        next: 'Normal',
                        run: { font: 'Courier New' },
                    },
                ],
                characterStyles: [
                    {
                        id: 'InlineCode',
                        name: 'Inline Code',
                        basedOn: 'DefaultParagraphFont',
                        run: { font: 'Courier New' },
                    },
                ],
            },
            sections: [
                {
                    children: bodyElements.length > 0 ? bodyElements : [new Paragraph({})],
                },
            ],
        });

        const arrayBuffer = await Packer.toArrayBuffer(doc);
        return new Uint8Array(arrayBuffer);
    }

    private buildTextRun(
        tn: TextNode,
        inheritedMarks: Mark[] = [],
        inheritedStyle?: TextStyle,
        isLinkRun = false,
    ): TextRun {
        const marks = Array.from(new Set([...inheritedMarks, ...(tn.marks ?? [])]));
        const style = { ...(inheritedStyle || {}), ...(tn.style || {}) };
        const colorHex = cssColorToHex(style.color) || (isLinkRun ? '1A73E8' : undefined);
        const bgHex = cssColorToHex(style.backgroundColor);
        const font = primaryFontName(style.fontFamily);
        const size = cssFontSizeToHalfPoints(style.fontSize);

        return new TextRun({
            text: tn.text,
            bold: marks.includes('bold') || undefined,
            italics: marks.includes('italic') || undefined,
            underline:
                marks.includes('underline') || isLinkRun ? {} : undefined,
            strike: marks.includes('strikethrough') || undefined,
            subScript: marks.includes('subscript') || undefined,
            superScript: marks.includes('superscript') || undefined,
            style: marks.includes('code') ? 'InlineCode' : undefined,
            ...(font ? { font } : {}),
            ...(size ? { size } : {}),
            ...(colorHex ? { color: colorHex } : {}),
            ...(bgHex
                ? { shading: { type: ShadingType.CLEAR, fill: bgHex } }
                : marks.includes('highlight')
                  ? { highlight: 'yellow' }
                  : {}),
        });
    }

    private flattenInlineToRuns(
        nodes: CanonicalNode[],
        inheritedMarks: Mark[] = [],
        isLinkRun = false,
    ): TextRun[] {
        const runs: TextRun[] = [];
        for (const n of nodes) {
            if (n.type === 'text') {
                runs.push(this.buildTextRun(n, inheritedMarks, undefined, isLinkRun));
            } else if ('children' in n && Array.isArray(n.children)) {
                runs.push(...this.flattenInlineToRuns(n.children, inheritedMarks, isLinkRun));
            }
        }
        return runs;
    }

    private buildParagraphChildren(
        nodes: CanonicalNode[],
        footnoteNumericMap?: Map<string, number>,
    ): ParagraphChild[] {
        const children: ParagraphChild[] = [];
        for (const node of nodes) {
            if (node.type === 'text') {
                children.push(this.buildTextRun(node));
            } else if (node.type === 'link') {
                const linkRuns = this.flattenInlineToRuns(node.children || [], [], true);
                const safeRuns = linkRuns.length > 0 ? linkRuns : [new TextRun({ text: node.url })];
                if (node.url.startsWith('#')) {
                    children.push(
                        new InternalHyperlink({
                            anchor: node.url.slice(1),
                            children: safeRuns,
                        }),
                    );
                } else {
                    children.push(
                        new ExternalHyperlink({
                            link: node.url,
                            children: safeRuns,
                        }),
                    );
                }
            } else if (node.type === 'bookmark') {
                children.push(
                    new Bookmark({
                        id: node.id,
                        children: [new TextRun({ text: '' })],
                    }),
                );
            } else if (node.type === 'footnote_ref') {
                const numId = footnoteNumericMap?.get(node.id);
                if (numId !== undefined) {
                    children.push(new FootnoteReferenceRun(numId));
                } else {
                    children.push(new TextRun({ text: `[${node.id}]`, superScript: true }));
                }
            } else if ('children' in node && Array.isArray(node.children)) {
                children.push(...this.buildParagraphChildren(node.children, footnoteNumericMap));
            }
        }
        return children;
    }

    private buildParagraphOptions(block: ElementNode) {
        const alignment = block.align ? ALIGNMENT_MAP[block.align] : undefined;
        const indent =
            typeof block.indent === 'number' && block.indent > 0
                ? { left: block.indent * 720 }
                : undefined;
        const spacing =
            typeof block.lineHeight === 'number' && block.lineHeight > 0
                ? { line: Math.round(block.lineHeight * 240) }
                : undefined;
        return {
            ...(alignment ? { alignment } : {}),
            ...(indent ? { indent } : {}),
            ...(spacing ? { spacing } : {}),
        };
    }

    private convertListToParagraphs(
        block: ElementNode,
        depth = 0,
        footnoteNumericMap?: Map<string, number>,
    ): Paragraph[] {
        const listType = block.listType || 'bullet';
        const clampedLevel = Math.min(4, Math.max(0, depth));
        const paragraphs: Paragraph[] = [];

        for (const item of block.children || []) {
            if (item.type !== 'listitem') continue;

            const inlineNodes: CanonicalNode[] = [];
            const nestedLists: ElementNode[] = [];
            for (const child of item.children || []) {
                if (child.type === 'list') {
                    nestedLists.push(child);
                } else {
                    inlineNodes.push(child);
                }
            }

            if (listType === 'check') {
                const prefixRun = new TextRun({ text: item.checked ? '☑ ' : '☐ ' });
                paragraphs.push(
                    new Paragraph({
                        indent: { left: 720 * (clampedLevel + 1), hanging: 360 },
                        children: [prefixRun, ...this.buildParagraphChildren(inlineNodes, footnoteNumericMap)],
                    }),
                );
            } else if (listType === 'number') {
                paragraphs.push(
                    new Paragraph({
                        numbering: { reference: 'ordered-list', level: clampedLevel },
                        children: this.buildParagraphChildren(inlineNodes, footnoteNumericMap),
                    }),
                );
            } else {
                paragraphs.push(
                    new Paragraph({
                        bullet: { level: clampedLevel },
                        children: this.buildParagraphChildren(inlineNodes, footnoteNumericMap),
                    }),
                );
            }

            for (const nested of nestedLists) {
                paragraphs.push(...this.convertListToParagraphs(nested, depth + 1, footnoteNumericMap));
            }
        }

        return paragraphs;
    }

    private async convertBlockToDocxElements(
        block: ElementNode,
        footnoteNumericMap?: Map<string, number>,
    ): Promise<(Paragraph | Table | TableOfContents)[]> {
        if (block.type === 'pagebreak') {
            return [new Paragraph({ children: [new PageBreak()] })];
        }
        if (block.type === 'toc') {
            const maxLvl = Math.min(6, Math.max(1, block.maxDepth ?? 6));
            return [
                new TableOfContents('Table of Contents', {
                    hyperlink: true,
                    headingStyleRange: `1-${maxLvl}`,
                }),
            ];
        }

        if (block.type === 'image') {
            const bytes = block.src ? await readWorkspaceAssetBytes(block.src) : null;
            if (bytes && bytes.byteLength > 0) {
                const lower = (block.src || '').toLowerCase();
                const imgType: 'jpg' | 'png' | 'gif' | 'bmp' =
                    lower.includes('.jpg') || lower.includes('.jpeg') || lower.startsWith('data:image/jpeg')
                        ? 'jpg'
                        : lower.includes('.gif') || lower.startsWith('data:image/gif')
                          ? 'gif'
                          : 'png';
                const w = block.width || 420;
                const h = Math.round(w * 0.66);
                const alignment = block.align ? ALIGNMENT_MAP[block.align] : undefined;
                const out: Paragraph[] = [
                    new Paragraph({
                        ...(alignment ? { alignment } : {}),
                        children: [
                            new ImageRun({
                                type: imgType,
                                data: bytes,
                                transformation: { width: w, height: h },
                                altText: {
                                    title: block.alt || 'Image',
                                    description: block.caption || block.alt || 'Image',
                                    name: block.alt || 'image',
                                },
                            }),
                        ],
                    }),
                ];
                if (block.caption) {
                    out.push(
                        new Paragraph({
                            ...(alignment ? { alignment } : {}),
                            children: [new TextRun({ text: block.caption, italics: true, color: '666666' })],
                        }),
                    );
                }
                return out;
            }
            return [
                new Paragraph({
                    children: [new TextRun({ text: block.alt ? `[Image: ${block.alt}]` : '[Image]', italics: true })],
                }),
            ];
        }

        if (block.type === 'callout') {
            const tag = (block.calloutType || 'note').toUpperCase();
            const colorMap: Record<string, string> = {
                NOTE: '1A73E8',
                TIP: '16A34A',
                IMPORTANT: '9333EA',
                WARNING: 'D97706',
                CAUTION: 'DC2626',
            };
            const borderHex = colorMap[tag] || '1A73E8';
            const innerParagraphs: Paragraph[] = [
                new Paragraph({
                    children: [new TextRun({ text: tag, bold: true, color: borderHex })],
                }),
            ];
            for (const c of block.children || []) {
                if (c.type === 'text') {
                    innerParagraphs.push(new Paragraph({ children: [this.buildTextRun(c)] }));
                } else {
                    innerParagraphs.push(...this.convertBlockToParagraphs(c as ElementNode, footnoteNumericMap));
                }
            }
            return [
                new Table({
                    width: { size: 100, type: WidthType.PERCENTAGE },
                    rows: [
                        new TableRow({
                            children: [
                                new TableCell({
                                    shading: { type: ShadingType.CLEAR, fill: 'F8F9FA' },
                                    borders: {
                                        left: { style: BorderStyle.SINGLE, size: 18, color: borderHex },
                                        top: { style: BorderStyle.NONE },
                                        right: { style: BorderStyle.NONE },
                                        bottom: { style: BorderStyle.NONE },
                                    },
                                    children: innerParagraphs,
                                }),
                            ],
                        }),
                    ],
                }),
            ];
        }

        if (block.type === 'table') {
            const rows = (block.children || []).filter((r) => r.type === 'tablerow') as ElementNode[];
            if (rows.length === 0) return [];
            const colAligns = block.colAlignments || [];
            const docxRows = rows.map((row) => {
                const isHeaderRow = Boolean(row.isHeader);
                const cells = (row.children || []).filter((c) => c.type === 'tablecell') as ElementNode[];
                const docxCells = cells.map((cell, colIdx) => {
                    const isHeader = Boolean(cell.isHeader || isHeaderRow);
                    const cellAlign = cell.align || colAligns[colIdx] || undefined;
                    const alignment = cellAlign ? ALIGNMENT_MAP[cellAlign] : undefined;
                    const fillHex =
                        cssColorToHex(cell.backgroundColor) || (isHeader ? 'F1F3F4' : undefined);
                    return new TableCell({
                        ...(fillHex ? { shading: { type: ShadingType.CLEAR, fill: fillHex } } : {}),
                        children: [
                            new Paragraph({
                                ...(alignment ? { alignment } : {}),
                                children: this.buildParagraphChildren(cell.children || [], footnoteNumericMap),
                            }),
                        ],
                    });
                });
                return new TableRow({
                    tableHeader: isHeaderRow,
                    children: docxCells.length > 0 ? docxCells : [new TableCell({ children: [new Paragraph({})] })],
                });
            });
            return [
                new Table({
                    width: { size: 100, type: WidthType.PERCENTAGE },
                    rows: docxRows,
                }),
            ];
        }

        return this.convertBlockToParagraphs(block, footnoteNumericMap);
    }

    private convertBlockToParagraphs(
        block: ElementNode,
        footnoteNumericMap?: Map<string, number>,
    ): Paragraph[] {
        if (block.type === 'hr') {
            return [
                new Paragraph({
                    border: {
                        bottom: {
                            color: 'CCCCCC',
                            space: 1,
                            style: BorderStyle.SINGLE,
                            size: 6,
                        },
                    },
                    children: [],
                }),
            ];
        }

        const commonOpts = this.buildParagraphOptions(block);

        if (block.type === 'heading') {
            const level = Math.min(6, Math.max(1, block.level || 1));
            return [
                new Paragraph({
                    heading: HEADING_LEVEL_MAP[level] ?? HeadingLevel.HEADING_1,
                    ...commonOpts,
                    children: this.buildParagraphChildren(block.children, footnoteNumericMap),
                }),
            ];
        }

        if (block.type === 'quote') {
            return [
                new Paragraph({
                    style: 'Quote',
                    ...commonOpts,
                    children: this.buildParagraphChildren(block.children, footnoteNumericMap),
                }),
            ];
        }

        if (block.type === 'codeblock') {
            return [
                new Paragraph({
                    style: 'CodeBlock',
                    ...commonOpts,
                    children: this.buildParagraphChildren(block.children, footnoteNumericMap),
                }),
            ];
        }

        if (block.type === 'list') {
            return this.convertListToParagraphs(block, 0, footnoteNumericMap);
        }

        return [
            new Paragraph({
                ...commonOpts,
                children: this.buildParagraphChildren(block.children, footnoteNumericMap),
            }),
        ];
    }
}
