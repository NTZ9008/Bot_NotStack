import type { RelationBoard, RelationLink, RelationPerson, RelationPresence, RelationPresenceStatus, RelationTier } from '@notstack/shared';
import { X } from '@/components/icons';
import { fallbackAvatar, formatMinutes, formatNumber } from '@/lib/format';
import { byLang, tr } from '@/lib/i18n';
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

export const STATUS_DOT: Record<RelationPresenceStatus, string> = {
    online: 'bg-success',
    idle: 'bg-warning',
    dnd: 'bg-destructive',
    offline: 'bg-muted-foreground',
};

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
            aria-label={label}
            onClick={onClick}
            className="flex min-h-11 max-w-full items-center gap-2 rounded-full border bg-card py-1 pr-3 pl-1.5 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring"
        >
            <Face person={data.byId.get(userId)} userId={userId} presence={data.presences[userId]} className="size-7.5" />
            <span className="truncate">{personName(data.byId, userId)}</span>
        </button>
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
