const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const req = createRequire(require('node:path').resolve('apps/backend/package.json'));
req('reflect-metadata');

const { ChannelType } = req('discord.js');
const {
    NEWS_DEFAULT_FOOTER,
    NEWS_LIMITS,
    NEWS_PRESETS,
    isHttpUrl,
    newsSchema,
    newsTemplateSchema,
    saveNewsPostSchema,
    updateNewsPostSchema,
} = req('@notstack/shared');

const { buildNewsDiscordPayload, resolveNewsColor } = require('../apps/backend/dist/news/utils/news-message');
const { NewsService } = require('../apps/backend/dist/news/news.service');
const { NewsController } = require('../apps/backend/dist/news/news.controller');
const { NewsModule } = require('../apps/backend/dist/news/news.module');
const { ScheduledNewsTask } = require('../apps/backend/dist/news/tasks/scheduled-news.task');

const GUILD_A = '11111111111111111';
const GUILD_B = '22222222222222222';
const CHANNEL_A = '33333333333333333';
const CHANNEL_B = '44444444444444444';
const ROLE_A = '55555555555555555';

function createNewsPrisma() {
    let postSeq = 1;
    let templateSeq = 1;
    const posts = [];
    const templates = [];

    const matchesPost = (row, where = {}) => {
        if (where.id !== undefined && row.id !== where.id) return false;
        if (where.guildId !== undefined && row.guildId !== where.guildId) return false;
        if (where.status !== undefined && row.status !== where.status) return false;
        if (where.scheduledAt?.lte && (!row.scheduledAt || row.scheduledAt.getTime() > where.scheduledAt.lte.getTime())) return false;
        if (where.OR) {
            const matched = where.OR.some((clause) => {
                if (clause.title?.contains) return row.title.toLowerCase().includes(clause.title.contains.toLowerCase());
                if (clause.content?.contains) return row.content.toLowerCase().includes(clause.content.contains.toLowerCase());
                if (clause.createdBy?.contains) return row.createdBy.toLowerCase().includes(clause.createdBy.contains.toLowerCase());
                return false;
            });
            if (!matched) return false;
        }
        return true;
    };

    return {
        posts,
        templates,
        newsPost: {
            async findMany({ where, skip = 0, take } = {}) {
                let items = posts.filter((row) => matchesPost(row, where));
                items = [...items].sort((a, b) => b.id - a.id);
                if (take !== undefined) items = items.slice(skip, skip + take);
                return items.map((row) => ({ ...row }));
            },
            async findFirst({ where } = {}) {
                const found = posts.find((row) => matchesPost(row, where));
                return found ? { ...found } : null;
            },
            async count({ where } = {}) {
                return posts.filter((row) => matchesPost(row, where)).length;
            },
            async create({ data }) {
                const now = new Date();
                const row = {
                    id: postSeq++,
                    guildId: data.guildId,
                    status: data.status ?? 'SENT',
                    type: data.type ?? 'general',
                    channelId: data.channelId ?? '',
                    messageId: data.messageId ?? null,
                    mentionType: data.mentionType ?? 'none',
                    mentionRoleId: data.mentionRoleId ?? null,
                    title: data.title,
                    content: data.content,
                    color: data.color ?? NEWS_PRESETS.general.color,
                    footer: data.footer ?? '',
                    authorName: data.authorName ?? '',
                    imageUrl: data.imageUrl ?? '',
                    thumbnailUrl: data.thumbnailUrl ?? '',
                    pinMessage: data.pinMessage ?? false,
                    crosspost: data.crosspost ?? false,
                    scheduledAt: data.scheduledAt ?? null,
                    sentAt: data.sentAt ?? null,
                    lastError: data.lastError ?? null,
                    createdBy: data.createdBy ?? '',
                    createdAt: now,
                    updatedAt: now,
                };
                posts.push(row);
                return { ...row };
            },
            async update({ where, data }) {
                const row = posts.find((r) => r.id === where.id);
                if (!row) throw new Error('Not found');
                Object.assign(row, data, { updatedAt: new Date() });
                return { ...row };
            },
            async updateMany({ where, data }) {
                let count = 0;
                for (const row of posts) {
                    if (matchesPost(row, where)) {
                        Object.assign(row, data, { updatedAt: new Date() });
                        count++;
                    }
                }
                return { count };
            },
            async delete({ where }) {
                const idx = posts.findIndex((r) => r.id === where.id);
                if (idx >= 0) posts.splice(idx, 1);
                return {};
            },
        },
        newsTemplate: {
            async findMany({ where } = {}) {
                return templates
                    .filter((row) => !where?.guildId || row.guildId === where.guildId)
                    .sort((a, b) => b.id - a.id)
                    .map((row) => ({ ...row }));
            },
            async findFirst({ where } = {}) {
                const found = templates.find((row) => (!where?.id || row.id === where.id) && (!where?.guildId || row.guildId === where.guildId));
                return found ? { ...found } : null;
            },
            async count({ where } = {}) {
                return templates.filter((row) => !where?.guildId || row.guildId === where.guildId).length;
            },
            async create({ data }) {
                const now = new Date();
                const row = {
                    id: templateSeq++,
                    guildId: data.guildId,
                    name: data.name,
                    type: data.type ?? 'general',
                    channelId: data.channelId ?? '',
                    mentionType: data.mentionType ?? 'none',
                    mentionRoleId: data.mentionRoleId ?? null,
                    title: data.title ?? '',
                    content: data.content ?? '',
                    color: data.color ?? NEWS_PRESETS.general.color,
                    footer: data.footer ?? '',
                    authorName: data.authorName ?? '',
                    imageUrl: data.imageUrl ?? '',
                    thumbnailUrl: data.thumbnailUrl ?? '',
                    pinMessage: data.pinMessage ?? false,
                    crosspost: data.crosspost ?? false,
                    createdAt: now,
                    updatedAt: now,
                };
                templates.push(row);
                return { ...row };
            },
            async update({ where, data }) {
                const row = templates.find((r) => r.id === where.id);
                if (!row) throw new Error('Not found');
                Object.assign(row, data, { updatedAt: new Date() });
                return { ...row };
            },
            async delete({ where }) {
                const idx = templates.findIndex((r) => r.id === where.id);
                if (idx >= 0) templates.splice(idx, 1);
                return {};
            },
        },
    };
}

