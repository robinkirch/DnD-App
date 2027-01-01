// Beistelltische + Bücher + Dokumente für den Kartentisch (public/table/side-*.svg, book-*.svg, doc-*.svg).
// Als SVG statt WebP: der Browser zeichnet sie bei jeder Zoomstufe scharf (WebP wurde beim Herauszoomen unscharf).
// Ausführen: node docs/intern/kartentisch/beistelltisch/build.cjs (im Frontend-Ordner)
const path = require('path');
const fs = require('fs');
const FRONT = path.resolve(__dirname, '../../../..');
const OUT = path.join(FRONT, 'public/table');
const SCALE = 1;

const iconPath = key => {
    const svg = fs.readFileSync(path.join(FRONT, 'public/map-icons', key + '.svg'), 'utf8');
    return [...svg.matchAll(/<path[^>]*d="([^"]+)"/g)].map(m => m[1]).join(' ');
};

// ---------------------------------------------------------------- Beistelltisch (240 × 240 Einheiten)
function sideTable(dark) {
    const wood = dark ? ['#8a5a36', '#6a4128'] : ['#d39a5c', '#a96c3b'];
    const plank = dark ? '#4a2c18' : '#8a5530';
    const rim = dark ? '#3e2414' : '#7a4a26';
    const planks = [56, 88, 120, 152, 184].map(x => `<line x1="${x}" y1="0" x2="${x}" y2="240" stroke="${plank}" stroke-width="2" opacity=".55"/>`).join('');
    const grain = [[40, 70], [72, 150], [104, 60], [136, 170], [168, 90], [200, 140]].map(([x, y]) =>
        `<path d="M${x - 9} ${y} q6 -10 12 0 t12 0" fill="none" stroke="${plank}" stroke-width="1.2" opacity=".45"/>`).join('');
    const nails = [0, 60, 120, 180, 240, 300].map(a => {
        const r = (a * Math.PI) / 180;
        return `<circle cx="${120 + 92 * Math.cos(r)}" cy="${120 + 92 * Math.sin(r)}" r="3" fill="#e2b45c" stroke="#5a3412" stroke-width="1"/>`;
    }).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${240 * SCALE}" height="${240 * SCALE}" viewBox="0 0 240 240">
  <defs>
    <radialGradient id="w" cx=".38" cy=".34" r=".8"><stop offset="0" stop-color="${wood[0]}"/><stop offset="1" stop-color="${wood[1]}"/></radialGradient>
    <filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="5"/></filter>
    <clipPath id="c"><circle cx="120" cy="120" r="100"/></clipPath>
  </defs>
  <ellipse cx="126" cy="130" rx="106" ry="104" fill="${dark ? 'rgba(5,2,10,.6)' : 'rgba(30,10,4,.45)'}" filter="url(#s)"/>
  <circle cx="120" cy="120" r="104" fill="${rim}" stroke="#2a160c" stroke-width="3"/>
  <circle cx="120" cy="120" r="100" fill="url(#w)"/>
  <g clip-path="url(#c)">${planks}${grain}</g>
  <circle cx="120" cy="120" r="88" fill="none" stroke="${rim}" stroke-width="2" opacity=".5"/>
  ${nails}
  <path d="M42 84 A86 86 0 0 1 96 34" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity="${dark ? '.08' : '.18'}"/>
</svg>`;
}

// ---------------------------------------------------------------- Buch (150 × 190 Einheiten, geschlossen, von oben)
function book(color, dark, icon, ribbon) {
    const d = iconPath(icon);
    const lines = [0, 1, 2, 3, 4].map(i => `<line x1="${134 + i * 1.6}" y1="16" x2="${134 + i * 1.6}" y2="172" stroke="#c9b48a" stroke-width=".8"/>`).join('')
        + [0, 1, 2, 3].map(i => `<line x1="26" y1="${174 + i * 1.6}" x2="136" y2="${174 + i * 1.6}" stroke="#c9b48a" stroke-width=".8"/>`).join('');
    const corner = (x, y, sx, sy) => `<path d="M${x} ${y} l${22 * sx} 0 l${-22 * sx} ${22 * sy} z" fill="#e2b45c" stroke="#5a3412" stroke-width="1.5"/>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${150 * SCALE}" height="${190 * SCALE}" viewBox="0 0 150 190">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${color[0]}"/><stop offset="1" stop-color="${color[1]}"/></linearGradient>
    <filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3"/></filter>
  </defs>
  <rect x="14" y="14" width="130" height="172" rx="6" fill="rgba(25,10,4,.5)" filter="url(#s)"/>
  <path d="M${ribbon} 172 l0 16 l5 -5 l5 5 l0 -16 z" fill="#b3202e" stroke="#4a0c12" stroke-width="1"/>
  <rect x="16" y="12" width="126" height="168" rx="4" fill="#f3e6c4" stroke="#3b2414" stroke-width="2"/>
  ${lines}
  <rect x="8" y="6" width="128" height="166" rx="6" fill="url(#g)" stroke="#2a160c" stroke-width="3"/>
  <rect x="8" y="6" width="20" height="166" rx="5" fill="${color[2]}" stroke="#2a160c" stroke-width="2"/>
  <rect x="8" y="30" width="20" height="5" fill="#e2b45c"/><rect x="8" y="142" width="20" height="5" fill="#e2b45c"/>
  <rect x="36" y="16" width="90" height="146" rx="4" fill="none" stroke="#e2b45c" stroke-width="1.6" opacity=".8"/>
  <rect x="40" y="20" width="82" height="138" rx="3" fill="none" stroke="#e2b45c" stroke-width=".8" opacity=".5"/>
  ${corner(136, 6, -1, 1)}${corner(136, 172, -1, -1)}
  <circle cx="81" cy="89" r="34" fill="${color[2]}" stroke="#e2b45c" stroke-width="2.5"/>
  <g transform="translate(81 89) scale(0.105) translate(-256 -256)"><path d="${d}" fill="#f0c66e" stroke="#5a3412" stroke-width="10" paint-order="stroke"/></g>
  ${dark ? '<rect x="0" y="0" width="150" height="190" fill="rgba(20,8,24,.22)"/>' : ''}
</svg>`;
}

// ---------------------------------------------------------------- großer Beistelltisch links (w × h), mit Buch, Dokumenten und Notiz
function sideTableLarge(dark, w, h) {
    const wood = dark ? ['#8a5a36', '#6a4128'] : ['#d39a5c', '#a96c3b'];
    const plank = dark ? '#4a2c18' : '#8a5530';
    const rim = dark ? '#3e2414' : '#7a4a26';
    const cx = w / 2, cy = h / 2, rx = w / 2 - 20, ry = h / 2 - 20;
    const planks = [];
    for (let x = 24 + 32; x < w; x += 32) planks.push(`<line x1="${x}" y1="0" x2="${x}" y2="${h}" stroke="${plank}" stroke-width="2" opacity=".55"/>`);
    const grain = [];
    for (let i = 0; i < Math.round(w / 40); i++) {
        const x = 40 + i * 32 + (i % 2) * 8, y = cy + ((i * 53) % Math.round(ry * 1.3)) - ry * 0.65;
        grain.push(`<path d="M${x - 9} ${y} q6 -10 12 0 t12 0" fill="none" stroke="${plank}" stroke-width="1.2" opacity=".45"/>`);
    }
    const nails = [0, 45, 90, 135, 180, 225, 270, 315].map(a => {
        const r = (a * Math.PI) / 180;
        return `<circle cx="${cx + (rx - 12) * Math.cos(r)}" cy="${cy + (ry - 12) * Math.sin(r)}" r="3" fill="#e2b45c" stroke="#5a3412" stroke-width="1"/>`;
    }).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <radialGradient id="w" cx=".38" cy=".34" r=".8"><stop offset="0" stop-color="${wood[0]}"/><stop offset="1" stop-color="${wood[1]}"/></radialGradient>
    <filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="6"/></filter>
    <clipPath id="c"><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"/></clipPath>
  </defs>
  <ellipse cx="${cx + 6}" cy="${cy + 10}" rx="${rx + 6}" ry="${ry + 4}" fill="${dark ? 'rgba(5,2,10,.6)' : 'rgba(30,10,4,.45)'}" filter="url(#s)"/>
  <ellipse cx="${cx}" cy="${cy}" rx="${rx + 4}" ry="${ry + 4}" fill="${rim}" stroke="#2a160c" stroke-width="3"/>
  <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#w)"/>
  <g clip-path="url(#c)">${planks.join('')}${grain.join('')}</g>
  <ellipse cx="${cx}" cy="${cy}" rx="${rx - 12}" ry="${ry - 12}" fill="none" stroke="${rim}" stroke-width="2" opacity=".5"/>
  ${nails}
  <path d="M${cx - rx * 0.78} ${cy - ry * 0.3} A${rx * 0.86} ${ry * 0.86} 0 0 1 ${cx - rx * 0.2} ${cy - ry * 0.8}" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity="${dark ? '.08' : '.18'}"/>
</svg>`;
}

