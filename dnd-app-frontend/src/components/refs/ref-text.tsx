'use client';

import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkDirective from 'remark-directive';
import { highlightMark } from 'micromark-extension-highlight-mark';
import { highlightMarkFromMarkdown } from 'mdast-util-highlight-mark';
import { parseRefHref, refKey, type ResolvedRef, type SessionLog } from '@tavern/shared';
import { RefChip } from './ref-chip';

/** Protokoll-Eintrag: Text mit Verweisen (`parts` vom Backend), ältere Antworten nur als Text. */
export function LogMessage({ log }: { log: SessionLog }) {
    if (!log.parts?.length) return <>{log.message}</>;
    return (
        <>
            {log.parts.map((part, index) => (part.kind === 'text'
                ? <span key={index}>{part.text}</span>
                : <RefChip key={index} refData={part.ref} />))}
        </>
    );
}

/** Hinweisboxen des Editors (`:::note` … `:::`, MDXEditor-Admonitions). */
const ADMONITIONS = ['note', 'tip', 'info', 'caution', 'danger'];

/** Text eines mdast-Knotens (für zurückverwandelte Direktiven). */
const plainText = (node: any): string => node.value ?? (node.children ?? []).map(plainText).join('');

/**
 * remark-Plugin: Hinweisboxen → `<div class="admonition admonition-<typ>">`. Alle anderen Direktiven
 * (`:wort`, `::wort`) werden wieder normaler Text, damit z. B. „Ort:Hafen“ in alten Notizen erhalten bleibt.
 */
function remarkAdmonitions() {
    const walk = (node: any) => {
        node.children = (node.children ?? []).map((child: any) => {
            if (child.type === 'containerDirective' && ADMONITIONS.includes(child.name)) {
                child.data = { ...child.data, hName: 'div', hProperties: { className: ['admonition', `admonition-${child.name}`], 'data-admonition': child.name } };
                walk(child);
                return child;
            }
            if (child.type === 'textDirective' || child.type === 'leafDirective' || child.type === 'containerDirective') {
                const prefix = child.type === 'textDirective' ? ':' : child.type === 'leafDirective' ? '::' : ':::';
                const label = plainText(child);
                const text = { type: 'text', value: `${prefix}${child.name}${label ? `[${label}]` : ''}` };
                return child.type === 'textDirective' ? text : { type: 'paragraph', children: [text] };
            }
            walk(child);
            return child;
        });
    };
    return (tree: any) => walk(tree);
}

/** Textmarker des Editors (`==Text==`). */
function remarkHighlight(this: any) {
    const data = this.data();
    (data.micromarkExtensions ??= []).push(highlightMark());
    (data.fromMarkdownExtensions ??= []).push(highlightMarkFromMarkdown);
}

/** Wie im Editor: einfache Zeilenumbrüche bleiben, `<u>…</u>` ist unterstrichen, `==…==` markiert. Anderes HTML bleibt Text. */
function remarkEditorMarks() {
    const walk = (node: any) => {
        if (!node.children) return;
        const result: any[] = [];
        for (const child of node.children) {
            const closes = child.type === 'html' && child.value === '</u>' ? result.findLastIndex(n => n.type === 'html' && n.value === '<u>') : -1;
            if (closes >= 0) {
                result.push({ type: 'underline', data: { hName: 'u' }, children: result.splice(closes).slice(1) });
            } else if (child.type === 'text' && child.value.includes('\n')) {
                child.value.split('\n').forEach((value: string, i: number) => { if (i > 0) result.push({ type: 'break' }); if (value) result.push({ type: 'text', value }); });
            } else {
                if (child.type === 'highlight') child.data = { ...child.data, hName: 'mark' };
                walk(child);
                result.push(child);
            }
        }
        node.children = result;
    };
    return (tree: any) => walk(tree);
}

/** Text eines Links (Kinder von react-markdown) als String. */
const textOf = (children: React.ReactNode): string =>
    Array.isArray(children) ? children.map(textOf).join('') : typeof children === 'string' || typeof children === 'number' ? String(children) : '';

/**
 * Text aus dem Editor (Session-Notizen, Bestiarium, Notizen) mit Verweisen: Links `#ref/<typ>/<id>` werden zu Chips.
 * `refs` kommen vom Backend (für den Betrachter aufgelöst). Fehlt ein Verweis darin (z. B. in der Vorschau
 * des DM vor dem Speichern), entscheidet `assumeAccess`: DM → Chip, sonst nur Text.
 */
export function RefMarkdown({ markdown, refs, assumeAccess = false }: {
    markdown: string;
    refs?: Record<string, ResolvedRef>;
    assumeAccess?: boolean;
}) {
    const components: Components = {
        a: ({ href, children }) => {
            const target = parseRefHref(href);
            if (!target) return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
            const label = textOf(children);
            const resolved = refs?.[refKey(target)];
            const refData: ResolvedRef = resolved
                ? { ...resolved, name: resolved.exists ? resolved.name : label }
                : { ...target, name: label, exists: assumeAccess, access: assumeAccess };
            return <RefChip refData={refData} />;
        },
    };
    return <ReactMarkdown remarkPlugins={[remarkGfm, remarkDirective, remarkHighlight, remarkAdmonitions, remarkEditorMarks]} components={components}>{markdown}</ReactMarkdown>;
}