function createFakeDiscord({ ready = true, channels = {} } = {}) {
    const sentPayloads = [];
    const editedPayloads = [];
    const deletedMessageIds = [];
    let msgSeq = 1000;

    const makeMessage = (id, channel) => ({
        id,
        editable: channel.editable ?? true,
        async pin() {
            if (channel.failPin) throw new Error('Missing Permissions');
            channel.pinnedIds.push(id);
        },
        async crosspost() {
            if (channel.failCrosspost) throw new Error('Cannot crosspost');
            channel.crosspostedIds.push(id);
        },
        async edit(payload) {
            editedPayloads.push({ id, payload });
            return this;
        },
        async delete() {
            deletedMessageIds.push(id);
            channel.messagesMap.delete(id);
        },
    });

    const channelObjects = {};
    for (const [id, opts] of Object.entries(channels)) {
        const ch = {
            id,
            type: opts.type ?? ChannelType.GuildText,
            editable: opts.editable ?? true,
            failSend: opts.failSend ?? false,
            failPin: opts.failPin ?? false,
            failCrosspost: opts.failCrosspost ?? false,
            pinnedIds: [],
            crosspostedIds: [],
            messagesMap: new Map(),
            isSendable: () => opts.sendable ?? true,
            async send(payload) {
                if (this.failSend) throw new Error('Discord send failed');
                const msgId = String(++msgSeq);
                sentPayloads.push({ channelId: id, msgId, payload });
                const msg = makeMessage(msgId, this);
                this.messagesMap.set(msgId, msg);
                return msg;
            },
            messages: {
                async fetch(msgId) {
                    return ch.messagesMap.get(msgId) ?? null;
                },
            },
        };
        channelObjects[id] = ch;
    }

    return {
        ready,
        sentPayloads,
        editedPayloads,
        deletedMessageIds,
        channelObjects,
        requireReady() {
            if (!this.ready) throw new Error('Bot offline');
        },
        async fetchGuildChannel(_guildId, channelId) {
            return channelObjects[channelId] ?? null;
        },
    };
}

function createFakeConfig(map = {}) {
    return {
        async get(guildId, key) {
            return map[`${guildId}:${key}`] ?? null;
        },
    };
}

