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
    selectBoardLinks,
    splitVoice,
    toRelationPresence,
} = require('../apps/backend/dist/relations/relations.util');
const { relationPresenceQuerySchema, relationScore, relationTier } = require('../packages/shared/dist/index.js');
const { findCircles, groupByCircle, groupByRole, linksOf, mutualFriends, strongestLinks } = require('../apps/frontend/src/features/relations/circles.ts');
const { layoutMap, layoutRings, MAP_HEIGHT, MAP_WIDTH, RING_BOXES, RINGS } = require('../apps/frontend/src/features/relations/map-layout.ts');
const { parseRelationSearch, resolveLevel } = require('../apps/frontend/src/features/relations/selection.ts');
const { pairBars } = require('../apps/frontend/src/features/relations/pair-series.ts');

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
    assert.equal(relationScore({ voiceMinutes: 10, chatExchanges: 5 }), 20);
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
    const link = createLink('9', '1', { voiceMinutes: 500, chatExchanges: 0 }, 30);
    assert.deepEqual([link.id, link.a, link.b, link.score, link.tier], ['1:9', '1', '9', 500, 4]);
});

test('quiet members keep their strongest links when a busy group fills the board', () => {
    const make = (a, b, voiceMinutes) => createLink(a, b, { voiceMinutes, chatExchanges: 0 }, 30);
    const name = (kind, i) => `${kind}${String(i).padStart(2, '0')}`;
    // 40 คนที่อยู่ด้วยกันตลอดมี 780 คู่ คะแนนเท่ากันหมด ส่วน q มีคู่ระดับสนิท 14 คู่ที่คะแนนต่ำกว่าทุกคู่ในกลุ่ม
    const busy = Array.from({ length: 40 }, (_, i) => Array.from({ length: i }, (_, j) => make(name('b', j), name('b', i), 5000))).flat();
    const quiet = Array.from({ length: 14 }, (_, i) => make('q', name('r', i), 130 + i));
    // r ทุกคนมีคู่ที่แน่นกว่า q อยู่แล้ว 10 คู่ คู่กับ q จึงรอดได้จากอันดับของ q เท่านั้น ส่วน z มีคู่เดียวคือ q
    const rest = Array.from({ length: 140 }, (_, i) => make(name('r', i % 14), `s${i}`, 300));
    const last = make('q', 'z', 125);
    const all = [...busy, ...quiet, ...rest, last];
    const kept = selectBoardLinks(all);

    const quietKept = kept.filter((link) => link.a === 'q');
    assert.ok(quietKept.every((link) => link.tier === 3));
    assert.deepEqual(
        quietKept.map((link) => link.b),
        [...Array.from({ length: 10 }, (_, i) => name('r', 13 - i)), 'z'],
    );
    assert.ok(kept.filter((link) => link.a.startsWith('b')).length >= 500);
    assert.ok(kept.length < all.length);
    assert.ok(kept.every((link, i) => i === 0 || kept[i - 1].score >= link.score));
    assert.deepEqual(selectBoardLinks([...all].reverse()), kept);
    assert.deepEqual(new Set(selectBoardLinks([...quiet, ...rest])), new Set([...quiet, ...rest]), 'a small board is never cut');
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
    const summary = (excluded) => groupByRole(people, roles, new Set(excluded)).map((group) => [group.id, group.members.join()]);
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

test('presence keeps the game, the custom status and treats invisible as offline', () => {
    const presence = toRelationPresence({
        status: 'dnd',
        activities: [
            { type: 4, name: 'Custom Status', state: 'อย่ากวนนะ', emoji: { id: null, name: '🔥' } },
            { type: 0, name: 'VALORANT', details: 'Ranked', state: 'In Game' },
        ],
    });
    assert.deepEqual(presence, { status: 'dnd', activity: { kind: 'playing', name: 'VALORANT', detail: 'Ranked' }, customStatus: '🔥 อย่ากวนนะ' });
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

// เซิร์ฟเวอร์จำลองแบบกำหนดผลได้ — ในวงคู่ละ 200-500 คะแนน ข้ามวงเส้นเดียวต่อวงที่ 40
function servers(people, circles) {
    const ids = Array.from({ length: people }, (_, i) => `u${String(i).padStart(3, '0')}`);
    const truth = Array.from({ length: circles }, (_, c) => ids.filter((_, i) => i % circles === c));
    const link = (a, b, score) => ({ a, b, score, tier: 1 + [30, 120, 480].filter((min) => score >= min).length });
    const links = truth.flatMap((circle) => circle.flatMap((a, i) => circle.slice(i + 1).map((b, j) => link(a, b, 200 + ((i * 37 + j * 91) % 301)))));
    if (circles > 1) truth.forEach((circle, c) => links.push(link(circle[0], truth[(c + 1) % circles][1], 40)));
    return { ids, links, truth };
}
const members = (ids) => ids.map((userId) => ({ userId, status: 'member', roleIds: [] }));
const closest = (points) => Math.min(Infinity, ...points.flatMap((p, i) => points.slice(i + 1).map((q) => Math.hypot(p.x - q.x, p.y - q.y))));

test('friend circles are found, stable and lose nobody', () => {
    const { ids, links, truth } = servers(30, 3);
    const found = findCircles(ids, links);
    assert.deepEqual(found.circles.map((c) => [...c].sort()).sort(), truth.map((c) => [...c].sort()).sort());
    assert.deepEqual(findCircles([...ids].reverse(), [...links].reverse()), found);
    assert.deepEqual(findCircles([...ids, 'alone'], links).loners, ['alone']);
    const groups = groupByCircle(members([...ids, 'alone']), links);
    assert.deepEqual(
        groups.map((g) => [g.kind, g.id, g.members.length]),
        [
            ['circle', 'u000', 10],
            ['circle', 'u001', 10],
            ['circle', 'u002', 10],
            ['loners', 'loners', 1],
        ],
    );
});

test('a server where everyone shares one room is one circle', () => {
    const { ids, links } = servers(25, 1);
    assert.equal(findCircles(ids, links).circles.length, 1);
});

test('tiny servers do not break the board', () => {
    for (const ids of [[], ['a'], ['a', 'b']]) {
        assert.deepEqual(findCircles(ids, []), { circles: [], loners: ids });
        assert.doesNotThrow(() => layoutMap(groupByCircle(members(ids), []), []));
        assert.deepEqual(layoutRings([], 'a', false), { placed: [], rest: [] });
    }
});

test('faint links never pull people into a circle', () => {
    assert.deepEqual(findCircles(['a', 'b'], [{ a: 'a', b: 'b', score: 20, tier: 1 }]).loners, ['a', 'b']);
});

function checkMap(groups, links, first) {
    const map = layoutMap(groups, links, first);
    const faces = map.groups.flatMap((g) => g.shown);
    assert.ok(map.groups.filter((g) => g.id !== 'loners').length <= 6);
    assert.ok(faces.length <= 28);
    const drawn = map.groups.reduce((sum, g) => sum + g.shown.length + g.more, 0);
    if (drawn >= 28) assert.equal(faces.length, 28);
    if (faces.length < 28) assert.ok(map.groups.every((g) => g.more === 0));
    assert.equal(map.at.size, faces.length);
    for (const g of map.groups) {
        const size = groups.find((x) => x.id === g.id).members.length;
        assert.equal(g.shown.length + g.more, size);
        assert.equal(g.chip !== null, g.more > 0);
        if (size <= 4) assert.equal(g.more, 0);
        assert.match(g.outline, /^M.*Z$/);
    }
    const points = [...map.at.values(), ...map.groups.flatMap((g) => (g.chip ? [g.chip] : []))];
    assert.ok(closest(points) >= 76, `closest ${closest(points)}`);
    for (const p of points) assert.ok(p.x >= 0 && p.x <= MAP_WIDTH && p.y >= 0 && p.y <= MAP_HEIGHT);
    assert.deepEqual(layoutMap(groups, links, first), map);
    return map;
}

test('the map stays readable on big servers and keeps the required people', () => {
    for (const [people, circles] of [
        [200, 12],
        [60, 1],
        [30, 3],
        [28, 7],
        [16, 4],
    ]) {
        const { ids, links } = servers(people, circles);
        checkMap(groupByCircle(members(ids), links), links);
    }
    const { ids, links, truth } = servers(200, 12);
    const groups = groupByCircle(members(ids), links);
    const last = groups[groups.length - 1];
    const first = new Set([last.members.at(-1), last.members.at(-2), last.members.at(-3), last.members.at(-4), truth[0].at(-1)]);
    const map = checkMap(groups, links, first);
    for (const id of first) assert.ok(map.at.has(id), id);
});

test('faint links do not decide who gets a seat on the map', () => {
    // วงเดียว 40 คน ที่นั่ง 28 ทุกคนแน่นกับเพื่อนข้างๆ เท่ากัน ส่วน z มีแต่เส้นบางรวมกันคะแนนสูง
    const ids = Array.from({ length: 39 }, (_, i) => `p${String(i).padStart(2, '0')}`);
    const links = [...ids.map((a, i) => ({ a, b: ids[(i + 1) % ids.length], score: 100, tier: 2 })), ...ids.map((b) => ({ a: 'z', b, score: 29, tier: 1 }))];
    const map = layoutMap([{ id: 'c', kind: 'circle', name: null, color: null, members: [...ids, 'z'] }], links);
    assert.equal(map.at.size, 28);
    assert.ok(!map.at.has('z'));
});

test('leftover people are on the map only on small servers', () => {
    const small = servers(27, 3);
    const on = (ids, links) => layoutMap(groupByCircle(members(ids), links), links).groups.some((g) => g.id === 'loners');
    assert.ok(on([...small.ids, 'alone'], small.links));
    assert.ok(!on([...small.ids, 'alone', 'also'], small.links));
});

test('required leftover people are on the map of a big server without crowding out the circles', () => {
    const { ids, links } = servers(200, 12);
    const alone = Array.from({ length: 40 }, (_, i) => `alone${i}`);
    const first = new Set(['alone7', 'alone31']);
    const map = checkMap(groupByCircle(members([...ids, ...alone]), links), links, first);
    for (const id of first) assert.ok(map.at.has(id), id);
    assert.equal(map.groups.length, 7);
    assert.equal(map.groups.find((g) => g.id === 'loners').shown.length, 4);
});

test('only the two strongest lines of each shown person are drawn', () => {
    const { ids, links } = servers(30, 3);
    const shown = new Set(ids.slice(0, 20));
    const lines = strongestLinks([...links, { a: ids[0], b: ids[1], score: 9, tier: 1 }], shown);
    assert.ok(lines.length > 0 && lines.length <= 2 * shown.size);
    assert.ok(lines.every((l) => l.tier > 1 && shown.has(l.a) && shown.has(l.b)));
    const best = (id) =>
        links
            .filter((l) => (l.a === id || l.b === id) && shown.has(l.a) && shown.has(l.b))
            .sort((x, y) => y.score - x.score)
            .slice(0, 2);
    for (const line of lines) assert.ok(best(line.a).includes(line) || best(line.b).includes(line));
    for (const id of shown) for (const line of best(id)) assert.ok(lines.includes(line));

    // คะแนนเท่ากันต้องได้เส้นชุดเดิมไม่ว่าข้อมูลเรียงมาอย่างไร
    const four = ['a', 'b', 'c', 'd'];
    const even = four.flatMap((a, i) => four.slice(i + 1).map((b) => ({ a, b, score: 200, tier: 3 })));
    const pick = (list) =>
        strongestLinks(list, new Set(four))
            .map((l) => l.a + l.b)
            .sort();
    assert.deepEqual(pick([...even].reverse()), pick(even));
});

test('an opened person keeps their links even when an option hides them', () => {
    const link = (a, b) => ({ a, b, score: 200, tier: 3 });
    const links = [link('banned', 'a'), link('b', 'banned'), link('a', 'b'), link('banned', 'alsoGone')];
    assert.deepEqual(linksOf(links, 'banned', new Set(['a', 'b'])), [links[0], links[1]]);
    assert.deepEqual(linksOf(links, 'a', new Set(['a', 'b'])), [links[2]]);
});

test('mutual friends know both people and are visible', () => {
    const link = (a, b, tier) => ({ a, b, score: 200, tier });
    const links = [
        link('me', 'you', 4),
        link('both', 'me', 2),
        link('both', 'you', 3),
        link('faint', 'me', 3),
        link('faint', 'you', 1),
        link('hidden', 'me', 3),
        link('hidden', 'you', 3),
        link('mine', 'me', 4),
    ];
    assert.deepEqual(mutualFriends(links, 'me', 'you', new Set(['me', 'you', 'both', 'faint', 'mine'])), ['both']);
});

// กรอบ [ครึ่งความกว้าง, ขอบบน, ขอบล่าง] ของสองจุดทับกันเกินครึ่งหน่วยหรือไม่
const hits = (p, own, q, others) =>
    own.some(([half, top, bottom]) =>
        others.some(
            ([otherHalf, otherTop, otherBottom]) =>
                Math.abs(p.x - q.x) < half + otherHalf - 0.5 && Math.min(p.y + bottom, q.y + otherBottom) - Math.max(p.y + top, q.y + otherTop) > 0.5,
        ),
    );

test('rings never crowd faces for any mix of tiers and report everyone else', () => {
    const tie = (i, tier) => ({ a: 'me', b: `p${String(i).padStart(2, '0')}`, score: tier * 1000 - i, tier });
    for (const [compact, cap, inner, gap] of [
        [false, 12, 7, 76],
        [true, 6, 4, 62],
    ]) {
        const mode = compact ? 'compact' : 'wide';
        const { person, self, label } = RING_BOXES[mode];
        for (let four = 0; four <= cap + 1; four++) {
            for (let three = 0; three <= cap; three++) {
                for (let two = 0; two <= cap; two++) {
                    const tiers = [...Array(four).fill(4), ...Array(three).fill(3), ...Array(two).fill(2), 1];
                    const { placed, rest } = layoutRings(
                        tiers.map((tier, i) => tie(i, tier)),
                        'me',
                        compact,
                    );
                    assert.equal(placed.length, Math.min(cap, Math.min(four, inner) + three + two));
                    assert.ok(placed.filter((p) => p.tier === 4).length <= inner);
                    assert.equal(placed.length + rest.length, tiers.length);
                    assert.ok(rest.includes(tie(tiers.length - 1, 1).b));
                    assert.deepEqual(rest, [...rest].sort());
                    // รูปกับชื่อของทุกคนต้องไม่ทับกันเอง ไม่ทับคนตรงกลาง และไม่ทับป้ายชื่อชั้นใด
                    const mix = `${mode} ${four}/${three}/${two}`;
                    placed.forEach((p, i) => {
                        for (const q of placed.slice(i + 1)) assert.ok(!hits(p, person, q, person), `${mix} person`);
                        assert.ok(!hits(p, person, { x: 0, y: 0 }, self), `${mix} self`);
                        for (const tier of [4, 3, 2]) assert.ok(!hits(p, person, { x: 0, y: -RINGS[mode][tier] }, [label[tier]]), `${mix} label ${tier}`);
                    });
                    assert.ok(closest(placed) >= gap, `${four}/${three}/${two} ${closest(placed)}`);
                    for (const p of placed) assert.ok(Math.abs(Math.hypot(p.x, p.y) - RINGS[mode][p.tier]) < 1e-6);
                }
            }
        }
    }
});

test('a shared link opens the right level and a stale one falls back', () => {
    assert.deepEqual(parseRelationSearch({ tab: 'pairs', days: '90', person: 100001, with: 'x' }), { tab: 'pairs', days: 90, person: '100001' });
    assert.deepEqual(parseRelationSearch({ tab: 'nope', days: '30' }), {});
    assert.deepEqual(parseRelationSearch({ with: '100002' }), {});
    assert.deepEqual(parseRelationSearch({ days: 7 }), { days: 7 });
    // id ที่พิมพ์เองโดยไม่ใส่เครื่องหมายคำพูดเกิน safe integer เลขท้ายเพี้ยนไปแล้วจึงต้องทิ้ง
    assert.deepEqual(parseRelationSearch({ person: Number('930000000000000001') }), {});
    const board = new Set(['100001', '100002']);
    assert.deepEqual(resolveLevel({ person: '100001', with: '100002' }, board), { level: 'pair', person: '100001', with: '100002' });
    assert.deepEqual(resolveLevel({ person: '100001', with: '100001' }, board), { level: 'person', person: '100001' });
    assert.deepEqual(resolveLevel({ person: '100001', with: '100009' }, board), { level: 'person', person: '100001' });
    assert.deepEqual(resolveLevel({ person: '100009', with: '100001' }, board), { level: 'server' });
});

test('pair bars are daily, weekly or monthly and keep every minute', () => {
    const perDay = [
        { date: '2026-10-01', voiceMinutes: 10, chatExchanges: 1 },
        { date: '2026-12-26', voiceMinutes: 20, chatExchanges: 2 },
    ];
    assert.equal(pairBars(perDay, 30, '2026-12-26').length, 30);
    assert.equal(pairBars(perDay, 90, '2026-12-26').length, 13);
    assert.equal(pairBars(perDay, 200, '2026-12-26').at(-1).from, '2026-12-01');
    assert.equal(
        pairBars(perDay, 90, '2026-12-26').reduce((sum, bar) => sum + bar.voiceMinutes, 0),
        30,
    );
});

test('daily pair bars date the partial day before the first bar honestly', () => {
    const perDay = [
        { date: '2026-11-26', voiceMinutes: 5, chatExchanges: 3 },
        { date: '2026-11-27', voiceMinutes: 7, chatExchanges: 1 },
    ];
    const bars = pairBars(perDay, 30, '2026-12-26');
    assert.equal(bars.length, 30);
    assert.deepEqual(bars[0], { from: '2026-11-26', to: '2026-11-27', voiceMinutes: 12, chatExchanges: 4 });
    // ไม่มีข้อมูลก่อนแท่งแรก วันที่ต้องไม่ขยับ
    assert.equal(pairBars(perDay.slice(1), 30, '2026-12-26')[0].from, '2026-11-27');
});

// ฐานข้อมูลปลอมที่คืนแถวตามคำถามแต่ละแบบ — SQL จริงตรวจใน relations-database.test.cjs
const HOUR = 60 * MIN;
const ago = (hours) => new Date(Date.now() - hours * HOUR);
const relationsWith = ({ voice: voiceRows = [], people = [], chatPairs = [], mods = [], exchanges = [], modEvents = [], first = ago(24 * 60 - 1) }) => {
    const prisma = {
        activityEvent: {
            findFirst: async () => first && { createdAt: first },
            findMany: async ({ where }) => {
                if (where.OR) return modEvents;
                if (where.eventKey.in.includes('voiceJoin')) return voiceRows;
                return [{ userId: '10003', eventKey: 'memberBan', createdAt: ago(5) }];
            },
        },
        $queryRaw: async (sql) => {
            const text = sql.join('?');
            if (text.includes('bool_or')) return people;
            if (text.includes('LEAST(')) return chatPairs;
            if (text.includes('GROUP BY executor_id')) return mods;
            return exchanges;
        },
    };
    const role = { id: 'r1', name: 'Mod', hexColor: '#00ff00', comparePositionTo: () => 0 };
    const member = (id, bot = false) => {
        const displayAvatarURL = () => `https://cdn.example/${id}.png`;
        return { user: { username: id, bot, displayAvatarURL }, displayName: `m${id}`, displayAvatarURL, roles: { cache: new Map([['r1', role]]) } };
    };
    const cache = new Map([
        ['10001', member('10001')],
        ['10002', member('10002')],
        ['10009', member('10009', true)],
    ]);
    const guild = { members: { cache, fetch: async () => new Map() } };
    return new RelationsService(prisma, { guild: () => guild, fetchUser: async () => null }, null);
};
const inLounge = (eventKey, userId, hours) => ({ eventKey, userId, channelId: 'v1', channelName: 'Lounge', createdAt: ago(hours) });
const twoHoursTogether = () => [
    inLounge('voiceJoin', '10001', 9),
    inLounge('voiceJoin', '10002', 8),
    inLounge('voiceLeave', '10002', 6),
    inLounge('voiceLeave', '10001', 5),
];

test('the board joins voice and chat into closeness and keeps moderation apart', async () => {
    const person = (id) => ({ user_id: id, user_name: `log${id}`, is_bot: false, events: 3, last_seen: ago(5) });
    const service = relationsWith({
        voice: twoHoursTogether(),
        people: [person('10001'), person('10002'), person('10003')],
        chatPairs: [{ a: '10001', b: '10002', total: 5 }],
        mods: [
            { executor_id: '10001', executor_name: 'Boss', user_id: '10003', total: 2 },
            { executor_id: '10009', executor_name: 'Bot', user_id: '10002', total: 1 },
        ],
    });
    const board = await service.board('g1', 90, false);
    assert.deepEqual([board.days, board.totalLinks], [60, 1]);
    // 120 นาที + 5 × 2 = 130 คะแนน เกณฑ์ของ 60 วันคือ 60 / 240 / 960
    assert.deepEqual(
        board.links.map((link) => [link.id, link.voiceMinutes, link.chatExchanges, link.score, link.tier]),
        [['10001:10002', 120, 5, 130, 2]],
    );
    assert.deepEqual(board.mods, [{ actorId: '10001', targetId: '10003', total: 2 }]);
    const banned = board.people.find((item) => item.userId === '10003');
    assert.deepEqual([banned.name, banned.status], ['log10003', 'banned']);
    assert.ok(!board.people.some((item) => item.isBot));
    assert.deepEqual(board.roles, [{ id: 'r1', name: 'Mod', color: '#00ff00' }]);
    assert.ok((await service.board('g1', 90, true)).mods.some((pair) => pair.actorId === '10009'));
});

test('a server with no activity yet gives an empty board for one day', async () => {
    const board = await relationsWith({ first: null }).board('g1', 30, false);
    assert.deepEqual([board.days, board.people, board.links, board.mods, board.hiddenPeople], [1, [], [], [], 0]);
});

test('pair detail adds up in every breakdown and lists moderation separately', async () => {
    const detail = await relationsWith({
        voice: twoHoursTogether(),
        exchanges: [7, 24 * 4].map((hours) => ({ created_at: ago(hours), channel_id: 'c1', channel_name: 'general' })),
        modEvents: [{ eventKey: 'memberTimeout', createdAt: ago(3), executorId: '10001', executorName: 'Boss', userName: 'Mint', summary: 'พัก' }],
    }).linkDetail('g1', '10002', '10001', 30);
    assert.deepEqual(
        [detail.a, detail.b, detail.days, detail.voiceMinutes, detail.chatExchanges, detail.score, detail.tier],
        ['10001', '10002', 30, 120, 2, 124, 3],
    );
    const sum = (list) => list.reduce((total, value) => total + value, 0);
    // แต่ละช่องปัดเป็นนาทีเอง ผลรวมจึงคลาดได้ 1 นาทีเมื่อคร่อมช่วงเวลา
    assert.ok(Math.abs(sum(detail.perDay.map((day) => day.voiceMinutes)) - 120) <= 1);
    assert.ok(Math.abs(sum(detail.perSlot.flat()) - 120) <= 1);
    assert.equal(sum(detail.perDay.map((day) => day.chatExchanges)), 2);
    assert.deepEqual(detail.channels, [{ name: 'Lounge', voiceMinutes: 120 }]);
    assert.equal(detail.truncated, false);
    assert.deepEqual(new Set(detail.timeline.map((item) => item.type)), new Set(['voice', 'chat']));
    assert.deepEqual([detail.mods.length, detail.mods[0].actorName, detail.mods[0].targetName], [1, 'Boss', 'Mint']);
});
