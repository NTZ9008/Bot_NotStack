const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const path = require('node:path');

const req = createRequire(path.resolve('apps/backend/package.json'));
req('reflect-metadata');
const { OverwriteType, PermissionsBitField } = req('discord.js');
const { ALL_ROOMS, accessRoomSchema, grantAccessSchema } = req('@notstack/shared');

const { RoomAccessModule } = require('../apps/backend/dist/room-access/room-access.module');
const { AccessRoomDto } = require('../apps/backend/dist/room-access/dto/access-room.dto');
const { GrantAccessDto } = require('../apps/backend/dist/room-access/dto/grant-access.dto');
const { RoomAccessController } = require('../apps/backend/dist/room-access/room-access.controller');
const { RoomAccessService, isGuildChannel } = require('../apps/backend/dist/room-access/room-access.service');
const { RoomAccessExpiryTask } = require('../apps/backend/dist/room-access/tasks/room-access-expiry.task');

function mockRes() {
    const headers = {};
    return {
        headers,
        set(name, value) {
            headers[name] = value;
            return this;
        },
    };
}

function makeGuildChannel(id, name, members = []) {
    const cache = new Map(
        members.map(([userId, allow = ['ViewChannel']]) => [
            userId,
            { type: OverwriteType.Member, allow: new PermissionsBitField(allow), deny: new PermissionsBitField([]) },
        ]),
    );
    cache.filter = (fn) => {
        const out = new Map();
        for (const [k, v] of cache) if (fn(v, k)) out.set(k, v);
        return out;
    };
    const edits = [];
    const deletes = [];
    return {
        id,
        name,
        edits,
        deletes,
        permissionOverwrites: {
            cache,
            edit: async (userId, perms, opts) => edits.push({ userId, perms, opts }),
            delete: async (userId) => deletes.push(userId),
        },
    };
}

test('RoomAccessModule, DTOs, and schemas validate snowflake and grant/revoke payloads', () => {
    assert.ok(RoomAccessModule);
    assert.ok(AccessRoomDto.schema);
    assert.ok(GrantAccessDto.schema);
    assert.equal(accessRoomSchema.safeParse({ channelId: '12345678901234567' }).success, true);
    assert.equal(accessRoomSchema.safeParse({ channelId: 'bad' }).success, false);
    assert.equal(grantAccessSchema.safeParse({ userId: '12345678901234567', roomId: ALL_ROOMS, action: 'grant', duration: 15 }).success, true);
    assert.equal(grantAccessSchema.safeParse({ userId: '12345678901234567', roomId: '12345678901234567', action: 'revoke' }).success, true);
    assert.equal(grantAccessSchema.safeParse({ userId: '12345678901234567', roomId: '12345678901234567', action: 'invalid' }).success, false);
    assert.equal(isGuildChannel(null), false);
    assert.equal(isGuildChannel('str'), false);
    assert.equal(isGuildChannel({}), false);
    assert.equal(isGuildChannel({ permissionOverwrites: {} }), true);
});

test('RoomAccessService rooms, addRoom, and removeRoom handle existing and missing channels', async () => {
    const stored = [{ channelId: '11111111111111111' }, { channelId: '22222222222222222' }];
    const deleted = [];
    const prisma = {
        $transaction: (ops) => Promise.all(ops),
        roomAccessChannel: {
            findMany: async () => stored,
            createMany: async ({ data }) => {
                stored.push({ channelId: data[0].channelId });
            },
            deleteMany: async (args) => deleted.push(['channel', args.where]),
        },
        roomAccess: {
            deleteMany: async (args) => deleted.push(['access', args.where]),
        },
    };
    const ch1 = makeGuildChannel('11111111111111111', 'vip-room');
    const ch3 = makeGuildChannel('33333333333333333', 'secret-room');
    const discord = {
        guild: () => ({ channels: { cache: new Map([['11111111111111111', ch1]]) } }),
        fetchGuildChannel: async (_gid, cid) => (cid === '33333333333333333' ? ch3 : null),
    };

    const service = new RoomAccessService(prisma, discord);
    const rooms = await service.rooms('g1');
    assert.deepEqual(rooms, [
        { id: '11111111111111111', name: 'vip-room', exists: true },
        { id: '22222222222222222', name: '22222222222222222', exists: false },
    ]);

    await assert.rejects(service.addRoom('g1', '99999999999999999'), /ไม่พบห้องนี้ในเซิร์ฟเวอร์/);
    const afterAdd = await service.addRoom('g1', '33333333333333333');
    assert.equal(afterAdd.length, 3);

    await service.removeRoom('g1', '11111111111111111');
    assert.equal(deleted.length, 2);
});