test('shared news schemas validate presets, URLs, role mentions, and schedule constraints', () => {
    assert.equal(isHttpUrl('https://example.com/banner.png'), true);
    assert.equal(isHttpUrl('http://example.com/a.jpg'), true);
    assert.equal(isHttpUrl('javascript:alert(1)'), false);
    assert.equal(isHttpUrl('data:image/png;base64,abc'), false);
    assert.equal(isHttpUrl('https://example.com/has space.png'), false);

    const parsed = newsSchema.parse({
        type: 'update',
        channelId: CHANNEL_A,
        mentionType: 'role',
        mentionRoleId: ROLE_A,
        title: '  Release v4.5  ',
        content: '  New announcement tools  ',
        pinMessage: true,
    });
    assert.equal(parsed.type, 'update');
    assert.equal(parsed.title, 'Release v4.5');
    assert.equal(parsed.mentionRoleId, ROLE_A);

    assert.equal(newsSchema.safeParse({ title: 'Hi', content: 'Body', mentionType: 'role' }).success, false);
    assert.equal(saveNewsPostSchema.safeParse({ title: 'Hi', content: 'Body', status: 'SCHEDULED' }).success, false);
    assert.equal(saveNewsPostSchema.safeParse({ title: 'Hi', content: 'Body', status: 'DRAFT' }).success, true);
    assert.equal(updateNewsPostSchema.safeParse({}).success, false);
    assert.equal(newsTemplateSchema.safeParse({ name: 'Weekly Update', type: 'event' }).success, true);
});

test('buildNewsDiscordPayload builds safe allowedMentions and embed fields', () => {
    assert.equal(resolveNewsColor('maintenance', 'invalid'), NEWS_PRESETS.maintenance.color);
    assert.equal(resolveNewsColor('general', '#123456'), '#123456');

    const rolePayload = buildNewsDiscordPayload({
        type: 'event',
        mentionType: 'role',
        mentionRoleId: ROLE_A,
        title: 'Game Night',
        content: 'Join us at 20:00!',
        authorName: 'Event Team',
        imageUrl: 'https://example.com/event.png',
        thumbnailUrl: 'https://example.com/thumb.png',
    });
    assert.equal(rolePayload.content, `<@&${ROLE_A}>`);
    assert.deepEqual(rolePayload.allowedMentions, { parse: [], roles: [ROLE_A] });
    const embedJson = rolePayload.embeds[0].toJSON();
    assert.equal(embedJson.title, `${NEWS_PRESETS.event.prefix} Game Night`);
    assert.equal(embedJson.author.name, 'Event Team');
    assert.equal(embedJson.image.url, 'https://example.com/event.png');
    assert.equal(embedJson.thumbnail.url, 'https://example.com/thumb.png');
    assert.equal(embedJson.footer.text, NEWS_DEFAULT_FOOTER);

    const noMentionPayload = buildNewsDiscordPayload({
        type: 'general',
        mentionType: 'none',
        title: 'Quiet Notice',
        content: 'No ping here',
    });
    assert.equal(noMentionPayload.content, '');
    assert.deepEqual(noMentionPayload.allowedMentions, { parse: [] });
});

test('NewsService sends with channel override, default fallback, pin, and crosspost warnings', async () => {
    const prisma = createNewsPrisma();
    const discord = createFakeDiscord({
        channels: {
            [CHANNEL_A]: { type: ChannelType.GuildAnnouncement },
            [CHANNEL_B]: { type: ChannelType.GuildText, failPin: true },
        },
    });
    const config = createFakeConfig({ [`${GUILD_A}:NEWS_CHANNEL_ID`]: CHANNEL_A });
    const service = new NewsService(discord, config, prisma);

    // 1) Fallback to default NEWS_CHANNEL_ID + pin + crosspost on Announcement channel
    const res1 = await service.send(
        GUILD_A,
        newsSchema.parse({
            type: 'urgent',
            mentionType: 'here',
            title: 'Server Notice',
            content: 'Please read carefully.',
            pinMessage: true,
            crosspost: true,
        }),
        'Alice',
    );
    assert.equal(res1.post.status, 'SENT');
    assert.equal(res1.post.channelId, CHANNEL_A);
    assert.equal(res1.post.createdBy, 'Alice');
    assert.equal(res1.warning, null);
    assert.equal(discord.channelObjects[CHANNEL_A].pinnedIds.length, 1);
    assert.equal(discord.channelObjects[CHANNEL_A].crosspostedIds.length, 1);

    // 2) Override channel + non-fatal warnings when pin fails & channel is not Announcement
    const res2 = await service.send(
        GUILD_A,
        newsSchema.parse({
            type: 'general',
            channelId: CHANNEL_B,
            title: 'Channel Override',
            content: 'Sent to custom channel',
            pinMessage: true,
            crosspost: true,
        }),
        'Bob',
    );
    assert.equal(res2.post.channelId, CHANNEL_B);
    assert.match(res2.warning, /ปักหมุด/);
    assert.match(res2.warning, /Announcement/);

    // 3) No channel configured and none provided -> throws 400
    await assert.rejects(() => service.send(GUILD_B, newsSchema.parse({ title: 'No Ch', content: 'Body' })), /ห้องปลายทาง/);
});

