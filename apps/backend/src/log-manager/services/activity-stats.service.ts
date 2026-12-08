import { timeOperation } from '../../common/utils/server-timing';
import { Injectable, Optional } from '@nestjs/common';
import type {
    ActivityInspectChannelContext,
    ActivityInspectKind,
    ActivityInspectMemberContext,
    ActivityInspectMetric,
    ActivityInspectResponse,
    ActivityInterval,
    ActivityStats,
} from '@notstack/shared';
import { ChannelType } from 'discord.js';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { DiscordService } from '../../discord/discord.service';
import { activityEventLabel } from '../utils/activity-humanize.util';
import {
    SERVER_JOIN_KEYS,
    SERVER_LEAVE_KEYS,
    VOICE_JOIN_KEYS,
    VOICE_KEYS,
    VOICE_LEAVE_KEYS,
    bucketLabels,
    breakdownFromSeries,
    buildDatasets,
    buildHourlyDistribution,
    buildScopedSeries,
    metricEventKeys,
    summarizeVoiceSessions,
    summarizeVoiceTime,
    type VoicePair,
    type VoiceSessionRawRow,
} from '../utils/activity-stats.util';

// ชิ้นส่วน SQL ที่ใช้ซ้ำ — ค่าที่ต่อเข้าไปตรงๆ ถูกจำกัดให้เป็นค่าจากรายการที่กำหนดไว้เท่านั้น (ไม่รับค่าดิบจากผู้ใช้)
const INTERVALS: ActivityInterval[] = ['hour', 'day'];
const botFilter = (includeBots: boolean) => (includeBots ? Prisma.empty : Prisma.sql` AND is_bot = false`);
const safeInterval = (interval: string) => Prisma.raw(`'${INTERVALS.includes(interval as ActivityInterval) ? interval : 'day'}'`);
// ชื่อ time zone ผ่าน regex ก่อน (เช่น Asia/Bangkok) — ค่าที่ไม่เข้าเกณฑ์ใช้ค่าเริ่มต้น
const safeTimeZone = (tz: string) => Prisma.raw(`'${/^[A-Za-z]+(\/[A-Za-z_+-]+){0,2}$/.test(tz || '') ? tz : 'Asia/Bangkok'}'`);

// โซนเวลาที่มี CREATE STATISTICS ของนิพจน์ date_trunc(...) (ดู migration 20261021000000_activity_stats_planner)
// โซนนี้ GROUP BY ด้วย timestamp ได้แผน parallel hash aggregate (เร็วขึ้น 2-6 เท่า) — โซนอื่นใช้ GROUP BY ข้อความแบบเดิมซึ่งเร็วกว่าเมื่อไม่มีสถิติ
const PLANNER_STATS_TIMEZONES = new Set(['Asia/Bangkok']);

interface RangeFilter {
    guildId: string;
    from: Date;
    to: Date;
    includeBots: boolean;
}

interface InspectScope {
    userId?: string;
    channelId?: string;
    executorId?: string;
    eventKeys?: string[];
}

export interface InspectInput extends RangeFilter {
    kind: ActivityInspectKind;
    interval: ActivityInterval;
    timeZone: string;
    limit: number;
    userId?: string;
    channelId?: string;
    executorId?: string;
    eventKeys?: string[];
    metric?: ActivityInspectMetric;
}

const PRESENCE_STATUS = new Set(['online', 'idle', 'dnd', 'offline']);

function channelTypeCode(type: ChannelType): string {
    switch (type) {
        case ChannelType.GuildVoice:
            return 'voice';
        case ChannelType.GuildStageVoice:
            return 'stage';
        case ChannelType.GuildText:
            return 'text';
        case ChannelType.GuildAnnouncement:
            return 'announcement';
        case ChannelType.PublicThread:
        case ChannelType.PrivateThread:
        case ChannelType.AnnouncementThread:
            return 'thread';
        case ChannelType.GuildForum:
            return 'forum';
        default:
            return 'other';
    }
}

