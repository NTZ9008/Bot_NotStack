import { RELATION_BOARD_MAX_LINKS, type RelationLink, type RelationPerson, type RelationRole } from '@notstack/shared';

// แบ่งวงเพื่อน จัดกลุ่มตามยศ และเลือกเส้นที่วาด (ไม่พึ่ง React เพื่อให้ทดสอบได้)
export type CircleLink = Pick<RelationLink, 'a' | 'b' | 'score' | 'tier'>;

const LINES_PER_PERSON = 2;
const RESOLUTION = 0.7; // ต่ำกว่า 1 = ยอมให้วงใหญ่ขึ้น เซิร์ฟเวอร์เล็กจะไม่ถูกซอยเป็นวงจิ๋ว

// ลำดับตายตัวของเส้น ไม่ให้ผลขึ้นกับลำดับข้อมูลที่ส่งมา
const byPair = (x: CircleLink, y: CircleLink) => (`${x.a}:${x.b}` < `${y.a}:${y.b}` ? -1 : 1);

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
    const strong = links.filter((link) => link.tier > 1 && index.has(link.a) && index.has(link.b)).sort(byPair);
    const groups = louvain(
        people.length,
        strong.map((link) => [index.get(link.a)!, index.get(link.b)!, Math.log1p(link.score)]),
    );
    const home = new Map(groups.flatMap((group, g) => group.map((i) => [people[i]!, g] as const)));
    const inside = new Map<string, number>();
    for (const { a, b, score } of strong) if (home.get(a) === home.get(b)) for (const id of [a, b]) inside.set(id, (inside.get(id) ?? 0) + score);
    const named = groups.map((group) => group.map((i) => people[i]!).sort((x, y) => (inside.get(y) ?? 0) - (inside.get(x) ?? 0) || (x < y ? -1 : 1)));
    return {
        circles: named.filter((group) => group.length > 1).sort((x, y) => y.length - x.length || (x[0]! < y[0]! ? -1 : 1)),
        loners: named.filter((group) => group.length === 1).flat(),
    };
}

export interface BoardGroup {
    id: string;
    kind: 'circle' | 'loners' | 'role' | 'none' | 'gone';
    name: string | null;
    color: string | null;
    members: string[];
}

export function groupByCircle(people: readonly RelationPerson[], links: readonly CircleLink[]): BoardGroup[] {
    const { circles, loners } = findCircles(
        people.map((person) => person.userId),
        links,
    );
    const groups: BoardGroup[] = circles.map((members) => ({ id: [...members].sort()[0]!, kind: 'circle', name: null, color: null, members }));
    if (loners.length) groups.push({ id: 'loners', kind: 'loners', name: null, color: null, members: loners });
    return groups;
}

// แต่ละคนอยู่กลุ่มเดียว คือ role ที่สูงที่สุดในบรรดา role ที่เลือกไว้ (roleIds เรียงจากสูงไปต่ำอยู่แล้ว)
export function groupByRole(people: readonly RelationPerson[], roles: readonly RelationRole[], excluded: ReadonlySet<string>): BoardGroup[] {
    const groups: BoardGroup[] = [
        ...roles.filter((role) => !excluded.has(role.id)).map(({ id, name, color }): BoardGroup => ({ id, kind: 'role', name, color, members: [] })),
        { id: 'none', kind: 'none', name: null, color: null, members: [] },
        { id: 'gone', kind: 'gone', name: null, color: 'var(--destructive)', members: [] },
    ];
    const byId = new Map(groups.map((group) => [group.id, group]));
    for (const person of people) {
        const groupId = person.status !== 'member' ? 'gone' : (person.roleIds.find((id) => byId.has(id)) ?? 'none');
        byId.get(groupId)!.members.push(person.userId);
    }
    return groups.filter((group) => group.members.length > 0);
}

// เส้นที่วาดบนแผนที่: เส้นแน่นที่สุดของแต่ละคน ไม่รวมเส้นเบาบาง
export function strongestLinks<T extends CircleLink>(links: readonly T[], shown: ReadonlySet<string>): T[] {
    const picked = new Map<string, number>();
    const keep = new Set<T>();
    for (const link of [...links].sort((x, y) => y.score - x.score || byPair(x, y))) {
        if (link.tier === 1 || !shown.has(link.a) || !shown.has(link.b)) continue;
        for (const id of [link.a, link.b]) {
            const count = picked.get(id) ?? 0;
            if (count >= LINES_PER_PERSON) continue;
            picked.set(id, count + 1);
            keep.add(link);
        }
    }
    return [...keep];
}

// เส้นของคนที่เปิดอยู่ ตัวเขาเองอาจถูกตัวเลือกซ่อน แต่อีกฝั่งต้องเป็นคนที่แสดงอยู่
export function linksOf<T extends CircleLink>(links: readonly T[], self: string, shown: ReadonlySet<string>): T[] {
    return links.filter(({ a, b }) => (a === self && shown.has(b)) || (b === self && shown.has(a)));
}

// คนที่แสดงอยู่และผูกกับทั้งสองคนเกินระดับเบาบาง
export function mutualFriends(links: readonly CircleLink[], a: string, b: string, shown: ReadonlySet<string>): string[] {
    const knownTo = (id: string) => linksOf(links, id, shown).flatMap((link) => (link.tier > 1 ? [link.a === id ? link.b : link.a] : []));
    const second = new Set(knownTo(b));
    return knownTo(a).filter((id) => second.has(id));
}

// กระดานเต็มแล้วยังมีคู่ที่ไม่ได้ส่งมา จำนวนที่นับได้จึงเป็นแค่ขั้นต่ำ เว้นแต่ที่ถูกตัดมีแต่เส้นบางซึ่งไม่ได้นับอยู่แล้ว (links เรียงคะแนนมากไปน้อย)
export function pairsCut(links: readonly Pick<CircleLink, 'tier'>[], allLines: boolean): boolean {
    return links.length >= RELATION_BOARD_MAX_LINKS && (allLines || links.at(-1)!.tier > 1);
}
