import { describe, it, expect } from 'vitest';
import { MarkdownFormatAdapter } from '../adapters/MarkdownFormatAdapter';
import { TextFormatAdapter } from '../adapters/TextFormatAdapter';
import { HtmlFormatAdapter } from '../adapters/HtmlFormatAdapter';
import { DocxFormatAdapter } from '../adapters/DocxFormatAdapter';
import { RtfFormatAdapter } from '../adapters/RtfFormatAdapter';
import { formatRegistry } from '../FormatRegistry';
import { markdownFixtures, plainTextFixtures, edgeCases } from './fixtures';
import type { CanonicalDocument, TextNode } from '../CanonicalDocument';

describe('MarkdownFormatAdapter Round-Trip Fidelity', () => {
    const adapter = new MarkdownFormatAdapter();

    it('round-trips headings hierarchy without degradation', async () => {
        const canonical = await adapter.import(markdownFixtures.headings);
        const serialized = await adapter.export(canonical);
        expect(serialized.trim()).toBe(markdownFixtures.headings.trim());
    });

    it('round-trips fiction dialogue and paragraphs accurately', async () => {
        const canonical = await adapter.import(markdownFixtures.dialogue);
        const serialized = await adapter.export(canonical);
        expect(serialized.trim()).toBe(markdownFixtures.dialogue.trim());
    });

    it('round-trips inline formatting (bold, italics, code)', async () => {
        const canonical = await adapter.import(markdownFixtures.inlineStyles);
        const serialized = await adapter.export(canonical);
        expect(serialized.trim()).toBe(markdownFixtures.inlineStyles.trim());
    });

    it('round-trips blockquote dialogue without structural loss', async () => {
        const canonical = await adapter.import(markdownFixtures.blockquote);
        const serialized = await adapter.export(canonical);
        expect(serialized.trim()).toBe(markdownFixtures.blockquote.trim());
    });

    it('round-trips bulleted lists correctly', async () => {
        const canonical = await adapter.import(markdownFixtures.bulletList);
        const serialized = await adapter.export(canonical);
        expect(serialized.trim()).toBe(markdownFixtures.bulletList.trim());
    });

    it('round-trips numbered lists preserving sequence numbers', async () => {
        const canonical = await adapter.import(markdownFixtures.numberedList);
        const serialized = await adapter.export(canonical);
        expect(serialized.trim()).toBe(markdownFixtures.numberedList.trim());
    });

    it('round-trips scene dividers without corruption', async () => {
        const canonical = await adapter.import(markdownFixtures.sceneBreak);
        const serialized = await adapter.export(canonical);
        expect(serialized.trim()).toBe(markdownFixtures.sceneBreak.trim());
    });

    it('round-trips a full complex chapter incorporating all structures', async () => {
        const canonical = await adapter.import(markdownFixtures.complexChapter);
        const serialized = await adapter.export(canonical);
        expect(serialized.trim()).toBe(markdownFixtures.complexChapter.trim());
    });

    it('is strictly idempotent: repeated import/export cycles do not accumulate whitespace', async () => {
        const initial = markdownFixtures.complexChapter;
        const pass1 = await adapter.export(await adapter.import(initial));
        const pass2 = await adapter.export(await adapter.import(pass1));
        const pass3 = await adapter.export(await adapter.import(pass2));

        expect(pass2).toBe(pass1);
        expect(pass3).toBe(pass2);
    });

    it('handles edge cases (empty strings and whitespace)', async () => {
        const emptyDoc = await adapter.import(edgeCases.empty);
        const emptyExport = await adapter.export(emptyDoc);
        expect(emptyExport.trim()).toBe('');

        const wsDoc = await adapter.import(edgeCases.whitespaceOnly);
        const wsExport = await adapter.export(wsDoc);
        expect(wsExport.trim()).toBe('');
    });

    it('parses and serializes a 10,000-word manuscript in under 50ms', async () => {
        const baseParagraph = 'The quick brown fox jumps over the lazy dog while searching for mysterious manuscripts in the quiet library archive. ';
        // Repeat to generate approx 10,000 words
        const largeText = Array(500).fill(baseParagraph).join('\n\n');

        const startTime = performance.now();
        const canonical = await adapter.import(largeText);
        const serialized = await adapter.export(canonical);
        const duration = performance.now() - startTime;

        expect(duration).toBeLessThan(50);
        expect(serialized.length).toBeGreaterThan(50000);
    });
});

