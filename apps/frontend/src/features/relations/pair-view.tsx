import { RELATION_CHAT_WINDOW_MINUTES, type RelationLinkDetail, type RelationTimelineItem } from '@notstack/shared';
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useMemo, type ReactNode } from 'react';
import { relationLinkQuery } from '@/api/relations';
import { Calendar, MessageCircle, Mic, ShieldAlert } from '@/components/icons';
import { Pagination, usePagedItems } from '@/components/pagination';
import { ErrorState } from '@/components/states';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatMinutes, formatNumber } from '@/lib/format';
import { byLang, dateLocale, tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { linksOf } from './circles';
import { pairBars } from './pair-series';
import { Crumbs, Face, PersonChip, personName, TierWord, type BoardData, type BoardNav } from './parts';
import './relations.css';

const PairChart = lazy(() => import('./pair-chart'));

const CARD = 'min-w-0 gap-0 p-4 @min-[640px]:p-5';
const TITLE = 'text-lg leading-snug font-bold text-balance';
const COLUMNS = 'grid items-start gap-4 @min-[960px]:grid-cols-[minmax(0,1fr)_340px] @min-[960px]:gap-5';
const PAGER = 'pt-2 pointer-coarse:[&_button]:size-11 pointer-coarse:[&_select]:h-11!';
const MODS_LIMIT = 300; // เซิร์ฟเวอร์ส่งรายการแอดมินลงมือมาไม่เกินนี้

const THAI_TIME = 'Asia/Bangkok';
// วันที่จาก API เป็นวันไทยอยู่แล้ว จึงอ่านเป็น UTC ไม่ให้เลื่อนวัน ส่วนเหตุการณ์เป็นเวลาจริง ต้องแปลงเป็นเวลาไทย
const DATES = byLang(() => ({
    day: new Intl.DateTimeFormat(dateLocale(), { day: 'numeric', month: 'short', timeZone: 'UTC' }),
    eventDay: new Intl.DateTimeFormat(dateLocale(), { day: 'numeric', month: 'short', timeZone: THAI_TIME }),
    eventTime: new Intl.DateTimeFormat(dateLocale(), { hour: '2-digit', minute: '2-digit', timeZone: THAI_TIME }),
    eventMoment: new Intl.DateTimeFormat(dateLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: THAI_TIME }),
}));
// 1 ม.ค. 2024 เป็นวันจันทร์ ตรงกับแถวแรกของ perSlot
const WEEKDAYS = byLang(() =>
    Array.from({ length: 7 }, (_, i) => {
        const date = new Date(Date.UTC(2024, 0, 1 + i));
        const name = (weekday: 'short' | 'long') => date.toLocaleDateString(dateLocale(), { weekday, timeZone: 'UTC' });
        return { short: name('short'), long: name('long') };
    }),
);
const SLOTS = byLang(() => [tr('relations.morning'), tr('relations.afternoon'), tr('relations.evening'), tr('relations.night')]);

const times = (count: number) => tr('relations.timesCount', { 0: formatNumber(count) });
// ช่องในตารางแคบ เกินชั่วโมงจึงเป็นทศนิยมหนึ่งตำแหน่ง
const shortMinutes = (minutes: number) => (minutes < 60 ? formatMinutes(minutes) : tr('common.hr', { 0: formatNumber(Math.round(minutes / 6) / 10) }));