function buildScopeSql(scope: InspectScope): Prisma.Sql {
    const parts: Prisma.Sql[] = [];
    if (scope.userId) parts.push(Prisma.sql` AND user_id = ${scope.userId}`);
    if (scope.channelId) parts.push(Prisma.sql` AND channel_id = ${scope.channelId}`);
    if (scope.executorId) parts.push(Prisma.sql` AND executor_id = ${scope.executorId}`);
    if (scope.eventKeys?.length) parts.push(Prisma.sql` AND event_key IN (${Prisma.join(scope.eventKeys)})`);
    return parts.length ? Prisma.join(parts, '') : Prisma.empty;
}

// ==========================================
// 📊 ACTIVITY STATS — สถิติสำหรับหน้า Overview (อ่านจากตาราง activity_events ที่ ActivityService บันทึกไว้)
// ==========================================
@Injectable()
export class ActivityStatsService {
    // Discord ไม่บังคับ: ไม่มี (เช่นในเทสต์) ก็ยังคืนสถิติได้ แค่ไม่มีรูปโปรไฟล์
    constructor(
        private readonly prisma: PrismaService,
        @Optional() private readonly discord?: DiscordService,
    ) {}

    // รูปโปรไฟล์ของ 3 อันดับแรก (โพเดียมหน้า Overview) — อ่านจาก cache ของบอทอย่างเดียว ไม่ยิง Discord API เพิ่ม
    // (ActivityTopUser.avatarUrl มีเฉพาะ 3 อันดับแรก; คนที่ไม่อยู่ใน cache = null)
    private avatarOf(guildId: string, userId: string): string | null {
        const client = this.discord?.client;
        const user = client?.guilds.cache.get(guildId)?.members.cache.get(userId) ?? client?.users.cache.get(userId);
        return user?.displayAvatarURL({ size: 128 }) ?? null;
    }

    // นับจำนวนเหตุการณ์แยกตามช่วงเวลา (ชั่วโมง/วัน) ตามโซนเวลาที่เลือก
    // ให้ Postgres คืนชื่อช่วงเป็นข้อความไปเลย (to_char) จะได้ไม่ต้องแปลงเวลาไปกลับให้เพี้ยน
    private async timeSeries({ guildId, from, to, includeBots, interval, timeZone }: RangeFilter & { interval: string; timeZone: string }) {
        const bucket = Prisma.sql`date_trunc(${safeInterval(interval)}, created_at AT TIME ZONE ${safeTimeZone(timeZone)})`;
        const groupKey = PLANNER_STATS_TIMEZONES.has(timeZone) ? bucket : Prisma.sql`1`;
        const rows = await this.prisma.$queryRaw<{ bucket: string; event_key: string; total: number }[]>`
            SELECT to_char(${bucket}, 'YYYY-MM-DD HH24:00') AS bucket,
                   event_key,
                   COUNT(*)::int AS total
            FROM activity_events
            WHERE guild_id = ${guildId}
              AND created_at >= ${from}
              AND created_at <= ${to}${botFilter(includeBots)}
            GROUP BY ${groupKey}, 2
            ORDER BY 1 ASC`;
        return rows.map((row) => ({ bucket: String(row.bucket), eventKey: row.event_key, total: Number(row.total) }));
    }

