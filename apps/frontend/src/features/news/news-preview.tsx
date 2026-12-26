import {
    HEX_COLOR_RE,
    NEWS_DEFAULT_FOOTER,
    NEWS_PRESETS,
    isHttpUrl,
    type GuildChannel,
    type GuildRole,
} from '@notstack/shared';
import { useState } from 'react';
import { channelLabel } from '@/components/channel-select';
import { DiscordMessage } from '@/components/discord-message';
import { CalendarClock, Eye, Megaphone, Pin } from '@/components/icons';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { renderDiscordMarkdown } from '@/lib/discord-markdown';
import { tr } from '@/lib/i18n';
import type { NewsFormState } from './news-types';

const HTML_META_RE = /[<>"']/g;

function toSafePreviewImageUrl(raw: string): string | null {
    const trimmed = raw.trim();
    if (!trimmed || !isHttpUrl(trimmed)) return null;
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
        const sanitized = encodeURI(parsed.href).replace(HTML_META_RE, (ch) => encodeURIComponent(ch));
        return sanitized.startsWith('https://') || sanitized.startsWith('http://') ? sanitized : null;
    } catch {
        return null;
    }
}

export function NewsPreview({
    form,
    channels,
    roles,
    defaultChannelId,
    isEditingSent,
}: {
    form: NewsFormState;
    channels: GuildChannel[];
    roles: GuildRole[];
    defaultChannelId: string;
    isEditingSent: boolean;
}) {
    const [failedUrls, setFailedUrls] = useState<Record<string, true>>({});

    const preset = NEWS_PRESETS[form.type];
    const borderColor = HEX_COLOR_RE.test(form.color) ? form.color : preset.color;
    const safeImageUrl = toSafePreviewImageUrl(form.imageUrl);
    const safeThumbnailUrl = toSafePreviewImageUrl(form.thumbnailUrl);
    const showImage = Boolean(safeImageUrl && !failedUrls[safeImageUrl]);
    const showThumbnail = Boolean(safeThumbnailUrl && !failedUrls[safeThumbnailUrl]);
    const targetChannelId = form.channelId || defaultChannelId;
    const targetChannelName = channelLabel(channels, targetChannelId);
    const role = form.mentionRoleId ? roles.find((r) => r.id === form.mentionRoleId) : null;

    let mentionLabel: string | null = null;
    if (form.mentionType === 'everyone') mentionLabel = '@everyone';
    else if (form.mentionType === 'here') mentionLabel = '@here';
    else if (form.mentionType === 'role' && form.mentionRoleId) mentionLabel = `@${role?.name ?? form.mentionRoleId}`;

    const markFailed = (url: string) => {
        setFailedUrls((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
    };

    return (
        <Card className="xl:sticky xl:top-[calc(var(--dash-top)+1rem)] xl:self-start">
            <CardHeader className="border-b">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                        <Eye className="size-4 shrink-0" />
                        <span>{tr('news.previewAsSeenInDiscord')}</span>
                    </CardTitle>
                    <div className="flex flex-wrap items-center gap-1.5">
                        {targetChannelName && (
                            <Badge variant="outline" className="text-xs font-normal">
                                {targetChannelName}
                            </Badge>
                        )}
                        {!isEditingSent && form.deliveryMode === 'schedule' && form.scheduledAt && (
                            <Badge variant="secondary" className="gap-1 text-xs font-normal tabular-nums">
                                <CalendarClock className="size-3" />
                                {form.scheduledAt.replace('T', ' ')}
                            </Badge>
                        )}
                        {form.pinMessage && (
                            <Badge variant="secondary" className="gap-1 text-xs font-normal">
                                <Pin className="size-3" />
                                {tr('news.pinShort')}
                            </Badge>
                        )}
                        {form.crosspost && (
                            <Badge variant="secondary" className="gap-1 text-xs font-normal">
                                <Megaphone className="size-3" />
                                {tr('news.crosspostShort')}
                            </Badge>
                        )}
                    </div>
                </div>
            </CardHeader>

            <CardContent>
                <DiscordMessage>
                    <div className="space-y-2">
                        {mentionLabel && (
                            <p className="text-sm">
                                <span className="rounded bg-[#5865f2]/25 px-1.5 py-0.5 font-medium text-[#c9cdfb]">{mentionLabel}</span>
                            </p>
                        )}
                        <div className="dark max-w-lg rounded border-l-4 bg-[#2b2d31] p-3" style={{ borderLeftColor: borderColor }}>
                            <div className="flex items-start gap-3">
                                <div className="min-w-0 flex-1">
                                    {form.authorName.trim() && <p className="mb-1 text-xs font-semibold text-[#dbdee1]">{form.authorName.trim()}</p>}
                                    {form.title.trim() && (
                                        <p className="mb-1 break-words font-semibold text-white">
                                            {preset.prefix} {form.title.trim()}
                                        </p>
                                    )}
                                    {form.content.trim() ? (
                                        <div className="discord-md" dangerouslySetInnerHTML={{ __html: renderDiscordMarkdown(form.content) }} />
                                    ) : (
                                        <p className="text-sm italic text-[#949ba4]">{tr('news.noContentYet')}</p>
                                    )}
                                </div>
                                {showThumbnail && safeThumbnailUrl && (
                                    <img
                                        src={safeThumbnailUrl}
                                        alt=""
                                        onError={() => markFailed(safeThumbnailUrl)}
                                        className="size-16 shrink-0 rounded object-cover"
                                    />
                                )}
                            </div>
                            {showImage && safeImageUrl && (
                                <img
                                    src={safeImageUrl}
                                    alt=""
                                    onError={() => markFailed(safeImageUrl)}
                                    className="mt-3 max-h-72 rounded"
                                />
                            )}
                            <p className="mt-2 text-xs text-[#b5bac1]">{form.footer.trim() || NEWS_DEFAULT_FOOTER}</p>
                        </div>
                    </div>
                </DiscordMessage>
            </CardContent>
        </Card>
    );
}
