import React from 'react';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin';
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary';
import { HeadingNode, QuoteNode } from '@lexical/rich-text';
import { ListNode, ListItemNode } from '@lexical/list';
import { CodeNode, CodeHighlightNode } from '@lexical/code';
import { AutoLinkNode, LinkNode } from '@lexical/link';
import { $setBlocksType } from '@lexical/selection';
import { $getSelection, $isRangeSelection, FORMAT_TEXT_COMMAND, FORMAT_ELEMENT_COMMAND, UNDO_COMMAND, REDO_COMMAND, $createParagraphNode, $getRoot } from 'lexical';
import { INSERT_ORDERED_LIST_COMMAND, INSERT_UNORDERED_LIST_COMMAND } from '@lexical/list';
import { $createHeadingNode, $createQuoteNode } from '@lexical/rich-text';
import { $createCodeNode } from '@lexical/code';
import type { EditorState } from 'lexical';
import { SelectionMenuPlugin } from './editor/plugins/SelectionMenuPlugin';
import { ProposalPlugin } from './editor/plugins/ProposalPlugin';

const theme = {
    ltr: 'text-left',
    rtl: 'text-right',
    placeholder: 'text-gray-400 absolute top-0 left-0 pointer-events-none',
    paragraph: 'mb-4 text-gray-800 leading-relaxed',
    quote: 'border-l-4 border-gray-300 pl-4 italic text-gray-600 mb-4',
    heading: {
        h1: 'text-3xl font-bold mb-4 mt-6',
        h2: 'text-2xl font-bold mb-3 mt-5',
        h3: 'text-xl font-bold mb-2 mt-4',
    },
    list: {
        ul: 'list-disc list-inside mb-4',
        ol: 'list-decimal list-inside mb-4',
    },
    text: {
        bold: 'font-bold',
        italic: 'italic',
        underline: 'underline',
        strikethrough: 'line-through',
        code: 'bg-gray-100 px-1 py-0.5 rounded font-mono text-sm'
    },
    code: 'bg-gray-100 p-4 rounded font-mono text-sm mb-4 block'
};

const CanonicalInitPlugin = ({ canonical }: { canonical?: CanonicalDocument }) => {
    const [editor] = useLexicalComposerContext();
    React.useEffect(() => {
        if (canonical) {
            canonicalToLexical(editor, canonical);
        }
    }, [editor, canonical]);
    return null;
};

