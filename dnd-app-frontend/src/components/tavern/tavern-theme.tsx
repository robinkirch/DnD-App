'use client';

import { useLayoutEffect, useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { THEME_COOKIE } from '@/lib/config';
import { Button } from '@/components/ui/button';

/**
 * Heller/dunkler Modus von Startseite, Vorlagen-Builder, Kampagnenseite und Kartentisch (Karte im eigenen Tab). Standard ist die Einstellung des Geräts,
 * ein Klick auf Sonne/Mond merkt sich die Wahl im Cookie.
 * `useTavernTheme()` setzt `data-tavern` auf <html>, solange eine dieser Seiten offen ist; alle anderen Seiten bleiben
 * unverändert dunkel. Beim Neuladen setzt ein kleines Skript im Layout (lib/config.ts) denselben Wert vorab.
 */
type TavernMode = 'light' | 'dark';

const CHANGE_EVENT = 'tavern:theme';
const darkQuery = () => window.matchMedia('(prefers-color-scheme: dark)');

function currentMode(): TavernMode {
    const cookies = document.cookie.split('; ');
    if (cookies.includes(`${THEME_COOKIE}=dark`)) return 'dark';
    if (cookies.includes(`${THEME_COOKIE}=light`)) return 'light';
    return darkQuery().matches ? 'dark' : 'light';
}

function setMode(mode: TavernMode) {
    document.cookie = `${THEME_COOKIE}=${mode}; path=/; max-age=31536000; samesite=lax`;
    window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(listener: () => void) {
    const media = darkQuery();
    media.addEventListener('change', listener);
    window.addEventListener(CHANGE_EVENT, listener);
    // In einem anderen Tab umgeschaltet
    document.addEventListener('visibilitychange', listener);
    return () => {
        media.removeEventListener('change', listener);
        window.removeEventListener(CHANGE_EVENT, listener);
        document.removeEventListener('visibilitychange', listener);
    };
}

/** Zurück zum Aussehen der übrigen App. */
export function clearTavernTheme() {
    delete document.documentElement.dataset.tavern;
    delete document.documentElement.dataset.room;
    delete document.documentElement.dataset.paper;
    document.documentElement.classList.add('dark');
}

/** `paper` (Kampagnenseite): Pergament ist in beiden Modi hell → Tailwinds `dark:` aus; `false` = dunkle Fläche in beiden Modi. */
export function useTavernTheme({ paper }: { paper?: boolean } = {}) {
    useLayoutEffect(() => {
        const apply = () => {
            const mode = currentMode();
            document.documentElement.dataset.tavern = mode;
            document.documentElement.classList.toggle('dark', paper === undefined ? mode === 'dark' : !paper);
            if (paper) document.documentElement.dataset.paper = '';
            else delete document.documentElement.dataset.paper;
        };
        apply();
        const unsubscribe = subscribe(apply);
        return () => { unsubscribe(); clearTavernTheme(); };
    }, [paper]);
}

export const useTavernMode = (): TavernMode => useSyncExternalStore(subscribe, currentMode, () => 'dark' as const);

/** Sonne/Mond in der Kopfzeile: zeigt den Modus, in den ein Klick wechselt. */
export function TavernThemeToggle() {
    const { t } = useI18n();
    const dark = useTavernMode() === 'dark';
    const label = dark ? t('Switch to light mode') : t('Switch to dark mode');
    return (
        <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={label} title={label} onClick={() => setMode(dark ? 'light' : 'dark')} data-testid="theme-toggle" data-tour="header-theme">
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
    );
}
