import {
    HEX_COLOR_RE,
    NEWS_DEFAULT_FOOTER,
    NEWS_LIMITS,
    NEWS_PRESETS,
    isHttpUrl,
    type NewsMentionType,
    type NewsPostDto,
    type NewsTemplateDto,
    type NewsType,
} from '@notstack/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { guildChannelsQuery, guildRolesQuery } from '@/api/guilds';
import { newsListQuery, newsTemplatesQuery, useNewsMutations } from '@/api/news';
import { ChannelSelect } from '@/components/channel-select';
import { ColorField } from '@/components/color-field';
import { useConfirm } from '@/components/confirm-dialog';
import { DateTimeInput } from '@/components/date-time-input';
import { Field } from '@/components/field';
import { Bookmark, CalendarClock, FileText, Pencil, Save, Send, X } from '@/components/icons';
import { PageHeader } from '@/components/page-header';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { applyMarkdown, MarkdownToolbar, type MarkdownAction } from '@/features/news/markdown-toolbar';
import { NewsHistoryTab } from '@/features/news/news-history-tab';
import { NewsPreview } from '@/features/news/news-preview';
import { NewsTemplatesTab } from '@/features/news/news-templates-tab';
import {
    createEmptyNewsForm,
    formFromNewsPost,
    formFromNewsTemplate,
    hasNewsFormContent,
    type NewsFormState,
} from '@/features/news/news-types';
import { useGuild } from '@/hooks/use-guild';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes';
import { errorMessage } from '@/lib/api';
import { tr, trText, useT } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export const Route = createFileRoute('/_app/servers/$guildId/_manage/news')({
    loader: ({ context, params }) =>
        Promise.all([
            context.queryClient.ensureQueryData(newsListQuery(params.guildId)).catch(() => undefined),
            context.queryClient.ensureQueryData(newsTemplatesQuery(params.guildId)).catch(() => undefined),
            context.queryClient.ensureQueryData(guildChannelsQuery(params.guildId)).catch(() => undefined),
            context.queryClient.ensureQueryData(guildRolesQuery(params.guildId)).catch(() => undefined),
        ]),
    component: NewsPage,
});

const SHORTCUTS: Record<string, MarkdownAction> = { b: 'bold', i: 'italic', u: 'underline' };
const NO_ROLE = '__none__';

function NewsPage() {
    const guild = useGuild();
    return <NewsWorkspace key={guild.id} guildId={guild.id} guildName={guild.name} />;
}

