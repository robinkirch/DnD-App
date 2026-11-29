'use client';

import { useCallback, useState } from 'react';
import { ActionConfirmDialog, type ConfirmDialogData } from '@/components/dialogs/ConfirmDialog';

/**
 * Bestätigungsdialog für destruktive Aktionen (Löschen usw.).
 *
 * ```tsx
 * const { showConfirm, confirmDialog } = useConfirmDialog();
 * showConfirm(t('Delete'), t('Really?'), t('Deleted'), async () => { await deleteX(id); });
 * return <>{confirmDialog} …</>;
 * ```
 *
 * Wirft `action` einen Fehler, zeigt der Dialog `errorDescription` bzw. die Meldung des Backends.
 */
export function useConfirmDialog() {
    const close = useCallback(() => setData(prev => ({ ...prev, isOpen: false })), []);
    const [data, setData] = useState<ConfirmDialogData>({
        isOpen: false, title: '', description: '', errorDescription: null, successTitle: '', onConfirm: null, onClose: () => close(),
    });

    const showConfirm = useCallback((
        title: string,
        description: string,
        successTitle: string,
        action: () => Promise<void> | void,
        errorDescription?: string | null,
        successDescription?: string | null,
        onFinally?: (() => void) | null,
    ) => {
        setData({
            isOpen: true,
            title,
            description,
            successTitle,
            onConfirm: action,
            errorDescription: errorDescription ?? null,
            successDescription: successDescription ?? null,
            onFinally: onFinally ?? null,
            onClose: close,
        });
    }, [close]);

    return { showConfirm, confirmDialog: <ActionConfirmDialog data={data} /> };
}
