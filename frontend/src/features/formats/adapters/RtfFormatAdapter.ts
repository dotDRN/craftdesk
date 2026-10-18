import {
    createEmptyDocument,
    type CanonicalDocument,
    type ElementNode,
    type Mark,
    type TextNode,
} from '../CanonicalDocument';
import {
    inputToText,
    type DocumentFormatAdapter,
    type FormatInputData,
} from '../FormatAdapter';

interface RtfGroupState {
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strikethrough: boolean;
    code: boolean;
    ucCount: number;
    ignorable: boolean;
}

type BlockKind = 'paragraph' | 'heading' | 'quote' | 'codeblock' | 'bullet-item' | 'number-item';

const IGNORABLE_DESTINATIONS = new Set([
    'fonttbl',
    'colortbl',
    'stylesheet',
    'info',
    'pict',
    'object',
    'header',
    'footer',
    'headerl',
    'headerr',
    'footerl',
    'footerr',
    'footnote',
    'listtable',
    'listoverridetable',
    'rsidtbl',
    'generator',
    'pntext',
    'pntxtb',
    'pntxta',
]);

const CP1252_MAP: Record<number, string> = {
    0x80: '€',
    0x82: '‚',
    0x83: 'ƒ',
    0x84: '„',
    0x85: '…',
    0x86: '†',
    0x87: '‡',
    0x88: 'ˆ',
    0x89: '‰',
    0x8a: 'Š',
    0x8b: '‹',
    0x8c: 'Œ',
    0x8e: 'Ž',
    0x91: '‘',
    0x92: '’',
    0x93: '“',
    0x94: '”',
    0x95: '•',
    0x96: '–',
    0x97: '—',
    0x98: '˜',
    0x99: '™',
    0x9a: 'š',
    0x9b: '›',
    0x9c: 'œ',
    0x9e: 'ž',
    0x9f: 'Ÿ',
};

const HEADING_FONT_SIZES: Record<number, number> = {
    1: 48,
    2: 40,
    3: 32,
    4: 28,
    5: 26,
    6: 24,
};

export class RtfFormatAdapter implements DocumentFormatAdapter {
    id = 'rtf';
    name = 'Rich Text Format';
    extensions = ['.rtf'];
    mimeType = 'application/rtf';
    isBinary = false;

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

