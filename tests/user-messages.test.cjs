// ข้อความที่ผู้ใช้/แอดมินเห็นตอนมีอะไรผิดพลาดหรือยังตั้งค่าไม่ครบ และข้อความไทยที่ต้องตรงกับไฟล์แปลของหน้าเว็บ
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
require('./ts-loader.cjs');

const req = createRequire(path.resolve('apps/backend/package.json'));
req('reflect-metadata');
const { Logger } = req('@nestjs/common');
const { AuditLogEvent, ChannelType } = req('discord.js');
const dist = (file) => require(`../apps/backend/dist/${file}`);
const shared = require('../packages/shared/dist');

const G = '11111111111111111';
const noConfig = { get: () => undefined };

// เก็บข้อความ log แทนการพิมพ์ออกจอ
function captureLogs(t) {
    const lines = [];
    for (const level of ['log', 'warn', 'error']) t.mock.method(Logger.prototype, level, (message) => lines.push(String(message)));
    return lines;
}

function slashInteraction() {
    const sent = [];
    const push = async (payload) => sent.push(payload);
    const user = { id: 'u1', username: 'boat', bot: false };
    return {
        sent,
        guildId: G,
        user,
        member: null,
        inCachedGuild: () => true,
        options: { getUser: () => null, getMember: () => null },
        reply: push,
        deferReply: async () => {},
        editReply: push,
    };
}

test('Thai labels the dashboard translates by text exist word for word in th.json', () => {
    const th = require('../apps/frontend/src/locales/th.json');
    const en = require('../apps/frontend/src/locales/en.json');
    const { NEWS_PRESETS } = require('../packages/shared/src/news.ts');
    const { PLACEHOLDERS } = require('../packages/shared/src/welcome.ts');
    const { CONFIG_KEYS } = require('../packages/shared/src/bot-config.ts');
    const texts = [
        ...Object.values(NEWS_PRESETS).map((preset) => preset.label),
        ...PLACEHOLDERS.map((placeholder) => placeholder.label),
        ...CONFIG_KEYS.map((config) => config.description),
        ...Object.values(shared.RANK_LAYOUT_LABELS),
        shared.defaultJiraOptions().panel.description,
    ];
    for (const text of texts) {
        const keys = Object.keys(th).filter((key) => th[key] === text);
        assert.ok(keys.length, `ไม่มีใน th.json: ${text}`);
        assert.ok(
            keys.some((key) => en[key]),
            `ไม่มีคำแปลอังกฤษ: ${text}`,
        );
    }
});

test('missing setup is explained in the log instead of failing later', async (t) => {
    const lines = captureLogs(t);
    new (dist('commands/slash/add-roles.command').AddRolesCommand)({}, noConfig);
    assert.match(lines.pop(), /VIP_ROLE_PASSWORD จึงยังใช้ \/addroles ไม่ได้/);

    const discord = new (dist('discord/discord.service').DiscordService)(noConfig);
    const login = t.mock.method(discord.client, 'login', async () => {});
    discord.onApplicationBootstrap();
    assert.match(lines.pop(), /ยังไม่ได้ตั้ง TOKEN จึงเปิดแค่ API/);
    assert.equal(login.mock.callCount(), 0);
    await discord.onApplicationShutdown();

    const { UsersService } = dist('users/users.service');
    const created = [];
    const seed = async (adminSeed, existing = null) => {
        const prisma = { user: { count: async () => 0, findUnique: async () => existing, create: async ({ data }) => created.push(data) } };
        await new UsersService(prisma, { adminSeed }).seedAdminFromEnv();
        return lines.join('\n');
    };
    assert.match(await seed({ username: '', password: '' }), /ยังไม่มีผู้ดูแลระบบ ให้ตั้ง ADMIN_USERNAME/);
    assert.match(await seed({ username: 'a b', password: 'x' }), /ยาว 3-32 ตัว จึงข้าม/);
    assert.match(await seed({ username: 'admin', password: 'x' }, { id: 1 }), /มีผู้ใช้ชื่อ admin อยู่แล้วแต่ไม่ใช่ ADMIN จึงข้าม/);
    assert.equal(created.length, 0);
    assert.match(await seed({ username: 'admin', password: 'PlainSecret#1' }), /ไม่ใช่ bcrypt hash ระบบจึง hash ให้แล้ว/);
    assert.match(created[0].passwordHash, /^\$2[aby]\$/);
});

