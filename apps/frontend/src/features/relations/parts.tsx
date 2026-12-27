import {
    RELATION_STATUS_TEXT,
    type RelationBoard,
    type RelationLink,
    type RelationPerson,
    type RelationPresence,
    type RelationPresenceStatus,
    type RelationTier,
} from '@notstack/shared';
import { Link, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { ChevronLeft, X } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { fallbackAvatar, formatMinutes, formatNumber } from '@/lib/format';
import { byLang, tr, trText } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { BoardGroup } from './circles';

// people และ links ผ่านตัวเลือกแล้ว ส่วน byId มีทุกคนบนกระดาน เพื่อให้เปิดหน้าของคนที่ซ่อนอยู่ได้
export interface BoardData {
    board: RelationBoard;
    people: RelationPerson[];
    byId: Map<string, RelationPerson>;
    links: RelationLink[];
    presences: Record<string, RelationPresence>;
    presenceAvailable: boolean;
}

export interface BoardNav {
    openPerson(id: string): void;
    openPair(a: string, b: string): void;
}

export const TAB_LABELS = byLang(() => ({ circles: tr('relations.circles'), pairs: tr('relations.pairList'), mods: tr('relations.adminActions') }));

// แผนที่เหลือแค่แผงข้างๆ เมื่อพื้นที่แคบกว่า 640px
export const MAP_CARD = 'gap-0 py-0 @max-[639px]:hidden';

export function MapHeading({ title, children }: { title: string; children: ReactNode }) {
    return (
        <div className="px-5.5 pt-4 pb-3.5">
            <h2 data-level-heading tabIndex={-1} className="scroll-mt-24 text-lg font-bold text-balance outline-none">
                {title}
            </h2>
            <p className="text-muted-foreground">{children}</p>
        </div>
    );
}

export const STATUS_DOT: Record<RelationPresenceStatus, string> = {
    online: 'bg-success',
    idle: 'bg-warning',
    dnd: 'bg-destructive',
    offline: 'bg-muted-foreground',
};

// จุดสีบนรูปอ่านด้วยโปรแกรมอ่านหน้าจอไม่ได้ ต่อท้ายไว้เพื่อให้ชื่อปุ่มยังขึ้นต้นด้วยข้อความที่เห็น
export const withStatus = (label: string, presence?: RelationPresence) => (presence ? `${label}, ${trText(RELATION_STATUS_TEXT[presence.status])}` : label);

export function Face({
    person,
    userId,
    presence,
    className = 'size-9',
}: {
    person?: RelationPerson;
    userId: string;
    presence?: RelationPresence;
    className?: string;
}) {
    const gone = person !== undefined && person.status !== 'member';
    return (
        <span className={cn('relative block shrink-0 rounded-full bg-muted', className)}>
            <img
                src={person?.avatarUrl ?? fallbackAvatar(userId)}
                alt=""
                className={cn('size-full rounded-full object-cover', gone && 'opacity-60 grayscale')}
            />
            {gone && <X className="absolute inset-0 size-full text-destructive" aria-hidden="true" />}
            {presence && presence.status !== 'offline' && (
                <span
                    className={cn('absolute right-[14.6%] bottom-[14.6%] size-3 translate-1/2 rounded-full border-2 border-card', STATUS_DOT[presence.status])}
                />
            )}
        </span>
    );
}

export function PersonChip({ data, userId, label, onClick }: { data: BoardData; userId: string; label: string; onClick(): void }) {
    return (
        <button
            type="button"
            aria-label={withStatus(label, data.presences[userId])}
            onClick={onClick}
            className="flex min-h-11 max-w-full items-center gap-2 rounded-full border bg-card py-1 pr-3 pl-1.5 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring"
        >
            <Face person={data.byId.get(userId)} userId={userId} presence={data.presences[userId]} className="size-7.5" />
            <span className="truncate">{personName(data.byId, userId)}</span>
        </button>
    );
}

// ทางกลับขึ้นชั้นบน ชั้นแรกคือแท็บที่เปิดมา person ใส่เฉพาะหน้าคู่ เป็นลิงก์กลับไปหน้าคนที่เปิดอยู่ก่อน
export function Crumbs({ guildId, person, current }: { guildId: string; person?: { id: string; name: string }; current: string }) {
    const { tab } = useSearch({ from: '/_app/servers/$guildId/_manage/relations' });
    const link = { from: '/servers/$guildId/relations', to: '/servers/$guildId/relations', params: { guildId }, resetScroll: false } as const;
    return (
        <nav aria-label={tr('relations.levels')} className="-ml-2.5 flex items-center gap-0.5 text-sm">
            <Button asChild variant="link" className="h-11 gap-1 px-2.5 text-ink">
                <Link {...link} search={({ tab, days }) => ({ tab, days })}>
                    <ChevronLeft aria-hidden="true" />
                    {tab ? TAB_LABELS()[tab] : tr('relations.wholeServer')}
                </Link>
            </Button>
            <span aria-hidden="true">›</span>
            {person && (
                <>
                    <Button asChild variant="link" className="h-11 min-w-0 shrink px-2.5 text-ink">
                        <Link {...link} search={({ tab, days }) => ({ tab, days, person: person.id })}>
                            <span className="truncate">{person.name}</span>
                        </Link>
                    </Button>
                    <span aria-hidden="true">›</span>
                </>
            )}
            {/* ชื่อคนก่อนหน้ายาวแค่ไหนก็ต้องไม่บีบชื่อที่เปิดอยู่จนอ่านไม่ออก */}
            <span aria-current="page" className={cn('truncate px-2.5 font-semibold', person ? 'max-w-2/5 shrink-0' : 'min-w-0')}>
                {current}
            </span>
        </nav>
    );
}

export const TIER_LABELS = byLang((): Record<RelationTier, string> => ({
    1: tr('relations.faint'),
    2: tr('relations.acquainted'),
    3: tr('relations.close'),
    4: tr('relations.veryClose'),
}));

export function TierWord({ tier }: { tier: RelationTier }) {
    return (
        <span className="inline-flex items-center gap-2 whitespace-nowrap">
            <span className="inline-flex gap-0.5" aria-hidden="true">
                {[1, 2, 3, 4].map((step) => (
                    <span key={step} className={cn('size-1.5 rounded-full', step <= tier ? 'bg-ink' : 'bg-border')} />
                ))}
            </span>
            {TIER_LABELS()[tier]}
        </span>
    );
}

export function linkText({ voiceMinutes, chatExchanges }: Pick<RelationLink, 'voiceMinutes' | 'chatExchanges'>): string {
    return [
        voiceMinutes > 0 && tr('relations.voice3', { 0: formatMinutes(voiceMinutes) }),
        chatExchanges > 0 && tr('relations.chattedTimes', { 0: formatNumber(chatExchanges) }),
    ]
        .filter(Boolean)
        .join(' · ');
}

export const personName = (byId: BoardData['byId'], userId: string) => byId.get(userId)?.name ?? userId;

export function groupName({ kind, name, members }: BoardGroup, byId: BoardData['byId']): string {
    if (kind === 'circle') return tr('relations.circleOf', { 0: personName(byId, members[0]!), 1: personName(byId, members[1]!) });
    if (kind === 'loners') return tr('relations.loners');
    if (kind === 'none') return tr('relations.noCountedRole');
    if (kind === 'gone') return tr('relations.leftTheServer');
    return name ?? '';
}