test('NewsService supports drafts, scheduling, live Discord edit, sendExisting, and delete with Discord cleanup', async () => {
    const prisma = createNewsPrisma();
    const discord = createFakeDiscord({ channels: { [CHANNEL_A]: {} } });
    const config = createFakeConfig({ [`${GUILD_A}:NEWS_CHANNEL_ID`]: CHANNEL_A });
    const service = new NewsService(discord, config, prisma);

    // Past schedule rejected
    await assert.rejects(
        () =>
            service.createDraftOrSchedule(
                GUILD_A,
                saveNewsPostSchema.parse({
                    status: 'SCHEDULED',
                    scheduledAt: '2020-01-01T10:00',
                    title: 'Old',
                    content: 'Past',
                }),
            ),
        /อนาคต/,
    );

    // Create draft & schedule
    const draft = await service.createDraftOrSchedule(
        GUILD_A,
        saveNewsPostSchema.parse({ status: 'DRAFT', title: 'Draft 1', content: 'WIP' }),
        'Admin',
    );
    assert.equal(draft.status, 'DRAFT');

    const future = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const futureBangkok = `${future.getUTCFullYear() + 1}-01-15T09:30`;
    const scheduled = await service.createDraftOrSchedule(
        GUILD_A,
        saveNewsPostSchema.parse({
            status: 'SCHEDULED',
            scheduledAt: futureBangkok,
            title: 'Scheduled Patch',
            content: 'Coming soon',
        }),
        'Admin',
    );
    assert.equal(scheduled.status, 'SCHEDULED');
    assert.ok(scheduled.scheduledAt);

    // List with filters & summary
    const listAll = await service.list(GUILD_A, { status: 'ALL', page: 1, pageSize: 20 });
    assert.equal(listAll.total, 2);
    assert.equal(listAll.summary.draft, 1);
    assert.equal(listAll.summary.scheduled, 1);
    assert.equal(listAll.defaultChannelId, CHANNEL_A);

    const listSearch = await service.list(GUILD_A, { status: 'ALL', q: 'patch', page: 1, pageSize: 20 });
    assert.equal(listSearch.total, 1);
    assert.equal(listSearch.items[0].id, scheduled.id);

    // Publish draft via sendExisting
    const sent = await service.sendExisting(GUILD_A, draft.id);
    assert.equal(sent.post.status, 'SENT');
    assert.ok(sent.post.messageId);

    // Cannot re-send already SENT post
    await assert.rejects(() => service.sendExisting(GUILD_A, draft.id), /ถูกส่งเข้า Discord ไปแล้ว/);

    // Live-edit SENT post on Discord
    const edited = await service.updatePost(GUILD_A, draft.id, {
        title: 'Updated Live Title',
        content: 'Edited content!',
    });
    assert.equal(edited.title, 'Updated Live Title');
    assert.equal(discord.editedPayloads.length, 1);
    assert.equal(discord.editedPayloads[0].id, sent.post.messageId);

    // Delete SENT post AND delete Discord message
    const removed = await service.removePost(GUILD_A, draft.id, true);
    assert.equal(removed.discordDeleted, true);
    assert.deepEqual(discord.deletedMessageIds, [sent.post.messageId]);
});

