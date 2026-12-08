'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Copy, MoreHorizontal, Trash2, UserPlus } from 'lucide-react';
import { campaignDmUsername, stableHash } from '@tavern/shared';
import type { Campaign } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { handleImageError, reportImageError } from '@/lib/image-expiry';
import { thumbnailUrl } from '@/lib/image-url';
import { figureFor, type Figure } from '@/lib/tavern-figures';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/**
 * Eine Kampagne als Tisch von oben: am Tisch sitzen SL (oben bzw. am Kopfende, mit Schirm) und Spieler mit ihren
 * Charakterbögen, in der Mitte liegt das Kampagnenbild als Karte. Bis 8 Personen (mit SL) rund, darüber breiter Rechtecktisch.
 */

/** Mehr Personen (mit SL) als hier → breiter Tisch über zwei Spalten. */
const ROUND_TABLE_SEATS = 8;
/** Rand um die Szene (in SVG-Einheiten), damit die Spielerbilder hinter den Figuren Platz haben. */
const MARGIN = 20;
/** Abstand Figur → Spielerbild: direkt hinter der Stuhllehne. */
const PICTURE_OFFSET = 48;

const n1 = (value: number) => Math.round(value * 10) / 10;
const rad = (deg: number) => (deg * Math.PI) / 180;
const at = (x: number, y: number, rotate = 0, scale = 1) => `translate(${n1(x)},${n1(y)}) rotate(${n1(rotate)})${scale === 1 ? '' : ` scale(${scale})`}`;

// ---------- Würfel und Requisiten ----------
const EDGE = { stroke: '#2a120a', strokeOpacity: 0.45 };
const DICE: ((c: string, l: string) => ReactNode)[] = [
    (c, l) => <><path d="M0,-10 L9,-5 V5 L0,10 L-9,5 V-5Z" fill={c} {...EDGE} /><path d="M0,-5.5 L5,3.5 H-5Z" fill={l} /><path d="M0,-10 V-5.5 M9,-5 L0,-5.5 L-9,-5 M5,3.5 L9,5 M-5,3.5 L-9,5 M5,3.5 L0,10 L-5,3.5" stroke={l} fill="none" /></>,
    (c, l) => <><rect x="-7" y="-7" width="14" height="14" rx="3" fill={c} {...EDGE} /><path d="M-3.5,-3.5 h.1 M3.5,3.5 h.1 M0,0 h.1 M3.5,-3.5 h.1 M-3.5,3.5 h.1" stroke={l} strokeWidth="2.8" strokeLinecap="round" /></>,
    (c, l) => <><path d="M0,-10 L8,0 L0,10 L-8,0Z" fill={c} {...EDGE} /><path d="M0,-10 L3,2 L0,10 M-8,0 L3,2 L8,0" stroke={l} fill="none" /></>,
    (c, l) => <><path d="M0,-9 L9,7 H-9Z" fill={c} {...EDGE} /><path d="M0,-9 V2 L9,7 M0,2 L-9,7" stroke={l} fill="none" /></>,
];
const DICE_COLORS = [['#1f9c84', '#c5fff0'], ['#b8323f', '#ffd9d0'], ['#5a45a8', '#e0d8ff'], ['#f2e6cc', '#5a2f1c'], ['#23588f', '#d2ebff'], ['#2c2430', '#ffcb78']] as const;

/** Verstreute Würfel; Farben und Drehung hängen fest an der Kampagne (`seed`). */
function Dice({ seed, points }: { seed: number; points: [number, number][] }) {
    return points.map(([x, y], i) => {
        const mix = stableHash(`${seed}-${i}`);
        const [color, light] = DICE_COLORS[mix % DICE_COLORS.length];
        return (
            <g key={i} transform={at(x, y, (mix >>> 8) % 81 - 40)}>
                <ellipse cx="2" cy="4" rx="9" ry="8" fill="#3c1c0c" opacity=".3" />
                {DICE[i % DICE.length](color, light)}
            </g>
        );
    });
}

