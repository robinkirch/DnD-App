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
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';

const buildSchema = (t: (key: TranslationKey) => string) => z.object({
  id: z.string().trim().min(3, t('Data Source ID must be at least 3 characters.')),
  name: z.string().trim().min(3, t('Grimoire Name must be at least 3 characters.')),
});
type FormSchema = ReturnType<typeof buildSchema>;
type FormInput = z.input<FormSchema>;
type FormData = z.output<FormSchema>;

interface GrimoireFormDialogProps {
    isOpen: boolean;
    onOpenChange: (isOpen: boolean) => void;
    /** Wirft bei einem Fehler (z. B. Datenquelle nicht erreichbar); der Dialog bleibt dann offen und zeigt die Meldung. */
    onSave: (id: string, name: string) => Promise<void>;
}

export function GrimoireFormDialog({ isOpen, onOpenChange, onSave }: GrimoireFormDialogProps) {
  const { t } = useI18n();
  const formSchema = useMemo(() => buildSchema(t), [t]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const form = useForm<FormInput, any, FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      id: '',
      name: '',
    },
  });

  useEffect(() => {
    if (isOpen) {
      form.reset({ id: '', name: '' });
      setSubmitError(null);
    }
  }, [isOpen, form]);

  async function onSubmit(values: FormData) {
    setSubmitError(null);
    try {
      await onSave(values.id, values.name);
      onOpenChange(false);
    } catch (error) {
      setSubmitError(errorText(error) ?? t('Error'));
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle className="font-headline">{t('Add New Grimoire')}</DialogTitle>
          <DialogDescription>
            {t('Provide a unique ID for your data source and a display name for your Grimoire.')}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 py-4">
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
              name="id"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Data Source ID')}</FormLabel>
                  <FormControl>
                    <Input placeholder={t('e.g., my-firestore-db')} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {submitError && <p className="text-sm font-medium text-destructive" role="alert" data-testid="grimoire-form-error">{submitError}</p>}
            <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>{t('Cancel')}</Button>
                <Button type="submit" disabled={form.formState.isSubmitting}>{form.formState.isSubmitting ? t('Connecting…') : t('Add Grimoire')}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
