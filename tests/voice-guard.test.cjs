const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const path = require('node:path');

const req = createRequire(path.resolve('apps/backend/package.json'));
req('reflect-metadata');
const { ChannelType } = req('discord.js');
const { voiceGuardChannelSchema, voiceGuardChannelDeleteSchema, voiceGuardUserSchema } = req('@notstack/shared');

const { VoiceGuardModule } = require('../apps/backend/dist/voice-guard/voice-guard.module');
const { VoiceGuardChannelDto } = require('../apps/backend/dist/voice-guard/dto/voice-guard-channel.dto');
const { VoiceGuardChannelDeleteDto } = require('../apps/backend/dist/voice-guard/dto/voice-guard-channel-delete.dto');
const { VoiceGuardUserDto } = require('../apps/backend/dist/voice-guard/dto/voice-guard-user.dto');
const { WhitelistController, BlacklistController } = require('../apps/backend/dist/voice-guard/voice-guard.controller');
const { VoiceGuardService } = require('../apps/backend/dist/voice-guard/voice-guard.service');
const { VoiceStateListener } = require('../apps/backend/dist/voice-guard/listeners/voice-state.listener');

test('VoiceGuardModule, DTOs, and schemas validate inputs and numeric flags', () => {
    assert.ok(VoiceGuardModule);
    assert.ok(VoiceGuardChannelDto.schema);
    assert.ok(VoiceGuardChannelDeleteDto.schema);
    assert.ok(VoiceGuardUserDto.schema);

    const parsed = voiceGuardChannelSchema.parse({ channelId: '12345678901234567', enabled: 1, notify: 0 });
    assert.equal(parsed.enabled, true);
    assert.equal(parsed.notify, false);
    assert.equal(voiceGuardChannelDeleteSchema.safeParse({ channelId: '12345678901234567' }).success, true);
    assert.equal(voiceGuardUserSchema.safeParse({ channelId: '12345678901234567', userId: '98765432109876543' }).success, true);
});

