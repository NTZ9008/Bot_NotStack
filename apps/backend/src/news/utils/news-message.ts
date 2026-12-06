import {
    HEX_COLOR_RE,
    NEWS_DEFAULT_FOOTER,
    NEWS_LIMITS,
    NEWS_PRESETS,
    isHttpUrl,
    normalizeNewsMentionType,
    normalizeNewsType,
    type NewsMentionType,
    type NewsType,
} from '@notstack/shared';
import { EmbedBuilder, type MessageCreateOptions, type MessageEditOptions } from 'discord.js';

export interface NewsPayloadInput {
    type: NewsType | string;
    mentionType: NewsMentionType | string;
    mentionRoleId?: string | null;
    title: string;
    content: string;
    color?: string | null;
    footer?: string | null;
    authorName?: string | null;
    imageUrl?: string | null;
    thumbnailUrl?: string | null;
    timestamp?: Date;
}

export function resolveNewsColor(type: NewsType, color?: string | null): `#${string}` {
    const trimmed = color?.trim() ?? '';
    return (HEX_COLOR_RE.test(trimmed) ? trimmed : NEWS_PRESETS[type].color) as `#${string}`;
}

export function buildNewsDiscordPayload(input: NewsPayloadInput): MessageCreateOptions & MessageEditOptions {
    const type = normalizeNewsType(input.type);
    const mentionType = normalizeNewsMentionType(input.mentionType);
    const preset = NEWS_PRESETS[type];
    const color = resolveNewsColor(type, input.color);

    const embed = new EmbedBuilder()
        .setColor(color)
        .setTitle(`${preset.prefix} ${input.title}`.slice(0, NEWS_LIMITS.title))
        .setDescription(input.content.slice(0, NEWS_LIMITS.content))
        .setFooter({ text: String(input.footer?.trim() || NEWS_DEFAULT_FOOTER).slice(0, NEWS_LIMITS.footer) })
        .setTimestamp(input.timestamp ?? new Date());

    const authorName = input.authorName?.trim();
    if (authorName) {
        embed.setAuthor({ name: authorName.slice(0, NEWS_LIMITS.authorName) });
    }
    if (isHttpUrl(input.imageUrl)) {
        embed.setImage(input.imageUrl.trim());
    }
    if (isHttpUrl(input.thumbnailUrl)) {
        embed.setThumbnail(input.thumbnailUrl.trim());
    }

    let content: string | undefined;
    let allowedMentions: MessageCreateOptions['allowedMentions'] = { parse: [] };

    if (mentionType === 'role' && input.mentionRoleId) {
        content = `<@&${input.mentionRoleId}>`;
        allowedMentions = { parse: [], roles: [input.mentionRoleId] };
    } else if (mentionType === 'here') {
        content = '@here';
        allowedMentions = { parse: ['everyone'] };
    } else if (mentionType === 'everyone') {
        content = '@everyone';
        allowedMentions = { parse: ['everyone'] };
    }

    return {
        content: content ?? '',
        embeds: [embed],
        allowedMentions,
    };
}