test('ScheduledNewsTask executes due scheduled posts atomically and marks failures cleanly', async () => {
    const prisma = createNewsPrisma();
    const discord = createFakeDiscord({
        channels: {
            [CHANNEL_A]: {},
            [CHANNEL_B]: { failSend: true },
        },
    });
    const config = createFakeConfig();
    const service = new NewsService(discord, config, prisma);
    const task = new ScheduledNewsTask(prisma, service, discord);

    const pastTime = new Date(Date.now() - 5000);
    const okRow = await prisma.newsPost.create({
        data: {
            guildId: GUILD_A,
            status: 'SCHEDULED',
            channelId: CHANNEL_A,
            title: 'Auto Post',
            content: 'Hello on time',
            scheduledAt: pastTime,
        },
    });
    const failRow = await prisma.newsPost.create({
        data: {
            guildId: GUILD_A,
            status: 'SCHEDULED',
            channelId: CHANNEL_B,
            title: 'Broken Post',
            content: 'Will fail',
            scheduledAt: pastTime,
        },
    });

    await task.tick();

    const okAfter = await prisma.newsPost.findFirst({ where: { id: okRow.id } });
    const failAfter = await prisma.newsPost.findFirst({ where: { id: failRow.id } });
    assert.equal(okAfter.status, 'SENT');
    assert.ok(okAfter.messageId);
    assert.equal(failAfter.status, 'FAILED');
    assert.match(failAfter.lastError, /Discord send failed/);

    // Re-running executeScheduledPost on already SENT post is a no-op
    assert.equal(await service.executeScheduledPost(okRow), false);
});

test('NewsService templates CRUD enforces guild isolation and max template limit', async () => {
    const prisma = createNewsPrisma();
    const discord = createFakeDiscord();
    const service = new NewsService(discord, createFakeConfig(), prisma);

    const created = await service.saveTemplate(
        GUILD_A,
        newsTemplateSchema.parse({
            name: 'Patch Notes',
            type: 'update',
            title: 'v1.0',
            content: '- Feature A',
        }),
    );
    assert.equal(created.name, 'Patch Notes');

    const updated = await service.saveTemplate(
        GUILD_A,
        newsTemplateSchema.parse({
            id: created.id,
            name: 'Patch Notes v2',
            type: 'update',
            title: 'v2.0',
            content: '- Feature B',
        }),
    );
    assert.equal(updated.name, 'Patch Notes v2');

    // Cross-guild delete rejected
    await assert.rejects(() => service.removeTemplate(GUILD_B, created.id), /ไม่พบเทมเพลตนี้/);

    // Enforce max limit
    for (let i = 1; i < NEWS_LIMITS.maxTemplatesPerGuild; i++) {
        await service.saveTemplate(GUILD_A, newsTemplateSchema.parse({ name: `Tpl ${i}` }));
    }
    await assert.rejects(() => service.saveTemplate(GUILD_A, newsTemplateSchema.parse({ name: 'Overflow' })), /สูงสุด/);

    await service.removeTemplate(GUILD_A, created.id);
    const list = await service.listTemplates(GUILD_A);
    assert.equal(list.templates.length, NEWS_LIMITS.maxTemplatesPerGuild - 1);
});

test('NewsController delegates endpoints and records audit targetId', async () => {
    const prisma = createNewsPrisma();
    const discord = createFakeDiscord({ channels: { [CHANNEL_A]: {} } });
    const config = createFakeConfig({ [`${GUILD_A}:NEWS_CHANNEL_ID`]: CHANNEL_A });
    const service = new NewsService(discord, config, prisma);
    const controller = new NewsController(service);

    const audit = {};
    const sent = await controller.send(
        GUILD_A,
        newsSchema.parse({ title: 'Controller Test', content: 'Body' }),
        { displayName: 'Tester' },
        audit,
    );
    assert.equal(sent.success, true);
    assert.equal(audit.targetId, sent.post.id);

    const tplAudit = {};
    const tpl = await controller.saveTemplate(GUILD_A, newsTemplateSchema.parse({ name: 'Quick Tpl' }), tplAudit);
    assert.equal(tplAudit.targetId, tpl.id);

    const list = await controller.listTemplates(GUILD_A);
    assert.equal(list.templates.length, 1);
    assert.ok(NewsModule);
});
