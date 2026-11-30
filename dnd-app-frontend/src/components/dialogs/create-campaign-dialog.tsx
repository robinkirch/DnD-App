'use client';

import { useEffect, useMemo, useState, useRef, ChangeEvent } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAuth } from '@/context/auth-context';
import type { Grimoire } from '@/lib/types';
import type { NewCampaignData } from '@/lib/data-service';
import { useI18n, type TranslationKey } from '@/context/i18n-context';
import { errorText } from '@/lib/api-error';
import { useTemplates } from '@/lib/queries';
import { DEFAULT_TEMPLATE_ID } from '@tavern/shared';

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
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Upload } from 'lucide-react';
import Image from 'next/image';

/** Pflichtfelder wie im Backend (`createCampaignSchema`): Name, Beschreibung, Grimoire. */
const buildSchema = (t: (key: TranslationKey) => string) => z.object({
  name: z.string().trim().min(1, t('Campaign name is required.')),
  description: z.string().trim().min(1, t('Please enter a description.')),
  invitedUsernames: z.string().optional(),
  grimoireId: z.string().nullable().refine(v => !!v, t('Please link a grimoire.')),
  image: z.string().nullable(),
  templateId: z.string().optional(),
});
type FormSchema = ReturnType<typeof buildSchema>;

type FormInput = z.input<FormSchema>;
type FormData = z.output<FormSchema>;

interface CreateCampaignDialogProps {
    isOpen: boolean;
    onOpenChange: (isOpen: boolean) => void;
    /** Wirft bei einem Fehler; der Dialog bleibt dann offen und zeigt die Meldung. */
    onCreate: (data: NewCampaignData) => Promise<void>;
    grimoires: Grimoire[];
}

export function CreateCampaignDialog({ isOpen, onOpenChange, onCreate, grimoires }: CreateCampaignDialogProps) {
  const { user } = useAuth();
  const { t } = useI18n();
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Spielvorlagen (mitgelieferte + eigene, nur veröffentlichte)
  const templates = useTemplates(isOpen);

  const formSchema = useMemo(() => buildSchema(t), [t]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const form = useForm<FormInput, any, FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: '',
      description: '',
      invitedUsernames: '',
      grimoireId: null,
      image: null,
      templateId: DEFAULT_TEMPLATE_ID,
    },
  });

  useEffect(() => {
     if (!isOpen) {
      form.reset();
      setImagePreview(null);
      setSubmitError(null);
    }
  }, [user, isOpen, form]);

  const handleImageChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        form.setValue('image', result);
        setImagePreview(result);
      };
      reader.readAsDataURL(file);
    }
  };

  async function onSubmit(values: FormData) {
    if (!user) return;
    setSubmitError(null);
    const invitedUsernames = values.invitedUsernames
      ? values.invitedUsernames.split(',').map(u => u.trim()).filter(Boolean)
      : [];
    
    try {
      await onCreate({
          name: values.name,
          description: values.description,
          invitedUsernames,
          grimoireId: values.grimoireId,
          image: values.image,
          templateId: values.templateId || DEFAULT_TEMPLATE_ID,
      });
      form.reset();
      onOpenChange(false);
    } catch (error) {
      // Meldung des Backends im Dialog zeigen, Eingaben bleiben erhalten
      setSubmitError(errorText(error) ?? t('Error'));
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => {
      if (!open) {
          form.reset();
          setImagePreview(null);
      }
      onOpenChange(open);
    }}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle className="font-headline">{t('Create New Campaign')}</DialogTitle>
          <DialogDescription>
            {t('Fill in the details for your new adventure. You can link a grimoire to make its recipes available.')}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 py-4 max-h-[70vh] overflow-y-auto pr-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Campaign Name')}</FormLabel>
                  <FormControl>
                    <Input placeholder={t('e.g., The Lost Mines of Phandelver')} {...field} />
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
                  <FormLabel>{t('Description')}</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder={t('A short, enticing description of your campaign.')}
                      className="resize-none"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="image"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Header Image')}</FormLabel>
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
                          {t('Upload Image')}
                      </Button>
                     </div>
                  </FormControl>
                   {imagePreview && (
                    <div className="mt-4 relative w-full aspect-[16/9] rounded-md overflow-hidden">
                        <Image src={imagePreview} alt="Header preview" fill className="object-cover" />
                    </div>
                   )}
                  <FormMessage />
                </FormItem>
              )}
            />
             <FormField
              control={form.control}
              name="grimoireId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Link Grimoire')}</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value ?? ""} >
                        <FormControl>
                        <SelectTrigger>
                            <SelectValue placeholder={t('Select a grimoire to link')} />
                        </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {grimoires.map(g => (
                            <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>
                          ))}
                        </SelectContent>
                    </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="templateId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Game template')}</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value ?? DEFAULT_TEMPLATE_ID}>
                        <FormControl>
                        <SelectTrigger data-testid="campaign-template-select">
                            <SelectValue />
                        </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {(templates.data ?? []).filter(x => x.latestVersion).map(x => (
                            <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>
                          ))}
                          {!templates.data && <SelectItem value={DEFAULT_TEMPLATE_ID}>D&D 5e</SelectItem>}
                        </SelectContent>
                    </Select>
                  <FormDescription>{t('Defines the character sheet. Can be changed later.')}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="invitedUsernames"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Invite Players (Usernames)')}</FormLabel>
                   <FormControl>
                    <Input placeholder={t('volo, drizzt (comma-separated)')} {...field} />
                  </FormControl>
                  <FormDescription>
                    {t('Separate multiple usernames with a comma.')}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            {submitError && <p className="text-sm font-medium text-destructive" role="alert" data-testid="create-campaign-error">{submitError}</p>}
            <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>{t('Cancel')}</Button>
                <Button type="submit" disabled={form.formState.isSubmitting}>{t('Create Campaign')}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
