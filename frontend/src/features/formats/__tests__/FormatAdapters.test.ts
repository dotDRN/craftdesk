import { describe, it, expect } from 'vitest';
import { MarkdownFormatAdapter } from '../adapters/MarkdownFormatAdapter';
import { TextFormatAdapter } from '../adapters/TextFormatAdapter';
import { HtmlFormatAdapter } from '../adapters/HtmlFormatAdapter';
import { formatRegistry } from '../FormatRegistry';
import { markdownFixtures, plainTextFixtures, edgeCases } from './fixtures';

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

describe('FormatRegistry Extension Mapping', () => {
    it('correctly maps all standard file extensions to registered adapters', () => {
        expect(formatRegistry.getAdapterForExtension('chapter1.md')?.id).toBe('md');
        expect(formatRegistry.getAdapterForExtension('chapter1.markdown')?.id).toBe('md');
        expect(formatRegistry.getAdapterForExtension('chapter1.MD')?.id).toBe('md');
        expect(formatRegistry.getAdapterForExtension('notes.txt')?.id).toBe('txt');
        expect(formatRegistry.getAdapterForExtension('story.html')?.id).toBe('html');
        expect(formatRegistry.getAdapterForExtension('story.htm')?.id).toBe('html');
    });

    it('returns undefined for unsupported file extensions', () => {
        expect(formatRegistry.getAdapterForExtension('novel.docx')).toBeUndefined();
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
    });
});
