# กระดานความสัมพันธ์แบบวงเพื่อน Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** แทนกระดานความสัมพันธ์เดิมด้วยหน้าที่ดูทีละชั้น: ทั้งเซิร์ฟเวอร์ → คนหนึ่งคน → คู่หนึ่งคู่ พร้อมแท็บรายการคู่และแอดมินลงมือ

**Architecture:** backend ยังรวม `activity_events` เป็นคนกับเส้นเหมือนเดิม แต่คิดระดับตามจำนวนวันจริง แยกรายการแอดมินลงมือออก และส่งข้อมูลกราฟของคู่ที่ครบทุกเหตุการณ์ หน้าเว็บแบ่งวงและจัดตำแหน่งเองด้วยฟังก์ชันที่ไม่พึ่ง React ส่วนแท็บ ช่วงเวลา และคนที่เปิดอยู่เก็บใน URL งาน 1–2 เพิ่ม field ใหม่โดยยังไม่ลบของเก่า ทุก commit จึง build ผ่าน แล้วค่อยลบของเก่าในงาน 9

**Tech Stack:** NestJS, Prisma 7 (Postgres), zod ใน `@notstack/shared`, React 19, TanStack Router/Query, Tailwind 4, Radix, recharts, `node:test`

**Spec:** `docs/superpowers/specs/2026-12-26-relations-circles-design.md`
**แบบหน้าจอ:** https://claude.ai/artifact/MyWpSRwSRCZBGSy4xUoazy (หน้า "แบบใหม่ วงเพื่อน") ข้อความบนจอใช้ตามแบบ

## Global Constraints

- ไม่เพิ่ม dependency, ตาราง, migration หรือเปลี่ยนสิทธิ์ (`@GuildRoute()` ระดับ manage เหมือนเดิม)
- คะแนน = นาทีในห้องเสียง + คุยต่อกัน × 2 เกณฑ์ 30 / 120 / 480 คูณ `max(1, วันจริง ÷ 30)`
- แผนที่ไม่เกิน 6 วง 28 คน ขั้นต่ำวงละ 3 คน วาดเส้นที่แน่นที่สุด 2 เส้นต่อคน
- วงแหวนไม่เกิน 12 คน (ชั้นในสุด 7) พื้นที่แคบกว่า 640px ไม่เกิน 6 คน (ชั้นในสุด 4)
- วันและช่วงเวลาใช้เวลาไทย เช้า 6–12, บ่าย 12–18, ค่ำ 18–24, ดึก 0–6
- ทุกข้อความมีใน `th.json` และ `en.json` ไม่ใช้ emoji ในหน้าเว็บ ไอคอนมาจาก `@/components/icons`
- ใช้สีจาก token ใน `index.css`: ห้องเสียง `--info`, แชท `--warning`, แอดมินลงมือ `--destructive`, เส้นและวง `--primary` ผสมพื้น ต้องผ่าน WCAG AA ทั้งสองธีม
- ปุ่มบนจอสัมผัสสูงอย่างน้อย 44px และเคารพ `prefers-reduced-motion`
- ไฟล์ที่เทสต์โหลดตรง (`circles.ts`, `map-layout.ts`, `selection.ts`, `pair-series.ts`) ห้ามใช้ import แบบ `@/`
- ห้ามรันอะไรกับ `.env` จริงหรือบอทจริง เทสต์ฐานข้อมูลใช้ `node scripts/test-xp-postgres.mjs` ซึ่งสร้าง Postgres ชั่วคราวเอง
- ห้ามใช้ git worktree เช็ค `git branch --show-current` เป็น `feat/relations-circles` ก่อนแก้ทุกงาน
- commit ด้วย `git -c user.name=boatngin -c user.email=61369952+boatngin@users.noreply.github.com commit` ไม่ใส่บรรทัด co-author

คำสั่งที่ใช้ซ้ำ:

```bash
# BUILD
pnpm --filter @notstack/shared build && pnpm --filter @notstack/backend build
# UNIT
IGNORE_ENV_FILE=true node --test tests/relations.test.cjs tests/frontend-lib.test.cjs
# DB
node scripts/test-xp-postgres.mjs
# WEB
pnpm --filter @notstack/frontend typecheck && pnpm lint
```

## Review Focus

1. ลิงก์ชี้ไปคนที่ไม่อยู่บนกระดานแล้ว หรือ `person` กับ `with` เป็นคนเดียวกัน: กลับไปชั้นที่ยังมีข้อมูล ไม่ขึ้น error (งาน 4)
2. เซิร์ฟเวอร์เล็กมาก (0, 1 หรือ 2 คน) หรือไม่มีเส้นเลย: หน้าไม่พัง และทุกคนยังอยู่ในรายชื่อ (งาน 3)
3. ชื่อ Discord ยาว 32 ตัวอักษร หรือไม่มีช่องว่าง: ตัดท้ายด้วย … ไม่ดันหน้าให้ล้น (งาน 10)
4. อยู่ห้องเสียงคร่อมเที่ยงคืนวันอาทิตย์: นาทีแยกเป็นวันอาทิตย์ค่ำกับวันจันทร์ดึก ผลรวมไม่หาย (งาน 2)
5. สถานะออนไลน์เปลี่ยนระหว่างเปิดหน้า: จุดสีเปลี่ยน แต่ตำแหน่งบนแผนที่ไม่ขยับ (งาน 5 ผูก layout กับข้อมูลกระดานเท่านั้น, งาน 10 ตรวจในเบราว์เซอร์)

## โครงไฟล์

