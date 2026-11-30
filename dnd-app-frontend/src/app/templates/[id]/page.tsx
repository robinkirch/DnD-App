'use client';

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { useTemplate } from '@/lib/queries';
import { Header } from '@/components/header';
import { Skeleton } from '@/components/ui/skeleton';
import { TemplateBuilder } from '@/components/templates/template-builder';

/** Vorlagen-Builder (`/templates/<id>`). */
export default function TemplatePage() {
    const params = useParams();
    const router = useRouter();
    const { user, loading } = useAuth();
    const { t } = useI18n();
    const templateId = params.id as string;
    const query = useTemplate(templateId, !!user);

    useEffect(() => {
        if (!loading && !user) router.push('/login');
    }, [user, loading, router]);

    return (
        <div className="min-h-screen flex flex-col">
            <Header />
            <main className="flex-grow w-full max-w-[1600px] mx-auto px-4 md:px-8 py-6">
                {query.isError ? (
                    <div className="text-center py-16 border-2 border-dashed rounded-lg text-muted-foreground">{t('Template not found.')}</div>
                ) : !query.data ? (
                    <div className="grid gap-4 lg:grid-cols-[220px_1fr_300px]"><Skeleton className="h-96" /><Skeleton className="h-96" /><Skeleton className="h-96" /></div>
                ) : (
                    <TemplateBuilder key={query.data.id} detail={query.data} />
                )}
            </main>
        </div>
    );
}
