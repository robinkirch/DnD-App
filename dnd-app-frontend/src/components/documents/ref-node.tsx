'use client';

import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type JSX, type ReactNode } from 'react';
import {
    $applyNodeReplacement, DecoratorNode, type EditorConfig, type LexicalNode, type NodeKey,
    type SerializedLexicalNode, type Spread,
} from 'lexical';
import { refKey, REF_TYPES, type RefType, type ResolvedRef } from '@tavern/shared';
import { resolveRefs } from '@/lib/data-service';
import { RefChip } from '@/components/refs/ref-chip';

/**
 * Verweis im gemeinsamen Dokument (wie in den Session-Notizen, aber als eigener Knoten statt Markdown-Link).
 * Gespeichert werden nur Art, ID und der Name beim Einfügen; ob der Betrachter den Eintrag sehen darf
 * und wie er heute heißt, fragt jeder Browser selbst beim Server ab (`POST …/refs/resolve`).
 */

export type SerializedRefNode = Spread<{ refType: RefType; refId: string; name: string }, SerializedLexicalNode>;

export class RefNode extends DecoratorNode<JSX.Element> {
    __refType: RefType;
    __refId: string;
    __name: string;

    static getType(): string { return 'tavern-ref'; }

    static clone(node: RefNode): RefNode { return new RefNode(node.__refType, node.__refId, node.__name, node.__key); }

    static importJSON(json: SerializedRefNode): RefNode { return $createRefNode(json.refType, json.refId, json.name); }

    constructor(refType: RefType = 'note', refId = '', name = '', key?: NodeKey) {
        super(key);
        this.__refType = refType;
        this.__refId = refId;
        this.__name = name;
    }

    exportJSON(): SerializedRefNode {
        return { ...super.exportJSON(), type: 'tavern-ref', version: 1, refType: this.__refType, refId: this.__refId, name: this.__name };
    }

    createDOM(_config: EditorConfig): HTMLElement {
        const span = document.createElement('span');
        span.className = 'doc-ref';
        return span;
    }

    updateDOM(): boolean { return false; }

    isInline(): boolean { return true; }

    getTextContent(): string { return this.__name; }

    decorate(): JSX.Element {
        return <DocRef type={this.__refType} id={this.__refId} name={this.__name} />;
    }
}

export function $createRefNode(refType: RefType, refId: string, name: string): RefNode {
    const type = (REF_TYPES as readonly string[]).includes(refType) ? refType : 'note';
    return $applyNodeReplacement(new RefNode(type, String(refId), String(name)));
}

export const $isRefNode = (node: LexicalNode | null | undefined): node is RefNode => node instanceof RefNode;

/** Sammelt die Verweise aller Knoten und löst sie gebündelt auf (einmal je Verweis, bis zum Neuladen). */
class RefResolver {
    private resolved = new Map<string, ResolvedRef>();
    private requested = new Set<string>();
    private queue = new Map<string, { type: RefType; id: string }>();
    private timer: ReturnType<typeof setTimeout> | null = null;
    private listeners = new Set<() => void>();
    private version = 0;

    constructor(private readonly campaignId: string) {}

    subscribe = (cb: () => void) => { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; };
    getVersion = () => this.version;
    get(type: RefType, id: string) { return this.resolved.get(refKey({ type, id })); }

    need(type: RefType, id: string) {
        const key = refKey({ type, id });
        if (this.requested.has(key)) return;
        this.requested.add(key);
        this.queue.set(key, { type, id });
        if (!this.timer) this.timer = setTimeout(() => void this.flush(), 50);
    }

    private async flush() {
        this.timer = null;
        const refs = [...this.queue.values()].slice(0, 300);
        for (const ref of refs) this.queue.delete(refKey(ref));
        if (this.queue.size > 0) this.timer = setTimeout(() => void this.flush(), 50);
        try {
            for (const ref of await resolveRefs(this.campaignId, refs)) this.resolved.set(refKey(ref), ref);
        } catch {
            // Später erneut versuchen (z. B. beim nächsten Rendern).
            for (const ref of refs) this.requested.delete(refKey(ref));
        }
        this.version++;
        for (const cb of this.listeners) cb();
    }
}

const ResolverContext = createContext<RefResolver | null>(null);

export function RefResolverProvider({ campaignId, children }: { campaignId: string; children: ReactNode }) {
    const resolver = useMemo(() => new RefResolver(campaignId), [campaignId]);
    return <ResolverContext.Provider value={resolver}>{children}</ResolverContext.Provider>;
}

/** Chip eines Verweises im Dokument. Bis zur Antwort des Servers nur der gespeicherte Name. */
function DocRef({ type, id, name }: { type: RefType; id: string; name: string }) {
    const resolver = useContext(ResolverContext);
    useSyncExternalStore(resolver?.subscribe ?? noopSubscribe, resolver?.getVersion ?? zero, zero);
    useEffect(() => { resolver?.need(type, id); }, [resolver, type, id]);
    const resolved = resolver?.get(type, id);
    const refData: ResolvedRef = resolved
        ? { ...resolved, name: resolved.exists ? resolved.name : name }
        : { type, id, name, exists: true, access: false };
    if (!resolved) return <span data-testid="ref-chip" data-ref-type={type} data-ref-pending="true" className="doc-ref-pending">{name}</span>;
    return <RefChip refData={refData} />;
}

const noopSubscribe = () => () => undefined;
const zero = () => 0;