| ไฟล์ใน `apps/frontend/src/features/relations/` | หน้าที่ |
|---|---|
| `circles.ts` | แบ่งวง, จัดกลุ่มตามยศ, เลือกเส้นที่วาด |
| `map-layout.ts` | ตำแหน่งบนแผนที่และบนวงแหวน |
| `selection.ts` | อ่านค่าจาก URL และหาว่าอยู่ชั้นไหน |
| `pair-series.ts` | รวมข้อมูลรายวันเป็นแท่งกราฟ |
| `parts.tsx` | รูปคน, จุดสถานะ, ป้ายระดับความสนิท |
| `relation-board.tsx` | โครงหน้า แถบเครื่องมือ ตัวเลือก และสถานะโหลด/ว่าง/ผิดพลาด |
| `circle-map.tsx`, `circle-list.tsx` | แผนที่ และแผงรายวง (ใช้เป็นการ์ดบนมือถือด้วย) |
| `person-view.tsx`, `pair-view.tsx` | หน้าคนและหน้าคู่ |
| `pair-list.tsx`, `mod-view.tsx` | แท็บรายการคู่และแอดมินลงมือ |

---

### Task 1: คะแนนตามวันจริง และรายการแอดมินลงมือแยก

**Files:**
- Modify: `packages/shared/src/relations.ts`, `apps/backend/src/relations/relations.util.ts`, `apps/backend/src/relations/relations.service.ts`
- Test: `tests/relations.test.cjs`, `tests/relations-database.test.cjs`

**Interfaces:**
- Produces:
  - `relationScore(counts: Pick<RelationCounts, 'voiceMinutes' | 'chatExchanges'>): number`
  - `relationTier(score: number, days: number): RelationTier`
  - `createLink(a: string, b: string, counts: RelationCounts, days: number): RelationLink`
  - `interface RelationModPair { actorId: string; targetId: string; total: number }`
  - `RelationBoard` เพิ่ม `days: number` และ `mods: RelationModPair[]` (เรียง `total` มากไปน้อย)
  - `RelationsService` เพิ่ม `private storedDays(range: Range): Promise<number>`
- `kind`, `modActions` ใน `RelationLink` ยังอยู่จนถึงงาน 9

- [ ] **Step 1: แก้เทสต์ใน `tests/relations.test.cjs`** แทนเทสต์ `strength tiers and dominant kind…`

```js
test('closeness ignores moderation and scales with the days that really have data', () => {
    assert.equal(relationScore({ voiceMinutes: 10, chatExchanges: 5, modActions: 2 }), 20);
    assert.deepEqual([29, 30, 119, 120, 479, 480].map((score) => relationTier(score, 30)), [1, 2, 2, 3, 3, 4]);
    assert.deepEqual([30, 120, 480].map((score) => relationTier(score, 7)), [2, 3, 4]); // ช่วงสั้นไม่ลดเกณฑ์
    assert.deepEqual([89, 90, 360, 1440].map((score) => relationTier(score, 90)), [1, 2, 3, 4]);
    const link = createLink('9', '1', { voiceMinutes: 500, chatExchanges: 0, modActions: 9 }, 30);
    assert.deepEqual([link.id, link.a, link.b, link.score, link.tier], ['1:9', '1', '9', 500, 4]);
});
```

- [ ] **Step 2: แก้และเพิ่มเทสต์ใน `tests/relations-database.test.cjs`**
  - ในเทสต์ `board combines…`: แทนสองบรรทัดของ `kicked` ด้วย `assert.ok(!board.links.some((link) => link.id === '10001:10003'))` และ `assert.deepEqual(board.mods, [{ actorId: '10001', targetId: '10003', total: 1 }])` ส่วน `withBots` ตรวจว่า `mods` มี `actorId: '10009'`
  - เพิ่ม:

```js
test('board reports the days that really have data', async () => {
    await prisma.activityEvent.createMany({ data: [chat('10001', 60 * 24 * 4 + 30), chat('10002', 5)] });
    assert.equal((await relations.board('g1', 365, false)).days, 5);
    assert.equal((await relations.board('g1', 3, false)).days, 3);
});
```

- [ ] **Step 3: รัน BUILD, UNIT, DB** Expected: FAIL ที่เทสต์ใหม่
- [ ] **Step 4: แก้โค้ด**
  - `storedDays`: หาเหตุการณ์แรกของ guild ทั้งหมด (ไม่กรองช่วง ไม่อย่างนั้นเซิร์ฟเวอร์ที่เงียบจะได้วันน้อยเกินจริง) ด้วย `findFirst` เรียง `createdAt` ขึ้น มี index `(guild_id, created_at)` อยู่แล้ว คืน `min(วันที่ขอ, ceil(ผลต่างเป็นวัน))` อย่างน้อย 1
  - `board()`: รายการแอดมินลงมือไม่เข้า `tally` อีก แต่ยังบวก `total × 15` ใน `weight` ของทั้งสองคน เพื่อให้ได้ขึ้นกระดานก่อนเมื่อคนเกิน 200 `mods` เก็บเฉพาะคู่ที่ทั้งสองคนอยู่บนกระดาน
- [ ] **Step 5: รัน BUILD, UNIT, DB และ WEB** Expected: PASS ทั้งหมด (หน้าเดิมต้องยัง typecheck ผ่าน)
- [ ] **Step 6: Commit** `feat(relations): score closeness by real days and list moderation separately`

### Task 2: ข้อมูลกราฟของคู่

**Files:**
- Modify: `packages/shared/src/relations.ts`, `relations.util.ts`, `relations.service.ts` (`linkDetail`)
- Test: `tests/relations.test.cjs`, `tests/relations-database.test.cjs`

