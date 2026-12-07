'use client';

import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useI18n, type TranslationKey } from '@/context/i18n-context';
import { errorText } from '@/lib/api-error';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { CoverPreview, LookPicker, type GrimoireLook } from '@/components/tavern/grimoire-cover';
import { GRIMOIRE_COLOR_KEYS, GRIMOIRE_SYMBOLS } from '@tavern/shared';

const buildSchema = (t: (key: TranslationKey) => string) => z.object({
  id: z.string().trim().min(3, t('Data Source ID must be at least 3 characters.')),
  name: z.string().trim().min(3, t('Grimoire Name must be at least 3 characters.')),
  description: z.string().trim(),
});
type FormSchema = ReturnType<typeof buildSchema>;
type FormInput = z.input<FormSchema>;
type FormData = z.output<FormSchema>;

export interface NewGrimoire extends GrimoireLook { name: string; description: string; connectionString: string }

/** Zufälliges Aussehen als Vorschlag beim Öffnen. */
const randomLook = (): GrimoireLook => ({
  color: GRIMOIRE_COLOR_KEYS[Math.floor(Math.random() * GRIMOIRE_COLOR_KEYS.length)],
  symbol: GRIMOIRE_SYMBOLS[Math.floor(Math.random() * GRIMOIRE_SYMBOLS.length)],
});

interface GrimoireFormDialogProps {
    isOpen: boolean;
    onOpenChange: (isOpen: boolean) => void;
    /** Wirft bei einem Fehler (z. B. Datenquelle nicht erreichbar); der Dialog bleibt dann offen und zeigt die Meldung. */
    onSave: (grimoire: NewGrimoire) => Promise<void>;
}

export function GrimoireFormDialog({ isOpen, onOpenChange, onSave }: GrimoireFormDialogProps) {
  const { t } = useI18n();
  const formSchema = useMemo(() => buildSchema(t), [t]);
  const [look, setLook] = useState<GrimoireLook>({ color: 'wine', symbol: 'sword' });
  const [submitError, setSubmitError] = useState<string | null>(null);
  const form = useForm<FormInput, any, FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      id: '',
      name: '',
      description: '',
    },
  });

  useEffect(() => {
    if (isOpen) {
      form.reset({ id: '', name: '', description: '' });
      setLook(randomLook());
      setSubmitError(null);
    }
  }, [isOpen, form]);

  async function onSubmit(values: FormData) {
    setSubmitError(null);
    try {
      await onSave({ name: values.name, description: values.description, connectionString: values.id, ...look });
      onOpenChange(false);
    } catch (error) {
      setSubmitError(errorText(error) ?? t('Error'));
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[900px]" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle className="font-headline text-2xl">{t('Add New Grimoire')}</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
           <div className="grid gap-8 md:grid-cols-[230px_minmax(0,1fr)]">
            <CoverPreview look={look} name={form.watch('name')} />
            <div className="space-y-4">
             <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Grimoire Name')}</FormLabel>
                  <FormControl>
                    <Input placeholder={t("e.g., Volo's Vile Brews")} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Text')}</FormLabel>
                  <FormControl><Textarea rows={3} {...field} /></FormControl>
                  <FormDescription>{t('Shown on the first page when you open the book.')}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <LookPicker id="new" look={look} onChange={setLook} />
            <FormField
              control={form.control}
              name="id"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Data Source ID')}</FormLabel>
                  <FormControl>
                    <Input placeholder="Server=…;Port=…;User Id=…;Password=…;Database=…" {...field} />
                  </FormControl>
                  <FormDescription>{t('The database that holds this grimoire.')}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            </div>
           </div>
            {submitError && <p className="text-sm font-medium text-destructive" role="alert" data-testid="grimoire-form-error">{submitError}</p>}
            <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>{t('Cancel')}</Button>
                <Button type="submit" disabled={form.formState.isSubmitting}>{form.formState.isSubmitting ? t('Connecting…') : t('Create Grimoire')}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
