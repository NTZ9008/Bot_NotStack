import { Injectable, Logger } from '@nestjs/common';
import {
    PM25_LIMITS,
    pm25LevelInfo,
    roundPm25,
    type CreatePm25MonitorInput,
    type Pm25AlertState,
    type Pm25ForecastPoint,
    type Pm25IntervalMinutes,
    type Pm25LocationMatch,
    type Pm25MonitorDetailResponse,
    type Pm25MonitorSummary,
    type Pm25OverviewResponse,
    type Pm25ReadingPoint,
    type Pm25Source,
    type Pm25StationInfo,
    type Pm25StationsResponse,
    type UpdatePm25MonitorInput,
} from '@notstack/shared';
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import { badRequest, notFound } from '../common/exceptions/api.exception';
import { ResultCache } from '../common/utils/result-cache';
import { assertSafeExternalUrl, SsrfBlockedError, type DnsLookupAll } from '../common/utils/ssrf-guard';
import { DiscordService } from '../discord/discord.service';
import type { Pm25Monitor, Pm25UserSubscription } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { Air4ThaiClient } from './clients/air4thai.client';
import { OpenMeteoAirClient } from './clients/openmeteo-air.client';
import { renderPm25ForecastChartAsync } from './report/pm25-chart.renderer';

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const WEBHOOK_TIMEOUT_MS = 8_000;
const CHART_CACHE_TTL_MS = 2 * 60 * 1000;
const BANGKOK_FALLBACK = { name: 'กรุงเทพมหานคร', lat: 13.7563, lon: 100.5018 };
const USER_AGENT = 'Bot_NotStack/5.0 (PM2.5 Webhook)';
const DISCORD_DM_PERMANENT_ERROR_CODES = new Set([50007, 10013]);

const truncate = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

interface LogAggregate {
    count: number;
    sum: number;
    max: number;
    min: number;
}

export interface Pm25LiveReading {
    pm25: number;
    pm10: number | null;
    aqi: number | null;
    source: 'air4thai' | 'openmeteo';
    stationId: string | null;
    stationName: string | null;
    distanceKm: number | null;
    forecast24h: Pm25ForecastPoint[];
}

export interface Pm25CommandReplyPayload {
    embeds: EmbedBuilder[];
    files: AttachmentBuilder[];
    components: ActionRowBuilder<ButtonBuilder>[];
}

const normalizeInterval = (minutes: number): Pm25IntervalMinutes => (minutes === 15 || minutes === 60 ? minutes : 30);
const normalizeSource = (source: string): Pm25Source => (source === 'air4thai' || source === 'openmeteo' ? source : 'auto');
const normalizeAlertState = (state: string): Pm25AlertState => (state === 'ALERT' ? 'ALERT' : 'NORMAL');

export function computeNextAlertState(prevState: Pm25AlertState, pm25: number, threshold: number): Pm25AlertState {
    if (prevState === 'NORMAL') {
        return pm25 >= threshold ? 'ALERT' : 'NORMAL';
    }
    // Hysteresis: กลับเข้าสู่ภาวะปกติเมื่อค่าลดลงต่ำกว่า 85% ของเกณฑ์ เพื่อกันแจ้งเตือนสลับไปมาถี่ๆ
    const recoverLine = threshold * PM25_LIMITS.hysteresisRatio;
    return pm25 <= recoverLine ? 'NORMAL' : 'ALERT';
}

export function buildPm25SubCustomId(lat: number, lon: number, stationId: string | null, threshold: number): string {
    const st = (stationId ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20);
    return `pm25:sub:${lat.toFixed(4)}:${lon.toFixed(4)}:${st}:${roundPm25(threshold)}`;
}

export function parsePm25SubCustomId(customId: string): { lat: number; lon: number; stationId: string | null; threshold: number } | null {
    if (!customId.startsWith('pm25:sub:')) return null;
    const parts = customId.split(':');
    if (parts.length !== 6) return null;
    const lat = Number(parts[2]);
    const lon = Number(parts[3]);
    const threshold = Number(parts[5]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(threshold)) return null;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || threshold < PM25_LIMITS.minThreshold || threshold > PM25_LIMITS.maxThreshold) return null;
    return { lat, lon, stationId: parts[4] || null, threshold };
}

// ==========================================
// 🌫️ PM2.5 SERVICE — จัดการจุดติดตาม, ดึงค่า Air4Thai + Open-Meteo, แจ้งเตือน Discord + Outgoing Webhook และ DM รายบุคคล
// ==========================================
@Injectable()
export class Pm25Service {
    private readonly logger = new Logger('PM25');
    private readonly activeChecks = new Map<number, Promise<Pm25MonitorSummary>>();
    private readonly chartCache = new ResultCache<Buffer>(CHART_CACHE_TTL_MS, 64, 16 * 1024 * 1024, (buf) => buf.byteLength);
    fetchImpl: typeof fetch = (...args) => fetch(...args);
    lookupImpl?: DnsLookupAll;

    constructor(
        private readonly prisma: PrismaService,
        private readonly discord: DiscordService,
        private readonly air4thai: Air4ThaiClient,
        private readonly openMeteo: OpenMeteoAirClient,
    ) {}

    private async validateWebhookUrl(url: string | null | undefined): Promise<string | null> {
        if (!url) return null;
        try {
            const safe = await assertSafeExternalUrl(url, this.lookupImpl);
            return safe.toString();
        } catch (err) {
            if (err instanceof SsrfBlockedError) throw badRequest(err.message);
            throw badRequest(err instanceof Error ? err.message : 'Webhook URL ไม่ถูกต้อง');
        }
    }

