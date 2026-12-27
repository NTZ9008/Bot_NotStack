import { RELATION_STATUS_LABELS, type RelationPerson } from '@notstack/shared';
import { ChevronRight } from '@/components/icons';
import { Pagination, usePagedItems } from '@/components/pagination';
import { Card } from '@/components/ui/card';
import { formatNumber } from '@/lib/format';
import { dateLocale, tr, trText } from '@/lib/i18n';
import { CircleMap } from './circle-map';
import type { BoardGroup } from './circles';
import { Face, MAP_CARD, MapHeading, personName, type BoardData, type BoardNav } from './parts';

// groups ต้องรวมคนที่ออกไปแล้ว ไม่งั้นคนที่ถูกแบนจะไม่ขึ้นแผนที่
export function ModView({ data, nav, groups }: { data: BoardData; nav: BoardNav; groups: BoardGroup[] }) {
    const { byId, board } = data;
    const { mods } = board;
    const { pageItems, pagination } = usePagedItems(mods, { pageSize: 10 });
    const targets = new Set(mods.map((mod) => mod.targetId)).size;
    return (
        <>
            <Card className={MAP_CARD}>
                <MapHeading title={tr(targets === 1 ? 'relations.modsTitleOne' : 'relations.modsTitle', { 0: formatNumber(targets) })}>
                    {tr('relations.modsHint')}
                </MapHeading>
                <CircleMap data={data} nav={nav} groups={groups} mods={mods} />
            </Card>
            <Card className="min-w-0 gap-1.5 p-4">
                <h2 data-level-heading tabIndex={-1} className="scroll-mt-24 px-1 text-[0.9375rem] font-bold outline-none">
                    {tr('relations.whoActedOnWhom')}
                </h2>
                {/* จอแคบซ่อนแผนที่ คำอธิบายจึงต้องอยู่ที่นี่ */}
                <p className="px-1 text-[13px] text-muted-foreground @min-[640px]:hidden">{tr('relations.modsHint')}</p>
                <ul>
                    {pageItems.map(({ actorId, targetId, total }) => (
                        <li key={`${actorId}:${targetId}`}>
                            <button
                                type="button"
                                onClick={() => nav.openPair(actorId, targetId)}
                                className="flex min-h-15 w-full items-center gap-2.5 rounded-xl px-1 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring"
                            >
                                <span className="flex shrink-0">
                                    <Face person={byId.get(actorId)} userId={actorId} className="size-8.5" />
                                    <Face person={byId.get(targetId)} userId={targetId} className="-ml-2 size-8.5 ring-2 ring-card" />
                                </span>
                                <span className="min-w-0 flex-1">
                                    {/* ตัดทีละชื่อ ชื่อแรกยาวแค่ไหนก็ยังเห็นชื่อที่สอง */}
                                    <span className="flex flex-wrap gap-x-1 font-semibold">
                                        <span className="max-w-full truncate">{personName(byId, actorId)}</span> <span>{tr('relations.actedOn2')}</span>{' '}
                                        <span className="max-w-full truncate">{personName(byId, targetId)}</span>
                                    </span>
                                    <span className="block text-[13px] text-muted-foreground">
                                        {[tr('relations.timesCount', { 0: formatNumber(total) }), leftText(byId.get(targetId))].filter(Boolean).join(' · ')}
                                    </span>
                                </span>
                                <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
                            </button>
                        </li>
                    ))}
                </ul>
                <Pagination {...pagination} className="pointer-coarse:[&_button]:size-11 pointer-coarse:[&_select]:h-11!" />
            </Card>
        </>
    );
}

function leftText(person?: RelationPerson) {
    if (!person || person.status === 'member') return '';
    const status = trText(RELATION_STATUS_LABELS[person.status]);
    if (!person.leftAt) return status;
    const date = new Date(person.leftAt).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' });
    return tr('relations.statusOn', { 0: status, 1: date });
}