**Interfaces:**
- Consumes: `storedDays`, `relationTier(score, days)` จากงาน 1
- Produces ใน `RelationLinkDetail`:
  - `days: number`
  - `perDay: { date: string; voiceMinutes: number; chatExchanges: number }[]` เรียงวันเก่าไปใหม่ `date` เป็น `YYYY-MM-DD`
  - `perSlot: number[][]` แถว 0–6 คือจันทร์–อาทิตย์ คอลัมน์ 0–3 คือเช้า บ่าย ค่ำ ดึก
  - `channels: { name: string | null; voiceMinutes: number }[]` มากไปน้อย
  - `mods: RelationModItem[]` โดย `RelationModItem = { at; label; actorId; actorName; targetName; summary }` ชนิดเดียวกับรายการ `mod` เดิมใน timeline
- Produces ใน `relations.util.ts`: `splitVoice(start: number, end: number): { date: string; weekday: number; slot: number; ms: number }[]`

- [ ] **Step 1: เขียนเทสต์ `splitVoice`**

```js
test('a voice session is split at Thai midnight and at each part of the day', () => {
    // อาทิตย์ 1 พ.ย. 2026 23:30 ถึง จันทร์ 06:15 เวลาไทย
    const pieces = splitVoice(Date.parse('2026-11-01T16:30:00Z'), Date.parse('2026-11-01T23:15:00Z'));
    assert.deepEqual(
        pieces.map((p) => [p.date, p.weekday, p.slot, p.ms / MIN]),
        [
            ['2026-11-01', 6, 2, 30],
            ['2026-11-02', 0, 3, 360],
            ['2026-11-02', 0, 0, 15],
        ],
    );
});
```

- [ ] **Step 2: ขยายเทสต์ `link detail matches the board totals…`** ให้ตรวจเพิ่ม: `timeline` เหลือ `['chat', 'voice']`, `detail.mods[0].actorName === 'Boat'`, `detail.channels` เท่ากับ `[{ name: 'Lobby', voiceMinutes: 60 }]`, ผลรวม `perDay` เป็น 60 นาทีและ 1 ครั้ง, ผลรวม `perSlot` เป็น 60
- [ ] **Step 3: เพิ่มเทสต์ `graphs count every session even when the timeline is cut`** สร้างห้องเสียงที่สองคนอยู่ด้วยกัน 320 รอบ รอบละ 2 นาที แล้วตรวจ `timeline.length === 300`, `truncated === true` และผลรวม `perDay` เท่ากับ `voiceMinutes`
- [ ] **Step 4: รัน BUILD, UNIT, DB** Expected: FAIL เพราะไม่มี `splitVoice`
- [ ] **Step 5: เขียน `splitVoice` และต่อเข้า `linkDetail`** ตัดที่ทุก 6 ชั่วโมงของเวลา UTC+7 รวมเป็นมิลลิวินาทีก่อนแล้วปัดเป็นนาทีตอนท้าย รายการ mod ไม่อยู่ใน `timeline` อีก (type เดิมยังคงไว้ถึงงาน 9)
- [ ] **Step 6: รัน BUILD, UNIT, DB, WEB** Expected: PASS
- [ ] **Step 7: Commit** `feat(relations): send complete per-day, per-slot and channel data for a pair`

### Task 3: แบ่งวงและวางแผนที่

**Files:**
- Create: `circles.ts`, `map-layout.ts`
- Test: `tests/relations.test.cjs`

**Interfaces:**
- Consumes: `RelationLink`, `RelationTier` จาก `@notstack/shared`
- Produces:

```ts
// circles.ts
export type CircleLink = Pick<RelationLink, 'a' | 'b' | 'score' | 'tier'>;
export function findCircles(ids: readonly string[], links: readonly CircleLink[]): { circles: string[][]; loners: string[] };
export interface BoardGroup { id: string; kind: 'circle' | 'loners' | 'role' | 'none' | 'gone'; name: string | null; color: string | null; members: string[] }
export function groupByCircle(people: readonly RelationPerson[], links: readonly CircleLink[]): BoardGroup[];
export function groupByRole(people: readonly RelationPerson[], roles: readonly RelationRole[], excluded: ReadonlySet<string>): BoardGroup[];
export function strongestLinks<T extends CircleLink>(links: readonly T[], shown: ReadonlySet<string>): T[];
// map-layout.ts
export interface Point { x: number; y: number }
export interface MapGroup { id: string; shown: string[]; more: number; chip: Point | null; outline: string; label: Point }
export function layoutMap(groups: readonly BoardGroup[], links: readonly CircleLink[], first?: ReadonlySet<string>): { groups: MapGroup[]; at: Map<string, Point> };
export const MAP_WIDTH = 800, MAP_HEIGHT = 720;
export function layoutRings(links: readonly CircleLink[], self: string, compact: boolean): { placed: (Point & { userId: string; tier: RelationTier })[]; rest: string[] };
export const RINGS = { wide: { 4: 120, 3: 214, 2: 294 }, compact: { 4: 64, 3: 112, 2: 156 } };
```

- [ ] **Step 1: เขียนเทสต์** ใช้ตัวช่วย `servers(people, circles)` ที่สร้างเส้นแบบกำหนดผลได้: ในวงเดียวกันคู่ละ 200–500 คะแนน ข้ามวง 1 เส้นต่อวงที่ 40 คะแนน