describe('TextFormatAdapter Round-Trip Fidelity', () => {
    const adapter = new TextFormatAdapter();

    it('round-trips plain text preserving paragraph separation', async () => {
        const canonical = await adapter.import(plainTextFixtures.simple);
        const serialized = await adapter.export(canonical);
        expect(serialized.trim()).toBe(plainTextFixtures.simple.trim());
    });

    it('preserves single line breaks and tab characters', async () => {
        const canonical = await adapter.import(plainTextFixtures.multiline);
        const serialized = await adapter.export(canonical);
        expect(serialized).toBe(plainTextFixtures.multiline);
    });

    it('preserves special mathematical characters without encoding changes', async () => {
        const canonical = await adapter.import(plainTextFixtures.specialChars);
        const serialized = await adapter.export(canonical);
        expect(serialized).toBe(plainTextFixtures.specialChars);
    });
});

describe('HtmlFormatAdapter Round-Trip Compatibility', () => {
    const adapter = new HtmlFormatAdapter();

    it('exports well-formed HTML document containing paragraphs and headings', async () => {
        const mdAdapter = new MarkdownFormatAdapter();
        const canonical = await mdAdapter.import('# Chapter 1\n\nSome narrative text.');
        const html = await adapter.export(canonical);

        expect(html).toContain('<h1>Chapter 1</h1>');
        expect(html).toContain('<p>Some narrative text.</p>');
        expect(html).toContain('<!DOCTYPE html>');
    });

    it('imports HTML into canonical blocks accurately', async () => {
        const htmlInput = '<h1>Title</h1><p>First paragraph.</p><blockquote>A quote.</blockquote>';
        const doc = await adapter.import(htmlInput);

        expect(doc.children.length).toBe(3);
        expect(doc.children[0].type).toBe('heading');
        expect(doc.children[1].type).toBe('paragraph');
        expect(doc.children[2].type).toBe('quote');
    });
});

describe('DocxFormatAdapter Round-Trip & Binary Container Verification', () => {
    const docxAdapter = new DocxFormatAdapter();

    it('exports a valid ZIP-backed .docx binary (PK\\x03\\x04 magic header) and round-trips headings & paragraphs', async () => {
        const sourceDoc: CanonicalDocument = {
            type: 'document',
            children: [
                {
                    type: 'heading',
                    level: 1,
                    children: [{ type: 'text', text: 'Chapter One: The Archive' }],
                },
                {
                    type: 'heading',
                    level: 2,
                    children: [{ type: 'text', text: 'Section 1.1' }],
                },
                {
                    type: 'paragraph',
                    children: [{ type: 'text', text: 'The rain fell steadily against the library windows.' }],
                },
            ],
        };

        const binary = await docxAdapter.export(sourceDoc);
        expect(binary).toBeInstanceOf(Uint8Array);
        expect(binary.byteLength).toBeGreaterThan(100);
        // Verify ZIP header magic bytes: 0x50 ('P'), 0x4b ('K'), 0x03, 0x04
        expect(binary[0]).toBe(0x50);
        expect(binary[1]).toBe(0x4b);
        expect(binary[2]).toBe(0x03);
        expect(binary[3]).toBe(0x04);

        const imported = await docxAdapter.import(binary);
        expect(imported.children).toHaveLength(3);
        expect(imported.children[0].type).toBe('heading');
        expect(imported.children[0].level).toBe(1);
        expect((imported.children[0].children[0] as TextNode).text).toBe('Chapter One: The Archive');

        expect(imported.children[1].type).toBe('heading');
        expect(imported.children[1].level).toBe(2);
        expect((imported.children[1].children[0] as TextNode).text).toBe('Section 1.1');

        expect(imported.children[2].type).toBe('paragraph');
        expect((imported.children[2].children[0] as TextNode).text).toBe('The rain fell steadily against the library windows.');
    });

    it('round-trips inline formatting marks (bold, italic, underline, strikethrough, inline code)', async () => {
        const sourceDoc: CanonicalDocument = {
            type: 'document',
            children: [
                {
                    type: 'paragraph',
                    children: [
                        { type: 'text', text: 'BoldRun', marks: ['bold'] },
                        { type: 'text', text: ' ' },
                        { type: 'text', text: 'ItalicRun', marks: ['italic'] },
                        { type: 'text', text: ' ' },
                        { type: 'text', text: 'UnderlineRun', marks: ['underline'] },
                        { type: 'text', text: ' ' },
                        { type: 'text', text: 'StrikeRun', marks: ['strikethrough'] },
                        { type: 'text', text: ' ' },
                        { type: 'text', text: 'CodeRun', marks: ['code'] },
                    ],
                },
            ],
        };

        const binary = await docxAdapter.export(sourceDoc);
        const imported = await docxAdapter.import(binary);
        expect(imported.children).toHaveLength(1);

        const inlineNodes = imported.children[0].children as TextNode[];
        const findNode = (txt: string) => inlineNodes.find(n => n.text.includes(txt));

        expect(findNode('BoldRun')?.marks).toContain('bold');
        expect(findNode('ItalicRun')?.marks).toContain('italic');
        expect(findNode('UnderlineRun')?.marks).toContain('underline');
        expect(findNode('StrikeRun')?.marks).toContain('strikethrough');
        expect(findNode('CodeRun')?.marks).toContain('code');
    });

    it('round-trips bullet lists, numbered lists, blockquotes, and code blocks', async () => {
        const sourceDoc: CanonicalDocument = {
            type: 'document',
            children: [
                {
                    type: 'quote',
                    children: [{ type: 'text', text: 'All that glitters is not gold.' }],
                },
                {
                    type: 'codeblock',
                    children: [{ type: 'text', text: 'const status = "ready";' }],
                },
                {
                    type: 'list',
                    listType: 'bullet',
                    children: [
                        { type: 'listitem', children: [{ type: 'text', text: 'First bullet' }] },
                        { type: 'listitem', children: [{ type: 'text', text: 'Second bullet' }] },
                    ],
                },
                {
                    type: 'list',
                    listType: 'number',
                    children: [
                        { type: 'listitem', children: [{ type: 'text', text: 'First step' }] },
                        { type: 'listitem', children: [{ type: 'text', text: 'Second step' }] },
                    ],
                },
            ],
        };

        const binary = await docxAdapter.export(sourceDoc);
        const imported = await docxAdapter.import(binary.buffer as ArrayBuffer);

        expect(imported.children[0].type).toBe('quote');
        expect((imported.children[0].children[0] as TextNode).text).toBe('All that glitters is not gold.');

        expect(imported.children[1].type).toBe('codeblock');
        expect((imported.children[1].children[0] as TextNode).text).toBe('const status = "ready";');

        expect(imported.children[2].type).toBe('list');
        expect(imported.children[2].listType).toBe('bullet');
        expect(imported.children[2].children).toHaveLength(2);

        expect(imported.children[3].type).toBe('list');
        expect(imported.children[3].listType).toBe('number');
        expect(imported.children[3].children).toHaveLength(2);
    });

    it('handles empty ArrayBuffer gracefully by returning an empty CanonicalDocument', async () => {
        const emptyDoc = await docxAdapter.import(new ArrayBuffer(0));
        expect(emptyDoc.type).toBe('document');
        expect(emptyDoc.children).toHaveLength(1);
        expect(emptyDoc.children[0].type).toBe('paragraph');
    });
});

