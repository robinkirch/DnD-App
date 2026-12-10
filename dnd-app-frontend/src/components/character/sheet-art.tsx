import type { ReactNode } from 'react';
import {
    Award, Backpack, BicepsFlexed, BookOpen, Dumbbell, Eye, Feather, Heart, ListChecks, MessageCircle, Scale, ScrollText, Shield, ShieldCheck, ShieldHalf, Shirt,
    Sparkle, Star, Target, Tent, User, WandSparkles, type LucideIcon,
} from 'lucide-react';
import { parseIcon, type CampaignDesign, type LayoutBlock, type TemplateIcon } from '@tavern/shared';
import { TemplateIconView } from '@/components/templates/template-icon';
import { designImage } from '@/components/campaign-room/campaign-room';

/** Weiche Trennstellen für lange Wörter in schmalen Kästchen (Browser trennen Deutsch nicht überall selbst). */
export const softHyphens = (text: string) => text.replace(/\p{L}{9,}/gu, word =>
    word.replace(/(?<=.{3})(?=(?:sch|ch|st|[bdfgkpt]r|[bfgkp]l|[bcdfghjklmnpqrstvwxzß])[aeiouyäöü].)(?<!s(?=ch)|c(?=h)|[sc](?=t)|[bdfgkpt](?=r)|[bfgkp](?=l))/gi, '­'));

/** W20 als Strichzeichnung. */
export function D20({ className }: { className?: string }) {
    return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className ?? 'h-5 w-5'}>
            <path d="M12 1.5 21 6.75v10.5l-9 5.25-9-5.25V6.75ZM12 6l5.5 9.5h-11ZM12 1.5V6M3 6.75l3.5 8.75M21 6.75l-3.5 8.75M3 17.25l3.500-1.750 5.500 7 5.500-7 3.500 1.750M3 6.75 12 6l9 .75" />
        </svg>
    );
}

// Symbole sind nur Schmuck: bekannte Schlüssel bekommen ihr eigenes, alles andere das der Blockart. Neue Vorlagen brauchen keinen Code.
const VALUE_ICONS: Record<string, LucideIcon> = {
    str: BicepsFlexed, ges: Feather, dex: Feather, kon: Heart, con: Heart, int: BookOpen, wei: Eye, wis: Eye, cha: Sparkle, aus: Sparkle,
    rk: Shield, ini: Target, ueb: Star, pw: Eye,
};
export const valueIcon = (key: string): LucideIcon | undefined => VALUE_ICONS[key];

const SOURCE_ICONS: [RegExp, LucideIcon][] = [
    [/^rettung/, ShieldCheck], [/^zauber_?(stufe|mod|sg)/, Sparkle], [/^zauber/, WandSparkles], [/^resist/, ShieldHalf], [/^sprach/, MessageCircle], [/^leidenschaft/, Heart],
];
const BLOCK_ICONS: Record<string, LucideIcon | typeof D20> = {
    grid: Dumbbell, valueList: ScrollText, list: D20, pairs: Scale, table: ListChecks, chips: Award, counters: Tent, bar: Heart, progress: Star, equipment: Shirt, text: Feather,
};
export function blockIcon(block: LayoutBlock) {
    const source = Array.isArray(block.source) ? block.source[0] : block.source;
    return SOURCE_ICONS.find(([pattern]) => pattern.test(source ?? ''))?.[1] ?? BLOCK_ICONS[block.block] ?? Backpack;
}

/** Schild mit der Stufe. */
export function LevelShield({ level }: { level: number }) {
    return (
        <svg viewBox="0 0 54 62" aria-hidden="true">
            <path d="M27 2q12 7 24 6 2 36-24 52Q1 44 3 8q12 1 24-6Z" fill="var(--cr-c)" stroke="#b98a4f" strokeWidth="2" />
            <path d="M27 8q10 5 18 5 0 28-18 40Q9 41 9 13q8 0 18-5Z" fill="var(--cr-a)" />
            <path d="M27 8q10 5 18 5 0 28-18 40Z" fill="var(--cr-b)" opacity=".5" />
            <text x="27" y="39" textAnchor="middle" fontSize={level > 99 ? 17 : 24} fontWeight="700" fill="#fdeccb">{level}</text>
        </svg>
    );
}