test('/rank and /rankcard explain missing XP, a locked theme and the colour form', async () => {
    const { RankCommand } = dist('commands/slash/rank.command');
    const rank = slashInteraction();
    await new RankCommand({ renderRank: async () => ({ image: Buffer.from('x'), data: { rank: null, displayName: 'Boat' } }) }).execute(rank);
    assert.match(rank.sent[0].content, /\*\*Boat\*\* ยังไม่มี XP ในเซิร์ฟเวอร์นี้ พิมพ์แชท/);

    const { RankCardCommand } = dist('commands/slash/rankcard.command');
    const theme = shared.defaultRankTheme();
    const command = (members) =>
        new RankCardCommand(
            { renderRank: async () => ({ image: Buffer.from('x') }) },
            { theme: async () => ({ ...theme, members: { ...theme.members, ...members } }), memberStyle: async () => null },
            { listAssets: async () => [] },
        );
    const locked = slashInteraction();
    await command({ enabled: false }).execute(locked);
    assert.match(locked.sent[0].content, /ปิดการแต่งการ์ดเอง ทุกคนใช้ธีมของเซิร์ฟเวอร์/);
    const open = slashInteraction();
    await command({ enabled: true, layout: true, colors: true }).execute(open);
    assert.match(open.sent[0].content, /เลือกจากเมนูด้านล่าง เปลี่ยนแล้วบันทึกทันที/);
    const labels = command({})
        .colorModal(theme.style)
        .toJSON()
        .components.map((row) => row.components[0].label);
    assert.ok(labels.includes('สีพื้นหลังที่สอง (ไล่สี, ไม่บังคับ)'));
});

test('account and fund actions that are not allowed say what to do next', async () => {
    const { AuthService } = dist('auth/auth.service');
    await assert.rejects(
        new AuthService({}, {}, {}, {}, {}).changePassword({ id: 1, passwordHash: null }, {}, {}, {}),
        /ไม่มีรหัสผ่าน \(เข้าสู่ระบบด้วย Discord\) ให้ผู้ดูแลระบบตั้งให้/,
    );

    const { UsersController } = dist('users/users.controller');
    const target = { id: 2, username: null, role: 'USER', isActive: true, displayName: null };
    const users = new UsersController({}, { findById: async () => target }, {}, {});
    await assert.rejects(users.update('2', { password: 'NewStrongPass#1' }, { id: 1 }, {}), /ยังไม่มี username กรุณากำหนด username/);

    const { FundService } = dist('fund/fund.service');
    const fund = new FundService({ fundTopic: { findFirst: async () => ({ id: 1, closed: true }) }, fundMember: { findFirst: async () => ({ id: 5 }) } }, {});
    await assert.rejects(fund.updateMember(G, 1, 5, { paidAmount: 10 }), /ปิดการเก็บเงินแล้ว เปิดอีกครั้งก่อนแก้ไขยอดเงิน/);
    await assert.rejects(fund.addPayment(G, 1, {}, 'admin'), /ปิดการเก็บเงินแล้ว เปิดอีกครั้งก่อนบันทึกรายการ/);
});

