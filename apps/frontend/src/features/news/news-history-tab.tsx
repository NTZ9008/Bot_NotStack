import {
    NEWS_PRESETS,
    type GuildChannel,
    type GuildRole,
    type NewsPostDto,
    type NewsStatus,
} from '@notstack/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { newsListQuery, useNewsMutations } from '@/api/news';
import { channelLabel } from '@/components/channel-select';
import { useConfirm } from '@/components/confirm-dialog';
import {
    AlertTriangle,
    CalendarClock,
    CheckCircle2,
    Copy,
    FileText,
    Megaphone,
    Pencil,
    Pin,
    RefreshCw,
    Send,
    Trash2,
} from '@/components/icons';
import { PAGE_SIZE, Pagination } from '@/components/pagination';
import { SearchInput } from '@/components/search-input';
import { NewsHistoryListSkeleton } from '@/components/skeleton/guild-pages';
import { EmptyState, ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { errorMessage } from '@/lib/api';
import { formatDateTime, formatNumber } from '@/lib/format';
import { byLang, tr, trText, useT } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const STATUS_FILTERS = byLang((): { value: 'ALL' | NewsStatus; label: string }[] => [
    { value: 'ALL', label: tr('common.total') },
    { value: 'SCHEDULED', label: tr('news.statusScheduled') },
    { value: 'SENT', label: tr('news.statusSent') },
    { value: 'DRAFT', label: tr('news.statusDraft') },
    { value: 'FAILED', label: tr('news.statusFailed') },
]);

function NewsStatusBadge({ status }: { status: NewsStatus }) {
    const t = useT();
    switch (status) {
        case 'SENT':
            return (
                <Badge className="gap-1 bg-success/15 text-success">
                    <CheckCircle2 className="size-3" />
                    {t('news.statusSent')}
                </Badge>
            );
        case 'SCHEDULED':
            return (
                <Badge className="gap-1 bg-primary/15 text-primary">
                    <CalendarClock className="size-3" />
                    {t('news.statusScheduled')}
                </Badge>
            );
        case 'FAILED':
            return (
                <Badge variant="destructive" className="gap-1">
                    <AlertTriangle className="size-3" />
                    {t('news.statusFailed')}
                </Badge>
            );
        default:
            return (
                <Badge variant="secondary" className="gap-1">
                    <FileText className="size-3" />
                    {t('news.statusDraft')}
                </Badge>
            );
    }
}

export function NewsHistoryTab({
    guildId,
    channels,
    roles,
    onEditPost,
    onDuplicatePost,
}: {
    guildId: string;
    channels: GuildChannel[];
    roles: GuildRole[];
    onEditPost: (post: NewsPostDto) => void;
    onDuplicatePost: (post: NewsPostDto) => void;
}) {
    const t = useT();
    const confirm = useConfirm();
    const { sendExisting, remove } = useNewsMutations(guildId);

    const [status, setStatus] = useState<'ALL' | NewsStatus>('ALL');
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(PAGE_SIZE);
    const [searchText, setSearchText] = useState('');
    const debouncedSearch = useDebouncedValue(searchText, 300);

    const [sendingId, setSendingId] = useState<number | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<NewsPostDto | null>(null);

    const listQuery = useQuery(newsListQuery(guildId, { status, q: debouncedSearch, page, pageSize }));
    const data = listQuery.data;
    const pages = Math.max(1, Math.ceil((data?.total ?? 0) / (data?.pageSize ?? pageSize)));

    const roleMap = useMemo(() => new Map(roles.map((r) => [r.id, r.name])), [roles]);

    const mentionText = (post: NewsPostDto): string | null => {
        if (post.mentionType === 'everyone') return '@everyone';
        if (post.mentionType === 'here') return '@here';
        if (post.mentionType === 'role' && post.mentionRoleId) return `@${roleMap.get(post.mentionRoleId) ?? post.mentionRoleId}`;
        return null;
    };

    const toggleQuickFilter = (targetStatus: NewsStatus) => {
        setStatus((current) => (current === targetStatus ? 'ALL' : targetStatus));
        setPage(1);
    };

    const handleSendNow = async (post: NewsPostDto) => {
        const ok = await confirm({
            title: t('news.confirmSendNowTitle'),
            description: t('news.confirmSendNowDesc', { 0: post.title }),
            confirmText: t('news.sendIt'),
        });
        if (!ok) return;

        setSendingId(post.id);
        try {
            const res = await sendExisting.mutateAsync(post.id);
            toast.success(t('news.announcementSent'), {
                description: res.warning ?? t('news.yourAnnouncementHasBeenPostedTo'),
            });
        } catch (err) {
            toast.error(t('news.failedToSendAnnouncement'), { description: errorMessage(err) });
        } finally {
            setSendingId(null);
        }
    };

    const handleDeleteClick = async (post: NewsPostDto) => {
        if (post.status === 'SENT' && post.messageId) {
            setDeleteTarget(post);
            return;
        }
        const ok = await confirm({
            title: t('news.confirmDeleteTitle'),
            description: t('news.confirmDeleteDesc', { 0: post.title }),
            confirmText: t('common.delete'),
            destructive: true,
        });
        if (!ok) return;
        try {
            await remove.mutateAsync({ id: post.id, deleteDiscordMessage: false });
            toast.success(t('news.postDeleted'));
        } catch (err) {
            toast.error(t('news.deleteFailed'), { description: errorMessage(err) });
        }
    };

    const confirmSentDelete = async (deleteDiscordMessage: boolean) => {
        if (!deleteTarget) return;
        try {
            const res = await remove.mutateAsync({ id: deleteTarget.id, deleteDiscordMessage });
            toast.success(
                deleteDiscordMessage && res.discordDeleted ? t('news.postAndDiscordDeleted') : t('news.postDeleted'),
            );
            setDeleteTarget(null);
        } catch (err) {
            toast.error(t('news.deleteFailed'), { description: errorMessage(err) });
        }
    };

    const summary = data?.summary ?? { sent: 0, scheduled: 0, draft: 0, failed: 0 };
    const items = data?.items ?? [];

    const statCards: { statusKey: NewsStatus; label: string; value: number; icon: typeof CheckCircle2; accent: string }[] = [
        { statusKey: 'SENT', label: t('news.statusSent'), value: summary.sent, icon: CheckCircle2, accent: 'text-success' },
        { statusKey: 'SCHEDULED', label: t('news.statusScheduled'), value: summary.scheduled, icon: CalendarClock, accent: 'text-primary' },
        { statusKey: 'DRAFT', label: t('news.statusDraft'), value: summary.draft, icon: FileText, accent: 'text-muted-foreground' },
        { statusKey: 'FAILED', label: t('news.statusFailed'), value: summary.failed, icon: AlertTriangle, accent: 'text-destructive' },
    ];

    return (
        <div className="space-y-4">
            {/* แถบสถิติ 4 กล่อง — กดเพื่อกรองสถานะได้ทันที และคงอยู่ตลอดไม่กระพริบตอนเปลี่ยนตัวกรอง */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {statCards.map((stat) => {
                    const Icon = stat.icon;
                    const active = status === stat.statusKey;
                    return (
                        <button
                            key={stat.statusKey}
                            type="button"
                            onClick={() => toggleQuickFilter(stat.statusKey)}
                            className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-2xl"
                        >
                            <Card
                                size="sm"
                                className={cn(
                                    'transition-[box-shadow,background-color] hover:bg-accent/30',
                                    active && 'ring-2 ring-primary/60 bg-primary/5',
                                )}
                            >
                                <CardContent className="space-y-1">
                                    <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                                        <span className="truncate">{stat.label}</span>
                                        <Icon className={cn('size-3.5 shrink-0', stat.accent)} />
                                    </div>
                                    <div className={cn('text-2xl font-bold tabular-nums', stat.value > 0 && stat.accent)}>
                                        {formatNumber(stat.value)}
                                    </div>
                                </CardContent>
                            </Card>
                        </button>
                    );
                })}
            </div>

            {/* แถบตัวกรองและค้นหา — คงที่ตลอดไม่หลุด focus */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <ToggleGroup
                    type="single"
                    value={status}
                    onValueChange={(value) => {
                        if (!value) return;
                        setStatus(value as 'ALL' | NewsStatus);
                        setPage(1);
                    }}
                    variant="outline"
                    size="sm"
                >
                    {STATUS_FILTERS().map((item) => (
                        <ToggleGroupItem key={item.value} value={item.value}>
                            {item.label}
                        </ToggleGroupItem>
                    ))}
                </ToggleGroup>

                <div className="flex w-full items-center gap-2 sm:w-auto">
                    <SearchInput
                        className="flex-1 sm:w-64 sm:flex-initial"
                        placeholder={t('news.searchPostsPlaceholder')}
                        value={searchText}
                        onChange={(next) => {
                            setSearchText(next);
                            setPage(1);
                        }}
                    />
                    <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="shrink-0"
                        aria-label={t('common.refresh')}
                        disabled={listQuery.isFetching}
                        onClick={() => void listQuery.refetch()}
                    >
                        <RefreshCw className={listQuery.isFetching ? 'animate-spin' : undefined} />
                    </Button>
                </div>
            </div>

            {/* รายการประกาศ — แสดง skeleton เฉพาะโหลดครั้งแรกสุด, ตอนกรอง/เปลี่ยนหน้าใช้ transition นุ่มนวลไม่กระพริบ */}
            {listQuery.isLoading && !data ? (
                <NewsHistoryListSkeleton />
            ) : listQuery.error && !data ? (
                <ErrorState error={listQuery.error} onRetry={() => void listQuery.refetch()} />
            ) : items.length === 0 ? (
                <EmptyState icon={FileText} title={t('news.noPostsTitle')} description={t('news.noPostsDesc')} />
            ) : (
                <div className={cn('space-y-3 transition-opacity duration-150', listQuery.isPlaceholderData && 'opacity-60')}>
                    {items.map((post) => {
                        const preset = NEWS_PRESETS[post.type];
                        const mention = mentionText(post);
                        const chName = channelLabel(channels, post.channelId);
                        const canEditDiscord = post.status === 'SENT' && Boolean(post.messageId);

                        return (
                            <Card key={post.id} className="overflow-hidden py-0">
                                <div className="flex items-stretch">
                                    <div className="w-1.5 shrink-0" style={{ backgroundColor: post.color || preset.color }} />
                                    <CardContent className="min-w-0 flex-1 space-y-2.5 p-4">
                                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                                            <div className="min-w-0 flex-1 space-y-1.5">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <NewsStatusBadge status={post.status} />
                                                    <Badge variant="outline" className="text-xs font-normal">
                                                        {trText(preset.label)}
                                                    </Badge>
                                                    {chName && (
                                                        <Badge variant="outline" className="text-xs font-normal">
                                                            {chName}
                                                        </Badge>
                                                    )}
                                                    {mention && (
                                                        <Badge variant="secondary" className="text-xs font-normal">
                                                            {mention}
                                                        </Badge>
                                                    )}
                                                    {post.pinMessage && (
                                                        <Badge variant="secondary" className="gap-1 text-xs font-normal">
                                                            <Pin className="size-3" />
                                                            {t('news.pinShort')}
                                                        </Badge>
                                                    )}
                                                    {post.crosspost && (
                                                        <Badge variant="secondary" className="gap-1 text-xs font-normal">
                                                            <Megaphone className="size-3" />
                                                            {t('news.crosspostShort')}
                                                        </Badge>
                                                    )}
                                                </div>
                                                <h3 className="break-words text-base font-semibold leading-snug">
                                                    {preset.prefix} {post.title}
                                                </h3>
                                            </div>

                                            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                                                {post.status !== 'SENT' && (
                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        variant="default"
                                                        disabled={sendingId === post.id}
                                                        onClick={() => void handleSendNow(post)}
                                                    >
                                                        {sendingId === post.id ? <Spinner /> : <Send />}
                                                        {t('news.sendNowAction')}
                                                    </Button>
                                                )}
                                                {(canEditDiscord || post.status !== 'SENT') && (
                                                    <Button type="button" size="sm" variant="outline" onClick={() => onEditPost(post)}>
                                                        <Pencil />
                                                        {canEditDiscord ? t('news.editOnDiscord') : t('news.editAction')}
                                                    </Button>
                                                )}
                                                <Button type="button" size="sm" variant="ghost" onClick={() => onDuplicatePost(post)}>
                                                    <Copy />
                                                    {t('news.duplicate')}
                                                </Button>
                                                <Button
                                                    type="button"
                                                    size="icon-sm"
                                                    variant="ghost"
                                                    aria-label={t('common.delete')}
                                                    className="text-destructive hover:text-destructive"
                                                    onClick={() => void handleDeleteClick(post)}
                                                >
                                                    <Trash2 />
                                                </Button>
                                            </div>
                                        </div>

                                        <p className="line-clamp-2 whitespace-pre-line text-sm text-muted-foreground">{post.content}</p>

                                        {post.status === 'FAILED' && post.lastError && (
                                            <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                                                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                                                <span className="break-words">{post.lastError}</span>
                                            </div>
                                        )}

                                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
                                            {post.status === 'SCHEDULED' && post.scheduledAt && (
                                                <span>{t('news.scheduledFor', { 0: formatDateTime(post.scheduledAt) })}</span>
                                            )}
                                            {post.status === 'SENT' && post.sentAt && (
                                                <span>{t('news.sentAt', { 0: formatDateTime(post.sentAt) })}</span>
                                            )}
                                            {(post.status === 'DRAFT' || post.status === 'FAILED') && (
                                                <span>{t('news.updatedAt', { 0: formatDateTime(post.updatedAt) })}</span>
                                            )}
                                            {post.createdBy && <span>{t('news.createdBy', { 0: post.createdBy })}</span>}
                                        </div>
                                    </CardContent>
                                </div>
                            </Card>
                        );
                    })}
                </div>
            )}

            {data && data.total > 0 && (
                <Pagination
                    page={page}
                    pageCount={pages}
                    total={data.total}
                    pageSize={pageSize}
                    busy={listQuery.isPlaceholderData}
                    onPageChange={setPage}
                    onPageSizeChange={(next) => {
                        setPageSize(next);
                        setPage(1);
                    }}
                />
            )}

            <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{t('news.deleteSentTitle')}</DialogTitle>
                        <DialogDescription>{t('news.deleteSentDesc', { 0: deleteTarget?.title ?? '' })}</DialogDescription>
                    </DialogHeader>
                    <DialogFooter className="flex-col gap-2 sm:flex-row">
                        <Button type="button" variant="ghost" onClick={() => setDeleteTarget(null)} disabled={remove.isPending}>
                            {t('common.cancel')}
                        </Button>
                        <Button type="button" variant="outline" onClick={() => void confirmSentDelete(false)} disabled={remove.isPending}>
                            {t('news.deleteHistoryOnly')}
                        </Button>
                        <Button type="button" variant="destructive" onClick={() => void confirmSentDelete(true)} disabled={remove.isPending}>
                            {remove.isPending ? <Spinner /> : <Trash2 />}
                            {t('news.deleteAlsoDiscord')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