    private async assertValidAlertChannel(guildId: string, channelId: string): Promise<void> {
        if (!this.discord.ready) return;
        const channel = await this.discord.fetchGuildChannel(guildId, channelId);
        if (!channel?.isSendable() || (typeof channel.isVoiceBased === 'function' && channel.isVoiceBased())) {
            throw badRequest('ไม่พบห้องแจ้งเตือนนี้ในเซิร์ฟเวอร์ หรือบอทไม่สามารถส่งข้อความในห้องนี้ได้');
        }
        if ('guild' in channel && 'permissionsFor' in channel && typeof channel.permissionsFor === 'function') {
            const me = channel.guild?.members?.me;
            const perms = me ? channel.permissionsFor(me) : null;
            if (
                perms &&
                (!perms.has(PermissionFlagsBits.ViewChannel) ||
                    !perms.has(PermissionFlagsBits.SendMessages) ||
                    !perms.has(PermissionFlagsBits.EmbedLinks) ||
                    !perms.has(PermissionFlagsBits.AttachFiles))
            ) {
                throw badRequest('บอทไม่มีสิทธิ์ส่งข้อความ/Embed/ไฟล์รูปในห้องแจ้งเตือนนี้');
            }
        }
    }

    private async requireMonitor(guildId: string, id: number): Promise<Pm25Monitor> {
        const monitor = await this.prisma.pm25Monitor.findFirst({ where: { id, guildId } });
        if (!monitor) throw notFound('ไม่พบพื้นที่ติดตามฝุ่น PM2.5 นี้');
        return monitor;
    }

    private aggregate24h(logs: Array<{ monitorId: number; pm25: number }>): Map<number, LogAggregate> {
        const stats = new Map<number, LogAggregate>();
        for (const row of logs) {
            let agg = stats.get(row.monitorId);
            if (!agg) {
                agg = { count: 0, sum: 0, max: row.pm25, min: row.pm25 };
                stats.set(row.monitorId, agg);
            }
            agg.count += 1;
            agg.sum += row.pm25;
            if (row.pm25 > agg.max) agg.max = row.pm25;
            if (row.pm25 < agg.min) agg.min = row.pm25;
        }
        return stats;
    }

    private toSummary(row: Pm25Monitor, agg?: LogAggregate): Pm25MonitorSummary {
        return {
            id: row.id,
            guildId: row.guildId,
            name: row.name,
            stationId: row.stationId,
            lat: row.lat,
            lon: row.lon,
            source: normalizeSource(row.source),
            threshold: row.threshold,
            intervalMinutes: normalizeInterval(row.intervalMinutes),
            channelId: row.channelId,
            mentionRoleId: row.mentionRoleId,
            webhookUrl: row.webhookUrl,
            enabled: row.enabled,
            lastPm25: row.lastPm25 !== null ? roundPm25(row.lastPm25) : null,
            lastPm10: row.lastPm10 !== null ? roundPm25(row.lastPm10) : null,
            lastAqi: row.lastAqi,
            lastLevel: row.lastPm25 !== null ? pm25LevelInfo(row.lastPm25).key : null,
            lastSource: row.lastSource,
            lastStationName: row.lastStationName,
            lastAlertState: normalizeAlertState(row.lastAlertState),
            lastAlertAt: row.lastAlertAt ? row.lastAlertAt.toISOString() : null,
            lastCheckedAt: row.lastCheckedAt ? row.lastCheckedAt.toISOString() : null,
            nextCheckAt: row.nextCheckAt.toISOString(),
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
            avg24h: agg && agg.count > 0 ? roundPm25(agg.sum / agg.count) : null,
            max24h: agg && agg.count > 0 ? roundPm25(agg.max) : null,
            min24h: agg && agg.count > 0 ? roundPm25(agg.min) : null,
            checks24hCount: agg?.count ?? 0,
        };
    }

    async resolveReading(params: {
        lat: number;
        lon: number;
        stationId?: string | null;
        source?: Pm25Source;
        includeForecast?: boolean;
    }): Promise<Pm25LiveReading | null> {
        const source = params.source ?? 'auto';
        const wantForecast = params.includeForecast ?? false;

        let air4thaiStation: Pm25StationInfo | null = null;
        if (source === 'auto' || source === 'air4thai') {
            if (params.stationId) {
                const exact = await this.air4thai.findById(params.stationId);
                if (exact && exact.pm25 !== null) air4thaiStation = exact;
            }
            if (!air4thaiStation) {
                const nearest = await this.air4thai.findNearest(params.lat, params.lon, source === 'air4thai' ? 150 : 60, 1);
                if (nearest[0] && nearest[0].pm25 !== null) air4thaiStation = nearest[0];
            }
        }

        const needOpenMeteo = wantForecast || !air4thaiStation || source === 'openmeteo';
        const openMeteoData = needOpenMeteo ? await this.openMeteo.fetchAirQuality(params.lat, params.lon, 24) : null;
        const forecast24h = openMeteoData?.forecast ?? [];

        if (air4thaiStation && air4thaiStation.pm25 !== null && source !== 'openmeteo') {
            return {
                pm25: air4thaiStation.pm25,
                pm10: air4thaiStation.pm10,
                aqi: air4thaiStation.aqi,
                source: 'air4thai',
                stationId: air4thaiStation.stationId,
                stationName: air4thaiStation.nameTh,
                distanceKm: air4thaiStation.distanceKm ?? null,
                forecast24h,
            };
        }

        if (openMeteoData && openMeteoData.current.pm25 !== null) {
            return {
                pm25: openMeteoData.current.pm25,
                pm10: openMeteoData.current.pm10,
                aqi: openMeteoData.current.usAqi,
                source: 'openmeteo',
                stationId: null,
                stationName: 'Open-Meteo Air Quality Model',
                distanceKm: null,
                forecast24h,
            };
        }

        return null;
    }

