import { RELATION_STATUS_TEXT, type RelationLink, type RelationModPair, type RelationTier } from '@notstack/shared';
import { useMemo, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { formatNumber } from '@/lib/format';
import { tr, trText } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { strongestLinks, type BoardGroup } from './circles';
import { layoutMap, MAP_HEIGHT, MAP_WIDTH, type Point } from './map-layout';
import { Face, groupName, linkText, personName, STATUS_DOT, TIER_LABELS, TierWord, withStatus, type BoardData, type BoardNav } from './parts';
import './relations.css';

interface MapLine {
    id: string;
    a: string;
    b: string;
    link?: RelationLink;
    total?: number;
}

// คนที่มีคู่แน่นแฟ้นกว่าได้รูปใหญ่กว่า ขนาดย่อตามแผนที่แต่ไม่เล็กกว่า 44px ให้กดด้วยนิ้วได้
const FACE_SIZE: Record<RelationTier, string> = {
    1: 'size-11',
    2: 'size-11',
    3: 'size-[max(2.75rem,6cqw)]',
    4: 'size-[max(2.75rem,7cqw)]',
};
const BEND_FROM = 190;
const CHIP = 'absolute grid size-11 -translate-1/2 place-items-center rounded-full border border-muted-foreground/60 bg-card text-sm font-bold';

const place = ({ x, y }: Point) => ({ left: `${(x / MAP_WIDTH) * 100}%`, top: `${(y / MAP_HEIGHT) * 100}%` });
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

// เส้นยาวโค้งเล็กน้อย จะได้ไม่ทับรูปที่อยู่ระหว่างทาง
function curve(from: Point, to: Point): string {
    const bend = Math.hypot(to.x - from.x, to.y - from.y) > BEND_FROM ? 0.1 : 0;
    const x = (from.x + to.x) / 2 - (to.y - from.y) * bend;
    const y = (from.y + to.y) / 2 + (to.x - from.x) * bend;
    return `M${from.x} ${from.y}Q${x} ${y} ${to.x} ${to.y}`;
}

export function CircleMap({
    data,
    nav,
    groups,
    allLines = false,
    mods,
    onMore,
    onAllLines,
}: {
    data: BoardData;
    nav: BoardNav;
    groups: BoardGroup[];
    allLines?: boolean;
    mods?: RelationModPair[];
    onMore?(groupId: string): void;
    onAllLines?(next: boolean): void;
}) {
    const [pointed, setFocus] = useState<{ person?: string; line?: string } | null>(null);
    const { byId, links, presences, presenceAvailable } = data;

    // ขึ้นกับข้อมูลกระดานเท่านั้น สถานะออนไลน์ที่ดึงซ้ำทุก 30 วินาทีต้องไม่ทำให้ใครขยับ
    const { map, lines, main, topTier, modPeople } = useMemo(() => {
        const modPeople = new Set(mods?.flatMap((pair) => [pair.actorId, pair.targetId]));
        const map = layoutMap(groups, links, modPeople);
        const all: MapLine[] = mods
            ? mods.map(({ actorId, targetId, total }) => ({ id: `${actorId}:${targetId}`, a: actorId, b: targetId, total }))
            : links.map((link) => ({ id: link.id, a: link.a, b: link.b, link }));
        // API เรียงจากมากไปน้อย กลับลำดับให้เส้นที่แน่นกว่าอยู่บน
        const lines = all.filter(({ a, b }) => map.at.has(a) && map.at.has(b)).reverse();
        const main = new Set(strongestLinks(links, new Set(map.at.keys())).map((link) => link.id));
        const topTier = new Map<string, RelationTier>();
        for (const { a, b, tier } of links) for (const id of [a, b]) if (tier > (topTier.get(id) ?? 0)) topTier.set(id, tier);
        return { map, lines, main, topTier, modPeople };
    }, [groups, links, mods]);

    const touches = (line: MapLine, person?: string) => line.a === person || line.b === person;
    const onMap = (line: MapLine) => mods !== undefined || allLines || main.has(line.id);
    // คนหรือเส้นที่ชี้อยู่อาจหายไปตอนข้อมูลใหม่มา และ element ที่ถูกถอดออกไม่ส่ง mouseleave มาล้างค่าให้
    const stillThere = pointed?.person ? map.at.has(pointed.person) : lines.some((line) => line.id === pointed?.line && onMap(line));
    if (pointed && !stillThere) setFocus(null);
    const focus = stillThere ? pointed : null;
    const isLit = (line: MapLine) => line.id === focus?.line || touches(line, focus?.person);
    const drawn = lines.filter((line) => onMap(line) || (line.link!.tier > 1 && touches(line, focus?.person)));
    const lit = new Set(focus ? drawn.filter(isLit).flatMap((line) => [line.a, line.b]) : modPeople);
    if (focus?.person) lit.add(focus.person);
    const dimmed = focus !== null || mods !== undefined;
    const hidden = lines.length - main.size;

    return (
        <>
            <div className="@container border-y bg-background/40" onKeyDown={(event) => event.key === 'Escape' && setFocus(null)}>
                <div className="rb-map relative mx-auto aspect-[800/720] w-full max-w-[900px]">
                    <svg aria-hidden="true" viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} className="absolute inset-0 size-full">
                        {map.groups.map((group) => (
                            <path key={group.id} d={group.outline} className="rb-blob" data-quiet={group.id === 'loners' || undefined} />
                        ))}
                        {drawn.map((line) => (
                            <path
                                key={line.id}
                                d={curve(map.at.get(line.a)!, map.at.get(line.b)!)}
                                className="rb-line"
                                data-tier={line.link?.tier}
                                data-dim={(focus && !isLit(line)) || undefined}
                                style={line.total ? { strokeWidth: Math.min(8, 2 + line.total) } : undefined}
                            />
                        ))}
                        {/* เส้นที่โผล่เฉพาะตอนชี้คนไม่รับเมาส์ ชี้โดนแล้วจะหายทันที */}
                        {drawn.filter(onMap).map((line) => (
                            <path
                                key={line.id}
                                d={curve(map.at.get(line.a)!, map.at.get(line.b)!)}
                                className="rb-line-hit"
                                onMouseEnter={() => setFocus({ line: line.id })}
                                onMouseLeave={() => setFocus(null)}
                                onClick={() => nav.openPair(line.a, line.b)}
                            />
                        ))}
                    </svg>
                    {map.groups.map((shown) => {
                        const group = groups.find(({ id }) => id === shown.id)!;
                        const name = groupName(group, byId);
                        return (
                            <div key={group.id} role="group" aria-label={name}>
                                <span
                                    aria-hidden="true"
                                    title={name}
                                    className="rb-halo absolute max-w-[30%] -translate-1/2 truncate text-[clamp(12px,1.6cqw,13px)] leading-tight font-bold"
                                    style={place({ x: clamp(shown.label.x, MAP_WIDTH * 0.16, MAP_WIDTH * 0.84), y: shown.label.y })}
                                >
                                    {name}
                                </span>
                                {shown.shown.map((id) => (
                                    <button
                                        key={id}
                                        type="button"
                                        aria-label={withStatus(tr('relations.personButton', { 0: personName(byId, id) }), presences[id])}
                                        aria-describedby={focus?.person === id ? 'relation-tip' : undefined}
                                        onClick={() => nav.openPerson(id)}
                                        onMouseEnter={() => setFocus({ person: id })}
                                        onMouseLeave={() => setFocus(null)}
                                        onFocus={() => setFocus({ person: id })}
                                        onBlur={() => setFocus(null)}
                                        className={cn(
                                            'group absolute -translate-1/2 rounded-full outline-none focus-visible:z-10',
                                            // จางเฉพาะรูปกับชื่อ พื้นใต้รูปต้องทึบอยู่ ไม่ให้เห็นเส้นลอดผ่าน
                                            dimmed && !lit.has(id) && '[&_img]:opacity-30',
                                            // แผนที่แอดมินจางค้างตลอด ชื่อจึงต้องยังอ่านออก
                                            dimmed && !lit.has(id) && (mods ? '[&>.rb-halo]:text-muted-foreground' : '[&>.rb-halo]:opacity-30'),
                                        )}
                                        style={place(map.at.get(id)!)}
                                    >
                                        <Face
                                            person={byId.get(id)}
                                            userId={id}
                                            presence={presences[id]}
                                            className={cn(
                                                'ring-3 ring-card group-hover:ring-primary group-focus-visible:ring-4 group-focus-visible:ring-ring',
                                                FACE_SIZE[topTier.get(id) ?? 1],
                                            )}
                                        />
                                        <span className="rb-halo absolute top-full left-1/2 mt-1 max-w-[11cqw] -translate-x-1/2 truncate text-[clamp(12px,1.6cqw,13px)] leading-tight font-semibold">
                                            {personName(byId, id)}
                                        </span>
                                    </button>
                                ))}
                                {shown.chip && onMore && (
                                    <button
                                        type="button"
                                        aria-label={tr('relations.moreInGroup', { 0: formatNumber(shown.more), 1: name })}
                                        onClick={() => onMore(group.id)}
                                        className={cn(CHIP, 'outline-none hover:bg-muted focus-visible:ring-4 focus-visible:ring-ring')}
                                        style={place(shown.chip)}
                                    >
                                        +{formatNumber(shown.more)}
                                    </button>
                                )}
                                {shown.chip && !onMore && (
                                    <span className={CHIP} style={place(shown.chip)}>
                                        +{formatNumber(shown.more)}
                                    </span>
                                )}
                            </div>
                        );
                    })}
                    {focus && <Tip data={data} focus={focus} lines={lines} at={map.at} mods={mods} />}
                </div>
            </div>
            <div className="rb-map flex min-h-13 flex-wrap items-center gap-x-5 gap-y-1 px-5 py-1 text-[13px] text-muted-foreground">
                {mods ? (
                    <>
                        <Sample className="border-t-3 border-dashed border-destructive">{tr('relations.modLegend')}</Sample>
                        {mods.length > lines.length && <span>{tr('relations.modsNotOnMap', { 0: formatNumber(mods.length - lines.length) })}</span>}
                    </>
                ) : (
                    ([1, 2, 3, 4] as const)
                        .filter((tier) => tier > 1 || allLines)
                        .map((tier) => (
                            <Sample key={tier} tier={tier}>
                                {TIER_LABELS()[tier]}
                            </Sample>
                        ))
                )}
                {!mods && hidden > 0 && (
                    <span className="flex items-center">
                        {allLines ? tr('relations.allLinesShown', { 0: formatNumber(lines.length) }) : tr('relations.hiddenLines', { 0: formatNumber(hidden) })}
                        <Button variant="link" className="h-11 px-2 text-[13px] text-ink" onClick={() => onAllLines?.(!allLines)}>
                            {allLines ? tr('relations.showMainLines') : tr('relations.showEveryLine')}
                        </Button>
                    </span>
                )}
                {presenceAvailable && (
                    <span className="flex flex-wrap gap-x-3.5 gap-y-1">
                        {(['online', 'idle', 'dnd'] as const).map((status) => (
                            <span key={status} className="inline-flex items-center gap-1.5">
                                <span aria-hidden="true" className={cn('size-2.25 rounded-full', STATUS_DOT[status])} />
                                {trText(RELATION_STATUS_TEXT[status])}
                            </span>
                        ))}
                    </span>
                )}
            </div>
        </>
    );
}

