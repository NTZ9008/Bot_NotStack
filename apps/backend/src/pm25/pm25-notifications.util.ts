import { PM25_LIMITS, pm25LevelInfo, roundPm25, type Pm25AlertState, type Pm25ForecastPoint } from '@notstack/shared';
import { AttachmentBuilder, EmbedBuilder } from 'discord.js';
import type { Pm25Monitor } from '../generated/prisma/client';
import { renderPm25ForecastChartAsync } from './report/pm25-chart.renderer';

export const PM25_WEBHOOK_TIMEOUT_MS = 8_000;
export const PM25_WEBHOOK_USER_AGENT = 'Bot_NotStack/5.0 (PM2.5 Webhook)';

export const truncateText = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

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

export interface Pm25AlertDiscordInput {
    kind: 'ALERT' | 'RECOVERED' | 'TEST';
    pm25: number;
    pm10: number | null;
    aqi: number | null;
    source: string;
    stationName: string | null;
    forecast: Pm25ForecastPoint[];
}

export async function buildPm25AlertMessage(monitor: Pm25Monitor, payload: Pm25AlertDiscordInput) {
    const level = pm25LevelInfo(payload.pm25);
    const title =
        payload.kind === 'ALERT'
            ? `${level.emoji} แจ้งเตือนฝุ่น PM2.5 เกินเกณฑ์ · ${monitor.name}`
            : payload.kind === 'RECOVERED'
              ? `✅ ค่าฝุ่น PM2.5 กลับสู่เกณฑ์ปกติ · ${monitor.name}`
              : `🧪 ทดสอบแจ้งเตือน PM2.5 · ${monitor.name}`;

    const embed = new EmbedBuilder()
        .setColor(payload.kind === 'RECOVERED' ? 0x22c55e : level.colorInt)
        .setTitle(truncateText(title, 256))
        .setDescription(level.adviceTh)
        .addFields(
            { name: 'ค่า PM2.5 ตอนนี้', value: `**${roundPm25(payload.pm25)} µg/m³** (${level.labelTh})`, inline: true },
            { name: 'เกณฑ์แจ้งเตือน', value: `≥ ${roundPm25(monitor.threshold)} µg/m³`, inline: true },
            { name: 'แหล่งข้อมูล', value: payload.source === 'air4thai' ? 'สถานีจริง Air4Thai' : 'Open-Meteo Model', inline: true },
        )
        .setFooter({ text: truncateText(payload.stationName ? `สถานี: ${payload.stationName}` : `พิกัด ${monitor.lat}, ${monitor.lon}`, 2048) })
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

    return {
        content,
        embeds: [embed],
        files,
        allowedMentions: shouldPingRole && monitor.mentionRoleId ? { roles: [monitor.mentionRoleId] } : { parse: [] as [] },
    };
}

export interface Pm25WebhookPayloadInput {
    event: 'pm25.alert' | 'pm25.recovered' | 'pm25.test';
    pm25: number;
    pm10: number | null;
    aqi: number | null;
    source: string;
    stationName: string | null;
}

export function buildPm25WebhookBody(monitor: Pm25Monitor, payload: Pm25WebhookPayloadInput) {
    const level = pm25LevelInfo(payload.pm25);
    return {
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
}