function NewsWorkspace({ guildId, guildName }: { guildId: string; guildName: string }) {
    const t = useT();
    const confirm = useConfirm();

    const { data: channels = [] } = useQuery(guildChannelsQuery(guildId));
    const { data: roles = [] } = useQuery(guildRolesQuery(guildId));
    const { data: overviewData } = useQuery(newsListQuery(guildId));
    const { data: templatesData } = useQuery(newsTemplatesQuery(guildId));
    const { send, createDraftOrSchedule, update, sendExisting, saveTemplate } = useNewsMutations(guildId);

    const defaultChannelId = overviewData?.defaultChannelId ?? '';
    const sendableChannels = useMemo(() => channels.filter((ch) => ch.sendable), [channels]);
    const assignableRoles = roles;
    const templates = templatesData?.templates ?? [];

    const [activeTab, setActiveTab] = useState<'compose' | 'history' | 'templates'>('compose');
    const [form, setForm] = useState<NewsFormState>(() => createEmptyNewsForm(''));
    const [editingPost, setEditingPost] = useState<NewsPostDto | null>(null);
    const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
    const [templateName, setTemplateName] = useState('');

    const textarea = useRef<HTMLTextAreaElement>(null);
    const pendingSelection = useRef<[number, number] | null>(null);

    const isEditingSent = editingPost?.status === 'SENT';
    const isBusy = send.isPending || sendExisting.isPending || createDraftOrSchedule.isPending || update.isPending;

    useUnsavedChangesGuard(hasNewsFormContent(form) && !isEditingSent, {
        title: tr('news.discardTheUnsentAnnouncement'),
        description: tr('news.theAnnouncementForHasntBeenSent', { 0: guildName }),
        confirmText: tr('news.discardMessage'),
        destructive: true,
    });

    useLayoutEffect(() => {
        if (pendingSelection.current && textarea.current) {
            textarea.current.setSelectionRange(...pendingSelection.current);
            pendingSelection.current = null;
        }
    }, [form.content]);

    const apply = (action: MarkdownAction) => {
        const area = textarea.current;
        if (!area) return;
        const result = applyMarkdown(form.content, area.selectionStart, area.selectionEnd, action);
        pendingSelection.current = result.selection;
        setForm((f) => ({ ...f, content: result.value }));
    };

    const resetComposer = () => {
        setEditingPost(null);
        setForm(createEmptyNewsForm(''));
    };

    const effectiveChannelId = form.channelId || defaultChannelId;
    const imageOk = !form.imageUrl.trim() || isHttpUrl(form.imageUrl.trim());
    const thumbnailOk = !form.thumbnailUrl.trim() || isHttpUrl(form.thumbnailUrl.trim());

    const validateCommon = (requireChannel: boolean): boolean => {
        const title = form.title.trim();
        const content = form.content.trim();
        if (!title || !content) {
            toast.warning(tr('common.missingInformation'), { description: tr('news.pleaseFillInTheTitleAnd') });
            return false;
        }
        if (content.length > NEWS_LIMITS.content) {
            toast.warning(tr('news.contentTooLong'), {
                description: tr('news.discordAcceptsUpToCharactersCurrently', { 0: NEWS_LIMITS.content, 1: content.length }),
            });
            return false;
        }
        if (requireChannel && !effectiveChannelId) {
            toast.warning(tr('common.missingInformation'), { description: tr('news.pleasePickAChannel') });
            return false;
        }
        if (form.mentionType === 'role' && !form.mentionRoleId) {
            toast.warning(tr('common.missingInformation'), { description: tr('news.pleasePickARole') });
            return false;
        }
        if (!imageOk) {
            toast.warning(tr('news.theImageUrlMustStartWith'));
            return false;
        }
        if (!thumbnailOk) {
            toast.warning(tr('news.theThumbnailUrlMustStartWith'));
            return false;
        }
        return true;
    };

    const buildPayloadFields = () => ({
        type: form.type,
        channelId: effectiveChannelId || undefined,
        mentionType: form.mentionType,
        mentionRoleId: form.mentionType === 'role' ? form.mentionRoleId || null : null,
        title: form.title.trim(),
        content: form.content.trim(),
        color: HEX_COLOR_RE.test(form.color) ? form.color : NEWS_PRESETS[form.type].color,
        footer: form.footer.trim() || undefined,
        authorName: form.authorName.trim() || undefined,
        imageUrl: form.imageUrl.trim() || undefined,
        thumbnailUrl: form.thumbnailUrl.trim() || undefined,
        pinMessage: form.pinMessage,
        crosspost: form.crosspost,
    });

    const handlePrimarySubmit = async () => {
        if (editingPost && isEditingSent) {
            if (!validateCommon(false)) return;
            const ok = await confirm({
                title: t('news.confirmUpdateSentTitle'),
                description: t('news.confirmUpdateSentDesc'),
                confirmText: t('news.updateOnDiscord'),
            });
            if (!ok) return;
            try {
                await update.mutateAsync({
                    id: editingPost.id,
                    input: {
                        type: form.type,
                        mentionType: form.mentionType,
                        mentionRoleId: form.mentionType === 'role' ? form.mentionRoleId || null : null,
                        title: form.title.trim(),
                        content: form.content.trim(),
                        color: HEX_COLOR_RE.test(form.color) ? form.color : NEWS_PRESETS[form.type].color,
                        footer: form.footer.trim(),
                        authorName: form.authorName.trim(),
                        imageUrl: form.imageUrl.trim(),
                        thumbnailUrl: form.thumbnailUrl.trim(),
                    },
                });
                toast.success(t('news.updatedOnDiscord'));
                resetComposer();
                setActiveTab('history');
            } catch (err) {
                toast.error(t('news.updateFailed'), { description: errorMessage(err) });
            }
            return;
        }

        if (form.deliveryMode === 'schedule') {
            if (!validateCommon(true)) return;
            if (!form.scheduledAt) {
                toast.warning(tr('common.missingInformation'), { description: t('news.pleasePickScheduleTime') });
                return;
            }
            try {
                if (editingPost) {
                    await update.mutateAsync({
                        id: editingPost.id,
                        input: {
                            ...buildPayloadFields(),
                            status: 'SCHEDULED',
                            scheduledAt: form.scheduledAt,
                        },
                    });
                    toast.success(t('news.scheduleUpdated'));
                } else {
                    await createDraftOrSchedule.mutateAsync({
                        ...buildPayloadFields(),
                        status: 'SCHEDULED',
                        scheduledAt: form.scheduledAt,
                    });
                    toast.success(t('news.scheduledSuccess'));
                }
                resetComposer();
                setActiveTab('history');
            } catch (err) {
                toast.error(t('news.scheduleFailed'), { description: errorMessage(err) });
            }
            return;
        }

        if (!validateCommon(true)) return;
        const ok = await confirm({
            title: tr('news.sendThisAnnouncement'),
            description: tr('news.thisMessageWillBeSentRight', { 0: guildName }),
            confirmText: tr('news.sendIt'),
        });
        if (!ok) return;
        try {
            if (editingPost) {
                await update.mutateAsync({ id: editingPost.id, input: { ...buildPayloadFields(), status: 'DRAFT', scheduledAt: null } });
                const res = await sendExisting.mutateAsync(editingPost.id);
                toast.success(tr('news.announcementSent'), { description: res.warning ?? tr('news.yourAnnouncementHasBeenPostedTo') });
            } else {
                const res = await send.mutateAsync(buildPayloadFields());
                toast.success(tr('news.announcementSent'), { description: res.warning ?? tr('news.yourAnnouncementHasBeenPostedTo') });
            }
            resetComposer();
        } catch (err) {
            toast.error(tr('news.failedToSendAnnouncement'), { description: errorMessage(err) });
        }
    };

    const handleSaveDraft = async () => {
        if (!validateCommon(false)) return;
        try {
            if (editingPost && !isEditingSent) {
                await update.mutateAsync({
                    id: editingPost.id,
                    input: {
                        ...buildPayloadFields(),
                        status: 'DRAFT',
                        scheduledAt: null,
                    },
                });
                toast.success(t('news.draftUpdated'));
            } else {
                await createDraftOrSchedule.mutateAsync({
                    ...buildPayloadFields(),
                    status: 'DRAFT',
                    scheduledAt: null,
                });
                toast.success(t('news.draftSaved'));
            }
            resetComposer();
            setActiveTab('history');
        } catch (err) {
            toast.error(t('news.draftSaveFailed'), { description: errorMessage(err) });
        }
    };

    const handleSaveTemplate = async () => {
        const trimmedName = templateName.trim();
        if (!trimmedName) {
            toast.warning(t('news.pleaseEnterTemplateName'));
            return;
        }
        if (!imageOk || !thumbnailOk) {
            toast.warning(t('news.theImageUrlMustStartWith'));
            return;
        }
        try {
            await saveTemplate.mutateAsync({
                name: trimmedName,
                type: form.type,
                channelId: form.channelId || undefined,
                mentionType: form.mentionType,
                mentionRoleId: form.mentionType === 'role' ? form.mentionRoleId || null : null,
                title: form.title.trim(),
                content: form.content.trim(),
                color: HEX_COLOR_RE.test(form.color) ? form.color : NEWS_PRESETS[form.type].color,
                footer: form.footer.trim(),
                authorName: form.authorName.trim(),
                imageUrl: form.imageUrl.trim(),
                thumbnailUrl: form.thumbnailUrl.trim(),
                pinMessage: form.pinMessage,
                crosspost: form.crosspost,
            });
            toast.success(t('news.templateSaved'));
            setTemplateName('');
            setTemplateDialogOpen(false);
        } catch (err) {
            toast.error(t('news.templateSaveFailed'), { description: errorMessage(err) });
        }
    };

    const handleLoadTemplate = (template: NewsTemplateDto) => {
        setEditingPost(null);
        setForm(formFromNewsTemplate(template, defaultChannelId));
        setActiveTab('compose');
        toast.success(t('news.templateLoaded', { 0: template.name }));
    };

    const handleEditPost = (post: NewsPostDto) => {
        setEditingPost(post);
        setForm(formFromNewsPost(post));
        setActiveTab('compose');
    };

    const handleDuplicatePost = (post: NewsPostDto) => {
        setEditingPost(null);
        const copy = formFromNewsPost(post);
        copy.deliveryMode = 'now';
        setForm(copy);
        setActiveTab('compose');
        toast.info(t('news.duplicatedToComposer'));
    };

    const scheduledCount = overviewData?.summary.scheduled ?? 0;

    return (
        <>
            <PageHeader
                help="news"
                title={tr('common.announcements')}
                description={t('news.announcementsForNameFormatTheMessage', { name: guildName })}
            />

            <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'compose' | 'history' | 'templates')} className="space-y-4">
                <TabsList>
                    <TabsTrigger value="compose">
                        <Pencil className="size-3.5" />
                        <span>{t('news.tabCompose')}</span>
                    </TabsTrigger>
                    <TabsTrigger value="history">
                        <CalendarClock className="size-3.5" />
                        <span>{t('news.tabHistory')}</span>
                        {scheduledCount > 0 && (
                            <Badge variant="secondary" className="ml-0.5 px-1.5 py-0 text-[10px] tabular-nums">
                                {scheduledCount}
                            </Badge>
                        )}
                    </TabsTrigger>
                    <TabsTrigger value="templates">
                        <Bookmark className="size-3.5" />
                        <span>{t('news.tabTemplates')}</span>
                        {templates.length > 0 && (
                            <Badge variant="secondary" className="ml-0.5 px-1.5 py-0 text-[10px] tabular-nums">
                                {templates.length}
                            </Badge>
                        )}
                    </TabsTrigger>
                </TabsList>

                <TabsContent value="compose">
                    <div className="grid items-start gap-6 xl:grid-cols-2">
                        <Card>
                            <CardTitle className="sr-only">{t('news.tabCompose')}</CardTitle>
                            <CardContent className="space-y-4">
                                {editingPost && (
                                    <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-primary/30 bg-primary/8 px-3.5 py-2.5 text-sm">
                                        <span className="min-w-0 flex-1 leading-snug">
                                            {isEditingSent
                                                ? t('news.editingSentBanner', { 0: editingPost.title })
                                                : t('news.editingDraftBanner', { 0: editingPost.title })}
                                        </span>
                                        <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={resetComposer}>
                                            <X />
                                            {t('news.cancelEdit')}
                                        </Button>
                                    </div>
                                )}

                                {/* แถบโหลด / บันทึกเทมเพลตแบบเร็ว — สูงเท่ากันและชิดแนวกึ่งกลางเดียวกัน */}
                                {!isEditingSent && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/30 px-3 py-2">
                                        <div className="flex min-w-0 flex-1 items-center gap-2">
                                            <Bookmark className="size-4 shrink-0 text-muted-foreground" />
                                            <Select
                                                value=""
                                                onValueChange={(idStr) => {
                                                    const found = templates.find((item) => String(item.id) === idStr);
                                                    if (found) handleLoadTemplate(found);
                                                }}
                                                disabled={templates.length === 0}
                                            >
                                                <SelectTrigger aria-label={t('news.loadTemplatePlaceholder')} className="h-8 w-full max-w-xs text-xs">
                                                    <SelectValue
                                                        placeholder={
                                                            templates.length > 0 ? t('news.loadTemplatePlaceholder') : t('news.noTemplatesQuick')
                                                        }
                                                    />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {templates.map((item) => (
                                                        <SelectItem key={item.id} value={String(item.id)}>
                                                            {item.name}
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            className="h-8 shrink-0"
                                            onClick={() => {
                                                setTemplateName(form.title.trim().slice(0, NEWS_LIMITS.templateName));
                                                setTemplateDialogOpen(true);
                                            }}
                                        >
                                            <Save className="size-3.5" />
                                            {t('news.saveAsTemplate')}
                                        </Button>
                                    </div>
                                )}

                                {/* ห้องปลายทาง & ประเภทข่าว — items-start ให้หัวข้อและกล่อง Select อยู่ในแนวเดียวกันเสมอ */}
                                <div className="grid items-start gap-4 sm:grid-cols-2">
                                    <Field
                                        label={t('news.targetChannel')}
                                        hint={
                                            !defaultChannelId ? (
                                                <span>
                                                    {tr('news.beforeTheFirstSendPickThe')}{' '}
                                                    <Link to="/servers/$guildId/config" params={{ guildId }} className="text-highlight underline underline-offset-4">
                                                        {tr('common.botSettings')}
                                                    </Link>
                                                </span>
                                            ) : (
                                                t('news.defaultChannelHint')
                                            )
                                        }
                                    >
                                        <ChannelSelect
                                            channels={sendableChannels}
                                            value={form.channelId}
                                            onChange={(channelId) => setForm((f) => ({ ...f, channelId }))}
                                            noneLabel={defaultChannelId ? t('news.useDefaultNewsChannel') : undefined}
                                            disabled={isEditingSent}
                                        />
                                    </Field>

                                    <Field label={tr('news.newsType')}>
                                        <Select
                                            value={form.type}
                                            onValueChange={(value) => {
                                                const nextType = value as NewsType;
                                                setForm((f) => ({
                                                    ...f,
                                                    type: nextType,
                                                    color: NEWS_PRESETS[nextType].color,
                                                }));
                                            }}
                                        >
                                            <SelectTrigger className="w-full">
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                {(Object.keys(NEWS_PRESETS) as NewsType[]).map((key) => (
                                                    <SelectItem key={key} value={key}>
                                                        {trText(NEWS_PRESETS[key].label)}
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </Field>
                                </div>

                                {/* การแท็กแจ้งเตือน — แสดงเต็มความกว้างเมื่อไม่ได้เลือก Role เพื่อไม่ให้มีช่องว่างแหว่งด้านขวา */}
                                <div className={cn('grid items-start gap-4', form.mentionType === 'role' && 'sm:grid-cols-2')}>
                                    <Field label={t('news.mentionLabel')} hint={isEditingSent ? t('news.mentionEditHint') : undefined}>
                                        <Select
                                            value={form.mentionType}
                                            onValueChange={(value) => {
                                                const next = value as NewsMentionType;
                                                setForm((f) => ({
                                                    ...f,
                                                    mentionType: next,
                                                    mentionRoleId: next === 'role' ? f.mentionRoleId : '',
                                                }));
                                            }}
                                        >
                                            <SelectTrigger className="w-full">
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="none">{t('news.mentionNone')}</SelectItem>
                                                <SelectItem value="role">{t('news.mentionRole')}</SelectItem>
                                                <SelectItem value="here">@here</SelectItem>
                                                <SelectItem value="everyone">@everyone</SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </Field>

                                    {form.mentionType === 'role' && (
                                        <Field label={t('news.selectRole')}>
                                            <Select
                                                value={form.mentionRoleId || NO_ROLE}
                                                onValueChange={(value) =>
                                                    setForm((f) => ({ ...f, mentionRoleId: value === NO_ROLE ? '' : value }))
                                                }
                                            >
                                                <SelectTrigger className="w-full">
                                                    <SelectValue placeholder={t('news.selectRolePlaceholder')} />
                                                </SelectTrigger>
                                                <SelectContent className="max-h-72">
                                                    <SelectItem value={NO_ROLE}>{t('news.selectRolePlaceholder')}</SelectItem>
                                                    {assignableRoles.map((role) => (
                                                        <SelectItem key={role.id} value={role.id}>
                                                            @{role.name}
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </Field>
                                    )}
                                </div>

                                {/* หัวข้อและเนื้อหา */}
                                <Field
                                    label={tr('news.announcementTitle')}
                                    htmlFor="news-title"
                                    hint={tr('news.discordShowsTheTitleAsPlain', { 0: form.title.length, 1: NEWS_LIMITS.title })}
                                >
                                    <Input
                                        id="news-title"
                                        maxLength={NEWS_LIMITS.title}
                                        placeholder={tr('news.exampleNewSystemUpdatePatch')}
                                        value={form.title}
                                        onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                                    />
                                </Field>

                                <Field
                                    label={tr('common.details')}
                                    htmlFor="news-content"
                                    hint={
                                        <span className={cn('tabular-nums', form.content.length > NEWS_LIMITS.content && 'text-destructive')}>
                                            {tr('news.supportsDiscordMarkdown')} {form.content.length}/{NEWS_LIMITS.content}
                                        </span>
                                    }
                                >
                                    <div>
                                        <MarkdownToolbar textareaRef={textarea} onApply={apply} />
                                        <Textarea
                                            id="news-content"
                                            ref={textarea}
                                            rows={10}
                                            className="rounded-t-none"
                                            placeholder={tr('news.typeTheNewsContentSelectText')}
                                            value={form.content}
                                            onChange={(e) => setForm((f) => ({ ...f, content: e.target.value }))}
                                            onKeyDown={(e) => {
                                                const action = SHORTCUTS[e.key.toLowerCase()];
                                                if ((e.ctrlKey || e.metaKey) && action) {
                                                    e.preventDefault();
                                                    apply(action);
                                                }
                                            }}
                                        />
                                    </div>
                                </Field>

                                {/* ปรับแต่งเพิ่มเติม */}
                                <Accordion type="single" collapsible className="rounded-xl border">
                                    <AccordionItem value="more" className="border-none">
                                        <AccordionTrigger className="px-3.5">{t('news.moreOptionsExtended')}</AccordionTrigger>
                                        <AccordionContent className="space-y-4 border-t p-3.5">
                                            <div className="grid items-start gap-4 sm:grid-cols-2">
                                                <Field label={tr('common.embedLeftBarColor')}>
                                                    <ColorField value={form.color} onChange={(color) => setForm((f) => ({ ...f, color }))} />
                                                </Field>
                                                <Field label={t('news.authorName')} htmlFor="news-author">
                                                    <Input
                                                        id="news-author"
                                                        maxLength={NEWS_LIMITS.authorName}
                                                        placeholder={t('news.authorNamePlaceholder')}
                                                        value={form.authorName}
                                                        onChange={(e) => setForm((f) => ({ ...f, authorName: e.target.value }))}
                                                    />
                                                </Field>
                                            </div>
                                            <div className="grid items-start gap-4 sm:grid-cols-2">
                                                <Field label={tr('news.footerText')} htmlFor="news-footer">
                                                    <Input
                                                        id="news-footer"
                                                        maxLength={NEWS_LIMITS.footer}
                                                        placeholder={NEWS_DEFAULT_FOOTER}
                                                        value={form.footer}
                                                        onChange={(e) => setForm((f) => ({ ...f, footer: e.target.value }))}
                                                    />
                                                </Field>
                                                <Field
                                                    label={t('news.thumbnailUrl')}
                                                    htmlFor="news-thumbnail"
                                                    error={form.thumbnailUrl.trim() && !thumbnailOk ? t('news.theThumbnailUrlMustStartWith') : undefined}
                                                >
                                                    <Input
                                                        id="news-thumbnail"
                                                        placeholder={tr('news.httpsOptional')}
                                                        spellCheck={false}
                                                        value={form.thumbnailUrl}
                                                        onChange={(e) => setForm((f) => ({ ...f, thumbnailUrl: e.target.value }))}
                                                    />
                                                </Field>
                                            </div>
                                            <Field
                                                label={tr('news.imageUrl')}
                                                htmlFor="news-image"
                                                error={form.imageUrl.trim() && !imageOk ? tr('news.theImageUrlMustStartWith') : undefined}
                                            >
                                                <Input
                                                    id="news-image"
                                                    placeholder={tr('news.httpsOptional')}
                                                    spellCheck={false}
                                                    value={form.imageUrl}
                                                    onChange={(e) => setForm((f) => ({ ...f, imageUrl: e.target.value }))}
                                                />
                                            </Field>

                                            {!isEditingSent && (
                                                <div className="grid items-stretch gap-3 pt-1 sm:grid-cols-2">
                                                    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 transition-colors hover:bg-accent/30">
                                                        <div className="min-w-0 space-y-0.5">
                                                            <p className="text-sm font-medium leading-tight">{t('news.pinMessageLabel')}</p>
                                                            <p className="text-xs leading-snug text-muted-foreground">{t('news.pinMessageHint')}</p>
                                                        </div>
                                                        <Switch
                                                            className="shrink-0"
                                                            checked={form.pinMessage}
                                                            onCheckedChange={(pinMessage) => setForm((f) => ({ ...f, pinMessage }))}
                                                        />
                                                    </label>
                                                    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 transition-colors hover:bg-accent/30">
                                                        <div className="min-w-0 space-y-0.5">
                                                            <p className="text-sm font-medium leading-tight">{t('news.crosspostLabel')}</p>
                                                            <p className="text-xs leading-snug text-muted-foreground">{t('news.crosspostHint')}</p>
                                                        </div>
                                                        <Switch
                                                            className="shrink-0"
                                                            checked={form.crosspost}
                                                            onCheckedChange={(crosspost) => setForm((f) => ({ ...f, crosspost }))}
                                                        />
                                                    </label>
                                                </div>
                                            )}
                                        </AccordionContent>
                                    </AccordionItem>
                                </Accordion>

                                {/* โหมดการส่ง (ส่งทันที vs ตั้งเวลาส่ง) */}
                                {!isEditingSent && (
                                    <div className="space-y-3 rounded-xl border bg-muted/20 p-3.5">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <span className="text-sm font-medium">{t('news.deliveryMode')}</span>
                                            <ToggleGroup
                                                type="single"
                                                size="sm"
                                                variant="outline"
                                                value={form.deliveryMode}
                                                onValueChange={(value) => {
                                                    if (!value) return;
                                                    setForm((f) => ({ ...f, deliveryMode: value as 'now' | 'schedule' }));
                                                }}
                                            >
                                                <ToggleGroupItem value="now">
                                                    <Send className="mr-1 size-3.5" />
                                                    {t('news.sendNowMode')}
                                                </ToggleGroupItem>
                                                <ToggleGroupItem value="schedule">
                                                    <CalendarClock className="mr-1 size-3.5" />
                                                    {t('news.scheduleMode')}
                                                </ToggleGroupItem>
                                            </ToggleGroup>
                                        </div>

                                        {form.deliveryMode === 'schedule' && (
                                            <Field label={t('news.scheduleDateTime')} hint={t('news.scheduleTimezoneHint')}>
                                                <DateTimeInput
                                                    mode="datetime"
                                                    value={form.scheduledAt}
                                                    onValueChange={(scheduledAt) => setForm((f) => ({ ...f, scheduledAt }))}
                                                />
                                            </Field>
                                        )}
                                    </div>
                                )}

                                {/* ปุ่มบันทึก / ส่ง */}
                                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                    <Button type="button" className="flex-1" onClick={() => void handlePrimarySubmit()} disabled={isBusy}>
                                        {isBusy ? (
                                            <Spinner />
                                        ) : isEditingSent ? (
                                            <Save />
                                        ) : form.deliveryMode === 'schedule' ? (
                                            <CalendarClock />
                                        ) : (
                                            <Send />
                                        )}
                                        {isEditingSent
                                            ? t('news.updateOnDiscord')
                                            : form.deliveryMode === 'schedule'
                                              ? editingPost
                                                  ? t('news.updateScheduleAction')
                                                  : t('news.scheduleAnnouncementAction')
                                              : tr('news.postAnnouncementToDiscord')}
                                    </Button>

                                    {!isEditingSent && (
                                        <Button type="button" variant="outline" className="sm:shrink-0" onClick={() => void handleSaveDraft()} disabled={isBusy}>
                                            <FileText />
                                            {editingPost ? t('news.updateDraftAction') : t('news.saveDraftAction')}
                                        </Button>
                                    )}
                                </div>
                            </CardContent>
                        </Card>

                        <NewsPreview
                            form={form}
                            channels={channels}
                            roles={roles}
                            defaultChannelId={defaultChannelId}
                            isEditingSent={isEditingSent}
                        />
                    </div>
                </TabsContent>

                <TabsContent value="history">
                    <NewsHistoryTab
                        guildId={guildId}
                        channels={channels}
                        roles={roles}
                        onEditPost={handleEditPost}
                        onDuplicatePost={handleDuplicatePost}
                    />
                </TabsContent>

                <TabsContent value="templates">
                    <NewsTemplatesTab guildId={guildId} channels={channels} onUseTemplate={handleLoadTemplate} />
                </TabsContent>
            </Tabs>

            <Dialog open={templateDialogOpen} onOpenChange={setTemplateDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{t('news.saveAsTemplateTitle')}</DialogTitle>
                        <DialogDescription>{t('news.saveAsTemplateDesc')}</DialogDescription>
                    </DialogHeader>
                    <Field label={t('news.templateNameLabel')} htmlFor="news-template-name">
                        <Input
                            id="news-template-name"
                            maxLength={NEWS_LIMITS.templateName}
                            placeholder={t('news.templateNamePlaceholder')}
                            value={templateName}
                            onChange={(e) => setTemplateName(e.target.value)}
                        />
                    </Field>
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={() => setTemplateDialogOpen(false)} disabled={saveTemplate.isPending}>
                            {t('common.cancel')}
                        </Button>
                        <Button type="button" onClick={() => void handleSaveTemplate()} disabled={saveTemplate.isPending}>
                            {saveTemplate.isPending ? <Spinner /> : <Save />}
                            {t('common.save')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
