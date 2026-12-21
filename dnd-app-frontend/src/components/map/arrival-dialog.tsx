'use client';

import { Swords, Users } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

/** Wohin es gehen könnte: zum Kampf oder dorthin, wo der DM gerade ist. */
export interface Arrival { mapId: string; reason: 'combat' | 'dm' }

/** Frage an Spieler beim Öffnen der Karten, wenn der DM oder ein Kampf auf einer anderen Karte ist. */
export function ArrivalDialog({ arrival, mapName, onGo, onStay }: { arrival: Arrival | null; mapName: string; onGo: () => void; onStay: () => void }) {
    const { t } = useI18n();
    const fight = arrival?.reason === 'combat';
    return (
        <Dialog open={!!arrival} onOpenChange={open => { if (!open) onStay(); }}>
            <DialogContent className="max-w-md" data-testid="map-arrival">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        {fight ? <Swords className="h-5 w-5 shrink-0" aria-hidden /> : <Users className="h-5 w-5 shrink-0" aria-hidden />}
                        {fight ? t('There is a fight on the map "{{name}}"', { name: mapName }) : t('The DM is on the map "{{name}}"', { name: mapName })}
                    </DialogTitle>
                    <DialogDescription>{t('Do you want to go there too?')}</DialogDescription>
                </DialogHeader>
                <DialogFooter className="gap-2">
                    <Button variant="outline" onClick={onStay} data-testid="map-arrival-stay">{t('Stay here')}</Button>
                    <Button onClick={onGo} data-testid="map-arrival-go">{t('Go there')}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
