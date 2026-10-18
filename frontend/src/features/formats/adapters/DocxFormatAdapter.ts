import mammoth from 'mammoth';
import {
    AlignmentType,
    Document,
    HeadingLevel,
    LevelFormat,
    Packer,
    Paragraph,
    TextRun,
} from 'docx';
import {
    createEmptyDocument,
    type CanonicalDocument,
    type ElementNode,
    type Mark,
    type TextNode,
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

const MAMMOTH_STYLE_MAP = [
    'u => u',
    'strike => s',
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
        supportsImages: false,
        supportsTables: false,
    };

    fidelity = 'HIGH' as const;

    private htmlAdapter = new HtmlFormatAdapter();

    async import(input: FormatInputData): Promise<CanonicalDocument> {
        const arrayBuffer = await inputToArrayBuffer(input);
        if (!arrayBuffer || arrayBuffer.byteLength === 0) {
            return createEmptyDocument();
        }

        // Provide both arrayBuffer (browser build) and buffer (Node/Vitest build)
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
        const paragraphs: Paragraph[] = [];

        for (const block of document.children) {
            paragraphs.push(...this.convertBlockToParagraphs(block));
        }

        const doc = new Document({
            numbering: {
                config: [
                    {
                        reference: 'ordered-list',
                        levels: [
                            {
                                level: 0,
                                format: LevelFormat.DECIMAL,
                                text: '%1.',
                                alignment: AlignmentType.START,
                            },
                        ],
                    },
                ],
            },
            styles: {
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
                    children: paragraphs.length > 0 ? paragraphs : [new Paragraph({})],
                },
            ],
        });

        const arrayBuffer = await Packer.toArrayBuffer(doc);
        return new Uint8Array(arrayBuffer);
    }

    private extractTextNodes(node: ElementNode | TextNode, inheritedMarks: Mark[] = []): TextNode[] {
        if (node.type === 'text') {
            const combined = node.marks ? [...inheritedMarks, ...node.marks] : inheritedMarks;
            return [
                {
                    type: 'text',
                    text: node.text,
                    ...(combined.length > 0 ? { marks: Array.from(new Set(combined)) } : {}),
                },
            ];
        }

        const result: TextNode[] = [];
        for (const child of node.children) {
            result.push(...this.extractTextNodes(child, inheritedMarks));
        }
        return result;
    }

    private buildTextRuns(node: ElementNode): TextRun[] {
        const textNodes = this.extractTextNodes(node);
        return textNodes.map((tn) => {
            const marks = tn.marks ?? [];
            return new TextRun({
                text: tn.text,
                bold: marks.includes('bold') || undefined,
                italics: marks.includes('italic') || undefined,
                underline: marks.includes('underline') ? {} : undefined,
                strike: marks.includes('strikethrough') || undefined,
                style: marks.includes('code') ? 'InlineCode' : undefined,
            });
        });
    }

    private convertBlockToParagraphs(block: ElementNode): Paragraph[] {
        if (block.type === 'heading') {
            const level = Math.min(6, Math.max(1, block.level || 1));
            return [
                new Paragraph({
                    heading: HEADING_LEVEL_MAP[level] ?? HeadingLevel.HEADING_1,
                    children: this.buildTextRuns(block),
                }),
            ];
        }

        if (block.type === 'quote') {
            return [
                new Paragraph({
                    style: 'Quote',
                    children: this.buildTextRuns(block),
                }),
            ];
        }

        if (block.type === 'codeblock') {
            return [
                new Paragraph({
                    style: 'CodeBlock',
                    children: this.buildTextRuns(block),
                }),
            ];
        }

        if (block.type === 'list') {
            const isOrdered = block.listType === 'number';
            const listParagraphs: Paragraph[] = [];
            for (const item of block.children) {
                if (item.type === 'listitem') {
                    listParagraphs.push(
                        new Paragraph({
                            ...(isOrdered
                                ? { numbering: { reference: 'ordered-list', level: 0 } }
                                : { bullet: { level: 0 } }),
                            children: this.buildTextRuns(item),
                        })
                    );
                }
            }
            return listParagraphs;
        }

        return [
            new Paragraph({
                children: this.buildTextRuns(block),
            }),
        ];
    }
}
