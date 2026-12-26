import type { RelationTier } from '@notstack/shared';
import type { BoardGroup, CircleLink } from './circles';

// วางแผนที่วงเพื่อนและวงแหวนรอบคนหนึ่ง แบบกำหนดผลได้ (ไม่พึ่ง React เพื่อให้ทดสอบได้)
export interface Point {
    x: number;
    y: number;
}

export interface MapGroup {
    id: string;
    shown: string[];
    more: number;
    chip: Point | null;
    outline: string;
    label: Point;
}

export const MAP_WIDTH = 800;
export const MAP_HEIGHT = 720;
const MAX_CIRCLES = 6;
const MAX_FACES = 28;
const MIN_SEATS = 3;
const SMALL_GROUP = 4; // ป้าย "+1" กินที่เท่าหน้าคน วงเล็กจึงแสดงครบไปเลย
const GOLDEN_ANGLE = 2.39996;
const STEP = 47;
const INSIDE_GAP = 92;
const BETWEEN_GAP = 158;

// แบ่งที่นั่ง: ทุกวงได้ขั้นต่ำก่อน แล้วเติมให้วงที่ยังมีคนที่ต้องเห็น ตามด้วยวงที่เหลือคนต่อที่นั่งมากสุด
function seats(sizes: readonly number[], required: readonly number[]): number[] {
    const show = sizes.map((size) => (size <= SMALL_GROUP ? size : MIN_SEATS));
    for (let left = MAX_FACES - show.reduce((sum, n) => sum + n, 0); left > 0; left--) {
        let pick = -1;
        let need = 0;
        sizes.forEach((size, i) => {
            const want = (size - show[i]!) / show[i]! + (required[i]! > show[i]! ? MAX_FACES * sizes.length + size : 0);
            if (size > show[i]! && want > need) {
                need = want;
                pick = i;
            }
        });
        if (pick < 0) break;
        show[pick]!++;
    }
    return show;
}

// กรอบนูนรอบจุด (monotone chain)
function hull(points: readonly Point[]): Point[] {
    const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
    if (sorted.length < 3) return sorted;
    const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const half = (list: readonly Point[]) => {
        const out: Point[] = [];
        for (const point of list) {
            while (out.length > 1 && cross(out[out.length - 2]!, out[out.length - 1]!, point) <= 0) out.pop();
            out.push(point);
        }
        out.pop();
        return out;
    };
    return [...half(sorted), ...half([...sorted].reverse())];
}