    // ใครเคลื่อนไหวมากสุด — นับจำนวนเหตุการณ์ทั้งหมด + แยกประเภทที่คนสนใจ
    private async topUsers({ guildId, from, to, includeBots, limit }: RangeFilter & { limit: number }) {
        const rows = await this.prisma.$queryRaw<
            {
                user_id: string;
                user_name: string | null;
                is_bot: boolean;
                total: number;
                messages: number;
                voice_joins: number;
                commands: number;
                last_seen: Date;
            }[]
        >`
            SELECT user_id,
                   MAX(user_name) AS user_name,
                   bool_or(is_bot) AS is_bot,
                   COUNT(*)::int AS total,
                   COUNT(*) FILTER (WHERE event_key = 'messageSent')::int AS messages,
                   COUNT(*) FILTER (WHERE event_key = 'voiceJoin')::int AS voice_joins,
                   COUNT(*) FILTER (WHERE event_key = 'commandUsed')::int AS commands,
                   MAX(created_at) AS last_seen
            FROM activity_events
            WHERE guild_id = ${guildId}
              AND created_at >= ${from}
              AND created_at <= ${to}
              AND user_id IS NOT NULL${botFilter(includeBots)}
            GROUP BY user_id
            ORDER BY total DESC
            LIMIT ${limit}`;
        return rows.map((row) => ({
            userId: row.user_id,
            userName: row.user_name || row.user_id,
            isBot: row.is_bot,
            total: Number(row.total),
            messages: Number(row.messages),
            voiceJoins: Number(row.voice_joins),
            commands: Number(row.commands),
            lastSeen: new Date(row.last_seen).toISOString(),
        }));
    }

    // ห้องเสียงไหนถูกใช้มากสุด (นับจำนวนครั้งที่มีคนเข้า)
    private async topVoiceChannels({ guildId, from, to, includeBots, limit }: RangeFilter & { limit: number }) {
        const rows = await this.prisma.$queryRaw<{ channel_id: string; channel_name: string | null; joins: number; members: number }[]>`
            SELECT channel_id,
                   MAX(channel_name) AS channel_name,
                   SUM(joins)::int AS joins,
                   COUNT(user_id)::int AS members
            FROM (
                -- รวมต่อคนก่อน แทน COUNT(DISTINCT user_id) ที่บังคับให้ sort ทุกแถว
                SELECT channel_id, user_id, MAX(channel_name) AS channel_name, COUNT(*) AS joins
                FROM activity_events
                WHERE guild_id = ${guildId}
                  AND created_at >= ${from}
                  AND created_at <= ${to}
                  AND channel_id IS NOT NULL
                  AND event_key IN ('voiceJoin', 'voiceSwitch', 'voiceMoved')${botFilter(includeBots)}
                GROUP BY channel_id, user_id
            ) per_user
            GROUP BY channel_id
            ORDER BY joins DESC
            LIMIT ${limit}`;
        return rows.map((row) => ({
            channelId: row.channel_id,
            channelName: row.channel_name || row.channel_id,
            joins: Number(row.joins),
            members: Number(row.members),
        }));
    }

    // เวลาที่แต่ละคนอยู่ในห้องเสียง (นับเฉพาะช่วงที่เลือก — คนที่เข้าห้องอยู่ก่อนช่วงเวลาจะยังไม่ถูกนับจนกว่าจะมี event ใหม่)
    // จับคู่ "เข้า" กับ event ถัดไปของคนเดียวกันด้วย LEAD() ใน Postgres แล้วรวมเป็นยอดต่อ (คน, ห้อง)
    // — ไม่ต้องลากทุกแถวมาที่ Node (ห้องเสียงที่คนเยอะมีหลายหมื่นแถวต่อสัปดาห์)
    private async voiceTime({ guildId, from, to, includeBots }: RangeFilter) {
        const end = new Date(Math.min(to.getTime(), Date.now()));
        const rows = await this.prisma.$queryRaw<VoicePair[]>`
            SELECT user_id AS "userId",
                   MAX(user_name) AS "userName",
                   channel_id AS "channelId",
                   MAX(channel_name) AS "channelName",
                   COALESCE(SUM(ms) FILTER (WHERE ms > 0), 0)::float8 AS ms,
                   COUNT(*) FILTER (WHERE ms > 0)::int AS sessions
            FROM (
                SELECT user_id, user_name, channel_id, channel_name, event_key,
                       EXTRACT(EPOCH FROM (LEAST(COALESCE(LEAD(created_at) OVER w, ${end}), ${end}) - created_at)) * 1000 AS ms
                FROM activity_events
                WHERE guild_id = ${guildId}
                  AND created_at >= ${from}
                  AND created_at <= ${to}
                  AND event_key IN (${Prisma.join(VOICE_KEYS)})
                  AND user_id IS NOT NULL${botFilter(includeBots)}
                WINDOW w AS (PARTITION BY user_id ORDER BY id)
            ) ev
            WHERE event_key NOT IN (${Prisma.join(VOICE_LEAVE_KEYS)})
            GROUP BY user_id, channel_id`;
        return summarizeVoiceTime(rows);
    }

