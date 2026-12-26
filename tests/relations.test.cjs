const { test } = require('node:test');
const assert = require('node:assert/strict');
require('./ts-loader.cjs');
const { RelationsService } = require('../apps/backend/dist/relations/relations.service');
const {
    buildVoiceSessions,
    createLink,
    departureFromEvents,
    forEachVoiceOverlap,
    groupChatExchanges,
    resolveStatus,
    splitVoice,
    toRelationPresence,
} = require('../apps/backend/dist/relations/relations.util');
const { relationPresenceLine, relationPresenceQuerySchema, relationScore, relationTier } = require('../packages/shared/dist/index.js');
const {
    CARD_HEIGHT,
    CARD_WIDTH,
    assignGroups,
    compactVoiceTime,
    computeGroupedLayout,
    computeLayout,
    fitView,
    linkColorMix,
    stringMidpoint,
    stringPath,
    voiceHeat,
    zoneRect,
    zoomAt,
} = require('../apps/frontend/src/features/relations/layout.ts');

const MIN = 60_000;
const voice = (eventKey, userId, minute, channelId = 'v1') => ({ eventKey, userId, channelId, channelName: channelId, at: minute * MIN });
const overlapsOf = (sessions) => {
    const found = [];
    forEachVoiceOverlap(sessions, (overlap) => found.push(overlap));
    return found;
};

test('voice overlap counts only time two people shared the same room', () => {
    const sessions = buildVoiceSessions(
        [
            voice('voiceJoin', 'a', 0),
            voice('voiceJoin', 'b', 10),
            voice('voiceLeave', 'b', 40),
            voice('voiceSwitch', 'a', 30, 'v2'),
            voice('voiceLeave', 'a', 50, 'v2'),
        ],
        100 * MIN,
    );
    assert.deepEqual(
        overlapsOf(sessions).map(({ a, b, start, end }) => [[a, b].sort().join(), (end - start) / MIN, start / MIN]),
        [['a,b', 20, 10]],
    );
});

test('voice sessions ignore a leave with no join, close at range end and cap missing leaves', () => {
    const range = 2000 * MIN;
    const sessions = buildVoiceSessions([voice('voiceLeave', 'x', 5), voice('voiceJoin', 'a', 10), voice('voiceJoin', 'b', 1990)], range);
    assert.deepEqual(
        sessions.map((s) => [s.userId, (s.end - s.start) / MIN]),
        [
            ['a', 720],
            ['b', 10],
        ],
    );
});

test('a visit shorter than a minute is not a shared voice session', () => {
    const sessions = buildVoiceSessions(
        [voice('voiceJoin', 'a', 0), voice('voiceJoin', 'b', 10), voice('voiceLeave', 'b', 10.5), voice('voiceLeave', 'a', 20)],
        30 * MIN,
    );
    assert.deepEqual(overlapsOf(sessions), []);
});

test('closeness ignores moderation and scales with the days that really have data', () => {
    assert.equal(relationScore({ voiceMinutes: 10, chatExchanges: 5, modActions: 2 }), 20);
    assert.deepEqual(
        [29, 30, 119, 120, 479, 480].map((score) => relationTier(score, 30)),
        [1, 2, 2, 3, 3, 4],
    );
    assert.deepEqual(
        [30, 120, 480].map((score) => relationTier(score, 7)),
        [2, 3, 4],
    ); // ช่วงสั้นไม่ลดเกณฑ์
    assert.deepEqual(
        [89, 90, 360, 1440].map((score) => relationTier(score, 90)),
        [1, 2, 3, 4],
    );
    const link = createLink('9', '1', { voiceMinutes: 500, chatExchanges: 0, modActions: 9 }, 30);
    assert.deepEqual([link.id, link.a, link.b, link.score, link.tier], ['1:9', '1', '9', 500, 4]);
});

test('departure keeps the harshest reason since the latest join and clears on rejoin or unban', () => {
    const at = (minute) => new Date(minute * MIN);
    assert.equal(
        departureFromEvents([
            { eventKey: 'memberBan', at: at(1) },
            { eventKey: 'memberLeave', at: at(2) },
        ]).status,
        'banned',
    );
    assert.equal(
        departureFromEvents([
            { eventKey: 'memberLeave', at: at(1) },
            { eventKey: 'memberKick', at: at(2) },
        ]).status,
        'kicked',
    );
    assert.equal(
        departureFromEvents([
            { eventKey: 'memberLeave', at: at(1) },
            { eventKey: 'memberJoin', at: at(2) },
        ]),
        null,
    );
    assert.equal(
        departureFromEvents([
            { eventKey: 'memberBan', at: at(1) },
            { eventKey: 'memberUnban', at: at(2) },
        ]),
        null,
    );
});

test('only a confirmed absence or a logged departure crosses someone out', () => {
    const left = [{ eventKey: 'memberLeave', at: new Date(MIN) }];
    assert.deepEqual(resolveStatus(true, left), { status: 'member', leftAt: null });
    assert.deepEqual(resolveStatus(false, []), { status: 'left', leftAt: null });
    assert.deepEqual(resolveStatus(null, []), { status: 'member', leftAt: null });
    assert.equal(resolveStatus(null, left).status, 'left');
});