describe('RtfFormatAdapter Round-Trip & Real-World RTF Parsing', () => {
    const rtfAdapter = new RtfFormatAdapter();

    it('exports valid RTF 1.5 header and round-trips headings, paragraphs, and inline marks', async () => {
        const sourceDoc: CanonicalDocument = {
            type: 'document',
            children: [
                {
                    type: 'heading',
                    level: 1,
                    children: [{ type: 'text', text: 'Act I: Prologue' }],
                },
                {
                    type: 'paragraph',
                    children: [
                        { type: 'text', text: 'Plain ' },
                        { type: 'text', text: 'Bold', marks: ['bold'] },
                        { type: 'text', text: ' ' },
                        { type: 'text', text: 'Italic', marks: ['italic'] },
                        { type: 'text', text: ' ' },
                        { type: 'text', text: 'Underlined', marks: ['underline'] },
                        { type: 'text', text: ' ' },
                        { type: 'text', text: 'Struck', marks: ['strikethrough'] },
                        { type: 'text', text: ' ' },
                        { type: 'text', text: 'inlineCode()', marks: ['code'] },
                    ],
                },
            ],
        };

        const rtfText = await rtfAdapter.export(sourceDoc);
        expect(rtfText).toMatch(/^\{\\rtf1\\ansi/);
        expect(rtfText).toContain('Act I: Prologue');

        const imported = await rtfAdapter.import(rtfText);
        expect(imported.children).toHaveLength(2);
        expect(imported.children[0].type).toBe('heading');
        expect(imported.children[0].level).toBe(1);
        expect((imported.children[0].children[0] as TextNode).text).toBe('Act I: Prologue');

        const runs = imported.children[1].children as TextNode[];
        const findRun = (txt: string) => runs.find(r => r.text.includes(txt));
        expect(findRun('Bold')?.marks).toContain('bold');
        expect(findRun('Italic')?.marks).toContain('italic');
        expect(findRun('Underlined')?.marks).toContain('underline');
        expect(findRun('Struck')?.marks).toContain('strikethrough');
        expect(findRun('inlineCode()')?.marks).toContain('code');
    });

    it('round-trips blockquotes, code blocks, bullet lists, and numbered lists', async () => {
        const sourceDoc: CanonicalDocument = {
            type: 'document',
            children: [
                {
                    type: 'quote',
                    children: [{ type: 'text', text: 'An epigraph from an old manuscript.' }],
                },
                {
                    type: 'codeblock',
                    children: [{ type: 'text', text: 'function write() { return true; }' }],
                },
                {
                    type: 'list',
                    listType: 'bullet',
                    children: [
                        { type: 'listitem', children: [{ type: 'text', text: 'Outline point A' }] },
                        { type: 'listitem', children: [{ type: 'text', text: 'Outline point B' }] },
                    ],
                },
                {
                    type: 'list',
                    listType: 'number',
                    children: [
                        { type: 'listitem', children: [{ type: 'text', text: 'Draft scene 1' }] },
                        { type: 'listitem', children: [{ type: 'text', text: 'Draft scene 2' }] },
                    ],
                },
            ],
        };

        const rtfText = await rtfAdapter.export(sourceDoc);
        const imported = await rtfAdapter.import(rtfText);

        expect(imported.children[0].type).toBe('quote');
        expect((imported.children[0].children[0] as TextNode).text).toBe('An epigraph from an old manuscript.');

        expect(imported.children[1].type).toBe('codeblock');
        expect((imported.children[1].children[0] as TextNode).text).toBe('function write() { return true; }');

        expect(imported.children[2].type).toBe('list');
        expect(imported.children[2].listType).toBe('bullet');
        expect(imported.children[2].children).toHaveLength(2);
        expect(((imported.children[2].children[0] as any).children[0] as TextNode).text).toBe('Outline point A');

        expect(imported.children[3].type).toBe('list');
        expect(imported.children[3].listType).toBe('number');
        expect(imported.children[3].children).toHaveLength(2);
        expect(((imported.children[3].children[0] as any).children[0] as TextNode).text).toBe('Draft scene 1');
    });

    it('parses external Word/Scrivener RTF with ignorable destinations, CP1252 hex escapes, and Unicode escapes', async () => {
        const externalRtf = [
            '{\\rtf1\\ansi\\ansicpg1252\\deff0',
            '{\\fonttbl{\\f0 Times New Roman;}}',
            '{\\colortbl ;\\red0\\green0\\blue0;}',
            '{\\*\\generator Microsoft Word 16.0;}',
            '\\pard\\b Chapter 1\\b0 : \\\'93Caf\\\'e9 \\u8212? Night\\\'94 \\{Draft\\}\\par',
            '}',
        ].join('\n');

        const doc = await rtfAdapter.import(externalRtf);
        expect(doc.children).toHaveLength(1);
        const fullText = doc.children[0].children.map(c => (c as TextNode).text).join('');
        expect(fullText).toBe('Chapter 1: “Café — Night” {Draft}');
        expect((doc.children[0].children[0] as TextNode).marks).toContain('bold');
    });
});

describe('FormatRegistry Extension Mapping', () => {
    it('correctly maps all standard file extensions to registered adapters', () => {
        expect(formatRegistry.getAdapterForExtension('chapter1.md')?.id).toBe('md');
        expect(formatRegistry.getAdapterForExtension('chapter1.markdown')?.id).toBe('md');
        expect(formatRegistry.getAdapterForExtension('chapter1.MD')?.id).toBe('md');
        expect(formatRegistry.getAdapterForExtension('notes.txt')?.id).toBe('txt');
        expect(formatRegistry.getAdapterForExtension('story.html')?.id).toBe('html');
        expect(formatRegistry.getAdapterForExtension('story.htm')?.id).toBe('html');
        expect(formatRegistry.getAdapterForExtension('novel.docx')?.id).toBe('docx');
        expect(formatRegistry.getAdapterForExtension('NOVEL.DOCX')?.id).toBe('docx');
        expect(formatRegistry.getAdapterForExtension('manuscript.rtf')?.id).toBe('rtf');
        expect(formatRegistry.getAdapterForExtension('MANUSCRIPT.RTF')?.id).toBe('rtf');
    });

    it('returns undefined for unsupported file extensions', () => {
        expect(formatRegistry.getAdapterForExtension('manuscript.pdf')).toBeUndefined();
        expect(formatRegistry.getAdapterForExtension('data.json')).toBeUndefined();
        expect(formatRegistry.getAdapterForExtension('noextension')).toBeUndefined();
    });

    it('returns all registered adapters', () => {
        const adapters = formatRegistry.getAllAdapters();
        const ids = adapters.map(a => a.id);
        expect(ids).toContain('md');
        expect(ids).toContain('txt');
        expect(ids).toContain('html');
        expect(ids).toContain('docx');
        expect(ids).toContain('rtf');
    });
});
