import {
    RELATION_ACTIVITY_LABELS,
    RELATION_STATUS_LABELS,
    RELATION_STATUS_TEXT,
    type RelationLink,
    type RelationPerson,
    type RelationPresence,
} from '@notstack/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Fragment, useMemo, type ReactNode } from 'react';
import { relationHistoryQuery } from '@/api/relations';
import { Award, ChevronLeft, FileText } from '@/components/icons';
import { Pagination, usePagedItems } from '@/components/pagination';
import { EmptyState, ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatDateTime, formatMinutes, formatNumber } from '@/lib/format';
import { tr, trText } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { linksOf } from './circles';
import { layoutRings, RINGS } from './map-layout';
import { Face, linkText, PersonChip, personName, STATUS_DOT, TIER_LABELS, TierWord, type BoardData, type BoardNav } from './parts';
import './relations.css';

// ขนาดรูปและชื่อบนวงแหวนต้องตรงกับ RING_BOXES ใน map-layout.ts
// พื้นที่วาดรอบวงแหวน (px) จุดศูนย์กลางอยู่สูงกว่ากลางเล็กน้อยเพื่อเว้นที่ให้ชื่อใต้คนล่างสุด
const STAGE = {
    wide: { width: 720, height: 720, cy: 349 },
    compact: { width: 376, height: 414, cy: 201 },
};

