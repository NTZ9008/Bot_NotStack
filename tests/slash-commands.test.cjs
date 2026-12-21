const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const path = require('node:path');

const req = createRequire(path.resolve('apps/backend/package.json'));
req('reflect-metadata');
const { MessageFlags, PermissionFlagsBits } = req('discord.js');

const { COMMANDS } = require('../apps/backend/dist/commands/commands.constants');
const { FundCommand } = require('../apps/backend/dist/commands/slash/fund.command');
const { RemindCommand } = require('../apps/backend/dist/commands/slash/remind.command');
const { UptimeCommand } = require('../apps/backend/dist/commands/slash/uptime.command');
const { badRequest, notFound } = require('../apps/backend/dist/common/exceptions/api.exception');

function makeInteraction({
    inGuild = true,
    guildId = '11111111111111111',
    channelId = '22222222222222222',
    userId = '33333333333333333',
    username = 'alice',
    isManager = true,
    subcommand = 'list',
    options = {},
} = {}) {
    const state = { deferred: false, replies: [], edits: [] };
    return {
        state,
        guildId: inGuild ? guildId : null,
        channelId,
        user: { id: userId, username },
        inCachedGuild: () => inGuild,
        memberPermissions: {
            has: (bit) => (bit === PermissionFlagsBits.ManageGuild ? isManager : false),
        },
        options: {
            getSubcommand: () => subcommand,
            getInteger: (name) => options[name] ?? null,
            getNumber: (name) => options[name] ?? null,
            getString: (name) => options[name] ?? null,
            getBoolean: (name) => options[name] ?? null,
            getUser: (name) => options[name] ?? null,
            getChannel: (name) => options[name] ?? null,
            getRole: (name) => options[name] ?? null,
        },
        reply: async (payload) => state.replies.push(payload),
        deferReply: async () => {
            state.deferred = true;
        },
        editReply: async (payload) => state.edits.push(payload),
    };
}

test('COMMANDS registry includes /fund, /remind, and /uptime with exact pluginId bindings', () => {
    const byName = new Map(COMMANDS.map((cls) => [cls.data.name, cls]));
    assert.equal(byName.get('fund'), FundCommand);
    assert.equal(byName.get('remind'), RemindCommand);
    assert.equal(byName.get('uptime'), UptimeCommand);
    assert.equal(FundCommand.pluginId, 'savings-goal');
    assert.equal(RemindCommand.pluginId, 'scheduled-reminders');
    assert.equal(UptimeCommand.pluginId, 'uptime-monitor');
});

