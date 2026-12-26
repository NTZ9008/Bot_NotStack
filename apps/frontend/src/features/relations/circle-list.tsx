import { useMemo } from 'react';
import { ChevronDown, ChevronRight } from '@/components/icons';
import { Card } from '@/components/ui/card';
import { formatNumber } from '@/lib/format';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { BoardGroup } from './circles';
import { Face, groupName, personName, type BoardData, type BoardNav } from './parts';

const FACES = 5;
const BRIDGES = 3;

// id ของปุ่มวงในแผง ให้ปุ่ม +N บนแผนที่ย้ายโฟกัสมาได้
export const circleButtonId = (groupId: string) => `circle-${groupId}`;

export function CircleList({
    data,
    nav,
    groups,
    open,
    onOpen,
}: {
    data: BoardData;
    nav: BoardNav;
    groups: BoardGroup[];
    open: string | null;
    onOpen(groupId: string | null): void;
}) {
    const { byId, links, presences } = data;
    const byRole = !groups.some(({ kind }) => kind === 'circle' || kind === 'loners');

    // links เรียงจากคะแนนมากไปน้อยมาจาก API แล้ว
    const { bridges, closest } = useMemo(() => {
        const home = new Map(groups.flatMap((group) => group.members.map((id) => [id, group] as const)));
        const bridges = links
            .filter(({ a, b, tier }) => tier > 2 && home.get(a) !== home.get(b) && home.get(a)?.kind === 'circle' && home.get(b)?.kind === 'circle')
            .slice(0, BRIDGES)
            .map((link) => ({ ...link, from: home.get(link.a)!, to: home.get(link.b)! }));
        const closest = new Map(groups.map((group) => [group.id, links.find(({ a, b, tier }) => tier > 1 && home.get(a) === group && home.get(b) === group)]));
        return { bridges, closest };
    }, [groups, links]);

    const note = ({ id, kind }: BoardGroup) => {
        if (kind === 'loners') return tr('relations.lonersNote');
        if (kind === 'none') return tr('relations.noCountedRoleNote');
        if (kind !== 'role') return null;
        const pair = closest.get(id);
        return pair ? tr('relations.closestPair', { 0: personName(byId, pair.a), 1: personName(byId, pair.b) }) : tr('relations.noRegularPair');
    };

    return (
        <div className="@container min-w-0 space-y-4">
            <Card className="gap-2.5 p-4">
                <h2 className="px-1 text-[0.9375rem] font-bold">{byRole ? tr('relations.roles') : tr('relations.circles')}</h2>
                <ul className="grid items-start gap-2 @min-[560px]:grid-cols-2">
                    {groups.map((group) => {
                        const isOpen = group.id === open;
                        const text = note(group);
                        return (
                            <li
                                key={group.id}
                                className={cn(
                                    'min-w-0 scroll-my-24 rounded-2xl border transition-colors',
                                    isOpen ? 'border-primary bg-primary/8' : 'hover:bg-muted/50',
                                )}
                            >
                                <h3>
                                    <button
                                        id={circleButtonId(group.id)}
                                        type="button"
                                        aria-expanded={isOpen}
                                        onClick={() => onOpen(isOpen ? null : group.id)}
                                        className="flex w-full flex-col gap-2 rounded-2xl px-3.5 py-3 text-left font-normal outline-none focus-visible:ring-3 focus-visible:ring-ring"
                                    >
                                        <span className="flex w-full items-center gap-2">
                                            {group.color && <span className="size-2.5 shrink-0 rounded-full" style={{ background: group.color }} />}
                                            <span className="min-w-0 flex-1 truncate font-bold">{groupName(group, byId)}</span>
                                            <span className="shrink-0 text-[13px] text-muted-foreground">
                                                {tr('relations.peopleCount', { 0: formatNumber(group.members.length) })}
                                            </span>
                                            <ChevronDown
                                                aria-hidden="true"
                                                className={cn(
                                                    'size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none',
                                                    isOpen && 'rotate-180',
                                                )}
                                            />
                                        </span>
                                        {!isOpen && (
                                            <span className="flex items-center" aria-hidden="true">
                                                {group.members.slice(0, FACES).map((id) => (
                                                    <Face key={id} person={byId.get(id)} userId={id} className="-mr-1.5 size-7.5 ring-2 ring-card" />
                                                ))}
                                                {group.members.length > FACES && (
                                                    <span className="ml-3.5 text-[13px] font-semibold text-muted-foreground">
                                                        +{formatNumber(group.members.length - FACES)}
                                                    </span>
                                                )}
                                            </span>
                                        )}
                                        {text && <span className="line-clamp-2 text-[13px] text-muted-foreground">{text}</span>}
                                    </button>
                                </h3>
                                {isOpen && (
                                    <ul className="flex flex-wrap gap-1.5 px-3 pb-3">
                                        {group.members.map((id) => (
                                            <li key={id} className="max-w-full min-w-0">
                                                <button
                                                    type="button"
                                                    aria-label={tr('relations.personButton', { 0: personName(byId, id) })}
                                                    onClick={() => nav.openPerson(id)}
                                                    className="flex min-h-11 max-w-full items-center gap-2 rounded-full border bg-card py-1 pr-3 pl-1.5 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring"
                                                >
                                                    <Face person={byId.get(id)} userId={id} presence={presences[id]} className="size-7.5" />
                                                    <span className="truncate">{personName(byId, id)}</span>
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </li>
                        );
                    })}
                </ul>
            </Card>
            {bridges.length > 0 && (
                <Card className="gap-1 p-4">
                    <h2 className="px-1 text-[0.9375rem] font-bold">{tr('relations.bridges')}</h2>
                    <ul>
                        {bridges.map(({ id, a, b, from, to }) => (
                            <li key={id}>
                                <button
                                    type="button"
                                    onClick={() => nav.openPair(a, b)}
                                    className="flex min-h-14 w-full items-center gap-2.5 rounded-xl px-1 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring"
                                >
                                    <span className="flex shrink-0">
                                        <Face person={byId.get(a)} userId={a} className="size-8" />
                                        <Face person={byId.get(b)} userId={b} className="-ml-2 size-8 ring-2 ring-card" />
                                    </span>
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate font-semibold">
                                            {tr('relations.pairNames', { 0: personName(byId, a), 1: personName(byId, b) })}
                                        </span>
                                        <span className="line-clamp-2 text-[13px] break-words text-muted-foreground">
                                            {tr('relations.bridgeBetween', { 0: groupName(from, byId), 1: groupName(to, byId) })}
                                        </span>
                                    </span>
                                    <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
                                </button>
                            </li>
                        ))}
                    </ul>
                </Card>
            )}
        </div>
    );
}