    async import(input: FormatInputData): Promise<CanonicalDocument> {
        const raw = await inputToText(input);
        const trimmed = raw.trim();
        if (!trimmed) {
            return createEmptyDocument();
        }

        // If the input isn't an RTF group, treat as plain text paragraphs
        if (!trimmed.startsWith('{\\rtf')) {
            const lines = trimmed.replace(/\r\n/g, '\n').split(/\n\n+/);
            return {
                type: 'document',
                children: lines.map((l) => ({
                    type: 'paragraph',
                    children: l ? [{ type: 'text', text: l }] : [],
                })),
            };
        }

        const rawBlocks: { kind: BlockKind; level?: number; runs: TextNode[] }[] = [];

        let currentKind: BlockKind = 'paragraph';
        let currentLevel = 1;
        let currentRuns: TextNode[] = [];
        let hasParagraphContent = false;

        const stack: RtfGroupState[] = [];
        let state: RtfGroupState = {
            bold: false,
            italic: false,
            underline: false,
            strikethrough: false,
            code: false,
            ucCount: 1,
            ignorable: false,
        };

        const appendText = (str: string) => {
            if (!str || state.ignorable) return;
            hasParagraphContent = true;

            const marks: Mark[] = [];
            if (state.bold) marks.push('bold');
            if (state.italic) marks.push('italic');
            if (state.underline) marks.push('underline');
            if (state.strikethrough) marks.push('strikethrough');
            if (state.code) marks.push('code');

            const prev = currentRuns[currentRuns.length - 1];
            const prevMarksKey = prev?.marks ? [...prev.marks].sort().join(',') : '';
            const nextMarksKey = [...marks].sort().join(',');

            if (prev && prevMarksKey === nextMarksKey) {
                prev.text += str;
            } else {
                const node: TextNode = { type: 'text', text: str };
                if (marks.length > 0) node.marks = marks;
                currentRuns.push(node);
            }
        };

        const flushParagraph = () => {
            rawBlocks.push({
                kind: currentKind,
                level: currentKind === 'heading' ? currentLevel : undefined,
                runs: currentRuns,
            });
            currentRuns = [];
            hasParagraphContent = false;
        };

        let i = 0;
        const len = trimmed.length;

        while (i < len) {
            const ch = trimmed[i];

            if (ch === '{') {
                stack.push({ ...state });
                i++;
                // Check for ignorable destination marker {\*
                if (trimmed[i] === '\\' && trimmed[i + 1] === '*') {
                    state.ignorable = true;
                    i += 2;
                }
                continue;
            }

            if (ch === '}') {
                if (stack.length > 0) {
                    state = stack.pop()!;
                }
                i++;
                continue;
            }

            if (ch === '\r' || ch === '\n') {
                i++;
                continue;
            }

            if (ch === '\\') {
                i++;
                if (i >= len) break;

                const next = trimmed[i];

                // Escaped literal characters
                if (next === '\\' || next === '{' || next === '}') {
                    appendText(next);
                    i++;
                    continue;
                }

                // Control symbols
                if (next === '~') {
                    appendText('\u00A0');
                    i++;
                    continue;
                }
                if (next === '_') {
                    appendText('\u2011');
                    i++;
                    continue;
                }
                if (next === '-') {
                    i++;
                    continue;
                }
                if (next === '*') {
                    state.ignorable = true;
                    i++;
                    continue;
                }
                if (next === '\n' || next === '\r') {
                    flushParagraph();
                    i++;
                    continue;
                }

                // Hex escape \'hh
                if (next === "'") {
                    const hex = trimmed.slice(i + 1, i + 3);
                    if (/^[0-9a-fA-F]{2}$/.test(hex)) {
                        const code = parseInt(hex, 16);
                        const decoded = CP1252_MAP[code] ?? String.fromCharCode(code);
                        appendText(decoded);
                        i += 3;
                    } else {
                        i++;
                    }
                    continue;
                }

                // Parse control word \word[[-]N][space]
                const wordStart = i;
                while (i < len && /[a-zA-Z]/.test(trimmed[i])) {
                    i++;
                }
                const word = trimmed.slice(wordStart, i);

                let paramStr = '';
                if (i < len && (trimmed[i] === '-' || /[0-9]/.test(trimmed[i]))) {
                    const numStart = i;
                    if (trimmed[i] === '-') i++;
                    while (i < len && /[0-9]/.test(trimmed[i])) {
                        i++;
                    }
                    paramStr = trimmed.slice(numStart, i);
                }

                // Optional single space delimiter after control word is consumed
                if (i < len && trimmed[i] === ' ') {
                    i++;
                }

                if (!word) continue;

                if (IGNORABLE_DESTINATIONS.has(word)) {
                    state.ignorable = true;
                    continue;
                }

                if (state.ignorable) {
                    continue;
                }

                const param = paramStr !== '' ? parseInt(paramStr, 10) : null;

                switch (word) {
                    case 'uc':
                        if (param !== null && param >= 0) {
                            state.ucCount = param;
                        }
                        break;
                    case 'u': {
                        if (param !== null) {
                            const codePoint = param < 0 ? param + 65536 : param;
                            appendText(String.fromCodePoint(codePoint));
                            // Skip ucCount replacement characters (either a single char or a \'hh escape)
                            let skipped = 0;
                            while (skipped < state.ucCount && i < len) {
                                if (trimmed[i] === '\\' && trimmed[i + 1] === "'") {
                                    i += 4;
                                } else if (trimmed[i] !== '{' && trimmed[i] !== '}' && trimmed[i] !== '\\') {
                                    i++;
                                } else {
                                    break;
                                }
                                skipped++;
                            }
                        }
                        break;
                    }
                    case 'par':
                    case 'sect':
                        flushParagraph();
                        break;
                    case 'pard':
                        currentKind = 'paragraph';
                        currentLevel = 1;
                        state.bold = false;
                        state.italic = false;
                        state.underline = false;
                        state.strikethrough = false;
                        state.code = false;
                        break;
                    case 'plain':
                        state.bold = false;
                        state.italic = false;
                        state.underline = false;
                        state.strikethrough = false;
                        state.code = false;
                        break;
                    case 'b':
                        state.bold = param !== 0;
                        break;
                    case 'i':
                        state.italic = param !== 0;
                        break;
                    case 'ul':
                        state.underline = param !== 0;
                        break;
                    case 'ulnone':
                        state.underline = false;
                        break;
                    case 'strike':
                        state.strikethrough = param !== 0;
                        break;
                    case 'f':
                        state.code = param === 1;
                        break;
                    case 's':
                        if (param !== null) {
                            if (param >= 1 && param <= 6) {
                                currentKind = 'heading';
                                currentLevel = param;
                            } else if (param === 10) {
                                currentKind = 'quote';
                            } else if (param === 11) {
                                currentKind = 'codeblock';
                            } else if (param === 12) {
                                currentKind = 'bullet-item';
                            } else if (param === 13) {
                                currentKind = 'number-item';
                            }
                        }
                        break;
                    case 'li':
                        if (param !== null && param >= 360 && currentKind === 'paragraph') {
                            currentKind = 'quote';
                        }
                        break;
                    case 'line':
                        appendText('\n');
                        break;
                    case 'tab':
                        appendText('\t');
                        break;
                    case 'emdash':
                        appendText('—');
                        break;
                    case 'endash':
                        appendText('–');
                        break;
                    case 'lquote':
                        appendText('‘');
                        break;
                    case 'rquote':
                        appendText('’');
                        break;
                    case 'ldblquote':
                        appendText('“');
                        break;
                    case 'rdblquote':
                        appendText('”');
                        break;
                    case 'bullet':
                        if (!hasParagraphContent && currentKind === 'paragraph') {
                            currentKind = 'bullet-item';
                        } else {
                            appendText('•');
                        }
                        break;
                    default:
                        break;
                }
                continue;
            }

            // Regular character
            appendText(ch);
            i++;
        }

        if (currentRuns.length > 0 || hasParagraphContent) {
            flushParagraph();
        }

        // Convert rawBlocks into CanonicalDocument ElementNodes, grouping consecutive list items
        const children: ElementNode[] = [];

        for (const blk of rawBlocks) {
            if (blk.kind === 'bullet-item' || blk.kind === 'number-item') {
                const listType = blk.kind === 'number-item' ? 'number' : 'bullet';
                // Strip leading bullet/number prefix if exported for Word compatibility
                const cleanedRuns = this.stripListPrefix(blk.runs, listType);
                const listItem: ElementNode = {
                    type: 'listitem',
                    children: cleanedRuns,
                };
                const prevBlock = children[children.length - 1];
                if (prevBlock && prevBlock.type === 'list' && prevBlock.listType === listType) {
                    prevBlock.children.push(listItem);
                } else {
                    children.push({
                        type: 'list',
                        listType,
                        children: [listItem],
                    });
                }
                continue;
            }

            if (blk.kind === 'heading') {
                children.push({
                    type: 'heading',
                    level: blk.level || 1,
                    children: blk.runs,
                });
                continue;
            }

            if (blk.kind === 'quote') {
                children.push({
                    type: 'quote',
                    children: blk.runs,
                });
                continue;
            }

            if (blk.kind === 'codeblock') {
                // Code block children have raw text without inline 'code' mark
                const cleanCodeRuns = blk.runs.map((r) => {
                    const filtered = r.marks?.filter((m) => m !== 'code');
                    return {
                        type: 'text' as const,
                        text: r.text,
                        ...(filtered && filtered.length > 0 ? { marks: filtered } : {}),
                    };
                });
                children.push({
                    type: 'codeblock',
                    children: cleanCodeRuns,
                });
                continue;
            }

            children.push({
                type: 'paragraph',
                children: blk.runs,
            });
        }

        return {
            type: 'document',
            children: children.length > 0 ? children : [{ type: 'paragraph', children: [] }],
        };
    }