const Mug = () => <><circle r="8" fill="#6b3f22" /><circle r="6" fill="#fff0cf" /><path d="M7,-3 h5 v6 h-5" fill="none" stroke="#6b3f22" strokeWidth="3" /></>;
/** Verlauf `tv-wl` liegt im Wandbild (tavern-markup.ts), das auf der Startseite immer da ist. */
const Candle = () => <><circle className="tv-gl" r="34" fill="url(#tv-wl)" /><circle r="8" fill="#c98f3c" /><circle r="5.5" fill="#fff3d8" /><circle r="2.5" fill="#f59a2e" /></>;
const Stool = ({ x, y }: { x: number; y: number }) => <g transform={at(x, y)}><circle cy="4" r="19" fill="#3c1c0c" opacity=".3" /><circle r="19" fill="#6b3f22" /><circle r="15" fill="#94603a" /></g>;
/** Charakterbogen mit Bleistift vor einem Spieler. */
const Sheet = () => (
    <g transform="translate(0,41)">
        <rect x="-13" y="-8" width="26" height="17" rx="1.5" fill="#fff6df" stroke="#c9a468" strokeWidth=".8" />
        <path d="M-10,-4 h8 M-10,0 h8 M-10,4 h6 M2,-4 h7 M2,4 h7" stroke="#8a6a4a" strokeWidth="1.3" />
        <rect x="2" y="-1.5" width="7" height="3" fill="#b8323f" />
        <path d="M15,-7 L20,7" stroke="#e0a93e" strokeWidth="2.2" strokeLinecap="round" />
    </g>
);
/** Schirm: Fläche zu den Spielern, Flügel klappen zum SL zurück, dahinter Notizen und ein Würfel. */
const DmScreen = () => (
    <>
        <rect x="-20" y="31" width="17" height="11" fill="#fff6df" transform="rotate(-5 -12 36)" />
        <g transform="translate(17,37) scale(.6)">{DICE[0]('#2c2430', '#ffcb78')}</g>
        <g fill="none" strokeLinejoin="round">
            <path d="M-42,33 L-27,49 H27 L42,33" stroke="#3c1c0c" strokeOpacity=".35" strokeWidth="9" transform="translate(0,4)" />
            <path d="M-42,33 L-27,49 H27 L42,33" stroke="#5a1f31" strokeWidth="8" />
            <path d="M-41,31 L-26,46 H26 L41,31" stroke="#d0697d" strokeWidth="3" />
        </g>
    </>
);

// ---------- Figuren ----------
function Person({ coat, skin, hair, trim, kind }: Figure) {
    return (
        <>
            <circle cy="-9" r="19" fill="#6b3f22" /><circle cy="-9" r="15" fill="#8d5a34" />
            <path d="M-20,2 Q-25,18 -13,27 M20,2 Q25,18 13,27" stroke={trim} strokeWidth="13" fill="none" strokeLinecap="round" />
            <path d="M-20,2 Q-25,17 -13,26 M20,2 Q25,17 13,26" stroke={coat} strokeWidth="10" fill="none" strokeLinecap="round" />
            <circle cx="-11" cy="29" r="5" fill={skin} /><circle cx="11" cy="29" r="5" fill={skin} />
            <rect x="-28" y="-13" width="56" height="26" rx="13" fill={coat} stroke={trim} strokeWidth="2" />
            {kind === 'hood' ? (
                <>
                    <path d="M-15,2 Q-17,-13 0,-25 Q17,-13 15,2 Q12,15 0,15 Q-12,15 -15,2Z" fill={trim} />
                    <path d="M-8,9 Q0,4 8,9 Q6,15 0,15 Q-6,15 -8,9Z" fill={skin} /><path d="M0,-21 V3" stroke={coat} strokeWidth="2" />
                </>
            ) : kind === 'helm' ? (
                <>
                    <circle cy="1" r="15" fill={hair} stroke={trim} strokeWidth="2" />
                    <path d="M-9,11 Q0,7 9,11" stroke={trim} strokeWidth="3" fill="none" /><path d="M0,-20 V8" stroke="#c9453a" strokeWidth="6" strokeLinecap="round" />
                </>
            ) : (
                <>
                    {kind === 'elf' && <path d="M-11,-1 L-25,-7 L-12,8Z M11,-1 L25,-7 L12,8Z" fill={skin} />}
                    {(kind === 'elf' || kind === 'long') && <path d="M-13,0 Q-15,-22 0,-24 Q15,-22 13,0Z" fill={hair} />}
                    <ellipse cy="4" rx="12" ry="13" fill={skin} />
                    {kind === 'beard' && <><path d="M-12,8 Q-10,25 0,29 Q10,25 12,8 Q0,17 -12,8Z" fill={hair} /><circle cy="13" r="3" fill={skin} /></>}
                    <path d="M-14,1 A14,14 0 0 1 14,1 Q12,10 6,8 Q0,5 -6,8 Q-12,10 -14,1Z" fill={hair} />
                    <path d="M0,-12 Q3,-4 0,5 M-7,-9 Q-7,-2 -8,4 M7,-9 Q7,-2 8,4" stroke="#fff" strokeOpacity=".22" strokeWidth="1.5" fill="none" />
                </>
            )}
        </>
    );
}

