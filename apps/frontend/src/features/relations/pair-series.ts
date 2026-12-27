import type { RelationLinkDetail } from '@notstack/shared';

// แปลงข้อมูลรายวันของคู่เป็นแท่งกราฟ (ไม่พึ่ง React เพื่อให้ทดสอบได้)
export interface PairBar {
    from: string;
    to: string;
    voiceMinutes: number;
    chatExchanges: number;
}

// คิดเป็น UTC บนสตริงวันที่ล้วนๆ เขตเวลาของเบราว์เซอร์จึงไม่มีผล
const addDays = (date: string, count: number) => new Date(Date.parse(date) + count * 86_400_000).toISOString().slice(0, 10);

export function pairBars(perDay: RelationLinkDetail['perDay'], days: number, today: string): PairBar[] {
    const start = addDays(today, 1 - days);
    const bars: PairBar[] = [];
    for (let to = today; to >= start; to = addDays(bars[0]!.from, -1)) {
        const from = days <= 31 ? to : days <= 120 ? addDays(to, -6) : `${to.slice(0, 7)}-01`;
        bars.unshift({ from: from < start ? start : from, to, voiceMinutes: 0, chatExchanges: 0 });
    }
    for (const day of perDay) {
        // ช่วงย้อนหลังแตะวันก่อนแท่งแรกได้บางส่วน จึงรวมเข้าแท่งแรกและขยายวันที่ของแท่งให้ครอบด้วย
        const bar = bars.findLast((b) => b.from <= day.date) ?? bars[0]!;
        if (day.date < bar.from) bar.from = day.date;
        bar.voiceMinutes += day.voiceMinutes;
        bar.chatExchanges += day.chatExchanges;
    }
    return bars;
}
