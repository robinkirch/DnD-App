'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import type { Provider } from '@lexical/yjs';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary';
import { ListPlugin } from '@lexical/react/LexicalListPlugin';
import { LinkPlugin } from '@lexical/react/LexicalLinkPlugin';
import { CollaborationPlugin } from '@lexical/react/LexicalCollaborationPlugin';
import { LexicalCollaboration } from '@lexical/react/LexicalCollaborationContext';
import { HeadingNode, QuoteNode, $createHeadingNode, $createQuoteNode, type HeadingTagType } from '@lexical/rich-text';
import { ListNode, ListItemNode, INSERT_ORDERED_LIST_COMMAND, INSERT_UNORDERED_LIST_COMMAND } from '@lexical/list';
import { LinkNode, AutoLinkNode } from '@lexical/link';
import { $setBlocksType } from '@lexical/selection';
import {
    $createParagraphNode, $getSelection, $insertNodes, $isRangeSelection, CAN_REDO_COMMAND, CAN_UNDO_COMMAND,
    COMMAND_PRIORITY_LOW, FORMAT_TEXT_COMMAND, REDO_COMMAND, UNDO_COMMAND,
} from 'lexical';
import { Bold, Heading1, Heading2, Italic, Link2, List, ListOrdered, Pilcrow, Quote, Redo2, Underline, Undo2 } from 'lucide-react';
import { useLive } from '@/lib/live/live-context';
import { DocProvider, StaticDocProvider } from '@/lib/documents/doc-provider';
import { RefPickerDialog } from '@/components/refs/ref-picker-dialog';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { $createRefNode, RefNode, RefResolverProvider } from './ref-node';
import './documents.css';

/** Wer gerade im Dokument ist (aus den Schreibmarken). */
export interface DocPeer { client: number; name: string; color: string; focusing: boolean }

const THEME = {
    paragraph: 'doc-p',
    quote: 'doc-quote',
    heading: { h1: 'doc-h1', h2: 'doc-h2', h3: 'doc-h3' },
    list: { ul: 'doc-ul', ol: 'doc-ol', listitem: 'doc-li', nested: { listitem: 'doc-li-nested' } },
    link: 'doc-link',
    text: { bold: 'doc-bold', italic: 'doc-italic', underline: 'doc-underline', strikethrough: 'doc-strike' },
};

const NODES = [HeadingNode, QuoteNode, ListNode, ListItemNode, LinkNode, AutoLinkNode, RefNode];

/**
 * Gemeinsames Dokument: alle schreiben gleichzeitig, Schreibmarken der anderen mit Namen und Würfelfarbe.
 * Neue Generation (alter Stand zurückgeholt) → der Editor wird neu aufgebaut (`key`).
 */
export function LiveDocEditor({ campaignId, docId, generation, name, color, readOnly: readOnlyProp = false, staticState, onPeers, onReload, testId = 'doc-editor' }: {
    campaignId: string;
    docId: string;
    generation: number;
    name: string;
    color: string;
    readOnly?: boolean;
    /** Nur diesen Stand zeigen (Version, Base64), ohne Verbindung. */
    staticState?: string;
    onPeers?: (peers: DocPeer[]) => void;
    /** Neue Generation vom Server (Aufrufer lädt das Dokument neu). */
    onReload: (generation: number) => void;
    testId?: string;
}) {
    const { subscribeTransient } = useLive();
    const readOnly = readOnlyProp || staticState !== undefined;
    const [connected, setConnected] = useState(false);
    const cursorsRef = useRef<HTMLDivElement>(null);
    const onPeersRef = useRef(onPeers);
    onPeersRef.current = onPeers;
    const onReloadRef = useRef(onReload);
    onReloadRef.current = onReload;

    const providerFactory = useCallback((id: string, yjsDocMap: Map<string, Y.Doc>): Provider => {
        const doc = new Y.Doc();
        yjsDocMap.set(id, doc);
        if (staticState !== undefined) {
            setConnected(true);
            return new StaticDocProvider(doc, staticState);
        }
        const provider = new DocProvider({
            campaignId, docId, generation, doc, subscribeTransient, readOnly,
            onReload: next => onReloadRef.current(next),
            onStatus: setConnected,
        });
        const report = () => {
            const peers: DocPeer[] = [];
            for (const [client, state] of provider.awareness.getStates()) {
                if (client === doc.clientID || !state?.name) continue;
                peers.push({ client, name: String(state.name), color: String(state.color ?? '#888'), focusing: !!state.focusing });
            }
            onPeersRef.current?.(peers);
        };
        provider.awareness.on('update', report);
        return provider;
    }, [campaignId, docId, generation, subscribeTransient, readOnly, staticState]);

    const initialConfig = useMemo(() => ({
        namespace: `tavern-doc-${docId}`,
        nodes: NODES,
        theme: THEME,
        editable: !readOnly,
        editorState: null,
        onError: (error: Error) => { throw error; },
    }), [docId, readOnly]);

    return (
        <RefResolverProvider campaignId={campaignId}>
            <LexicalComposer initialConfig={initialConfig}>
                <LexicalCollaboration>
                    <div className="doc-editor" data-testid={testId} data-connected={connected} data-generation={generation}>
                        {!readOnly && <Toolbar />}
                        <div className="doc-surface" ref={cursorsRef}>
                            <RichTextPlugin
                                contentEditable={<ContentEditable className="doc-content" data-testid={`${testId}-content`} aria-label={name} />}
                                placeholder={<Placeholder connected={connected} />}
                                ErrorBoundary={LexicalErrorBoundary}
                            />
                        </div>
                        <ListPlugin />
                        <LinkPlugin />
                        <CollaborationPlugin
                            id={`${docId}:${generation}`}
                            providerFactory={providerFactory}
                            shouldBootstrap={!readOnly}
                            username={name}
                            cursorColor={color}
                            cursorsContainerRef={cursorsRef}
                        />
                    </div>
                </LexicalCollaboration>
            </LexicalComposer>
        </RefResolverProvider>
    );
}

