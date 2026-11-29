'use client';

import { Shield } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip';

/**
 * Ausrüstungs-Slots – noch ohne Funktion (Hover: „Coming soon“). Werden später echte Plätze (Slot-Typ am Rezept).
 * Die Munitionsplätze („Köcher“) sind fertig und liegen im Inventar-Raster (`InventoryGrid` → `AmmoBar`).
 */
export function EquipmentPanel() {
    const { t } = useI18n();
    const equipmentSlots = [t('Ring left'), t('Ring right'), t('Helmet'), t('Chest'), t('Weapon left'), t('Weapon right'), t('Special')];

    return (
        <TooltipProvider delayDuration={150}>
            <div className="p-4 rounded-xl border" data-testid="equipment-panel">
                <h4 className="text-xs font-bold uppercase mb-4 flex items-center gap-2">
                    <Shield size={14} /> {t('Active Equipment')}
                </h4>
                <div className="flex flex-wrap gap-4 justify-center">
                    {equipmentSlots.map(label => (
                        <Tooltip key={label}>
                            <TooltipTrigger asChild>
                                <div className="flex flex-col items-center gap-1 opacity-60 cursor-not-allowed" aria-disabled="true">
                                    <div className="w-14 h-14 rounded-full border-2 border-dashed flex items-center justify-center">
                                        <Shield size={20} />
                                    </div>
                                    <span className="text-[10px] font-medium">{label}</span>
                                </div>
                            </TooltipTrigger>
                            <TooltipContent>Coming soon</TooltipContent>
                        </Tooltip>
                    ))}
                </div>
            </div>
        </TooltipProvider>
    );
}
