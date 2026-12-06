import { NEWS_PRESETS, type GuildChannel, type NewsTemplateDto } from '@notstack/shared';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { newsTemplatesQuery, useNewsMutations } from '@/api/news';
import { channelLabel } from '@/components/channel-select';
import { useConfirm } from '@/components/confirm-dialog';
import { Bookmark, FileText, Trash2 } from '@/components/icons';
import { NewsTemplatesSkeleton } from '@/components/skeleton/guild-pages';
import { EmptyState, ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { errorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { trText, useT } from '@/lib/i18n';

export function NewsTemplatesTab({
    guildId,
    channels,
    onUseTemplate,
}: {
    guildId: string;
    channels: GuildChannel[];
    onUseTemplate: (template: NewsTemplateDto) => void;
}) {
    const t = useT();
    const confirm = useConfirm();
    const templatesQuery = useQuery(newsTemplatesQuery(guildId));
    const { removeTemplate } = useNewsMutations(guildId);

    const handleDelete = async (template: NewsTemplateDto) => {
        const ok = await confirm({
            title: t('news.confirmDeleteTemplateTitle'),
            description: t('news.confirmDeleteTemplateDesc', { 0: template.name }),
            confirmText: t('common.delete'),
            destructive: true,
        });
        if (!ok) return;
        try {
            await removeTemplate.mutateAsync(template.id);
            toast.success(t('news.templateDeleted'));
        } catch (err) {
            toast.error(t('news.deleteFailed'), { description: errorMessage(err) });
        }
    };

    if (templatesQuery.isLoading && !templatesQuery.data) return <NewsTemplatesSkeleton />;
    if (templatesQuery.error && !templatesQuery.data) {
        return <ErrorState error={templatesQuery.error} onRetry={() => void templatesQuery.refetch()} />;
    }

    const templates = templatesQuery.data?.templates ?? [];

    if (templates.length === 0) {
        return (
            <EmptyState
                icon={Bookmark}
                title={t('news.noTemplatesTitle')}
                description={t('news.noTemplatesDesc')}
            />
        );
    }

    return (
        <div className="grid items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3">
            {templates.map((template) => {
                const preset = NEWS_PRESETS[template.type];
                const chName = template.channelId ? channelLabel(channels, template.channelId) : null;

                return (
                    <Card key={template.id} className="flex flex-col overflow-hidden pt-0">
                        <div className="h-1.5 w-full shrink-0" style={{ backgroundColor: template.color || preset.color }} />
                        <CardHeader className="pt-4">
                            <div className="flex items-start justify-between gap-2">
                                <CardTitle className="min-w-0 truncate text-base">{template.name}</CardTitle>
                                <Badge variant="outline" className="shrink-0 text-xs font-normal">
                                    {trText(preset.label)}
                                </Badge>
                            </div>
                        </CardHeader>
                        <CardContent className="flex-1 space-y-2 text-sm">
                            {template.title && (
                                <p className="truncate font-medium">
                                    {preset.prefix} {template.title}
                                </p>
                            )}
                            <p className="line-clamp-3 whitespace-pre-line text-xs text-muted-foreground">
                                {template.content || t('news.noContentYet')}
                            </p>
                            {(chName || template.mentionType !== 'none') && (
                                <div className="flex flex-wrap gap-1.5 pt-1">
                                    {chName && (
                                        <Badge variant="secondary" className="text-xs font-normal">
                                            {chName}
                                        </Badge>
                                    )}
                                    {template.mentionType !== 'none' && (
                                        <Badge variant="secondary" className="text-xs font-normal">
                                            {template.mentionType === 'role' ? t('news.mentionRole') : `@${template.mentionType}`}
                                        </Badge>
                                    )}
                                </div>
                            )}
                        </CardContent>
                        <CardFooter className="justify-between gap-2 py-3">
                            <span className="truncate text-xs text-muted-foreground tabular-nums">{formatDateTime(template.updatedAt)}</span>
                            <div className="flex shrink-0 items-center gap-1.5">
                                <Button type="button" size="sm" variant="outline" onClick={() => onUseTemplate(template)}>
                                    <FileText />
                                    {t('news.useTemplate')}
                                </Button>
                                <Button
                                    type="button"
                                    size="icon-sm"
                                    variant="ghost"
                                    aria-label={t('common.delete')}
                                    className="text-destructive hover:text-destructive"
                                    onClick={() => void handleDelete(template)}
                                >
                                    <Trash2 />
                                </Button>
                            </div>
                        </CardFooter>
                    </Card>
                );
            })}
        </div>
    );
}