/** Namensband über dem Bogen. */
export function NameRibbon() {
    return (
        <svg className="cr-ribbon" viewBox="0 0 800 70" preserveAspectRatio="none" aria-hidden="true">
            <defs><linearGradient id="cr-band" x2="0" y2="1"><stop stopColor="var(--cr-b)" /><stop offset=".45" stopColor="var(--cr-a)" /><stop offset="1" stopColor="var(--cr-c)" /></linearGradient></defs>
            <g stroke="#e0a850" strokeWidth="2.5" strokeLinejoin="round">
                <path d="M34 14H2l12 25L2 66h42Z" fill="var(--cr-c)" vectorEffect="non-scaling-stroke" />
                <path d="M20 58 44 66V54Z" fill="#12060a" stroke="none" />
                <path d="M20 4H799l-20 27 20 27H20Z" fill="url(#cr-band)" vectorEffect="non-scaling-stroke" />
                <path d="M26 9.5H788M26 52.5H788" fill="none" stroke="#f3c674" strokeOpacity=".5" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
            </g>
        </svg>
    );
}

/** Kopf einer Kampagnenseite: Titelband, rechts Unterreiter oder Knöpfe. */
export function PageHead({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) {
    return (
        <div className="cr-ban">
            <div className="cr-name cr-page"><NameRibbon /><Icon className="h-6 w-6" aria-hidden="true" /><h2 title={title}>{title}</h2></div>
            {children}
        </div>
    );
}

export interface PortraitProps {
    image?: string | null;
    name?: string;
    /** Symbol aus der Vorlage (z. B. Klasse): Medaillon auf der Flagge unter dem Bild. */
    emblem?: { icon: TemplateIcon; label: string } | null;
}

/** Charakterbild im gemeinsamen Goldrahmen (ohne Bild eine neutrale Figur), darunter die Flagge – mit Symbol aus der Vorlage auf der schlichten Flagge des Designs. */
export function Portrait({ design, image, name, emblem }: PortraitProps & { design: CampaignDesign }) {
    return (
        <div className="cr-por" data-testid="sheet-portrait">
            {/* Bild zuerst, der Rahmen liegt darüber; die Maske hält das Bild im Rahmen */}
            <span className="cr-face">{image ? <img src={image} alt={name ?? ''} draggable={false} /> : <User aria-hidden="true" />}</span>
            <img className="cr-por-frame" src="/campaign/portrait-frame.webp" alt="" draggable={false} />
            {emblem ? (
                <span className="cr-pen cr-pen-flag" data-testid="sheet-flag">
                    <img src={designImage(design, 'flag')} alt="" />
                    <FlagEmblem emblem={emblem} />
                </span>
            ) : <img className="cr-pen" src={designImage(design, 'pen')} alt="" />}
        </div>
    );
}

/** Symbol auf der Flagge: Medaillon als Bild, Lucide-Symbol oder eigenes Bild in einer runden Plakette. */
function FlagEmblem({ emblem }: { emblem: { icon: TemplateIcon; label: string } }) {
    const ref = parseIcon(emblem.icon);
    if (ref?.kind === 'emblem') {
        return <img className="cr-pen-emblem" src={`/classes/${ref.key}.webp`} alt={emblem.label} title={emblem.label} data-testid="sheet-emblem" data-emblem={ref.key} />;
    }
    return (
        <span className="cr-pen-emblem cr-pen-glyph" title={emblem.label} data-testid="sheet-emblem" data-emblem={emblem.icon.startsWith('data:') ? 'image' : emblem.icon}>
            <TemplateIconView icon={emblem.icon} title={emblem.label} />
        </span>
    );
}