    private stripListPrefix(runs: TextNode[], listType: 'bullet' | 'number'): TextNode[] {
        if (runs.length === 0) return runs;
        const first = { ...runs[0] };
        if (listType === 'bullet') {
            first.text = first.text.replace(/^(?:•\s*|\*\s+|-\s+)/, '');
        } else {
            first.text = first.text.replace(/^\d+\.\s+/, '');
        }
        const rest = runs.slice(1);
        return first.text.length > 0 ? [first, ...rest] : rest;
    }

    async export(document: CanonicalDocument): Promise<string> {
        const lines: string[] = [
            '{\\rtf1\\ansi\\ansicpg1252\\deff0\\nouicompat',
            '{\\fonttbl{\\f0\\fnil\\fcharset0 Georgia;}{\\f1\\fmodern\\fcharset0 Courier New;}}',
            '{\\stylesheet{\\s0 Normal;}{\\s1 Heading 1;}{\\s2 Heading 2;}{\\s3 Heading 3;}{\\s4 Heading 4;}{\\s5 Heading 5;}{\\s6 Heading 6;}{\\s10 Quote;}{\\s11 Code Block;}{\\s12 Bullet List;}{\\s13 Numbered List;}}',
            '\\viewkind4\\uc1',
        ];

        for (const block of document.children) {
            if (block.type === 'heading') {
                const lvl = Math.min(6, Math.max(1, block.level || 1));
                const fs = HEADING_FONT_SIZES[lvl] ?? 32;
                const inline = this.serializeInlineChildren(block.children);
                lines.push(`\\pard\\s${lvl}\\fs${fs} ${inline}\\par`);
                continue;
            }

            if (block.type === 'quote') {
                const inline = this.serializeInlineChildren(block.children);
                lines.push(`\\pard\\s10\\li720 ${inline}\\par`);
                continue;
            }

            if (block.type === 'codeblock') {
                const inline = this.serializeInlineChildren(block.children);
                lines.push(`\\pard\\s11{\\f1 ${inline}}\\par`);
                continue;
            }

            if (block.type === 'list') {
                const isOrdered = block.listType === 'number';
                let idx = 1;
                for (const item of block.children) {
                    if (item.type === 'listitem') {
                        const inline = this.serializeInlineChildren(item.children);
                        if (isOrdered) {
                            lines.push(`\\pard\\s13 ${idx}. ${inline}\\par`);
                            idx++;
                        } else {
                            lines.push(`\\pard\\s12 \\bullet  ${inline}\\par`);
                        }
                    }
                }
                continue;
            }

            const inline = this.serializeInlineChildren(block.children);
            lines.push(`\\pard ${inline}\\par`);
        }

        lines.push('}');
        return lines.join('\n');
    }

