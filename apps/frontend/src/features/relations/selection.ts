// สถานะของหน้าความสัมพันธ์ที่เก็บใน URL (ไม่พึ่ง React เพื่อให้ทดสอบได้)
export interface RelationSearch {
    tab?: 'pairs' | 'mods';
    days?: 7 | 90 | 365;
    person?: string;
    with?: string;
}

export type RelationLevel = { level: 'server' } | { level: 'person'; person: string } | { level: 'pair'; person: string; with: string };

// ลิงก์ที่ router เขียนเองใส่เครื่องหมายคำพูดให้ id จึงยังเป็น string ส่วน id ที่พิมพ์เองโดยไม่ใส่จะกลายเป็น number ที่ไม่ปลอดภัยและถูกทิ้ง
function userId(value: unknown): string | undefined {
    const id = typeof value === 'string' || Number.isSafeInteger(value) ? String(value) : '';
    return /^\d{5,25}$/.test(id) ? id : undefined;
}

export function parseRelationSearch(search: Record<string, unknown>): RelationSearch {
    const parsed: RelationSearch = {};
    if (search.tab === 'pairs' || search.tab === 'mods') parsed.tab = search.tab;
    const days = [7, 90, 365] as const;
    const range = days.find((d) => search.days === d || search.days === String(d));
    if (range) parsed.days = range;
    const person = userId(search.person);
    if (person) {
        parsed.person = person;
        const other = userId(search.with);
        if (other) parsed.with = other;
    }
    return parsed;
}

// ลิงก์เก่าอาจชี้คนที่ไม่อยู่บนกระดานแล้ว ให้ถอยไปชั้นที่ยังเปิดได้
export function resolveLevel(search: RelationSearch, onBoard: ReadonlySet<string>): RelationLevel {
    const { person, with: other } = search;
    if (!person || !onBoard.has(person)) return { level: 'server' };
    if (!other || other === person || !onBoard.has(other)) return { level: 'person', person };
    return { level: 'pair', person, with: other };
}
