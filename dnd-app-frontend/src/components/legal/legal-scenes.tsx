import type { ReactNode } from 'react';
import type { LegalSlug } from '@/lib/legal';

/**
 * Gezeichnete Szenen rechts neben den rechtlichen Seiten, flacher Stil wie die Taverne auf der Startseite.
 * Wand und Holz kommen aus den `--tv-…`-Variablen (hell/dunkel), Figuren haben feste Farben. Bewegung: Klassen `lg-…` in tavern.css.
 */
const SKIN = '#f1c18f';
const SKIN_DARK = '#bd8262';
const INK = '#2f1a12';

function Room({ children, label }: { children: ReactNode; label: string }) {
    return (
        <svg viewBox="0 0 400 480" role="img" aria-label={label} className="lg-scene">
            <clipPath id="lg-room"><rect width="400" height="480" rx="18" /></clipPath>
            <g clipPath="url(#lg-room)">
            <rect width="400" height="480" fill="var(--tv-wall)" />
            <rect y="330" width="400" height="150" fill="var(--tv-panel)" />
            <path d="M40,338V480M120,338V480M200,338V480M280,338V480M360,338V480" stroke="var(--tv-panel-line)" strokeWidth="3" />
            <rect y="324" width="400" height="10" fill="var(--tv-beam)" />
            <rect y="0" width="400" height="12" fill="var(--tv-beam)" />
            <rect y="436" width="400" height="44" fill="var(--tv-plank-2)" />
            <path d="M0,436H400M90,436V480M230,436V480M330,436V480" stroke="var(--tv-joint)" strokeWidth="3" />
            {children}
            </g>
        </svg>
    );
}

function Candle({ x, y }: { x: number; y: number }) {
    return (
        <g transform={`translate(${x},${y})`}>
            <circle r="46" cy="-12" fill="#ffd98c" opacity=".28" className="lg-glow" />
            <path d="M-14,38 h28 l4,6 h-36Z" fill="#7a4a2b" />
            <rect x="-7" y="0" width="14" height="38" rx="3" fill="#f6e9cc" />
            <path d="M0,0 v-5" stroke={INK} strokeWidth="2" />
            <path className="lg-flame" d="M0,-24 C7,-15 6,-7 0,-5 C-6,-7 -7,-15 0,-24Z" fill="#ffb648" />
        </g>
    );
}