    async stats({
        guildId,
        from,
        to,
        interval,
        includeBots,
        timeZone,
        limit,
    }: RangeFilter & { interval: ActivityInterval; timeZone: string; limit: number }): Promise<ActivityStats> {
        const range = { guildId, from, to, includeBots };
        const [series, users, channels, voice] = await Promise.all([
            timeOperation('timeSeries', () => this.timeSeries({ ...range, interval, timeZone })),
            timeOperation('topUsers', () => this.topUsers({ ...range, limit })),
            timeOperation('topVoiceChannels', () => this.topVoiceChannels({ ...range, limit })),
            timeOperation('voiceTime', () => this.voiceTime(range)),
        ]);

        // รวมเป็นชุดข้อมูลที่หน้าเว็บเอาไปวาดกราฟได้เลย
        const labels = bucketLabels(from, to, interval, timeZone);
        const datasets = buildDatasets(labels, series);
        // สัดส่วนเหตุการณ์แยกตามชนิด (กราฟโดนัท + ยอดรวมด้านบน) — คิดจากผลรายช่วงเวลาที่ได้มาแล้ว ไม่ต้อง scan ตารางซ้ำ
        const breakdown = breakdownFromSeries(series).map((row) => ({ ...row, ...activityEventLabel(row.eventKey) }));

        const sumKeys = (keys: string[]) => breakdown.filter((row) => keys.includes(row.eventKey)).reduce((acc, row) => acc + row.total, 0);
        const totalEvents = breakdown.reduce((acc, row) => acc + row.total, 0);
        const voiceMinutes = voice.users.reduce((acc, u) => acc + u.minutes, 0);

        return {
            range: { from: from.toISOString(), to: to.toISOString(), interval, timeZone, includeBots },
            labels,
            datasets,
            summary: {
                totalEvents,
                serverJoin: sumKeys(SERVER_JOIN_KEYS),
                serverLeave: sumKeys(SERVER_LEAVE_KEYS),
                voiceJoin: sumKeys(VOICE_JOIN_KEYS),
                voiceLeave: sumKeys(VOICE_LEAVE_KEYS),
                messages: sumKeys(['messageSent']),
                activeUsers: users.length,
                voiceMinutes,
            },
            topUsers: users.map((user, i) => (i < 3 ? { ...user, avatarUrl: this.avatarOf(guildId, user.userId) } : user)),
            topVoiceChannels: channels,
            topVoiceUsers: voice.users.slice(0, limit),
            voiceChannelMinutes: voice.channels.slice(0, limit),
            breakdown: breakdown.slice(0, 15),
            truncated: false, // คำนวณใน Postgres ทั้งช่วงแล้ว ไม่มีการตัดแถว
        };
    }