```js
test('friend circles are found, stable and lose nobody', () => {
    const { ids, links, truth } = servers(30, 3);
    const found = findCircles(ids, links);
    assert.deepEqual(found.circles.map((c) => [...c].sort()).sort(), truth.map((c) => [...c].sort()).sort());
    assert.deepEqual(findCircles([...ids].reverse(), [...links].reverse()), found);
    assert.deepEqual(findCircles([...ids, 'alone'], links).loners, ['alone']);
});
test('a server where everyone shares one room is one circle', () => {
    const { ids, links } = servers(25, 1);
    assert.equal(findCircles(ids, links).circles.length, 1);
});
test('tiny servers do not break the board', () => {
    for (const ids of [[], ['a'], ['a', 'b']]) {
        assert.deepEqual(findCircles(ids, []), { circles: [], loners: ids });
        assert.doesNotThrow(() => layoutMap([], []));
        assert.deepEqual(layoutRings([], 'a', false), { placed: [], rest: [] });
    }
});
test('faint links never pull people into a circle', () => {
    assert.deepEqual(findCircles(['a', 'b'], [{ a: 'a', b: 'b', score: 20, tier: 1 }]).loners, ['a', 'b']);
});
```

  เทสต์แผนที่: เซิร์ฟเวอร์ 200 คน 12 วง และ 60 คน 1 วง ต้องได้ไม่เกิน 6 วง 28 คน, `shown.length + more` เท่ากับสมาชิกของวงนั้น, ทุกจุด (รวม `chip`) ห่างกันอย่างน้อย 76 และอยู่ในกรอบ 800×720, เรียกซ้ำได้ผลเดิม, `strongestLinks` ไม่เกิน 2 เส้นที่แต่ละคนเลือก (รวมไม่เกิน `2 × shown`), คนใน `first` ได้ขึ้นแผนที่ก่อน, กลุ่ม `loners` หายไปเมื่อคนรวมเกิน 28
  เทสต์วงแหวน: ลองทุกจำนวนต่อชั้น จอใหญ่ห่างกันอย่างน้อย 76 และจอแคบอย่างน้อย 62, คนที่เกินอยู่ใน `rest`, เส้นระดับ 1 อยู่ใน `rest` เสมอ
  ย้ายเทสต์ `each person joins only their highest selected role…` มาใช้ `groupByRole` ด้วยข้อมูลเดิม

- [ ] **Step 2: รัน UNIT** Expected: FAIL เพราะไม่มีไฟล์
- [ ] **Step 3: เขียน `findCircles`** ตามนี้ (ลองกับเซิร์ฟเวอร์จำลอง 150 ชุดแล้ว ผลตรงกับตารางใน spec)

```ts
const RESOLUTION = 0.7; // ต่ำกว่า 1 = ยอมให้วงใหญ่ขึ้น เซิร์ฟเวอร์เล็กจะไม่ถูกซอยเป็นวงจิ๋ว

// Louvain: ย้ายทีละจุดไปวงที่ทำให้เส้นอยู่ในวงมากกว่าที่คาดไว้ที่สุด แล้วยุบแต่ละวงเป็นจุดเดียวทำซ้ำจนไม่มีใครย้าย
function louvain(count: number, edges: [number, number, number][]): number[][] {
    let groups = Array.from({ length: count }, (_, i) => [i]);
    for (;;) {
        const near = groups.map(() => new Map<number, number>());
        const degree = groups.map(() => 0);
        for (const [a, b, w] of edges) {
            degree[a]! += w;
            degree[b]! += w;
            if (a === b) continue;
            near[a]!.set(b, (near[a]!.get(b) ?? 0) + w);
            near[b]!.set(a, (near[b]!.get(a) ?? 0) + w);
        }
        const total = degree.reduce((sum, d) => sum + d, 0);
        const home = groups.map((_, i) => i);
        const weight = [...degree];
        let moved = false;
        for (let pass = 0, again = total > 0; again && pass < 50; pass++) {
            again = false;
            for (let i = 0; i < groups.length; i++) {
                const pull = new Map<number, number>();
                for (const [j, w] of near[i]!) pull.set(home[j]!, (pull.get(home[j]!) ?? 0) + w);
                const from = home[i]!;
                weight[from]! -= degree[i]!;
                const gain = (c: number) => (pull.get(c) ?? 0) - (RESOLUTION * degree[i]! * weight[c]!) / total;
                let best = from;
                for (const c of [...pull.keys()].sort((x, y) => x - y)) if (gain(c) > gain(best) + 1e-9) best = c;
                weight[best]! += degree[i]!;
                if (best === from) continue;
                home[i] = best;
                moved = again = true;
            }
        }
        if (!moved) return groups;
        const ids = [...new Set(home)];
        const slot = new Map(ids.map((id, i) => [id, i]));
        const merged: number[][] = ids.map(() => []);
        home.forEach((c, i) => merged[slot.get(c)!]!.push(...groups[i]!));
        edges = edges.map(([a, b, w]) => [slot.get(home[a]!)!, slot.get(home[b]!)!, w]);
        groups = merged;
    }
}

export function findCircles(ids: readonly string[], links: readonly CircleLink[]): { circles: string[][]; loners: string[] } {
    const people = [...new Set(ids)].sort();
    const index = new Map(people.map((id, i) => [id, i]));
    const strong = links.filter((link) => link.tier > 1 && index.has(link.a) && index.has(link.b)).sort((x, y) => (`${x.a}:${x.b}` < `${y.a}:${y.b}` ? -1 : 1));
    const groups = louvain(people.length, strong.map((link) => [index.get(link.a)!, index.get(link.b)!, Math.log1p(link.score)]));
    const home = new Map(groups.flatMap((group, g) => group.map((i) => [people[i]!, g] as const)));
    const inside = new Map<string, number>();
    for (const { a, b, score } of strong) if (home.get(a) === home.get(b)) for (const id of [a, b]) inside.set(id, (inside.get(id) ?? 0) + score);
    const named = groups.map((group) => group.map((i) => people[i]!).sort((x, y) => (inside.get(y) ?? 0) - (inside.get(x) ?? 0) || (x < y ? -1 : 1)));
    return {
        circles: named.filter((group) => group.length > 1).sort((x, y) => y.length - x.length || (x[0]! < y[0]! ? -1 : 1)),
        loners: named.filter((group) => group.length === 1).flat(),
    };
}
```

