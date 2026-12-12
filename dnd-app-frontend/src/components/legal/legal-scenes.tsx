import type { ReactNode } from 'react';
import type { LegalSlug } from '@/lib/legal';

/**
 * Hintergrund der rechtlichen Seiten im Stil der Anmeldeseite („Lager im Morgenrot“, camp-scene): Himmel, Sonne, Berge,
 * Figuren in Violetttönen mit heller Lichtkante; Farbe tragen nur die eigentlichen Gegenstände (Dokument, Geldbeutel, Bücher, Brief).
 * viewBox 1440 × 900, Figuren im rechten Teil (links liegt der Text). Bewegung: Klassen `lg-…` in legal.css.
 */
const V = { base: '#6a4568', mid: '#5c3d5a', dark: '#3c2542', deep: '#2d1d3a', face: '#8a5f80', faceDark: '#7a5174', light: '#91627e' };
const INK = '#2d1d3a';

function Pine({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
    return (
        <g transform={`translate(${x},${y}) scale(${s})`} fill={V.base}>
            <path d="M0,4 V-24" stroke={V.base} strokeWidth="8" strokeLinecap="round" />
            <path d="M-29,-18 L0,-64 L29,-18 C12,-13 -12,-13 -29,-18Z" />
            <path d="M-23,-43 L0,-89 L23,-43 C9,-38 -9,-38 -23,-43Z" />
            <path d="M-18,-69 L0,-114 L18,-69 C7,-64 -7,-64 -18,-69Z" />
            <path d="M-12,-94 L0,-140 L12,-94 C5,-89 -5,-89 -12,-94Z" />
        </g>
    );
}

function Cloud({ x, y, s, o }: { x: number; y: number; s: number; o: number }) {
    return (
        <g transform={`translate(${x},${y}) scale(${s})`} fill="#ffc79a" opacity={o}>
            <rect x="-150" y="-9" width="300" height="18" rx="9" /><rect x="-90" y="-26" width="170" height="22" rx="11" /><rect x="-40" y="4" width="210" height="14" rx="7" />
        </g>
    );
}

/** Himmel im Morgenrot, Sonne hinter den Figuren, Berge, Bäume und Boden; `children` = Figuren in Einheiten der Szene. */
function Dawn({ label, children }: { label: string; children: ReactNode }) {
    return (
        <svg viewBox="0 0 1440 900" preserveAspectRatio="xMaxYMax slice" role="img" aria-label={label} className="lg-scene">
            <defs>
                <linearGradient id="lg-dawn" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#2f3f70" /><stop offset=".32" stopColor="#91608a" /><stop offset=".56" stopColor="#ec8d66" /><stop offset=".78" stopColor="#ffd594" />
                </linearGradient>
                <radialGradient id="lg-sun"><stop offset="0" stopColor="#fffae4" /><stop offset=".6" stopColor="#ffe6a8" /><stop offset="1" stopColor="#ffcf7d" /></radialGradient>
                <radialGradient id="lg-halo"><stop offset=".35" stopColor="#ffe4a8" stopOpacity=".7" /><stop offset="1" stopColor="#ffe0a0" stopOpacity="0" /></radialGradient>
                <radialGradient id="lg-flamelight"><stop offset="0" stopColor="#ffb04a" stopOpacity=".7" /><stop offset="1" stopColor="#ff8a3a" stopOpacity="0" /></radialGradient>
                {/* Helle Lichtkante um die Figuren wie im Lager */}
                <filter id="lg-rim" x="-10%" y="-10%" width="120%" height="120%">
                    <feMorphology in="SourceAlpha" operator="dilate" radius="2.2" result="grow" />
                    <feFlood floodColor="#ffd9a6" floodOpacity=".85" />
                    <feComposite in2="grow" operator="in" result="rim" />
                    <feMerge><feMergeNode in="rim" /><feMergeNode in="SourceGraphic" /></feMerge>
                </filter>
            </defs>
            <rect width="1440" height="900" fill="url(#lg-dawn)" />
            <circle cx="1080" cy="600" r="470" fill="url(#lg-halo)" />
            <circle cx="1080" cy="600" r="220" fill="url(#lg-sun)" />
            <g className="lg-clouds">
                <Cloud x={260} y={230} s={1} o={0.5} /><Cloud x={820} y={160} s={1.2} o={0.42} /><Cloud x={1210} y={300} s={1} o={0.45} />
            </g>
            <path d="M-60,1000 L-60,504 L70,407 L200,486 L330,438 L460,502 L590,391 L720,480 L850,433 L980,491 L1110,445 L1240,510 L1370,454 L1500,488 L1560,1000Z" fill="#c0707c" />
            <path d="M-60,1000 L-60,560 L35,498 L130,568 L225,554 L320,580 L415,514 L510,568 L605,504 L700,571 L795,503 L890,573 L985,500 L1080,562 L1175,539 L1270,567 L1365,512 L1460,575 L1560,1000Z" fill="#935a78" />
            {[60, 140, 520, 610, 1330, 1395].map((x, i) => <Pine key={x} x={x} y={700 + (i % 2) * 14} s={0.8 + (i % 3) * 0.12} />)}
            <path d="M-20,730 C300,700 640,720 900,712 C1120,705 1300,716 1460,708 V900 H-20Z" fill="#5c3d5a" />
            <path d="M-20,830 C360,812 760,826 1100,818 C1260,814 1380,820 1460,816 V900 H-20Z" fill="#4d3150" />
            {children}
        </svg>
    );
}

function Candle({ x, y }: { x: number; y: number }) {
    return (
        <g transform={`translate(${x},${y})`}>
            <circle r="50" cy="-14" fill="url(#lg-flamelight)" className="lg-glow" />
            <path d="M-14,38 h28 l4,6 h-36Z" fill={V.dark} />
            <rect x="-7" y="0" width="14" height="38" rx="3" fill="#f7e3ae" />
            <path d="M0,0 v-5" stroke={INK} strokeWidth="2" />
            <path className="lg-flame" d="M0,-24 C7,-15 6,-7 0,-5 C-6,-7 -7,-15 0,-24Z" fill="#ffb347" />
        </g>
    );
}

/** Impressum: Ein Schreiber sitzt im Freien am Schreibpult und setzt ein Dokument auf; Feder, Papier, Siegel und Kerze in Farbe. */
function ScribeScene({ label }: { label: string }) {
    return (
        <Dawn label={label}>
            <g transform="translate(800,162) scale(1.5)">
                <g filter="url(#lg-rim)">
                    {/* Zelt im Rücken */}
                    <path d="M-40,432 L40,300 L130,432Z" fill={V.mid} />
                    <path d="M40,300 L58,432 H36Z" fill={V.dark} />
                    {/* Stuhl */}
                    <rect x="62" y="344" width="96" height="12" rx="4" fill={V.dark} />
                    <path d="M72,356V432M148,356V432M64,350V250" stroke={V.dark} strokeWidth="10" strokeLinecap="round" />
                    {/* Schreiber */}
                    <path d="M84,348 C74,300 78,258 100,240 C118,228 146,232 156,250 C166,276 164,320 158,348Z" fill={V.base} />
                    <path d="M84,348 C74,300 78,258 100,240 L112,236 C96,262 94,310 100,348Z" fill="#000" opacity=".18" />
                    <path d="M112,348 L118,392 L180,392" fill="none" stroke={V.mid} strokeWidth="22" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M180,392 V428" stroke={V.mid} strokeWidth="18" strokeLinecap="round" />
                    <path d="M172,432 h24" stroke={V.deep} strokeWidth="10" strokeLinecap="round" />
                    <g className="lg-nod">
                        <path d="M124,236 v-12" stroke={V.face} strokeWidth="16" />
                        <circle cx="128" cy="200" r="27" fill={V.face} />
                        <path d="M100,196 C98,170 120,162 142,168 C156,172 160,184 156,190 C140,184 118,186 108,206Z" fill={V.dark} />
                        <circle cx="144" cy="202" r="3" fill={INK} />
                        <path d="M152,206 q6,3 2,8" fill="none" stroke={V.faceDark} strokeWidth="3" strokeLinecap="round" />
                        <path d="M110,214 C116,234 140,236 146,220" fill={V.mid} />
                    </g>
                    {/* Pult */}
                    <path d="M168,300 L362,290 L370,306 L174,318Z" fill={V.light} />
                    <path d="M174,318 L370,306 V316 L174,328Z" fill={V.mid} />
                    <path d="M188,326V432M352,314V432" stroke={V.mid} strokeWidth="12" strokeLinecap="round" />
                    <path d="M138,256 L170,290" stroke={V.base} strokeWidth="18" strokeLinecap="round" />
                    <g className="lg-write">
                        <path d="M170,290 L208,302" stroke={V.face} strokeWidth="12" strokeLinecap="round" />
                        <circle cx="212" cy="303" r="7" fill={V.face} />
                    </g>
                </g>
                {/* Farbig: Papierstapel mit Siegel, Tintenfass, Blatt, Feder, Kerze */}
                <path d="M296,292 l44,-3 3,8 -44,3Z" fill="#f7e3ae" />
                <path d="M298,286 l44,-3 3,8 -44,3Z" fill="#fff3cf" />
                <circle cx="330" cy="288" r="6" fill="#c8433a" />
                <path d="M264,296 c-2,-12 18,-12 16,0Z" fill="#26386b" />
                <rect x="266" y="284" width="12" height="6" rx="2" fill="#26386b" />
                <path d="M196,306 L254,302 L258,312 L200,316Z" fill="#fff3cf" />
                <path className="lg-ink" d="M204,310 L222,308.6" stroke={INK} strokeWidth="1.6" strokeLinecap="round" />
                <g className="lg-write">
                    <path d="M214,308 L238,256" stroke="#f0bd4e" strokeWidth="2.5" strokeLinecap="round" />
                    <path d="M238,256 C252,236 262,232 258,226 C246,232 232,244 226,270 Z" fill="#fff3cf" />
                    <path d="M230,266 L250,236" stroke="#f0bd4e" strokeWidth="1.5" />
                </g>
                <Candle x={352} y={248} />
            </g>
        </Dawn>
    );
}

/** Datenschutz: Ein Schurke schleicht sich von hinten an einen Händler und zieht ihm den Geldbeutel vom Gürtel; nur Beutel und Münzen in Farbe. */
function ThiefScene({ label }: { label: string }) {
    return (
        <Dawn label={label}>
            <g transform="translate(790,162) scale(1.5)">
                <g filter="url(#lg-rim)">
                    {/* Händler, schaut nach links, prostet */}
                    <path d="M96,430 V392 M140,430 V392" stroke={V.dark} strokeWidth="20" strokeLinecap="round" />
                    <path d="M86,432 h22 M130,432 h22" stroke={V.deep} strokeWidth="10" strokeLinecap="round" />
                    <path d="M70,398 C52,330 62,262 96,242 C124,228 160,236 176,262 C194,296 192,360 172,398Z" fill={V.base} />
                    <path d="M150,240 C176,258 194,300 186,360 L176,398 H156 C170,340 168,282 150,240Z" fill="#000" opacity=".16" />
                    <path d="M64,318 Q122,330 186,316" stroke={V.dark} strokeWidth="12" fill="none" />
                    <rect x="114" y="314" width="16" height="14" rx="2" fill={V.light} />
                    <g className="lg-nod">
                        <path d="M118,240 v-14" stroke={V.face} strokeWidth="18" />
                        <circle cx="114" cy="196" r="30" fill={V.face} />
                        <path d="M84,186 C86,160 136,154 148,182 L152,190 C128,178 104,178 84,186Z" fill={V.dark} />
                        <path d="M142,176 C160,152 178,156 172,166 C164,168 156,174 148,184Z" fill={V.light} />
                        <circle cx="98" cy="198" r="3" fill={INK} />
                        <path d="M86,204 q-8,4 -2,9" fill="none" stroke={V.faceDark} strokeWidth="3" strokeLinecap="round" />
                        <path d="M92,214 q8,6 16,0" fill="none" stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
                        <path d="M96,220 C100,236 128,240 138,222 C130,228 106,228 96,220Z" fill={V.mid} />
                    </g>
                    <g className="lg-cheers">
                        <path d="M84,262 L56,290 L44,256" fill="none" stroke={V.base} strokeWidth="18" strokeLinecap="round" strokeLinejoin="round" />
                        <circle cx="44" cy="250" r="9" fill={V.face} />
                        <path d="M30,248 L32,214 H58 L60,248Z" fill={V.mid} />
                        <path d="M58,222 h7 q6,0 6,7 v4 q0,7 -6,7 h-6" fill="none" stroke={V.mid} strokeWidth="4" />
                        <path d="M28,216 q0,-10 9,-9 q6,-9 14,-1 q11,-3 10,9 q-6,6 -16,2 q-8,4 -17,-1Z" fill={V.light} />
                    </g>
                    {/* Schurke, geduckt, Kapuze */}
                    <path d="M262,428 L250,380 L222,404 L228,430" fill="none" stroke={V.deep} strokeWidth="20" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M318,430 L330,388" stroke={V.deep} strokeWidth="20" strokeLinecap="round" />
                    <path d="M216,432 h22 M310,432 h22" stroke={V.deep} strokeWidth="10" strokeLinecap="round" />
                    <path d="M238,392 C230,334 248,288 284,272 C318,262 350,290 352,336 C354,368 342,392 330,400Z" fill={V.dark} />
                    <path d="M330,290 C352,312 356,360 330,400 L312,396 C334,360 336,320 318,284Z" fill="#000" opacity=".22" />
                    <path d="M246,350 C266,358 300,356 340,344" stroke={V.deep} strokeWidth="8" fill="none" />
                    <path d="M314,352 l30,-6" stroke={V.light} strokeWidth="5" strokeLinecap="round" />
                    <g className="lg-sneak">
                        <path d="M286,274 C268,268 252,250 254,228 C256,206 274,194 294,196 C316,198 330,216 326,240 C322,262 306,276 286,274Z" fill={V.dark} />
                        <path d="M262,232 C264,214 280,206 296,210 C312,214 318,232 312,246 C300,258 274,256 262,232Z" fill="#1f1230" />
                        <circle cx="276" cy="234" r="3" fill={V.light} />
                        <circle cx="292" cy="236" r="3" fill={V.light} />
                        <path d="M300,198 C320,186 340,196 336,214 C330,206 318,200 300,198Z" fill={V.deep} />
                    </g>
                    <path d="M300,300 L284,262" stroke={V.dark} strokeWidth="14" strokeLinecap="round" />
                    <circle cx="282" cy="256" r="6" fill={V.faceDark} />
                    <path d="M282,252 v-12" stroke={V.faceDark} strokeWidth="4" strokeLinecap="round" />
                </g>
                {/* Farbig: Geldbeutel und Münze */}
                <g className="lg-pouch">
                    <path d="M182,322 v8" stroke="#7a4a2b" strokeWidth="3" />
                    <path d="M172,334 C166,350 170,362 184,362 C198,362 202,350 194,334 Q184,328 172,334Z" fill="#a8672e" />
                    <path d="M172,336 Q184,330 194,336" fill="none" stroke="#f0bd4e" strokeWidth="3" />
                    <circle cx="183" cy="349" r="4" fill="#f0bd4e" />
                </g>
                <circle className="lg-coin" cx="186" cy="364" r="5" fill="#ffd36b" stroke="#c8902a" strokeWidth="1.5" />
                <g className="lg-reach" filter="url(#lg-rim)">
                    <path d="M262,300 L226,320 L194,334" fill="none" stroke={V.dark} strokeWidth="16" strokeLinecap="round" strokeLinejoin="round" />
                    <circle cx="190" cy="336" r="8" fill={V.faceDark} />
                </g>
            </g>
        </Dawn>
    );
}

/** Lizenzen: Ein Bücherkarren mit Regal, Pult und Schriftrollen, oben eine zwinkernde Eule; Bücher und Rollen in Farbe. */
function LibraryScene({ label }: { label: string }) {
    const books = [
        ['#7a5fb0', 16, 58], ['#3d7a5c', 14, 64], ['#a8455a', 18, 54], ['#d9a441', 12, 60], ['#4a6fa5', 16, 66], ['#c8703a', 14, 56], ['#7a5fb0', 12, 62],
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
        <Dawn label={label}>
            <g transform="translate(830,162) scale(1.5)">
                <g filter="url(#lg-rim)">
                    {/* Regal auf Rädern */}
                    <rect x="30" y="70" width="150" height="350" rx="4" fill={V.base} />
                    <rect x="38" y="78" width="134" height="334" fill={V.deep} />
                    {[150, 250, 350].map(y => <rect key={y} x="38" y={y} width="134" height="8" fill={V.mid} />)}
                    <path d="M22,70 L105,34 L188,70Z" fill={V.dark} />
                    <circle cx="56" cy="424" r="16" fill={V.dark} /><circle cx="154" cy="424" r="16" fill={V.dark} />
                    <circle cx="56" cy="424" r="5" fill={V.light} /><circle cx="154" cy="424" r="5" fill={V.light} />
                    {/* Eule auf dem Dach */}
                    <g transform="translate(105,36)">
                        <path d="M-18,4 C-22,-22 -12,-40 0,-40 C12,-40 22,-22 18,4Z" fill={V.base} />
                        <path d="M-10,-2 C-12,-16 -6,-24 0,-24 C6,-24 12,-16 10,-2Z" fill={V.light} />
                        <path d="M-14,-38 l4,10 M14,-38 l-4,10" stroke={V.dark} strokeWidth="4" strokeLinecap="round" />
                        <circle cx="-7" cy="-28" r="7" fill="#f7e3ae" /><circle cx="7" cy="-28" r="7" fill="#f7e3ae" />
                        <circle cx="-7" cy="-28" r="3.5" fill={INK} /><circle cx="7" cy="-28" r="3.5" fill={INK} />
                        <g className="lg-blink"><rect x="-14" y="-35" width="28" height="14" fill={V.base} /></g>
                        <path d="M-3,-22 l3,5 3,-5Z" fill={V.light} />
                    </g>
                    {/* Pult und Korb */}
                    <path d="M268,432 L276,312 H300 L308,432Z" fill={V.mid} />
                    <path d="M244,432 h88" stroke={V.dark} strokeWidth="10" strokeLinecap="round" />
                    <path d="M212,312 L360,294 L366,312 L220,332Z" fill={V.light} />
                    <path d="M196,432 l-6,-48 h66 l-6,48Z" fill={V.base} />
                    <path d="M192,396 h62 M194,412 h58" stroke={V.dark} strokeWidth="3" />
                </g>
                {/* Farbig: Bücher, aufgeschlagener Foliant, Lesezeichen, Schriftrollen, Kerze */}
                {shelf(150, 0)}{shelf(250, 3)}{shelf(350, 5)}
                <path d="M226,312 C252,296 274,298 290,306 L290,316 C274,308 252,306 230,322Z" fill="#fff3cf" />
                <path d="M290,306 C306,294 330,290 352,296 L356,306 C334,300 308,304 290,316Z" fill="#f7e3ae" />
                <path d="M238,312 C252,304 268,304 282,308 M240,318 C254,310 268,310 282,314 M298,304 C312,298 328,296 344,298 M298,310 C312,304 328,302 346,304" stroke="#c9a56c" strokeWidth="2" fill="none" />
                <path className="lg-bookmark" d="M318,300 v30 l-4,-5 -4,5 v-30" fill="#c8433a" />
                {[[206, 340, -14], [222, 334, 4], [238, 342, 16]].map(([x, y, r]) => (
                    <g key={x} transform={`rotate(${r} ${x} ${y + 30})`}>
                        <rect x={x - 7} y={y} width="14" height="52" rx="6" fill="#fff3cf" />
                        <rect x={x - 8} y={y + 20} width="16" height="5" fill="#c8433a" />
                    </g>
                ))}
                <Candle x={340} y={238} />
            </g>
        </Dawn>
    );
}

/** Kontakt: Ein Rabe bringt einen gesiegelten Brief, eine Botin streckt die Hand danach aus; nur Brief und Tasche in Farbe. */
function RavenScene({ label }: { label: string }) {
    return (
        <Dawn label={label}>
            <g transform="translate(860,162) scale(1.5)">
                <g filter="url(#lg-rim)">
                    {/* Wegweiser */}
                    <path d="M40,432 V250" stroke={V.dark} strokeWidth="12" strokeLinecap="round" />
                    <path d="M40,270 h70 l14,12 -14,12 h-70Z" fill={V.mid} />
                    <path d="M40,316 h-62 l-12,11 12,11 h62Z" fill={V.mid} />
                    {/* Botin mit Umhang, Arm nach oben */}
                    <path d="M216,430 V388 M250,430 V388" stroke={V.dark} strokeWidth="18" strokeLinecap="round" />
                    <path d="M206,432 h22 M240,432 h22" stroke={V.deep} strokeWidth="10" strokeLinecap="round" />
                    <path d="M188,400 C176,330 190,274 222,258 C246,248 274,262 282,290 C292,330 290,370 280,400Z" fill={V.base} />
                    <path d="M188,400 C176,330 190,274 222,258 L232,256 C204,290 202,350 208,400Z" fill="#000" opacity=".18" />
                    <path d="M196,334 Q236,342 284,330" stroke={V.dark} strokeWidth="10" fill="none" />
                    <g className="lg-nod">
                        <path d="M238,256 v-12" stroke={V.face} strokeWidth="16" />
                        <circle cx="240" cy="220" r="26" fill={V.face} />
                        <path d="M212,226 C204,190 236,176 260,190 C272,198 274,214 268,222 C262,206 240,200 226,210 C222,226 224,248 214,256 C208,248 210,236 212,226Z" fill={V.dark} />
                        <circle cx="232" cy="218" r="3" fill={INK} />
                        <path d="M226,232 q6,4 12,0" fill="none" stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
                    </g>
                    <g className="lg-wave">
                        <path d="M214,276 L190,232 L176,192" fill="none" stroke={V.base} strokeWidth="16" strokeLinecap="round" strokeLinejoin="round" />
                        <circle cx="174" cy="186" r="9" fill={V.face} />
                    </g>
                    <path d="M270,280 L284,330 L268,352" fill="none" stroke={V.base} strokeWidth="16" strokeLinecap="round" strokeLinejoin="round" />
                </g>
                {/* Farbig: Umhängetasche mit Briefen */}
                <path d="M252,262 L290,356" stroke="#7a4a2b" strokeWidth="5" />
                <path d="M270,350 h44 v34 q0,8 -8,8 h-28 q-8,0 -8,-8Z" fill="#a8672e" />
                <path d="M276,344 h18 v14 h-18Z" fill="#fff3cf" transform="rotate(-8 285 351)" />
                <path d="M292,342 h16 v14 h-16Z" fill="#f7e3ae" transform="rotate(10 300 349)" />
                <path d="M270,350 h44 l-6,14 h-32Z" fill="#8a5424" />
            </g>
            {/* Rabe mit Brief, fliegt über die Szene */}
            <g className="lg-fly">
                <g transform="translate(1000,300) scale(1.5)">
                    <g filter="url(#lg-rim)">
                        <path d="M-30,6 C-10,-6 16,-6 30,4 C20,14 -14,16 -30,6Z" fill={V.deep} />
                        <circle cx="30" cy="0" r="10" fill={V.deep} />
                        <path d="M38,-2 l14,4 -14,4Z" fill={V.light} />
                        <path d="M-30,6 l-16,-8 4,12 -6,8Z" fill={V.deep} />
                        <path className="lg-wing" d="M-6,0 C-10,-34 10,-48 26,-44 C14,-30 12,-14 10,0Z" fill={V.dark} />
                    </g>
                    <g transform="translate(44,8) rotate(14)">
                        <rect x="0" y="0" width="30" height="20" rx="2" fill="#fff3cf" />
                        <path d="M0,0 L15,11 L30,0" fill="none" stroke="#c9a56c" strokeWidth="2" />
                        <circle cx="15" cy="12" r="4.5" fill="#c8433a" />
                    </g>
                </g>
            </g>
        </Dawn>
    );
}

export function LegalScene({ slug, label }: { slug: LegalSlug; label: string }) {
    if (slug === 'imprint') return <ScribeScene label={label} />;
    if (slug === 'privacy') return <ThiefScene label={label} />;
    if (slug === 'licenses') return <LibraryScene label={label} />;
    return <RavenScene label={label} />;
}