// ---------------------------------------------------------------- Pergamentstapel mit Feder und Tintenfass (160 × 180): gemeinsame Dokumente
function parchments(dark) {
    const sheet = (rot, fill) => `<g transform="rotate(${rot} 80 88)"><path d="M22 14 L136 12 L140 160 L20 164 Z" fill="${fill}" stroke="#3b2414" stroke-width="2" stroke-linejoin="round"/></g>`;
    const lens = [86, 70, 92, 60, 88, 78, 50];
    const writing = lens.map((l, i) => `<line x1="34" y1="${52 + i * 13}" x2="${34 + l}" y2="${52 + i * 13}" stroke="#7a5a36" stroke-width="2.2" stroke-linecap="round" opacity=".55"/>`).join('');
    // Feder: entlang der x-Achse gezeichnet, Spitze bei 0
    const barbs = [36, 50, 64, 78, 92, 104].map(x => `<line x1="${x}" y1="0" x2="${x + 9}" y2="-9" stroke="#9c8a70" stroke-width="1.2"/><line x1="${x}" y1="0" x2="${x + 8}" y2="6" stroke="#9c8a70" stroke-width="1.2"/>`).join('');
    const quill = `<g transform="translate(128 146) rotate(-128)">
      <path d="M22 0 Q62 -17 124 -4 Q128 0 124 4 Q62 11 22 0 Z" fill="#fbf7ee" stroke="#4a3826" stroke-width="2.2"/>
      ${barbs}
      <line x1="-2" y1="0" x2="124" y2="0" stroke="#5a4632" stroke-width="2"/>
      <path d="M-2 0 L-14 -2.2 L-14 2.2 Z" fill="#2a1c14"/>
    </g>`;
    const pot = `<circle cx="128" cy="146" r="19" fill="rgba(25,10,4,.35)" transform="translate(3 4)"/>
      <circle cx="128" cy="146" r="18" fill="#2a2230" stroke="#140c10" stroke-width="3"/>
      <circle cx="128" cy="146" r="12" fill="none" stroke="#e2b45c" stroke-width="2.4"/>
      <circle cx="128" cy="146" r="8" fill="#0b0a14"/>
      <path d="M118 138 a12 12 0 0 1 8 -4" fill="none" stroke="#fff" stroke-width="2" opacity=".35" stroke-linecap="round"/>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="180" viewBox="0 0 160 180">
  <defs><filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3"/></filter></defs>
  <path d="M26 20 L142 18 L146 168 L24 172 Z" fill="rgba(25,10,4,.45)" filter="url(#s)"/>
  ${sheet(8, '#e9d8ae')}${sheet(-5, '#eedfb9')}${sheet(0, '#f5e9c8')}
  <line x1="34" y1="34" x2="96" y2="34" stroke="#6a4626" stroke-width="3.2" stroke-linecap="round" opacity=".7"/>
  ${writing}
  ${pot}${quill}
  ${dark ? '<rect x="0" y="0" width="160" height="180" fill="rgba(20,8,24,.22)"/>' : ''}
</svg>`;
}