export function PairView({ guildId, a, b, days, data, nav }: { guildId: string; a: string; b: string; days: number; data: BoardData; nav: BoardNav }) {
    const { byId, presences } = data;
    const query = useQuery(relationLinkQuery(guildId, a, b, days));
    const detail = query.data;

    const face = (id: string) => (
        <button
            type="button"
            aria-label={tr('relations.personButton', { 0: personName(byId, id) })}
            onClick={() => nav.openPerson(id)}
            className="rounded-full outline-none hover:ring-3 hover:ring-primary focus-visible:ring-4 focus-visible:ring-ring"
        >
            <Face person={byId.get(id)} userId={id} presence={presences[id]} className="size-17" />
        </button>
    );

    let body: ReactNode;
    if (detail) body = <PairDetail detail={detail} a={a} b={b} data={data} nav={nav} />;
    else if (query.isError)
        body = <ErrorState className="[&_button]:h-11" title={tr('relations.pairLoadFailed')} error={query.error} onRetry={() => void query.refetch()} />;
    else body = <PairSkeleton />;

    return (
        <div className="space-y-4 @min-[960px]:space-y-5">
            <Card className="min-w-0 gap-0 px-4 pt-3 pb-5 @min-[640px]:px-6">
                <Crumbs guildId={guildId} person={{ id: a, name: personName(byId, a) }} current={`${tr('relations.with')} ${personName(byId, b)}`} />
                <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pt-1.5 pb-5">
                    <div className="flex shrink-0 items-center">
                        {face(a)}
                        <span aria-hidden="true" className="rb-map w-11">
                            {detail && <span data-tier={detail.tier} className="rb-sample block rounded-none!" />}
                        </span>
                        {face(b)}
                    </div>
                    <div className="min-w-0 flex-1 basis-55">
                        {/* ตัดทีละชื่อ ชื่อแรกยาวแค่ไหนก็ยังเห็นชื่อที่สอง */}
                        <h2 data-level-heading tabIndex={-1} className="flex scroll-mt-36 flex-wrap gap-x-2 text-2xl leading-snug font-bold outline-none">
                            <span className="max-w-full truncate">{personName(byId, a)}</span> <span>{tr('relations.with')}</span>{' '}
                            <span className="max-w-full truncate">{personName(byId, b)}</span>
                        </h2>
                        <div className="flex min-h-6 items-center text-[15px] font-semibold text-ink">
                            {detail ? <TierWord tier={detail.tier} /> : !query.isError && <Skeleton className="h-4 w-28" />}
                        </div>
                    </div>
                </div>
                {!query.isError || detail ? (
                    <dl className="flex flex-wrap gap-x-5 gap-y-4 border-t pt-4.5">
                        <Total icon={<Mic className="text-info" />} label={tr('relations.inVoiceTogether')}>
                            {detail && formatMinutes(detail.voiceMinutes)}
                        </Total>
                        <Total icon={<MessageCircle className="text-warning" />} label={tr('relations.chattedInChannels')}>
                            {detail && times(detail.chatExchanges)}
                        </Total>
                        <Total icon={<Calendar />} label={tr('relations.daysMet')}>
                            {/* ช่วงย้อนหลังแตะวันไทยเกินมาได้หนึ่งวัน */}
                            {detail &&
                                tr('relations.daysMetOf', { 0: formatNumber(Math.min(detail.perDay.length, detail.days)), 1: formatNumber(detail.days) })}
                        </Total>
                    </dl>
                ) : null}
            </Card>
            {body}
            <p className="max-w-[72ch] text-[13px] text-muted-foreground">{tr('relations.chattedNote', { 0: RELATION_CHAT_WINDOW_MINUTES })}</p>
        </div>
    );
}