test('chat timeline groups exchanges by Thai day and room', () => {
    const rows = [
        { at: new Date('2026-11-01T16:59:00Z'), channelId: 'c1', channelName: 'general' },
        { at: new Date('2026-11-01T17:01:00Z'), channelId: 'c1', channelName: 'general' }, // วันถัดไปตามเวลาไทย
        { at: new Date('2026-11-01T17:02:00Z'), channelId: 'c1', channelName: 'general' },
        { at: new Date('2026-11-01T17:03:00Z'), channelId: 'c2', channelName: 'dev' },
    ];
    assert.deepEqual(
        groupChatExchanges(rows).map((group) => [group.channelName, group.exchanges]),
        [
            ['general', 1],
            ['general', 2],
            ['dev', 1],
        ],
    );
});

test('board layout is deterministic and leaves every card visible', () => {
    const ids = Array.from({ length: 60 }, (_, i) => `user${i}`);
    const edges = ids.slice(1).map((id, i) => ({ a: ids[i % 7], b: id, tier: (i % 4) + 1 }));
    const first = computeLayout(ids, edges);
    assert.deepEqual([...first], [...computeLayout(ids, edges)]);
    const points = [...first.values()];
    for (let i = 0; i < points.length; i++) {
        for (let j = i + 1; j < points.length; j++) {
            assert.ok(Math.abs(points[i].x - points[j].x) >= CARD_WIDTH || Math.abs(points[i].y - points[j].y) >= CARD_HEIGHT, `cards ${i} and ${j} overlap`);
        }
    }
});

test('zoom keeps the point under the cursor and fit shows the whole board', () => {
    const view = { x: 40, y: -20, k: 1 };
    const next = zoomAt(view, 2, 300, 200);
    assert.equal((300 - next.x) / next.k, 300 - view.x);
    assert.equal((200 - next.y) / next.k, 200 - view.y);
    assert.equal(zoomAt(view, 99, 0, 0).k, 2.5);

    const fit = fitView(
        [
            { x: -1000, y: -1000 },
            { x: 1000, y: 1000 },
        ],
        800,
        600,
    );
    assert.ok(fit.k < 1);
    assert.ok(fit.x + -1062 * fit.k >= 0 && fit.x + 1062 * fit.k <= 800);
    assert.match(stringPath({ x: 0, y: 0 }, { x: 100, y: 0 }), /^M0 0Q50 10 100 0$/);
});

test('each person joins only their highest selected role, and people who left get their own group', () => {
    const roles = [
        { id: 'admin', name: 'Admin', color: '#f00' },
        { id: 'mod', name: 'Mod', color: null },
        { id: 'fan', name: 'Fan', color: null },
    ];
    const people = [
        { userId: 'a', status: 'member', roleIds: ['admin', 'fan'] },
        { userId: 'b', status: 'member', roleIds: ['mod', 'fan'] },
        { userId: 'c', status: 'member', roleIds: [] },
        { userId: 'd', status: 'left', roleIds: [] },
    ];
    const summary = (excluded) => assignGroups(people, roles, new Set(excluded)).map((group) => [group.id, group.members.join()]);
    assert.deepEqual(summary([]), [
        ['admin', 'a'],
        ['mod', 'b'],
        ['none', 'c'],
        ['gone', 'd'],
    ]);
    // ไม่เลือก Admin แล้ว a ต้องตกไปอยู่ role ถัดไปที่เลือกไว้
    assert.deepEqual(summary(['admin']), [
        ['mod', 'b'],
        ['fan', 'a'],
        ['none', 'c'],
        ['gone', 'd'],
    ]);
});

test('grouped layout keeps every group in its own zone', () => {
    const groups = [12, 1, 7, 3, 20].map((size, g) => ({
        id: `g${g}`,
        name: `g${g}`,
        color: null,
        members: Array.from({ length: size }, (_, i) => `u${g}-${i}`),
    }));
    const edges = groups.flatMap((group) => group.members.slice(1).map((id) => ({ a: group.members[0], b: id, tier: 2 })));
    const layout = computeGroupedLayout(groups, edges);
    const zones = groups.map((group) => zoneRect(group.members.map((id) => layout.get(id))));
    for (let i = 0; i < zones.length; i++) {
        for (let j = i + 1; j < zones.length; j++) {
            const [a, b] = [zones[i], zones[j]];
            assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, `zones ${i} and ${j} overlap`);
        }
    }
    // กลุ่มที่แทบไม่มีเส้นเชื่อมต้องไม่กระจายจนกรอบใหญ่เกินจำเป็น
    const loose = { id: 'loose', name: 'loose', color: null, members: Array.from({ length: 20 }, (_, i) => `x${i}`) };
    const zone = zoneRect([...computeGroupedLayout([loose], []).values()]);
    assert.ok(zone.width < 1500 && zone.height < 1500, `zone too large: ${zone.width}x${zone.height}`);
});

