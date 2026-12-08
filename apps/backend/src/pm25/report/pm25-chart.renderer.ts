import { createCanvas, type SKRSContext2D } from '@napi-rs/canvas';
import { pm25LevelInfo, roundPm25, type Pm25ForecastPoint } from '@notstack/shared';
import { fontString } from '../../common/canvas/fonts';

// ==========================================
// 📈 PM2.5 FORECAST CHART — วาดกราฟพยากรณ์ฝุ่น PM2.5 24 ชม. เป็น PNG ด้วย @napi-rs/canvas
// แสดงแถบสีเกณฑ์กรมควบคุมมลพิษไทย (ฟ้า/เขียว/เหลือง/ส้ม/แดง), เส้นเกณฑ์แจ้งเตือน และค่าสูงสุด
// ==========================================
const WIDTH = 1200;
const HEIGHT = 520;
const LEFT = 86;
const RIGHT = WIDTH - 48;
const TOP = 126;
const BOTTOM = 436;

const font = (weight: number, size: number) => fontString('kanit', weight, size);

const BANDS = [
    { min: 0, max: 15, color: 'rgba(14, 165, 233, 0.10)' },
    { min: 15, max: 25, color: 'rgba(34, 197, 94, 0.10)' },
    { min: 25, max: 37.5, color: 'rgba(234, 179, 8, 0.11)' },
    { min: 37.5, max: 75, color: 'rgba(249, 115, 22, 0.13)' },
    { min: 75, max: 500, color: 'rgba(239, 68, 68, 0.14)' },
];

function formatHourBangkok(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' });
}

function drawRoundedRect(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, r: number): void {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
}

function fitText(ctx: SKRSContext2D, text: string, maxWidth: number): string {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (ctx.measureText(`${text.slice(0, mid)}…`).width <= maxWidth) lo = mid;
        else hi = mid - 1;
    }
    return lo > 0 ? `${text.slice(0, lo)}…` : '…';
}

export interface Pm25ChartInput {
    locationName: string;
    stationName?: string | null;
    currentPm25: number | null;
    threshold: number;
    points: Pm25ForecastPoint[];
}

