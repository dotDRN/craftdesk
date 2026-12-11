import { describe, it, expect } from 'vitest';
import { analyzeExportFidelity } from '../ExportFidelityAnalyzer';
import type { CanonicalDocument } from '../CanonicalDocument';
import { formatRegistry } from '../FormatRegistry';

describe('Phase 4: Export Fidelity & Cross-Format Conversion', () => {
  const richDocument: CanonicalDocument = {
    type: 'document',
    children: [
      {
        type: 'heading',
        level: 1,
        children: [{ type: 'text', text: 'Chapter One', style: { fontFamily: 'Georgia', fontSize: '18pt' } }],
      },
      {
        type: 'paragraph',
        children: [
          { type: 'text', text: 'Elena held the ', style: { color: '#112233' } },
          { type: 'bookmark', id: 'bm-1', label: 'Starlight Compass' },
          { type: 'footnote_ref', id: '1', content: 'Forged in the First Era.' },
        ],
      },
      {
        type: 'callout',
        calloutType: 'note',
        children: [{ type: 'paragraph', children: [{ type: 'text', text: 'Lore reminder.' }] }],
      },
      {
        type: 'list',
        listType: 'check',
        children: [
          {
            type: 'listitem',
            checked: true,
            children: [{ type: 'text', text: 'Verify timeline' }],
          },
        ],
      },
      {
        type: 'table',
        children: [
          {
            type: 'tablerow',
            children: [
              { type: 'tablecell', isHeader: true, children: [{ type: 'paragraph', children: [{ type: 'text', text: 'Name' }] }] },
            ],
          },
        ],
      },
      {
        type: 'image',
        src: 'assets/map.png',
        alt: 'Harbor Map',
        children: [],
      },
    ],
  };

  it('analyzes export fidelity across all 6 target formats', () => {
    expect(analyzeExportFidelity(null, 'docx')).toEqual({ level: 'HIGH', notes: [] });

    const txtReport = analyzeExportFidelity(richDocument, 'txt');
    expect(txtReport.level).toBe('LOSSY');
    expect(txtReport.notes.some((n) => n.includes('table'))).toBe(true);
    expect(txtReport.notes.some((n) => n.includes('bookmark'))).toBe(true);
    expect(txtReport.notes.some((n) => n.includes('image'))).toBe(true);
    expect(txtReport.notes.some((n) => n.includes('typography'))).toBe(true);

    const mdWithFonts = analyzeExportFidelity(richDocument, 'md');
    expect(mdWithFonts.level).toBe('PARTIAL');
    expect(mdWithFonts.notes.some((n) => n.includes('font family/size'))).toBe(true);

    const mdCleanDoc: CanonicalDocument = {
      type: 'document',
      children: [
        richDocument.children[2],
        richDocument.children[3],
        richDocument.children[4],
      ],
    };
    const mdExact = analyzeExportFidelity(mdCleanDoc, 'md');
    expect(mdExact.level).toBe('EXACT');
    expect(mdExact.notes.some((n) => n.includes('Preserved cleanly'))).toBe(true);

    const rtfWithImg = analyzeExportFidelity(richDocument, 'rtf');
    expect(rtfWithImg.level).toBe('PARTIAL');
    expect(rtfWithImg.notes[0]).toContain('[Image]');

    const rtfNoImg = analyzeExportFidelity(mdCleanDoc, 'rtf');
    expect(rtfNoImg.level).toBe('HIGH');

    for (const target of ['docx', 'html', 'pdf'] as const) {
      const report = analyzeExportFidelity(richDocument, target);
      expect(report.level).toBe('HIGH');
      expect(report.notes.some((n) => n.includes('Full structural fidelity'))).toBe(true);
    }
  });

  it('converts a rich Markdown manuscript across HTML, DOCX, RTF, and TXT without data loss', async () => {
    const mdSource = [
      '# The Obsidian Archive',
      '',
      'Elena stepped into the **quiet** vault with *lantern* light.',
      '',
      '> Silence lingered between the iron shelves.',
      '',
      '- First ledger',
      '- Second ledger',
      '',
      '| Relic | Vault |',
      '| --- | --- |',
      '| Astrolabe | North Wing |',
    ].join('\n');

    const mdAdapter = formatRegistry.getAdapterForExtension('story.md')!;
    const htmlAdapter = formatRegistry.getAdapterForExtension('story.html')!;
    const docxAdapter = formatRegistry.getAdapterForExtension('story.docx')!;
    const rtfAdapter = formatRegistry.getAdapterForExtension('story.rtf')!;
    const txtAdapter = formatRegistry.getAdapterForExtension('story.txt')!;

    const canonical = await mdAdapter.import(mdSource);
    const coreTokens = ['The Obsidian Archive', 'Elena stepped into the', 'Silence lingered', 'First ledger', 'Astrolabe', 'North Wing'];

    // HTML export + re-import
    const htmlOut = await htmlAdapter.export(canonical);
    const htmlDoc = await htmlAdapter.import(htmlOut);
    const htmlBack = await mdAdapter.export(htmlDoc);
    for (const tok of coreTokens) expect(htmlBack).toContain(tok);

    // DOCX export (ZIP magic header PK\x03\x04) + re-import
    const docxOut = await docxAdapter.export(canonical);
    expect(docxOut).toBeInstanceOf(Uint8Array);
    const docxBytes = docxOut as Uint8Array;
    expect(Array.from(docxBytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const docxDoc = await docxAdapter.import(docxBytes);
    const docxBack = await mdAdapter.export(docxDoc);
    for (const tok of coreTokens) expect(docxBack).toContain(tok);

    // RTF export ({\rtf1 header) + re-import
    const rtfOut = (await rtfAdapter.export(canonical)) as string;
    expect(rtfOut.startsWith('{\\rtf1')).toBe(true);
    const rtfDoc = await rtfAdapter.import(rtfOut);
    const rtfBack = await mdAdapter.export(rtfDoc);
    for (const tok of coreTokens) expect(rtfBack).toContain(tok);

    // TXT export + re-import
    const txtOut = (await txtAdapter.export(canonical)) as string;
    const txtDoc = await txtAdapter.import(txtOut);
    const txtBack = await mdAdapter.export(txtDoc);
    for (const tok of coreTokens) expect(txtBack).toContain(tok);
  });
});