    async list(guildId: string): Promise<Pm25OverviewResponse> {
        const since = new Date(Date.now() - TWENTY_FOUR_HOURS_MS);
        const [rows, thailand] = await Promise.all([
            this.prisma.pm25Monitor.findMany({ where: { guildId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
            this.air4thai.getThailandSnapshot(5),
        ]);

        const ids = rows.map((r) => r.id);
        const logs =
            ids.length > 0
                ? await this.prisma.pm25ReadingLog.findMany({
                      where: { monitorId: { in: ids }, checkedAt: { gte: since } },
                      select: { monitorId: true, pm25: true },
                  })
                : [];
        const stats = this.aggregate24h(logs);
        const monitors = rows.map((row) => this.toSummary(row, stats.get(row.id)));

        const withPm25 = monitors.filter((m): m is Pm25MonitorSummary & { lastPm25: number } => m.lastPm25 !== null);
        const highestPm25 = withPm25.length > 0 ? roundPm25(Math.max(...withPm25.map((m) => m.lastPm25))) : null;
        const avgPm25 = withPm25.length > 0 ? roundPm25(withPm25.reduce((s, m) => s + m.lastPm25, 0) / withPm25.length) : null;

        return {
            monitors,
            summary: {
                totalMonitors: monitors.length,
                enabledMonitors: monitors.filter((m) => m.enabled).length,
                alertCount: monitors.filter((m) => m.lastAlertState === 'ALERT').length,
                normalCount: monitors.filter((m) => m.lastAlertState === 'NORMAL').length,
                highestPm25,
                avgPm25,
            },
            thailand,
        };
    }

    async detail(guildId: string, id: number): Promise<Pm25MonitorDetailResponse> {
        const monitor = await this.requireMonitor(guildId, id);
        const since = new Date(Date.now() - TWENTY_FOUR_HOURS_MS);

        const [logsDesc, openMeteoData, nearbyStations] = await Promise.all([
            this.prisma.pm25ReadingLog.findMany({
                where: { monitorId: monitor.id, checkedAt: { gte: since } },
                orderBy: { checkedAt: 'desc' },
                take: 500,
            }),
            this.openMeteo.fetchAirQuality(monitor.lat, monitor.lon, 24),
            this.air4thai.findNearest(monitor.lat, monitor.lon, 80, 5),
        ]);
        const logs = [...logsDesc].reverse();

        const agg = this.aggregate24h(logs).get(monitor.id);
        const series24h: Pm25ReadingPoint[] = logs.map((row) => ({
            checkedAt: row.checkedAt.toISOString(),
            pm25: roundPm25(row.pm25),
            pm10: row.pm10 !== null ? roundPm25(row.pm10) : null,
            aqi: row.aqi,
            source: row.source,
            stationName: row.stationName,
        }));

        return {
            monitor: this.toSummary(monitor, agg),
            series24h,
            forecast24h: openMeteoData?.forecast ?? [],
            nearbyStations,
        };
    }

    async chartBuffer(guildId: string, id: number): Promise<Buffer> {
        const monitor = await this.requireMonitor(guildId, id);
        const cacheKey = `${guildId}:${monitor.id}:${monitor.updatedAt.getTime()}:${monitor.lastPm25 ?? 'none'}`;
        return this.chartCache.get(cacheKey, async () => {
            const openMeteoData = await this.openMeteo.fetchAirQuality(monitor.lat, monitor.lon, 24);
            return renderPm25ForecastChartAsync({
                locationName: monitor.name,
                stationName: monitor.lastStationName,
                currentPm25: monitor.lastPm25 ?? openMeteoData?.current.pm25 ?? 0,
                threshold: monitor.threshold,
                points: openMeteoData?.forecast ?? [],
            });
        });
    }

    async getStations(): Promise<Pm25StationsResponse> {
        return this.air4thai.getAllStations();
    }

    async searchLocations(query: string): Promise<Pm25LocationMatch[]> {
        const q = query.trim();
        if (q.length < 2) return [];
        const [stations, places] = await Promise.all([this.air4thai.search(q, 6), this.openMeteo.searchPlaces(q, 6)]);

        const stationMatches: Pm25LocationMatch[] = stations.map((s) => ({
            kind: 'station',
            name: s.nameTh,
            subtitle: s.areaTh || s.nameEn,
            stationId: s.stationId,
            lat: s.lat,
            lon: s.lon,
            pm25: s.pm25,
        }));

        return [...stationMatches, ...places].slice(0, 10);
    }

    async create(guildId: string, input: CreatePm25MonitorInput): Promise<Pm25MonitorSummary> {
        const count = await this.prisma.pm25Monitor.count({ where: { guildId } });
        if (count >= PM25_LIMITS.maxMonitorsPerGuild) {
            throw badRequest(`เพิ่มพื้นที่ติดตามได้สูงสุด ${PM25_LIMITS.maxMonitorsPerGuild} พื้นที่ต่อเซิร์ฟเวอร์`);
        }

        const safeWebhook = await this.validateWebhookUrl(input.webhookUrl);
        await this.assertValidAlertChannel(guildId, input.channelId);

        const intervalMinutes = input.intervalMinutes ?? 30;
        // Schedule nextCheckAt in the future so Pm25MonitorTask.tick() cannot race with our immediate initial check
        const initialNextCheckAt = new Date(Date.now() + intervalMinutes * 60_000);
        const created = await this.prisma.pm25Monitor.create({
            data: {
                guildId,
                name: input.name,
                stationId: input.stationId ?? null,
                lat: Math.round(input.lat * 1e4) / 1e4,
                lon: Math.round(input.lon * 1e4) / 1e4,
                source: input.source ?? 'auto',
                threshold: roundPm25(input.threshold ?? 37.5),
                intervalMinutes,
                channelId: input.channelId,
                mentionRoleId: input.mentionRoleId ?? null,
                webhookUrl: safeWebhook,
                enabled: input.enabled ?? true,
                nextCheckAt: initialNextCheckAt,
            },
        });

        // ดึงค่าครั้งแรกทันทีแบบไม่ให้การสร้างพังถ้า API ภายนอกช้า
        try {
            return await this.executeCheck(created, { notifyOnInitialAlert: false });
        } catch (err) {
            this.logger.warn(`ตรวจค่าเริ่มต้นของ PM2.5 #${created.id} ไม่สำเร็จ: ${err instanceof Error ? err.message : String(err)}`);
            return this.toSummary(created);
        }
    }

    async update(guildId: string, id: number, input: UpdatePm25MonitorInput): Promise<Pm25MonitorSummary> {
        const existing = await this.requireMonitor(guildId, id);
        const safeWebhook = input.webhookUrl !== undefined ? await this.validateWebhookUrl(input.webhookUrl) : undefined;
        if (input.channelId && input.channelId !== existing.channelId) {
            await this.assertValidAlertChannel(guildId, input.channelId);
        }

        const nextLat = input.lat !== undefined ? Math.round(input.lat * 1e4) / 1e4 : existing.lat;
        const nextLon = input.lon !== undefined ? Math.round(input.lon * 1e4) / 1e4 : existing.lon;
        const nextStationId = input.stationId !== undefined ? input.stationId : existing.stationId;
        const nextSource = input.source !== undefined ? input.source : existing.source;
        const nextThreshold = input.threshold !== undefined ? roundPm25(input.threshold) : existing.threshold;

        const locationChanged =
            nextLat !== existing.lat || nextLon !== existing.lon || nextStationId !== existing.stationId || nextSource !== existing.source;
        const thresholdChanged = nextThreshold !== existing.threshold;
        const intervalChanged = input.intervalMinutes !== undefined && input.intervalMinutes !== existing.intervalMinutes;
        const reEnabled = input.enabled === true && !existing.enabled;

        let nextCheckAtUpdate: Date | undefined;
        if (locationChanged || reEnabled) {
            nextCheckAtUpdate = new Date();
        } else if (intervalChanged && input.intervalMinutes !== undefined) {
            const baseMs = existing.lastCheckedAt?.getTime() ?? Date.now();
            nextCheckAtUpdate = new Date(baseMs + input.intervalMinutes * 60_000);
        }

        const updated = await this.prisma.pm25Monitor.update({
            where: { id: existing.id },
            data: {
                ...(input.name !== undefined ? { name: input.name } : {}),
                ...(input.stationId !== undefined ? { stationId: input.stationId } : {}),
                ...(input.lat !== undefined ? { lat: nextLat } : {}),
                ...(input.lon !== undefined ? { lon: nextLon } : {}),
                ...(input.source !== undefined ? { source: input.source } : {}),
                ...(input.threshold !== undefined ? { threshold: nextThreshold } : {}),
                ...(input.intervalMinutes !== undefined ? { intervalMinutes: input.intervalMinutes } : {}),
                ...(input.channelId !== undefined ? { channelId: input.channelId } : {}),
                ...(input.mentionRoleId !== undefined ? { mentionRoleId: input.mentionRoleId } : {}),
                ...(safeWebhook !== undefined ? { webhookUrl: safeWebhook } : {}),
                ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
                ...(nextCheckAtUpdate ? { nextCheckAt: nextCheckAtUpdate } : {}),
                ...(locationChanged
                    ? {
                          lastAlertState: 'NORMAL',
                          lastPm25: null,
                          lastPm10: null,
                          lastAqi: null,
                          lastSource: null,
                          lastStationName: null,
                      }
                    : thresholdChanged
                      ? { lastAlertState: 'NORMAL' }
                      : {}),
            },
        });
        this.chartCache.deletePrefix(`${guildId}:${existing.id}:`);

        const since = new Date(Date.now() - TWENTY_FOUR_HOURS_MS);
        const logs = await this.prisma.pm25ReadingLog.findMany({
            where: { monitorId: updated.id, checkedAt: { gte: since } },
            select: { monitorId: true, pm25: true },
        });
        return this.toSummary(updated, this.aggregate24h(logs).get(updated.id));
    }

    async remove(guildId: string, id: number): Promise<void> {
        const existing = await this.requireMonitor(guildId, id);
        await this.prisma.pm25Monitor.delete({ where: { id: existing.id } });
        this.chartCache.deletePrefix(`${guildId}:${existing.id}:`);
    }

    async disableGuildMonitors(guildId: string): Promise<void> {
        await Promise.all([
            this.prisma.pm25Monitor.updateMany({ where: { guildId, enabled: true }, data: { enabled: false } }),
            this.prisma.pm25UserSubscription.updateMany({ where: { guildId, enabled: true }, data: { enabled: false } }),
        ]);
        this.chartCache.deletePrefix(`${guildId}:`);
    }

    async checkNow(guildId: string, id: number): Promise<Pm25MonitorSummary> {
        const monitor = await this.requireMonitor(guildId, id);
        return this.executeCheck(monitor);
    }

    async sendTestAlert(guildId: string, id: number): Promise<{ discordSent: boolean; webhookSent: boolean; pm25: number | null }> {
        const monitor = await this.requireMonitor(guildId, id);
        const reading = await this.resolveReading({
            lat: monitor.lat,
            lon: monitor.lon,
            stationId: monitor.stationId,
            source: normalizeSource(monitor.source),
            includeForecast: true,
        });

        const pm25 = reading?.pm25 ?? monitor.lastPm25 ?? 42.5;
        const stationName = reading?.stationName ?? monitor.lastStationName ?? monitor.name;
        const forecast = reading?.forecast24h ?? [];

        const discordSent = await this.sendDiscordAlert(monitor, {
            kind: 'TEST',
            pm25,
            pm10: reading?.pm10 ?? monitor.lastPm10,
            aqi: reading?.aqi ?? monitor.lastAqi,
            source: reading?.source ?? monitor.lastSource ?? 'air4thai',
            stationName,
            forecast,
        });

        const webhookSent = await this.dispatchOutgoingWebhook(monitor, {
            event: 'pm25.test',
            pm25,
            pm10: reading?.pm10 ?? monitor.lastPm10,
            aqi: reading?.aqi ?? monitor.lastAqi,
            source: reading?.source ?? monitor.lastSource ?? 'air4thai',
            stationName,
        });

        return { discordSent, webhookSent, pm25 };
    }

    async executeCheck(monitor: Pm25Monitor, opts: { notifyOnInitialAlert?: boolean; skipSummary?: boolean } = {}): Promise<Pm25MonitorSummary> {
        const inFlight = this.activeChecks.get(monitor.id);
        if (inFlight) return inFlight;

        const job = this.runExecuteCheck(monitor, opts).finally(() => {
            if (this.activeChecks.get(monitor.id) === job) this.activeChecks.delete(monitor.id);
        });
        this.activeChecks.set(monitor.id, job);
        return job;
    }

    private async runExecuteCheck(monitor: Pm25Monitor, opts: { notifyOnInitialAlert?: boolean; skipSummary?: boolean }): Promise<Pm25MonitorSummary> {
        const now = new Date();
        const nextCheckAt = new Date(now.getTime() + normalizeInterval(monitor.intervalMinutes) * 60_000);

        const reading = await this.resolveReading({
            lat: monitor.lat,
            lon: monitor.lon,
            stationId: monitor.stationId,
            source: normalizeSource(monitor.source),
            includeForecast: false,
        });

        if (!reading) {
            const touched = await this.prisma.pm25Monitor.update({
                where: { id: monitor.id },
                data: { lastCheckedAt: now, nextCheckAt },
            });
            return this.toSummary(touched);
        }

        const prevState = normalizeAlertState(monitor.lastAlertState);
        const nextState = computeNextAlertState(prevState, reading.pm25, monitor.threshold);
        const stateChanged = nextState !== prevState;
        const shouldNotify = stateChanged && (opts.notifyOnInitialAlert !== false || monitor.lastCheckedAt !== null);

        const updateData = {
            lastPm25: reading.pm25,
            lastPm10: reading.pm10,
            lastAqi: reading.aqi,
            lastSource: reading.source,
            lastStationName: reading.stationName,
            lastAlertState: nextState,
            ...(shouldNotify ? { lastAlertAt: now } : {}),
            lastCheckedAt: now,
            nextCheckAt,
        };
        const logData = {
            monitorId: monitor.id,
            pm25: reading.pm25,
            pm10: reading.pm10,
            aqi: reading.aqi,
            source: reading.source,
            stationName: reading.stationName,
            checkedAt: now,
        };

        let updated: Pm25Monitor;
        if (typeof this.prisma.$transaction === 'function') {
            [updated] = await this.prisma.$transaction([
                this.prisma.pm25Monitor.update({ where: { id: monitor.id }, data: updateData }),
                this.prisma.pm25ReadingLog.create({ data: logData }),
            ]);
        } else {
            [updated] = await Promise.all([
                this.prisma.pm25Monitor.update({ where: { id: monitor.id }, data: updateData }),
                this.prisma.pm25ReadingLog.create({ data: logData }),
            ]);
        }
        this.chartCache.deletePrefix(`${monitor.guildId}:${monitor.id}:`);

        if (shouldNotify) {
            const forecastData = await this.openMeteo.fetchAirQuality(monitor.lat, monitor.lon, 24);
            await Promise.all([
                this.sendDiscordAlert(updated, {
                    kind: nextState === 'ALERT' ? 'ALERT' : 'RECOVERED',
                    pm25: reading.pm25,
                    pm10: reading.pm10,
                    aqi: reading.aqi,
                    source: reading.source,
                    stationName: reading.stationName,
                    forecast: forecastData?.forecast ?? [],
                }),
                this.dispatchOutgoingWebhook(updated, {
                    event: nextState === 'ALERT' ? 'pm25.alert' : 'pm25.recovered',
                    pm25: reading.pm25,
                    pm10: reading.pm10,
                    aqi: reading.aqi,
                    source: reading.source,
                    stationName: reading.stationName,
                }),
            ]);
        }

        if (opts.skipSummary) return this.toSummary(updated);

        const since = new Date(Date.now() - TWENTY_FOUR_HOURS_MS);
        const logs = await this.prisma.pm25ReadingLog.findMany({
            where: { monitorId: updated.id, checkedAt: { gte: since } },
            select: { monitorId: true, pm25: true },
        });
        return this.toSummary(updated, this.aggregate24h(logs).get(updated.id));
    }

    private async sendDiscordAlert(
        monitor: Pm25Monitor,
        payload: {
            kind: 'ALERT' | 'RECOVERED' | 'TEST';
            pm25: number;
            pm10: number | null;
            aqi: number | null;
            source: string;
            stationName: string | null;
            forecast: Pm25ForecastPoint[];
        },
    ): Promise<boolean> {
        if (!this.discord.ready) return false;
        try {
            const channel = await this.discord.fetchGuildChannel(monitor.guildId, monitor.channelId);
            if (!channel?.isSendable()) return false;

            const level = pm25LevelInfo(payload.pm25);
            const title =
                payload.kind === 'ALERT'
                    ? `${level.emoji} แจ้งเตือนฝุ่น PM2.5 เกินเกณฑ์ · ${monitor.name}`
                    : payload.kind === 'RECOVERED'
                      ? `✅ ค่าฝุ่น PM2.5 กลับสู่เกณฑ์ปกติ · ${monitor.name}`
                      : `🧪 ทดสอบแจ้งเตือน PM2.5 · ${monitor.name}`;

            const embed = new EmbedBuilder()
                .setColor(payload.kind === 'RECOVERED' ? 0x22c55e : level.colorInt)
                .setTitle(truncate(title, 256))
                .setDescription(level.adviceTh)
                .addFields(
                    { name: 'ค่า PM2.5 ตอนนี้', value: `**${roundPm25(payload.pm25)} µg/m³** (${level.labelTh})`, inline: true },
                    { name: 'เกณฑ์แจ้งเตือน', value: `≥ ${roundPm25(monitor.threshold)} µg/m³`, inline: true },
                    { name: 'แหล่งข้อมูล', value: payload.source === 'air4thai' ? 'สถานีจริง Air4Thai' : 'Open-Meteo Model', inline: true },
                )
                .setFooter({ text: truncate(payload.stationName ? `สถานี: ${payload.stationName}` : `พิกัด ${monitor.lat}, ${monitor.lon}`, 2048) })
                .setTimestamp();

            if (payload.pm10 !== null || payload.aqi !== null) {
                embed.addFields(
                    ...(payload.pm10 !== null ? [{ name: 'PM10', value: `${roundPm25(payload.pm10)} µg/m³`, inline: true }] : []),
                    ...(payload.aqi !== null ? [{ name: 'AQI', value: String(payload.aqi), inline: true }] : []),
                );
            }

            const files: AttachmentBuilder[] = [];
            if (payload.forecast.length >= 2) {
                const png = await renderPm25ForecastChartAsync({
                    locationName: monitor.name,
                    stationName: payload.stationName,
                    currentPm25: payload.pm25,
                    threshold: monitor.threshold,
                    points: payload.forecast,
                });
                files.push(new AttachmentBuilder(png, { name: 'pm25-forecast.png' }));
                embed.setImage('attachment://pm25-forecast.png');
            }

            const shouldPingRole = payload.kind === 'ALERT' && Boolean(monitor.mentionRoleId);
            const content = shouldPingRole ? `<@&${monitor.mentionRoleId}>` : undefined;

            await channel.send({
                content,
                embeds: [embed],
                files,
                allowedMentions: shouldPingRole && monitor.mentionRoleId ? { roles: [monitor.mentionRoleId] } : { parse: [] },
            });
            return true;
        } catch (err) {
            this.logger.warn(`ส่งแจ้งเตือน PM2.5 เข้าห้อง ${monitor.channelId} ไม่สำเร็จ: ${err instanceof Error ? err.message : String(err)}`);
            return false;
        }
    }

    private async dispatchOutgoingWebhook(
        monitor: Pm25Monitor,
        payload: {
            event: 'pm25.alert' | 'pm25.recovered' | 'pm25.test';
            pm25: number;
            pm10: number | null;
            aqi: number | null;
            source: string;
            stationName: string | null;
        },
    ): Promise<boolean> {
        if (!monitor.webhookUrl) return false;
        try {
            const safeUrl = await assertSafeExternalUrl(monitor.webhookUrl, this.lookupImpl);
            const level = pm25LevelInfo(payload.pm25);
            const body = {
                event: payload.event,
                timestamp: new Date().toISOString(),
                guildId: monitor.guildId,
                monitor: {
                    id: monitor.id,
                    name: monitor.name,
                    lat: monitor.lat,
                    lon: monitor.lon,
                    threshold: monitor.threshold,
                },
                reading: {
                    pm25: roundPm25(payload.pm25),
                    pm10: payload.pm10 !== null ? roundPm25(payload.pm10) : null,
                    aqi: payload.aqi,
                    source: payload.source,
                    stationName: payload.stationName,
                    level: level.key,
                    levelLabelTh: level.labelTh,
                    adviceTh: level.adviceTh,
                },
            };

            const res = await this.fetchImpl(safeUrl.toString(), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
                body: JSON.stringify(body),
                redirect: 'manual',
                signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
            });
            await res.body?.cancel().catch(() => undefined);
            return res.ok;
        } catch (err) {
            this.logger.warn(`ส่ง Outgoing Webhook ของ PM2.5 #${monitor.id} ไม่สำเร็จ: ${err instanceof Error ? err.message : String(err)}`);
            return false;
        }
    }

    // ==========================================
    // 💬 /pm25 SLASH COMMAND & PERSONAL DM SUBSCRIPTIONS
    // ==========================================
    async buildCommandReport(guildId: string | null, query: string | null, userId: string): Promise<Pm25CommandReplyPayload | null> {
        let locationName = BANGKOK_FALLBACK.name;
        let lat = BANGKOK_FALLBACK.lat;
        let lon = BANGKOK_FALLBACK.lon;
        let stationId: string | null = null;
        let threshold = 37.5;

        if (query && query.trim()) {
            const matches = await this.searchLocations(query.trim());
            const best = matches[0];
            if (!best) return null;
            locationName = best.name;
            lat = best.lat;
            lon = best.lon;
            stationId = best.stationId;
        } else if (guildId) {
            const firstMonitor = await this.prisma.pm25Monitor.findFirst({
                where: { guildId, enabled: true },
                orderBy: { id: 'asc' },
            });
            if (firstMonitor) {
                locationName = firstMonitor.name;
                lat = firstMonitor.lat;
                lon = firstMonitor.lon;
                stationId = firstMonitor.stationId;
                threshold = firstMonitor.threshold;
            }
        }

        const [reading, nearby, existingSub] = await Promise.all([
            this.resolveReading({ lat, lon, stationId, source: 'auto', includeForecast: true }),
            this.air4thai.findNearest(lat, lon, 60, 3),
            guildId
                ? this.findMatchingSubscription({ guildId, userId, locationName, stationId, lat, lon, enabledOnly: true })
                : Promise.resolve(null),
        ]);

        if (!reading) return null;

        const level = pm25LevelInfo(reading.pm25);
        const embed = new EmbedBuilder()
            .setColor(level.colorInt)
            .setTitle(truncate(`${level.emoji} รายงานฝุ่น PM2.5 · ${locationName}`, 256))
            .setDescription(`**${level.labelTh}** — ${level.adviceTh}`)
            .addFields(
                { name: 'PM2.5 ตอนนี้', value: `**${roundPm25(reading.pm25)} µg/m³**`, inline: true },
                { name: 'PM10', value: reading.pm10 !== null ? `${roundPm25(reading.pm10)} µg/m³` : '—', inline: true },
                { name: 'AQI', value: reading.aqi !== null ? String(reading.aqi) : '—', inline: true },
            )
            .setFooter({
                text: truncate(
                    reading.source === 'air4thai'
                        ? `ข้อมูลสถานีจริง Air4Thai: ${reading.stationName ?? '-'}${reading.distanceKm !== null ? ` (ห่าง ${reading.distanceKm} กม.)` : ''} · พยากรณ์โดย Open-Meteo`
                        : 'ข้อมูลและพยากรณ์โดย Open-Meteo Air Quality',
                    2048,
                ),
            })
            .setTimestamp();

        if (nearby.length > 1) {
            const lines = nearby
                .map((s) => `${pm25LevelInfo(s.pm25).emoji} **${s.nameTh}** — ${s.pm25 !== null ? `${s.pm25} µg/m³` : '—'} (${s.distanceKm ?? 0} กม.)`)
                .join('\n');
            embed.addFields({ name: 'สถานีตรวจวัดใกล้เคียง (Air4Thai)', value: truncate(lines, 1024) });
        }

        const files: AttachmentBuilder[] = [];
        if (reading.forecast24h.length >= 2) {
            const png = await renderPm25ForecastChartAsync({
                locationName,
                stationName: reading.stationName,
                currentPm25: reading.pm25,
                threshold,
                points: reading.forecast24h,
            });
            files.push(new AttachmentBuilder(png, { name: 'pm25-forecast.png' }));
            embed.setImage('attachment://pm25-forecast.png');
        }

        const components: ActionRowBuilder<ButtonBuilder>[] = [];
        if (guildId) {
            const btn = new ButtonBuilder()
                .setCustomId(buildPm25SubCustomId(lat, lon, reading.stationId ?? stationId, threshold))
                .setLabel(existingSub ? 'ยกเลิกแจ้งเตือนทาง DM' : `แจ้งเตือนฉันทาง DM (≥ ${roundPm25(threshold)} µg/m³)`)
                .setEmoji(existingSub ? '🔕' : '🔔')
                .setStyle(existingSub ? ButtonStyle.Secondary : ButtonStyle.Primary);
            components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(btn));
        }

        return { embeds: [embed], files, components };
    }

    private findMatchingSubscription(params: {
        guildId: string;
        userId: string;
        locationName: string;
        stationId: string | null;
        lat: number;
        lon: number;
        enabledOnly?: boolean;
    }): Promise<Pm25UserSubscription | null> {
        const matchers: Array<Record<string, unknown>> = [{ locationName: params.locationName.slice(0, PM25_LIMITS.maxNameLength) }];
        if (params.stationId) {
            matchers.unshift({ stationId: params.stationId });
        } else {
            matchers.push({
                lat: { gte: params.lat - 0.005, lte: params.lat + 0.005 },
                lon: { gte: params.lon - 0.005, lte: params.lon + 0.005 },
            });
        }
        return this.prisma.pm25UserSubscription.findFirst({
            where: {
                guildId: params.guildId,
                userId: params.userId,
                ...(params.enabledOnly ? { enabled: true } : {}),
                OR: matchers,
            },
        });
    }

    async toggleUserSubscription(params: {
        guildId: string;
        userId: string;
        locationName: string;
        stationId: string | null;
        lat: number;
        lon: number;
        threshold: number;
    }): Promise<{ subscribed: boolean; locationName: string; threshold: number }> {
        const existing = await this.findMatchingSubscription(params);

        if (existing && existing.enabled) {
            await this.prisma.pm25UserSubscription.delete({ where: { id: existing.id } });
            return { subscribed: false, locationName: existing.locationName, threshold: existing.threshold };
        }

        const count = await this.prisma.pm25UserSubscription.count({ where: { guildId: params.guildId, userId: params.userId, enabled: true } });
        if (count >= 5) {
            throw badRequest('ติดตามแจ้งเตือนส่วนตัวได้สูงสุด 5 พื้นที่ต่อคน');
        }

        const saved = await this.prisma.pm25UserSubscription.upsert({
            where: {
                guildId_userId_locationName: {
                    guildId: params.guildId,
                    userId: params.userId,
                    locationName: params.locationName.slice(0, PM25_LIMITS.maxNameLength),
                },
            },
            create: {
                guildId: params.guildId,
                userId: params.userId,
                locationName: params.locationName.slice(0, PM25_LIMITS.maxNameLength),
                stationId: params.stationId,
                lat: Math.round(params.lat * 1e4) / 1e4,
                lon: Math.round(params.lon * 1e4) / 1e4,
                threshold: roundPm25(params.threshold),
                enabled: true,
            },
            update: {
                stationId: params.stationId,
                lat: Math.round(params.lat * 1e4) / 1e4,
                lon: Math.round(params.lon * 1e4) / 1e4,
                threshold: roundPm25(params.threshold),
                enabled: true,
                lastAlertState: 'NORMAL',
            },
        });

        return { subscribed: true, locationName: saved.locationName, threshold: saved.threshold };
    }

    async evaluateUserSubscription(sub: Pm25UserSubscription): Promise<void> {
        const reading = await this.resolveReading({
            lat: sub.lat,
            lon: sub.lon,
            stationId: sub.stationId,
            source: 'auto',
            includeForecast: false,
        });
        if (!reading) return;

        const prevState = normalizeAlertState(sub.lastAlertState);
        const nextState = computeNextAlertState(prevState, reading.pm25, sub.threshold);
        if (nextState === prevState) return;

        const now = new Date();
        await this.prisma.pm25UserSubscription.update({
            where: { id: sub.id },
            data: { lastAlertState: nextState, lastAlertAt: now },
        });

        if (!this.discord.ready) return;
        try {
            const user = await this.discord.client.users.fetch(sub.userId);
            const level = pm25LevelInfo(reading.pm25);
            const embed = new EmbedBuilder()
                .setColor(nextState === 'ALERT' ? level.colorInt : 0x22c55e)
                .setTitle(
                    nextState === 'ALERT'
                        ? `${level.emoji} แจ้งเตือนฝุ่น PM2.5 ส่วนตัว · ${sub.locationName}`
                        : `✅ ค่าฝุ่น PM2.5 กลับมาปกติแล้ว · ${sub.locationName}`,
                )
                .setDescription(`ตอนนี้ **${roundPm25(reading.pm25)} µg/m³** (${level.labelTh})\n${level.adviceTh}`)
                .setFooter({ text: reading.stationName ? `สถานี: ${reading.stationName}` : 'Bot_NotStack PM2.5 Monitor' })
                .setTimestamp();
            await user.send({ embeds: [embed] });
        } catch (err) {
            const discordCode = typeof (err as { code?: unknown })?.code === 'number' ? (err as { code: number }).code : null;
            if (discordCode !== null && DISCORD_DM_PERMANENT_ERROR_CODES.has(discordCode)) {
                await this.prisma.pm25UserSubscription
                    .update({ where: { id: sub.id }, data: { enabled: false } })
                    .catch(() => undefined);
                this.logger.warn(`ปิด DM subscription #${sub.id} อัตโนมัติเนื่องจากส่ง DM ถึง ${sub.userId} ไม่ได้ (Discord code ${discordCode})`);
                return;
            }
            this.logger.warn(`ส่ง DM แจ้งเตือน PM2.5 ให้ ${sub.userId} ไม่สำเร็จ: ${err instanceof Error ? err.message : String(err)}`);
        }
    }

    async pruneOldLogs(): Promise<number> {
        const cutoff = new Date(Date.now() - PM25_LIMITS.retentionHours * 60 * 60 * 1000);
        const res = await this.prisma.pm25ReadingLog.deleteMany({ where: { checkedAt: { lt: cutoff } } });
        return res.count;
    }
}