/** Kampagnenbild als Karte mit Raster, Spielfiguren und einem Gegner; ohne Bild ein Brett mit W20. */
function TableMap({ image, x, y, width, height, rotate, players }: { image: string | null; x: number; y: number; width: number; height: number; rotate: number; players: Figure[] }) {
    const [w2, h2, cell] = [width / 2, height / 2, width / 8];
    let grid = '';
    for (let i = 1; i < 8; i++) grid += `M${n1(-w2 + i * cell)},${-h2} V${h2} `;
    for (let j = 1; j * cell < height - 2; j++) grid += `M${-w2},${n1(-h2 + j * cell)} H${w2} `;
    return (
        <g transform={at(x, y, rotate)}>
            <rect x={-w2 - 4} y={-h2} width={width + 8} height={height + 8} rx="2" fill="#3c1c0c" opacity=".3" />
            <rect x={-w2 - 4} y={-h2 - 4} width={width + 8} height={height + 8} rx="2" fill="#f6e3bd" />
            <rect x={-w2} y={-h2} width={width} height={height} fill="#8a5a40" />
            {image
                ? <image href={image} x={-w2} y={-h2} width={width} height={height} preserveAspectRatio="xMidYMid slice" onError={() => reportImageError(image)} />
                : <g transform="scale(1.6)" stroke="#c08a62" fill="none"><path d="M0,-11 L10,-5.5 V5.5 L0,11 L-10,5.5 V-5.5Z" fill="#5f3a2c" stroke="none" /><path d="M0,-6 L5.5,4 H-5.5Z M0,-11 V-6 M10,-5.5 L0,-6 L-10,-5.5 M5.5,4 L10,5.5 M-5.5,4 L-10,5.5 M5.5,4 L0,11 L-5.5,4" strokeWidth=".8" /></g>}
            <path d={grid} stroke="#fff" strokeOpacity=".2" fill="none" />
            {players.slice(0, 4).map((figure, i) => (
                <g key={i} transform={at((i - 1.5) * cell, h2 - cell * (0.6 + (i % 2)))}>
                    <ellipse cx="1.5" cy="2.5" rx="6" ry="5" fill="#180a06" opacity=".5" />
                    <circle r="5.5" fill={figure.coat} stroke="#fff0cf" strokeWidth="1.6" /><circle cy="-1" r="2" fill={figure.hair} />
                </g>
            ))}
            {players.length > 0 && (
                <g transform={at(cell * 1.5, -h2 + cell)}>
                    <ellipse cx="2" cy="3" rx="9" ry="8" fill="#180a06" opacity=".5" />
                    <circle r="8" fill="#2c1620" stroke="#e8503a" strokeWidth="2" /><path d="M-4,2 l1,-7 3,3 3,-3 1,7Z" fill="#e8503a" />
                </g>
            )}
        </g>
    );
}

// ---------- Sitzordnung ----------
interface Seat { x: number; y: number; angle: number; scale: number }

const polar = (angle: number, radius: number): [number, number] => [180 + radius * Math.cos(rad(angle)), 180 + radius * Math.sin(rad(angle))];
const ROUND_PLANKS = [110, 133, 156, 180, 204, 227, 250].map(y => { const half = Math.round(Math.sqrt(8281 - (y - 180) ** 2)); return `M${180 - half},${y} H${180 + half}`; }).join(' ');