export function PersonView({
    guildId,
    userId,
    data,
    nav,
    range,
    tab,
    onTab,
}: {
    guildId: string;
    userId: string;
    data: BoardData;
    nav: BoardNav;
    range: string;
    tab: string;
    onTab(tab: string): void;
}) {
    const { board, people, byId, presences } = data;
    const person = byId.get(userId)!;

    // ขึ้นกับข้อมูลกระดานเท่านั้น สถานะออนไลน์ที่ดึงซ้ำต้องไม่ทำให้ใครขยับ
    const { links, wide, compact } = useMemo(() => {
        const links = linksOf(board.links, userId, new Set(people.map((other) => other.userId)));
        return { links, wide: layoutRings(links, userId, false), compact: layoutRings(links, userId, true) };
    }, [board, people, userId]);
    const near = links.filter((link) => link.tier > 1);
    const faint = links.filter((link) => link.tier === 1);
    const otherOf = ({ a, b }: RelationLink) => (a === userId ? b : a);
    const linkOf = new Map(links.map((link) => [otherOf(link), link]));

    const best = near[0];
    const names = { 0: person.name, 1: best ? personName(byId, otherOf(best)) : '' };
    let title = tr('relations.notTied', names);
    if (best) title = best.tier > 2 ? tr('relations.closeToMost', names) : tr('relations.knowsMost', names);

    const pairLabel = (link: RelationLink, amount = linkText(link)) =>
        tr('relations.pairButton', { 0: personName(byId, otherOf(link)), 1: amount, 2: TIER_LABELS()[link.tier] });

    const rings = (mode: 'wide' | 'compact', { placed, rest }: ReturnType<typeof layoutRings>, className: string) => {
        const { width, height, cy } = STAGE[mode];
        const at = (x: number, y: number) => ({ left: `${50 + (x / width) * 100}%`, top: `${((cy + y) / height) * 100}%` });
        const isWide = mode === 'wide';
        const more = rest.filter((id) => linkOf.get(id)!.tier > 1).length;
        return (
            <div className={className}>
                <div className="@container relative mx-auto w-full" style={{ maxWidth: width, aspectRatio: `${width}/${height}` }}>
                    <svg aria-hidden="true" viewBox={`${-width / 2} ${-cy} ${width} ${height}`} className="absolute inset-0 size-full">
                        {([2, 3, 4] as const).map((tier) => (
                            <circle key={tier} r={RINGS[mode][tier]} className="rb-ring" data-ring={tier} />
                        ))}
                        {placed.map(({ userId: id, tier, x, y }) => (
                            <line key={id} x2={x} y2={y} className="rb-line" data-tier={tier} />
                        ))}
                    </svg>
                    {([2, 3, 4] as const).map((tier) => (
                        <span
                            key={tier}
                            aria-hidden="true"
                            className={cn(
                                'absolute -translate-1/2 rounded-full border bg-card py-px text-xs font-semibold whitespace-nowrap',
                                isWide ? 'px-2.5' : 'px-1.5',
                            )}
                            style={at(0, -RINGS[mode][tier])}
                        >
                            {TIER_LABELS()[tier]}
                        </span>
                    ))}
                    <div aria-hidden="true" className="absolute -translate-1/2" style={at(0, 0)}>
                        <Face
                            person={person}
                            userId={userId}
                            presence={presences[userId]}
                            className={cn('ring-4 ring-card', isWide ? 'size-[12.8cqw]' : 'size-[15cqw]')}
                        />
                        {/* จอแคบไม่มีที่ระหว่างตรงกลางกับชั้นในสุด ชื่ออยู่ที่หัวเรื่องแล้ว */}
                        {isWide && (
                            <span className="rb-halo absolute top-full left-1/2 mt-1 max-w-[12.2cqw] -translate-x-1/2 truncate text-[13px] leading-tight font-semibold">
                                {person.name}
                            </span>
                        )}
                    </div>
                    {placed.map(({ userId: id, x, y }) => {
                        const link = linkOf.get(id)!;
                        const amount = isWide ? shortAmount(link) : undefined;
                        return (
                            <button
                                key={id}
                                type="button"
                                // ชื่อที่อ่านออกเสียงต้องมีข้อความเดียวกับที่เห็นบนปุ่ม
                                aria-label={pairLabel(link, amount)}
                                onClick={() => nav.openPair(userId, id)}
                                className="group absolute -translate-1/2 rounded-full outline-none focus-visible:z-10"
                                style={at(x, y)}
                            >
                                <Face
                                    person={byId.get(id)}
                                    userId={id}
                                    presence={presences[id]}
                                    className={cn(
                                        'ring-3 ring-card group-hover:ring-primary group-focus-visible:ring-4 group-focus-visible:ring-ring',
                                        isWide ? 'size-[max(2.75rem,7.5cqw)]' : 'size-11',
                                    )}
                                />
                                <span
                                    className={cn(
                                        'rb-halo absolute top-full left-1/2 mt-1 -translate-x-1/2 text-[13px] leading-tight font-semibold',
                                        isWide ? 'max-w-[12.2cqw]' : 'max-w-[15cqw]',
                                    )}
                                >
                                    <span className="block truncate">{personName(byId, id)}</span>{' '}
                                    {/* บรรทัดที่สองไม่ย่อตามพื้นที่วาด แคบกว่าเต็มขนาดแล้วจะไปอยู่ใต้รูปคนข้างๆ */}
                                    {amount && <span className="hidden truncate font-medium text-muted-foreground @min-[720px]:block">{amount}</span>}
                                </span>
                            </button>
                        );
                    })}
                </div>
                {more > 0 && <p className="px-4 pb-3 text-center text-[13px] text-muted-foreground">{tr('relations.moreInList', { 0: formatNumber(more) })}</p>}
            </div>
        );
    };

    return (
        <>
            <Card className="@container min-w-0 gap-0 py-0">
                <div className="px-4 pt-3 pb-3.5 @min-[640px]:px-5.5">
                    <nav aria-label={tr('relations.levels')} className="-ml-2.5 flex items-center gap-0.5 text-sm">
                        <Button asChild variant="link" className="h-11 gap-1 px-2.5 text-ink">
                            <Link
                                from="/servers/$guildId/relations"
                                to="/servers/$guildId/relations"
                                params={{ guildId }}
                                search={({ tab, days }) => ({ tab, days })}
                                resetScroll={false}
                            >
                                <ChevronLeft aria-hidden="true" />
                                {tr('relations.wholeServer')}
                            </Link>
                        </Button>
                        <span aria-hidden="true">›</span>
                        <span aria-current="page" className="min-w-0 truncate px-2.5 font-semibold">
                            {person.name}
                        </span>
                    </nav>
                    <h2 data-level-heading tabIndex={-1} className="line-clamp-3 scroll-mt-36 text-lg font-bold wrap-anywhere outline-none">
                        {title}
                    </h2>
                    <p className="text-muted-foreground">
                        {best ? tr('relations.amountInRange', { 0: linkText(best), 1: range }) : tr('relations.inRange', { 0: range })}
                    </p>
                </div>
                <div className="rb-map border-y bg-background/40">
                    {rings('wide', wide, '@max-[639px]:hidden')}
                    {rings('compact', compact, '@min-[640px]:hidden')}
                </div>
                <p className="flex min-h-13 items-center px-4 py-2 text-[13px] text-muted-foreground @min-[640px]:px-5.5">
                    {best ? tr('relations.ringsHint') : tr('relations.lonersNote')}
                </p>
            </Card>

            <div className="min-w-0 space-y-4">
                <PersonFacts guildId={guildId} person={person} presence={presences[userId]} role={roleName(data, person)} />
                <Card className="p-4">
                    <Tabs value={tab} onValueChange={onTab}>
                        <TabsList aria-label={tr('relations.aboutPerson')} className="h-12! w-full pointer-coarse:h-13!">
                            <TabsTrigger value="near" className="h-full">
                                {tr('relations.closePeople')}
                            </TabsTrigger>
                            <TabsTrigger value="history" className="h-full">
                                {tr('relations.history')}
                            </TabsTrigger>
                        </TabsList>
                        <TabsContent value="near" tabIndex={-1} className="min-w-0">
                            {near.length === 0 && <p className="p-1.5 text-muted-foreground">{tr('relations.noRegularPair')}</p>}
                            <ul>
                                {near.map((link) => {
                                    const id = otherOf(link);
                                    return (
                                        <li key={link.id}>
                                            <button
                                                type="button"
                                                onClick={() => nav.openPair(userId, id)}
                                                className="flex min-h-15 w-full items-center gap-2.5 rounded-xl px-1 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring"
                                            >
                                                <Face person={byId.get(id)} userId={id} className="size-9.5" />
                                                <span className="min-w-0 flex-1">
                                                    <span className="flex items-center gap-2">
                                                        <span className="min-w-0 flex-1 truncate font-semibold">{personName(byId, id)}</span>
                                                        <span className="shrink-0 text-[13px]">
                                                            <TierWord tier={link.tier} />
                                                        </span>
                                                    </span>
                                                    <span className="block text-[13px] text-muted-foreground">
                                                        {/* ขึ้นบรรทัดใหม่ได้เฉพาะระหว่างห้องเสียงกับแชท */}
                                                        {linkText(link)
                                                            .split(' · ')
                                                            .map((part, i) => (
                                                                <Fragment key={part}>
                                                                    {i > 0 && ' · '}
                                                                    <span className="whitespace-nowrap">{part}</span>
                                                                </Fragment>
                                                            ))}
                                                    </span>
                                                </span>
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                            {faint.length > 0 && (
                                <>
                                    <h3 className="px-1 pt-2.5 pb-1.5 text-muted-foreground">{tr('relations.faintPeople')}</h3>
                                    <ul className="flex flex-wrap gap-1.5">
                                        {faint.map((link) => (
                                            <li key={link.id} className="max-w-full min-w-0">
                                                <PersonChip
                                                    data={data}
                                                    userId={otherOf(link)}
                                                    label={pairLabel(link)}
                                                    onClick={() => nav.openPair(userId, otherOf(link))}
                                                />
                                            </li>
                                        ))}
                                    </ul>
                                </>
                            )}
                        </TabsContent>
                        <TabsContent value="history" tabIndex={-1} className="min-w-0">
                            <PersonHistory guildId={guildId} userId={userId} />
                        </TabsContent>
                    </Tabs>
                </Card>
            </div>
        </>
    );
}

// ใต้รูปมีที่แคบ เกินชั่วโมงจึงปัดเป็นชั่วโมงเต็ม ตัวเลขละเอียดอยู่ในรายชื่อ
const shortAmount = ({ voiceMinutes, chatExchanges }: RelationLink) =>
    voiceMinutes > 0
        ? formatMinutes(voiceMinutes < 60 ? voiceMinutes : Math.round(voiceMinutes / 60) * 60)
        : tr('relations.talkedTimes', { 0: formatNumber(chatExchanges) });

const roleName = ({ board }: BoardData, { roleIds }: RelationPerson) => board.roles.find((role) => role.id === roleIds[0])?.name;

function PersonFacts({ guildId, person, presence, role }: { guildId: string; person: RelationPerson; presence?: RelationPresence; role?: string }) {
    const { userId, isBot, status, leftAt } = person;
    const activity = presence?.activity;
    let now = [tr('relations.inTheServer')];
    if (status !== 'member') now = [trText(RELATION_STATUS_LABELS[status])];
    else if (presence) {
        now = [trText(RELATION_STATUS_TEXT[presence.status])];
        if (activity) now.push(`${trText(RELATION_ACTIVITY_LABELS[activity.kind])} ${activity.name}`);
        if (activity?.detail) now.push(activity.detail);
    }
    if (isBot) now.unshift(tr('relations.bot'));
    return (
        <Card className="gap-0 p-4.5">
            <div className="flex items-center gap-3 pb-3">
                <Face person={person} userId={userId} className="size-13" />
                <div className="min-w-0">
                    <h2 className="truncate text-lg leading-tight font-bold">{person.name}</h2>
                    <p className="text-[13px] wrap-anywhere text-muted-foreground">
                        {presence && status === 'member' && (
                            <span aria-hidden="true" className={cn('mr-1.5 inline-block size-2.25 rounded-full', STATUS_DOT[presence.status])} />
                        )}
                        {now.join(' · ')}
                    </p>
                    {presence?.customStatus && <p className="text-[13px] wrap-anywhere text-muted-foreground">“{presence.customStatus}”</p>}
                </div>
            </div>
            <dl>
                {role && <Fact label={tr('relations.highestRole')}>{role}</Fact>}
                <Fact label={tr('relations.voiceTotal')}>{formatMinutes(person.voiceMinutes)}</Fact>
                <Fact label={tr('relations.lastSeen')}>{formatDateTime(person.lastSeen)}</Fact>
                {leftAt && <Fact label={tr('relations.leftOn')}>{formatDateTime(leftAt)}</Fact>}
            </dl>
            <div className="flex gap-2 pt-2.5">
                {!isBot && (
                    <Button asChild variant="outline" className="h-11 flex-1">
                        <Link to="/servers/$guildId/levels" params={{ guildId }} search={{ q: userId }}>
                            <Award /> {tr('relations.viewLevels')}
                        </Link>
                    </Button>
                )}
                <Button asChild variant="outline" className="h-11 flex-1">
                    <Link to="/servers/$guildId/audit-logs" params={{ guildId }} search={{ source: 'discord', userId }}>
                        <FileText /> {tr('relations.viewActivity')}
                    </Link>
                </Button>
            </div>
        </Card>
    );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex justify-between gap-3 border-t py-2 text-sm">
            <dt className="shrink-0 text-muted-foreground">{label}</dt>
            <dd className="min-w-0 text-right font-semibold wrap-anywhere">{children}</dd>
        </div>
    );
}

function PersonHistory({ guildId, userId }: { guildId: string; userId: string }) {
    const history = useInfiniteQuery(relationHistoryQuery(guildId, userId));
    const items = history.data?.pages.flatMap((page) => page.items) ?? [];
    const { pageItems, pagination } = usePagedItems(items, { pageSize: 10, more: history });
    return (
        <div className="space-y-2 pt-1">
            {history.isPending && [0, 1, 2, 3, 4].map((row) => <Skeleton key={row} className="h-14 w-full" />)}
            {history.isError && <ErrorState error={history.error} />}
            {history.isSuccess && items.length === 0 && <EmptyState>{tr('relations.noEventsForThisPersonIn')}</EmptyState>}
            <ol className="divide-y">
                {pageItems.map((item) => (
                    <li key={item.id} className="px-1 py-2.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                            <span className="font-medium">{item.label}</span>
                            <time className="text-[13px] text-muted-foreground">{formatDateTime(item.createdAt)}</time>
                        </div>
                        {item.summary && <p className="mt-0.5 wrap-anywhere text-muted-foreground">{item.summary}</p>}
                        {item.executorName && item.executorId !== userId && (
                            <p className="mt-0.5 text-[13px] wrap-anywhere text-muted-foreground">
                                {tr('relations.by')} {item.executorName}
                            </p>
                        )}
                        {item.executorId === userId && item.userName && item.userId !== userId && (
                            <p className="mt-0.5 text-[13px] wrap-anywhere text-muted-foreground">
                                {tr('relations.actedOn2')} {item.userName}
                            </p>
                        )}
                    </li>
                ))}
            </ol>
            <Pagination {...pagination} className="pointer-coarse:[&_button]:size-11 pointer-coarse:[&_select]:h-11!" />
        </div>
    );
}