function drawPm25ForecastCanvas(input: Pm25ChartInput) {
    const canvas = createCanvas(WIDTH, HEIGHT);
    const ctx = canvas.getContext('2d');

    // พื้นหลังโทนมืดเข้ากับ Discord
    const bgGrad = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
    bgGrad.addColorStop(0, '#181A20');
    bgGrad.addColorStop(1, '#1E222B');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    const points = input.points.slice(0, 24);
    const current = input.currentPm25 ?? points[0]?.pm25 ?? 0;
    const level = pm25LevelInfo(current);

    const badgeW = 240;
    const badgeH = 66;
    const badgeX = RIGHT - badgeW;
    const badgeY = 26;
    const headerMaxW = badgeX - LEFT - 20;

    // หัวการ์ด (ตัดคำพร้อม … ไม่ให้ทับกับป้ายค่า PM2.5 ด้านขวา)
    ctx.fillStyle = '#F8FAFC';
    ctx.font = font(700, 30);
    ctx.fillText(fitText(ctx, `พยากรณ์ฝุ่น PM2.5 · ${input.locationName}`, headerMaxW), LEFT, 56);

    ctx.fillStyle = '#94A3B8';
    ctx.font = font(400, 18);
    const subtitle = input.stationName
        ? `สถานี: ${input.stationName}  |  พยากรณ์ 24 ชม. (Open-Meteo)`
        : 'พยากรณ์แนวโน้มฝุ่น PM2.5 รายชั่วโมง 24 ชม. ข้างหน้า (µg/m³)';
    ctx.fillText(fitText(ctx, subtitle, headerMaxW), LEFT, 86);

    // ป้ายค่าปัจจุบันมุมขวาบน
    drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 14);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.fill();
    ctx.strokeStyle = level.color;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = level.color;
    ctx.font = font(700, 28);
    ctx.textAlign = 'right';
    ctx.fillText(`${roundPm25(current)} µg/m³`, badgeX + badgeW - 18, badgeY + 34);
    ctx.fillStyle = '#CBD5E1';
    ctx.font = font(500, 15);
    ctx.fillText(level.labelTh, badgeX + badgeW - 18, badgeY + 55);
    ctx.textAlign = 'left';

    // กรอบกราฟ
    const plotW = RIGHT - LEFT;
    const plotH = BOTTOM - TOP;
    const values = points.map((p) => p.pm25);
    const maxVal = Math.max(85, input.threshold * 1.25, ...values, current);
    const yMax = Math.ceil(maxVal / 25) * 25;

    const toY = (v: number) => BOTTOM - (Math.max(0, Math.min(v, yMax)) / yMax) * plotH;

    // ระบายแถบสีเกณฑ์ฝุ่นไทย
    ctx.save();
    drawRoundedRect(ctx, LEFT, TOP, plotW, plotH, 12);
    ctx.clip();

    for (const band of BANDS) {
        if (band.min >= yMax) continue;
        const yTop = toY(Math.min(band.max, yMax));
        const yBot = toY(band.min);
        ctx.fillStyle = band.color;
        ctx.fillRect(LEFT, yTop, plotW, yBot - yTop);
    }

    // เส้นตารางแนวนอน
    const step = yMax <= 100 ? 25 : 50;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    for (let v = step; v < yMax; v += step) {
        const y = toY(v);
        ctx.beginPath();
        ctx.moveTo(LEFT, y);
        ctx.lineTo(RIGHT, y);
        ctx.stroke();
    }

    // เส้นประเกณฑ์แจ้งเตือน
    if (input.threshold > 0 && input.threshold < yMax) {
        const ty = toY(input.threshold);
        ctx.save();
        ctx.strokeStyle = '#F97316';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.moveTo(LEFT, ty);
        ctx.lineTo(RIGHT, ty);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = '#FDBA74';
        ctx.font = font(600, 15);
        ctx.fillText(`เกณฑ์แจ้งเตือน ${roundPm25(input.threshold)} µg/m³`, LEFT + 12, ty - 8);
    }

    // วาดกราฟเส้น
    if (points.length >= 2) {
        const coords = points.map((p, idx) => ({
            x: LEFT + 24 + (idx / (points.length - 1)) * (plotW - 48),
            y: toY(p.pm25),
            pm25: p.pm25,
            time: p.time,
        }));

        // พื้นที่ใต้เส้น
        const areaGrad = ctx.createLinearGradient(0, TOP, 0, BOTTOM);
        areaGrad.addColorStop(0, `${level.color}55`);
        areaGrad.addColorStop(1, `${level.color}05`);
        ctx.beginPath();
        ctx.moveTo(coords[0]!.x, BOTTOM);
        for (const c of coords) ctx.lineTo(c.x, c.y);
        ctx.lineTo(coords[coords.length - 1]!.x, BOTTOM);
        ctx.closePath();
        ctx.fillStyle = areaGrad;
        ctx.fill();

        // เส้นหลัก
        ctx.beginPath();
        ctx.moveTo(coords[0]!.x, coords[0]!.y);
        for (let i = 1; i < coords.length; i++) {
            const prev = coords[i - 1]!;
            const curr = coords[i]!;
            const midX = (prev.x + curr.x) / 2;
            ctx.quadraticCurveTo(prev.x, prev.y, midX, (prev.y + curr.y) / 2);
            if (i === coords.length - 1) ctx.lineTo(curr.x, curr.y);
        }
        ctx.strokeStyle = level.color;
        ctx.lineWidth = 3.5;
        ctx.stroke();

        // จุดทุก 3 ชั่วโมง + จุดสูงสุด
        let peakIdx = 0;
        for (let i = 1; i < coords.length; i++) {
            if (coords[i]!.pm25 > coords[peakIdx]!.pm25) peakIdx = i;
        }

        coords.forEach((c, idx) => {
            const isPeak = idx === peakIdx;
            if (idx % 3 !== 0 && !isPeak && idx !== coords.length - 1) return;
            const ptColor = pm25LevelInfo(c.pm25).color;
            ctx.beginPath();
            ctx.arc(c.x, c.y, isPeak ? 6 : 4, 0, Math.PI * 2);
            ctx.fillStyle = ptColor;
            ctx.fill();
            ctx.strokeStyle = '#181A20';
            ctx.lineWidth = 2;
            ctx.stroke();

            ctx.fillStyle = isPeak ? '#FFFFFF' : '#CBD5E1';
            ctx.font = font(isPeak ? 700 : 500, isPeak ? 15 : 13);
            ctx.textAlign = 'center';
            ctx.fillText(String(roundPm25(c.pm25)), c.x, Math.max(TOP + 20, c.y - 12));
        });
        ctx.textAlign = 'left';
    } else {
        ctx.fillStyle = '#94A3B8';
        ctx.font = font(500, 20);
        ctx.textAlign = 'center';
        ctx.fillText('ยังไม่มีข้อมูลพยากรณ์สำหรับพิกัดนี้', LEFT + plotW / 2, TOP + plotH / 2);
        ctx.textAlign = 'left';
    }

    ctx.restore();

    // เส้นกรอบนอกของกราฟ
    drawRoundedRect(ctx, LEFT, TOP, plotW, plotH, 12);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // แกน Y
    ctx.fillStyle = '#94A3B8';
    ctx.font = font(500, 14);
    ctx.textAlign = 'right';
    for (let v = 0; v <= yMax; v += step) {
        ctx.fillText(String(v), LEFT - 12, toY(v) + 5);
    }

    // แกน X (เวลา)
    ctx.textAlign = 'center';
    if (points.length >= 2) {
        points.forEach((p, idx) => {
            if (idx % 3 !== 0 && idx !== points.length - 1) return;
            const x = LEFT + 24 + (idx / (points.length - 1)) * (plotW - 48);
            ctx.fillText(formatHourBangkok(p.time), x, BOTTOM + 26);
        });
    }
    ctx.textAlign = 'left';

    // แถบคำอธิบายเกณฑ์ด้านล่าง
    const legendItems = [
        { label: '0–15 ดีมาก', color: '#0EA5E9' },
        { label: '15.1–25 ดี', color: '#22C55E' },
        { label: '25.1–37.5 ปานกลาง', color: '#EAB308' },
        { label: '37.6–75 เริ่มมีผลกระทบ', color: '#F97316' },
        { label: '>75 มีผลกระทบ', color: '#EF4444' },
    ];
    let lx = LEFT;
    const ly = HEIGHT - 22;
    ctx.font = font(500, 14);
    for (const item of legendItems) {
        ctx.beginPath();
        ctx.arc(lx + 6, ly - 5, 5, 0, Math.PI * 2);
        ctx.fillStyle = item.color;
        ctx.fill();
        ctx.fillStyle = '#CBD5E1';
        ctx.fillText(item.label, lx + 16, ly);
        lx += ctx.measureText(item.label).width + 38;
    }

    return canvas;
}

export function renderPm25ForecastChart(input: Pm25ChartInput): Buffer {
    return drawPm25ForecastCanvas(input).toBuffer('image/png');
}

export async function renderPm25ForecastChartAsync(input: Pm25ChartInput): Promise<Buffer> {
    return drawPm25ForecastCanvas(input).encode('png');
}