- [ ] **Step 4: เขียนส่วนที่เหลือของ `circles.ts`** `groupByCircle` วางคนที่ออกไปแล้วรวมกับวงของเขาตามปกติ (หน้าจอกรองออกก่อนส่งเข้ามา) `id` ของวงคือ user id ที่น้อยที่สุดในวง `groupByRole` ใช้กติกาเดิมของ `assignGroups` ใน `layout.ts`
- [ ] **Step 5: เขียน `layoutMap`** ย้ายฟังก์ชัน `layout()` และ `hull()` จากสคริปต์ใน `project/Main.dc.html` ของแบบ ใช้ค่าคงที่เดิม (ในวงห่าง 92, ระหว่างวง 158) ซึ่งลองกับเซิร์ฟเวอร์จำลอง 420 ชุดแล้วห่างต่ำสุด 82 การแบ่งที่: ให้ทุกวงได้ 3 คนก่อน แล้วเติมทีละคนให้วงที่ `(สมาชิก − ที่ได้) ÷ ที่ได้` สูงสุดจนครบ 28 ถ้ามีเกิน 6 กลุ่มเลือกกลุ่มที่ใหญ่ที่สุด ทั้งแบบวงและแบบยศ
- [ ] **Step 6: เขียน `layoutRings`** เรียงคนตามคะแนน ตัดตามเพดาน แต่ละชั้นเว้นเท่ากันในชั้นตัวเอง เว้น 26° สองข้างของด้านบนไว้ให้ป้ายชื่อชั้น แล้วหมุนทั้งชั้นลอง 48 มุม เลือกมุมที่ห่างจากคนที่วางแล้วมากที่สุด
- [ ] **Step 7: รัน UNIT และ WEB** Expected: PASS
- [ ] **Step 8: Commit** `feat(relations): find friend circles and lay out the map and rings`

### Task 4: ค่าใน URL และแท่งกราฟ

**Files:**
- Create: `selection.ts`, `pair-series.ts`
- Test: `tests/relations.test.cjs`

**Interfaces:**
- Produces:

```ts
// selection.ts
export interface RelationSearch { tab?: 'pairs' | 'mods'; days?: 7 | 90 | 365; person?: string; with?: string }
export function parseRelationSearch(search: Record<string, unknown>): RelationSearch; // ไม่มีค่า = วงเพื่อน 30 วัน ทั้งเซิร์ฟเวอร์
export type RelationLevel = { level: 'server' } | { level: 'person'; person: string } | { level: 'pair'; person: string; with: string };
export function resolveLevel(search: RelationSearch, onBoard: ReadonlySet<string>): RelationLevel;
// pair-series.ts
export interface PairBar { from: string; to: string; voiceMinutes: number; chatExchanges: number }
export function pairBars(perDay: RelationLinkDetail['perDay'], days: number, today: string): PairBar[];
```

- [ ] **Step 1: เขียนเทสต์**

```js
test('a shared link opens the right level and a stale one falls back', () => {
    assert.deepEqual(parseRelationSearch({ tab: 'pairs', days: '90', person: 100001, with: 'x' }), { tab: 'pairs', days: 90, person: '100001' });
    assert.deepEqual(parseRelationSearch({ tab: 'nope', days: '30' }), {});
    const board = new Set(['100001', '100002']);
    assert.deepEqual(resolveLevel({ person: '100001', with: '100002' }, board), { level: 'pair', person: '100001', with: '100002' });
    assert.deepEqual(resolveLevel({ person: '100001', with: '100001' }, board), { level: 'person', person: '100001' });
    assert.deepEqual(resolveLevel({ person: '100001', with: '100009' }, board), { level: 'person', person: '100001' });
    assert.deepEqual(resolveLevel({ person: '100009', with: '100001' }, board), { level: 'server' });
});
test('pair bars are daily, weekly or monthly and keep every minute', () => {
    const perDay = [{ date: '2026-10-01', voiceMinutes: 10, chatExchanges: 1 }, { date: '2026-12-26', voiceMinutes: 20, chatExchanges: 2 }];
    assert.equal(pairBars(perDay, 30, '2026-12-26').length, 30);
    assert.equal(pairBars(perDay, 90, '2026-12-26').length, 13);
    assert.equal(pairBars(perDay, 200, '2026-12-26').at(-1).from, '2026-12-01');
    assert.equal(pairBars(perDay, 90, '2026-12-26').reduce((sum, bar) => sum + bar.voiceMinutes, 0), 30);
});
```

- [ ] **Step 2: รัน UNIT** Expected: FAIL
- [ ] **Step 3: เขียนทั้งสองไฟล์** รหัสผู้ใช้ต้องตรง `/^\d{5,25}$/` และรับเลขที่ router แปลงมาเป็น number ได้เฉพาะเมื่อเป็น safe integer (id จริงยาวเกินจึงมาเป็น string) แท่งรายสัปดาห์นับถอยจากวันนี้ทีละ 7 วัน (แท่งแรกอาจไม่ครบสัปดาห์) รายเดือนตามปฏิทิน ช่วงย้อนหลัง 30 วันแตะวันที่ 31 ได้บางส่วน ข้อมูลที่เก่ากว่าแท่งแรกจึงรวมเข้าแท่งแรก
- [ ] **Step 4: รัน UNIT** Expected: PASS
- [ ] **Step 5: Commit** `feat(relations): keep the open person, pair and range in the URL`

