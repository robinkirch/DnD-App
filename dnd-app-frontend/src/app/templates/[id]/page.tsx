'use client';

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { useTemplate } from '@/lib/queries';
import { Header } from '@/components/header';
import { Skeleton } from '@/components/ui/skeleton';
import { TavernFloor } from '@/components/tavern/tavern-room';
import { useTavernTheme } from '@/components/tavern/tavern-theme';
import { TemplateBuilder } from '@/components/templates/template-builder';

/** Vorlagen-Builder (`/templates/<id>`), im Stil der Werkstatt auf der Startseite (hell/dunkel). */
export default function TemplatePage() {
    const params = useParams();
    const router = useRouter();
    const { user, loading } = useAuth();
    const { t } = useI18n();
    const templateId = params.id as string;
    const query = useTemplate(templateId, !!user);
    useTavernTheme();

    useEffect(() => {
        if (!loading && !user) router.push('/login');
    }, [user, loading, router]);

    return (
        <div className="tv-full min-h-screen flex flex-col">
            <Header tavern />
            <main className="flex-1 flex flex-col">
                {query.data ? <TemplateBuilder key={query.data.id} detail={query.data} /> : (
                    <>
                        <div className="tv-bar"><div className="tv-wrap" /></div>
                        <div className="tv-area tv-workshop flex-1">
                            <TavernFloor />
                            <div className="tv-wrap">
                                {query.isError ? <div className="tv-empty">{t('Template not found.')}</div> : (
                                    <div className="tv-build"><Skeleton className="h-96" /><Skeleton className="h-96" /><Skeleton className="h-96" /></div>
                                )}
                            </div>
                        </div>
                    </>
                )}
            </main>
        </div>
    );
}
