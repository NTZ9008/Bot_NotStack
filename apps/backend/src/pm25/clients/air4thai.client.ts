import { X509Certificate } from 'node:crypto';
import https from 'node:https';
import tls from 'node:tls';
import { Injectable, Logger } from '@nestjs/common';
import { pm25LevelInfo, roundPm25, type Pm25StationInfo, type Pm25ThailandSnapshot } from '@notstack/shared';

const AIR4THAI_URL = 'https://air4thai.pcd.go.th/services/getNewAQI_JSON.php';
// Air4Thai ส่ง leaf cert ของ Let's Encrypt YR1 มาไม่ครบ chain — เสริม intermediate PEM ผ่าน HTTPS พร้อมตรวจ chain ไปถึง trusted root certificates ของระบบ
const LETSENCRYPT_GEN_Y_PEM_URLS = ['https://letsencrypt.org/certs/gen-y/int-yr1.pem', 'https://letsencrypt.org/certs/gen-y/root-yr-by-x1.pem'] as const;
const TIMEOUT_MS = 10_000;
const CACHE_MS = 10 * 60 * 1000;
const FAILURE_BACKOFF_MS = 30 * 1000;
const MAX_PEM_BYTES = 16 * 1024;
const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
const OVER_STANDARD_THRESHOLD = 37.5;
const USER_AGENT = 'Bot_NotStack/5.0 (PM2.5 Air Quality Monitor)';

let cachedSystemRoots: X509Certificate[] | null = null;
function getSystemRootCerts(): X509Certificate[] {
    if (cachedSystemRoots) return cachedSystemRoots;
    const certs: X509Certificate[] = [];
    for (const pem of tls.rootCertificates) {
        try {
            certs.push(new X509Certificate(pem));
        } catch {
            // Skip unparseable root entries
        }
    }
    cachedSystemRoots = certs;
    return certs;
}

/**
 * Verify that downloaded intermediate PEMs cryptographically chain up to Node's built-in trusted root store.
 * Prevents trusting an arbitrary CA even if a remote cert endpoint were tampered with.
 */
export function filterTrustedIntermediatePems(pems: string[], trustedRoots: readonly X509Certificate[] = getSystemRootCerts()): string[] {
    const parsed: Array<{ pem: string; cert: X509Certificate }> = [];
    const now = Date.now();
    for (const pem of pems) {
        if (pem.length > MAX_PEM_BYTES) continue;
        try {
            const cert = new X509Certificate(pem);
            if (!cert.ca) continue;
            const notBefore = Date.parse(cert.validFrom);
            const notAfter = Date.parse(cert.validTo);
            if (Number.isFinite(notBefore) && now < notBefore) continue;
            if (Number.isFinite(notAfter) && now > notAfter) continue;
            parsed.push({ pem, cert });
        } catch {
            // Reject invalid X.509 certificates
        }
    }

    const trusted: X509Certificate[] = [...trustedRoots];
    const verified: string[] = [];
    const remaining = new Set(parsed);

    // Iteratively accept certificates directly issued & signed by an already-trusted cert
    let progress = true;
    while (progress && remaining.size > 0) {
        progress = false;
        for (const item of [...remaining]) {
            const issuedByTrusted = trusted.some((parent) => {
                try {
                    return item.cert.checkIssued(parent) && item.cert.verify(parent.publicKey);
                } catch {
                    return false;
                }
            });
            if (issuedByTrusted) {
                verified.push(item.pem);
                trusted.push(item.cert);
                remaining.delete(item);
                progress = true;
            }
        }
    }
    return verified;
}

interface Air4ThaiParam {
    value?: string | number | null;
    aqi?: string | number | null;
}

