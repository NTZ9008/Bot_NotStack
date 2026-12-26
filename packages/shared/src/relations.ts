import { z } from 'zod';
import type { ActivityPage } from './admin';

// ==========================================
// 🕵️ RELATION BOARD — กระดานความสัมพันธ์ของสมาชิก คำนวณจากตาราง activity_events ล้วนๆ
// voice = อยู่ห้องเสียงเดียวกัน, chat = ส่งข้อความต่อกันในห้องเดียวกัน, mod = แอดมินลงมือกับอีกคน
// ==========================================
export type RelationKind = 'voice' | 'chat' | 'mod';
export type RelationTier = 1 | 2 | 3 | 4;
export type RelationPersonStatus = 'member' | 'left' | 'kicked' | 'banned';

export interface RelationCounts {
    voiceMinutes: number;
    chatExchanges: number;
    modActions: number;
}

// ส่งข้อความต่อกันภายในเวลานี้ถึงจะนับว่า "คุยกัน"
export const RELATION_CHAT_WINDOW_MINUTES = 3;

// 1 นาทีในห้องเสียง = 1 คะแนน
const RELATION_WEIGHT = { voice: 1, chat: 2, mod: 15 } as const;
// คะแนนขั้นต่ำของเส้นระดับ 2 / 3 / 4 (ต่ำกว่านี้เป็นเส้นด้ายธรรมดา ไม่มีสี)
export const RELATION_TIER_SCORES = [30, 120, 480] as const;

const parts = ({ voiceMinutes, chatExchanges, modActions }: RelationCounts) =>
    [
        ['voice', voiceMinutes * RELATION_WEIGHT.voice],
        ['chat', chatExchanges * RELATION_WEIGHT.chat],
        ['mod', modActions * RELATION_WEIGHT.mod],
    ] as const;

// ความสนิทนับเฉพาะห้องเสียงกับแชท — แอดมินลงมือไม่ใช่ความสนิท
export function relationScore({ voiceMinutes, chatExchanges }: Pick<RelationCounts, 'voiceMinutes' | 'chatExchanges'>): number {
    return voiceMinutes * RELATION_WEIGHT.voice + chatExchanges * RELATION_WEIGHT.chat;
}

// ความสัมพันธ์แบบไหนให้คะแนนมากสุด — เท่ากันให้ลำดับ voice ก่อน chat ก่อน mod
export function relationKind(counts: RelationCounts): RelationKind {
    return parts(counts).reduce((best, part) => (part[1] > best[1] ? part : best))[0];
}

// คะแนนของประเภทที่เด่นที่สุด ใช้กำหนดความสดของสีเส้น
export function relationKindScore(counts: RelationCounts): number {
    return Math.max(...parts(counts).map(([, value]) => value));
}

// เกณฑ์คิดต่อ 30 วันของข้อมูลจริง ช่วงที่สั้นกว่านั้นไม่ลดเกณฑ์ลง
export function relationTier(score: number, days: number): RelationTier {
    const scale = Math.max(1, days / 30);
    return (1 + RELATION_TIER_SCORES.filter((min) => score >= min * scale).length) as RelationTier;
}

export const RELATION_KIND_LABELS: Record<RelationKind, string> = {
    voice: 'อยู่ห้องเสียงด้วยกัน',
    chat: 'คุยกันในแชท',
    mod: 'แอดมินลงมือ',
};

export const RELATION_STATUS_LABELS: Record<Exclude<RelationPersonStatus, 'member'>, string> = {
    left: 'ออกจากเซิร์ฟเวอร์',
    kicked: 'ถูกเตะ',
    banned: 'ถูกแบน',
};

export const relationBoardQuerySchema = z.object({
    days: z.coerce.number().int().min(1).max(365).catch(30),
    includeBots: z
        .unknown()
        .transform((value) => value === 'true')
        .optional(),
});
export type RelationBoardQuery = z.output<typeof relationBoardQuerySchema>;

// จำนวนเส้นสูงสุดบนกระดาน เก็บเส้นที่คะแนนมากที่สุดไว้
export const RELATION_BOARD_MAX_LINKS = 500;

export const RELATION_PRESENCE_MAX_IDS = 200;

export const relationPresenceQuerySchema = z.object({
    ids: z
        .unknown()
        .optional()
        .transform((value) =>
            typeof value === 'string'
                ? value
                      .split(',')
                      .filter((id) => /^\d{5,25}$/.test(id))
                      .slice(0, RELATION_PRESENCE_MAX_IDS)
                : [],
        ),
});

// จำนวนรายการล่าสุดที่ส่งในรายละเอียดของคู่ ทั้งลำดับเหตุการณ์และแอดมินลงมือ
export const RELATION_LINK_MAX_ITEMS = 300;