test('/fund handles DM guard, permission guard, list, status (with PNG card), pay, report, and ApiException', async () => {
    const payments = [];
    const reports = [];
    const topicSummary = {
        id: 7,
        name: 'ทริปทะเล',
        description: 'เก็บเงินไปเที่ยว',
        target: 1000,
        collected: 500,
        memberCount: 2,
        paidCount: 1,
        closed: false,
    };
    const topicDetail = {
        ...topicSummary,
        members: [{ id: 42, userId: '33333333333333333', displayName: 'Alice', target: 500, paid: 250, remaining: 250, status: 'partial' }],
        payments: [],
    };

    const audits = [];
    const addedMembers = [];
    const cmd = new FundCommand(
        {
            list: async () => [topicSummary],
            detail: async (_gid, id) => {
                if (id === 999) throw notFound('ไม่พบหัวข้อนี้');
                if (id === 8) return { ...topicDetail, id: 8, closed: true, members: [] };
                return topicDetail;
            },
            renderReportImage: async () => Buffer.from('PNG_CARD'),
            addMembers: async (_gid, tid, body) => {
                addedMembers.push({ tid, body });
                return { added: 1, skipped: 0 };
            },
            addPayment: async (_gid, tid, body, by) => payments.push({ tid, body, by }),
            sendReport: async (_gid, tid, body) => {
                reports.push({ tid, body });
                return { channelName: 'fund-log' };
            },
        },
        { audit: async (_req, entry) => audits.push(entry) },
    );

    // DM rejected
    const dm = makeInteraction({ inGuild: false, subcommand: 'list' });
    await cmd.execute(dm);
    assert.equal(dm.state.replies[0].flags, MessageFlags.Ephemeral);

    // Non-manager blocked from /fund pay & /fund report
    const nonMgr = makeInteraction({ isManager: false, subcommand: 'pay' });
    await cmd.execute(nonMgr);
    assert.match(nonMgr.state.replies[0].content, /Manage Server/);

    // /fund list
    const listIx = makeInteraction({ isManager: false, subcommand: 'list' });
    await cmd.execute(listIx);
    assert.equal(listIx.state.deferred, true);
    assert.match(listIx.state.edits[0].embeds[0].toJSON().title, /หัวข้อกองทุนทั้งหมด/);

    // /fund status with card attachment
    const statusIx = makeInteraction({ isManager: false, subcommand: 'status', options: { card: true } });
    await cmd.execute(statusIx);
    assert.equal(statusIx.state.edits[0].files.length, 1);

    // /fund pay
    const payIx = makeInteraction({
        subcommand: 'pay',
        options: { topic: 7, member: { id: '33333333333333333' }, amount: 250, note: 'พร้อมเพย์' },
    });
    await cmd.execute(payIx);
    assert.equal(payments.length, 1);
    assert.equal(payments[0].body.memberId, 42);
    assert.match(payIx.state.edits[0].content, /250/);
    // บันทึกเงินผ่าน Discord ต้องลง audit log (target = สมาชิก)
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, 'fund.payment_add');
    assert.equal(audits[0].targetId, '33333333333333333');
    assert.equal(audits[0].metadata.amount, 250);

    // หัวข้อที่ปิดแล้ว: ห้ามเพิ่มสมาชิกและห้ามบันทึกเงิน
    const closedIx = makeInteraction({ subcommand: 'pay', options: { topic: 8, member: { id: '44444444444444444' }, amount: 10 } });
    await cmd.execute(closedIx);
    assert.match(closedIx.state.edits[0].content, /ปิดแล้ว/);
    assert.equal(addedMembers.length, 0);
    assert.equal(payments.length, 1);

    // /fund report
    const reportIx = makeInteraction({ subcommand: 'report', options: { topic: 7, mention_unpaid: true } });
    await cmd.execute(reportIx);
    assert.equal(reports.length, 1);
    assert.match(reportIx.state.edits[0].content, /#fund-log/);

    // ApiException rendered cleanly
    const missingIx = makeInteraction({ subcommand: 'status', options: { topic: 999 } });
    await cmd.execute(missingIx);
    assert.match(missingIx.state.edits[0].content, /ไม่พบหัวข้อนี้/);
});

test('/remind handles list, in, daily (valid & invalid time), toggle, delete, and permissions', async () => {
    const created = [];
    const updated = [];
    const removed = [];
    const cmd = new RemindCommand({
        list: async () => ({
            reminders: [
                {
                    id: 1,
                    title: 'Standup',
                    channelId: '22222222222222222',
                    scheduleType: 'DAILY',
                    enabled: true,
                    nextRunAt: '2026-12-21T02:30:00.000Z',
                },
            ],
            summary: { total: 1, enabled: 1, recurring: 1, oncePending: 0 },
        }),
        create: async (_gid, input) => {
            created.push(input);
            return { id: 5, ...input, nextRunAt: '2026-12-21T03:00:00.000Z' };
        },
        update: async (_gid, id, input) => {
            updated.push({ id, input });
            return { id, title: 'Standup', enabled: input.enabled };
        },
        remove: async (_gid, id) => removed.push(id),
    });

    // Non-manager allowed for list, blocked for in/daily/toggle/delete
    const listIx = makeInteraction({ isManager: false, subcommand: 'list' });
    await cmd.execute(listIx);
    assert.match(listIx.state.edits[0].embeds[0].toJSON().title, /รายการแจ้งเตือน/);

    const blockedIx = makeInteraction({ isManager: false, subcommand: 'in' });
    await cmd.execute(blockedIx);
    assert.match(blockedIx.state.replies[0].content, /Manage Server/);

    // /remind in
    const inIx = makeInteraction({ subcommand: 'in', options: { minutes: 30, title: 'Deploy', message: 'Check release' } });
    await cmd.execute(inIx);
    assert.equal(created[0].scheduleType, 'ONCE');
    assert.equal(created[0].channelId, '22222222222222222');

    // /remind daily invalid time
    const badDaily = makeInteraction({ subcommand: 'daily', options: { time: '25:99', title: 'Bad', message: 'Msg' } });
    await cmd.execute(badDaily);
    assert.match(badDaily.state.edits[0].content, /HH:mm/);

    // /remind daily valid time
    const okDaily = makeInteraction({ subcommand: 'daily', options: { time: '09:30', title: 'Morning', message: 'Hello' } });
    await cmd.execute(okDaily);
    assert.equal(created[1].cronExpression, '30 9 * * *');

    // /remind toggle & delete
    const toggleIx = makeInteraction({ subcommand: 'toggle', options: { id: 1, enabled: false } });
    await cmd.execute(toggleIx);
    assert.equal(updated[0].input.enabled, false);

    const delIx = makeInteraction({ subcommand: 'delete', options: { id: 1 } });
    await cmd.execute(delIx);
    assert.deepEqual(removed, [1]);
});

