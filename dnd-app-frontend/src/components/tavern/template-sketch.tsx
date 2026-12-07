import type { TemplateSummary } from '@/lib/data-service';

type Kind = 'dnd' | 'pendragon' | 'classic' | 'other' | 'empty';

function kindOf({ id, name, system }: TemplateSummary): Kind {
    if (id === 'builtin-empty') return 'empty';
    if (id.includes('1988')) return 'classic';
    const text = `${id} ${name} ${system ?? ''}`.toLowerCase();
    return text.includes('pendragon') ? 'pendragon' : /d&d|dnd/.test(text) ? 'dnd' : 'other';
}

const Box = ({ x, y, w, h, fill = 'none' }: { x: number; y: number; w: number; h: number; fill?: string }) => <rect x={x} y={y} width={w} height={h} rx="4" fill={fill} stroke="#8a5a36" strokeWidth="2.5" />;
const Line = ({ x, y, w }: { x: number; y: number; w: number }) => <path d={`M${x},${y} h${w}`} stroke="#b98a5d" strokeWidth="4" strokeLinecap="round" />;
const Dot = ({ x, y, r, on }: { x: number; y: number; r: number; on: boolean }) => <circle cx={x} cy={y} r={r} fill={on ? '#80304a' : 'none'} stroke="#80304a" strokeWidth="2" />;
const SAND = '#f1d3a0';

const SKETCHES: Record<Kind, () => React.ReactNode> = {
    dnd: () => (
        <>
            {[0, 1, 2, 3, 4, 5].map(i => <g key={i}><Box x={14 + i * 49} y={14} w={40} h={40} fill={SAND} /><path d={`M${27 + i * 49},34 h14`} stroke="#80304a" strokeWidth="5" /></g>)}
            <Box x={14} y={66} w={130} h={76} />
            {[86, 64, 78, 56].map((w, i) => <g key={i}><Dot x={28} y={80 + i * 16} r={4} on={i % 2 === 0} /><Line x={42} y={80 + i * 16} w={w} /></g>)}
            <Box x={156} y={66} w={142} h={26} /><rect x="162" y="72" width="92" height="14" rx="3" fill="#b8443c" />
            <Box x={156} y={102} w={142} h={40} /><Line x={168} y={116} w={110} /><Line x={168} y={130} w={70} />
        </>
    ),
    pendragon: () => (
        <>
            <Box x={14} y={14} w={180} h={128} />
            <g strokeWidth="8" strokeLinecap="round">{[96, 60, 118, 84, 50].map((w, i) => <g key={i}><path d={`M26,${32 + i * 22} h156`} stroke="#d8b988" /><path d={`M26,${32 + i * 22} h${w}`} stroke="#80304a" /></g>)}</g>
            <Box x={206} y={14} w={92} h={60} fill={SAND} /><path d="M252,26 l18,8 v12 q0,14 -18,20 q-18,-6 -18,-20 v-12Z" fill="#3d6ea5" />
            <Box x={206} y={84} w={92} h={58} /><Line x={218} y={102} w={66} /><Line x={218} y={122} w={44} />
        </>
    ),
    classic: () => [0, 1, 2].map(c => <g key={c}><Box x={14 + c * 98} y={14} w={88} h={128} />{[0, 1, 2, 3, 4, 5].map(i => <Line key={i} x={26 + c * 98} y={32 + i * 18} w={60 - ((i * 13 + c * 7) % 26)} />)}</g>),
    other: () => (
        <>
            {[60, 44, 70, 30].map((dash, i) => <g key={i}><Box x={14 + i * 74} y={14} w={62} h={50} fill={SAND} /><circle cx={45 + i * 74} cy="39" r="13" fill="none" stroke="#2f65a8" strokeWidth="5" strokeDasharray={`${dash} 90`} /></g>)}
            <Box x={14} y={76} w={180} h={66} />{[140, 110, 126].map((w, i) => <Line key={i} x={28} y={92 + i * 17} w={w} />)}
            <Box x={206} y={76} w={92} h={66} />{[0, 1, 2, 3, 4, 5].map(i => <Dot key={i} x={224 + (i % 3) * 28} y={96 + Math.floor(i / 3) * 26} r={8} on={i < 4} />)}
        </>
    ),
    empty: () => <rect x="14" y="14" width="284" height="128" rx="6" fill="none" stroke="#b98a5d" strokeWidth="3" strokeDasharray="9 8" />,
};

/** Angedeuteter Charakterbogen als Schmuck (nicht das echte Layout der Vorlage). */
export function TemplateSketch({ template }: { template: TemplateSummary }) {
    return <svg className="tv-sketch" viewBox="0 0 312 156" aria-hidden="true">{SKETCHES[kindOf(template)]()}</svg>;
}