test('Jira problems tell the member or admin what to check', async (t) => {
    captureLogs(t);
    const { JiraClient } = dist('jira/clients/jira.client');
    const client = new JiraClient();
    client.fetchImpl = async () => {
        throw new Error('ENOTFOUND');
    };
    await assert.rejects(
        client.myself({ siteUrl: 'https://acme.atlassian.net', email: 'a@b.c', apiToken: 'x' }),
        /เชื่อมต่อ Jira ไม่ได้ ตรวจ site URL อีกครั้ง/,
    );

    const { JiraService } = dist('jira/jira.service');
    const denied = async () => {
        throw new Error('Missing Permissions');
    };
    const channel = { name: 'cards', isSendable: () => true, send: denied, delete: denied };
    const jira = new JiraService({}, { requireReady: () => {}, fetchGuildChannel: async () => channel }, client, { get: () => 'x'.repeat(48) });
    jira.getSettings = async () => ({ panelChannelId: 'c1', panelMessageId: null, options: shared.defaultJiraOptions() });
    jira.findTicket = async () => ({ id: 1, channelId: 'c1', closedAt: null });
    await assert.rejects(jira.sendPanel(G), /ส่งข้อความเข้า #cards ไม่ได้ ตรวจสิทธิ์/);
    await assert.rejects(jira.closeTicket(G, 1, 'test'), /ลบห้องไม่ได้ ตรวจสิทธิ์ จัดการห้อง ของบอท \(Missing Permissions\)/);

    const { JiraInteractionListener } = dist('jira/listeners/jira-interaction.listener');
    const press = async (customId, overrides) => {
        const replies = [];
        const push = async (payload) => replies.push(payload.content ?? payload);
        const settings = { enabled: true, options: { ...shared.defaultJiraOptions(), issueTypes: [] } };
        const service = { getSettings: async () => settings, missingSetup: () => null, findOpenTicket: async () => null, ...overrides };
        const listener = new JiraInteractionListener(service, {}, {});
        const user = { id: 'u1', username: 'boat' };
        await listener.onInteraction({
            customId,
            user,
            guild: { id: G },
            guildId: G,
            channelId: 'c1',
            member: {},
            inCachedGuild: () => true,
            isRepliable: () => true,
            isButton: () => true,
            isStringSelectMenu: () => false,
            isModalSubmit: () => false,
            reply: push,
            deferReply: async () => {},
            editReply: push,
        });
        return replies.at(-1);
    };
    assert.match(await press('jira:open', { missingSetup: () => 'Project key' }), /ตั้งค่าไม่ครบ แจ้งแอดมิน \(Project key\)/);
    assert.match(await press('jira:open', { findOpenTicket: async () => ({ channel: { id: 'c9' } }) }), /<#c9> ปิดห้องเดิมก่อน/);
    const ticket = { id: 1, userId: 'u1', channelId: 'c1', issueKey: null, closedAt: null };
    assert.match(await press('jira:form:1', { findTicket: async () => ticket }), /ยังไม่มีประเภท card ให้เลือก แจ้งแอดมิน/);
});

test('panels and tickets that Discord rejects point at the missing permission', async (t) => {
    captureLogs(t);
    const denied = async () => {
        throw new Error('Missing Permissions');
    };
    const discord = { requireReady: () => {}, fetchGuildChannel: async () => ({ name: 'lobby', isSendable: () => true, send: denied }) };

    const { ReactionRolesService } = dist('reaction-roles/reaction-roles.service');
    const roles = new ReactionRolesService({}, discord);
    const item = { id: 1, roleId: '22222222222222222', label: 'Dev', emoji: null, description: null, style: 'PRIMARY', sortOrder: 0 };
    roles.requirePanel = async () => ({
        id: 1,
        channelId: 'c1',
        messageId: null,
        title: 'Roles',
        description: '',
        color: '#5865F2',
        mode: 'BUTTON',
        allowMultiple: true,
        items: [item],
    });
    await assert.rejects(roles.publishPanel(G, 1), /ส่งข้อความเข้า #lobby ไม่ได้ ตรวจสิทธิ์ ส่งข้อความ \/ ฝังลิงก์ และ Emoji/);

    const { TicketsService } = dist('tickets/tickets.service');
    const tickets = new TicketsService({}, discord);
    const config = {
        categoryId: 'cat',
        panelChannelId: 'c1',
        panelMessageId: null,
        panelTitle: 'Help',
        panelDescription: 'x',
        panelColor: '#5865F2',
        staffRoleIds: [],
        maxOpenPerUser: 1,
    };
    tickets.getConfig = async () => config;
    await assert.rejects(tickets.publishPanel(G), /ส่งข้อความเข้า #lobby ไม่ได้ กรุณาตรวจสิทธิ์/);

    const { TicketInteractionListener } = dist('tickets/listeners/ticket-interaction.listener');
    const { TICKET_IDS } = dist('tickets/utils/tickets.messages');
    const removed = [];
    const open = async (settings) => {
        const replies = [];
        const push = async (payload) => replies.push(payload.content ?? payload);
        const service = { getConfig: async () => settings, reconcileOpenTickets: async () => [], createTicket: async () => ({ id: 7, ticketNumber: 1 }) };
        const prisma = { ticket: { delete: async ({ where }) => removed.push(where.id) } };
        const category = { id: 'cat', type: ChannelType.GuildCategory };
        const guild = {
            id: G,
            roles: { everyone: { id: G }, cache: new Map() },
            members: { me: { id: 'bot' } },
            channels: { cache: new Map([['cat', category]]), create: denied },
        };
        await new TicketInteractionListener(service, prisma).onInteraction({
            customId: TICKET_IDS.open,
            guild,
            guildId: G,
            user: { id: 'u1', username: 'boat' },
            inCachedGuild: () => true,
            isRepliable: () => true,
            isButton: () => true,
            reply: push,
            deferReply: async () => {},
            editReply: push,
        });
        return replies.at(-1);
    };
    assert.match(await open({ ...config, categoryId: null }), /สำหรับสร้างห้อง กรุณาแจ้งแอดมิน/);
    assert.match(await open(config), /ไม่สามารถสร้างห้องได้ กรุณาแจ้งแอดมิน/);
    assert.deepEqual(removed, [7]);
});

test('level-up, rank card, PR mention and voice listen report why something is skipped', async (t) => {
    const lines = captureLogs(t);
    const { LevelUpService } = dist('rank/level-up.service');
    const me = { permissions: { has: () => true }, roles: { highest: { position: 9 } } };
    const discord = { guild: () => ({ id: G, members: { me }, roles: { cache: new Map() } }), fetchGuildChannel: async () => null };
    const warnings = await new LevelUpService({}, {}, {}, discord, {}).warnings(G, {
        rewards: [],
        announce: true,
        destination: 'channel',
        channelId: 'c1',
        showCard: true,
    });
    assert.deepEqual(warnings, ['บอทส่งข้อความ/แนบรูปในห้องประกาศที่เลือกไม่ได้ เช็คสิทธิ์ของบอทในห้องนั้น']);

    const { RankCardController } = dist('rank/rank-card.controller');
    const theme = shared.defaultRankTheme();
    const store = { theme: async () => ({ ...theme, members: { ...theme.members, enabled: false } }), memberStyle: async () => null };
    const card = await new RankCardController(store, {}, {}, {}, { guild: () => ({ members: { fetch: async () => ({}) } }) }).myCard(G, { discordId: 'u1' });
    assert.equal(card.available, false);
    assert.match(card.reason, /ปิดการแต่งการ์ดเอง ทุกคนใช้ธีมของเซิร์ฟเวอร์/);

    const { PrBotService } = dist('pr-bot/pr-bot.service');
    const prBot = new PrBotService({ getMentionForRepo: async () => 'frontman' }, {}, {}, noConfig, {}, {});
    assert.equal(await prBot.resolveMention(G, { full_name: 'org/repo' }, null), '@frontman');
    assert.match(lines.pop(), /ไม่พบ role ชื่อ "frontman" ใน guild จึงส่งเป็นข้อความเฉยๆ/);

    const { VoiceListenService } = dist('voice-listen/voice-listen.service');
    const voice = new VoiceListenService({ guild: () => null });
    const left = t.mock.method(voice, 'destroy', () => {});
    voice.sessions.set(G, { guildId: G, connection: {}, emptySince: 0 });
    voice.sweep(Date.now());
    assert.equal(left.mock.callCount(), 1);
    assert.match(lines.pop(), /ไม่มีใครอยู่ในห้องแล้ว บอทออกจากห้องเสียง/);
    voice.sessions.clear();
});

test('Log Manager embeds stay readable when Discord gives no content', async () => {
    const sent = [];
    const logs = {
        isActive: () => true,
        pushAuditEntry: () => {},
        fetchExecutor: async () => null,
        sendLog: async (_guild, key, payload) => sent.push({ key, ...payload }),
    };
    const guild = { id: G };
    const valueOf = (entry, name) => entry.fields.find((f) => f?.name.includes(name)).value;

    const { MessageLogListener } = dist('log-manager/listeners/message-log.listener');
    const messages = new MessageLogListener(logs);
    const message = (content) => ({ guild, content, channelId: 'c1', channel: {}, author: { id: 'u1' }, url: 'https://discord.com/x' });
    await messages.onMessageDelete(message(''));
    assert.equal(valueOf(sent[0], 'เนื้อหา'), '*(ไม่มีข้อความ อาจเป็นรูปหรือ embed)*');
    messages.onMessageUpdate(message(null), message('ใหม่'));
    assert.equal(sent[1].description, 'ข้อความใน <#c1> ถูกแก้ไข [ไปที่ข้อความ](https://discord.com/x)');
    assert.equal(valueOf(sent[1], 'ก่อนแก้ไข'), '*(ไม่ทราบ เพราะข้อความเก่าเกินแคช)*');

    const { AuditLogListener } = dist('log-manager/listeners/audit-log.listener');
    const audit = new AuditLogListener(logs);
    await audit.onAuditEntry({ action: AuditLogEvent.WebhookCreate, executorId: 'u1', targetId: 'w1', extra: null, createdTimestamp: Date.now() }, guild);
    assert.equal(sent.at(-1).description, 'มีการสร้าง webhook ในเซิร์ฟเวอร์ ควรตรวจสอบว่าเป็นการกระทำที่ตั้งใจ');

    const { LogDispatcher } = dist('log-manager/services/log-dispatcher.service');
    const dispatcher = Object.assign(Object.create(LogDispatcher.prototype), { isActive: () => true, sendLog: logs.sendLog });
    const invite = { ...message('เข้ามาเลย https://discord.gg/abc123'), channel: { id: 'c1' }, author: { id: 'u1', username: 'boat' } };
    assert.equal(dispatcher.logInvitePosted(invite), true);
    assert.match(sent.at(-1).description, /โพสต์ลิงก์เชิญใน <#c1> \[ไปที่ข้อความ\]/);
});

test('weather reports explain an empty form, an expired image and a radar fallback', async (t) => {
    captureLogs(t);
    const { WeatherController } = dist('weather/weather.controller');
    const controller = new WeatherController({}, {}, {}, {});
    const options = shared.defaultWeatherOptions();
    const empty = {
        ...options,
        embed: { ...options.embed, title: '', description: '', fields: [] },
        chart: { ...options.chart, enabled: false },
        radar: { ...options.radar, enabled: false },
    };
    assert.throws(() => controller.assertValid({ enabled: false, channelId: '', options: empty }), /รายงานว่างเปล่า ต้องมีหัวข้อ/);
    await assert.rejects(controller.radar('expired', { set: () => {} }), /\(หมดอายุแล้ว\) แก้ค่าใดๆ/);

    t.mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 500 }));
    const { renderWeatherRadarWithFallback } = dist('weather/report/weather-report.builder');
    const { file, warnings } = await renderWeatherRadarWithFallback({ name: 'Bangkok', lat: 13.75, lon: 100.5 }, { ...options.radar, source: 'tmd' }, 25200);
    assert.equal(file, null);
    assert.match(warnings[0], /^แผนที่เรดาร์: .* จึงใช้ภาพจาก RainViewer แทน$/);
    assert.equal(warnings.length, 2);
});
