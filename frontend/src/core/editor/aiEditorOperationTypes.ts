import type {
  CalloutType,
  CanonicalDocument,
  Mark,
  TextAlign,
} from '../../features/formats/CanonicalDocument';

export type AIBlockType =
  | 'paragraph'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'h5'
  | 'h6'
  | 'quote'
  | 'bullet'
  | 'number'
  | 'check'
  | 'code'
  | 'callout';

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
      callout_type?: CalloutType | null;
      indent?: number | null;
      line_height?: number | null;
      clear_formatting?: boolean | null;
    }
  | {
      type: 'format_inline';
      block_id: string;
      target_text: string;
      marks: Mark[];
      action?: 'add' | 'remove' | 'toggle';
      text_color?: string | null;
      highlight_color?: string | null;
    }
  | {
      type: 'reorder_blocks';
      block_ids: string[];
      target_anchor_id: string;
      position?: 'before' | 'after';
    }
  | {
      type: 'insert_table';
      anchor_block_id?: string | null;
      position?: 'before' | 'after';
      headers: string[];
      rows: string[][];
      alignments?: ('left' | 'center' | 'right')[];
    }
  | {
      type: 'update_table';
      block_id: string;
      action:
        | 'set_cell'
        | 'add_row'
        | 'delete_row'
        | 'add_column'
        | 'delete_column'
        | 'set_alignment';
      row_index?: number;
      col_index?: number;
      cell_value?: string;
      row_values?: string[];
      col_header?: string;
      col_values?: string[];
      alignment?: 'left' | 'center' | 'right';
    }
  | {
      type: 'manage_bookmark';
      action: 'add' | 'remove' | 'rename';
      block_id?: string;
      bookmark_id: string;
      label?: string;
      new_bookmark_id?: string;
    }
  | {
      type: 'insert_link';
      block_id: string;
      target_text: string;
      url: string;
      title?: string;
    }
  | {
      type: 'insert_special_block';
      anchor_block_id?: string | null;
      position?: 'before' | 'after';
      kind: 'horizontal_rule' | 'page_break' | 'table_of_contents' | 'callout' | 'footnote';
      callout_type?: CalloutType;
      content_markdown?: string;
      footnote_id?: string;
      block_id?: string;
    }
  | {
      type: 'toggle_checklist_item';
      block_id: string;
      item_index: number;
      checked: boolean;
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
  type:
    | 'paragraph'
    | 'heading'
    | 'list'
    | 'quote'
    | 'codeblock'
    | 'table'
    | 'hr'
    | 'pagebreak'
    | 'callout'
    | 'image'
    | 'toc';
  level?: number;
  listType?: 'bullet' | 'number' | 'check';
  text: string;
  markdown: string;
  contentHash: string;
}

export interface IndexedBookmark {
  id: string;
  label?: string;
  block_id: string;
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
  has_tables?: boolean;
  has_checklists?: boolean;
  bookmark_ids?: string[];
  dominant_font_family?: string;
  dominant_font_size?: string;
}

export interface DocumentBlocksSnapshot {
  blocks: IndexedBlock[];
  outline: DocumentOutlineEntry[];
  bookmarks: IndexedBookmark[];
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