function Total({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
    return (
        <div className="min-w-fit flex-1 basis-37">
            <dt className="flex items-center gap-1.5 text-muted-foreground [&_svg]:size-4.25">
                {icon}
                {label}
            </dt>
            <dd className="flex min-h-9 items-center text-[22px] leading-9 font-bold whitespace-nowrap @min-[640px]:text-[26px]">
                {children || <Skeleton className="h-7 w-32" />}
            </dd>
        </div>
    );
}

function PairDetail({ detail, a, b, data, nav }: { detail: RelationLinkDetail; a: string; b: string; data: BoardData; nav: BoardNav }) {
    const { perDay, channels, mods, timeline, voiceMinutes } = detail;
    const met = perDay.length > 0;
    const mutual = useMemo(() => {
        const shown = new Set(data.people.map((person) => person.userId));
        const knownTo = (id: string) => linksOf(data.board.links, id, shown).flatMap((link) => (link.tier > 1 ? [link.a === id ? link.b : link.a] : []));
        const second = new Set(knownTo(b));
        return knownTo(a).filter((id) => second.has(id));
    }, [data.board, data.people, a, b]);

    return (
        <div className={COLUMNS}>
            <div className="min-w-0 space-y-4 @min-[960px]:space-y-5">
                {met ? (
                    <DayCharts detail={detail} />
                ) : (
                    <Card className={cn(CARD, 'min-h-32 justify-center text-center')}>
                        <p className="text-base font-semibold">{tr('relations.neverMet')}</p>
                    </Card>
                )}
                {(met || mods.length > 0) && (
                    <Card className={CARD}>
                        <h3 className={cn(TITLE, 'pb-2')}>{tr('relations.eventOrder')}</h3>
                        {mods.length > 0 && <ModBox detail={detail} byId={data.byId} />}
                        <Timeline items={timeline} />
                        {detail.truncated && <p className="pt-2 text-[13px] text-muted-foreground">{tr('relations.showingOnlyTheLatestEntriesThe')}</p>}
                    </Card>
                )}
            </div>
            <div className="min-w-0 space-y-4 @min-[960px]:space-y-5">
                {met && <TimeOfDay perSlot={detail.perSlot} total={voiceMinutes} />}
                {channels.length > 0 && (
                    <Card className={CARD}>
                        <h3 className={cn(TITLE, 'pb-2')}>{tr('relations.sharedChannels')}</h3>
                        <ul>
                            {channels.map((channel) => (
                                <li key={channel.name} className="py-1.75">
                                    <div className="flex justify-between gap-3">
                                        <span className="min-w-0 truncate font-semibold">{channel.name ?? tr('relations.unknownChannel')}</span>
                                        <span className="shrink-0 text-muted-foreground">{formatMinutes(channel.voiceMinutes)}</span>
                                    </div>
                                    <div aria-hidden="true" className="mt-1.25 h-2 overflow-hidden rounded-sm bg-muted">
                                        <div
                                            className="h-full rounded-sm bg-info"
                                            style={{ width: `${(channel.voiceMinutes / Math.max(1, channels[0]!.voiceMinutes)) * 100}%` }}
                                        />
                                    </div>
                                </li>
                            ))}
                        </ul>
                    </Card>
                )}
                <Card className={CARD}>
                    <h3 className={cn(TITLE, 'pb-2.5')}>{tr('relations.knowBoth')}</h3>
                    {mutual.length > 0 ? (
                        <ul className="flex flex-wrap gap-1.5">
                            {mutual.map((id) => (
                                <li key={id} className="max-w-full min-w-0">
                                    <PersonChip
                                        data={data}
                                        userId={id}
                                        label={tr('relations.personButton', { 0: personName(data.byId, id) })}
                                        onClick={() => nav.openPerson(id)}
                                    />
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="text-muted-foreground">{tr('relations.nobodyKnowsBoth')}</p>
                    )}
                </Card>
            </div>
        </div>
    );
}

function DayCharts({ detail: { perDay, days, voiceMinutes } }: { detail: RelationLinkDetail }) {
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: THAI_TIME }); // YYYY-MM-DD
    const bars = useMemo(
        () => pairBars(perDay, days, today).map((bar) => ({ ...bar, label: DATES().day.formatRange(new Date(bar.from), new Date(bar.to)) })),
        [perDay, days, today],
    );
    const series = [
        { metric: 'voiceMinutes', name: tr('relations.voiceSeries'), color: 'var(--info)', dot: 'bg-info', height: 'h-32.5', format: formatMinutes },
        { metric: 'chatExchanges', name: tr('relations.chattedInChannels'), color: 'var(--warning)', dot: 'bg-warning', height: 'h-16', format: times },
    ] as const;
    const peakOf = (metric: (typeof series)[number]['metric']) => bars.reduce((best, bar) => (bar[metric] > best[metric] ? bar : best));
    const main = series[voiceMinutes > 0 ? 0 : 1];
    const peak = peakOf(main.metric);
    const middle = Math.floor(bars.length / 2);
    const day = (date: string) => DATES().day.format(new Date(date));
    return (
        <Card className={cn(CARD, 'relative')}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3.5 pb-3">
                <h3 className={TITLE}>{tr('relations.whichDays')}</h3>
                <p className="text-muted-foreground">{tr('relations.mostOn', { 0: peak.label, 1: main.format(peak[main.metric]) })}</p>
            </div>
            {series.map(({ dot, height, ...chart }, i) => (
                <div key={chart.metric} className={cn(i > 0 && 'pt-4')}>
                    <div className="flex justify-between gap-3 pb-1 text-[13px]">
                        <span className="flex items-center gap-1.5 font-semibold">
                            <span aria-hidden="true" className={cn('size-2 rounded-[2px]', dot)} />
                            {chart.name}
                        </span>
                        <span className="text-muted-foreground">{tr('relations.peak', { 0: chart.format(peakOf(chart.metric)[chart.metric]) })}</span>
                    </div>
                    <div className={height}>
                        <Suspense fallback={<Skeleton className="size-full" />}>
                            <PairChart bars={bars} {...chart} />
                        </Suspense>
                    </div>
                </div>
            ))}
            <div aria-hidden="true" className="relative flex justify-between pt-1.5 text-[13px] text-muted-foreground">
                <span>{day(bars[0]!.from)}</span>
                {bars.length > 2 && (
                    <span className="absolute -translate-x-1/2" style={{ left: `${((middle + 0.5) / bars.length) * 100}%` }}>
                        {day(bars[middle]!.from)}
                    </span>
                )}
                <span>{day(bars.at(-1)!.to)}</span>
            </div>
            <div className="sr-only">
                <table>
                    <caption>{tr('relations.whichDays')}</caption>
                    <thead>
                        <tr>
                            <th scope="col">{tr('relations.day')}</th>
                            {series.map(({ metric, name }) => (
                                <th key={metric} scope="col">
                                    {name}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {bars.map((bar) => (
                            <tr key={bar.from}>
                                <th scope="row">{bar.label}</th>
                                {series.map(({ metric, format }) => (
                                    <td key={metric}>{format(bar[metric])}</td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </Card>
    );
}

function TimeOfDay({ perSlot, total }: { perSlot: number[][]; total: number }) {
    const cells = perSlot.flat();
    const max = Math.max(...cells);
    const best = cells.indexOf(max);
    const title =
        total < 60
            ? tr('relations.tooLittleToTell')
            : tr('relations.usuallyMeet', { 0: WEEKDAYS()[Math.floor(best / 4)]!.long, 1: SLOTS()[best % 4]!.toLowerCase() });
    return (
        <Card className={CARD}>
            <h3 className={TITLE}>{title}</h3>
            {max > 0 && (
                <table aria-label={title} className="rb-heat -mx-0.75 mt-2 w-[calc(100%+--spacing(1.5))] table-fixed border-separate border-spacing-0.75">
                    <thead>
                        <tr className="text-[13px] text-muted-foreground">
                            <th scope="col" className="w-11">
                                <span className="sr-only">{tr('relations.weekday')}</span>
                            </th>
                            {SLOTS().map((slot) => (
                                <th key={slot} scope="col" className="font-normal">
                                    {slot}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {perSlot.map((row, i) => (
                            <tr key={i}>
                                <th scope="row" className="text-left text-[13px] font-normal text-muted-foreground">
                                    <abbr title={WEEKDAYS()[i]!.long} className="no-underline">
                                        {WEEKDAYS()[i]!.short}
                                    </abbr>
                                </th>
                                {row.map((minutes, slot) => (
                                    <td
                                        key={slot}
                                        data-level={Math.ceil((minutes / max) * 4)}
                                        className="h-8 rounded-[7px] text-center text-[12.5px] font-semibold whitespace-nowrap"
                                    >
                                        {minutes > 0 ? (
                                            shortMinutes(minutes)
                                        ) : (
                                            <>
                                                <span aria-hidden="true" className="text-muted-foreground">
                                                    –
                                                </span>
                                                <span className="sr-only">{formatMinutes(0)}</span>
                                            </>
                                        )}
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
        </Card>
    );
}

function ModBox({ detail: { a, b, mods }, byId }: { detail: RelationLinkDetail; byId: BoardData['byId'] }) {
    const { pageItems, pagination } = usePagedItems(mods, { pageSize: 10 });
    const oneWay = mods.every((mod) => mod.actorId === mods[0]!.actorId);
    const names = ({ actorId }: (typeof mods)[number]) => tr('relations.actedOn', { 0: personName(byId, actorId), 1: personName(byId, actorId === a ? b : a) });
    const count = tr('relations.timesCount', { 0: mods.length >= MODS_LIMIT ? `${MODS_LIMIT}+` : formatNumber(mods.length) });
    return (
        <div className="mb-2 rounded-xl border border-destructive/30 bg-destructive/6 px-3.5 py-3">
            <p className="flex items-start gap-2 font-bold text-destructive">
                <ShieldAlert aria-hidden="true" className="mt-0.5 size-4.25 shrink-0" />
                <span className="min-w-0 wrap-anywhere">
                    {oneWay ? names(mods[0]!) : tr('relations.adminActions')} {count}
                </span>
            </p>
            <div className="pl-6.25">
                <ul>
                    {pageItems.map((mod, i) => (
                        <li key={`${mod.at}:${i}`} className="pt-1">
                            <div className="flex flex-wrap justify-between gap-x-3">
                                <span>{mod.label}</span>
                                <time dateTime={mod.at} className="text-muted-foreground">
                                    {DATES().eventMoment.format(new Date(mod.at))}
                                </time>
                            </div>
                            {!oneWay && <p className="text-[13px] wrap-anywhere text-muted-foreground">{names(mod)}</p>}
                            {mod.summary && <p className="text-[13px] wrap-anywhere text-muted-foreground">{mod.summary}</p>}
                        </li>
                    ))}
                </ul>
                <Pagination {...pagination} className={PAGER} />
                <p className="pt-1.5 text-[13px] text-muted-foreground">{tr('relations.notCountedAsClose')}</p>
            </div>
        </div>
    );
}

function Timeline({ items }: { items: RelationTimelineItem[] }) {
    const { pageItems, pagination } = usePagedItems(items, { pageSize: 10 });
    return (
        <>
            <ol>
                {pageItems.map((item, i) => {
                    if (item.type === 'mod') return null; // แอดมินลงมืออยู่ในกล่องของตัวเอง
                    const voice = item.type === 'voice';
                    const Icon = voice ? Mic : MessageCircle;
                    const at = new Date(item.at);
                    return (
                        <li key={`${item.at}:${i}`} className="flex items-start gap-3 border-t py-2.75">
                            <Icon aria-hidden="true" className={cn('mt-0.5 size-4.25 shrink-0', voice ? 'text-info' : 'text-warning')} />
                            <div className="min-w-0 flex-1">
                                <p className="font-semibold">
                                    {voice
                                        ? `${tr('relations.inVoiceTogether')} ${formatMinutes(item.minutes)}`
                                        : tr('relations.chattedTimes', { 0: formatNumber(item.exchanges) })}
                                </p>
                                <p className="text-[13px] wrap-anywhere text-muted-foreground">
                                    {item.channelName && `${tr(voice ? 'relations.channel' : 'relations.channel2', { 0: item.channelName })} `}
                                    {tr('relations.startedAt', { 0: DATES().eventTime.format(at) })}
                                </p>
                            </div>
                            <time dateTime={item.at} className="shrink-0 text-[13px] text-muted-foreground">
                                {DATES().eventDay.format(at)}
                            </time>
                        </li>
                    );
                })}
            </ol>
            <Pagination {...pagination} className={PAGER} />
        </>
    );
}

// สูงเท่าการ์ดจริง หน้าจะได้ไม่กระโดดตอนข้อมูลมา
function PairSkeleton() {
    return (
        <div role="status" aria-label={tr('relations.pairLoading')} className={COLUMNS}>
            <div className="space-y-4 @min-[960px]:space-y-5">
                <Skeleton className="h-87 rounded-2xl @min-[640px]:h-89" />
                <Skeleton className="h-196 rounded-2xl @min-[640px]:h-182" />
            </div>
            <div className="space-y-4 @min-[960px]:space-y-5">
                <Skeleton className="h-83.5 rounded-2xl @min-[640px]:h-85.5" />
                <Skeleton className="h-52 rounded-2xl" />
            </div>
        </div>
    );
}
