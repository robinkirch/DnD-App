'use client';

import 'driver.js/dist/driver.css';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { driver, type Driver, type DriveStep } from 'driver.js';
import { useQueryClient } from '@tanstack/react-query';
import type { TourId } from '@tavern/shared';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { updateOnboarding } from '@/lib/data-service';
import { queryKeys, useOnboarding } from '@/lib/queries';
import { TOURS } from '@/lib/tours/steps';
import { logger } from '@/lib/logger';

const log = logger.scope('tour');

/** Verzögerung vor dem automatischen Start (Seite fertig aufgebaut, Bilder/Layout stabil). */
const AUTO_START_DELAY_MS = 700;

interface PageTour {
    id: TourId;
    /** DM-Schritte anzeigen (DM der Kampagne bzw. Rolle `dm` auf der Startseite). */
    isDm: boolean;
}

interface TourContextValue {
    /** Tour der aktuell sichtbaren Seite (zuletzt registriert), sonst null. */
    current: TourId | null;
    /** Startet eine Tour (Standard: die der aktuellen Seite). */
    start: (id?: TourId) => void;
    register: (tour: PageTour) => () => void;
}

const TourContext = createContext<TourContextValue | null>(null);

/** Sichtbares Element zu einem Anker (versteckte Reiter-Inhalte zählen nicht). */
function findAnchor(anchor: string): Element | null {
    const candidates = document.querySelectorAll(`[data-tour="${anchor}"]`);
    for (const el of candidates) if (el.getClientRects().length > 0) return el;
    return null;
}

/** driver.js setzt Titel/Text als HTML – Übersetzungen deshalb maskieren. */
function escapeHtml(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Einführungs-Touren (driver.js). Seiten melden ihre Tour mit `useTourPage()` an; der „?“-Knopf im Header
 * startet die Tour der aktuellen Seite. Beim ersten Besuch startet sie automatisch. Gesehene Touren werden am
 * Account gespeichert (`/me/onboarding`), damit sie auf keinem Gerät erneut automatisch erscheinen.
 */
export function TourProvider({ children }: { children: ReactNode }) {
    const { user } = useAuth();
    const { t } = useI18n();
    const queryClient = useQueryClient();
    const [pages, setPages] = useState<PageTour[]>([]);
    const active = useRef<Driver | null>(null);

    const current = pages.length > 0 ? pages[pages.length - 1] : null;

    const register = useCallback((tour: PageTour) => {
        setPages(list => [...list.filter(p => p.id !== tour.id), tour]);
        return () => setPages(list => list.filter(p => p.id !== tour.id));
    }, []);

    const markCompleted = useCallback(async (id: TourId) => {
        try {
            queryClient.setQueryData(queryKeys.onboarding, await updateOnboarding({ completedTours: [id] }));
        } catch (error) {
            log.warn('Could not save tour state', { id, error });
        }
    }, [queryClient]);

    const start = useCallback((id?: TourId) => {
        const tour = id ? pages.find(p => p.id === id) ?? { id, isDm: false } : current;
        if (!tour) return;
        active.current?.destroy();

        const steps: DriveStep[] = TOURS[tour.id]
            .filter(step => !step.dmOnly || tour.isDm)
            // Nur Schritte mit sichtbarem Anker; das Element wird erst beim Schritt gesucht
            // (React kann Knoten inzwischen neu erzeugt haben)
            .filter(step => findAnchor(step.anchor) !== null)
            .map(step => ({
                element: () => findAnchor(step.anchor) ?? document.body,
                popover: {
                    // Abzeichen „Optional“/„Empfohlen“ vor dem Titel (Stil `.tavern-tour-badge` in globals.css)
                    title: (step.badge
                        ? `<span class="tavern-tour-badge" data-badge="${step.badge}">${escapeHtml(t(step.badge === 'optional' ? 'Optional' : 'Recommended'))}</span>`
                        : '') + escapeHtml(t(step.title)),
                    description: escapeHtml(t(step.description)),
                    side: step.side,
                },
            }));
        if (steps.length === 0) {
            log.debug('No visible steps for tour', { id: tour.id });
            return;
        }

        const instance = driver({
            steps,
            showProgress: true,
            progressText: t('{{current}} of {{total}}'),
            nextBtnText: t('Next'),
            prevBtnText: t('Back'),
            doneBtnText: t('Done'),
            popoverClass: 'tavern-tour',
            overlayOpacity: 0.6,
            stagePadding: 6,
            smoothScroll: true,
            // Schließen (Fertig, ×, Esc, Klick daneben): als gesehen speichern, dann selbst beenden.
            // (onDestroyed wird von driver.js 1.10 nicht zuverlässig aufgerufen.)
            onDestroyStarted: () => {
                void markCompleted(tour.id);
                active.current = null;
                instance.destroy();
            },
        });
        active.current = instance;
        instance.drive();
    }, [current, pages, t, markCompleted]);

    // Abmelden/Seitenwechsel: offene Tour schließen
    useEffect(() => () => active.current?.destroy(), []);
    useEffect(() => { if (!user) active.current?.destroy(); }, [user]);

    const value = useMemo<TourContextValue>(() => ({ current: current?.id ?? null, start, register }), [current, start, register]);
    return <TourContext.Provider value={value}>{children}</TourContext.Provider>;
}

export function useTour(): TourContextValue {
    const ctx = useContext(TourContext);
    if (!ctx) throw new Error('useTour must be used inside <TourProvider>');
    return ctx;
}

/**
 * Meldet die Tour einer Seite an (für den „?“-Knopf) und startet sie beim ersten Besuch automatisch,
 * sobald `ready` (Daten geladen, Anker gerendert) wahr ist.
 */
export function useTourPage(id: TourId, { ready = true, isDm = false }: { ready?: boolean; isDm?: boolean } = {}) {
    const { user } = useAuth();
    const { register, start } = useTour();
    const onboarding = useOnboarding(!!user);
    const autoStarted = useRef(false);
    // Immer die aktuelle start-Funktion verwenden, ohne den Timer bei jeder Änderung neu zu setzen
    const startRef = useRef(start);
    startRef.current = start;

    useEffect(() => register({ id, isDm }), [register, id, isDm]);

    const seen = onboarding.data?.completedTours.includes(id) ?? true;
    useEffect(() => {
        if (!user || !ready || !onboarding.data || seen || autoStarted.current) return;
        const timer = window.setTimeout(() => {
            autoStarted.current = true;
            startRef.current(id);
        }, AUTO_START_DELAY_MS);
        return () => window.clearTimeout(timer);
    }, [user, ready, onboarding.data, seen, id]);
}