/** Impressum: Schreiber am Pult, die Feder kratzt übers Papier, an der Wand eine gesiegelte Urkunde. */
function ScribeScene({ label }: { label: string }) {
    return (
        <Room label={label}>
            {/* Urkunde an der Wand */}
            <rect x="218" y="70" width="120" height="100" rx="4" fill="var(--tv-frame)" />
            <rect x="226" y="78" width="104" height="84" fill="#fff6df" />
            <path d="M240,96H316M240,108H316M240,120H300M240,132H310" stroke="#b99a6c" strokeWidth="3" />
            <circle cx="306" cy="148" r="10" fill="#9c3429" />
            <path d="M300,156l-4,14 8,-5 2,8 3,-13" fill="#9c3429" />
            {/* Stuhl */}
            <rect x="62" y="344" width="96" height="12" rx="4" fill="var(--tv-shelf-2)" />
            <path d="M72,356V432M148,356V432" stroke="var(--tv-shelf-1)" strokeWidth="10" strokeLinecap="round" />
            <path d="M64,350V250" stroke="var(--tv-shelf-1)" strokeWidth="10" strokeLinecap="round" />
            {/* Schreiber */}
            <path d="M84,348 C74,300 78,258 100,240 C118,228 146,232 156,250 C166,276 164,320 158,348Z" fill="#4a6fa5" />
            <path d="M84,348 C74,300 78,258 100,240 L112,236 C96,262 94,310 100,348Z" fill="#000" opacity=".18" />
            <path d="M112,348 L118,392 L180,392" fill="none" stroke="#3b5a88" strokeWidth="22" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M180,392 V428" stroke="#3b5a88" strokeWidth="18" strokeLinecap="round" />
            <path d="M172,432 h24" stroke={INK} strokeWidth="10" strokeLinecap="round" />
            <g className="lg-nod">
                <path d="M124,236 v-12" stroke={SKIN} strokeWidth="16" />
                <circle cx="128" cy="200" r="27" fill={SKIN} />
                <path d="M100,196 C98,170 120,162 142,168 C156,172 160,184 156,190 C140,184 118,186 108,206Z" fill="#6b4a2b" />
                <circle cx="144" cy="202" r="3" fill={INK} />
                <path d="M152,206 q6,3 2,8" fill="none" stroke={SKIN_DARK} strokeWidth="3" strokeLinecap="round" />
                <path d="M110,214 C116,234 140,236 146,220" fill="#8a6a4a" />
                <path d="M136,190 h14" stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
            </g>
            {/* Pult */}
            <path d="M168,300 L362,290 L370,306 L174,318Z" fill="var(--tv-counter)" />
            <path d="M174,318 L370,306 V316 L174,328Z" fill="var(--tv-counter-line)" />
            <path d="M188,326V432M352,314V432" stroke="var(--tv-counter-line)" strokeWidth="12" strokeLinecap="round" />
            {/* Papierstapel mit Siegel, Tintenfass, Kerze */}
            <path d="M296,292 l44,-3 3,8 -44,3Z" fill="#f1dfba" />
            <path d="M298,286 l44,-3 3,8 -44,3Z" fill="#fff6df" />
            <circle cx="330" cy="288" r="6" fill="#9c3429" />
            <path d="M264,296 c-2,-12 18,-12 16,0Z" fill="#1f2a44" />
            <rect x="266" y="284" width="12" height="6" rx="2" fill="#1f2a44" />
            {/* Blatt, auf dem geschrieben wird */}
            <path d="M196,306 L254,302 L258,312 L200,316Z" fill="#fff6df" />
            <path className="lg-ink" d="M204,310 L222,308.6" stroke={INK} strokeWidth="1.6" strokeLinecap="round" />
            {/* Arm mit Feder */}
            <path d="M138,256 L170,290" stroke="#4a6fa5" strokeWidth="18" strokeLinecap="round" />
            <g className="lg-write">
                <path d="M170,290 L208,302" stroke={SKIN} strokeWidth="12" strokeLinecap="round" />
                <circle cx="212" cy="303" r="7" fill={SKIN} />
                <path d="M214,308 L238,256" stroke="#7a4a2b" strokeWidth="2.5" strokeLinecap="round" />
                <path d="M238,256 C252,236 262,232 258,226 C246,232 232,244 226,270 Z" fill="#f3ead8" />
                <path d="M230,266 L250,236" stroke="#d8c8a8" strokeWidth="1.5" />
            </g>
            <Candle x={352} y={248} />
        </Room>
    );
}