export const relationHistoryQuerySchema = z.object({
    cursor: z.coerce.number().int().positive().optional().catch(undefined),
});

export type RelationPresenceStatus = 'online' | 'idle' | 'dnd' | 'offline';
export type RelationActivityKind = 'playing' | 'streaming' | 'listening' | 'watching' | 'competing';

export interface RelationPresence {
    status: RelationPresenceStatus;
    activity: { kind: RelationActivityKind; name: string; detail: string | null } | null;
    // ข้อความสถานะที่สมาชิกตั้งเองใน Discord
    customStatus: string | null;
}

export interface RelationPresenceResponse {
    // false = ไม่ได้เปิด Presence Intent ของบอท จึงไม่มีข้อมูลสถานะ
    available: boolean;
    presences: Record<string, RelationPresence>;
}

export const RELATION_STATUS_TEXT: Record<RelationPresenceStatus, string> = {
    online: 'ออนไลน์',
    idle: 'ไม่อยู่',
    dnd: 'ห้ามรบกวน',
    offline: 'ออฟไลน์',
};

export const RELATION_ACTIVITY_LABELS: Record<RelationActivityKind, string> = {
    playing: 'กำลังเล่น',
    streaming: 'กำลังสตรีม',
    listening: 'กำลังฟัง',
    watching: 'กำลังดู',
    competing: 'กำลังแข่ง',
};

// ข้อความสั้นบนการ์ด — สิ่งที่ทำอยู่สำคัญกว่าข้อความสถานะ
export function relationPresenceLine(presence: RelationPresence | null | undefined): string {
    if (presence?.activity) return `${RELATION_ACTIVITY_LABELS[presence.activity.kind]} ${presence.activity.name}`;
    return presence?.customStatus ?? '';
}

export interface RelationRole {
    id: string;
    name: string;
    color: string | null;
}

export interface RelationPerson {
    userId: string;
    name: string;
    avatarUrl: string | null;
    isBot: boolean;
    // role ปัจจุบัน เรียงจากสูงสุดลงมาตามลำดับใน Discord (คนที่ออกไปแล้วไม่มี)
    roleIds: string[];
    status: RelationPersonStatus;
    leftAt: string | null;
    events: number;
    // เวลารวมในห้องเสียงทุกห้องในช่วงที่เลือก (นับคนเดียวก็รวมด้วย)
    voiceMinutes: number;
    lastSeen: string | null;
}

export interface RelationLink extends RelationCounts {
    id: string;
    a: string;
    b: string;
    score: number;
    kind: RelationKind;
    tier: RelationTier;
}

export interface RelationModPair {
    actorId: string;
    targetId: string;
    total: number;
}

export interface RelationBoard {
    from: string;
    to: string;
    // จำนวนวันที่มีข้อมูลจริง ไม่เกินช่วงที่ขอ
    days: number;
    // เรียงจากมากไปน้อย
    mods: RelationModPair[];
    people: RelationPerson[];
    links: RelationLink[];
    // role ของคนบนกระดาน เรียงจากสูงสุดลงมา
    roles: RelationRole[];
    // จำนวนคนที่ไม่ได้ขึ้นกระดาน (เกินจำนวนสูงสุด เลือกคนที่มีความสัมพันธ์มากสุดก่อน)
    hiddenPeople: number;
}

export interface RelationModItem {
    at: string;
    label: string;
    actorId: string;
    actorName: string | null;
    targetName: string | null;
    summary: string | null;
}

export type RelationTimelineItem =
    | { type: 'voice'; at: string; endAt: string; minutes: number; channelName: string | null }
    | { type: 'chat'; at: string; exchanges: number; channelName: string | null }
    | ({ type: 'mod' } & RelationModItem);

export interface RelationLinkDetail extends RelationCounts {
    a: string;
    b: string;
    days: number;
    score: number;
    kind: RelationKind;
    tier: RelationTier;
    timeline: RelationTimelineItem[];
    // ข้อมูลกราฟนับครบทุกรายการ ไม่ถูกตัดตาม timeline — วันเป็นเวลาไทย เรียงเก่าไปใหม่
    perDay: { date: string; voiceMinutes: number; chatExchanges: number }[];
    // นาทีในห้องเสียง แถวคือจันทร์–อาทิตย์ คอลัมน์คือเช้า บ่าย ค่ำ ดึก
    perSlot: number[][];
    channels: { name: string | null; voiceMinutes: number }[];
    mods: RelationModItem[];
    // ตัดรายการเก่าออกจาก timeline หรือไม่ (ตัวเลขสรุปยังนับครบ)
    truncated: boolean;
}

export type RelationHistoryPage = ActivityPage;
