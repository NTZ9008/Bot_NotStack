// 🎆 ช่วงปีใหม่ 2027 (ตามเวลาไทย) — ใช้ร่วมกันทั้งหน้า landing และป้ายแนะนำธีมใน Dashboard
// อยากดูนอกช่วงเปิด ?festival=new-year (?festival=<ชื่ออื่น> = ปิด) · วันที่ต้องตรงกับ public/theme-boot.js
const SHOW_FROM = '2026-12-26';
const SHOW_UNTIL = '2027-01-15';
const BANGKOK_OFFSET_MS = 7 * 3600_000;
const NEW_YEAR_2027 = Date.parse('2027-01-01T00:00:00+07:00');

export function isNewYearSeason() {
    const forced = new URLSearchParams(window.location.search).get('festival');
    if (forced) return forced === 'new-year';
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' }); // YYYY-MM-DD
    return today >= SHOW_FROM && today <= SHOW_UNTIL;
}

// เวลาที่เหลือถึงเที่ยงคืนปีใหม่ (ปัดวินาทีขึ้น จะได้ไม่ค้างที่ 0 ก่อนถึงจริง) — null = เข้าปี 2027 แล้ว
export function countdownTo2027(now = Date.now()) {
    if (now >= NEW_YEAR_2027) return null;
    const left = Math.ceil((NEW_YEAR_2027 - now) / 1000);
    return { days: Math.floor(left / 86400), hours: Math.floor(left / 3600) % 24, minutes: Math.floor(left / 60) % 60, seconds: left % 60 };
}

// ปีนี้ผ่านไปแล้วกี่เปอร์เซ็นต์ (0–99)
export function yearProgress(now = Date.now()) {
    const year = new Date(now + BANGKOK_OFFSET_MS).getUTCFullYear();
    const start = Date.UTC(year, 0, 1) - BANGKOK_OFFSET_MS;
    const end = Date.UTC(year + 1, 0, 1) - BANGKOK_OFFSET_MS;
    return { year, percent: Math.floor(((now - start) / (end - start)) * 100) };
}