### Task 5: โครงหน้าใหม่และชั้นทั้งเซิร์ฟเวอร์

**Files:**
- Create: `parts.tsx`, `circle-map.tsx`, `circle-list.tsx`
- Modify: `relation-board.tsx` (เขียนใหม่), `relations.css`, `routes/_app/servers/$guildId/_manage/relations.tsx`, `locales/th.json`, `locales/en.json`

**Interfaces:**
- Consumes: งาน 1, 3, 4
- Produces:

```ts
// parts.tsx
// people และ links ผ่านตัวเลือกแล้ว ส่วน byId มีทุกคนบนกระดาน เพื่อให้เปิดหน้าของคนที่ซ่อนอยู่ได้
export interface BoardData { board: RelationBoard; people: RelationPerson[]; byId: Map<string, RelationPerson>; links: RelationLink[]; presences: Record<string, RelationPresence>; presenceAvailable: boolean }
export interface BoardNav { openPerson(id: string): void; openPair(a: string, b: string): void }
export function Face(props: { person?: RelationPerson; userId: string; presence?: RelationPresence; className?: string }): JSX.Element;
export function TierWord(props: { tier: RelationTier }): JSX.Element; // จุด 4 จุดพร้อมคำ
export function linkText(link: Pick<RelationLink, 'voiceMinutes' | 'chatExchanges'>): string; // "ห้องเสียง 38 ชม. · คุยต่อกัน 214 ครั้ง"
// circle-map.tsx — ส่ง mods มาเมื่ออยู่แท็บแอดมินลงมือ
export function CircleMap(props: { data: BoardData; nav: BoardNav; groups: BoardGroup[]; allLines: boolean; mods?: RelationModPair[]; onMore(groupId: string): void }): JSX.Element;
// circle-list.tsx
export function CircleList(props: { data: BoardData; nav: BoardNav; groups: BoardGroup[]; open: string | null; onOpen(groupId: string | null): void }): JSX.Element;
// relation-board.tsx
export function RelationBoardView(props: { guildId: string; search: RelationSearch; onSearch(next: RelationSearch, replace?: boolean): void }): JSX.Element;
```

- [ ] **Step 1: route** ใช้ `validateSearch: parseRelationSearch`, `loaderDeps` เฉพาะ `days` และ prefetch กระดานของช่วงนั้น เปลี่ยนชั้นหรือแท็บเพิ่มประวัติเบราว์เซอร์ เปลี่ยนช่วงเวลาแทนที่รายการเดิม
- [ ] **Step 2: โครงหน้า** แท็บ 3 อัน, ช่วงเวลา 4 ปุ่ม, ค้นหาคน (ไม่เกิน 6 ผล เลือกแล้วไปหน้าคน), ปุ่มตัวเลือกเป็น `Popover` มีจัดกลุ่ม, เลือกยศ, แสดงเส้นทั้งหมด, แสดงคนที่ออกไปแล้ว, แสดงบอท
- [ ] **Step 3: แผนที่** `CircleMap` วาดเส้นเป็น SVG ที่ `aria-hidden` และคนเป็น `<button>` ที่มีชื่ออ่านได้ จัดตำแหน่งเป็น % ของ 800×720 กดเส้นด้วยเมาส์ไปหน้าคู่ (ทางคีย์บอร์ดใช้แท็บรายการคู่) ชี้หรือโฟกัสที่คนไหนให้เห็นเส้นครบของคนนั้นและคนอื่นจางลง คำนวณ `layoutMap` ใน `useMemo` ที่ขึ้นกับข้อมูลกระดานและตัวเลือกเท่านั้น ห้ามขึ้นกับ `presences`
- [ ] **Step 4: แผงรายวง** `CircleList` มีทุกวงและทุกคน ชื่อวงคือ "วงของ A กับ B" จากสองคนแรกใน `members` ชื่อยาวตัดท้าย เปิดปิดทีละวงด้วย `aria-expanded` ปุ่ม +N บนแผนที่เปิดวงนั้นในแผง ตามด้วยคู่ที่เชื่อมระหว่างวงไม่เกิน 3 คู่ (ระดับสนิทขึ้นไป) ใช้ container query: แคบกว่า 640px ซ่อนแผนที่ เหลือการ์ดรายวง
- [ ] **Step 5: สถานะ** โหลด (โครงสูงเท่าของจริง ไม่ให้หน้ากระโดด), ไม่มีคน, มีคนแต่ไม่มีเส้น, ผิดพลาดพร้อมปุ่มลองใหม่, มีข้อมูลย้อนหลัง N วัน (`board.days < ช่วงที่เลือก`), มีคนไม่ได้ขึ้นกระดานกี่คน, บอทไม่ได้เปิด Presence วงเดียวขึ้นหัวข้อ "ทุกคนอยู่วงเดียวกัน"
- [ ] **Step 6: ระหว่างนี้หน้าคนและหน้าคู่ยังใช้ `PersonSheet` กับ `LinkSheet` เดิม** เปิดตาม `resolveLevel` คู่ที่ไม่มีเส้นยังไม่เปิดแผง
- [ ] **Step 7: รัน UNIT และ WEB แล้ว build หน้าเว็บ** Expected: PASS และเปิดหน้าดูได้ไม่มี error ใน console
- [ ] **Step 8: Commit** `feat(relations): show the server as friend circles`