    private escapeRtfText(text: string): string {
        let out = '';
        for (let i = 0; i < text.length; i++) {
            const code = text.charCodeAt(i);
            const ch = text[i];
            if (ch === '\\' || ch === '{' || ch === '}') {
                out += `\\${ch}`;
            } else if (ch === '\n') {
                out += '\\line ';
            } else if (ch === '\t') {
                out += '\\tab ';
            } else if (code >= 0x20 && code <= 0x7e) {
                out += ch;
            } else {
                // Signed 16-bit integer for RTF \uN with '?' fallback
                const signed = code > 32767 ? code - 65536 : code;
                out += `\\u${signed}?`;
            }
        }
        return out;
    }

    private serializeInlineChildren(children: (TextNode | ElementNode)[]): string {
        return children
            .map((child) => {
                if (child.type === 'text') {
                    const escaped = this.escapeRtfText(child.text);
                    const marks = child.marks ?? [];
                    if (marks.length === 0) return escaped;

                    let prefix = '';
                    if (marks.includes('bold')) prefix += '\\b';
                    if (marks.includes('italic')) prefix += '\\i';
                    if (marks.includes('underline')) prefix += '\\ul';
                    if (marks.includes('strikethrough')) prefix += '\\strike';
                    if (marks.includes('code')) prefix += '\\f1';

                    return `{${prefix} ${escaped}}`;
                }
                if ('children' in child && Array.isArray(child.children)) {
                    return this.serializeInlineChildren(child.children);
                }
                return '';
            })
            .join('');
    }
}
