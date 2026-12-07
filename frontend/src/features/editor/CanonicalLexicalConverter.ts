import type { CanonicalDocument, ElementNode, TextNode } from '../formats/CanonicalDocument';
import { $createParagraphNode, $createTextNode, $getRoot, $isElementNode, $isTextNode } from 'lexical';
import type { LexicalEditor, ElementNode as LexicalElementNode } from 'lexical';
import { $createHeadingNode, $isHeadingNode } from '@lexical/rich-text';
import { $createQuoteNode, $isQuoteNode } from '@lexical/rich-text';
import { $createListNode, $createListItemNode, $isListNode, $isListItemNode } from '@lexical/list';
import { $createCodeNode, $isCodeNode } from '@lexical/code';

export const canonicalToLexical = (editor: LexicalEditor, canonical: CanonicalDocument) => {
    editor.update(() => {
        const root = $getRoot();
        root.clear();

        for (const child of canonical.children) {
            const node = buildLexicalNode(child);
            if (node) {
                root.append(node);
            }
        }
    }, { discrete: true });
};

const buildLexicalNode = (node: ElementNode | TextNode): any => {
    if (node.type === 'text') {
        const textNode = $createTextNode(node.text);
        let format = 0;
        if (node.marks) {
            if (node.marks.includes('bold')) format |= 1;
            if (node.marks.includes('italic')) format |= 2;
            if (node.marks.includes('strikethrough')) format |= 4;
            if (node.marks.includes('underline')) format |= 8;
            if (node.marks.includes('code')) format |= 16;
        }
        textNode.setFormat(format);
        return textNode;
    }

    let elementNode: LexicalElementNode | null = null;
    
    switch (node.type) {
        case 'paragraph':
            elementNode = $createParagraphNode();
            break;
        case 'heading':
            const level = node.level || 1;
            elementNode = $createHeadingNode(('h' + level) as any);
            break;
        case 'quote':
            elementNode = $createQuoteNode();
            break;
        case 'list':
            elementNode = $createListNode(node.listType || 'bullet');
            break;
        case 'listitem':
            elementNode = $createListItemNode();
            break;
        case 'codeblock':
            elementNode = $createCodeNode();
            break;
        default:
            elementNode = $createParagraphNode(); // Fallback
    }

    if (elementNode) {
        if (node.align && typeof elementNode.setFormat === 'function') {
            elementNode.setFormat(node.align);
        }
        for (const child of node.children) {
            const childLexical = buildLexicalNode(child);
            if (childLexical) {
                elementNode.append(childLexical);
            }
        }
    }

    return elementNode;
};

export const lexicalToCanonical = (editor: LexicalEditor): CanonicalDocument => {
    let canonical: CanonicalDocument = { type: 'document', children: [] };
    
    editor.getEditorState().read(() => {
        const root = $getRoot();
        canonical.children = root.getChildren().map(buildCanonicalNode).filter(Boolean) as ElementNode[];
    });
    
    return canonical;
};

const buildCanonicalNode = (node: any): ElementNode | TextNode | null => {
    if ($isTextNode(node)) {
        const marks: any[] = [];
        if (node.hasFormat('bold')) marks.push('bold');
        if (node.hasFormat('italic')) marks.push('italic');
        if (node.hasFormat('strikethrough')) marks.push('strikethrough');
        if (node.hasFormat('underline')) marks.push('underline');
        if (node.hasFormat('code')) marks.push('code');
        
        return {
            type: 'text',
            text: node.getTextContent(),
            marks: marks.length > 0 ? marks : undefined
        };
    }
    
    if ($isElementNode(node)) {
        let type: any = 'paragraph';
        let extraProps: any = {};
        
        if ($isHeadingNode(node)) {
            type = 'heading';
            extraProps.level = parseInt(node.getTag().substring(1));
        } else if ($isQuoteNode(node)) {
            type = 'quote';
        } else if ($isListNode(node)) {
            type = 'list';
            extraProps.listType = node.getListType();
        } else if ($isListItemNode(node)) {
            type = 'listitem';
        } else if ($isCodeNode(node)) {
            type = 'codeblock';
        }

        const formatType = typeof node.getFormatType === 'function' ? node.getFormatType() : '';
        if (formatType === 'center' || formatType === 'right' || formatType === 'justify') {
            extraProps.align = formatType;
        }
        
        const children = node.getChildren().map(buildCanonicalNode).filter(Boolean) as any[];
        
        return {
            type,
            ...extraProps,
            children
        };
    }
    
    return null;
};