    // ข้อมูลประกอบจาก Discord cache ของสมาชิก (ไม่ยิง Discord API เพิ่ม)
    private resolveMemberContext(guildId: string, userId: string): ActivityInspectMemberContext | null {
        const client = this.discord?.client;
        if (!client) return null;
        const guild = client.guilds.cache.get(guildId);
        const member = guild?.members.cache.get(userId);
        const user = member?.user ?? client.users.cache.get(userId);
        if (!user && !member) return null;
        const rawStatus = member?.presence?.status ?? null;
        const presenceStatus =
            rawStatus === 'invisible'
                ? 'offline'
                : rawStatus && PRESENCE_STATUS.has(rawStatus)
                  ? (rawStatus as 'online' | 'idle' | 'dnd' | 'offline')
                  : null;
        const roles = member
            ? [...member.roles.cache.values()]
                  .filter((role) => role.id !== guild?.id)
                  .sort((a, b) => b.position - a.position)
                  .slice(0, 12)
                  .map((role) => ({ id: role.id, name: role.name, color: role.color ? role.hexColor : null }))
            : [];
        return {
            userId,
            displayName: member?.displayName || user?.globalName || user?.username || userId,
            username: user?.username ?? null,
            avatarUrl: user?.displayAvatarURL({ size: 128 }) ?? null,
            isBot: Boolean(user?.bot),
            inGuild: Boolean(member),
            joinedAt: member?.joinedAt ? member.joinedAt.toISOString() : null,
            presenceStatus,
            roles,
        };
    }

    // ข้อมูลประกอบจาก Discord cache ของช่อง (ไม่ยิง Discord API เพิ่ม)
    private resolveChannelContext(guildId: string, channelId: string): ActivityInspectChannelContext | null {
        const guild = this.discord?.client?.guilds.cache.get(guildId);
        const channel = guild?.channels.cache.get(channelId);
        if (!channel) return null;
        return {
            channelId,
            name: channel.name,
            type: channelTypeCode(channel.type),
            categoryName: channel.parent?.name ?? null,
            activeMembersNow: channel.isVoiceBased() ? channel.members.size : 0,
        };
    }

    private async scopedTimeSeries({
        guildId,
        from,
        to,
        includeBots,
        interval,
        timeZone,
        scope,
    }: RangeFilter & { interval: string; timeZone: string; scope: InspectScope }) {
        const bucket = Prisma.sql`date_trunc(${safeInterval(interval)}, created_at AT TIME ZONE ${safeTimeZone(timeZone)})`;
        const groupKey = PLANNER_STATS_TIMEZONES.has(timeZone) ? bucket : Prisma.sql`1`;
        const rows = await this.prisma.$queryRaw<{ bucket: string; event_key: string; total: number }[]>`
            SELECT to_char(${bucket}, 'YYYY-MM-DD HH24:00') AS bucket,
                   event_key,
                   COUNT(*)::int AS total
            FROM activity_events
            WHERE guild_id = ${guildId}
              AND created_at >= ${from}
              AND created_at <= ${to}${botFilter(includeBots)}${buildScopeSql(scope)}
            GROUP BY ${groupKey}, 2
            ORDER BY 1 ASC`;
        return rows.map((row) => ({ bucket: String(row.bucket), eventKey: row.event_key, total: Number(row.total) }));
    }

    private async scopedHourly({ guildId, from, to, includeBots, timeZone, scope }: RangeFilter & { timeZone: string; scope: InspectScope }) {
        const rows = await this.prisma.$queryRaw<{ hour: number; total: number }[]>`
            SELECT EXTRACT(HOUR FROM (created_at AT TIME ZONE ${safeTimeZone(timeZone)}))::int AS hour,
                   COUNT(*)::int AS total
            FROM activity_events
            WHERE guild_id = ${guildId}
              AND created_at >= ${from}
              AND created_at <= ${to}${botFilter(includeBots)}${buildScopeSql(scope)}
            GROUP BY 1`;
        return buildHourlyDistribution(rows);
    }

