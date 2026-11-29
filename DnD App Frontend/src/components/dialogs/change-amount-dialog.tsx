'use client';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { InventoryItem } from '@/lib/types';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '../ui/dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Button } from '../ui/button';
import { useI18n } from '@/context/i18n-context';

interface ChangeAmountItemDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  item: InventoryItem | null;
  onConfirm: (amount: number) => void;
}

/** Menge ändern. Das Formular wird pro Item neu aufgebaut (key), damit die Startmenge zum Item passt. */
export function ChangeAmountItemDialog({ isOpen, onOpenChange, item, onConfirm }: ChangeAmountItemDialogProps) {
  return (
    <Dialog open={isOpen && !!item} onOpenChange={onOpenChange}>
      <DialogContent>
        {item && <ChangeAmountForm key={`${item.id}-${item.quantity}`} item={item} onOpenChange={onOpenChange} onConfirm={onConfirm} />}
      </DialogContent>
    </Dialog>
  );
}

function ChangeAmountForm({ item, onOpenChange, onConfirm }: { item: InventoryItem; onOpenChange: (open: boolean) => void; onConfirm: (amount: number) => void }) {
  const { t } = useI18n();

  const schema = z.object({
    amount: z.number().min(1, t('At least {{min}}', { min: 1 })),
  });

  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { amount: Number.parseInt(item.quantity, 10) || 1 },
  });

  const handleSubmit = (values: { amount: number }) => {
    onConfirm(values.amount);
    onOpenChange(false);
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>"{item.name}" {t('- change amount')}</DialogTitle>
        <p className="text-sm">{t('Current amount')}: {item.quantity}</p>
      </DialogHeader>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
          <FormField
            control={form.control}
            name="amount"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('New Amount')}</FormLabel>
                <FormControl>
                  <Input type="number" {...field} min={1} onChange={e => field.onChange(parseInt(e.target.value) || 0)} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>{t('Cancel')}</Button>
            <Button type="submit">{t('Change Amount')}</Button>
          </DialogFooter>
        </form>
      </Form>
    </>
  );
}
