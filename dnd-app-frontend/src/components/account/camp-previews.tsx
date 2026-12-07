import type { ReactNode } from 'react';
import { ArrowRight, Coins, FlaskConical, Gem, HardHat, KeyRound, Leaf, MapPin, Pickaxe, Scroll, Shield, Skull, Sword, TreePine, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Kleine, rein dekorative Vorschaubilder der App-Bereiche für die Infokarten der Lagerszene. */

function Slot({ icon: Icon, badge, className }: { icon?: LucideIcon; badge?: ReactNode; className?: string }) {
    return (
        <span className={cn('relative grid h-11 w-11 place-items-center rounded-md border border-white/20 bg-white/5 max-[899px]:h-7 max-[899px]:w-7', className)}>
            {Icon && <Icon className="h-6 w-6 max-[899px]:h-4 max-[899px]:w-4" />}
            {badge !== undefined && <span className="absolute -bottom-1 -right-1 rounded bg-card px-1 text-[10px] font-bold leading-tight text-foreground">{badge}</span>}
        </span>
    );
}

export function CraftPreview() {
    return (
        <span className="flex items-center gap-2 max-[899px]:gap-1">
            <Slot icon={Pickaxe} badge={2} className="text-slate-300" />
            <Slot icon={TreePine} badge={1} className="text-emerald-300" />
            <ArrowRight className="h-4 w-4 text-primary" />
            <Slot icon={Sword} className="border-primary text-primary" />
        </span>
    );
}

export function BagPreview() {
    return (
        <span className="grid grid-cols-4 gap-1 max-[899px]:gap-1">
            <Slot icon={FlaskConical} badge={3} className="text-red-300" />
            <Slot icon={Scroll} className="text-amber-200" />
            <Slot icon={Coins} badge={42} className="text-yellow-300" />
            <Slot icon={KeyRound} className="text-slate-300" />
            <Slot icon={Leaf} badge={5} className="text-emerald-300" />
            <Slot icon={Gem} className="text-sky-300" />
            <Slot />
            <Slot />
        </span>
    );
}

export function GearPreview() {
    return (
        <span className="flex items-center gap-2 max-[899px]:gap-1">
            <Slot icon={HardHat} badge="+1" className="text-slate-200" />
            <Slot icon={Shield} badge="+2" className="text-sky-300" />
            <Slot icon={Sword} badge="+5" className="text-primary" />
        </span>
    );
}

export function MapPreview() {
    return (
        <span className="relative block h-full w-full bg-[#f7e3ae]">
            <svg viewBox="0 0 240 104" preserveAspectRatio="xMidYMid slice" className="h-full w-full" fill="none" strokeLinecap="round" strokeLinejoin="round">
                <path d="M0 78 C40 66 70 92 120 80 S200 70 240 86 V104 H0Z" fill="#9cc3cf" />
                <path d="m26 46 14-20 14 20m-4-6 12-16 14 22M168 64l7-13 7 13m4 0 7-13 7 13" stroke="#6b5136" strokeWidth="3" />
                <path d="M62 62 C92 34 112 74 140 48 S176 30 192 34" stroke="#b5532e" strokeWidth="4" strokeDasharray="1 9" />
            </svg>
            <MapPin className="absolute left-[22%] top-[34%] h-5 w-5 fill-red-500 text-red-900" />
            <Skull className="absolute left-[78%] top-[14%] h-5 w-5 text-stone-800" />
        </span>
    );
}

export function DicePreview() {
    return (
        <span className="flex items-center gap-2.5 font-headline text-xl font-bold max-[899px]:gap-1 max-[899px]:text-sm">
            <span className="relative grid h-14 w-14 place-items-center max-[899px]:h-11 max-[899px]:w-11">
                <svg viewBox="-34 -34 68 68" className="absolute inset-0 h-full w-full" stroke="#0f4a42" strokeWidth="1.5" strokeLinejoin="round">
                    <path d="M0-31 27-15.500V15.500L0 31-27 15.500V-15.500Z" fill="#1f8f7c" />
                    <path d="M0-17 15 9H-15ZM0-31V-17M27-15.500 0-17-27-15.500 -15 9-27 15.500M27-15.500 15 9 27 15.500M15 9 0 31-15 9" fill="#2aa58c" />
                </svg>
                <span className="relative text-sm text-[#fff3cf]">17</span>
            </span>
            <span>+ 5 =</span>
            <span className="text-3xl text-primary max-[899px]:text-xl">22</span>
        </span>
    );
}