const ToolbarPlugin = () => {
    const [editor] = useLexicalComposerContext();
    
    const formatHeading = (headingSize: 'h1' | 'h2' | 'h3') => {
        editor.update(() => {
            const selection = $getSelection();
            if ($isRangeSelection(selection)) {
                $setBlocksType(selection, () => $createHeadingNode(headingSize));
            }
        });
    };

    const formatParagraph = () => {
        editor.update(() => {
            const selection = $getSelection();
            if ($isRangeSelection(selection)) {
                $setBlocksType(selection, () => $createParagraphNode());
            }
        });
    };

    const formatQuote = () => {
        editor.update(() => {
            const selection = $getSelection();
            if ($isRangeSelection(selection)) {
                $setBlocksType(selection, () => $createQuoteNode());
            }
        });
    };

    const formatCode = () => {
        editor.update(() => {
            const selection = $getSelection();
            if ($isRangeSelection(selection)) {
                $setBlocksType(selection, () => $createCodeNode());
            }
        });
    };

    return (
        <div className="flex gap-2 p-2 border-b border-gray-200 bg-white shadow-sm z-10 sticky top-0 flex-wrap">
            <button onClick={() => editor.dispatchCommand(UNDO_COMMAND, undefined)} className="p-1.5 hover:bg-gray-100 rounded text-sm font-medium">Undo</button>
            <button onClick={() => editor.dispatchCommand(REDO_COMMAND, undefined)} className="p-1.5 hover:bg-gray-100 rounded text-sm font-medium">Redo</button>
            <div className="w-px h-6 bg-gray-300 self-center mx-1" />
            <button onClick={formatParagraph} className="p-1.5 hover:bg-gray-100 rounded text-sm font-medium">P</button>
            <button onClick={() => formatHeading('h1')} className="p-1.5 hover:bg-gray-100 rounded text-sm font-medium">H1</button>
            <button onClick={() => formatHeading('h2')} className="p-1.5 hover:bg-gray-100 rounded text-sm font-medium">H2</button>
            <button onClick={() => formatHeading('h3')} className="p-1.5 hover:bg-gray-100 rounded text-sm font-medium">H3</button>
            <button onClick={formatQuote} className="p-1.5 hover:bg-gray-100 rounded text-sm font-medium">Quote</button>
            <button onClick={formatCode} className="p-1.5 hover:bg-gray-100 rounded text-sm font-medium">CodeBlock</button>
            <div className="w-px h-6 bg-gray-300 self-center mx-1" />
            <button onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold')} className="p-1.5 hover:bg-gray-100 rounded font-bold">B</button>
            <button onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'italic')} className="p-1.5 hover:bg-gray-100 rounded italic">I</button>
            <button onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'underline')} className="p-1.5 hover:bg-gray-100 rounded underline">U</button>
            <button onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'strikethrough')} className="p-1.5 hover:bg-gray-100 rounded line-through">S</button>
            <button onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'code')} className="p-1.5 hover:bg-gray-100 rounded font-mono text-sm">{'<>'}</button>
            <div className="w-px h-6 bg-gray-300 self-center mx-1" />
            <button onClick={() => editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined)} className="p-1.5 hover:bg-gray-100 rounded text-sm">Bullet List</button>
            <button onClick={() => editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined)} className="p-1.5 hover:bg-gray-100 rounded text-sm">Num List</button>
            <div className="w-px h-6 bg-gray-300 self-center mx-1" />
            <button onClick={() => editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, 'left')} className="p-1.5 hover:bg-gray-100 rounded text-sm">Left</button>
            <button onClick={() => editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, 'center')} className="p-1.5 hover:bg-gray-100 rounded text-sm">Center</button>
        </div>
    );
};

import type { CanonicalDocument } from '../features/formats/CanonicalDocument';
import { canonicalToLexical } from '../features/editor/CanonicalLexicalConverter';
import type { LexicalEditor } from 'lexical';

interface LexicalEditorProps {
    canonicalContent?: CanonicalDocument;
    onChange: (editor: LexicalEditor, wordCount: number, charCount: number) => void;
}

export const LexicalEditorComponent = ({ canonicalContent, onChange }: LexicalEditorProps) => {
    const initialConfig = {
        namespace: 'WritingStudioEditor',
        theme,
        editorState: undefined,
        nodes: [
            HeadingNode,
            ListNode,
            ListItemNode,
            QuoteNode,
            CodeNode,
            CodeHighlightNode,
            AutoLinkNode,
            LinkNode
        ],
        onError(error: Error) {
            console.error('Lexical Error:', error);
        },
    };

    return (
        <LexicalComposer initialConfig={initialConfig}>
            <div className="flex flex-col h-full relative">
                <ToolbarPlugin />
                <div className="flex-1 overflow-y-auto p-8 relative">
                    <div className="max-w-3xl mx-auto relative h-full">
                        <RichTextPlugin
                            contentEditable={<ContentEditable className="min-h-full outline-none" />}
                            placeholder={<div className={theme.placeholder}>Start writing...</div>}
                            ErrorBoundary={LexicalErrorBoundary}
                        />
                        <HistoryPlugin />
                        <CanonicalInitPlugin canonical={canonicalContent} />
                        <OnChangePlugin 
                            onChange={(editorState: EditorState, editor: LexicalEditor) => {
                                editorState.read(() => {
                                    const textContent = $getRoot().getTextContent();
                                    const charCount = textContent.length;
                                    const wordCount = textContent.trim().split(/\s+/).filter(word => word.length > 0).length;
                                    onChange(editor, wordCount, charCount);
                                });
                            }} 
                        />
                        <SelectionMenuPlugin />
                        <ProposalPlugin />
                    </div>
                </div>
            </div>
        </LexicalComposer>
    );
};