// ดันสองจุดออกจากกันเท่าๆ กันจนห่างอย่างน้อย need
function separate(a: Point, b: Point, need: number) {
    const dx = b.x - a.x || 0.1;
    const dy = b.y - a.y || 0.1;
    const distance = Math.hypot(dx, dy);
    if (distance >= need) return;
    const push = (need - distance) / distance / 2;
    a.x -= dx * push;
    a.y -= dy * push;
    b.x += dx * push;
    b.y += dy * push;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

// จุดที่ i จาก n แบบเกสรทานตะวัน
function spot(i: number, n: number): Point {
    const k = n < 6 ? i + 0.55 : i;
    const angle = i * GOLDEN_ANGLE + (n < 6 ? 0.5 : 0);
    return { x: STEP * 1.12 * Math.sqrt(k) * Math.cos(angle), y: STEP * Math.sqrt(k) * Math.sin(angle) };
}

// เลือกกลุ่มและคนที่ขึ้นแผนที่
function pickFaces(groups: readonly BoardGroup[], links: readonly CircleLink[], first: ReadonlySet<string>) {
    const home = new Map(groups.flatMap((group) => group.members.map((id) => [id, group.id] as const)));
    const inside = new Map<string, number>();
    for (const { a, b, score, tier } of links)
        if (tier > 1 && home.get(a) === home.get(b)) for (const id of [a, b]) inside.set(id, (inside.get(id) ?? 0) + score);

    const required = (group: BoardGroup) => group.members.filter((id) => first.has(id)).length;
    const picked = groups
        .filter((group) => group.kind !== 'loners' && group.members.length > 0)
        .sort((a, b) => Number(required(b) > 0) - Number(required(a) > 0) || b.members.length - a.members.length)
        .slice(0, MAX_CIRCLES);
    const small = home.size <= MAX_FACES;
    picked.push(...groups.filter((group) => group.kind === 'loners' && (small || required(group) > 0)));
    // เซิร์ฟเวอร์ใหญ่มีคนที่ยังไม่ผูกกับใครเยอะ ให้ที่นั่งเท่าคนที่ต้องเห็น ไม่แย่งที่ของวงเพื่อน
    const size = (group: BoardGroup) =>
        group.kind === 'loners' && !small ? Math.max(required(group), Math.min(group.members.length, SMALL_GROUP)) : group.members.length;

    const show = seats(picked.map(size), picked.map(required));
    return picked.map((group, i) => {
        const ranked = [...group.members].sort(
            (x, y) => Number(first.has(y)) - Number(first.has(x)) || (inside.get(y) ?? 0) - (inside.get(x) ?? 0) || (x < y ? -1 : 1),
        );
        const shown = ranked.slice(0, show[i]);
        return { id: group.id, shown, more: group.members.length - shown.length };
    });
}

export function layoutMap(groups: readonly BoardGroup[], links: readonly CircleLink[], first: ReadonlySet<string> = new Set()) {
    const blobs = pickFaces(groups, links, first)
        .map((face) => {
            const n = face.shown.length + (face.more ? 1 : 0);
            return { ...face, n, r: STEP * Math.sqrt(n < 6 ? n - 0.45 : n - 1) + 46, x: 0, y: 0, points: [] as Point[], chip: null as Point | null };
        })
        .sort((a, b) => b.r - a.r);

    // ดันวงที่ทับกันออกจากกัน
    blobs.forEach((blob, i) => {
        const d = i ? 90 + 70 * Math.sqrt(i) : 0;
        blob.x = MAP_WIDTH / 2 + d * 1.25 * Math.cos(i * GOLDEN_ANGLE + 2.6);
        blob.y = MAP_HEIGHT / 2 + d * Math.sin(i * GOLDEN_ANGLE + 2.6);
    });
    for (let step = 0; step < 700; step++) {
        for (const blob of blobs) {
            blob.x += (MAP_WIDTH / 2 - blob.x) * 0.006;
            blob.y += (MAP_HEIGHT / 2 - blob.y) * 0.01;
        }
        for (let i = 0; i < blobs.length; i++) for (let j = i + 1; j < blobs.length; j++) separate(blobs[i]!, blobs[j]!, blobs[i]!.r + blobs[j]!.r + 16);
        for (const blob of blobs) {
            blob.x = clamp(blob.x, blob.r - 6, MAP_WIDTH - blob.r + 6);
            blob.y = clamp(blob.y, blob.r + 14, MAP_HEIGHT - blob.r + 4);
        }
    }

    const at = new Map<string, Point>();
    for (const blob of blobs) {
        const place = (i: number) => {
            const offset = spot(i, blob.n);
            const point = { x: blob.x + offset.x, y: blob.y + offset.y };
            blob.points.push(point);
            return point;
        };
        blob.shown.forEach((id, i) => at.set(id, place(i)));
        if (blob.more) blob.chip = place(blob.n - 1);
    }

    // สลับที่ภายในวงให้คนที่สนิทกันอยู่ใกล้กัน
    const lines = links.filter((link) => link.tier > 1 && at.has(link.a) && at.has(link.b));
    const cost = () => lines.reduce((sum, { a, b, score }) => sum + Math.sqrt(score) * Math.hypot(at.get(a)!.x - at.get(b)!.x, at.get(a)!.y - at.get(b)!.y), 0);
    const swap = (a: string, b: string) => {
        const held = at.get(a)!;
        at.set(a, at.get(b)!);
        at.set(b, held);
    };
    let best = cost();
    for (let pass = 0; pass < 4; pass++) {
        for (const { shown } of blobs) {
            for (let i = 0; i < shown.length; i++) {
                for (let j = i + 1; j < shown.length; j++) {
                    swap(shown[i]!, shown[j]!);
                    const next = cost();
                    if (next < best) best = next;
                    else swap(shown[i]!, shown[j]!);
                }
            }
        }
    }

    // ดันรูปที่ใกล้กันเกินไปให้ห่างพอวางชื่อ และกันช่องว่างระหว่างวง
    const all = blobs.flatMap((blob) => blob.points.map((point) => ({ point, blob })));
    for (let step = 0; step < 500; step++) {
        for (const { points } of blobs) {
            const cx = mean(points.map((p) => p.x));
            const cy = mean(points.map((p) => p.y));
            for (const p of points) {
                p.x += (cx - p.x) * 0.03 + (MAP_WIDTH / 2 - cx) * 0.002;
                p.y += (cy - p.y) * 0.03 + (MAP_HEIGHT / 2 - cy) * 0.002;
            }
        }
        for (let i = 0; i < all.length; i++) {
            for (let j = i + 1; j < all.length; j++) separate(all[i]!.point, all[j]!.point, all[i]!.blob === all[j]!.blob ? INSIDE_GAP : BETWEEN_GAP);
        }
        for (const { point } of all) {
            point.x = clamp(point.x, 58, MAP_WIDTH - 58);
            point.y = clamp(point.y, 84, MAP_HEIGHT - 66);
        }
    }

    // ขยายให้เต็มกระดาน
    const xs = all.map(({ point }) => point.x);
    const ys = all.map(({ point }) => point.y);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    const width = Math.max(...xs) - left;
    const height = Math.max(...ys) - top;
    const k = Math.min(1.3, (MAP_WIDTH - 124) / width, (MAP_HEIGHT - 150) / height);
    for (const { point } of all) {
        point.x = (MAP_WIDTH - width * k) / 2 + (point.x - left) * k;
        point.y = 84 + (MAP_HEIGHT - 150 - height * k) / 2 + (point.y - top) * k;
    }

    const result: MapGroup[] = blobs.map(({ id, shown, more, chip, points }) => {
        const outline = `M${hull(points)
            .map((p) => `${Math.round(p.x)} ${Math.round(p.y)}`)
            .join('L')}Z`;
        const highest = Math.min(...points.map((p) => p.y));
        const crown = points.filter((p) => p.y < highest + 26);
        return { id, shown, more, chip, outline, label: { x: mean(crown.map((p) => p.x)), y: highest - 50 } };
    });
    return { groups: result, at };
}

export const RINGS = { wide: { 4: 132, 3: 228, 2: 306 }, compact: { 4: 66, 3: 117, 2: 158 } };
const RING_CAPS = { wide: { total: 12, inner: 7 }, compact: { total: 6, inner: 4 } };
const LABEL_GAPS = [20, 30, 40, 50]; // องศาที่ลองเว้นสองข้างของด้านบนไว้ให้ป้ายชื่อชั้น
const ROTATIONS = 48;

// กรอบของสิ่งที่วาดรอบจุดหนึ่ง: ครึ่งความกว้าง ขอบบน ขอบล่าง
type Box = readonly [half: number, top: number, bottom: number];

// ขนาดที่ person-view.tsx วาดจริง หน่วยเดียวกับ RINGS แก้ที่หนึ่งต้องแก้อีกที่
// ตัวหนังสือไม่ย่อตามพื้นที่วาด จึงคิดที่ขนาดเล็กสุดของแต่ละชุด: จอใหญ่ 640px จากเต็ม 720 จอแคบราว 350px จากเต็ม 376 (มือถือกว้าง 375)
export const RING_BOXES: Record<'wide' | 'compact', { person: Box[]; self: Box[]; label: Record<2 | 3 | 4, Box> }> = {
    wide: {
        person: [
            [27, -27, 27],
            [44, 31, 64],
        ],
        self: [
            [46, -46, 46],
            [44, 50, 67],
        ],
        label: { 4: [50, -12, 12], 3: [31, -12, 12], 2: [50, -12, 12] },
    },
    compact: {
        person: [
            [24, -24, 24],
            [28, 28, 46],
        ],
        self: [[28, -28, 28]],
        label: { 4: [45, -11, 11], 3: [29, -11, 11], 2: [45, -11, 11] },
    },
};

// ระยะที่กรอบของสองจุดซ้อนกันลึกที่สุด (0 = ไม่ทับ)
export function overlap(p: Point, own: readonly Box[], q: Point, others: readonly Box[]): number {
    let depth = 0;
    for (const [half, top, bottom] of own) {
        for (const [otherHalf, otherTop, otherBottom] of others) {
            const across = half + otherHalf - Math.abs(p.x - q.x);
            const down = Math.min(p.y + bottom, q.y + otherBottom) - Math.max(p.y + top, q.y + otherTop);
            depth = Math.max(depth, Math.min(across, down));
        }
    }
    return depth;
}

export function layoutRings(links: readonly CircleLink[], self: string, compact: boolean) {
    const mode = compact ? 'compact' : 'wide';
    const cap = RING_CAPS[mode];
    const ties = links
        .filter((link) => link.a === self || link.b === self)
        .map(({ a, b, score, tier }) => ({ userId: a === self ? b : a, score, tier }))
        .sort((x, y) => y.score - x.score || (x.userId < y.userId ? -1 : 1));

    const seated: { userId: string; tier: RelationTier }[] = [];
    const rest: string[] = [];
    let inner = 0;
    for (const { userId, tier } of ties) {
        if (tier === 1 || seated.length >= cap.total || (tier === 4 && inner >= cap.inner)) rest.push(userId);
        else {
            seated.push({ userId, tier });
            if (tier === 4) inner++;
        }
    }

    const { person, self: selfBoxes, label } = RING_BOXES[mode];
    const fixed = [
        { at: { x: 0, y: 0 }, boxes: selfBoxes },
        ...([4, 3, 2] as const).map((tier) => ({ at: { x: 0, y: -RINGS[mode][tier] }, boxes: [label[tier]] })),
    ];
    const placed: (Point & { userId: string; tier: RelationTier })[] = [];
    for (const tier of [4, 3, 2] as const) {
        const ring = seated.filter((seat) => seat.tier === tier);
        const radius = RINGS[mode][tier];
        let best: typeof placed = [];
        let bestClash = Infinity;
        let bestGap = 0;
        // เว้นเท่ากันในชั้น แล้วหมุนทั้งชั้นหามุมที่รูป ชื่อ และป้ายไม่ทับกัน ถ้าเท่ากันเอามุมที่ห่างจากคนอื่นที่สุด
        // เริ่มจากครึ่งช่อง ชั้นในสุดที่ทุกมุมห่างเท่ากันจะได้สมมาตร
        for (let step = 0; step < ROTATIONS * LABEL_GAPS.length && ring.length; step++) {
            const turn = ((step + ROTATIONS / 2) % ROTATIONS) / ROTATIONS;
            const labelGap = LABEL_GAPS[Math.floor(step / ROTATIONS)]!;
            const mine = ring.map((seat, i) => {
                const degrees = -90 + labelGap + ((360 - 2 * labelGap) * (i + turn)) / ring.length;
                const angle = (degrees * Math.PI) / 180;
                return { ...seat, x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
            });
            let gap = Infinity;
            let clash = 0;
            mine.forEach((p, i) => {
                clash = Math.max(clash, ...fixed.map(({ at, boxes }) => overlap(p, person, at, boxes)));
                for (const q of [...placed, ...mine.slice(i + 1)]) {
                    clash = Math.max(clash, overlap(p, person, q, person));
                    gap = Math.min(gap, Math.hypot(p.x - q.x, p.y - q.y));
                }
            });
            if (clash < bestClash - 1e-9 || (clash < bestClash + 1e-9 && gap > bestGap + 1e-9)) {
                bestClash = clash;
                bestGap = gap;
                best = mine;
            }
        }
        placed.push(...best);
    }
    return { placed, rest };
}