    private async scopedMeta({ guildId, from, to, includeBots, scope }: RangeFilter & { scope: InspectScope }) {
        const spanMs = to.getTime() - from.getTime();
        const prevFrom = spanMs > 0 ? new Date(from.getTime() - spanMs) : null;
        const [metaRows, serverRows, prevRows] = await Promise.all([
            this.prisma.$queryRaw<
                {
                    unique_users: number;
                    unique_channels: number;
                    unique_executors: number;
                    first_event: Date | null;
                    last_event: Date | null;
                }[]
            >`
                SELECT COUNT(DISTINCT user_id)::int AS unique_users,
                       COUNT(DISTINCT channel_id)::int AS unique_channels,
                       COUNT(DISTINCT executor_id)::int AS unique_executors,
                       MIN(created_at) AS first_event,
                       MAX(created_at) AS last_event
                FROM activity_events
                WHERE guild_id = ${guildId}
                  AND created_at >= ${from}
                  AND created_at <= ${to}${botFilter(includeBots)}${buildScopeSql(scope)}`,
            this.prisma.$queryRaw<{ total: number }[]>`
                SELECT COUNT(*)::int AS total
                FROM activity_events
                WHERE guild_id = ${guildId}
                  AND created_at >= ${from}
                  AND created_at <= ${to}${botFilter(includeBots)}`,
            prevFrom
                ? this.prisma.$queryRaw<{ total: number }[]>`
                      SELECT COUNT(*)::int AS total
                      FROM activity_events
                      WHERE guild_id = ${guildId}
                        AND created_at >= ${prevFrom}
                        AND created_at < ${from}${botFilter(includeBots)}${buildScopeSql(scope)}`
                : Promise.resolve([]),
        ]);
        const meta = metaRows[0];
        return {
            uniqueUsers: Number(meta?.unique_users ?? 0),
            uniqueChannels: Number(meta?.unique_channels ?? 0),
            uniqueExecutors: Number(meta?.unique_executors ?? 0),
            firstEventAt: meta?.first_event ? new Date(meta.first_event).toISOString() : null,
            lastEventAt: meta?.last_event ? new Date(meta.last_event).toISOString() : null,
            serverTotalEvents: Number(serverRows[0]?.total ?? 0),
            previousPeriodEvents: prevFrom ? Number(prevRows[0]?.total ?? 0) : null,
        };
    }

    private async scopedTopUsers({ guildId, from, to, includeBots, scope, limit }: RangeFilter & { scope: InspectScope; limit: number }) {
        const rows = await this.prisma.$queryRaw<
            {
                user_id: string;
                user_name: string | null;
                is_bot: boolean;
                total: number;
                messages: number;
                voice_joins: number;
                commands: number;
                last_seen: Date;
            }[]
        >`
            SELECT user_id,
                   MAX(user_name) AS user_name,
                   bool_or(is_bot) AS is_bot,
                   COUNT(*)::int AS total,
                   COUNT(*) FILTER (WHERE event_key = 'messageSent')::int AS messages,
                   COUNT(*) FILTER (WHERE event_key = 'voiceJoin')::int AS voice_joins,
                   COUNT(*) FILTER (WHERE event_key = 'commandUsed')::int AS commands,
                   MAX(created_at) AS last_seen
            FROM activity_events
            WHERE guild_id = ${guildId}
              AND created_at >= ${from}
              AND created_at <= ${to}
              AND user_id IS NOT NULL${botFilter(includeBots)}${buildScopeSql(scope)}
            GROUP BY user_id
            ORDER BY total DESC
            LIMIT ${limit}`;
        return rows.map((row) => ({
            userId: row.user_id,
            userName: row.user_name || row.user_id,
            isBot: row.is_bot,
            total: Number(row.total),
            messages: Number(row.messages),
            voiceJoins: Number(row.voice_joins),
            commands: Number(row.commands),
            lastSeen: new Date(row.last_seen).toISOString(),
            avatarUrl: this.avatarOf(guildId, row.user_id),
        }));
    }

