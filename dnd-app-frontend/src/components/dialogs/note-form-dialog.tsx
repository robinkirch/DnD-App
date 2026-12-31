'use client';

import { useEffect, ChangeEvent, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { Note } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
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
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { RefEditor } from '@/components/refs/ref-editor';
import { Eye, EyeOff, Upload } from 'lucide-react';
import Image from 'next/image';
import { logger } from '@/lib/logger';

const log = logger.scope('notes');


const formSchema = z.object({
  title: z.string().min(1, 'Title is required.'),
  content: z.string().optional(),
  location: z.string().optional(),
  tags: z.string().optional(),
  image: z.string().nullable(),
  hidden: z.boolean(),
});

type FormInput = z.input<typeof formSchema>;
type FormData = z.output<typeof formSchema>;

interface NoteFormDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onSave: (note: Omit<Note, 'id' | 'creatorUsername'>) => void;
  note?: Note | null;
  /** Nur der DM verbirgt Notizen (Spieler sehen verborgene gar nicht). */
  isDm?: boolean;
}

export function NoteFormDialog({ isOpen, onOpenChange, onSave, note, isDm = false }: NoteFormDialogProps) {
  const { t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);

  const form = useForm<FormInput, any, FormData>({
    resolver: zodResolver(formSchema),
  });

  useEffect(() => {
    if (isOpen) {
      if (note) {
        form.reset({
          ...note,
          tags: note.tags.join(', '),
          image: note.image || null,
          hidden: !!note.hidden,
        });
        setImagePreview(note.image || null);
      } else {
        form.reset({
          title: '',
          content: '',
          location: '',
          tags: '',
          image: null,
          hidden: false,
        });
        setImagePreview(null);
      }
    }
  }, [note, isOpen, form]);

  // const handleImageChange = async (e: ChangeEvent<HTMLInputElement>) => {
  //   const file = e.target.files?.[0];
  //   if (file) {
  //     try {
  //       const resizedImage = await resizeImage(file, 1200, 300);
  //       form.setValue('image', resizedImage, { shouldValidate: true });
  //       setImagePreview(resizedImage);
  //     } catch (error) {
  //     }
  //   }
  // };

  const handleImageChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      try {
        const base64Image = await fileToBase64(file);
        form.setValue('image', base64Image, { shouldValidate: true });
        setImagePreview(base64Image);
      } catch (error) {
        log.warn('Failed to read note image', { error });
      }
    }
  };

  const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = (error) => reject(error);
    });
  };

  function onSubmit(values: FormData) {
    const { hidden, ...rest } = values;
    const processedData : any = {
        ...rest,
        tags: values.tags ? values.tags.split(',').map(s => s.trim()).filter(Boolean) : [],
        // Sichtbarkeit schickt nur der DM (der Server lehnt sie bei Spielern ab)
        ...(isDm ? { hidden } : {}),
    };
    onSave(processedData);
    onOpenChange(false);
  }
  
  const hidden = form.watch('hidden');
  const storedHidden = !!note?.hidden;
  const revealNow = () => { form.setValue('hidden', false); void form.handleSubmit(onSubmit)(); };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
            <DialogHeader>
              <DialogTitle className="font-headline">{note ? t('Edit Note') : t('Add New Note')}</DialogTitle>
              <DialogDescription>
                {t('Record a document, letter, or piece of information you have found.')}
              </DialogDescription>
            </DialogHeader>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 py-4 max-h-[70vh] overflow-y-auto pr-4">
                 {isDm && (note ? (
                    <div className={`flex items-center justify-between gap-3 rounded-md px-3 py-2 text-sm ${hidden ? 'bg-[hsl(25_40%_16%)] text-[hsl(45_80%_92%)]' : 'border bg-muted/40'}`}
                        data-testid="note-visibility" data-visible={hidden ? undefined : ''}>
                        <span className="flex items-center gap-2">
                            {hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            <span><b>{t('Visible to players')}</b>{hidden && <small className="block opacity-80">{t('Only you see this note.')}</small>}</span>
                        </span>
                        <Switch checked={!hidden} onCheckedChange={visible => form.setValue('hidden', !visible, { shouldDirty: true })} aria-label={t('Visible to players')} data-testid="note-visible-switch" />
                    </div>
                 ) : (
                    <label className="flex items-center gap-2 text-sm">
                        <Checkbox checked={hidden} onCheckedChange={v => form.setValue('hidden', v === true)} data-testid="note-new-hidden" />
                        {t('Create hidden')}
                        <span className="text-xs text-muted-foreground">{t('Only you see the note until you reveal it.')}</span>
                    </label>
                 ))}
                 <FormField
                    control={form.control}
                    name="image"
                    render={() => (
                        <FormItem>
                            <FormLabel>{t('Image')}</FormLabel>
                            <div className="flex items-center gap-4">
                                {imagePreview && (
                                    <Image src={imagePreview} alt="Note Preview" width={120} height={90} className="rounded-md object-cover" />
                                )}
                                <FormControl>
                                    <div>
                                        <input
                                            type="file"
                                            ref={fileInputRef}
                                            onChange={handleImageChange}
                                            className="hidden"
                                            accept="image/*"
                                        />
                                        <Button type="button" variant="outline" onClick={() => fileInputRef.current?.click()}>
                                            <Upload className="mr-2 h-4 w-4" />
                                            {t('Upload')}
                                        </Button>
                                    </div>
                                </FormControl>
                            </div>
                             <FormMessage />
                        </FormItem>
                    )}
                />
                
                <FormField control={form.control} name="title" render={({ field }) => (
                    <FormItem>
                        <FormLabel>{t('Title')}</FormLabel>
                        <FormControl><Input placeholder={t('e.g., A Blood-Stained Letter')} {...field} /></FormControl>
                        <FormMessage />
                    </FormItem>
                )} />

                <FormField control={form.control} name="content" render={({ field }) => (
                    <FormItem>
                        <FormLabel>{t('Content')}</FormLabel>
                        <RefEditor key={note?.id ?? 'new'} initial={note?.content ?? ''} refs={note?.refs} onChange={field.onChange} emptyText={t('No text yet.')} label={t('Content')} className="max-h-80" />
                        <FormMessage />
                    </FormItem>
                )} />
                
                <FormField control={form.control} name="location" render={({ field }) => (
                    <FormItem>
                        <FormLabel>{t('Location Found')}</FormLabel>
                        <FormControl><Input placeholder={t('e.g., In the secret compartment of the desk.')} {...field} /></FormControl>
                        <FormMessage />
                    </FormItem>
                )} />

                <FormField control={form.control} name="tags" render={({ field }) => (
                    <FormItem>
                        <FormLabel>{t('Tags')}</FormLabel>
                        <FormControl><Input placeholder={t('secret, letter, plot, ... (comma-separated)')} {...field} /></FormControl>
                        <FormMessage />
                    </FormItem>
                )} />
                
                <DialogFooter className="pt-4">
                    <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>{t('Cancel')}</Button>
                    {isDm && storedHidden && hidden && (
                        <Button type="button" variant="outline" onClick={revealNow} data-testid="note-reveal-now"><Eye className="mr-2 h-4 w-4" />{t('Reveal now')}</Button>
                    )}
                    <Button type="submit" data-testid="note-save">{note ? t('Save Changes') : t('Add Note')}</Button>
                </DialogFooter>
              </form>
            </Form>
      </DialogContent>
    </Dialog>
  );
}

    