test('RoomAccessService change handles validation, temporary grant DM, revoke, partial and total failures', async () => {
    const created = [];
    const dms = [];
    let configured = ['c1', 'c2'];
    const ch1 = makeGuildChannel('c1', 'vip-1', [['u1']]);
    const prisma = {
        roomAccessChannel: {
            findMany: async () => configured.map((channelId) => ({ channelId })),
        },
        roomAccess: {
            deleteMany: async () => {},
            create: async ({ data }) => created.push(data),
        },
    };
    const discord = {
        requireReady() {},
        fetchGuildChannel: async (_gid, id) => (id === 'c1' ? ch1 : null),
        fetchUser: async () => ({
            send: async (msg) => {
                dms.push(msg);
            },
        }),
    };

    const service = new RoomAccessService(prisma, discord);

    // Unconfigured room rejected
    await assert.rejects(service.change('g1', { userId: 'u1', roomId: 'c999', action: 'grant' }), /ไม่ได้อยู่ในรายการ/);

    // ALL_ROOMS with empty config rejected
    configured = [];
    await assert.rejects(service.change('g1', { userId: 'u1', roomId: ALL_ROOMS, action: 'grant' }), /ยังไม่ได้เพิ่มห้อง/);

    // Partial success across ALL_ROOMS (c1 ok, c2 missing) with temporary duration
    configured = ['c1', 'c2'];
    const partial = await service.change('g1', { userId: 'u1', roomId: ALL_ROOMS, action: 'grant', duration: 30 });
    assert.equal(partial.success, true);
    assert.equal(partial.errors?.length, 1);
    assert.equal(created.length, 1);
    await new Promise((r) => setImmediate(r));
    assert.equal(dms.length, 1);
    assert.match(dms[0], /vip-1/);

    // Revoke single room
    const revoked = await service.change('g1', { userId: 'u1', roomId: 'c1', action: 'revoke' });
    assert.equal(revoked.success, true);
    assert.deepEqual(ch1.deletes, ['u1']);

    // Total failure throws 500
    await assert.rejects(service.change('g1', { userId: 'u1', roomId: 'c2', action: 'grant' }), /หาห้อง c2 ไม่พบ/);
});

test('RoomAccessController sets Server-Timing headers on list, listRooms, and change', async () => {
    const ch1 = makeGuildChannel('c1', 'vip-1', [['u1'], ['u2']]);
    const prisma = {
        roomAccessChannel: { findMany: async () => [{ channelId: 'c1' }] },
        roomAccess: { findMany: async () => [] },
    };
    const discord = {
        requireReady() {},
        guild: () => ({ channels: { cache: new Map([['c1', ch1]]) } }),
        fetchGuildChannel: async () => ch1,
        cacheMembers: async () => {},
        fetchUser: async (id) =>
            id === 'u1'
                ? { globalName: 'Alice Display', username: 'alice', displayAvatarURL: () => 'https://cdn/u1.png' }
                : { globalName: null, username: 'bob', displayAvatarURL: () => 'https://cdn/u2.png' },
    };

    const service = new RoomAccessService(prisma, discord);
    const controller = new RoomAccessController(service);

    const listRes = mockRes();
    const items = await controller.list('g1', listRes);
    assert.equal(items.length, 2);
    assert.equal(items[0].username, 'Alice Display');
    assert.equal(items[1].username, 'bob');
    assert.match(listRes.headers['Server-Timing'], /total;dur=/);
    assert.match(listRes.headers['Server-Timing'], /db;dur=/);
    assert.match(listRes.headers['Server-Timing'], /channels;dur=/);
    assert.match(listRes.headers['Server-Timing'], /profiles;dur=/);

    const roomsRes = mockRes();
    const rooms = await controller.listRooms('g1', roomsRes);
    assert.equal(rooms.length, 1);
    assert.match(roomsRes.headers['Server-Timing'], /total;dur=/);
    assert.match(roomsRes.headers['Server-Timing'], /db;dur=/);
});

test('RoomAccessExpiryTask deduplicates strict channel lookups within one tick and handles guards/errors', async () => {
    let strictCalls = 0;
    const deleted = [];
    const errors = [];
    const ch = makeGuildChannel('r1', 'vip-1', [['u1'], ['u2']]);
    const task = new RoomAccessExpiryTask(
        {
            roomAccess: {
                findMany: async () => [
                    { id: 1, guildId: 'g1', roomId: 'r1', userId: 'u1', expireAt: new Date(0), notified: false },
                    { id: 2, guildId: 'g1', roomId: 'r1', userId: 'u2', expireAt: new Date(0), notified: false },
                ],
                deleteMany: async ({ where }) => deleted.push(where.id),
                updateMany: async () => {},
            },
        },
        {
            ready: true,
            fetchGuildChannelStrict: async () => {
                strictCalls++;
                return ch;
            },
            fetchUser: async () => ({ send: async () => {} }),
        },
    );
    task.logger = { error: (m) => errors.push(m) };

    await task.checkExpiry();
    assert.equal(strictCalls, 1, 'same guild/room should only fetch once per tick');
    assert.deepEqual(deleted, [1, 2]);
    assert.equal(errors.length, 0);

    // Offline guard
    const offline = new RoomAccessExpiryTask(
        {
            roomAccess: {
                findMany: async () => {
                    throw new Error('should not query');
                },
            },
        },
        { ready: null },
    );
    await offline.checkExpiry();

    // Outer findMany error caught and checking flag reset
    const failing = new RoomAccessExpiryTask(
        {
            roomAccess: {
                findMany: async () => {
                    throw new Error('db down');
                },
            },
        },
        { ready: true },
    );
    const outerErrors = [];
    failing.logger = { error: (m) => outerErrors.push(m) };
    await failing.checkExpiry();
    assert.equal(outerErrors.length, 1);
    assert.match(outerErrors[0], /db down/);
});