### Task 6: หน้าคนหนึ่งคน

**Files:**
- Create: `person-view.tsx`
- Modify: `relation-board.tsx`, `relations.css`, `locales/*.json`

**Interfaces:**
- Consumes: `layoutRings`, `RINGS`, `BoardData`, `BoardNav`, `relationHistoryQuery`
- Produces: `PersonView(props: { guildId: string; userId: string; data: BoardData; nav: BoardNav })`

- [ ] **Step 1: วงแหวน** 3 ชั้นพร้อมป้าย "แน่นแฟ้นมาก / สนิท / พอรู้จัก" ทำทั้งชุดจอใหญ่และชุดจอแคบ แล้วสลับด้วย container query กดคนไปหน้าคู่
- [ ] **Step 2: แผงข้าง** สถานะและสิ่งที่ทำอยู่, ยศ, เวลารวมในห้องเสียง, เห็นล่าสุด, วันที่ออก (ถ้าออกแล้ว), ปุ่มไปเลเวลและประวัติเซิร์ฟเวอร์ (ย้าย `search` เดิมจาก `PersonSheet`), แท็บคนที่สนิท (ครบทุกคน รวมเบาบาง) กับแท็บประวัติ (ย้าย `PersonHistory`)
- [ ] **Step 3: หัวเรื่องและย้อนกลับ** breadcrumb กลับทั้งเซิร์ฟเวอร์ ย้ายโฟกัสไปหัวเรื่องเมื่อเปลี่ยนชั้น คนที่ไม่มีเส้นขึ้นว่า "ยังไม่ผูกกับใคร"
- [ ] **Step 4: รัน WEB** Expected: PASS
- [ ] **Step 5: Commit** `feat(relations): person view with closeness rings`

### Task 7: หน้าคู่หนึ่งคู่

**Files:**
- Create: `pair-view.tsx`
- Modify: `relation-board.tsx`, `locales/*.json`

**Interfaces:**
- Consumes: `relationLinkQuery`, `pairBars`, `BoardData`, `BoardNav`
- Produces: `PairView(props: { guildId: string; a: string; b: string; days: number; data: BoardData; nav: BoardNav })`

- [ ] **Step 1: หัวและตัวเลขรวม** สองคน, `TierWord`, เวลาในห้องเสียง, ครั้งที่คุยต่อกัน, "N จาก M วัน" (`min(perDay.length, detail.days)` จาก `detail.days`) ระดับและตัวเลขมาจาก `RelationLinkDetail` ไม่ใช่จากเส้นบนกระดาน เพราะคู่ที่มีแค่แอดมินลงมือไม่มีเส้น
- [ ] **Step 2: กราฟแท่ง** ห้องเสียงและแชทเป็น `BarChart` ของ recharts สองอันแยกแกน มีสรุปเป็นข้อความสำหรับโปรแกรมอ่านหน้าจอ
- [ ] **Step 3: ตารางวัน × ช่วงเวลา** เป็น `<table>` จริง สีไล่ 4 ระดับเทียบกับช่องที่มากที่สุด หัวเรื่องบอกวันและช่วงที่เจอกันบ่อยสุด ถ้ารวมไม่ถึง 60 นาทีขึ้นว่า "ยังเจอกันน้อยเกินกว่าจะบอกช่วงเวลา"
- [ ] **Step 4: ที่เหลือ** ห้องที่อยู่ด้วยกัน, คนที่รู้จักทั้งคู่ (มีเส้นระดับ 2 ขึ้นไปกับทั้งสองคน), กล่องแอดมินลงมือพร้อมข้อความ "ไม่นับรวมในความสนิท", ลำดับเหตุการณ์และข้อความเมื่อ `truncated`, หมายเหตุวิธีนับ "คุยต่อกัน"
- [ ] **Step 5: รัน WEB** Expected: PASS
- [ ] **Step 6: Commit** `feat(relations): pair view with daily graphs and time of day`

### Task 8: รายการคู่และแอดมินลงมือ

**Files:**
- Create: `pair-list.tsx`, `mod-view.tsx`
- Modify: `relation-board.tsx`, `locales/*.json`

**Interfaces:**
- Consumes: `DataTable`, `RelationBoard.mods`, `CircleMap`, `layoutMap(…, first)`
- Produces: `PairList(props: { data: BoardData; nav: BoardNav; allLines: boolean })`, `ModView(props: { data: BoardData; nav: BoardNav; groups: BoardGroup[] })`

- [ ] **Step 1: `PairList`** ใช้ `DataTable` คอลัมน์ คู่, ระดับ, ห้องเสียง, คุยต่อกัน เรียงตามหัวคอลัมน์ได้ เริ่มที่คะแนนมากไปน้อย ไม่รวมคู่เบาบางจนกว่าจะเปิด "แสดงเส้นทั้งหมด" ปุ่มชื่อคู่เปิดหน้าคู่
- [ ] **Step 2: `ModView`** รายการ "A ลงมือกับ B · N ครั้ง" พร้อมสถานะของ B และแผนที่ที่ส่งคนในรายการเป็น `first` วาดเฉพาะเส้นแอดมินลงมือเป็นเส้นประ คนอื่นจางลง รวมคนที่ออกไปแล้วเสมอ ไม่มีรายการขึ้นว่า "ช่วงนี้ไม่มีแอดมินลงมือกับใคร"
- [ ] **Step 3: รัน WEB** Expected: PASS
- [ ] **Step 4: Commit** `feat(relations): pair table and moderation tab`