interface Air4ThaiRawStation {
    stationID?: string;
    nameTH?: string;
    nameEN?: string;
    areaTH?: string;
    areaEN?: string;
    lat?: string | number;
    long?: string | number;
    AQILast?: {
        date?: string;
        time?: string;
        PM25?: Air4ThaiParam;
        PM10?: Air4ThaiParam;
        O3?: Air4ThaiParam;
        CO?: Air4ThaiParam;
        NO2?: Air4ThaiParam;
        SO2?: Air4ThaiParam;
        AQI?: { aqi?: string | number | null };
    };
}

interface Air4ThaiPayload {
    stations?: Air4ThaiRawStation[];
}

function parseMetric(raw: string | number | null | undefined): number | null {
    if (raw === null || raw === undefined) return null;
    const s = String(raw).trim();
    if (!s || s === '-' || s.toUpperCase() === 'N/A') return null;
    const n = Number(s);
    if (!Number.isFinite(n) || n < 0) return null;
    return roundPm25(n);
}

function parseIntMetric(raw: string | number | null | undefined): number | null {
    const n = parseMetric(raw);
    return n === null ? null : Math.round(n);
}

function parseUpdatedAt(date?: string, time?: string): string | null {
    if (!date || !time) return null;
    const cleanDate = date.trim();
    const cleanTime = time.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate) || !/^\d{2}:\d{2}(:\d{2})?$/.test(cleanTime)) return null;
    const t = cleanTime.length === 5 ? `${cleanTime}:00` : cleanTime;
    const parsed = new Date(`${cleanDate}T${t}+07:00`);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function normalizeStation(raw: Air4ThaiRawStation): Pm25StationInfo | null {
    const stationId = String(raw.stationID ?? '').trim();
    const lat = Number(raw.lat);
    const lon = Number(raw.long);
    if (!stationId || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    if (lat === 0 && lon === 0) return null;

    const last = raw.AQILast;
    const pm25 = parseMetric(last?.PM25?.value);
    const pm10 = parseMetric(last?.PM10?.value);
    const aqi = parseIntMetric(last?.AQI?.aqi ?? last?.PM25?.aqi);

    return {
        stationId,
        nameTh: String(raw.nameTH ?? '').trim() || stationId,
        nameEn: String(raw.nameEN ?? '').trim() || stationId,
        areaTh: String(raw.areaTH ?? '').trim(),
        areaEn: String(raw.areaEN ?? '').trim(),
        lat: Math.round(lat * 1e4) / 1e4,
        lon: Math.round(lon * 1e4) / 1e4,
        pm25,
        pm10,
        aqi,
        o3: parseMetric(last?.O3?.value),
        co: parseMetric(last?.CO?.value),
        no2: parseMetric(last?.NO2?.value),
        so2: parseMetric(last?.SO2?.value),
        updatedAt: parseUpdatedAt(last?.date, last?.time),
        level: pm25 !== null ? pm25LevelInfo(pm25).key : null,
    };
}

// ==========================================
// 🛰️ AIR4THAI CLIENT — ดึงข้อมูลสถานีตรวจวัดคุณภาพอากาศจริงของกรมควบคุมมลพิษทั่วไทย (ฟรี ไม่ต้องใช้ API Key)
// แคชไว้ 10 นาที และถ้าเซิร์ฟเวอร์ Air4Thai ช้า/ล่ม จะคืนข้อมูลแคชล่าสุด (stale-while-error) ไม่ให้ระบบค้าง
// ==========================================
@Injectable()
export class Air4ThaiClient {
    private readonly logger = new Logger('PM25:Air4Thai');
    fetchImpl: typeof fetch = (...args) => fetch(...args);

    private cached: { fetchedAt: number; updatedAt: string | null; stations: Pm25StationInfo[] } | null = null;
    private inflight: Promise<{ updatedAt: string | null; stations: Pm25StationInfo[] }> | null = null;
    private lastFailureAt = 0;
    private extraCaPems: string[] | null = null;
    private extraCaInflight: Promise<string[]> | null = null;
    private extraCaAgent: https.Agent | null = null;
    verifyExtraCaPems: (pems: string[]) => string[] = (pems) => filterTrustedIntermediatePems(pems);

    clearCache(): void {
        this.cached = null;
        this.inflight = null;
        this.lastFailureAt = 0;
    }

    private async loadExtraCaPems(): Promise<string[]> {
        if (this.extraCaPems) return this.extraCaPems;
        if (this.extraCaInflight) return this.extraCaInflight;

        const job = (async () => {
            const rawPems: string[] = [];
            for (const url of LETSENCRYPT_GEN_Y_PEM_URLS) {
                const res = await this.fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(5_000) });
                if (!res.ok) continue;
                const pem = (await res.text()).trim();
                if (pem.length <= MAX_PEM_BYTES && pem.includes('BEGIN CERTIFICATE')) rawPems.push(pem);
            }
            const verified = this.verifyExtraCaPems(rawPems);
            if (verified.length > 0) this.extraCaPems = verified;
            return verified;
        })();

        this.extraCaInflight = job;
        try {
            return await job;
        } finally {
            if (this.extraCaInflight === job) this.extraCaInflight = null;
        }
    }

    private getExtraCaAgent(extraCa: string[]): https.Agent {
        if (!this.extraCaAgent) {
            this.extraCaAgent = new https.Agent({
                ca: [...tls.rootCertificates, ...extraCa],
                keepAlive: true,
                maxSockets: 4,
            });
        }
        return this.extraCaAgent;
    }

    private fetchWithExtraCa(url: string, extraCa: string[]): Promise<Air4ThaiPayload> {
        const agent = this.getExtraCaAgent(extraCa);
        return new Promise((resolve, reject) => {
            const req = https.get(
                url,
                {
                    agent,
                    timeout: TIMEOUT_MS,
                    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
                },
                (res) => {
                    if ((res.statusCode ?? 0) < 200 || (res.statusCode ?? 0) >= 300) {
                        res.resume();
                        reject(new Error(`HTTP ${res.statusCode ?? 0}`));
                        return;
                    }
                    const chunks: Buffer[] = [];
                    let totalBytes = 0;
                    res.on('data', (chunk: Buffer) => {
                        totalBytes += chunk.length;
                        if (totalBytes > MAX_RESPONSE_BYTES) {
                            res.destroy(new Error(`Response exceeded ${MAX_RESPONSE_BYTES} bytes`));
                            return;
                        }
                        chunks.push(chunk);
                    });
                    res.on('error', reject);
                    res.on('end', () => {
                        try {
                            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Air4ThaiPayload);
                        } catch (parseErr) {
                            reject(parseErr);
                        }
                    });
                },
            );
            req.on('timeout', () => req.destroy(new Error('Request timed out')));
            req.on('error', reject);
        });
    }

    private async requestPayload(): Promise<Air4ThaiPayload> {
        try {
            const res = await this.fetchImpl(AIR4THAI_URL, {
                signal: AbortSignal.timeout(TIMEOUT_MS),
                headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return (await res.json()) as Air4ThaiPayload;
        } catch (err) {
            const code = (err as { cause?: { code?: string } })?.cause?.code;
            if (code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' || code === 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY') {
                const extraCa = await this.loadExtraCaPems();
                if (extraCa.length > 0) return this.fetchWithExtraCa(AIR4THAI_URL, extraCa);
            }
            throw err;
        }
    }

    async getAllStations(forceRefresh = false): Promise<{ updatedAt: string | null; stations: Pm25StationInfo[] }> {
        const now = Date.now();
        if (!forceRefresh && this.cached && now - this.cached.fetchedAt < CACHE_MS) {
            return { updatedAt: this.cached.updatedAt, stations: this.cached.stations };
        }
        if (!forceRefresh && this.cached && this.lastFailureAt > 0 && now - this.lastFailureAt < FAILURE_BACKOFF_MS) {
            return { updatedAt: this.cached.updatedAt, stations: this.cached.stations };
        }
        if (this.inflight) return this.inflight;

        const job = this.fetchFresh();
        this.inflight = job;
        try {
            return await job;
        } finally {
            if (this.inflight === job) this.inflight = null;
        }
    }

    private async fetchFresh(): Promise<{ updatedAt: string | null; stations: Pm25StationInfo[] }> {
        try {
            const body = await this.requestPayload();
            const rawList = Array.isArray(body?.stations) ? body.stations : [];
            const stations = rawList.map(normalizeStation).filter((s): s is Pm25StationInfo => s !== null);

            let latestUpdated: string | null = null;
            for (const s of stations) {
                if (s.updatedAt && (!latestUpdated || s.updatedAt > latestUpdated)) latestUpdated = s.updatedAt;
            }

            this.lastFailureAt = 0;
            this.cached = { fetchedAt: Date.now(), updatedAt: latestUpdated ?? new Date().toISOString(), stations };
            return { updatedAt: this.cached.updatedAt, stations };
        } catch (err) {
            this.lastFailureAt = Date.now();
            this.logger.warn(`ดึงข้อมูล Air4Thai ไม่สำเร็จ: ${err instanceof Error ? err.message : String(err)}`);
            if (this.cached) return { updatedAt: this.cached.updatedAt, stations: this.cached.stations };
            return { updatedAt: null, stations: [] };
        }
    }

    async findById(stationId: string): Promise<Pm25StationInfo | null> {
        const { stations } = await this.getAllStations();
        return stations.find((s) => s.stationId === stationId) ?? null;
    }

    async findNearest(lat: number, lon: number, maxDistanceKm = 60, limit = 5): Promise<Pm25StationInfo[]> {
        const { stations } = await this.getAllStations();
        return stations
            .filter((s) => s.pm25 !== null)
            .map((s) => ({ ...s, distanceKm: Math.round(haversineKm(lat, lon, s.lat, s.lon) * 10) / 10 }))
            .filter((s) => s.distanceKm <= maxDistanceKm)
            .sort((a, b) => a.distanceKm - b.distanceKm)
            .slice(0, limit);
    }

    async search(query: string, limit = 10): Promise<Pm25StationInfo[]> {
        const q = query.trim().toLowerCase();
        if (!q) return [];
        const { stations } = await this.getAllStations();
        return stations
            .filter(
                (s) =>
                    s.stationId.toLowerCase().includes(q) ||
                    s.nameTh.toLowerCase().includes(q) ||
                    s.nameEn.toLowerCase().includes(q) ||
                    s.areaTh.toLowerCase().includes(q) ||
                    s.areaEn.toLowerCase().includes(q),
            )
            .sort((a, b) => (b.pm25 ?? -1) - (a.pm25 ?? -1))
            .slice(0, limit);
    }

    async getThailandSnapshot(topN = 5): Promise<Pm25ThailandSnapshot> {
        const { updatedAt, stations } = await this.getAllStations();
        const active = stations.filter((s): s is Pm25StationInfo & { pm25: number } => s.pm25 !== null);
        if (active.length === 0) {
            return { updatedAt, stationCount: 0, avgPm25: null, overStandardCount: 0, topPolluted: [], topCleanest: [] };
        }
        const sortedDesc = [...active].sort((a, b) => b.pm25 - a.pm25);
        const sortedAsc = [...active].sort((a, b) => a.pm25 - b.pm25);
        const sum = active.reduce((acc, s) => acc + s.pm25, 0);
        const overStandardCount = active.filter((s) => s.pm25 > OVER_STANDARD_THRESHOLD).length;

        return {
            updatedAt,
            stationCount: active.length,
            avgPm25: roundPm25(sum / active.length),
            overStandardCount,
            topPolluted: sortedDesc.slice(0, topN),
            topCleanest: sortedAsc.slice(0, topN),
        };
    }
}