function Sample({ tier, className, children }: { tier?: RelationTier; className?: string; children: ReactNode }) {
    return (
        <span className="inline-flex items-center gap-2">
            <span aria-hidden="true" data-tier={tier} className={cn('w-6.5', tier && 'rb-sample', className)} />
            {children}
        </span>
    );
}

function Tip({
    data,
    focus,
    lines,
    at,
    mods,
}: {
    data: BoardData;
    focus: { person?: string; line?: string };
    lines: MapLine[];
    at: Map<string, Point>;
    mods?: RelationModPair[];
}) {
    const { byId } = data;
    // lines เรียงจากน้อยไปมาก ตัวสุดท้ายที่เจอคือเส้นที่แน่นที่สุด
    const line = lines.findLast(({ id, a, b, link }) => id === focus.line || ((link?.tier ?? 4) > 1 && (a === focus.person || b === focus.person)));
    const from = at.get(focus.person ?? line!.a)!;
    const to = focus.person ? from : at.get(line!.b)!;
    const point = {
        x: clamp((from.x + to.x) / 2, MAP_WIDTH * 0.18, MAP_WIDTH * 0.82),
        y: Math.max((from.y + to.y) / 2 - (focus.person ? 30 : 0), MAP_HEIGHT * 0.13),
    };
    const other = line && (line.a === focus.person ? line.b : line.a);
    const title = focus.person ? personName(byId, focus.person) : tr('relations.pairNames', { 0: personName(byId, line!.a), 1: personName(byId, line!.b) });
    return (
        <div
            id="relation-tip"
            role="tooltip"
            className="pointer-events-none absolute z-20 -mt-2.5 max-w-[36%] -translate-x-1/2 -translate-y-full rounded-xl bg-popover px-3 py-2 text-[13px] leading-normal text-popover-foreground shadow-soft ring-1 ring-border"
            style={place(point)}
        >
            <strong className="block truncate">{title}</strong>
            {mods && focus.person && <ModCounts mods={mods} person={focus.person} />}
            {!mods && !line && tr('relations.notTiedInRange')}
            {!mods && line && focus.person && <span className="block truncate">{tr('relations.closestTo', { 0: personName(byId, other!) })}</span>}
            {line?.link && !focus.person && (
                <>
                    <TierWord tier={line.link.tier} />
                    <span className="block text-muted-foreground">{linkText(line.link)}</span>
                </>
            )}
            {line?.total && !focus.person && tr('relations.actedTimes', { 0: formatNumber(line.total) })}
        </div>
    );
}

// นับจากทุกรายการ ไม่ใช่เฉพาะเส้นที่อีกฝั่งได้ขึ้นแผนที่
function ModCounts({ mods, person }: { mods: RelationModPair[]; person: string }) {
    const count = (side: 'actorId' | 'targetId') => mods.reduce((sum, mod) => sum + (mod[side] === person ? mod.total : 0), 0);
    const [did, got] = [count('actorId'), count('targetId')];
    return (
        <>
            {did > 0 && <span className="block">{tr('relations.actedTimes', { 0: formatNumber(did) })}</span>}
            {got > 0 && <span className="block">{tr('relations.wasActedOnTimes', { 0: formatNumber(got) })}</span>}
            {did + got === 0 && tr('relations.noModActions')}
        </>
    );
}