function Placeholder({ connected }: { connected: boolean }) {
    const { t } = useI18n();
    return <div className="doc-placeholder">{connected ? t('Start writing …') : t('Loading document …')}</div>;
}

function Toolbar() {
    const { t } = useI18n();
    const [editor] = useLexicalComposerContext();
    const [canUndo, setCanUndo] = useState(false);
    const [canRedo, setCanRedo] = useState(false);
    const [picking, setPicking] = useState(false);

    useEffect(() => {
        const a = editor.registerCommand(CAN_UNDO_COMMAND, value => { setCanUndo(value); return false; }, COMMAND_PRIORITY_LOW);
        const b = editor.registerCommand(CAN_REDO_COMMAND, value => { setCanRedo(value); return false; }, COMMAND_PRIORITY_LOW);
        return () => { a(); b(); };
    }, [editor]);

    const block = (make: () => ReturnType<typeof $createParagraphNode> | ReturnType<typeof $createHeadingNode> | ReturnType<typeof $createQuoteNode>) => {
        editor.update(() => {
            const selection = $getSelection();
            if ($isRangeSelection(selection)) $setBlocksType(selection, make);
        });
    };
    const heading = (tag: HeadingTagType) => block(() => $createHeadingNode(tag));

    const button = (key: string, label: string, icon: React.ReactNode, onClick: () => void, disabled = false) => (
        <button key={key} type="button" className="doc-tool" title={label} aria-label={label} data-testid={`doc-tool-${key}`}
            disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={onClick}>
            {icon}
        </button>
    );

    return (
        <div className="doc-toolbar" data-testid="doc-toolbar">
            {button('undo', t('Undo'), <Undo2 className="h-4 w-4" />, () => editor.dispatchCommand(UNDO_COMMAND, undefined), !canUndo)}
            {button('redo', t('Redo'), <Redo2 className="h-4 w-4" />, () => editor.dispatchCommand(REDO_COMMAND, undefined), !canRedo)}
            <span className="doc-tool-sep" />
            {button('bold', t('Bold'), <Bold className="h-4 w-4" />, () => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold'))}
            {button('italic', t('Italic'), <Italic className="h-4 w-4" />, () => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'italic'))}
            {button('underline', t('Underline'), <Underline className="h-4 w-4" />, () => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'underline'))}
            <span className="doc-tool-sep" />
            {button('paragraph', t('Normal text'), <Pilcrow className="h-4 w-4" />, () => block(() => $createParagraphNode()))}
            {button('h1', t('Heading 1'), <Heading1 className="h-4 w-4" />, () => heading('h1'))}
            {button('h2', t('Heading 2'), <Heading2 className="h-4 w-4" />, () => heading('h2'))}
            {button('quote', t('Quote'), <Quote className="h-4 w-4" />, () => block(() => $createQuoteNode()))}
            {button('ul', t('Bullet list'), <List className="h-4 w-4" />, () => editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined))}
            {button('ol', t('Numbered list'), <ListOrdered className="h-4 w-4" />, () => editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined))}
            <span className="doc-tool-sep" />
            <button type="button" className={cn('doc-tool doc-tool-wide')} data-testid="insert-ref"
                onMouseDown={e => e.preventDefault()} onClick={() => setPicking(true)}>
                <Link2 className="h-4 w-4" /> {t('Insert reference')}
            </button>
            <RefPickerDialog open={picking} onOpenChange={setPicking} onPick={entry => {
                setPicking(false);
                editor.update(() => {
                    $insertNodes([$createRefNode(entry.type, entry.id, entry.name)]);
                });
                editor.focus();
            }} />
        </div>
    );
}
