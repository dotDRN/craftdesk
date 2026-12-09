import {
    createEmptyDocument,
    extractNodeText,
    type CanonicalDocument,
    type CanonicalNode,
    type ElementNode,
    type LinkInlineNode,
    type Mark,
    type TextAlign,
    type TextNode,
    type TextStyle,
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
    subscript: boolean;
    superscript: boolean;
    color?: string;
    backgroundColor?: string;
    highlight: boolean;
    ucCount: number;
    ignorable: boolean;
}

type BlockKind =
    | 'paragraph'
    | 'heading'
    | 'quote'
    | 'codeblock'
    | 'bullet-item'
    | 'number-item'
    | 'check-unchecked'
    | 'check-checked'
    | 'hr'
    | 'pagebreak'
    | 'table-row';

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
    'bkmkstart',
    'bkmkend',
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

function parseRgbFromCssColor(raw?: string): [number, number, number] | null {
    if (!raw) return null;
    const trimmed = raw.trim();
    const hex6 = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(trimmed);
    if (hex6) {
        return [parseInt(hex6[1], 16), parseInt(hex6[2], 16), parseInt(hex6[3], 16)];
    }
    const hex3 = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/.exec(trimmed);
    if (hex3) {
        return [
            parseInt(hex3[1] + hex3[1], 16),
            parseInt(hex3[2] + hex3[2], 16),
            parseInt(hex3[3] + hex3[3], 16),
        ];
    }
    return null;
}

function rgbToHex(r: number, g: number, b: number): string {
    const h = (n: number) => Math.min(255, Math.max(0, n)).toString(16).padStart(2, '0');
    return `#${h(r)}${h(g)}${h(b)}`;
}