/** Datenschutz: Ein Schurke schleicht sich von hinten an einen Händler und zieht ihm den Geldbeutel vom Gürtel. */
function ThiefScene({ label }: { label: string }) {
    return (
        <Room label={label}>
            {/* Steckbrief an der Wand */}
            <rect x="268" y="52" width="86" height="104" rx="3" fill="#fff6df" transform="rotate(4 311 104)" />
            <g transform="rotate(4 311 104)">
                <circle cx="311" cy="58" r="5" fill="#9c3429" />
                <path d="M282,74H340" stroke="#9c3429" strokeWidth="5" />
                <circle cx="311" cy="104" r="20" fill="#3b2c5c" />
                <path d="M297,104 h28" stroke="#fff3dc" strokeWidth="3" />
                <circle cx="304" cy="104" r="2.5" fill="#ffd98c" /><circle cx="318" cy="104" r="2.5" fill="#ffd98c" />
                <path d="M286,136H336M292,146H330" stroke="#b99a6c" strokeWidth="3" />
            </g>
            {/* Händler, schaut nach links, prostet */}
            <path d="M96,430 V392 M140,430 V392" stroke="#5a3a28" strokeWidth="20" strokeLinecap="round" />
            <path d="M86,432 h22 M130,432 h22" stroke={INK} strokeWidth="10" strokeLinecap="round" />
            <path d="M70,398 C52,330 62,262 96,242 C124,228 160,236 176,262 C194,296 192,360 172,398Z" fill="#a8455a" />
            <path d="M150,240 C176,258 194,300 186,360 L176,398 H156 C170,340 168,282 150,240Z" fill="#000" opacity=".16" />
            <path d="M64,318 Q122,330 186,316" stroke="#5a3a28" strokeWidth="12" fill="none" />
            <rect x="114" y="314" width="16" height="14" rx="2" fill="#d9a441" />
            <g className="lg-nod">
                <path d="M118,240 v-14" stroke={SKIN} strokeWidth="18" />
                <circle cx="114" cy="196" r="30" fill={SKIN} />
                <path d="M84,186 C86,160 136,154 148,182 L152,190 C128,178 104,178 84,186Z" fill="#3d7a5c" />
                <path d="M142,176 C160,152 178,156 172,166 C164,168 156,174 148,184Z" fill="#d9a441" />
                <circle cx="98" cy="198" r="3" fill={INK} />
                <path d="M86,204 q-8,4 -2,9" fill="none" stroke={SKIN_DARK} strokeWidth="3" strokeLinecap="round" />
                <path d="M92,214 q8,6 16,0" fill="none" stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
                <path d="M96,220 C100,236 128,240 138,222 C130,228 106,228 96,220Z" fill="#8a5a3a" />
            </g>
            <g className="lg-cheers">
                <path d="M84,262 L56,290 L44,256" fill="none" stroke="#a8455a" strokeWidth="18" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="44" cy="250" r="9" fill={SKIN} />
                <path d="M30,248 L32,214 H58 L60,248Z" fill="#c98f5c" />
                <path d="M58,222 h7 q6,0 6,7 v4 q0,7 -6,7 h-6" fill="none" stroke="#c98f5c" strokeWidth="4" />
                <path d="M28,216 q0,-10 9,-9 q6,-9 14,-1 q11,-3 10,9 q-6,6 -16,2 q-8,4 -17,-1Z" fill="#fff6df" />
            </g>
            {/* Geldbeutel am Gürtel */}
            <g className="lg-pouch">
                <path d="M182,322 v8" stroke="#5a3a28" strokeWidth="3" />
                <path d="M172,334 C166,350 170,362 184,362 C198,362 202,350 194,334 Q184,328 172,334Z" fill="#8a5a2a" />
                <path d="M172,336 Q184,330 194,336" fill="none" stroke="#d9a441" strokeWidth="3" />
                <circle cx="183" cy="349" r="4" fill="#d9a441" />
            </g>
            <circle className="lg-coin" cx="186" cy="364" r="5" fill="#f0c24a" stroke="#b88a1e" strokeWidth="1.5" />
            {/* Schurke, geduckt, Kapuze */}
            <path d="M262,428 L250,380 L222,404 L228,430" fill="none" stroke="#2a2040" strokeWidth="20" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M318,430 L330,388" stroke="#2a2040" strokeWidth="20" strokeLinecap="round" />
            <path d="M216,432 h22 M310,432 h22" stroke={INK} strokeWidth="10" strokeLinecap="round" />
            <path d="M238,392 C230,334 248,288 284,272 C318,262 350,290 352,336 C354,368 342,392 330,400Z" fill="#3b2c5c" />
            <path d="M330,290 C352,312 356,360 330,400 L312,396 C334,360 336,320 318,284Z" fill="#000" opacity=".22" />
            <path d="M246,350 C266,358 300,356 340,344" stroke="#24183a" strokeWidth="8" fill="none" />
            <path d="M314,352 l30,-6" stroke="#c9c9d6" strokeWidth="5" strokeLinecap="round" />
            <path d="M310,350 l6,8" stroke="#5a3a28" strokeWidth="6" strokeLinecap="round" />
            <g className="lg-sneak">
                <path d="M286,274 C268,268 252,250 254,228 C256,206 274,194 294,196 C316,198 330,216 326,240 C322,262 306,276 286,274Z" fill="#3b2c5c" />
                <path d="M262,232 C264,214 280,206 296,210 C312,214 318,232 312,246 C300,258 274,256 262,232Z" fill="#1a1226" />
                <circle cx="276" cy="234" r="3" fill="#ffd98c" />
                <circle cx="292" cy="236" r="3" fill="#ffd98c" />
                <path d="M300,198 C320,186 340,196 336,214 C330,206 318,200 300,198Z" fill="#2a2040" />
            </g>
            <g className="lg-reach">
                <path d="M262,300 L226,320 L194,334" fill="none" stroke="#3b2c5c" strokeWidth="16" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="190" cy="336" r="8" fill={SKIN_DARK} />
            </g>
            {/* zweite Hand: pssst */}
            <path d="M300,300 L284,262" stroke="#3b2c5c" strokeWidth="14" strokeLinecap="round" />
            <circle cx="282" cy="256" r="6" fill={SKIN_DARK} />
            <path d="M282,252 v-12" stroke={SKIN_DARK} strokeWidth="4" strokeLinecap="round" />
        </Room>
    );
}