### Task 9: ลบของเก่า

**Files:**
- Delete: `board-canvas.tsx`, `detail-sheets.tsx`, `mini-board.tsx`, `layout.ts`
- Modify: `packages/shared/src/relations.ts`, `relations.util.ts`, `relations.service.ts`, `relation-board.tsx`, `relations.css`, `locales/*.json`, `lib/page-guides.ts`, `README.md:109`
- Test: `tests/relations.test.cjs`, `tests/relations-database.test.cjs`, `tests/frontend-lib.test.cjs`

- [ ] **Step 1: ลบจาก shared และ backend** `RelationKind`, `relationKind`, `relationKindScore`, `RELATION_KIND_LABELS`, `kind` และ `modActions` ของ `RelationLink`, รายการ `mod` ใน `RelationTimelineItem` ส่วน `modActions` ใน `RelationLinkDetail` เปลี่ยนไปใช้ `mods.length`
- [ ] **Step 2: ลบไฟล์และเทสต์ของกระดานเดิม** เทสต์ที่ใช้ `computeLayout`, `computeGroupedLayout`, `zoneRect`, `fitView`, `zoomAt`, `stringPath`, `voiceHeat`, `linkColorMix`, `compactVoiceTime`
- [ ] **Step 3: ข้อความ** ลบคีย์ `relations.*` ที่ `grep -rn` ไม่เจอผู้ใช้แล้วจากทั้งสองไฟล์ คง `relations.timeRange` และ `relations.by` แก้คำแนะนำใน `page-guides.ts` (การลาก ซูม และจำตำแหน่งการ์ดไม่มีแล้ว) และรายการคีย์ใน `tests/frontend-lib.test.cjs`
- [ ] **Step 4: ล้างตำแหน่งการ์ดเดิม** ตอนเปิดหน้าครั้งแรก ลบคีย์ `localStorage` ที่ขึ้นต้น `notstack:relation-board:` ครอบด้วย try/catch
- [ ] **Step 5: รัน BUILD, UNIT, DB, WEB** Expected: PASS และคำสั่งนี้ไม่พบอะไร

```bash
grep -rnE "relationKind|modActions|MiniRelationBoard|board-canvas|detail-sheets" apps packages tests --include='*.ts' --include='*.tsx' --include='*.cjs' --exclude-dir=node_modules --exclude-dir=dist
```

- [ ] **Step 6: Commit** `refactor(relations): remove the old detective board`

### Task 10: ตรวจทั้งระบบในเบราว์เซอร์

**Files:**
- Modify: `tests/e2e/dashboard.e2e.test.cjs`

- [ ] **Step 1: เพิ่ม E2E** `relations board walks from server to person to pair and back` ใส่เหตุการณ์ของ 6 คน 2 วงผ่าน `server.prisma.activityEvent` ชื่อหนึ่งคนเป็นตัวอักษรติดกัน 32 ตัว แล้วตรวจ:
  - หน้าแรกขึ้น 2 วง กดคนแล้ว URL มี `person=` กดคนบนวงแหวนแล้วมี `with=` และเห็นตัวเลขรวม
  - `page.goBack()` สองครั้งกลับมาทั้งเซิร์ฟเวอร์
  - ที่กว้าง 375px `document.documentElement.scrollWidth` ไม่เกิน 375 ทั้ง 3 ชั้นและทุกแท็บ
- [ ] **Step 2: รัน E2E** `pnpm --filter @notstack/frontend build && node scripts/run-e2e-tests.mjs` Expected: PASS
- [ ] **Step 3: รันเทสต์ทั้งหมด** `IGNORE_ENV_FILE=true pnpm test:unit` และ DB Expected: PASS
- [ ] **Step 4: เปิดกับ Postgres ชั่วคราวและข้อมูลจำลอง 200 คน** สคริปต์อยู่ใน scratchpad ใช้ `withTestPostgres`, `startSystemServer` และ `startFrontendGateway` ไม่ commit ตรวจด้วย Chrome DevTools:
  - 375, 768, 1024, 1440px ทั้งสองธีม ทั้ง 3 ชั้น 3 แท็บ และภาษาอังกฤษ
  - ไล่ด้วยคีย์บอร์ดอย่างเดียวจากทั้งเซิร์ฟเวอร์ถึงคู่แล้วย้อนกลับ
  - เปลี่ยนคำตอบ `/relations/presence` แล้วตำแหน่งบนแผนที่ไม่เปลี่ยน
  - console และ network ไม่มี error ใหม่
- [ ] **Step 5: Lighthouse และ performance trace** บน production build ทั้งมือถือและจอใหญ่ เป้าหมาย Accessibility / Best Practices / SEO ≥ 90, LCP ≤ 2.5s, CLS ≤ 0.1, INP ≤ 200ms วัดซ้ำด้วย Fast 3G และ CPU 4x บันทึกตัวเลขไว้รายงานผู้ใช้
- [ ] **Step 6: Commit** `test(relations): cover the board walk end to end`
- [ ] **Step 7: หยุดและให้ผู้ใช้เปิดดูกับเซิร์ฟเวอร์จริง** ถามว่าวงตรงกับกลุ่มจริงไหม ก่อนเปิด PR เข้า `release/v5.0.0` การรันกับฐานข้อมูลจริงหรือ deploy ให้ผู้ใช้เป็นคนตัดสินใจและทำเอง ถ้าวงถูกซอยมากไปให้ลด `RESOLUTION` ถ้ารวมกันมากไปให้เพิ่ม