/** Plätze am runden Tisch, erster Platz (SL) oben. In kleinen Runden bleiben Hocker frei. */
function roundSeats(count: number) {
    const total = Math.max(count, 4);
    const taken = count === 2 ? [0, 2] : count === 3 ? [0, 1, 3] : Array.from({ length: count }, (_, i) => i);
    const angle = (i: number) => -90 + (i * 360) / total;
    return {
        seats: taken.map((i): Seat => { const [x, y] = polar(angle(i), 122); return { x, y, angle: angle(i), scale: 1 }; }),
        stools: Array.from({ length: total }, (_, i) => i).filter(i => !taken.includes(i)).map(i => polar(angle(i), 114)),
        step: 360 / total,
    };
}

/** Plätze am breiten Tisch: SL am linken Kopfende, Spieler oben und unten; bei sehr vielen werden die Figuren kleiner. */
function wideSeats(count: number): Seat[] {
    const players = count - 1;
    const top = Math.ceil(players / 2);
    const scale = Math.min(1, Math.round((500 / top / 92) * 100) / 100);
    return [
        { x: 76, y: 180, angle: 180, scale: 1 },
        ...Array.from({ length: players }, (_, i): Seat => {
            const upper = i < top;
            const inRow = upper ? top : players - top;
            return { x: 165 + (((upper ? i : i - top) + 0.5) * 500) / inRow, y: upper ? 58 : 302, angle: upper ? -90 : 90, scale };
        }),
    ];
}

/** Spinnennetz, befestigt auf dem Kreis `radius` um die Tischmitte, gespannt zur Mitte hin; Fäden hängen durch. */
function Cobweb({ angle, radius, size, spread = 58 }: { angle: number; radius: number; size: number; spread?: number }) {
    const spokes = [-1, -0.6, -0.2, 0.2, 0.6, 1].map(f => f * spread);
    // Äußere Speichen kürzer, damit das Netz auf der runden Platte bleibt
    const point = (a: number, r: number) => { const len = r * (1 - 0.3 * Math.abs(a / spread)); return `${n1(len * Math.cos(rad(a)))},${n1(len * Math.sin(rad(a)))}`; };
    const rings = [0.24, 0.42, 0.6, 0.78, 0.94].map(f => `M${point(spokes[0], size * f)} ${spokes.slice(1).map((a, k) => `Q${point((a + spokes[k]) / 2, size * f * 0.82)} ${point(a, size * f)}`).join(' ')}`);
    return <path transform={at(...polar(angle, radius), angle + 180)} d={`${spokes.map(a => `M0,0 L${point(a, size)}`).join(' ')} ${rings.join(' ')}`} stroke="#fff6e4" strokeOpacity=".85" strokeWidth="1.3" fill="none" strokeLinecap="round" />;
}

/** Verlassener Tisch, wenn es noch keine Kampagne gibt: freie Hocker (einer umgekippt), Staub, Spinnweben und ein paar Würfel. */
export function EmptyTable() {
    return (
        <svg className="tv-empty-table" viewBox="25 25 310 310" aria-hidden="true" data-testid="empty-table">
            {[-90, -18, 54, 198].map(angle => { const [x, y] = polar(angle, 128); return <Stool key={angle} x={x} y={y} />; })}
            <g transform="translate(96,300) rotate(-38)">
                <ellipse cx="4" cy="8" rx="27" ry="15" fill="#3c1c0c" opacity=".3" />
                <path d="M4,-11 L30,-15 M4,0 L34,0 M4,11 L30,15" stroke="#6b3f22" strokeWidth="5" strokeLinecap="round" />
                <ellipse rx="8" ry="19" fill="#6b3f22" /><ellipse cx="-2" rx="6" ry="16" fill="#94603a" />
            </g>
            <circle cx="180" cy="190" r="99" fill="#3c1c0c" opacity=".35" /><circle cx="180" cy="180" r="98" fill="#6b3f22" /><circle cx="180" cy="180" r="91" fill="#a97a50" />
            <path d={ROUND_PLANKS} stroke="#805535" strokeWidth="2" />
            <g fill="#e8d9bd" opacity=".22"><ellipse cx="150" cy="150" rx="46" ry="24" /><ellipse cx="214" cy="206" rx="40" ry="26" /><ellipse cx="140" cy="222" rx="26" ry="14" /></g>
            <circle cx="222" cy="150" r="10" fill="none" stroke="#6b3f22" strokeOpacity=".45" strokeWidth="2.5" />
            <g transform="translate(232,172) rotate(30)"><Mug /></g>
            <Dice seed={7} points={[[158, 200], [184, 214], [196, 188], [132, 214]]} />
            <Cobweb angle={-140} radius={97} size={84} />
            <Cobweb angle={52} radius={97} size={62} />
            <Cobweb angle={-18} radius={132} size={58} spread={40} />
            <path d="M166,142 L181,148" stroke="#fff6e4" strokeOpacity=".85" />
            <g transform="translate(186,150) rotate(110)" stroke="#2c1a14" fill="#2c1a14" strokeLinecap="round">
                <path d="M-3,-1 L-9,-6 M-3,0 L-10,0 M-3,2 L-9,6 M3,-1 L9,-6 M3,0 L10,0 M3,2 L9,6" strokeWidth="1.4" fill="none" /><circle r="4" /><circle cy="-4" r="2.2" />
            </g>
        </svg>
    );
}

