import { tr } from '../../lib/i18n';
import { Spinner } from '@/components/ui/spinner';
import { Pagination, usePagedItems } from '@/components/pagination';
import { roundMoney, type FundMemberView, type FundTopicDetail } from '@notstack/shared';
import { formatBaht } from './money';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowUpDown, Banknote, Calendar, CheckCheck, History, Trash2, Users, X } from '@/components/icons';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { fundApi } from '@/api/fund';
import { guildRolesQuery } from '@/api/guilds';
import { useConfirm } from '@/components/confirm-dialog';
import { Field } from '@/components/field';
import { SearchInput } from '@/components/search-input';
import { EmptyState } from '@/components/states';
import { UserPicker } from '@/components/user-picker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useGuildId } from '@/hooks/use-guild';
import { cn } from '@/lib/utils';
import { PaidCell, TargetCell } from './member-cells';
import { ProgressBar } from './progress-bar';
import { STATUS_LABEL, onFundError, percent, useFundRefresh } from './utils';

// ==========================================
// 👥 รายชื่อ + เพิ่ม/ลบคน + เลือกหลายคน (Bulk Actions) + ค้นหา/กรอง/เรียงลำดับ
// ==========================================
type MemberFilter = 'all' | 'owing' | 'partial' | 'unpaid' | 'paid';
type MemberSort = 'default' | 'remaining_desc' | 'paid_desc' | 'name_asc';

