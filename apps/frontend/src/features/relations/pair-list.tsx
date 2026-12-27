import type { RelationLink } from '@notstack/shared';
import type { ColumnDef } from '@tanstack/react-table';
import { useMemo } from 'react';
import { DataTable, type TableView } from '@/components/data-table';
import { Card } from '@/components/ui/card';
import { formatMinutes, formatNumber } from '@/lib/format';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Face, personName, TierWord, type BoardData, type BoardNav } from './parts';

export function PairList({
    data,
    nav,
    allLines,
    range,
    view,
    onView,
}: {
    data: BoardData;
    nav: BoardNav;
    allLines: boolean;
    range: string;
    view?: TableView;
    onView(view: TableView): void;
}) {
    const { board, byId, links } = data;
    // API เรียงคะแนนมากไปน้อยมาแล้ว
    const pairs = useMemo(() => links.filter((link) => allLines || link.tier > 1), [links, allLines]);
    const count = { 0: formatNumber(pairs.length), 1: range, 2: formatNumber(board.totalLinks) };
    let heading = tr(allLines ? 'relations.allPairsCount' : 'relations.pairsCount', count);
    if (board.totalLinks > board.links.length) heading = tr(allLines ? 'relations.allPairsCountOf' : 'relations.pairsCountOf', count);
    const most = (metric: 'voiceMinutes' | 'chatExchanges') => Math.max(1, ...pairs.map((pair) => pair[metric]));
    const [mostVoice, mostChat] = [most('voiceMinutes'), most('chatExchanges')];

    const columns: ColumnDef<RelationLink>[] = [
        {
            id: 'pair',
            header: tr('relations.pair'),
            accessorFn: ({ a, b }) => tr('relations.pairNames', { 0: personName(byId, a), 1: personName(byId, b) }),
            cell: ({ row: { original: pair } }) => (
                <button
                    type="button"
                    onClick={() => nav.openPair(pair.a, pair.b)}
                    className="flex min-h-11 items-center gap-2.5 rounded-xl pr-2 text-left font-semibold outline-none hover:text-ink focus-visible:ring-3 focus-visible:ring-ring"
                >
                    <span className="flex shrink-0">
                        <Face person={byId.get(pair.a)} userId={pair.a} className="size-8.5" />
                        <Face person={byId.get(pair.b)} userId={pair.b} className="-ml-2.5 size-8.5 ring-2 ring-card" />
                    </span>
                    {/* ตัดทีละชื่อ ชื่อแรกยาวแค่ไหนก็ยังเห็นชื่อที่สอง จอแคบขึ้นสองบรรทัดให้เห็นคอลัมน์ถัดไปโดยไม่ต้องเลื่อน */}
                    <span className="flex w-max max-w-32 flex-wrap gap-x-1 @min-[640px]:max-w-none @min-[640px]:flex-nowrap">
                        <span className="max-w-full truncate @min-[640px]:max-w-34">{personName(byId, pair.a)}</span> <span>{tr('relations.with')}</span>{' '}
                        <span className="max-w-full truncate @min-[640px]:max-w-34">{personName(byId, pair.b)}</span>
                    </span>
                </button>
            ),
        },
        { accessorKey: 'score', header: tr('relations.level'), cell: ({ row }) => <TierWord tier={row.original.tier} /> },
        {
            accessorKey: 'voiceMinutes',
            header: tr('relations.voiceTogether'),
            cell: ({ row: { original: pair } }) => (
                <Amount share={pair.voiceMinutes / mostVoice} color="bg-info">
                    {formatMinutes(pair.voiceMinutes)}
                </Amount>
            ),
        },
        {
            accessorKey: 'chatExchanges',
            header: tr('relations.chatted'),
            cell: ({ row: { original: pair } }) => (
                <Amount share={pair.chatExchanges / mostChat} color="bg-warning">
                    {tr('relations.timesCount', { 0: formatNumber(pair.chatExchanges) })}
                </Amount>
            ),
        },
    ];

    return (
        <Card className="min-w-0 gap-0 py-0">
            <div className="px-4 pt-4 pb-3 @min-[640px]:px-5.5">
                <h2 data-level-heading tabIndex={-1} className="scroll-mt-24 text-lg font-bold outline-none">
                    {tr('relations.closestPairs')}
                </h2>
                <p className="text-muted-foreground">
                    {heading} {tr('relations.closestFirst')}
                </p>
            </div>
            <div className="[&_nav]:px-4 [&_nav]:pb-3 @min-[640px]:[&_nav]:px-5.5 @min-[640px]:[&_td:first-child]:pl-5.5 @min-[640px]:[&_th:first-child]:pl-5.5 pointer-coarse:[&_nav_button]:size-11 pointer-coarse:[&_select]:h-11! [&_td]:py-2 [&_th]:w-[22%] [&_th:first-child]:w-[34%] pointer-coarse:[&_th_button]:min-h-11">
                <DataTable
                    columns={columns}
                    data={pairs}
                    label={tr('relations.closestPairs')}
                    className="rounded-none border-x-0"
                    view={view}
                    onViewChange={onView}
                />
            </div>
        </Card>
    );
}

function Amount({ share, color, children }: { share: number; color: string; children: string }) {
    return (
        <div className="min-w-28 font-semibold">
            {children}
            <div aria-hidden="true" className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                <div className={cn('h-full rounded-full', color)} style={{ width: `${share * 100}%` }} />
            </div>
        </div>
    );
}