test('/uptime handles status, check with cooldown, add, remove, and ApiException errors', async () => {
    const added = [];
    const removed = [];
    const cmd = new UptimeCommand({
        list: async () => ({
            targets: [
                {
                    id: 3,
                    name: 'Main API',
                    url: 'https://api.example.com/health',
                    intervalMinutes: 5,
                    enabled: true,
                    lastStatus: 'UP',
                    lastStatusCode: 200,
                    lastLatencyMs: 84,
                    uptime24hPercent: 99.95,
                },
            ],
            summary: { totalTargets: 1, enabledTargets: 1, upCount: 1, downCount: 0, unknownCount: 0, overallUptime24hPercent: 99.95 },
        }),
        checkNow: async (_gid, id) => ({
            id,
            name: 'Main API',
            url: 'https://api.example.com/health',
            lastStatus: 'UP',
            lastStatusCode: 200,
            lastLatencyMs: 65,
        }),
        create: async (_gid, input) => {
            if (input.url.includes('127.0.0.1')) throw badRequest('ไม่อนุญาตให้ตรวจสอบ IP ภายใน');
            added.push(input);
            return { id: 8, ...input };
        },
        remove: async (_gid, id) => removed.push(id),
    });

    const statusIx = makeInteraction({ isManager: false, subcommand: 'status' });
    await cmd.execute(statusIx);
    assert.match(statusIx.state.edits[0].embeds[0].toJSON().title, /1 UP \/ 0 DOWN/);
    // สมาชิกทั่วไปไม่เห็น URL (อาจมี host ภายในหรือ token) — ผู้ดูแลเห็น
    assert.doesNotMatch(statusIx.state.edits[0].embeds[0].toJSON().description, /https:\/\/api\.example\.com\/health/);
    const statusMgr = makeInteraction({ isManager: true, subcommand: 'status' });
    await cmd.execute(statusMgr);
    assert.match(statusMgr.state.edits[0].embeds[0].toJSON().description, /`https:\/\/api\.example\.com\/health`/);

    // /uptime check + immediate second call hits cooldown
    const check1 = makeInteraction({ userId: 'u-cd', subcommand: 'check', options: { id: 3 } });
    await cmd.execute(check1);
    assert.match(check1.state.edits[0].content, /Main API/);

    const check2 = makeInteraction({ userId: 'u-cd', subcommand: 'check', options: { id: 3 } });
    await cmd.execute(check2);
    assert.equal(check2.state.deferred, false);
    assert.match(check2.state.replies[0].content, /ได้อีกครั้ง/);

    // /uptime add valid & SSRF ApiException
    const addIx = makeInteraction({ subcommand: 'add', options: { name: 'Web', url: 'https://example.com', interval: 1 } });
    await cmd.execute(addIx);
    assert.equal(added[0].intervalMinutes, 1);

    const ssrfIx = makeInteraction({ subcommand: 'add', options: { name: 'Local', url: 'http://127.0.0.1' } });
    await cmd.execute(ssrfIx);
    assert.match(ssrfIx.state.edits[0].content, /IP ภายใน/);

    // /uptime remove
    const rmIx = makeInteraction({ subcommand: 'remove', options: { id: 8 } });
    await cmd.execute(rmIx);
    assert.deepEqual(removed, [8]);
});