    private async scopedTopChannels({ guildId, from, to, includeBots, scope, limit }: RangeFilter & { scope: InspectScope; limit: number }) {
        const rows = await this.prisma.$queryRaw<{ channel_id: string; channel_name: string | null; total: number; unique_users: number }[]>`
            SELECT channel_id,
                   MAX(channel_name) AS channel_name,
                   COUNT(*)::int AS total,
                   COUNT(DISTINCT user_id)::int AS unique_users
            FROM activity_events
            WHERE guild_id = ${guildId}
              AND created_at >= ${from}
              AND created_at <= ${to}
              AND channel_id IS NOT NULL${botFilter(includeBots)}${buildScopeSql(scope)}
            GROUP BY channel_id
            ORDER BY total DESC
            LIMIT ${limit}`;
        return rows.map((row) => ({
            channelId: row.channel_id,
            channelName: row.channel_name || row.channel_id,
            total: Number(row.total),
            uniqueUsers: Number(row.unique_users),
        }));
    }

    private async scopedTopExecutors({ guildId, from, to, includeBots, scope, limit }: RangeFilter & { scope: InspectScope; limit: number }) {
        const rows = await this.prisma.$queryRaw<{ executor_id: string; executor_name: string | null; total: number }[]>`
            SELECT executor_id,
                   MAX(executor_name) AS executor_name,
                   COUNT(*)::int AS total
            FROM activity_events
            WHERE guild_id = ${guildId}
              AND created_at >= ${from}
              AND created_at <= ${to}
              AND executor_id IS NOT NULL${botFilter(includeBots)}${buildScopeSql(scope)}
            GROUP BY executor_id
            ORDER BY total DESC
            LIMIT ${limit}`;
        return rows.map((row) => ({
            executorId: row.executor_id,
            executorName: row.executor_name || row.executor_id,
            total: Number(row.total),
        }));
    }

    private async scopedVoiceSessions({ guildId, from, to, includeBots, scope }: RangeFilter & { scope: InspectScope }) {
        // ข้ามการคำนวณ voice session ถ้าตัวกรอง eventKey ไม่มี voice event อยู่เลย
        if (scope.eventKeys?.length && !scope.eventKeys.some((key) => VOICE_KEYS.includes(key))) return summarizeVoiceSessions([]);
        const end = new Date(Math.min(to.getTime(), Date.now()));
        const userFilter = scope.userId ? Prisma.sql` AND user_id = ${scope.userId}` : Prisma.empty;
        const channelFilter = scope.channelId ? Prisma.sql` AND channel_id = ${scope.channelId}` : Prisma.empty;
        const rows = await this.prisma.$queryRaw<VoiceSessionRawRow[]>`
            SELECT user_id AS "userId",
                   user_name AS "userName",
                   channel_id AS "channelId",
                   channel_name AS "channelName",
                   created_at AS "startedAt",
                   ended_at AS "endedAt",
                   next_event_key AS "nextEventKey",
                   EXTRACT(EPOCH FROM (ended_at - created_at)) * 1000 AS ms
            FROM (
                SELECT user_id,
                       user_name,
                       channel_id,
                       channel_name,
                       event_key,
                       created_at,
                       LEAST(COALESCE(LEAD(created_at) OVER w, ${end}), ${end}) AS ended_at,
                       LEAD(event_key) OVER w AS next_event_key
                FROM activity_events
                WHERE guild_id = ${guildId}
                  AND created_at >= ${from}
                  AND created_at <= ${to}
                  AND event_key IN (${Prisma.join(VOICE_KEYS)})
                  AND user_id IS NOT NULL${botFilter(includeBots)}${userFilter}
                WINDOW w AS (PARTITION BY user_id ORDER BY id)
            ) ev
            WHERE event_key NOT IN (${Prisma.join(VOICE_LEAVE_KEYS)})${channelFilter}
            ORDER BY created_at DESC
            LIMIT 200`;
        return summarizeVoiceSessions(rows);
    }

