import type { CanonicalDocument, CanonicalNode } from './CanonicalDocument';

export type ExportTargetFormat = 'md' | 'docx' | 'rtf' | 'html' | 'txt' | 'pdf';

export interface ExportFidelityReport {
  level: 'EXACT' | 'HIGH' | 'PARTIAL' | 'LOSSY';
  notes: string[];
}

export function analyzeExportFidelity(
  doc: CanonicalDocument | undefined | null,
  target: ExportTargetFormat,
): ExportFidelityReport {
  if (!doc || !Array.isArray(doc.children)) {
    return { level: 'HIGH', notes: [] };
  }

  let tables = 0;
  let bookmarks = 0;
  let footnotes = 0;
  let callouts = 0;
  let images = 0;
  let checklists = 0;
  let hasInlineFonts = false;
  let hasCustomColors = false;

  const walk = (nodes: CanonicalNode[]) => {
    for (const n of nodes) {
      if (n.type === 'table') tables++;
      else if (n.type === 'bookmark') bookmarks++;
      else if (n.type === 'footnote_ref') footnotes++;
      else if (n.type === 'callout') callouts++;
      else if (n.type === 'image') images++;
      else if (n.type === 'list' && n.listType === 'check') checklists++;
      else if (n.type === 'text') {
        if (n.style?.fontFamily || n.style?.fontSize) hasInlineFonts = true;
        if (n.style?.color || n.style?.backgroundColor) hasCustomColors = true;
      }
      if ('children' in n && Array.isArray(n.children)) {
        walk(n.children);
      }
    }
  };
  walk(doc.children);

  const notes: string[] = [];

  if (target === 'txt') {
    if (tables > 0) notes.push(`${tables} table(s) will be converted to pipe-separated plain text.`);
    if (bookmarks > 0) notes.push(`${bookmarks} bookmark anchor(s) will be omitted in Plain Text.`);
    if (images > 0) notes.push(`${images} image(s) will export as [Image] placeholders.`);
    if (hasCustomColors || hasInlineFonts) {
      notes.push('Text colors, highlights, and typography are stripped in Plain Text.');
    }
    return { level: notes.length > 0 ? 'LOSSY' : 'HIGH', notes };
  }

  if (target === 'md') {
    if (hasInlineFonts) {
      notes.push('Per-span font family/size overrides are omitted in Markdown body (use .docx/.html/.pdf to preserve inline fonts).');
    }
    if (tables > 0 || bookmarks > 0 || footnotes > 0 || callouts > 0 || checklists > 0) {
      const preserved: string[] = [];
      if (tables > 0) preserved.push(`${tables} table(s)`);
      if (bookmarks > 0) preserved.push(`${bookmarks} bookmark(s)`);
      if (footnotes > 0) preserved.push(`${footnotes} footnote(s)`);
      if (callouts > 0) preserved.push(`${callouts} callout(s)`);
      if (checklists > 0) preserved.push(`${checklists} checklist(s)`);
      notes.push(`Preserved cleanly in GFM/portable Markdown: ${preserved.join(', ')}.`);
    }
    return { level: hasInlineFonts ? 'PARTIAL' : 'EXACT', notes };
  }

  if (target === 'rtf') {
    if (images > 0) {
      notes.push(`${images} image(s) will export as [Image] placeholders in RTF.`);
    }
    return { level: images > 0 ? 'PARTIAL' : 'HIGH', notes };
  }

  if (target === 'docx' || target === 'html' || target === 'pdf') {
    const rich: string[] = [];
    if (tables > 0) rich.push(`${tables} table(s)`);
    if (bookmarks > 0) rich.push(`${bookmarks} bookmark(s)`);
    if (footnotes > 0) rich.push(`${footnotes} footnote(s)`);
    if (callouts > 0) rich.push(`${callouts} callout(s)`);
    if (rich.length > 0) {
      notes.push(`Full structural fidelity for ${rich.join(', ')}.`);
    }
    return { level: 'HIGH', notes };
  }

  return { level: 'HIGH', notes };
}