export function MembersTab({
    topic,
    onPay,
    onBatchPay,
    onViewHistory,
}: {
    topic: FundTopicDetail;
    onPay: (member: FundMemberView | null) => void;
    onBatchPay?: (memberIds: number[]) => void;
    onViewHistory?: (memberId: number) => void;
}) {
    const guildId = useGuildId();
    const refresh = useFundRefresh();
    const confirm = useConfirm();
    const { data: roles = [] } = useQuery(guildRolesQuery(guildId));
    const [roleId, setRoleId] = useState('');
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState<MemberFilter>('all');
    const [sortBy, setSortBy] = useState<MemberSort>('default');
    const [selectedIds, setSelectedIds] = useState<number[]>([]);

    const paymentCountByMember = useMemo(() => {
        const map = new Map<number, number>();
        for (const p of topic.payments) {
            map.set(p.memberId, (map.get(p.memberId) ?? 0) + 1);
        }
        return map;
    }, [topic.payments]);

    const add = useMutation({
        mutationFn: (input: { userIds?: string[]; roleId?: string }) => fundApi.addMembers(guildId, topic.id, input),
        onSuccess: (res) => {
            toast.success(res.message ?? tr('funds.memberAdded'));
            setRoleId('');
            void refresh();
        },
        onError: onFundError,
    });

    const payFull = useMutation({
        mutationFn: (member: FundMemberView) =>
            fundApi.addPayment(guildId, topic.id, { memberId: member.id, amount: member.remaining, note: tr('funds.paidInFull') }),
        onSuccess: () => {
            toast.success(tr('funds.markedAsFullyPaid'));
            void refresh();
        },
        onError: onFundError,
    });
    const payingMemberId = payFull.isPending ? payFull.variables?.id : undefined;

    const bulkPayFull = useMutation({
        mutationFn: async (membersToPay: FundMemberView[]) => {
            for (const m of membersToPay) {
                if (m.remaining > 0) {
                    await fundApi.addPayment(guildId, topic.id, { memberId: m.id, amount: m.remaining, note: tr('funds.paidInFull') });
                }
            }
        },
        onSuccess: (_, membersToPay) => {
            toast.success(tr('funds.markedPeopleAsFullyPaid', { 0: membersToPay.length }));
            setSelectedIds([]);
            void refresh();
        },
        onError: onFundError,
    });

    const remove = async (member: FundMemberView) => {
        const ok = await confirm({
            title: tr('funds.removeMemberFromTopic'),
            description:
                member.paid > 0
                    ? tr('funds.hasPaymentsTotalingThoseWillBe', { 0: member.displayName, 1: formatBaht(member.paid) })
                    : tr('funds.removeFrom', { 0: member.displayName, 1: topic.name }),
            confirmText: tr('common.deleted'),
            destructive: true,
        });
        if (!ok) return;
        try {
            await fundApi.removeMember(guildId, topic.id, member.id);
            setSelectedIds((prev) => prev.filter((id) => id !== member.id));
            toast.success(tr('funds.memberRemoved'));
            void refresh();
        } catch (err) {
            onFundError(err);
        }
    };

    const counts = useMemo(() => {
        let paid = 0;
        let partial = 0;
        let unpaid = 0;
        for (const m of topic.members) {
            if (m.status === 'paid') paid++;
            else if (m.status === 'partial') partial++;
            else unpaid++;
        }
        return { paid, partial, unpaid, owing: partial + unpaid };
    }, [topic.members]);

    const filteredMembers = useMemo(() => {
        const q = search.trim().toLowerCase();
        const filtered = topic.members.filter((m) => {
            if (statusFilter === 'paid' && m.status !== 'paid') return false;
            if (statusFilter === 'owing' && m.status === 'paid') return false;
            if (statusFilter === 'partial' && m.status !== 'partial') return false;
            if (statusFilter === 'unpaid' && m.status !== 'unpaid') return false;
            if (q && !m.displayName.toLowerCase().includes(q) && !m.userId.includes(q)) return false;
            return true;
        });

        if (sortBy === 'remaining_desc') {
            return [...filtered].sort((a, b) => b.remaining - a.remaining);
        }
        if (sortBy === 'paid_desc') {
            return [...filtered].sort((a, b) => b.paid - a.paid);
        }
        if (sortBy === 'name_asc') {
            return [...filtered].sort((a, b) => a.displayName.localeCompare(b.displayName, 'th'));
        }
        return filtered;
    }, [topic.members, search, statusFilter, sortBy]);
    const memberPage = usePagedItems(filteredMembers, { resetKey: `${search}:${statusFilter}:${sortBy}` });

    const validSelectedIds = useMemo(() => {
        const memberIdSet = new Set(topic.members.map((m) => m.id));
        return selectedIds.filter((id) => memberIdSet.has(id));
    }, [topic.members, selectedIds]);

    const selectedMembers = useMemo(() => topic.members.filter((m) => validSelectedIds.includes(m.id)), [topic.members, validSelectedIds]);
    const selectedUnpaidMembers = useMemo(() => selectedMembers.filter((m) => m.remaining > 0), [selectedMembers]);
    const selectedRemainingTotal = useMemo(() => roundMoney(selectedUnpaidMembers.reduce((sum, m) => sum + m.remaining, 0)), [selectedUnpaidMembers]);

    const allFilteredSelected = filteredMembers.length > 0 && filteredMembers.every((m) => validSelectedIds.includes(m.id));

    const toggleSelectAllFiltered = () => {
        if (allFilteredSelected) {
            const filteredIdSet = new Set(filteredMembers.map((m) => m.id));
            setSelectedIds((prev) => prev.filter((id) => !filteredIdSet.has(id)));
        } else {
            const merged = new Set([...validSelectedIds, ...filteredMembers.map((m) => m.id)]);
            setSelectedIds([...merged]);
        }
    };

    const toggleMember = (id: number) => {
        setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    };

    // คลิกเดียวบันทึกเงินเข้าระบบ — ถามยืนยันแบบเดียวกับ "จ่ายครบหลายคน" กันกดพลาด
    const handlePayFull = async (member: FundMemberView) => {
        const ok = await confirm({
            title: tr('funds.markMemberAsFullyPaid', { 0: member.displayName }),
            description: tr('funds.aPaymentWillBeRecordedFor', { 0: formatBaht(member.remaining) }),
            confirmText: tr('funds.markFullyPaid', { 0: formatBaht(member.remaining) }),
        });
        if (ok) payFull.mutate(member);
    };

    const handleBulkPayFull = async () => {
        if (selectedUnpaidMembers.length === 0) return;
        const ok = await confirm({
            title: tr('funds.markPeopleAsFullyPaid', { 0: selectedUnpaidMembers.length }),
            description: tr('funds.aPaymentWillBeRecordedFor', { 0: formatBaht(selectedRemainingTotal) }),
            confirmText: tr('funds.markFullyPaid', { 0: formatBaht(selectedRemainingTotal) }),
        });
        if (!ok) return;
        bulkPayFull.mutate(selectedUnpaidMembers);
    };

    return (
        <div className="min-w-0 space-y-3">
            {!topic.closed && (
                <div className="grid grid-cols-1 gap-2.5 rounded-xl border bg-muted/15 p-3 md:grid-cols-2">
                    <Field label={tr('funds.addAMember')}>
                        <UserPicker
                            keepSelection={false}
                            placeholder={tr('funds.typeANameOrUsernameTo')}
                            exclude={topic.members.map((m) => m.userId)}
                            onSelect={(user) => add.mutate({ userIds: [user.userId] })}
                        />
                    </Field>
                    <Field label={tr('funds.addEveryoneWithARole')}>
                        <div className="flex flex-col gap-2 sm:flex-row">
                            <Select value={roleId} onValueChange={setRoleId}>
                                <SelectTrigger className="w-full min-w-0 sm:flex-1">
                                    <SelectValue placeholder={tr('funds.pickAServerRole')} />
                                </SelectTrigger>
                                <SelectContent className="max-h-80">
                                    {roles.map((role) => (
                                        <SelectItem key={role.id} value={role.id}>
                                            @{role.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <Button
                                variant="outline"
                                className="w-full shrink-0 sm:w-auto"
                                disabled={!roleId || add.isPending}
                                onClick={() => add.mutate({ roleId })}
                            >
                                {add.isPending ? <Spinner /> : <Users />} {tr('funds.addWholeRole')}
                            </Button>
                        </div>
                    </Field>
                </div>
            )}

            {topic.members.length === 0 ? (
                <EmptyState>{tr('funds.noOneInThisTopicYet')}</EmptyState>
            ) : (
                <>
                    <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                        <div className="flex flex-wrap items-center gap-1.5">
                            {(
                                [
                                    ['all', tr('funds.all2', { 0: topic.members.length })],
                                    ['owing', tr('funds.outstanding3', { 0: counts.owing })],
                                    ...(counts.partial > 0 ? ([['partial', tr('funds.partiallyPaid2', { 0: counts.partial })]] as const) : []),
                                    ...(counts.unpaid > 0 ? ([['unpaid', tr('funds.unpaid2', { 0: counts.unpaid })]] as const) : []),
                                    ['paid', tr('funds.fullyPaid3', { 0: counts.paid })],
                                ] as const
                            ).map(([value, label]) => (
                                <Button
                                    key={value}
                                    type="button"
                                    size="xs"
                                    variant={statusFilter === value ? 'default' : 'outline'}
                                    onClick={() => setStatusFilter(value)}
                                >
                                    {label}
                                </Button>
                            ))}
                        </div>

                        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                            <SearchInput value={search} onChange={setSearch} placeholder={tr('funds.searchNameOrUserId')} className="w-full sm:w-56" />
                            <Select value={sortBy} onValueChange={(v) => setSortBy(v as MemberSort)}>
                                <SelectTrigger aria-label={tr('common.sortBy')} className="h-8 w-full text-xs sm:w-40">
                                    <ArrowUpDown className="mr-1 size-3 shrink-0 text-muted-foreground" />
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="default">{tr('funds.orderAdded')}</SelectItem>
                                    <SelectItem value="remaining_desc">{tr('funds.mostOutstanding')}</SelectItem>
                                    <SelectItem value="paid_desc">{tr('funds.mostPaid')}</SelectItem>
                                    <SelectItem value="name_asc">{tr('funds.nameAZ')}</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    {!topic.closed && validSelectedIds.length > 0 && (
                        <div className="flex flex-col gap-2 rounded-xl border border-primary/30 bg-primary/8 px-3 py-2.5 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-3.5 sm:py-2">
                            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                                <span className="font-semibold text-primary">
                                    {tr('funds.selected')} {validSelectedIds.length} {tr('common.people')}
                                </span>
                                {selectedUnpaidMembers.length > 0 && (
                                    <span className="text-muted-foreground tabular-nums">
                                        {tr('funds.outstanding')} {selectedUnpaidMembers.length} {tr('funds.peopleTotal')}{' '}
                                        <span className="font-semibold text-warning">{formatBaht(selectedRemainingTotal)}</span>)
                                    </span>
                                )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                                {selectedUnpaidMembers.length > 0 && (
                                    <Button type="button" size="xs" disabled={bulkPayFull.isPending} onClick={() => void handleBulkPayFull()}>
                                        {bulkPayFull.isPending ? <Spinner /> : <CheckCheck />}
                                        {tr('funds.markEveryoneSelectedAsPaid')}
                                        {formatBaht(selectedRemainingTotal)})
                                    </Button>
                                )}
                                {onBatchPay && (
                                    <Button type="button" size="xs" variant="outline" onClick={() => onBatchPay(validSelectedIds)}>
                                        <Calendar /> {tr('funds.recordForAPeriod')}
                                        {validSelectedIds.length} {tr('funds.people')}
                                    </Button>
                                )}
                                <Button type="button" size="xs" variant="ghost" onClick={() => setSelectedIds([])}>
                                    <X /> {tr('common.clearSelection')}
                                </Button>
                            </div>
                        </div>
                    )}

                    {filteredMembers.length === 0 ? (
                        <EmptyState>{tr('funds.noMembersMatchYourFilters')}</EmptyState>
                    ) : (
                        <>
                            {/* มุมมองการ์ดสำหรับหน้าจอมือถือ (< md) */}
                            <div className="space-y-2.5 md:hidden">
                                {!topic.closed && (
                                    <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2 text-xs">
                                        <label className="flex cursor-pointer items-center gap-2 font-medium text-muted-foreground">
                                            <Checkbox
                                                checked={allFilteredSelected}
                                                onCheckedChange={toggleSelectAllFiltered}
                                                aria-label={tr('funds.selectAllInList')}
                                            />
                                            <span>
                                                {tr('funds.selectAllInList2')}
                                                {filteredMembers.length} {tr('funds.people')}
                                            </span>
                                        </label>
                                        {validSelectedIds.length > 0 && (
                                            <span className="font-semibold text-primary">
                                                {tr('common.select2')} {validSelectedIds.length} {tr('common.people')}
                                            </span>
                                        )}
                                    </div>
                                )}

                                {memberPage.pageItems.map((m) => {
                                    const isPayingThis = payingMemberId === m.id;
                                    const isSelected = validSelectedIds.includes(m.id);
                                    const payCount = paymentCountByMember.get(m.id) ?? 0;
                                    const pct = percent(m.paid, m.target);

                                    return (
                                        <div
                                            key={m.id}
                                            className={cn(
                                                'space-y-2.5 rounded-xl border p-3 transition-colors',
                                                isSelected ? 'border-primary/40 bg-primary/5' : 'bg-card/50',
                                            )}
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                                    {!topic.closed && (
                                                        <Checkbox
                                                            checked={isSelected}
                                                            onCheckedChange={() => toggleMember(m.id)}
                                                            aria-label={tr('funds.select', { 0: m.displayName })}
                                                        />
                                                    )}
                                                    <img src={m.avatar} alt="" className="size-9 shrink-0 rounded-full object-cover ring-1 ring-border" />
                                                    <div className="min-w-0 flex-1">
                                                        <p className="truncate text-sm font-medium">{m.displayName}</p>
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <p className="truncate font-mono text-[11px] text-muted-foreground">{m.userId}</p>
                                                            {payCount > 0 && onViewHistory && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => onViewHistory(m.id)}
                                                                    className="inline-flex items-center gap-0.5 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-primary/15 hover:text-primary"
                                                                    title={tr('funds.viewThisPersonsTransferHistory')}
                                                                >
                                                                    <History className="size-2.5" /> {payCount} {tr('funds.times')}
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                                <Badge variant="outline" className={cn('shrink-0', STATUS_LABEL()[m.status].className)}>
                                                    {STATUS_LABEL()[m.status].text}
                                                </Badge>
                                            </div>

                                            <div className="grid grid-cols-3 gap-2 rounded-lg border bg-muted/20 p-2 text-xs">
                                                <div className="min-w-0 space-y-0.5">
                                                    <p className="text-[10px] text-muted-foreground">{tr('funds.due2')}</p>
                                                    <div className="text-xs font-medium">
                                                        <TargetCell topic={topic} member={m} />
                                                    </div>
                                                </div>
                                                <div className="min-w-0 space-y-0.5">
                                                    <p className="text-[10px] text-muted-foreground">{tr('funds.paid')}</p>
                                                    <div className="text-xs">
                                                        <PaidCell topic={topic} member={m} align="left" showProgress={false} />
                                                    </div>
                                                </div>
                                                <div className="min-w-0 space-y-0.5 text-right">
                                                    <p className="text-[10px] text-muted-foreground">{tr('funds.outstanding2')}</p>
                                                    <p
                                                        className={cn(
                                                            'py-0.5 text-xs tabular-nums',
                                                            m.remaining > 0 ? 'font-semibold text-warning' : 'text-muted-foreground',
                                                        )}
                                                    >
                                                        {m.remaining > 0 ? formatBaht(m.remaining) : '—'}
                                                    </p>
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-2">
                                                <ProgressBar value={pct} className="h-1.5 flex-1" />
                                                <span className="shrink-0 text-[11px] font-medium text-muted-foreground tabular-nums">{pct}%</span>
                                            </div>

                                            {!topic.closed && (
                                                <div className="flex items-center justify-end gap-1.5 pt-0.5">
                                                    <Button size="xs" variant="outline" className="flex-1" disabled={topic.closed} onClick={() => onPay(m)}>
                                                        <Banknote /> {tr('funds.receive')}
                                                    </Button>
                                                    {m.remaining > 0 && (
                                                        <Button
                                                            size="xs"
                                                            variant="secondary"
                                                            className="flex-1 border-success/30 bg-success/10 text-success hover:bg-success/20"
                                                            disabled={topic.closed || payFull.isPending}
                                                            onClick={() => void handlePayFull(m)}
                                                            title={tr('funds.recordReceiptOfOutstanding', { 0: formatBaht(m.remaining) })}
                                                        >
                                                            {isPayingThis ? <Spinner /> : <CheckCheck />} {tr('funds.paidInFull')}
                                                        </Button>
                                                    )}
                                                    <Button
                                                        size="icon-xs"
                                                        variant="ghost"
                                                        aria-label={tr('funds.remove')}
                                                        title={tr('funds.removeFromTopic')}
                                                        disabled={topic.closed}
                                                        onClick={() => void remove(m)}
                                                    >
                                                        <Trash2 className="text-destructive" />
                                                    </Button>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>

                            {/* มุมมองตารางสำหรับหน้าจอแท็บเล็ตและเดสก์ท็อป (md+) */}
                            <div className="hidden overflow-x-auto rounded-xl border md:block">
                                <table className="w-full text-sm">
                                    <thead className="bg-muted/40 text-xs text-muted-foreground">
                                        <tr>
                                            {!topic.closed && (
                                                <th className="w-9 px-3 py-2.5 text-center">
                                                    <Checkbox
                                                        checked={allFilteredSelected}
                                                        onCheckedChange={toggleSelectAllFiltered}
                                                        aria-label={tr('funds.selectAllInList')}
                                                    />
                                                </th>
                                            )}
                                            <th className="px-3 py-2.5 text-left font-medium">{tr('common.member')}</th>
                                            <th className="px-3 py-2.5 text-left font-medium">{tr('funds.dueClickToEdit')}</th>
                                            <th className="px-3 py-2.5 text-right font-medium">{tr('funds.paidClickToEdit')}</th>
                                            <th className="px-3 py-2.5 text-right font-medium">{tr('funds.outstanding2')}</th>
                                            <th className="px-3 py-2.5 text-left font-medium">{tr('common.status')}</th>
                                            <th className="px-3 py-2.5 text-right font-medium">{tr('common.actions')}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {memberPage.pageItems.map((m) => {
                                            const isPayingThis = payingMemberId === m.id;
                                            const isSelected = validSelectedIds.includes(m.id);
                                            const payCount = paymentCountByMember.get(m.id) ?? 0;

                                            return (
                                                <tr key={m.id} className={cn('border-t transition-colors hover:bg-muted/20', isSelected && 'bg-primary/5')}>
                                                    {!topic.closed && (
                                                        <td className="px-3 py-2.5 text-center">
                                                            <Checkbox
                                                                checked={isSelected}
                                                                onCheckedChange={() => toggleMember(m.id)}
                                                                aria-label={tr('funds.select', { 0: m.displayName })}
                                                            />
                                                        </td>
                                                    )}
                                                    <td className="px-3 py-2.5">
                                                        <div className="flex items-center gap-2.5">
                                                            <img src={m.avatar} alt="" className="size-8 rounded-full object-cover ring-1 ring-border" />
                                                            <div className="min-w-0">
                                                                <p className="truncate font-medium">{m.displayName}</p>
                                                                <div className="flex items-center gap-1.5">
                                                                    <p className="truncate font-mono text-[11px] text-muted-foreground">{m.userId}</p>
                                                                    {payCount > 0 && onViewHistory && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => onViewHistory(m.id)}
                                                                            className="inline-flex items-center gap-0.5 rounded bg-muted px-1.5 py-0.2 text-[10px] text-muted-foreground transition-colors hover:bg-primary/15 hover:text-primary"
                                                                            title={tr('funds.viewThisPersonsTransferHistory')}
                                                                        >
                                                                            <History className="size-2.5" /> {payCount} {tr('funds.times')}
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        <TargetCell topic={topic} member={m} />
                                                    </td>
                                                    <td className="px-3 py-2.5 text-right">
                                                        <PaidCell topic={topic} member={m} />
                                                    </td>
                                                    <td
                                                        className={cn(
                                                            'px-3 py-2.5 text-right tabular-nums',
                                                            m.remaining > 0 ? 'font-semibold text-warning' : 'text-muted-foreground',
                                                        )}
                                                    >
                                                        {m.remaining > 0 ? formatBaht(m.remaining) : '—'}
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        <Badge variant="outline" className={STATUS_LABEL()[m.status].className}>
                                                            {STATUS_LABEL()[m.status].text}
                                                        </Badge>
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        <div className="flex justify-end gap-1">
                                                            <Button size="xs" variant="outline" disabled={topic.closed} onClick={() => onPay(m)}>
                                                                <Banknote /> {tr('funds.receive')}
                                                            </Button>
                                                            {m.remaining > 0 && (
                                                                <Button
                                                                    size="xs"
                                                                    variant="secondary"
                                                                    className="border-success/30 bg-success/10 text-success hover:bg-success/20"
                                                                    disabled={topic.closed || payFull.isPending}
                                                                    onClick={() => void handlePayFull(m)}
                                                                    title={tr('funds.recordReceiptOfOutstanding', { 0: formatBaht(m.remaining) })}
                                                                >
                                                                    {isPayingThis ? <Spinner /> : <CheckCheck />} {tr('funds.paidInFull')}
                                                                </Button>
                                                            )}
                                                            <Button
                                                                size="icon-xs"
                                                                variant="ghost"
                                                                aria-label={tr('funds.remove')}
                                                                title={tr('funds.removeFromTopic')}
                                                                disabled={topic.closed}
                                                                onClick={() => void remove(m)}
                                                            >
                                                                <Trash2 className="text-destructive" />
                                                            </Button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                            <Pagination {...memberPage.pagination} />
                        </>
                    )}
                </>
            )}
        </div>
    );
}
