import {
    NEWS_PRESETS,
    formatBangkokDateTimeInput,
    type NewsMentionType,
    type NewsPostDto,
    type NewsTemplateDto,
    type NewsType,
} from '@notstack/shared';

export interface NewsFormState {
    type: NewsType;
    channelId: string;
    mentionType: NewsMentionType;
    mentionRoleId: string;
    title: string;
    content: string;
    color: string;
    footer: string;
    authorName: string;
    imageUrl: string;
    thumbnailUrl: string;
    pinMessage: boolean;
    crosspost: boolean;
    deliveryMode: 'now' | 'schedule';
    scheduledAt: string;
}

export function defaultScheduledInput(): string {
    return formatBangkokDateTimeInput(new Date(Date.now() + 60 * 60 * 1000));
}

export function createEmptyNewsForm(defaultChannelId = ''): NewsFormState {
    return {
        type: 'general',
        channelId: defaultChannelId,
        mentionType: 'none',
        mentionRoleId: '',
        title: '',
        content: '',
        color: NEWS_PRESETS.general.color,
        footer: '',
        authorName: '',
        imageUrl: '',
        thumbnailUrl: '',
        pinMessage: false,
        crosspost: false,
        deliveryMode: 'now',
        scheduledAt: defaultScheduledInput(),
    };
}

export function formFromNewsPost(post: NewsPostDto): NewsFormState {
    return {
        type: post.type,
        channelId: post.channelId,
        mentionType: post.mentionType,
        mentionRoleId: post.mentionRoleId ?? '',
        title: post.title,
        content: post.content,
        color: post.color || NEWS_PRESETS[post.type].color,
        footer: post.footer,
        authorName: post.authorName,
        imageUrl: post.imageUrl,
        thumbnailUrl: post.thumbnailUrl,
        pinMessage: post.pinMessage,
        crosspost: post.crosspost,
        deliveryMode: post.status === 'SCHEDULED' ? 'schedule' : 'now',
        scheduledAt: post.scheduledAt ? formatBangkokDateTimeInput(post.scheduledAt) : defaultScheduledInput(),
    };
}

export function formFromNewsTemplate(template: NewsTemplateDto, fallbackChannelId = ''): NewsFormState {
    return {
        type: template.type,
        channelId: template.channelId || fallbackChannelId,
        mentionType: template.mentionType,
        mentionRoleId: template.mentionRoleId ?? '',
        title: template.title,
        content: template.content,
        color: template.color || NEWS_PRESETS[template.type].color,
        footer: template.footer,
        authorName: template.authorName,
        imageUrl: template.imageUrl,
        thumbnailUrl: template.thumbnailUrl,
        pinMessage: template.pinMessage,
        crosspost: template.crosspost,
        deliveryMode: 'now',
        scheduledAt: defaultScheduledInput(),
    };
}

export function hasNewsFormContent(form: NewsFormState): boolean {
    return Boolean(
        form.title.trim() ||
            form.content.trim() ||
            form.footer.trim() ||
            form.authorName.trim() ||
            form.imageUrl.trim() ||
            form.thumbnailUrl.trim(),
    );
}