/** Lizenzen: Bücherregal, Pult mit aufgeschlagenem Folianten, Schriftrollen und eine Eule, die zwinkert. */
function LibraryScene({ label }: { label: string }) {
    const books = [
        ['#7a5fb0', 16, 58], ['#3d7a5c', 14, 64], ['#a8455a', 18, 54], ['#d9a441', 12, 60], ['#4a6fa5', 16, 66], ['#6b3f22', 14, 56], ['#7a5fb0', 12, 62],
    ] as const;
    const shelf = (y: number, offset: number) => {
        let x = 44;
        return books.map((_, i) => {
            const [color, w, h] = books[(i + offset) % books.length];
            const node = <rect key={`${y}-${i}`} x={x} y={y - h} width={w} height={h} rx="2" fill={color} />;
            x += w + 3;
            return node;
        });
    };
    return (
        <Room label={label}>
            {/* Regal */}
            <rect x="30" y="60" width="150" height="372" rx="4" fill="var(--tv-shelf-1)" />
            <rect x="38" y="68" width="134" height="356" fill="var(--tv-niche)" />
            {[150, 250, 350].map(y => <rect key={y} x="38" y={y} width="134" height="8" fill="var(--tv-shelf-2)" />)}
            {shelf(150, 0)}{shelf(250, 3)}{shelf(350, 5)}
            <path d="M150,424 l14,-40 10,4 -12,36Z" fill="#a8455a" />
            {/* Eule oben auf dem Regal */}
            <g transform="translate(140,56)">
                <path d="M-18,4 C-22,-22 -12,-40 0,-40 C12,-40 22,-22 18,4Z" fill="#8a6a4a" />
                <path d="M-10,-2 C-12,-16 -6,-24 0,-24 C6,-24 12,-16 10,-2Z" fill="#d9c2a0" />
                <path d="M-14,-38 l4,10 M14,-38 l-4,10" stroke="#6b4a2b" strokeWidth="4" strokeLinecap="round" />
                <circle cx="-7" cy="-28" r="7" fill="#fff3dc" /><circle cx="7" cy="-28" r="7" fill="#fff3dc" />
                <circle cx="-7" cy="-28" r="3.5" fill={INK} /><circle cx="7" cy="-28" r="3.5" fill={INK} />
                <g className="lg-blink"><rect x="-14" y="-35" width="28" height="14" fill="#8a6a4a" /></g>
                <path d="M-3,-22 l3,5 3,-5Z" fill="#d9a441" />
                <path d="M-8,4 v4 M8,4 v4" stroke="#d9a441" strokeWidth="3" strokeLinecap="round" />
            </g>
            {/* Pult mit Folianten */}
            <path d="M268,432 L276,312 H300 L308,432Z" fill="var(--tv-counter-line)" />
            <path d="M244,432 h88" stroke="var(--tv-shelf-1)" strokeWidth="10" strokeLinecap="round" />
            <path d="M212,312 L360,294 L366,312 L220,332Z" fill="var(--tv-counter)" />
            <path d="M226,312 C252,296 274,298 290,306 L290,316 C274,308 252,306 230,322Z" fill="#fff6df" />
            <path d="M290,306 C306,294 330,290 352,296 L356,306 C334,300 308,304 290,316Z" fill="#f1dfba" />
            <path d="M238,312 C252,304 268,304 282,308 M240,318 C254,310 268,310 282,314 M298,304 C312,298 328,296 344,298 M298,310 C312,304 328,302 346,304" stroke="#b99a6c" strokeWidth="2" fill="none" />
            <path className="lg-bookmark" d="M318,300 v30 l-4,-5 -4,5 v-30" fill="#9c3429" />
            {/* Schriftrollen im Korb */}
            <path d="M196,432 l-6,-48 h66 l-6,48Z" fill="#a56c40" />
            <path d="M192,396 h62 M194,412 h58" stroke="#8d5832" strokeWidth="3" />
            {[[206, 340, -14], [222, 334, 4], [238, 342, 16]].map(([x, y, r]) => (
                <g key={x} transform={`rotate(${r} ${x} ${y + 30})`}>
                    <rect x={x - 7} y={y} width="14" height="52" rx="6" fill="#fff6df" />
                    <rect x={x - 8} y={y + 20} width="16" height="5" fill="#9c3429" />
                </g>
            ))}
            <Candle x={340} y={238} />
            {/* CC-Plakette an der Wand */}
            <circle cx="290" cy="110" r="34" fill="var(--tv-frame)" />
            <circle cx="290" cy="110" r="27" fill="#fff6df" />
            <text x="290" y="120" textAnchor="middle" fontSize="26" fontWeight="700" fill={INK} fontFamily="'PT Serif', serif">cc</text>
        </Room>
    );
}

