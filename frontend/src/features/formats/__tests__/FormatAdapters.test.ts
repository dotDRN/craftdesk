import { describe, it, expect } from 'vitest';
import { createEditor } from 'lexical';
import { HeadingNode, QuoteNode } from '@lexical/rich-text';
import { ListNode, ListItemNode } from '@lexical/list';
import { CodeNode, CodeHighlightNode } from '@lexical/code';
import { AutoLinkNode, LinkNode } from '@lexical/link';
import { TableNode, TableRowNode, TableCellNode } from '@lexical/table';
import { HorizontalRuleNode } from '@lexical/react/LexicalHorizontalRuleNode';
import { CalloutNode } from '../../../components/editor/nodes/CalloutNode';
import { PageBreakNode } from '../../../components/editor/nodes/PageBreakNode';
import { ImageNode } from '../../../components/editor/nodes/ImageNode';
import { BookmarkNode } from '../../../components/editor/nodes/BookmarkNode';
import { FootnoteRefNode } from '../../../components/editor/nodes/FootnoteRefNode';
import { TableOfContentsNode } from '../../../components/editor/nodes/TableOfContentsNode';
import { MarkdownFormatAdapter } from '../adapters/MarkdownFormatAdapter';
import { TextFormatAdapter } from '../adapters/TextFormatAdapter';
import { HtmlFormatAdapter } from '../adapters/HtmlFormatAdapter';
import { DocxFormatAdapter } from '../adapters/DocxFormatAdapter';
import { RtfFormatAdapter } from '../adapters/RtfFormatAdapter';
import { formatRegistry } from '../FormatRegistry';
import { markdownFixtures, plainTextFixtures, edgeCases } from './fixtures';
import type { CanonicalDocument, LinkInlineNode, TextNode } from '../CanonicalDocument';
import { canonicalToLexical, lexicalToCanonical } from '../../editor/CanonicalLexicalConverter';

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

    it('parses and serializes a 10,000-word manuscript within parallel test threshold', async () => {
        const baseParagraph = 'The quick brown fox jumps over the lazy dog while searching for mysterious manuscripts in the quiet library archive. ';
        // Repeat to generate approx 10,000 words
        const largeText = Array(500).fill(baseParagraph).join('\n\n');

        const startTime = performance.now();
        const canonical = await adapter.import(largeText);
        const serialized = await adapter.export(canonical);
        const duration = performance.now() - startTime;

        // Generous ceiling for parallel Vitest workers; single-threaded throughput is measured in Phase 6 evals.
        expect(duration).toBeLessThan(250);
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

describe('Phase 0 AST v2 Cross-Format Round-Trip & Data-Loss Fixes', () => {
    const mdAdapter = new MarkdownFormatAdapter();
    const htmlAdapter = new HtmlFormatAdapter();
    const docxAdapter = new DocxFormatAdapter();
    const rtfAdapter = new RtfFormatAdapter();
    const txtAdapter = new TextFormatAdapter();

    it('round-trips links, underline, subscript, superscript, highlight, color, and alignment in Markdown', async () => {
        const mdInput = [
            '---',
            'page_size: Letter',
            'line_height: 1.5',
            '---',
            '',
            '# Centered Title',
            '',
            '<p align="center">Visit [Studio](https://example.com) with <u>underline</u>, H<sub>2</sub>O, x<sup>2</sup>, <mark>highlight</mark>, and <span style="color:#dc2626">red</span>.</p>',
            '',
            '- [ ] First task',
            '- [x] Completed task',
            '',
            '```typescript',
            'const x: number = 1;',
            '```',
        ].join('\n');

        const doc = await mdAdapter.import(mdInput);
        expect(doc.meta?.pageSize).toBe('Letter');
        expect(doc.meta?.lineHeight).toBe(1.5);

        const para = doc.children[1];
        expect(para.type).toBe('paragraph');
        expect(para.align).toBe('center');
        const linkNode = para.children.find((c) => c.type === 'link') as LinkInlineNode;
        expect(linkNode).toBeDefined();
        expect(linkNode.url).toBe('https://example.com');

        const list = doc.children[2];
        expect(list.type).toBe('list');
        expect(list.listType).toBe('check');
        expect((list.children[0] as any).checked).toBe(false);
        expect((list.children[1] as any).checked).toBe(true);

        const code = doc.children[3];
        expect(code.type).toBe('codeblock');
        expect(code.language).toBe('typescript');

        const exported = await mdAdapter.export(doc);
        expect(exported).toContain('page_size: Letter');
        expect(exported).toContain('[Studio](https://example.com)');
        expect(exported).toContain('<u>underline</u>');
        expect(exported).toContain('<sub>2</sub>');
        expect(exported).toContain('<sup>2</sup>');
        expect(exported).toContain('<mark>highlight</mark>');
        expect(exported).toContain('<span style="color:#dc2626">red</span>');
        expect(exported).toContain('- [ ] First task');
        expect(exported).toContain('- [x] Completed task');
        expect(exported).toContain('```typescript');
    });

    it('escapes HTML entities safely on HtmlFormatAdapter export and round-trips links & styles', async () => {
        const doc: CanonicalDocument = {
            type: 'document',
            children: [
                {
                    type: 'paragraph',
                    align: 'right',
                    indent: 2,
                    children: [
                        { type: 'text', text: '<script>alert("xss")</script> & ' },
                        {
                            type: 'link',
                            url: 'https://example.org/?a=1&b=2',
                            title: 'Say "hi"',
                            children: [{ type: 'text', text: 'Click' }],
                        },
                        { type: 'text', text: ' ' },
                        { type: 'text', text: 'H2O', marks: ['subscript'] },
                        { type: 'text', text: ' ' },
                        { type: 'text', text: 'Note', marks: ['highlight'], style: { color: '#1d4ed8' } },
                    ],
                },
            ],
        };

        const html = await htmlAdapter.export(doc);
        expect(html).not.toContain('<script>alert');
        expect(html).toContain('&lt;script&gt;alert("xss")&lt;/script&gt; &amp;');
        expect(html).toContain('<a href="https://example.org/?a=1&amp;b=2" title="Say &quot;hi&quot;">Click</a>');
        expect(html).toContain('<sub>H2O</sub>');
        expect(html).toContain('<mark>Note</mark>');

        const reimported = await htmlAdapter.import(html);
        expect(reimported.children[0].align).toBe('right');
        expect(reimported.children[0].indent).toBe(2);
        const link = reimported.children[0].children.find((c) => c.type === 'link') as LinkInlineNode;
        expect(link?.url).toBe('https://example.org/?a=1&b=2');
    });

    it('exports and imports links, sub/sup, hr, and alignment cleanly across DOCX, RTF, and TXT', async () => {
        const doc: CanonicalDocument = {
            type: 'document',
            children: [
                {
                    type: 'heading',
                    level: 4,
                    align: 'center',
                    children: [{ type: 'text', text: 'Subheading 4' }],
                },
                {
                    type: 'paragraph',
                    children: [
                        { type: 'text', text: 'See ' },
                        {
                            type: 'link',
                            url: 'https://example.com',
                            children: [{ type: 'text', text: 'Docs' }],
                        },
                        { type: 'text', text: ' H' },
                        { type: 'text', text: '2', marks: ['subscript'] },
                        { type: 'text', text: 'O x' },
                        { type: 'text', text: '2', marks: ['superscript'] },
                    ],
                },
                { type: 'hr', children: [] },
            ],
        };

        const docxBin = await docxAdapter.export(doc);
        const docxImported = await docxAdapter.import(docxBin);
        expect(docxImported.children[0].type).toBe('heading');
        expect(docxImported.children[0].level).toBe(4);
        const docxLink = docxImported.children[1].children.find((c) => c.type === 'link') as LinkInlineNode;
        expect(docxLink?.url).toBe('https://example.com');

        const rtfOut = await rtfAdapter.export(doc);
        const rtfImported = await rtfAdapter.import(rtfOut);
        expect(rtfImported.children[0].align).toBe('center');
        expect(rtfImported.children[2].type).toBe('hr');
        const rtfLink = rtfImported.children[1].children.find((c) => c.type === 'link') as LinkInlineNode;
        expect(rtfLink?.url).toBe('https://example.com');

        const txtOut = await txtAdapter.export(doc);
        expect(txtOut).toContain('Docs (https://example.com)');
        expect(txtOut).toContain('---');
    });

    it('round-trips links, inline styles, indent, code language, and meta via CanonicalLexicalConverter', () => {
        const editor = createEditor({
            namespace: 'TestConverter',
            nodes: [HeadingNode, ListNode, ListItemNode, QuoteNode, CodeNode, CodeHighlightNode, AutoLinkNode, LinkNode],
            onError: (e) => {
                throw e;
            },
        });

        const source: CanonicalDocument = {
            type: 'document',
            meta: { pageSize: 'Letter', frontmatterRaw: '---\npage_size: Letter\n---', frontmatter: { page_size: 'Letter' } },
            children: [
                {
                    type: 'heading',
                    level: 5,
                    align: 'center',
                    children: [{ type: 'text', text: 'Deep Heading' }],
                },
                {
                    type: 'paragraph',
                    indent: 2,
                    children: [
                        { type: 'text', text: 'Styled', marks: ['bold', 'subscript', 'highlight'], style: { color: '#dc2626', fontFamily: 'Georgia, serif' } },
                        { type: 'text', text: ' ' },
                        { type: 'link', url: 'https://writing.ai', children: [{ type: 'text', text: 'Home' }] },
                    ],
                },
                {
                    type: 'codeblock',
                    language: 'python',
                    children: [{ type: 'text', text: 'print(1)' }],
                },
            ],
        };

        canonicalToLexical(editor, source);
        const roundTripped = lexicalToCanonical(editor);

        expect(roundTripped.meta?.pageSize).toBe('Letter');
        expect(roundTripped.children[0].level).toBe(5);
        expect(roundTripped.children[0].align).toBe('center');
        expect(roundTripped.children[1].indent).toBe(2);
        const styledText = roundTripped.children[1].children[0] as TextNode;
        expect(styledText.marks).toContain('subscript');
        expect(styledText.marks).toContain('highlight');
        expect(styledText.style?.color).toBe('#dc2626');
        const linkNode = roundTripped.children[1].children[2] as LinkInlineNode;
        expect(linkNode.type).toBe('link');
        expect(linkNode.url).toBe('https://writing.ai');
        expect(roundTripped.children[2].language).toBe('python');
    });
});

describe('Phase 2 Rich Structural Blocks (Tables, Callouts, Page Breaks, Images)', () => {
    const mdAdapter = new MarkdownFormatAdapter();
    const htmlAdapter = new HtmlFormatAdapter();
    const docxAdapter = new DocxFormatAdapter();
    const rtfAdapter = new RtfFormatAdapter();
    const txtAdapter = new TextFormatAdapter();

    it('round-trips GFM tables with alignments, callouts, page breaks, and images across all 5 formats', async () => {
        const mdInput = [
            '| Name | Role | Score |',
            '| :--- | :---: | ---: |',
            '| Alice | Lead | 98 |',
            '| Bob | Editor | 92 |',
            '',
            '> [!TIP]',
            '> Keep chapters concise.',
            '',
            '<!-- pagebreak -->',
            '',
            '![Map](assets/map.png "World Map")',
        ].join('\n');

        const doc = await mdAdapter.import(mdInput);
        expect(doc.children).toHaveLength(4);
        expect(doc.children[0].type).toBe('table');
        expect(doc.children[0].colAlignments).toEqual(['left', 'center', 'right']);
        expect(doc.children[1].type).toBe('callout');
        expect(doc.children[1].calloutType).toBe('tip');
        expect(doc.children[2].type).toBe('pagebreak');
        expect(doc.children[3].type).toBe('image');
        expect(doc.children[3].src).toBe('assets/map.png');

        // MD export
        const mdOut = await mdAdapter.export(doc);
        expect(mdOut).toContain('| Name | Role | Score |');
        expect(mdOut).toContain('| :--- | :---: | ---: |');
        expect(mdOut).toContain('> [!TIP]');
        expect(mdOut).toContain('<!-- pagebreak -->');
        expect(mdOut).toContain('![Map](assets/map.png "World Map")');

        // HTML export + re-import
        const htmlOut = await htmlAdapter.export(doc);
        expect(htmlOut).toContain('<table>');
        expect(htmlOut).toContain('data-callout="tip"');
        expect(htmlOut).toContain('data-page-break="true"');
        expect(htmlOut).toContain('<img src="assets/map.png" alt="Map"');
        const htmlReimported = await htmlAdapter.import(htmlOut);
        expect(htmlReimported.children[0].type).toBe('table');
        expect(htmlReimported.children[1].type).toBe('callout');
        expect(htmlReimported.children[2].type).toBe('pagebreak');
        expect(htmlReimported.children[3].type).toBe('image');

        // DOCX export + mammoth re-import (verifies table survived OOXML)
        const docxBin = await docxAdapter.export(doc);
        expect(docxBin.byteLength).toBeGreaterThan(200);
        const docxReimported = await docxAdapter.import(docxBin);
        expect(docxReimported.children.some((c) => c.type === 'table')).toBe(true);

        // RTF export + re-import
        const rtfOut = await rtfAdapter.export(doc);
        expect(rtfOut).toContain('\\trowd');
        expect(rtfOut).toContain('\\page');
        const rtfReimported = await rtfAdapter.import(rtfOut);
        expect(rtfReimported.children.some((c) => c.type === 'table')).toBe(true);
        expect(rtfReimported.children.some((c) => c.type === 'pagebreak')).toBe(true);

        // TXT export
        const txtOut = await txtAdapter.export(doc);
        expect(txtOut).toContain('Name | Role | Score');
        expect(txtOut).toContain('[TIP] Keep chapters concise.');
        expect(txtOut).toContain('[Image: Map]');
    });

    it('round-trips TableNode, CalloutNode, PageBreakNode, and ImageNode via CanonicalLexicalConverter', () => {
        const editor = createEditor({
            namespace: 'TestPhase2Converter',
            nodes: [
                HeadingNode,
                ListNode,
                ListItemNode,
                QuoteNode,
                CodeNode,
                CodeHighlightNode,
                AutoLinkNode,
                LinkNode,
                HorizontalRuleNode,
                TableNode,
                TableRowNode,
                TableCellNode,
                CalloutNode,
                PageBreakNode,
                ImageNode,
            ],
            onError: (e) => {
                throw e;
            },
        });

        const doc: CanonicalDocument = {
            type: 'document',
            children: [
                {
                    type: 'table',
                    colAlignments: ['left', 'right'],
                    children: [
                        {
                            type: 'tablerow',
                            isHeader: true,
                            children: [
                                { type: 'tablecell', isHeader: true, align: 'left', children: [{ type: 'text', text: 'Item' }] },
                                { type: 'tablecell', isHeader: true, align: 'right', children: [{ type: 'text', text: 'Qty' }] },
                            ],
                        },
                        {
                            type: 'tablerow',
                            children: [
                                { type: 'tablecell', align: 'left', children: [{ type: 'text', text: 'Quill' }] },
                                { type: 'tablecell', align: 'right', children: [{ type: 'text', text: '3' }] },
                            ],
                        },
                    ],
                },
                {
                    type: 'callout',
                    calloutType: 'warning',
                    children: [{ type: 'paragraph', children: [{ type: 'text', text: 'Fragile ink' }] }],
                },
                { type: 'pagebreak', children: [] },
                { type: 'image', src: 'assets/cover.png', alt: 'Cover', width: 320, children: [] },
            ],
        };

        canonicalToLexical(editor, doc);
        const back = lexicalToCanonical(editor);

        expect(back.children).toHaveLength(4);
        expect(back.children[0].type).toBe('table');
        expect(back.children[0].children).toHaveLength(2);
        expect(back.children[1].type).toBe('callout');
        expect(back.children[1].calloutType).toBe('warning');
        expect(back.children[2].type).toBe('pagebreak');
        expect(back.children[3].type).toBe('image');
        expect(back.children[3].width).toBe(320);
    });
});

describe('Phase 3 Bookmarks, Footnotes & Dynamic Table of Contents', () => {
    const mdAdapter = new MarkdownFormatAdapter();
    const htmlAdapter = new HtmlFormatAdapter();
    const docxAdapter = new DocxFormatAdapter();
    const rtfAdapter = new RtfFormatAdapter();
    const txtAdapter = new TextFormatAdapter();

    it('round-trips Bookmarks, Footnotes, and TOC across MD, HTML, DOCX, RTF, and TXT', async () => {
        const mdInput = [
            '<!-- toc -->',
            '- [Introduction](#introduction)',
            '<!-- /toc -->',
            '',
            '# Introduction',
            '',
            'Here is <a id="key-clue" data-bookmark="Key Clue"></a>an important clue[^1] with [jump link](#key-clue).',
            '',
            '[^1]: Found inside the vault ledger.',
        ].join('\n');

        const doc = await mdAdapter.import(mdInput);
        expect(doc.children[0].type).toBe('toc');
        expect(doc.children[1].type).toBe('heading');
        const para = doc.children[2];
        expect(para.children.some((c) => c.type === 'bookmark' && c.id === 'key-clue')).toBe(true);
        expect(para.children.some((c) => c.type === 'footnote_ref' && c.id === '1')).toBe(true);
        expect(doc.meta?.footnotes?.['1']).toBeDefined();

        // MD export
        const mdOut = await mdAdapter.export(doc);
        expect(mdOut).toContain('<!-- toc -->');
        expect(mdOut).toContain('- [Introduction](#introduction)');
        expect(mdOut).toContain('<a id="key-clue" data-bookmark="Key Clue"></a>');
        expect(mdOut).toContain('[^1]');
        expect(mdOut).toContain('[^1]: Found inside the vault ledger.');

        // HTML export & re-import
        const htmlOut = await htmlAdapter.export(doc);
        expect(htmlOut).toContain('data-toc="true"');
        expect(htmlOut).toContain('id="key-clue"');
        expect(htmlOut).toContain('<section class="footnotes">');
        const htmlDoc = await htmlAdapter.import(htmlOut);
        expect(htmlDoc.children.some((c) => c.type === 'toc')).toBe(true);
        expect(htmlDoc.meta?.footnotes?.['1']).toBeDefined();

        // DOCX export
        const docxBin = await docxAdapter.export(doc);
        expect(docxBin.byteLength).toBeGreaterThan(200);

        // RTF export & re-import
        const rtfOut = await rtfAdapter.export(doc);
        expect(rtfOut).toContain('{\\*\\bkmkstart key-clue}');
        expect(rtfOut).toContain('{\\footnote');
        const rtfDoc = await rtfAdapter.import(rtfOut);
        const hasBm = rtfDoc.children.some((b) =>
            b.children.some((c) => c.type === 'bookmark' && c.id === 'key-clue'),
        );
        expect(hasBm).toBe(true);

        // TXT export
        const txtOut = await txtAdapter.export(doc);
        expect(txtOut).toContain('[1]: Found inside the vault ledger.');
    });

    it('round-trips BookmarkNode, FootnoteRefNode, and TableOfContentsNode via CanonicalLexicalConverter', () => {
        const editor = createEditor({
            namespace: 'TestPhase3Converter',
            nodes: [
                HeadingNode,
                ListNode,
                ListItemNode,
                QuoteNode,
                CodeNode,
                CodeHighlightNode,
                AutoLinkNode,
                LinkNode,
                HorizontalRuleNode,
                TableNode,
                TableRowNode,
                TableCellNode,
                CalloutNode,
                PageBreakNode,
                ImageNode,
                BookmarkNode,
                FootnoteRefNode,
                TableOfContentsNode,
            ],
            onError: (e) => {
                throw e;
            },
        });

        const source: CanonicalDocument = {
            type: 'document',
            meta: {
                footnotes: {
                    '1': [{ type: 'text', text: 'Citation note' }],
                },
            },
            children: [
                { type: 'toc', maxDepth: 4, children: [] },
                { type: 'heading', level: 1, children: [{ type: 'text', text: 'Prologue' }] },
                {
                    type: 'paragraph',
                    children: [
                        { type: 'bookmark', id: 'start-anchor', label: 'Start Anchor' },
                        { type: 'text', text: 'Opening sentence' },
                        { type: 'footnote_ref', id: '1' },
                    ],
                },
            ],
        };

        canonicalToLexical(editor, source);
        const back = lexicalToCanonical(editor);

        expect(back.children[0].type).toBe('toc');
        expect(back.children[0].maxDepth).toBe(4);
        expect(back.children[2].children[0]).toEqual({
            type: 'bookmark',
            id: 'start-anchor',
            label: 'Start Anchor',
        });
        expect(back.children[2].children[2]).toEqual({
            type: 'footnote_ref',
            id: '1',
            content: 'Citation note',
        });
        expect(back.meta?.footnotes?.['1']).toEqual([{ type: 'text', text: 'Citation note' }]);
    });
});