test('VoiceGuardService CRUD, cross-guild IDOR protection, voice-type check, and rule cache invalidation', async () => {
    const wlChannels = new Map();
    const blChannels = new Map();
    const wlUsers = new Map();
    const blUsers = new Map();
    let ruleQueries = 0;

    const makeChannelRepo = (map) => ({
        findMany: async ({ where }) => [...map.values()].filter((r) => r.guildId === where.guildId),
        findUnique: async ({ where }) => {
            ruleQueries++;
            return map.get(where.channelId) ?? null;
        },
        upsert: async ({ where, create, update }) => {
            const cur = map.get(where.channelId);
            map.set(where.channelId, cur ? { ...cur, ...update } : { ...create });
        },
        deleteMany: async ({ where }) => {
            map.delete(where.channelId);
        },
    });
    const makeUserRepo = (map) => ({
        findMany: async ({ where }) => {
            const rows = [...map.values()];
            if (where.channelId?.in) return rows.filter((r) => where.channelId.in.includes(r.channelId));
            return rows.filter((r) => r.channelId === where.channelId);
        },
        createMany: async ({ data }) => {
            for (const item of data) map.set(`${item.channelId}:${item.userId}`, item);
        },
        deleteMany: async ({ where }) => {
            if (where.userId) map.delete(`${where.channelId}:${where.userId}`);
            else {
                for (const key of [...map.keys()]) if (key.startsWith(`${where.channelId}:`)) map.delete(key);
            }
        },
    });

    const prisma = {
        $transaction: (ops) => Promise.all(ops),
        voiceWhitelistChannel: makeChannelRepo(wlChannels),
        voiceBlacklistChannel: makeChannelRepo(blChannels),
        voiceWhitelistUser: makeUserRepo(wlUsers),
        voiceBlacklistUser: makeUserRepo(blUsers),
    };
    const discord = {
        requireReady() {},
        guild: () => null,
        fetchGuildChannel: async (_gid, cid) => {
            if (cid === 'vc1' || cid === 'vc2') return { id: cid, name: `Voice ${cid}`, type: ChannelType.GuildVoice };
            if (cid === 'txt1') return { id: cid, name: 'text-room', type: ChannelType.GuildText };
            return null;
        },
        cacheMembers: async () => {},
        fetchUser: async () => null,
    };

    const service = new VoiceGuardService(prisma, discord);

    // Empty overview returns [] immediately
    assert.deepEqual(await service.overview('whitelist', 'g1'), []);

    // Rejects non-voice channel on creation
    await assert.rejects(service.setEnabled('whitelist', 'g1', 'txt1', true), /ไม่พบห้องเสียงนี้ในเซิร์ฟเวอร์/);

    // Rejects deleting or adding users to unconfigured channel
    await assert.rejects(service.deleteChannel('whitelist', 'g1', 'vc1'), /ยังไม่ได้อยู่ในรายการ/);
    await assert.rejects(service.addUser('whitelist', 'g1', 'vc1', 'u1'), /ยังไม่ได้อยู่ในรายการ/);

    // Enable whitelist & blacklist on vc1, add user, verify rules cache
    await service.setEnabled('whitelist', 'g1', 'vc1', true);
    await service.setNotify('whitelist', 'g1', 'vc1', false);
    await service.addUser('whitelist', 'g1', 'vc1', 'u1');
    await service.setEnabled('blacklist', 'g1', 'vc1', true);
    await service.addUser('blacklist', 'g1', 'vc1', 'u2');

    // Cross-guild IDOR blocked!
    await assert.rejects(service.setEnabled('whitelist', 'g2', 'vc1', false), /ไม่พบห้องนี้ในเซิร์ฟเวอร์/);
    await assert.rejects(service.removeUser('blacklist', 'g2', 'vc1', 'u2'), /ไม่พบห้องนี้ในเซิร์ฟเวอร์/);

    ruleQueries = 0;
    const r1 = await service.rules('vc1');
    assert.equal(r1.whitelist.enabled, true);
    assert.equal(r1.whitelist.notify, false);
    assert.equal(r1.whitelist.userIds.has('u1'), true);
    assert.equal(r1.blacklist.enabled, true);
    assert.equal(r1.blacklist.userIds.has('u2'), true);
    const afterFirst = ruleQueries;

    // Second read hits cache
    const r2 = await service.rules('vc1');
    assert.equal(ruleQueries, afterFirst);
    assert.equal(r2.whitelist.userIds.has('u1'), true);

    // Mutation invalidates cache
    await service.removeUser('whitelist', 'g1', 'vc1', 'u1');
    const r3 = await service.rules('vc1');
    assert.equal(r3.whitelist.userIds.has('u1'), false);

    // Delete channel clears users too
    await service.deleteChannel('blacklist', 'g1', 'vc1');
    const r4 = await service.rules('vc1');
    assert.equal(r4.blacklist, null);
});

test('WhitelistController and BlacklistController record audit actions and dispatch notify vs enabled', async () => {
    const calls = [];
    const stub = {
        overview: async (mode, gid) => {
            calls.push(['overview', mode, gid]);
            return [];
        },
        setNotify: async (mode, gid, cid, val) => calls.push(['setNotify', mode, gid, cid, val]),
        setEnabled: async (mode, gid, cid, val) => calls.push(['setEnabled', mode, gid, cid, val]),
        deleteChannel: async (mode, gid, cid) => calls.push(['deleteChannel', mode, gid, cid]),
        addUser: async (mode, gid, cid, uid) => calls.push(['addUser', mode, gid, cid, uid]),
        removeUser: async (mode, gid, cid, uid) => calls.push(['removeUser', mode, gid, cid, uid]),
    };

    const wl = new WhitelistController(stub);
    const bl = new BlacklistController(stub);

    const a1 = {};
    await wl.updateChannel('g1', { channelId: 'c1', notify: false }, a1);
    assert.equal(a1.action, 'voice_guard.whitelist_channel.update');

    const a2 = {};
    await bl.updateChannel('g1', { channelId: 'c1', enabled: true }, a2);
    assert.equal(a2.action, 'voice_guard.blacklist_channel.update');

    const a3 = {};
    await wl.addUser('g1', { channelId: 'c1', userId: 'u1' }, a3);
    assert.equal(a3.action, 'voice_guard.whitelist_user.add');

    const a4 = {};
    await bl.removeUser('g1', { channelId: 'c1', userId: 'u1' }, a4);
    assert.equal(a4.action, 'voice_guard.blacklist_user.remove');

    const a5 = {};
    await wl.deleteChannel('g1', { channelId: 'c1' }, a5);
    assert.equal(a5.action, 'voice_guard.whitelist_channel.delete');

    await wl.list('g1');
    assert.equal(calls.length, 6);
});