/** Kontakt: Ein Rabe fliegt mit einem gesiegelten Brief am Fenster vorbei, darunter das Brieffach. */
function RavenScene({ label }: { label: string }) {
    return (
        <Room label={label}>
            <defs>
                <linearGradient id="lg-sky" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#5a4a8a" /><stop offset=".6" stopColor="#c8708a" /><stop offset="1" stopColor="#f5a873" />
                </linearGradient>
                <clipPath id="lg-window"><path d="M70,300 V120 Q200,20 330,120 V300Z" /></clipPath>
            </defs>
            <path d="M56,312 V114 Q200,0 344,114 V312Z" fill="var(--tv-frame)" />
            <g clipPath="url(#lg-window)">
                <rect x="60" y="20" width="280" height="290" fill="url(#lg-sky)" />
                <circle cx="268" cy="150" r="30" fill="#ffd98c" />
                <path d="M60,250 L130,200 L190,246 L250,206 L340,256 V310 H60Z" fill="#6a3f78" />
                <path d="M100,310 l22,-58 22,58Z M250,310 l20,-52 20,52Z" fill="#3b2c5c" />
                <g className="lg-fly">
                    <g transform="translate(150,140)">
                        <path d="M-30,6 C-10,-6 16,-6 30,4 C20,14 -14,16 -30,6Z" fill="#2a2238" />
                        <circle cx="30" cy="0" r="10" fill="#2a2238" />
                        <path d="M38,-2 l14,4 -14,4Z" fill="#d9a441" />
                        <circle cx="33" cy="-3" r="2" fill="#ffd98c" />
                        <path d="M-30,6 l-16,-8 4,12 -6,8Z" fill="#2a2238" />
                        <path className="lg-wing" d="M-6,0 C-10,-34 10,-48 26,-44 C14,-30 12,-14 10,0Z" fill="#3b3150" />
                        <g transform="translate(44,8) rotate(14)">
                            <rect x="0" y="0" width="30" height="20" rx="2" fill="#fff6df" />
                            <path d="M0,0 L15,11 L30,0" fill="none" stroke="#b99a6c" strokeWidth="2" />
                            <circle cx="15" cy="12" r="4.5" fill="#9c3429" />
                        </g>
                    </g>
                </g>
            </g>
            <path d="M200,60 V300 M70,190 H330" stroke="var(--tv-frame)" strokeWidth="8" />
            <rect x="44" y="300" width="312" height="16" rx="3" fill="var(--tv-counter)" />
            {/* Brieffach */}
            <rect x="110" y="352" width="180" height="76" rx="4" fill="var(--tv-shelf-1)" />
            {[0, 1, 2].map(i => <rect key={i} x={120 + i * 56} y="362" width="48" height="58" fill="var(--tv-niche)" />)}
            <path d="M126,370 l36,-4 2,30 -36,4Z" fill="#fff6df" />
            <circle cx="146" cy="384" r="4" fill="#9c3429" />
            <path d="M184,372 l34,2 -2,26 -34,-2Z" fill="#f1dfba" />
            <path d="M240,366 l36,0 0,24 -36,0Z" fill="#fff6df" />
            <path d="M240,366 L258,378 L276,366" fill="none" stroke="#b99a6c" strokeWidth="2" />
            <path d="M100,432 h200" stroke="var(--tv-shelf-1)" strokeWidth="8" />
            <Candle x={326} y={258} />
        </Room>
    );
}

export function LegalScene({ slug, label }: { slug: LegalSlug; label: string }) {
    if (slug === 'imprint') return <ScribeScene label={label} />;
    if (slug === 'privacy') return <ThiefScene label={label} />;
    if (slug === 'licenses') return <LibraryScene label={label} />;
    return <RavenScene label={label} />;
}
