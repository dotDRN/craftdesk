import type { CanonicalDocument, Mark, TextAlign } from '../../features/formats/CanonicalDocument';

export type AIBlockType =
  | 'paragraph'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'quote'
  | 'bullet'
  | 'number'
  | 'code';

export type AIEditorOperation =
  | {
      type: 'replace_selection';
      block_id: string;
      selected_text: string;
      replacement_text: string;
    }
  | {
      type: 'replace_block';
      block_id: string;
      content_markdown: string;
    }
  | {
      type: 'replace_block_range';
      start_block_id: string;
      end_block_id: string;
      content_markdown: string;
    }
  | {
      type: 'insert_blocks';
      anchor_block_id?: string | null; // block_id, 'start', 'end', or 'cursor'
      position?: 'before' | 'after';
      content_markdown: string;
    }
  | {
      type: 'delete_blocks';
      block_ids: string[];
    }
  | {
      type: 'find_and_replace';
      find: string;
      replace: string;
      block_id?: string | null;
      match_case?: boolean;
      replace_all?: boolean;
    }
  | {
      type: 'format_blocks';
      block_ids: string[];
      block_type?: AIBlockType | null;
      alignment?: TextAlign | null;
      font_family?: string | null;
      font_size?: string | null;
    }
  | {
      type: 'format_inline';
      block_id: string;
      target_text: string;
      marks: Mark[];
      action?: 'add' | 'remove' | 'toggle';
    }
  | {
      type: 'reorder_blocks';
      block_ids: string[];
      target_anchor_id: string;
      position?: 'before' | 'after';
    }
  | {
      type: 'replace_document';
      content_markdown: string;
    }
  | {
      type: 'clear_document';
    };

export interface IndexedBlock {
  id: string;
  lexicalKey: string;
  index: number;
  type: 'paragraph' | 'heading' | 'list' | 'quote' | 'codeblock';
  level?: number;
  listType?: 'bullet' | 'number';
  text: string;
  markdown: string;
  contentHash: string;
}

export interface DocumentOutlineEntry {
  block_id: string;
  type: string;
  level?: number;
  preview: string;
}

export interface DocumentStyleProfile {
  word_count: number;
  paragraph_count: number;
  has_headings: boolean;
  heading_levels: number[];
  has_lists: boolean;
  dominant_font_family?: string;
  dominant_font_size?: string;
}

export interface DocumentBlocksSnapshot {
  blocks: IndexedBlock[];
  outline: DocumentOutlineEntry[];
  bufferVersion: number;
  totalChars: number;
  estimatedTokens: number;
  focusBlockIndex?: number;
  cursorBlockId?: string;
  selectedBlockIds: string[];
  isEmptyDocument: boolean;
  documentStyle: DocumentStyleProfile;
}

export interface AIEditorExecutionResult {
  ok: boolean;
  appliedCount: number;
  affectedBlockKeys: string[];
  beforeCanonical: CanonicalDocument;
  afterCanonical: CanonicalDocument;
  summary: string;
  error?: string;
}