// ---------------------------------------------------------------- Büchlein mit Schloss (110 × 140): Meine Notiz
function notebook(dark) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="110" height="140" viewBox="0 0 110 140">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8a3a2a"/><stop offset="1" stop-color="#4e1c14"/></linearGradient>
    <filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3"/></filter>
  </defs>
  <rect x="12" y="12" width="92" height="124" rx="6" fill="rgba(25,10,4,.5)" filter="url(#s)"/>
  <rect x="12" y="9" width="88" height="124" rx="4" fill="#f3e6c4" stroke="#3b2414" stroke-width="2"/>
  <rect x="6" y="5" width="90" height="124" rx="7" fill="url(#g)" stroke="#2a120c" stroke-width="3"/>
  <rect x="14" y="13" width="74" height="108" rx="4" fill="none" stroke="#d9a35a" stroke-width="1.4" stroke-dasharray="4 3" opacity=".75"/>
  <path d="M6 20 q6 -2 6 -10" fill="none" stroke="#2a120c" stroke-width="1.5" opacity=".5"/>
  <rect x="58" y="56" width="46" height="22" rx="3" fill="#3a140e" stroke="#1e0806" stroke-width="2"/>
  <line x1="62" y1="60" x2="100" y2="60" stroke="#d9a35a" stroke-width="1" stroke-dasharray="3 2" opacity=".6"/>
  <line x1="62" y1="74" x2="100" y2="74" stroke="#d9a35a" stroke-width="1" stroke-dasharray="3 2" opacity=".6"/>
  <path d="M71 60 v-9 a9 9 0 0 1 18 0 v9" fill="none" stroke="#b8862e" stroke-width="4.5"/>
  <path d="M71 60 v-9 a9 9 0 0 1 18 0 v9" fill="none" stroke="#f0c66e" stroke-width="2"/>
  <rect x="66" y="58" width="28" height="24" rx="4" fill="#e2b45c" stroke="#5a3412" stroke-width="2"/>
  <circle cx="80" cy="67" r="3.2" fill="#3a1a08"/><path d="M78.6 68 L77.8 75 L82.2 75 L81.4 68 Z" fill="#3a1a08"/>
  <path d="M69 61 h10" stroke="#fff" stroke-width="1.5" opacity=".45" stroke-linecap="round"/>
  ${dark ? '<rect x="0" y="0" width="110" height="140" fill="rgba(20,8,24,.22)"/>' : ''}