export function CampaignTable({ campaign, username, date, onInvite, onCopy, onDelete }: {
    campaign: Campaign;
    username: string;
    date: string;
    onInvite: () => void;
    onCopy: () => void;
    onDelete: () => void;
}) {
    const { t } = useI18n();
    const dmName = campaignDmUsername(campaign);
    const isDm = dmName === username;
    const invited = campaign.invitedUsernames ?? [];
    // SL immer auf den ersten Platz
    const people = [invited.find(p => p.username === dmName) ?? { username: dmName, avatar: undefined, characterName: undefined, characterImage: undefined }, ...invited.filter(p => p.username !== dmName)]
        .map(p => ({ ...p, isDm: p.username === dmName, figure: figureFor(p.username), label: `${p.characterName ? `${p.characterName} (${p.username})` : p.username}${p.username === dmName ? ` - ${t('DM')}` : ''}` }));
    const wide = people.length > ROUND_TABLE_SEATS;
    // Breiter Tisch: links und rechts ist schon Platz
    const [left, width] = wide ? [0, 780] : [-MARGIN, 360 + 2 * MARGIN];
    const height = 360 + 2 * MARGIN;
    const seed = stableHash(campaign.id);
    const round = wide ? null : roundSeats(people.length);
    const seats = round ? round.seats : wideSeats(people.length);
    const image = campaign.image ? thumbnailUrl(campaign.image) || null : null;
    const players = people.slice(1).map(p => p.figure);
    const href = `/campaigns/${campaign.id}`;

    return (
        <article className={`tv-table${wide ? ' tv-wide' : ''}`} data-testid="campaign-table" data-campaign-id={campaign.id} data-wide={wide}>
            <div className="tv-sign">
                <Tooltip>
                    <TooltipTrigger asChild><h2 className="font-headline"><Link href={href}>{campaign.name}</Link></h2></TooltipTrigger>
                    {campaign.description && <TooltipContent className="max-w-sm"><p className="line-clamp-4 whitespace-pre-line break-words">{campaign.description}</p></TooltipContent>}
                </Tooltip>
                <p className="sr-only">{t('Players')}: {people.map(p => p.label).join(', ')}</p>
                <div className="tv-meta">
                    <span className="tv-tag" data-dm={isDm} data-testid="campaign-role">{t(isDm ? 'Dungeon Master' : 'Player')}</span>
                    <span className="tv-date">{date}</span>
                    {isDm && (
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <button type="button" className="tv-icon-btn -mx-2" aria-label={`${t('More')}: ${campaign.name}`} data-testid="campaign-menu"><MoreHorizontal className="h-5 w-5" /></button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem onSelect={onInvite}><UserPlus className="mr-2 h-4 w-4" />{t('Invite players')}</DropdownMenuItem>
                                <DropdownMenuItem onSelect={onCopy}><Copy className="mr-2 h-4 w-4" />{t('Copy Campaign')}</DropdownMenuItem>
                                <DropdownMenuItem onSelect={onDelete}><Trash2 className="mr-2 h-4 w-4" />{t('Remove Campaign')}</DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    )}
                </div>
            </div>
            <Link href={href} className="tv-ring" aria-label={`${t('Open Campaign')}: ${campaign.name}`}>
                <svg viewBox={`${left} ${-MARGIN} ${width} ${height}`} aria-hidden="true">
                    {round ? round.stools.map(([x, y], i) => <Stool key={i} x={x} y={y} />) : <Stool x={700} y={180} />}
                    {seats.map((s, i) => <ellipse key={i} cx={n1(s.x)} cy={n1(s.y + 6)} rx={28 * s.scale} ry={25 * s.scale} fill="#3c1c0c" opacity=".28" />)}
                    {round ? (
                        <>
                            <circle cx="180" cy="190" r="99" fill="#3c1c0c" opacity=".35" /><circle cx="180" cy="180" r="98" fill="#6b3f22" /><circle cx="180" cy="180" r="91" fill="#c08550" />
                            <path d={ROUND_PLANKS} stroke="#8d5a34" strokeWidth="2" />
                        </>
                    ) : (
                        <>
                            <rect x="96" y="92" width="588" height="190" rx="22" fill="#3c1c0c" opacity=".35" /><rect x="96" y="82" width="588" height="196" rx="22" fill="#6b3f22" /><rect x="103" y="89" width="574" height="182" rx="16" fill="#c08550" />
                            <path d="M103,119 H677 M103,149 H677 M103,180 H677 M103,211 H677 M103,241 H677" stroke="#8d5a34" strokeWidth="2" />
                        </>
                    )}
                    {seats.map((s, i) => <g key={i} transform={at(s.x, s.y, s.angle + 90, s.scale)}>{i === 0 ? <DmScreen /> : <Sheet />}</g>)}
                    {round ? (
                        <>
                            {[-90 + round.step * 1.5, -90 - round.step * 1.5].map((angle, i) => <g key={i} transform={at(...polar(angle, 80), angle + 60)}><Mug /></g>)}
                            <TableMap image={image} x={180} y={181} width={106} height={66} rotate={[-3, 2, -2, 3][seed % 4]} players={players} />
                            <Dice seed={seed} points={[[160, 234], [183, 238], [204, 232], [150, 132]]} />
                            <g transform="translate(212,131)"><Candle /></g>
                        </>
                    ) : (
                        <>
                            <TableMap image={image} x={415} y={180} width={176} height={98} rotate={-1} players={players} />
                            <Dice seed={seed} points={[[230, 170], [252, 194], [270, 160], [216, 204], [556, 176], [580, 200], [536, 204], [598, 166]]} />
                            <g transform="translate(296,150)"><Candle /></g><g transform="translate(640,180)"><Candle /></g>
                            <g transform="translate(296,214) rotate(40)"><Mug /></g><g transform="translate(526,150) rotate(-30)"><Mug /></g><g transform="translate(650,226)"><Mug /></g>
                        </>
                    )}
                    {seats.map((s, i) => <g key={i} transform={at(s.x, s.y, s.angle + 90, s.scale)}><Person {...people[i].figure} /></g>)}
                </svg>
                {people.map((person, i) => {
                    const { x, y, angle, scale } = seats[i];
                    const [ux, uy] = [Math.cos(rad(angle)), Math.sin(rad(angle))];
                    const picture = person.characterImage || person.avatar;
                    return (
                        <Tooltip key={person.username}>
                            <TooltipTrigger asChild>
                                <span
                                    className="tv-who" data-dm={person.isDm}
                                    style={{
                                        left: `${n1(((x + PICTURE_OFFSET * ux * scale - left) / width) * 100)}%`, top: `${n1(((y + PICTURE_OFFSET * uy * scale + MARGIN) / height) * 100)}%`,
                                        ...(scale < 1 ? { width: `${n1(5.4 * scale)}%` } : {}),
                                    }}
                                >
                                    <Avatar className="h-full w-full">
                                        {picture && <AvatarImage src={thumbnailUrl(picture) || undefined} alt="" onError={handleImageError} />}
                                        <AvatarFallback className="text-white" style={{ background: person.figure.coat }}>{person.username.charAt(0).toUpperCase()}</AvatarFallback>
                                    </Avatar>
                                </span>
                            </TooltipTrigger>
                            <TooltipContent>{person.label}</TooltipContent>
                        </Tooltip>
                    );
                })}
            </Link>
        </article>
    );
}