function parseColorTable(rtf: string): string[] {
    const idx = rtf.indexOf('{\\colortbl');
    if (idx === -1) return [];
    let depth = 0;
    let end = idx;
    for (let i = idx; i < rtf.length; i++) {
        if (rtf[i] === '{') depth++;
        else if (rtf[i] === '}') {
            depth--;
            if (depth === 0) {
                end = i;
                break;
            }
        }
    }
    const body = rtf.slice(idx + '{\\colortbl'.length, end);
    const entries = body.split(';');
    const colors: string[] = [];
    for (const entry of entries) {
        const rM = /\\red(\d+)/.exec(entry);
        const gM = /\\green(\d+)/.exec(entry);
        const bM = /\\blue(\d+)/.exec(entry);
        if (rM && gM && bM) {
            colors.push(rgbToHex(parseInt(rM[1], 10), parseInt(gM[1], 10), parseInt(bM[1], 10)));
        } else {
            colors.push('');
        }
    }
    return colors;
}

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
        supportsTables: true,
    };

    fidelity = 'HIGH' as const;

    async import(input: FormatInputData): Promise<CanonicalDocument> {
        const raw = await inputToText(input);
        const trimmed = raw.trim();
        if (!trimmed) {
            return createEmptyDocument();
        }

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

        const colorTable = parseColorTable(trimmed);

        const rawBlocks: {
            kind: BlockKind;
            level?: number;
            align?: TextAlign;
            indent?: number;
            runs: CanonicalNode[];
            rowCells?: CanonicalNode[][];
        }[] = [];

        let currentKind: BlockKind = 'paragraph';
        let currentLevel = 1;
        let currentAlign: TextAlign | undefined;
        let currentIndent: number | undefined;
        let currentRuns: CanonicalNode[] = [];
        let currentTableRowCells: CanonicalNode[][] = [];
        let inTableRow = false;
        let hasParagraphContent = false;

        // Track field hyperlink extraction & bookmarks
        let fieldDepth = -1;
        let inFldinst = false;
        let fldinstBuffer = '';
        let fieldHyperlinkUrl: string | null = null;
        let inFldrslt = false;
        let fldrsltDepth = -1;
        let fldrsltRuns: TextNode[] = [];
        let inBkmkStart = false;
        let bkmkDepth = -1;
        let bkmkBuffer = '';

        const stack: RtfGroupState[] = [];
        let state: RtfGroupState = {
            bold: false,
            italic: false,
            underline: false,
            strikethrough: false,
            code: false,
            subscript: false,
            superscript: false,
            highlight: false,
            ucCount: 1,
            ignorable: false,
        };

        const appendText = (str: string) => {
            if (!str) return;
            if (inBkmkStart) {
                bkmkBuffer += str;
                return;
            }
            if (inFldinst) {
                fldinstBuffer += str;
                return;
            }
            if (state.ignorable) return;

            hasParagraphContent = true;

            const marks: Mark[] = [];
            if (state.bold) marks.push('bold');
            if (state.italic) marks.push('italic');
            if (state.underline && !inFldrslt) marks.push('underline');
            if (state.strikethrough) marks.push('strikethrough');
            if (state.code) marks.push('code');
            if (state.subscript) marks.push('subscript');
            if (state.superscript) marks.push('superscript');
            if (state.highlight) marks.push('highlight');

            const style: TextStyle = {};
            if (state.color && !inFldrslt) style.color = state.color;
            if (state.backgroundColor) style.backgroundColor = state.backgroundColor;
            const hasStyle = Object.keys(style).length > 0;

            const targetArr = inFldrslt ? fldrsltRuns : currentRuns;
            const prev = targetArr[targetArr.length - 1];
            if (prev && prev.type === 'text') {
                const prevMarksKey = prev.marks ? [...prev.marks].sort().join(',') : '';
                const nextMarksKey = [...marks].sort().join(',');
                const prevStyleKey = prev.style ? JSON.stringify(prev.style) : '';
                const nextStyleKey = hasStyle ? JSON.stringify(style) : '';
                if (prevMarksKey === nextMarksKey && prevStyleKey === nextStyleKey) {
                    prev.text += str;
                    return;
                }
            }

            const node: TextNode = { type: 'text', text: str };
            if (marks.length > 0) node.marks = marks;
            if (hasStyle) node.style = style;
            targetArr.push(node);
        };

        const flushParagraph = () => {
            if (currentKind === 'hr' && currentRuns.length === 0) {
                rawBlocks.push({ kind: 'hr', runs: [] });
            } else {
                rawBlocks.push({
                    kind: currentKind,
                    level: currentKind === 'heading' ? currentLevel : undefined,
                    align: currentAlign,
                    indent: currentIndent,
                    runs: currentRuns,
                });
            }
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
                if (trimmed[i] === '\\' && trimmed[i + 1] === '*') {
                    // Check for {\*\fldinst or {\*\bkmkstart
                    const ahead = trimmed.slice(i + 2, i + 14);
                    if (ahead.startsWith('\\fldinst') || ahead.startsWith('fldinst')) {
                        if (fieldDepth !== -1) {
                            inFldinst = true;
                            fldinstBuffer = '';
                            i += 2;
                            continue;
                        }
                    }
                    if (ahead.startsWith('\\bkmkstart') || ahead.startsWith('bkmkstart')) {
                        inBkmkStart = true;
                        bkmkDepth = stack.length;
                        bkmkBuffer = '';
                        i += 2;
                        continue;
                    }
                    state.ignorable = true;
                    i += 2;
                }
                continue;
            }

            if (ch === '}') {
                const currentDepth = stack.length;
                if (inBkmkStart && currentDepth === bkmkDepth) {
                    inBkmkStart = false;
                    const bmId = bkmkBuffer.trim();
                    if (bmId) {
                        currentRuns.push({ type: 'bookmark', id: bmId, label: bmId });
                        hasParagraphContent = true;
                    }
                    bkmkBuffer = '';
                } else if (inFldinst && currentDepth === fieldDepth + 1) {
                    inFldinst = false;
                    const hlMatch = /HYPERLINK\s+"([^"]+)"/i.exec(fldinstBuffer);
                    if (hlMatch) {
                        fieldHyperlinkUrl = hlMatch[1];
                    }
                    fldinstBuffer = '';
                } else if (inFldrslt && currentDepth === fldrsltDepth) {
                    inFldrslt = false;
                    if (fieldHyperlinkUrl !== null) {
                        const linkNode: LinkInlineNode = {
                            type: 'link',
                            url: fieldHyperlinkUrl,
                            children: fldrsltRuns,
                        };
                        currentRuns.push(linkNode);
                    } else {
                        currentRuns.push(...fldrsltRuns);
                    }
                    fldrsltRuns = [];
                } else if (fieldDepth !== -1 && currentDepth === fieldDepth) {
                    fieldDepth = -1;
                    fieldHyperlinkUrl = null;
                }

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

                if (next === '\\' || next === '{' || next === '}') {
                    appendText(next);
                    i++;
                    continue;
                }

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

                if (i < len && trimmed[i] === ' ') {
                    i++;
                }

                if (!word) continue;

                if (word === 'field') {
                    fieldDepth = stack.length;
                    fieldHyperlinkUrl = null;
                    continue;
                }
                if (word === 'fldinst' && fieldDepth !== -1) {
                    inFldinst = true;
                    fldinstBuffer = '';
                    state.ignorable = false;
                    continue;
                }
                if (word === 'fldrslt' && fieldDepth !== -1) {
                    inFldrslt = true;
                    fldrsltDepth = stack.length;
                    fldrsltRuns = [];
                    continue;
                }

                if (word === 'bkmkstart' && inBkmkStart) {
                    continue;
                }
                if (IGNORABLE_DESTINATIONS.has(word)) {
                    state.ignorable = true;
                    continue;
                }

                if (state.ignorable && !inFldinst && !inBkmkStart) {
                    continue;
                }

                const param = paramStr !== '' ? parseInt(paramStr, 10) : null;

                switch (word) {
                    case 'uc':
                        if (param !== null && param >= 0) state.ucCount = param;
                        break;
                    case 'u': {
                        if (param !== null) {
                            const codePoint = param < 0 ? param + 65536 : param;
                            appendText(String.fromCodePoint(codePoint));
                            let skipped = 0;
                            while (skipped < state.ucCount && i < len) {
                                if (trimmed[i] === '\\' && trimmed[i + 1] === "'") {
                                    i += 4;
                                } else if (
                                    trimmed[i] !== '{' &&
                                    trimmed[i] !== '}' &&
                                    trimmed[i] !== '\\'
                                ) {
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
                        if (inTableRow) {
                            // Inside table cell: treat \par as newline between cell paragraphs
                            if (currentRuns.length > 0) appendText('\n');
                        } else {
                            flushParagraph();
                        }
                        break;
                    case 'page':
                        if (currentRuns.length > 0 || hasParagraphContent) {
                            flushParagraph();
                        }
                        rawBlocks.push({ kind: 'pagebreak', runs: [] });
                        break;
                    case 'trowd':
                        inTableRow = true;
                        currentTableRowCells = [];
                        currentRuns = [];
                        hasParagraphContent = false;
                        break;
                    case 'cell':
                        currentTableRowCells.push(currentRuns);
                        currentRuns = [];
                        hasParagraphContent = false;
                        break;
                    case 'row':
                        rawBlocks.push({
                            kind: 'table-row',
                            runs: [],
                            rowCells: currentTableRowCells,
                        });
                        currentTableRowCells = [];
                        currentRuns = [];
                        inTableRow = false;
                        hasParagraphContent = false;
                        break;
                    case 'pard':
                        currentKind = 'paragraph';
                        currentLevel = 1;
                        currentAlign = undefined;
                        currentIndent = undefined;
                        state.bold = false;
                        state.italic = false;
                        state.underline = false;
                        state.strikethrough = false;
                        state.code = false;
                        state.subscript = false;
                        state.superscript = false;
                        state.highlight = false;
                        state.color = undefined;
                        state.backgroundColor = undefined;
                        break;
                    case 'plain':
                        state.bold = false;
                        state.italic = false;
                        state.underline = false;
                        state.strikethrough = false;
                        state.code = false;
                        state.subscript = false;
                        state.superscript = false;
                        state.highlight = false;
                        state.color = undefined;
                        state.backgroundColor = undefined;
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
                    case 'sub':
                        state.subscript = param !== 0;
                        if (state.subscript) state.superscript = false;
                        break;
                    case 'super':
                        state.superscript = param !== 0;
                        if (state.superscript) state.subscript = false;
                        break;
                    case 'nosupersub':
                        state.subscript = false;
                        state.superscript = false;
                        break;
                    case 'cf':
                        if (param !== null && param > 0 && colorTable[param]) {
                            state.color = colorTable[param];
                        } else {
                            state.color = undefined;
                        }
                        break;
                    case 'highlight':
                    case 'chcbpat':
                        if (param !== null && param > 0 && colorTable[param]) {
                            state.highlight = true;
                            state.backgroundColor = colorTable[param];
                        } else {
                            state.highlight = false;
                            state.backgroundColor = undefined;
                        }
                        break;
                    case 'ql':
                        currentAlign = 'left';
                        break;
                    case 'qc':
                        currentAlign = 'center';
                        break;
                    case 'qr':
                        currentAlign = 'right';
                        break;
                    case 'qj':
                        currentAlign = 'justify';
                        break;
                    case 'brdrb':
                        if (!hasParagraphContent && currentKind === 'paragraph') {
                            currentKind = 'hr';
                        }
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
                            } else if (param === 14) {
                                currentKind = 'check-unchecked';
                            } else if (param === 15) {
                                currentKind = 'check-checked';
                            }
                        }
                        break;
                    case 'li':
                        if (param !== null && param >= 360) {
                            if (currentKind === 'paragraph') {
                                // Only promote to quote when no heading/list/indent style is active
                                const indentLvl = Math.round(param / 720);
                                if (param === 720 && currentIndent === undefined) {
                                    currentKind = 'quote';
                                } else if (indentLvl > 0) {
                                    currentIndent = Math.min(6, indentLvl);
                                }
                            }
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

            appendText(ch);
            i++;
        }

        if (currentRuns.length > 0 || hasParagraphContent || currentKind === 'hr') {
            flushParagraph();
        }

        const children: ElementNode[] = [];

        for (const blk of rawBlocks) {
            if (blk.kind === 'hr') {
                children.push({ type: 'hr', children: [] });
                continue;
            }
            if (blk.kind === 'pagebreak') {
                children.push({ type: 'pagebreak', children: [] });
                continue;
            }
            if (blk.kind === 'table-row') {
                const rowNode: ElementNode = {
                    type: 'tablerow',
                    children: (blk.rowCells || []).map((cellRuns) => ({
                        type: 'tablecell',
                        children: cellRuns,
                    })),
                };
                const prevBlock = children[children.length - 1];
                if (prevBlock && prevBlock.type === 'table') {
                    prevBlock.children.push(rowNode);
                } else {
                    rowNode.isHeader = true;
                    rowNode.children.forEach((c) => {
                        if (c.type === 'tablecell') c.isHeader = true;
                    });
                    children.push({
                        type: 'table',
                        children: [rowNode],
                    });
                }
                continue;
            }

            if (
                blk.kind === 'bullet-item' ||
                blk.kind === 'number-item' ||
                blk.kind === 'check-unchecked' ||
                blk.kind === 'check-checked'
            ) {
                const listType: ElementNode['listType'] =
                    blk.kind === 'number-item'
                        ? 'number'
                        : blk.kind === 'check-unchecked' || blk.kind === 'check-checked'
                          ? 'check'
                          : 'bullet';
                const cleanedRuns = this.stripListPrefix(blk.runs, listType);
                const listItem: ElementNode = {
                    type: 'listitem',
                    ...(listType === 'check' ? { checked: blk.kind === 'check-checked' } : {}),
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

            const alignProp =
                blk.align && blk.align !== 'left' ? { align: blk.align } : {};
            const indentProp =
                blk.indent && blk.indent > 0 && blk.kind !== 'quote'
                    ? { indent: blk.indent }
                    : {};

            if (blk.kind === 'heading') {
                children.push({
                    type: 'heading',
                    level: blk.level || 1,
                    ...alignProp,
                    ...indentProp,
                    children: blk.runs,
                });
                continue;
            }

            if (blk.kind === 'quote') {
                children.push({
                    type: 'quote',
                    ...alignProp,
                    children: blk.runs,
                });
                continue;
            }

            if (blk.kind === 'codeblock') {
                const cleanCodeRuns = blk.runs.map((r) => {
                    if (r.type !== 'text') return r;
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
                ...alignProp,
                ...indentProp,
                children: blk.runs,
            });
        }

        return {
            type: 'document',
            children: children.length > 0 ? children : [{ type: 'paragraph', children: [] }],
        };
    }

    private stripListPrefix(
        runs: CanonicalNode[],
        listType: 'bullet' | 'number' | 'check',
    ): CanonicalNode[] {
        if (runs.length === 0 || runs[0].type !== 'text') return runs;
        const first = { ...runs[0] };
        if (listType === 'bullet') {
            first.text = first.text.replace(/^(?:•\s*|\*\s+|-\s+)/, '');
        } else if (listType === 'number') {
            first.text = first.text.replace(/^\d+\.\s+/, '');
        } else {
            first.text = first.text.replace(/^(?:☐\s*|☑\s*|\[[ xX]\]\s*)/, '');
        }
        const rest = runs.slice(1);
        return first.text.length > 0 ? [first, ...rest] : rest;
    }

    private collectColors(document: CanonicalDocument): Map<string, number> {
        const colorMap = new Map<string, number>();
        let nextIdx = 1;
        const addColor = (raw?: string) => {
            const rgb = parseRgbFromCssColor(raw);
            if (!rgb) return;
            const key = rgbToHex(rgb[0], rgb[1], rgb[2]).toLowerCase();
            if (!colorMap.has(key)) {
                colorMap.set(key, nextIdx++);
            }
        };

        // Ensure link blue and default yellow highlight are available when needed
        const visit = (nodes: CanonicalNode[]) => {
            for (const n of nodes) {
                if (n.type === 'text') {
                    if (n.style?.color) addColor(n.style.color);
                    if (n.style?.backgroundColor) addColor(n.style.backgroundColor);
                    else if (n.marks?.includes('highlight')) addColor('#fef08a');
                } else if (n.type === 'link') {
                    addColor('#1a73e8');
                    visit(n.children || []);
                } else if ('children' in n && Array.isArray(n.children)) {
                    visit(n.children);
                }
            }
        };
        visit(document.children);
        return colorMap;
    }

    private formatAlignControl(align?: TextAlign): string {
        if (align === 'center') return '\\qc';
        if (align === 'right') return '\\qr';
        if (align === 'justify') return '\\qj';
        return '';
    }

    async export(document: CanonicalDocument): Promise<string> {
        const colorMap = this.collectColors(document);
        const colorEntries = Array.from(colorMap.keys()).map((hex) => {
            const rgb = parseRgbFromCssColor(hex)!;
            return `\\red${rgb[0]}\\green${rgb[1]}\\blue${rgb[2]};`;
        });
        const colorTblLine =
            colorEntries.length > 0 ? `{\\colortbl ;${colorEntries.join('')}}` : null;

        const lines: string[] = [
            '{\\rtf1\\ansi\\ansicpg1252\\deff0\\nouicompat',
            '{\\fonttbl{\\f0\\fnil\\fcharset0 Georgia;}{\\f1\\fmodern\\fcharset0 Courier New;}}',
            ...(colorTblLine ? [colorTblLine] : []),
            '{\\stylesheet{\\s0 Normal;}{\\s1 Heading 1;}{\\s2 Heading 2;}{\\s3 Heading 3;}{\\s4 Heading 4;}{\\s5 Heading 5;}{\\s6 Heading 6;}{\\s10 Quote;}{\\s11 Code Block;}{\\s12 Bullet List;}{\\s13 Numbered List;}{\\s14 Check Unchecked;}{\\s15 Check Checked;}}',
            '\\viewkind4\\uc1',
        ];

        for (const block of document.children) {
            if (block.type === 'hr') {
                lines.push('\\pard\\brdrb\\brdrs\\brdrw10 \\par');
                continue;
            }
            if (block.type === 'pagebreak') {
                lines.push('\\page');
                continue;
            }
            if (block.type === 'toc') {
                const maxDepth = block.maxDepth ?? 6;
                for (const child of document.children) {
                    if (child.type === 'heading' && (child.level || 1) <= maxDepth) {
                        const txt = extractNodeText(child).trim();
                        if (txt) {
                            const li = Math.max(0, (child.level || 1) - 1) * 360;
                            lines.push(`\\pard\\li${li} ${this.escapeRtfText(txt)}\\par`);
                        }
                    }
                }
                continue;
            }
            if (block.type === 'image') {
                const label = block.alt ? `[Image: ${block.alt}]` : '[Image]';
                lines.push(`\\pard{\\i ${this.escapeRtfText(label)}}\\par`);
                continue;
            }
            if (block.type === 'callout') {
                const tag = (block.calloutType || 'note').toUpperCase();
                const inline = (block.children || [])
                    .map((c) => {
                        if (c.type === 'text') return this.serializeInlineChildren([c], colorMap);
                        if ('children' in c && Array.isArray(c.children)) {
                            return this.serializeInlineChildren(c.children, colorMap);
                        }
                        return '';
                    })
                    .filter(Boolean)
                    .join('\\line ');
                lines.push(`\\pard\\s10\\li720 {\\b [${tag}]} ${inline}\\par`);
                continue;
            }
            if (block.type === 'table') {
                const rows = (block.children || []).filter((r) => r.type === 'tablerow') as ElementNode[];
                for (const row of rows) {
                    const cells = (row.children || []).filter((c) => c.type === 'tablecell') as ElementNode[];
                    const colCount = Math.max(cells.length, 1);
                    const colWidthTwips = Math.floor(9000 / colCount);
                    let rowDef = '\\trowd\\trgaph108';
                    for (let c = 0; c < colCount; c++) {
                        rowDef += `\\clbrdrt\\brdrs\\brdrw10\\clbrdrl\\brdrs\\brdrw10\\clbrdrb\\brdrs\\brdrw10\\clbrdrr\\brdrs\\brdrw10\\cellx${(c + 1) * colWidthTwips}`;
                    }
                    const cellContent = cells
                        .map((cell) => {
                            const txt = this.serializeInlineChildren(cell.children || [], colorMap);
                            return `\\pard\\intbl ${cell.isHeader ? `{\\b ${txt}}` : txt}\\cell`;
                        })
                        .join('');
                    lines.push(`${rowDef}${cellContent}\\row`);
                }
                continue;
            }

            const alignCtrl = this.formatAlignControl(block.align);
            const indentCtrl =
                typeof block.indent === 'number' && block.indent > 0
                    ? `\\li${block.indent * 720}`
                    : '';

                if (block.type === 'heading') {
                const lvl = Math.min(6, Math.max(1, block.level || 1));
                const fs = HEADING_FONT_SIZES[lvl] ?? 32;
                const inline = this.serializeInlineChildren(block.children, colorMap, document);
                lines.push(`\\pard\\s${lvl}${alignCtrl}${indentCtrl}\\fs${fs} ${inline}\\par`);
                continue;
            }

            if (block.type === 'quote') {
                const inline = this.serializeInlineChildren(block.children, colorMap, document);
                lines.push(`\\pard\\s10${alignCtrl}\\li720 ${inline}\\par`);
                continue;
            }

            if (block.type === 'codeblock') {
                const inline = this.serializeInlineChildren(block.children, colorMap, document);
                lines.push(`\\pard\\s11{\\f1 ${inline}}\\par`);
                continue;
            }

            if (block.type === 'list') {
                const listType = block.listType || 'bullet';
                let idx = 1;
                for (const item of block.children) {
                    if (item.type === 'listitem') {
                        const inline = this.serializeInlineChildren(item.children, colorMap, document);
                        if (listType === 'number') {
                            lines.push(`\\pard\\s13 ${idx}. ${inline}\\par`);
                            idx++;
                        } else if (listType === 'check') {
                            const sIdx = item.checked ? 15 : 14;
                            const sym = item.checked ? '\\u9745?' : '\\u9744?';
                            lines.push(`\\pard\\s${sIdx} ${sym} ${inline}\\par`);
                        } else {
                            lines.push(`\\pard\\s12 \\bullet  ${inline}\\par`);
                        }
                    }
                }
                continue;
            }

            const inline = this.serializeInlineChildren(block.children, colorMap, document);
            lines.push(`\\pard${alignCtrl}${indentCtrl} ${inline}\\par`);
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
                const signed = code > 32767 ? code - 65536 : code;
                out += `\\u${signed}?`;
            }
        }
        return out;
    }

    private serializeInlineChildren(
        children: CanonicalNode[],
        colorMap: Map<string, number>,
        document?: CanonicalDocument,
    ): string {
        return children
            .map((child) => {
                if (child.type === 'text') {
                    const escaped = this.escapeRtfText(child.text);
                    const marks = child.marks ?? [];
                    const hasStyle = Boolean(
                        child.style?.color || child.style?.backgroundColor,
                    );
                    if (marks.length === 0 && !hasStyle) return escaped;

                    let prefix = '';
                    if (marks.includes('bold')) prefix += '\\b';
                    if (marks.includes('italic')) prefix += '\\i';
                    if (marks.includes('underline')) prefix += '\\ul';
                    if (marks.includes('strikethrough')) prefix += '\\strike';
                    if (marks.includes('code')) prefix += '\\f1';
                    if (marks.includes('subscript')) prefix += '\\sub';
                    if (marks.includes('superscript')) prefix += '\\super';

                    if (child.style?.color) {
                        const rgb = parseRgbFromCssColor(child.style.color);
                        if (rgb) {
                            const idx = colorMap.get(rgbToHex(rgb[0], rgb[1], rgb[2]).toLowerCase());
                            if (idx) prefix += `\\cf${idx}`;
                        }
                    }

                    const bgHex =
                        child.style?.backgroundColor ||
                        (marks.includes('highlight') ? '#fef08a' : undefined);
                    if (bgHex) {
                        const rgb = parseRgbFromCssColor(bgHex);
                        if (rgb) {
                            const idx = colorMap.get(rgbToHex(rgb[0], rgb[1], rgb[2]).toLowerCase());
                            if (idx) prefix += `\\highlight${idx}`;
                        }
                    }

                    return prefix ? `{${prefix} ${escaped}}` : escaped;
                }
                if (child.type === 'link') {
                    const escapedUrl = this.escapeRtfText(child.url);
                    const inner = this.serializeInlineChildren(child.children || [], colorMap, document);
                    const blueIdx = colorMap.get('#1a73e8');
                    const colorPrefix = blueIdx ? `\\cf${blueIdx}` : '';
                    return `{\\field{\\*\\fldinst HYPERLINK "${escapedUrl}"}{\\fldrslt {${colorPrefix}\\ul ${inner}}}}`;
                }
                if (child.type === 'bookmark') {
                    const safeId = child.id.replace(/[^a-zA-Z0-9_-]/g, '_');
                    return `{\\*\\bkmkstart ${safeId}}{\\*\\bkmkend ${safeId}}`;
                }
                if (child.type === 'footnote_ref') {
                    const metaNodes = document?.meta?.footnotes?.[child.id];
                    const fnText =
                        metaNodes && metaNodes.length > 0
                            ? metaNodes.map((n) => extractNodeText(n)).join('')
                            : child.content || '';
                    const escapedFn = this.escapeRtfText(fnText);
                    return `{\\super [${this.escapeRtfText(child.id)}]}{\\footnote \\pard\\plain [${this.escapeRtfText(child.id)}] ${escapedFn}}`;
                }
                if ('children' in child && Array.isArray(child.children)) {
                    return this.serializeInlineChildren(child.children, colorMap, document);
                }
                return '';
            })
            .join('');
    }
}