    // เจาะลึกข้อมูลจริงของแต่ละส่วนในหน้า Overview (ช่วงเวลา / สมาชิก / ห้อง / ชนิดเหตุการณ์ / KPI)
    async inspect(input: InspectInput): Promise<ActivityInspectResponse> {
        const { guildId, from, to, includeBots, interval, timeZone, limit, kind } = input;
        const effectiveEventKeys = input.eventKeys?.length ? input.eventKeys : kind === 'metric' ? metricEventKeys(input.metric) : undefined;
        const scope: InspectScope = {
            userId: input.userId,
            channelId: input.channelId,
            executorId: input.executorId,
            eventKeys: effectiveEventKeys,
        };
        const base = { guildId, from, to, includeBots };

        const [seriesRows, hourlyDistribution, meta, users, channels, executors, voice] = await Promise.all([
            timeOperation('inspectTimeSeries', () => this.scopedTimeSeries({ ...base, interval, timeZone, scope })),
            timeOperation('inspectHourly', () => this.scopedHourly({ ...base, timeZone, scope })),
            timeOperation('inspectMeta', () => this.scopedMeta({ ...base, scope })),
            timeOperation('inspectTopUsers', () => this.scopedTopUsers({ ...base, scope, limit })),
            timeOperation('inspectTopChannels', () => this.scopedTopChannels({ ...base, scope, limit })),
            timeOperation('inspectTopExecutors', () => this.scopedTopExecutors({ ...base, scope, limit: Math.min(limit, 10) })),
            timeOperation('inspectVoiceSessions', () => this.scopedVoiceSessions({ ...base, scope })),
        ]);

        const labels = bucketLabels(from, to, interval, timeZone);
        const series = buildScopedSeries(labels, seriesRows);
        const breakdown = breakdownFromSeries(seriesRows).map((row) => ({ ...row, ...activityEventLabel(row.eventKey) }));
        const sumKeys = (keys: string[]) => breakdown.filter((row) => keys.includes(row.eventKey)).reduce((acc, row) => acc + row.total, 0);
        const totalEvents = breakdown.reduce((acc, row) => acc + row.total, 0);

        let peakIdx = -1;
        let peakCount = 0;
        for (let i = 0; i < series.length; i++) {
            const count = series[i] ?? 0;
            if (count > peakCount) {
                peakCount = count;
                peakIdx = i;
            }
        }

        return {
            kind,
            range: { from: from.toISOString(), to: to.toISOString(), interval, timeZone, includeBots },
            summary: {
                totalEvents,
                previousPeriodEvents: meta.previousPeriodEvents,
                serverTotalEvents: meta.serverTotalEvents,
                uniqueUsers: meta.uniqueUsers,
                uniqueChannels: meta.uniqueChannels,
                uniqueExecutors: meta.uniqueExecutors,
                messages: sumKeys(['messageSent']),
                commands: sumKeys(['commandUsed']),
                voiceJoins: sumKeys(VOICE_JOIN_KEYS),
                voiceLeaves: sumKeys(VOICE_LEAVE_KEYS),
                voiceMinutes: voice.totalMinutes,
                voiceSessions: voice.sessionCount,
                avgVoiceSessionMinutes: voice.avgMinutes,
                longestVoiceSessionMinutes: voice.longestMinutes,
                serverJoin: sumKeys(SERVER_JOIN_KEYS),
                serverLeave: sumKeys(SERVER_LEAVE_KEYS),
                firstEventAt: meta.firstEventAt,
                lastEventAt: meta.lastEventAt,
                peakBucketLabel: peakIdx >= 0 ? (labels[peakIdx] ?? null) : null,
                peakBucketCount: peakCount,
            },
            labels,
            series,
            hourlyDistribution,
            breakdown: breakdown.slice(0, 20),
            topUsers: users.map((u) => ({ ...u, voiceMinutes: voice.minutesByUser.get(u.userId) ?? 0 })),
            topChannels: channels.map((c) => ({ ...c, voiceMinutes: voice.minutesByChannel.get(c.channelId) ?? 0 })),
            topExecutors: executors,
            voiceSessions: voice.sessions,
            memberContext: input.userId ? this.resolveMemberContext(guildId, input.userId) : null,
            channelContext: input.channelId ? this.resolveChannelContext(guildId, input.channelId) : null,
        };
    }
}
