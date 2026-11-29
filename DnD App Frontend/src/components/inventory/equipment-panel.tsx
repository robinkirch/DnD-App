'use client';

import { Shield, BowArrow } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';

/** Ausrüstungs-Slots (bisher nur Platzhalter ohne Funktion). */
export function EquipmentPanel() {
    const { t } = useI18n();
    const equipmentSlots = [t('Ring left'), t('Ring right'), t('Helmet'), t('Chest'), t('Weapon left'), t('Weapon right'), t('Special')];
    const quiverSlots = [t('Fire arrow'), t('Water arrow')];

    const Slot = ({ label }: { label: string }) => (
        <div className="flex flex-col items-center gap-1">
            <div className="w-14 h-14 rounded-full border-2 flex items-center justify-center hover:border-blue-500 transition-colors cursor-pointer">
                <Shield size={20} />
            </div>
            <span className="text-[10px] font-medium">{label}</span>
        </div>
    );

    return (
        <div className="p-4 rounded-xl border">
            <h4 className="text-xs font-bold uppercase mb-4 flex items-center gap-2">
                <Shield size={14} /> {t('Active Equipment')}
            </h4>
            <div className="flex flex-wrap gap-4 justify-center">
                {equipmentSlots.map(label => <Slot key={label} label={label} />)}
            </div>
            <h4 className="text-xs font-bold uppercase mb-4 flex items-center gap-2">
                <BowArrow size={14} /> {t('Quiver')}
            </h4>
            <div className="flex flex-wrap gap-4 justify-center">
                {quiverSlots.map(label => <Slot key={label} label={label} />)}
            </div>
        </div>
    );
}
