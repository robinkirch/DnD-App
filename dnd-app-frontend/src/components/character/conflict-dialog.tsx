'use client';

import { labelText, type GameTemplate, type MergeConflict } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { CharacterRecord } from '@/lib/data-service';
import type { CharacterConflict } from './use-character-editor';

/** Name eines Felds im Bogen aus dem Pfad der Charakterdaten (`values.str` → „Stärke“). */
function fieldName(template: GameTemplate | undefined, path: string[], language: string, t: (key: 'Bonuses' | 'Notes') => string): string {
    const [area, key, ...rest] = path;
    const find = (list: { key: string; label: unknown }[] | undefined) => list?.find(item => item.key === key)?.label;
    let label: string | undefined;
    if (area === 'values') label = labelText(find(template?.values) as never, language);
    else if (area === 'lists') label = labelText(find(template?.lists) as never, language);
    else if (area === 'resources') label = labelText(find(template?.resources) as never, language);
    else if (area === 'bonuses') label = t('Bonuses');
    else if (area === 'notes') label = t('Notes');
    const tail = (area === 'bonuses' ? [key, ...rest] : rest).filter(Boolean).join(' · ');
    return [label || key || area, tail].filter(Boolean).join(' · ');
}

const show = (value: unknown): string => {
    if (value === undefined || value === null || value === '') return '–';
    if (typeof value === 'object') {
        const text = JSON.stringify(value);
        return text.length > 60 ? `${text.slice(0, 57)}…` : text;
    }
    return String(value);
};

/**
 * Jemand anderes hat denselben Bogen gespeichert, während man ihn bearbeitet hat, und dabei dieselben Felder geändert.
 * Übrige Änderungen beider Seiten sind schon zusammengeführt; hier wird nur über die gemeinsamen Felder entschieden.
 */
export function CharacterConflictDialog({ conflict, template, characters, onResolve }: {
    conflict: CharacterConflict | null;
    template: GameTemplate | undefined;
    characters: CharacterRecord[];
    onResolve: (choice: 'mine' | 'theirs') => void;
}) {
    const { t, language } = useI18n();
    if (!conflict) return null;
    const by = conflict.by ? characters.find(c => c.username === conflict.by)?.characterName || conflict.by : null;
    return (
        <Dialog open onOpenChange={() => undefined}>
            <DialogContent className="max-w-lg [&>button]:hidden" data-testid="character-conflict" onEscapeKeyDown={e => e.preventDefault()} onPointerDownOutside={e => e.preventDefault()}>
                <DialogHeader>
                    <DialogTitle>{t('This sheet was changed in the meantime')}</DialogTitle>
                    <DialogDescription>
                        {by ? t('{{name}} saved this sheet while you were editing it.', { name: by }) : t('Someone else saved this sheet while you were editing it.')}
                        {' '}{t('Other changes from both sides were kept. Both of you changed these fields:')}
                    </DialogDescription>
                </DialogHeader>
                <div className="max-h-64 overflow-auto rounded-md border">
                    <table className="w-full text-sm">
                        <thead className="bg-muted/50 text-left">
                            <tr><th className="p-2">{t('Field')}</th><th className="p-2">{t('Your value')}</th><th className="p-2">{t('Saved value')}</th></tr>
                        </thead>
                        <tbody>
                            {conflict.conflicts.map((c: MergeConflict) => (
                                <tr key={c.path.join('.')} className="border-t" data-testid="conflict-field" data-path={c.path.join('.')}>
                                    <td className="p-2 font-medium">{fieldName(template, c.path, language, t)}</td>
                                    <td className="p-2" data-testid="conflict-mine">{show(c.mine)}</td>
                                    <td className="p-2" data-testid="conflict-theirs">{show(c.theirs)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <DialogFooter className="gap-2 sm:gap-0">
                    <Button variant="outline" onClick={() => onResolve('theirs')} data-testid="conflict-theirs-button">{t('Use saved values')}</Button>
                    <Button onClick={() => onResolve('mine')} data-testid="conflict-mine-button">{t('Keep my values')}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