test('presence keeps the game, the custom status and treats invisible as offline', () => {
    const presence = toRelationPresence({
        status: 'dnd',
        activities: [
            { type: 4, name: 'Custom Status', state: 'อย่ากวนนะ', emoji: { id: null, name: '🔥' } },
            { type: 0, name: 'VALORANT', details: 'Ranked', state: 'In Game' },
        ],
    });
    assert.deepEqual(presence, { status: 'dnd', activity: { kind: 'playing', name: 'VALORANT', detail: 'Ranked' }, customStatus: '🔥 อย่ากวนนะ' });
    assert.equal(relationPresenceLine(presence), 'กำลังเล่น VALORANT');
    assert.equal(relationPresenceLine({ ...presence, activity: null }), '🔥 อย่ากวนนะ');
    assert.deepEqual(toRelationPresence({ status: 'invisible', activities: [] }), { status: 'offline', activity: null, customStatus: null });
    // อีโมจิของเซิร์ฟเวอร์แสดงเป็นข้อความไม่ได้
    assert.equal(
        toRelationPresence({ status: 'online', activities: [{ type: 4, name: 'Custom Status', emoji: { id: '1', name: 'pepe' } }] }).customStatus,
        null,
    );
});

test('presence query accepts only user ids and reports when the intent is off', () => {
    assert.deepEqual(relationPresenceQuerySchema.parse({ ids: '100001,abc,100002' }).ids, ['100001', '100002']);
    assert.deepEqual(relationPresenceQuerySchema.parse({}).ids, []);
    const guild = {
        presences: { cache: new Map([['100001', { status: 'online', activities: [] }]]) },
        members: { cache: new Map([['100002', {}]]) },
    };
    const service = (presenceEnabled) => new RelationsService(null, { guild: () => guild, presenceEnabled }, null);
    assert.deepEqual(service(false).presence('g', ['100001']), { available: false, presences: {} });
    assert.deepEqual(service(true).presence('g', ['100001', '100002', '100003']), {
        available: true,
        presences: {
            100001: { status: 'online', activity: null, customStatus: null },
            100002: { status: 'offline', activity: null, customStatus: null },
        },
    });
});

test('the bot only requests the privileged presence intent when explicitly enabled', () => {
    const { GatewayIntentBits } = require('../apps/backend/node_modules/discord.js');
    const { DiscordService } = require('../apps/backend/dist/discord/discord.service');
    const create = (enabled) => new DiscordService({ get: (key) => (key === 'DISCORD_PRESENCE_INTENT' ? enabled : 'x') });
    assert.equal(create(false).presenceEnabled, false);
    assert.equal(create(false).client.options.intents.has(GatewayIntentBits.GuildPresences), false);
    assert.equal(create(true).client.options.intents.has(GatewayIntentBits.GuildPresences), true);
    assert.equal(create(false).client.options.intents.has(GatewayIntentBits.GuildMembers), true);
});

test('voice time stays readable on a card and only long sessions stand out', () => {
    assert.deepEqual([45, 60, 150, 599, 600, 7200].map(compactVoiceTime), ['45 นาที', '1 ชม.', '2.5 ชม.', '10 ชม.', '10 ชม.', '120 ชม.']);
    assert.deepEqual(
        [
            [0, 100],
            [40, 40],
            [60, 3000],
            [1000, 3000],
            [2000, 3000],
            [3000, 3000],
        ].map(([minutes, max]) => voiceHeat(minutes, max)),
        [0, 1, 1, 2, 3, 3],
    );
    assert.deepEqual(stringMidpoint({ x: 0, y: 0 }, { x: 100, y: 0 }), { x: 50, y: 5 });
});

test('line color grows with the amount and is scaled within each kind of relationship', () => {
    assert.equal(linkColorMix(0, 2000), 18);
    assert.equal(linkColorMix(2000, 2000), 100);
    const steps = [10, 100, 500, 2000].map((score) => linkColorMix(score, 2000));
    assert.deepEqual(
        steps,
        [...steps].sort((a, b) => a - b),
    );
    assert.ok(new Set(steps).size === steps.length);
    // ข้อมูลน้อยมากต้องไม่ได้สีสดเต็มที่
    assert.ok(linkColorMix(5, 5) < 60);
});

test('a voice session is split at Thai midnight and at each part of the day', () => {
    // อาทิตย์ 1 พ.ย. 2026 23:30 ถึง จันทร์ 06:15 เวลาไทย
    const pieces = splitVoice(Date.parse('2026-11-01T16:30:00Z'), Date.parse('2026-11-01T23:15:00Z'));
    assert.deepEqual(
        pieces.map((p) => [p.date, p.weekday, p.slot, p.ms / 60_000]),
        [
            ['2026-11-01', 6, 2, 30],
            ['2026-11-02', 0, 3, 360],
            ['2026-11-02', 0, 0, 15],
        ],
    );
});