</svg>`;
}

(() => {
    const jobs = {
        'side-light': sideTable(false),
        'side-dark': sideTable(true),
        'side-large-light': sideTableLarge(false, 330, 330),
        'side-large-dark': sideTableLarge(true, 330, 330),
        'doc-stack-light': parchments(false),
        'doc-stack-dark': parchments(true),
        'doc-note-light': notebook(false),
        'doc-note-dark': notebook(true),
        'book-notes-light': book(['#35587e', '#1f3a58', '#1a2f48'], false, 'scroll-unfurled', 104),
        'book-notes-dark': book(['#35587e', '#1f3a58', '#1a2f48'], true, 'scroll-unfurled', 104),
        'book-bestiary-light': book(['#5d7330', '#3b4d1c', '#2f3e16'], false, 'dragon-head', 96),
        'book-bestiary-dark': book(['#5d7330', '#3b4d1c', '#2f3e16'], true, 'dragon-head', 96),
    };
    for (const [name, svg] of Object.entries(jobs)) {
        // Filter-/Verlaufs-IDs je Datei eindeutig, falls mehrere Bilder im selben Dokument landen
        fs.writeFileSync(path.join(OUT, name + '.svg'), svg.replace(/id="(\w+)"/g, `id="${name}-$1"`).replace(/url\(#(\w+)\)/g, `url(#${name}-$1)`));
        console.log(name);
    }
})();
