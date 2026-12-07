import { Injectable, Logger } from '@nestjs/common';
import { roundPm25, type Pm25ForecastPoint, type Pm25LocationMatch } from '@notstack/shared';

const AIR_QUALITY_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const TIMEOUT_MS = 8_000;
const CACHE_MS = 10 * 60 * 1000;
const CACHE_SIZE = 32;

export interface OpenMeteoAirData {
    current: {
        pm25: number | null;
        pm10: number | null;
        usAqi: number | null;
        time: string | null;
    };
    forecast: Pm25ForecastPoint[];
}

interface RawAirQualityResponse {
    current?: {
        time?: string;
        pm2_5?: number | null;
        pm10?: number | null;
        us_aqi?: number | null;
    };
    hourly?: {
        time?: string[];
        pm2_5?: Array<number | null>;
        pm10?: Array<number | null>;
    };
}

interface RawGeocodingResponse {
    results?: Array<{
        name: string;
        admin1?: string;
        country?: string;
        country_code?: string;
        latitude: number;
        longitude: number;
    }>;
}

function toBangkokIso(localStr: string): string {
    // Open-Meteo ส่งเวลาท้องถิ่นในรูป "2026-12-06T17:00" เมื่อระบุ timezone=Asia/Bangkok
    if (/(?:[zZ]|[+-]\d{2}:\d{2})$/.test(localStr)) return localStr;
    return `${localStr.length === 16 ? `${localStr}:00` : localStr}+07:00`;
}

// ==========================================
// 🌍 OPEN-METEO AIR QUALITY & GEOCODING — ฟรี ไม่ต้องใช้ API Key
// - ใช้ดึงพยากรณ์ PM2.5 รายชั่วโมงล่วงหน้า 24-48 ชม. (เสริมข้อมูล Air4Thai ที่ไม่มีพยากรณ์)
// - ใช้เป็นแหล่งสำรองเมื่อจุดติดตามอยู่ไกลสถานี Air4Thai หรืออยู่นอกประเทศไทย
// - ใช้ค้นหาพิกัดสถานที่/เขต/จังหวัดภาษาไทยและอังกฤษ
// ==========================================
@Injectable()
export class OpenMeteoAirClient {
    private readonly logger = new Logger('PM25:OpenMeteo');
    fetchImpl: typeof fetch = (...args) => fetch(...args);

    private readonly cache = new Map<string, { at: number; data: OpenMeteoAirData }>();

    clearCache(): void {
        this.cache.clear();
    }

    async fetchAirQuality(lat: number, lon: number, forecastHours = 24): Promise<OpenMeteoAirData | null> {
        const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
        const hit = this.cache.get(key);
        if (hit && Date.now() - hit.at < CACHE_MS) {
            return { current: hit.data.current, forecast: hit.data.forecast.slice(0, forecastHours) };
        }

        const url = new URL(AIR_QUALITY_URL);
        url.searchParams.set('latitude', lat.toFixed(4));
        url.searchParams.set('longitude', lon.toFixed(4));
        url.searchParams.set('current', 'pm2_5,pm10,us_aqi');
        url.searchParams.set('hourly', 'pm2_5,pm10');
        url.searchParams.set('forecast_days', '2');
        url.searchParams.set('timezone', 'Asia/Bangkok');

        try {
            const res = await this.fetchImpl(url.toString(), {
                signal: AbortSignal.timeout(TIMEOUT_MS),
                headers: { Accept: 'application/json', 'User-Agent': 'Bot_NotStack/4.4' },
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const body = (await res.json()) as RawAirQualityResponse;

            const currentPm25 = typeof body.current?.pm2_5 === 'number' && Number.isFinite(body.current.pm2_5) ? roundPm25(body.current.pm2_5) : null;
            const currentPm10 = typeof body.current?.pm10 === 'number' && Number.isFinite(body.current.pm10) ? roundPm25(body.current.pm10) : null;
            const currentAqi = typeof body.current?.us_aqi === 'number' && Number.isFinite(body.current.us_aqi) ? Math.round(body.current.us_aqi) : null;
            const currentTime = body.current?.time ? toBangkokIso(body.current.time) : null;

            const nowMs = Date.now() - 30 * 60 * 1000;
            const times = body.hourly?.time ?? [];
            const pm25Arr = body.hourly?.pm2_5 ?? [];
            const pm10Arr = body.hourly?.pm10 ?? [];
            const forecast: Pm25ForecastPoint[] = [];

            for (let i = 0; i < times.length; i++) {
                const rawPm25 = pm25Arr[i];
                if (typeof rawPm25 !== 'number' || !Number.isFinite(rawPm25)) continue;
                const iso = toBangkokIso(times[i]!);
                const ts = new Date(iso).getTime();
                if (Number.isNaN(ts) || ts < nowMs) continue;
                const rawPm10 = pm10Arr[i];
                forecast.push({
                    time: iso,
                    pm25: roundPm25(rawPm25),
                    pm10: typeof rawPm10 === 'number' && Number.isFinite(rawPm10) ? roundPm25(rawPm10) : null,
                });
            }

            const data: OpenMeteoAirData = {
                current: { pm25: currentPm25, pm10: currentPm10, usAqi: currentAqi, time: currentTime },
                forecast,
            };

            if (this.cache.size >= CACHE_SIZE) {
                const oldestKey = this.cache.keys().next().value;
                if (oldestKey) this.cache.delete(oldestKey);
            }
            this.cache.set(key, { at: Date.now(), data });

            return { current: data.current, forecast: data.forecast.slice(0, forecastHours) };
        } catch (err) {
            this.logger.warn(`ดึงข้อมูล Open-Meteo Air Quality ไม่สำเร็จ: ${err instanceof Error ? err.message : String(err)}`);
            return null;
        }
    }

    async searchPlaces(query: string, limit = 6): Promise<Pm25LocationMatch[]> {
        const q = query.trim();
        if (q.length < 2) return [];

        const url = new URL(GEOCODING_URL);
        url.searchParams.set('name', q);
        url.searchParams.set('count', String(limit));
        url.searchParams.set('language', 'th');
        url.searchParams.set('format', 'json');

        try {
            const res = await this.fetchImpl(url.toString(), {
                signal: AbortSignal.timeout(TIMEOUT_MS),
                headers: { Accept: 'application/json', 'User-Agent': 'Bot_NotStack/4.4' },
            });
            if (!res.ok) return [];
            const body = (await res.json()) as RawGeocodingResponse;
            const results = Array.isArray(body.results) ? body.results : [];
            // จัดให้สถานที่ในประเทศไทยขึ้นมาก่อน
            return results
                .sort((a, b) => Number(b.country_code === 'TH') - Number(a.country_code === 'TH'))
                .map((r) => ({
                    kind: 'place' as const,
                    name: r.name,
                    subtitle: [r.admin1, r.country].filter(Boolean).join(', '),
                    stationId: null,
                    lat: Math.round(r.latitude * 1e4) / 1e4,
                    lon: Math.round(r.longitude * 1e4) / 1e4,
                    pm25: null,
                }));
        } catch (err) {
            this.logger.warn(`ค้นหาสถานที่ Open-Meteo ไม่สำเร็จ: ${err instanceof Error ? err.message : String(err)}`);
            return [];
        }
    }
}
