import type { RelationPresence } from '@notstack/shared';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { relationBoardQuery, relationPresenceQuery } from '@/api/relations';
import { AlertTriangle, FileText, MessageCircle, ShieldAlert, UserX, type LucideIcon } from '@/components/icons';
import type { TableView } from '@/components/data-table';
import { EmptyState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { errorMessage } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import { byLang, tr } from '@/lib/i18n';
import { OptionsPopover, Segmented, type BoardOptions } from './board-options';
import { circleButtonId, CircleList } from './circle-list';
import { CircleMap } from './circle-map';
import { groupByCircle, groupByRole, type BoardGroup } from './circles';
import { ModView } from './mod-view';
import { PairList } from './pair-list';
import { MAP_CARD, MapHeading, TAB_LABELS, type BoardData, type BoardNav } from './parts';
import { PairView } from './pair-view';
import { PersonSearch } from './person-search';
import { PersonView } from './person-view';
import { parseRelationSearch, resolveLevel, type RelationSearch } from './selection';

const RANGES = byLang(() => [
    { days: 7, label: tr('relations.daysOption', { 0: 7 }), long: tr('common.last7Days') },
    { days: 30, label: tr('relations.daysOption', { 0: 30 }), long: tr('common.last30Days') },
    { days: 90, label: tr('relations.daysOption', { 0: 90 }), long: tr('common.last90Days') },
    { days: 365, label: tr('relations.allTime'), long: tr('relations.everythingStored') },
]);
const TABS = ['circles', 'pairs', 'mods'] as const;

const NO_PRESENCES: Record<string, RelationPresence> = {};
const DEFAULT_OPTIONS: BoardOptions = { grouping: 'circle', excludedRoles: new Set(), allLines: false, showGone: false, includeBots: false };

// แผนที่กับแผงอยู่ข้างกันเมื่อแผนที่ยังกว้างเกิน 640px
const LAYOUT = 'grid items-start gap-4 @min-[960px]:grid-cols-[minmax(0,1fr)_300px] @min-[960px]:gap-5';

export function RelationBoardView({
    guildId,
    search,
    onSearch,
}: {
    guildId: string;
    search: RelationSearch;
    onSearch(next: RelationSearch, replace?: boolean): void;
}) {
    const [options, setOptions] = useState(DEFAULT_OPTIONS);
    const [openGroup, setOpenGroup] = useState<string | null>(null);
    // อยู่ที่นี่เพราะหน้าคนถูกสร้างใหม่ตอนเปลี่ยนช่วงเวลา
    const [personTab, setPersonTab] = useState('near');
    // ตารางคู่ถูกถอดออกตอนเปิดคู่ จึงจำการเรียงและเลขหน้าไว้ที่นี่
    const [pairsView, setPairsView] = useState<TableView>();
    const { grouping, excludedRoles, allLines, showGone, includeBots } = options;
    const days = search.days ?? 30;
    const tab = search.tab ?? 'circles';

    // ล้างตำแหน่งการ์ดที่กระดานเดิมจำไว้
    useEffect(() => {
        try {
            for (const key of Object.keys(localStorage)) if (key.startsWith('notstack:relation-board:')) localStorage.removeItem(key);
        } catch {
            // เบราว์เซอร์ปิด storage ไว้ ก็ไม่มีอะไรให้ล้าง
        }
    }, []);

    const query = useQuery(relationBoardQuery(guildId, { days, includeBots }));
    const board = query.data;
    const byId = useMemo(() => new Map(board?.people.map((person) => [person.userId, person])), [board]);
    const onBoard = useMemo(() => new Set(byId.keys()), [byId]);
    const level = resolveLevel(search, onBoard);
    // คนที่ถูกแบนหรือเตะคือคนที่แท็บแอดมินลงมือพูดถึง จึงเห็นเสมอ
    const modMap = tab === 'mods' && level.level === 'server';
    const withGone = showGone || modMap;
    const { people, links } = useMemo(() => {
        const people = board?.people.filter((person) => withGone || person.status === 'member') ?? [];
        const shown = new Set(people.map((person) => person.userId));
        return { people, links: board?.links.filter((link) => shown.has(link.a) && shown.has(link.b)) ?? [] };
    }, [board, withGone]);
    const groups = useMemo(
        () => (grouping === 'role' ? groupByRole(people, board?.roles ?? [], excludedRoles) : groupByCircle(people, links)),
        [grouping, people, links, board, excludedRoles],
    );

    const memberIds = useMemo(() => board?.people.filter((person) => person.status === 'member').map((person) => person.userId) ?? [], [board]);
    const presence = useQuery({ ...relationPresenceQuery(guildId, memberIds), enabled: memberIds.length > 0 });
    const presences = presence.data?.presences ?? NO_PRESENCES;

    const goTo = (person?: string, other?: string) => onSearch({ tab: search.tab, days: search.days, person, with: other });
    const nav: BoardNav = { openPerson: (id) => goTo(id), openPair: goTo };
    const setDays = (next: number) => onSearch({ ...search, days: parseRelationSearch({ days: next }).days }, true);

    // +N บนแผนที่: เปิดวงในแผงแล้วพาไปที่วงนั้น เพราะแผงอาจอยู่ใต้แผนที่
    const showGroup = (groupId: string) => {
        setOpenGroup(groupId);
        requestAnimationFrame(() => {
            const button = document.getElementById(circleButtonId(groupId));
            button?.focus({ preventScroll: true });
            button?.closest('li')?.scrollIntoView({ block: 'nearest' });
        });
    };

    // ปุ่มที่กดหายไปพร้อมชั้นเดิม จึงพาโฟกัสไปหัวเรื่องของชั้นใหม่ ยกเว้นตอนเปิดหน้าครั้งแรก
    // ส่วนการเปลี่ยนแท็บ โฟกัสอยู่ที่แถบแท็บตามเดิม
    const content = useRef<HTMLDivElement>(null);
    const last = useRef<{ tab: string; place: string }>(undefined);
    let place: string | undefined;
    if (board) place = level.level === 'pair' ? `${level.person}:${level.with}` : level.level === 'server' ? 'server' : level.person;
    useEffect(() => {
        if (!place) return;
        if (last.current?.tab === tab && last.current.place !== place) {
            // หัวเรื่องของแผนที่ถูกซ่อนบนจอแคบ ใช้อันแรกที่มองเห็น
            const headings = content.current?.querySelectorAll<HTMLElement>('[data-level-heading]') ?? [];
            [...headings].find((heading) => heading.checkVisibility())?.focus();
        }
        last.current = { tab, place };
    }, [tab, place]);

    const data: BoardData | undefined = board && { board, people, byId, links, presences, presenceAvailable: presence.data?.available === true };
    const range = RANGES().findIndex((item) => item.days === days);
    const longer = RANGES()[range + 1];
    const viewLonger = longer && (
        <Button className="h-11" onClick={() => setDays(longer.days)}>
            {tr('relations.viewRange', { 0: longer.long })}
        </Button>
    );
    const count = { 0: formatNumber(people.length) };
    const noPairs = (
        <Message icon={MessageCircle} title={tr('relations.noPairsTitle', { 0: RANGES()[range]!.long })} action={viewLonger}>
            {longer ? tr('relations.noPairsHint', count) : tr('relations.noPairsAtAll', count)}
        </Message>
    );

    let body: ReactNode;
    if (!data) {
        body = query.isError ? (
            <div role="alert">
                <Message
                    icon={AlertTriangle}
                    title={tr('relations.failedToLoadTheRelationsBoard')}
                    action={
                        <Button className="h-11" onClick={() => void query.refetch()}>
                            {tr('root.retry')}
                        </Button>
                    }
                >
                    {errorMessage(query.error)}
                    <br />
                    {tr('relations.loadFailedHint')}
                </Message>
            </div>
        ) : (
            <BoardSkeleton />
        );
    } else if (byId.size === 0) {
        body = (
            <Message
                icon={FileText}
                title={tr('relations.noDataTitle')}
                action={
                    <Button asChild className="h-11">
                        <Link to="/servers/$guildId/log-manager" params={{ guildId }}>
                            {tr('relations.openLogSettings')}
                        </Link>
                    </Button>
                }
            >
                {tr('relations.noDataInThisPeriodYet')}
            </Message>
        );
    } else if (level.level === 'pair') {
        body = <PairView key={place} guildId={guildId} a={level.person} b={level.with} days={days} data={data} nav={nav} />;
    } else if (level.level === 'person') {
        body = (
            <div className={LAYOUT}>
                <PersonView
                    key={level.person}
                    guildId={guildId}
                    userId={level.person}
                    data={data}
                    nav={nav}
                    range={RANGES()[range]!.long}
                    tab={personTab}
                    onTab={setPersonTab}
                />
            </div>
        );
    } else if (people.length === 0) {
        body = (
            <Message
                icon={UserX}
                title={tr('relations.everyoneLeft')}
                action={
                    <Button className="h-11" onClick={() => setOptions({ ...options, showGone: true })}>
                        {tr('relations.showGone')}
                    </Button>
                }
            >
                {tr('relations.noPairsAtAll', { 0: formatNumber(byId.size) })}
            </Message>
        );
    } else if (tab === 'pairs') {
        body = links.some((link) => allLines || link.tier > 1) ? (
            <PairList data={data} nav={nav} allLines={allLines} range={RANGES()[range]!.long} view={pairsView} onView={setPairsView} />
        ) : (
            noPairs
        );
    } else if (tab === 'mods') {
        body =
            data.board.mods.length > 0 ? (
                <div className={LAYOUT}>
                    <ModView data={data} nav={nav} groups={groups} />
                </div>
            ) : (
                <Message icon={ShieldAlert} title={tr('relations.noModsTitle')} action={viewLonger}>
                    {tr('relations.modsHint')}
                </Message>
            );
    } else {
        body = (
            <div className={LAYOUT}>
                {grouping === 'circle' && !groups.some((group) => group.kind === 'circle') ? (
                    noPairs
                ) : (
                    <Card className={MAP_CARD}>
                        <MapHeading title={mapTitle(grouping, groups, count[0])}>
                            {grouping === 'role' ? tr('relations.rolesHint') : tr('relations.circlesHint')}
                        </MapHeading>
                        <CircleMap
                            data={data}
                            nav={nav}
                            groups={groups}
                            allLines={allLines}
                            onMore={showGroup}
                            onAllLines={(next) => setOptions({ ...options, allLines: next })}
                        />
                    </Card>
                )}
                <CircleList data={data} nav={nav} groups={groups} open={openGroup} onOpen={setOpenGroup} />
            </div>
        );
    }

    return (
        <Tabs value={tab} onValueChange={(next) => onSearch(parseRelationSearch({ tab: next, days: search.days }))} className="gap-4">
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5">
                <TabsList className="h-12! pointer-coarse:h-13!">
                    {TABS.map((value) => (
                        <TabsTrigger key={value} value={value} className="h-full px-4">
                            {TAB_LABELS()[value]}
                        </TabsTrigger>
                    ))}
                </TabsList>
                <Segmented
                    label={tr('relations.timeRange')}
                    value={String(days)}
                    options={RANGES().map((item) => ({ value: String(item.days), label: item.label }))}
                    onChange={(value) => setDays(Number(value))}
                />
                <div className="flex min-w-0 flex-1 basis-72 items-center gap-3.5 sm:justify-end">
                    <PersonSearch byId={byId} groups={groups} onPick={nav.openPerson} />
                    <OptionsPopover options={options} roles={board?.roles ?? []} modMap={modMap} onChange={(patch) => setOptions({ ...options, ...patch })} />
                </div>
            </div>

            {/* ในแท็บมีปุ่มให้ไล่โฟกัสอยู่แล้ว ตัวแผงจึงไม่ต้องเป็นจุดหยุดที่มองไม่เห็น */}
            <TabsContent ref={content} value={tab} tabIndex={-1} className="@container min-w-0">
                {body}
            </TabsContent>

            <div className="space-y-1 text-[13px] text-muted-foreground">
                {board && people.length > 0 && board.days < days && <p>{tr('relations.daysStored', { 0: formatNumber(board.days) })}</p>}
                {board && board.hiddenPeople > 0 && (
                    <p>
                        {tr('relations.showingOnlyTheMostConnectedPeople')} {formatNumber(board.hiddenPeople)} {tr('relations.morePeopleNotOnTheBoard')}
                    </p>
                )}
                {presence.data?.available === false && <p>{tr('relations.onlineStatusIsntAvailableYetThe')}</p>}
            </div>
        </Tabs>
    );
}

function mapTitle(grouping: BoardOptions['grouping'], groups: BoardGroup[], people: string): string {
    if (grouping === 'role') return tr('relations.rolesTitle', { 0: people });
    if (groups.length === 1) return tr('relations.oneCircle');
    const circles = groups.filter((group) => group.kind === 'circle');
    if (circles.length === 1) return tr('relations.oneCircleOf', { 0: formatNumber(circles[0]!.members.length) });
    return tr('relations.circlesTitle', { 0: people, 1: circles.length });
}

function Message({ icon, title, action, children }: { icon: LucideIcon; title: string; action?: ReactNode; children: ReactNode }) {
    return (
        <EmptyState
            className="min-h-110 border-solid bg-card shadow-soft **:data-[slot=empty-icon]:size-15 **:data-[slot=empty-icon]:rounded-full **:data-[slot=empty-icon]:bg-primary/8 **:data-[slot=empty-icon]:text-ink [&_svg]:size-6.5!"
            icon={icon}
            title={
                <h2 data-level-heading tabIndex={-1} className="scroll-mt-24 text-lg font-bold outline-none">
                    {title}
                </h2>
            }
            description={children}
            action={action}
        />
    );
}

const GHOSTS = ['top-[14%] left-[6%] h-[68%] w-[40%]', 'top-[8%] left-[53%] h-[46%] w-[30%]', 'top-[62%] left-[62%] h-[28%] w-[28%]'];

// สูงเท่ากระดานจริง หน้าจะได้ไม่กระโดดตอนข้อมูลมา
function BoardSkeleton() {
    return (
        <div role="status" aria-label={tr('relations.arranging')} className={LAYOUT}>
            <Card className={MAP_CARD}>
                <MapHeading title={tr('relations.arranging')}>{tr('relations.arrangingHint')}</MapHeading>
                <div className="border-y bg-background/40">
                    <div className="relative mx-auto aspect-[800/720] w-full max-w-[900px]">
                        {GHOSTS.map((shape) => (
                            <Skeleton key={shape} className={`absolute rounded-[90px] ${shape}`} />
                        ))}
                    </div>
                </div>
                <div className="min-h-13" />
            </Card>
            <Card className="gap-2 p-4">
                <Skeleton className="h-5 w-24" />
                {[0, 1, 2, 3, 4].map((row) => (
                    <Skeleton key={row} className="h-21 rounded-2xl" />
                ))}
            </Card>
        </div>
    );
}