test('VoiceStateListener enforces whitelist and blacklist, sends DM only when notify is on, and logs leave/move', async () => {
    const disconnected = [];
    const dms = [];
    const historyAppends = [];
    const sentLogs = [];
    const rulesByChannel = new Map([
        ['wl-room', { whitelist: { enabled: true, notify: true, userIds: new Set(['allowed']) }, blacklist: null }],
        ['bl-room', { whitelist: null, blacklist: { enabled: true, notify: false, userIds: new Set(['banned']) } }],
        ['open-room', { whitelist: null, blacklist: null }],
    ]);

    const listener = new VoiceStateListener(
        { rules: async (cid) => rulesByChannel.get(cid) ?? { whitelist: null, blacklist: null } },
        {
            isHome: (gid) => gid === 'home-g',
            fetchGuildChannel: async () => ({
                isSendable: () => true,
                send: async (payload) => sentLogs.push(payload),
            }),
        },
        { get: async () => 'log-ch' },
        { appendVoiceHistory: async (line) => historyAppends.push(line) },
        { sendsToDiscord: async () => false },
    );

    const makeMember = (id, bot = false) => ({
        id,
        user: { bot, tag: `${id}#0001`, displayAvatarURL: () => 'https://cdn/av.png' },
        send: async (msg) => dms.push({ id, msg }),
        voice: { disconnect: async () => disconnected.push(id) },
    });

    // Bot ignored
    await listener.onVoiceStateUpdate(
        { channelId: null, guild: { id: 'home-g' }, member: makeMember('bot1', true) },
        { channelId: 'wl-room', channel: { name: 'VIP' }, guild: { id: 'home-g' }, member: makeMember('bot1', true) },
    );
    assert.equal(disconnected.length, 0);

    // Whitelist kicks unauthorized user & sends DM
    await listener.onVoiceStateUpdate(
        { channelId: null, guild: { id: 'home-g' }, member: makeMember('intruder') },
        { channelId: 'wl-room', channel: { name: 'VIP' }, guild: { id: 'home-g' }, member: makeMember('intruder') },
    );
    assert.deepEqual(disconnected, ['intruder']);
    assert.equal(dms.length, 1);
    assert.equal(sentLogs.length, 0, 'enforced kick should stop voice log');

    // Blacklist kicks banned user & skips DM when notify is false
    await listener.onVoiceStateUpdate(
        { channelId: null, guild: { id: 'home-g' }, member: makeMember('banned') },
        { channelId: 'bl-room', channel: { name: 'Team' }, guild: { id: 'home-g' }, member: makeMember('banned') },
    );
    assert.deepEqual(disconnected, ['intruder', 'banned']);
    assert.equal(dms.length, 1);

    // Move event in home guild logs to history and log channel
    await listener.onVoiceStateUpdate(
        { channelId: 'open-room', channel: { name: 'Room A' }, guild: { id: 'home-g' }, member: makeMember('allowed') },
        { channelId: 'wl-room', channel: { name: 'VIP' }, guild: { id: 'home-g' }, member: makeMember('allowed') },
    );
    assert.equal(historyAppends.length, 1);
    assert.equal(sentLogs.length, 1);

    // Leave event in non-home guild skips history append
    await listener.onVoiceStateUpdate(
        { channelId: 'open-room', channel: { name: 'Room A' }, guild: { id: 'other-g' }, member: makeMember('allowed') },
        { channelId: null, channel: null, guild: { id: 'other-g' }, member: makeMember('allowed') },
    );
    assert.equal(historyAppends.length, 1);
    assert.equal(sentLogs.length, 2);
});
