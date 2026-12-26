import type { SKRSContext2D } from '@napi-rs/canvas';
import { formatBaht, type FundReportCardData, type FundReportMemberRow } from '@notstack/shared';
import { fontString } from '../../common/canvas/fonts';
import { renderSurface } from '../../common/utils/render-surface';
import { getNewYearMascotSvg, resolveNewYearMascotStage, type NewYearMascotStage } from './new-year-mascot.svg';
import { drawPill, drawProgressTrack, fitText, loadSvgSprite, plainAmount, rgba, truncateText, type ReportThemeRenderer } from './report-theme.types';

// ==========================================
// 🎆 NEW YEAR 2027 THEME — การ์ดฉลองปีใหม่ ท้องฟ้าพลุเหนือเมืองกลางคืน + มาสคอตหมวกปาร์ตี้
// ==========================================
const WIDTH = 1020;
const PAD = 44;
const RADIUS = 22;

const X = {
    panel: '#231542',
    night: '#120A26',
    magenta: '#D6336C',
    white: '#FFFDF7',
    gold: '#FFD166',
    sky: '#9BE7F5',
    cream: '#F1E9FF',
    ink: '#0B0618',
    emeraldText: '#6EE7B7',
    muted: '#BDB2DA',
};

const titleFont = (weight: number, size: number) => fontString('kanit', weight, size);
const bodyFont = (weight: number, size: number) => fontString('sarabun', weight, size);

// พลุบาน: เส้นรัศมี + จุดที่ปลาย
function drawFirework(ctx: SKRSContext2D, cx: number, cy: number, r: number, color: string, alpha = 1): void {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = Math.max(1.2, r * 0.07);
    ctx.lineCap = 'round';
    const rays = r > 20 ? 14 : 8;
    for (let i = 0; i < rays; i++) {
        const angle = ((Math.PI * 2) / rays) * i;
        const dx = Math.cos(angle) * r;
        const dy = Math.sin(angle) * r;
        ctx.beginPath();
        ctx.moveTo(cx + dx * 0.32, cy + dy * 0.32);
        ctx.lineTo(cx + dx * 0.76, cy + dy * 0.76);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx + dx, cy + dy, Math.max(0.9, r * 0.055), 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.restore();
}

function drawFourPointStar(ctx: SKRSContext2D, cx: number, cy: number, r: number, color: string): void {
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.quadraticCurveTo(cx + r * 0.22, cy - r * 0.22, cx + r, cy);
    ctx.quadraticCurveTo(cx + r * 0.22, cy + r * 0.22, cx, cy + r);
    ctx.quadraticCurveTo(cx - r * 0.22, cy + r * 0.22, cx - r, cy);
    ctx.quadraticCurveTo(cx - r * 0.22, cy - r * 0.22, cx, cy - r);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

// นาฬิกานับถอยหลัง เข็มใกล้เที่ยงคืน
function drawMidnightClock(ctx: SKRSContext2D, cx: number, cy: number, r: number, color: string): void {
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = X.night;
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.38, cy - r * 0.42);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy - r * 0.66);
    ctx.stroke();
    ctx.restore();
}

// เส้นขอบฟ้าเมืองกลางคืนด้านล่างการ์ด: [x, กว้าง, สูง]
const TOWERS = [
    [0, 62, 52], [66, 40, 78], [110, 70, 44], [184, 36, 92], [224, 64, 58], [292, 48, 74], [344, 78, 46], [426, 42, 84], [472, 66, 54],
    [542, 50, 70], [596, 74, 48], [674, 38, 96], [716, 62, 60], [782, 46, 80], [832, 72, 50], [908, 40, 88], [952, 68, 58],
] as const;

function drawSkyline(ctx: SKRSContext2D, height: number): void {
    for (const [x, w, h] of TOWERS) {
        ctx.fillStyle = rgba('#3B1B73', 0.5);
        ctx.fillRect(x, height - h, w, h);
        ctx.fillStyle = rgba(X.gold, 0.3);
        for (let wy = height - h + 9; wy < height - 12; wy += 14) ctx.fillRect(x + 8 + ((wy * 7) % (w - 18)), wy, 4, 5);
    }
}

function drawGiftBox(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, boxColor: string, ribbonColor: string): void {
    ctx.save();
    ctx.fillStyle = boxColor;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 3);
    ctx.fill();
    ctx.fillStyle = ribbonColor;
    ctx.fillRect(x + w * 0.41, y, w * 0.18, h);
    ctx.fillRect(x, y + h * 0.4, w, h * 0.18);
    ctx.beginPath();
    ctx.arc(x + w * 0.36, y - 2, w * 0.16, 0, Math.PI * 2);
    ctx.arc(x + w * 0.64, y - 2, w * 0.16, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

function drawNewYearFrame(ctx: SKRSContext2D, height: number): void {
    ctx.save();
    ctx.fillStyle = X.night;
    ctx.fillRect(0, 0, WIDTH, height);

    // Subtle purple ambient glow
    const glow = ctx.createRadialGradient(WIDTH * 0.5, 220, 40, WIDTH * 0.5, 220, 560);
    glow.addColorStop(0, rgba('#5B2A9E', 0.55));
    glow.addColorStop(1, rgba(X.night, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, WIDTH, height);

    // เลขปีจางๆ กลางการ์ด
    ctx.fillStyle = rgba(X.gold, 0.05);
    ctx.font = titleFont(700, 360);
    ctx.textAlign = 'center';
    ctx.fillText('2027', WIDTH * 0.5, 620);
    ctx.textAlign = 'left';

    drawSkyline(ctx, height);

    // Margin fireworks & gold sparkles (kept cleanly outside central text areas)
    const bursts: [number, number, number, string, number][] = [
        [28, 160, 8, X.sky, 0.45],
        [WIDTH - 28, 190, 9, X.white, 0.45],
        [24, 340, 7, X.gold, 0.4],
        [WIDTH - 24, 380, 7, X.sky, 0.42],
        [26, height - 130, 8, X.sky, 0.45],
        [WIDTH - 26, height - 140, 9, X.gold, 0.45],
        [152, 34, 6, X.gold, 0.55],
        [WIDTH - 152, 34, 6, X.gold, 0.55],
    ];
    for (const [fx, fy, fr, fc, fa] of bursts) drawFirework(ctx, fx, fy, fr, fc, fa);

    const dots: [number, number, number, string][] = [
        [185, 24, 2.2, X.gold],
        [260, 30, 1.8, X.white],
        [340, 22, 2.0, X.sky],
        [WIDTH - 220, 26, 2.2, X.gold],
        [WIDTH - 310, 20, 1.8, X.white],
        [24, 248, 2.0, X.white],
        [WIDTH - 24, 272, 2.0, X.gold],
    ];
    for (const [dx, dy, dr, dc] of dots) {
        ctx.fillStyle = rgba(dc, 0.7);
        ctx.beginPath();
        ctx.arc(dx, dy, dr, 0, Math.PI * 2);
        ctx.fill();
    }

    // Subtle glowing fairy lights garland along the top border edge
    ctx.strokeStyle = rgba(X.gold, 0.35);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(140, 14);
    ctx.quadraticCurveTo(WIDTH / 2, 32, WIDTH - 140, 14);
    ctx.stroke();

    const bulbs = 11;
    for (let i = 1; i < bulbs; i++) {
        const t = i / bulbs;
        const bx = 140 + (WIDTH - 280) * t;
        const by = 14 + 4 * 18 * t * (1 - t) - 2;
        const bulbColor = i % 3 === 0 ? X.magenta : i % 2 === 0 ? X.sky : X.gold;
        ctx.fillStyle = rgba(bulbColor, 0.25);
        ctx.beginPath();
        ctx.arc(bx, by, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = bulbColor;
        ctx.beginPath();
        ctx.arc(bx, by, 3, 0, Math.PI * 2);
        ctx.fill();
    }

    // พลุที่มุมบนสองข้าง
    drawFirework(ctx, 58, 46, 44, X.gold, 0.75);
    drawFirework(ctx, WIDTH - 58, 46, 44, X.sky, 0.6);

    // Double gold inset border frame
    ctx.strokeStyle = rgba(X.gold, 0.72);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(12, 12, WIDTH - 24, height - 24, RADIUS - 6);
    ctx.stroke();

    ctx.strokeStyle = rgba(X.gold, 0.28);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(18, 18, WIDTH - 36, height - 36, RADIUS - 10);
    ctx.stroke();

    ctx.restore();
}

function drawFireworkSeparator(ctx: SKRSContext2D, y: number): void {
    const left = PAD;
    const right = WIDTH - PAD;
    const mid = WIDTH / 2;
    ctx.save();
    ctx.strokeStyle = rgba(X.gold, 0.42);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(mid - 26, y);
    ctx.moveTo(mid + 26, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    drawFirework(ctx, mid, y, 10, X.sky, 0.9);
    drawFourPointStar(ctx, mid - 18, y, 3.5, X.gold);
    drawFourPointStar(ctx, mid + 18, y, 3.5, X.gold);
    ctx.restore();
}

function drawMemberStatusIcon(ctx: SKRSContext2D, cx: number, cy: number, status: FundReportMemberRow['status']): void {
    ctx.save();
    if (status === 'paid') {
        drawFirework(ctx, cx, cy, 9, X.emeraldText);
    } else if (status === 'partial') {
        drawMidnightClock(ctx, cx, cy, 8, X.gold);
    } else {
        // ของขวัญปีใหม่ที่ยังไม่ได้ส่ง
        drawGiftBox(ctx, cx - 7, cy - 6, 14, 13, X.magenta, X.gold);
    }
    ctx.restore();
}

const MASCOT_CAPTION: Record<NewYearMascotStage, string> = {
    encouraging: 'เริ่มต้นส่งต่อความสุข!',
    cheerful: 'ปีใหม่ใกล้เข้ามาแล้ว!',
    excited: 'ใกล้ถึงเป้าหมายแล้วนะ!',
    celebration: 'ฉลองสำเร็จ 100%!',
};

export const ReportThemeNewYear2027: ReportThemeRenderer = {
    id: 'new-year-2027',
    async render(data: FundReportCardData, compact = false): Promise<Buffer> {
        const stage = resolveNewYearMascotStage(data.progressPct, data.isCompleted);
        const mascotImg = await loadSvgSprite(`new-year:${stage}`, getNewYearMascotSvg(stage));

        const headerH = 224;
        const sepH = 28;
        const progressH = 186;
        const statsH = 104;
        const gap = 18;
        const twoCol = data.members.length > 16;
        const ROW_H = twoCol ? 74 : 56;
        const SECTION_H = 38;

        const sections = [
            { label: `ยังไม่จ่าย · Unpaid (${data.unpaidCount})`, members: data.groups.unpaid, color: '#FCA5A5' },
            { label: `จ่ายบางส่วน · Partial (${data.partialCount})`, members: data.groups.partial, color: X.gold },
            { label: `จ่ายครบแล้ว · Paid (${data.paidCount})`, members: data.groups.paid, color: X.emeraldText },
        ].filter((s) => s.members.length > 0);

        const rowCountOf = (list: FundReportMemberRow[]) => (twoCol ? Math.ceil(list.length / 2) : list.length);
        const totalRows = sections.reduce((sum, s) => sum + rowCountOf(s.members), 0);
        const rosterHeaderH = 56;
        const membersH = data.members.length > 0 ? rosterHeaderH + sections.length * SECTION_H + totalRows * ROW_H + 16 : 112;
        const footerH = 66;
        const HEIGHT = 48 + headerH + sepH + progressH + gap + statsH + sepH + membersH + 26 + footerH;

        const { ctx, encode } = renderSurface(WIDTH, HEIGHT, compact);
        ctx.textBaseline = 'alphabetic';

        // 1. New Year Card Canvas & Decorations
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(0, 0, WIDTH, HEIGHT, RADIUS);
        ctx.clip();
        drawNewYearFrame(ctx, HEIGHT);
        ctx.restore();

        // 2. Header Section (Left Collection Info + Right Chibi Mascot Medallion)
        let y = 48;
        const innerW = WIDTH - PAD * 2;
        const mascotW = 244;
        const headerLeftW = innerW - mascotW - 22;

        // Top New Year & Status Badges
        const seasonalW = drawPill(ctx, PAD, y + 2, 26, 13, 'HAPPY NEW YEAR 2027  •  SEASONAL', {
            font: bodyFont(700, 11),
            bg: rgba(X.magenta, 0.85),
            border: rgba(X.gold, 0.7),
            textColor: X.white,
            padX: 12,
        });

        const statusColor = data.closed ? X.muted : data.isCompleted ? X.emeraldText : X.gold;
        drawPill(ctx, PAD + seasonalW + 10, y + 2, 26, 13, data.statusLabel, {
            font: titleFont(600, 12),
            bg: rgba(X.panel, 0.9),
            border: rgba(statusColor, 0.75),
            textColor: statusColor,
            padX: 12,
        });

        // Collection Title & Description
        const fittedTitle = fitText(ctx, (s) => titleFont(700, s), data.title, 34, 22, headerLeftW);
        ctx.textAlign = 'left';
        ctx.fillStyle = X.white;
        ctx.font = titleFont(700, fittedTitle.size);
        ctx.fillText(fittedTitle.text, PAD, y + 76);

        if (data.description) {
            ctx.fillStyle = X.cream;
            ctx.font = bodyFont(400, 16);
            ctx.fillText(truncateText(ctx, data.description, headerLeftW), PAD, y + 108);
        }

        // Header Greeting + Deadline & Rate Cards
        const greetingY = data.description ? y + 132 : y + 114;
        ctx.save();
        ctx.fillStyle = rgba(X.panel, 0.88);
        ctx.strokeStyle = rgba(X.gold, 0.45);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(PAD, greetingY, headerLeftW, 74, 14);
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        ctx.textAlign = 'left';
        ctx.fillStyle = X.gold;
        ctx.font = bodyFont(700, 12);
        ctx.fillText('NEW YEAR 2027 COLLECTION  •  รายละเอียดรอบเก็บเงิน', PAD + 16, greetingY + 24);

        ctx.fillStyle = X.white;
        ctx.font = titleFont(500, 15);
        const deadlineLine = `กำหนดส่ง: ${data.due.dateLabel}${data.due.remainingDaysLabel ? ` (${data.due.remainingDaysLabel})` : ''}  •  ยอดเก็บ: ${data.rateLabel}`;
        ctx.fillText(truncateText(ctx, deadlineLine, headerLeftW - 32), PAD + 16, greetingY + 53);

        // Right Chibi Mascot Medallion
        const mx = PAD + headerLeftW + 22;
        ctx.save();
        ctx.fillStyle = X.panel;
        ctx.strokeStyle = rgba(X.gold, 0.68);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(mx, y, mascotW, headerH - 6, 18);
        ctx.fill();
        ctx.stroke();

        // Inner festive gold arch
        ctx.strokeStyle = rgba(X.sky, 0.25);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(mx + 6, y + 6, mascotW - 12, headerH - 18, 14);
        ctx.stroke();
        ctx.restore();

        ctx.drawImage(mascotImg, mx + (mascotW - 186) / 2, y + 4, 186, 182);

        const captionText = MASCOT_CAPTION[stage];
        const captionFont = bodyFont(700, 11);
        ctx.font = captionFont;
        const captionPillW = Math.ceil(ctx.measureText(captionText).width + 24);
        drawPill(ctx, mx + (mascotW - captionPillW) / 2, y + headerH - 40, 24, 12, captionText, {
            font: captionFont,
            bg: X.night,
            border: rgba(X.gold, 0.65),
            textColor: X.gold,
            padX: 12,
        });

        y += headerH;
        drawFireworkSeparator(ctx, y + sepH / 2);
        y += sepH;

        // 3. Collection Progress Card (Purple/Gold Gradient Bar)
        ctx.save();
        ctx.fillStyle = X.panel;
        ctx.strokeStyle = rgba(X.gold, 0.6);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(PAD, y, innerW, progressH, 18);
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        const px = PAD + 28;
        const pw = innerW - 56;

        ctx.textAlign = 'left';
        ctx.fillStyle = X.sky;
        ctx.font = bodyFont(700, 13);
        ctx.fillText('ยอดเงินสะสมเทศกาล  •  FESTIVE COLLECTION PROGRESS', px, y + 32);

        drawPill(ctx, 0, y + 16, 30, 15, `${data.progressPct}% COMPLETE`, {
            font: titleFont(700, 13),
            bg: rgba(X.magenta, 0.88),
            border: X.gold,
            borderWidth: 1.4,
            textColor: X.white,
            padX: 14,
            alignRight: px + pw,
        });

        const collectedStr = plainAmount(data.collected);
        const fittedCollected = fitText(ctx, (s) => titleFont(700, s), collectedStr, 52, 34, pw - 220);
        ctx.save();
        ctx.shadowColor = rgba(X.gold, 0.35);
        ctx.shadowBlur = 12;
        ctx.fillStyle = X.gold;
        ctx.font = titleFont(700, fittedCollected.size);
        ctx.fillText(fittedCollected.text, px, y + 90);
        ctx.restore();

        const amtW = ctx.measureText(fittedCollected.text).width;
        ctx.fillStyle = X.white;
        ctx.font = titleFont(600, 20);
        ctx.fillText('บาท', px + amtW + 10, y + 86);
        const bahtW = ctx.measureText('บาท').width;

        ctx.fillStyle = X.cream;
        ctx.font = bodyFont(500, 17);
        ctx.fillText(
            truncateText(ctx, `/ เป้าหมาย ${formatBaht(data.target)}`, Math.max(0, pw - amtW - bahtW - 24)),
            px + amtW + bahtW + 22,
            y + 86,
        );

        // Festive Gradient Progress Bar with Firework Markers
        const barY = y + 114;
        const barH = 20;
        const barGrad = ctx.createLinearGradient(px, barY, px + pw, barY);
        barGrad.addColorStop(0, '#7C3AED');
        barGrad.addColorStop(0.55, '#D946EF');
        barGrad.addColorStop(1, X.gold);

        if (data.progressRatio > 0) {
            ctx.save();
            ctx.shadowColor = rgba(X.gold, Math.min(0.55, 0.15 + data.progressRatio * 0.4));
            ctx.shadowBlur = 14;
            drawProgressTrack(ctx, px, barY, pw, barH, data.progressRatio, X.ink, barGrad, 10);
            ctx.restore();
        } else {
            drawProgressTrack(ctx, px, barY, pw, barH, 0, X.ink, barGrad, 10);
        }

        ctx.save();
        ctx.strokeStyle = rgba(X.gold, 0.55);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(px, barY, pw, barH, 10);
        ctx.stroke();

        // Firework milestone markers along progress bar
        for (const tick of [0.25, 0.5, 0.75]) {
            const tx = px + pw * tick;
            const reached = data.progressRatio >= tick;
            drawFirework(ctx, tx, barY + barH / 2, 6, reached ? X.white : rgba(X.sky, 0.45), 1);
        }
        if (data.progressRatio > 0.03) {
            const tipX = Math.min(px + pw - 10, Math.max(px + 10, px + pw * data.progressRatio));
            drawFourPointStar(ctx, tipX, barY + barH / 2, 9, X.white);
        }
        ctx.restore();

        // Remaining balance strip
        ctx.textAlign = 'left';
        ctx.fillStyle = X.muted;
        ctx.font = bodyFont(500, 14);
        ctx.fillText(
            data.remaining > 0 ? `คงเหลือที่ต้องเก็บอีก ${formatBaht(data.remaining)}` : 'เก็บยอดครบตามเป้าหมาย 100% แล้ว!',
            px,
            y + 164,
        );
        ctx.textAlign = 'right';
        ctx.fillStyle = X.gold;
        ctx.font = bodyFont(700, 14);
        ctx.fillText(`จ่ายครบ ${data.paidCount} จาก ${data.memberCount} คน`, px + pw, y + 164);

        y += progressH + gap;

        // 4. Three Distinct Payment Statistic Panels (Outstanding / Paid Members / Collection Deadline)
        const statPanels = [
            {
                title: 'ยอดคงค้างรวม • OUTSTANDING',
                value: formatBaht(data.remaining),
                sub: data.outstandingMemberCount > 0 ? `ค้างชำระ ${data.outstandingMemberCount} คน · ${data.rateLabel}` : `เก็บครบทุกคนแล้ว · ${data.rateLabel}`,
                accent: X.magenta,
                valColor: data.remaining > 0 ? '#FCA5A5' : X.emeraldText,
                badge: 'gift' as const,
            },
            {
                title: 'สมาชิกที่จ่ายครบ • PAID MEMBERS',
                value: `${data.paidCount} / ${data.memberCount} คน`,
                sub: `ยังไม่จ่าย ${data.unpaidCount} คน · จ่ายบางส่วน ${data.partialCount} คน`,
                accent: '#2FA682',
                valColor: X.emeraldText,
                badge: 'firework' as const,
            },
            {
                title: 'กำหนดชำระ • DEADLINE',
                value: data.due.dateLabel,
                sub: data.due.remainingDaysLabel || (data.closed ? 'ปิดรับเงินแล้ว' : 'ไม่ได้กำหนดวันครบ'),
                accent: X.gold,
                valColor: data.due.tone === 'unpaid' ? '#FCA5A5' : X.gold,
                badge: 'star' as const,
            },
        ];

        const statGap = 16;
        const statW = (innerW - statGap * 2) / 3;
        statPanels.forEach((panel, idx) => {
            const sx = PAD + idx * (statW + statGap);
            ctx.save();
            ctx.fillStyle = X.panel;
            ctx.strokeStyle = rgba(panel.accent, 0.55);
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.roundRect(sx, y, statW, statsH, 16);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = panel.accent;
            ctx.fillRect(sx + 18, y, 56, 3);
            ctx.restore();

            if (panel.badge === 'gift') drawGiftBox(ctx, sx + statW - 34, y + 16, 16, 15, X.magenta, X.gold);
            else if (panel.badge === 'firework') drawFirework(ctx, sx + statW - 26, y + 24, 11, X.emeraldText);
            else drawFourPointStar(ctx, sx + statW - 26, y + 23, 9, X.gold);

            ctx.textAlign = 'left';
            ctx.fillStyle = X.cream;
            ctx.font = bodyFont(700, 11);
            ctx.fillText(truncateText(ctx, panel.title, statW - 56), sx + 18, y + 28);

            ctx.fillStyle = panel.valColor;
            ctx.font = titleFont(700, 23);
            ctx.fillText(truncateText(ctx, panel.value, statW - 36), sx + 18, y + 62);

            ctx.fillStyle = X.muted;
            ctx.font = bodyFont(400, 13);
            ctx.fillText(truncateText(ctx, panel.sub, statW - 36), sx + 18, y + 87);
        });

        y += statsH;
        drawFireworkSeparator(ctx, y + sepH / 2);
        y += sepH;

        // 5. Member Status Section
        ctx.save();
        ctx.fillStyle = X.panel;
        ctx.strokeStyle = rgba(X.gold, 0.48);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(PAD, y, innerW, membersH, 18);
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        const rx = PAD + 24;
        const rw = innerW - 48;

        ctx.textAlign = 'left';
        ctx.fillStyle = X.white;
        ctx.font = titleFont(600, 18);
        ctx.fillText('สถานะสมาชิก  •  Member List', rx, y + 35);

        let pillRight = rx + rw;
        for (const badge of [
            { text: `จ่ายครบ ${data.paidCount}`, bg: rgba('#10B981', 0.2), fg: X.emeraldText, border: rgba(X.emeraldText, 0.45) },
            { text: `บางส่วน ${data.partialCount}`, bg: rgba(X.gold, 0.16), fg: X.gold, border: rgba(X.gold, 0.45) },
            { text: `ยังไม่จ่าย ${data.unpaidCount}`, bg: rgba(X.magenta, 0.24), fg: '#FCA5A5', border: rgba(X.magenta, 0.55) },
        ]) {
            const pwBadge = drawPill(ctx, 0, y + 17, 24, 12, badge.text, {
                font: bodyFont(700, 11),
                bg: badge.bg,
                border: badge.border,
                textColor: badge.fg,
                padX: 10,
                alignRight: pillRight,
            });
            pillRight -= pwBadge + 8;
        }

        if (data.members.length === 0) {
            ctx.textAlign = 'center';
            ctx.fillStyle = X.muted;
            ctx.font = bodyFont(400, 15);
            ctx.fillText('ยังไม่มีรายชื่อสมาชิกในหัวข้อนี้', WIDTH / 2, y + 84);
        } else {
            let curY = y + rosterHeaderH;
            const colGap = 16;
            const colW = (rw - colGap) / 2;

            const drawSingleRow = (m: FundReportMemberRow, rx0: number, mw: number, top: number) => {
                const statusColor = m.status === 'paid' ? X.emeraldText : m.status === 'partial' ? X.gold : '#FCA5A5';
                const borderColor = m.status === 'paid' ? rgba(X.emeraldText, 0.3) : m.status === 'partial' ? rgba(X.gold, 0.35) : rgba(X.magenta, 0.42);
                const statusText = m.status === 'paid' ? 'จ่ายครบ' : m.status === 'partial' ? 'บางส่วน' : 'ยังไม่จ่าย';

                ctx.save();
                ctx.fillStyle = X.ink;
                ctx.strokeStyle = borderColor;
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                ctx.roundRect(rx0, top + 4, mw, ROW_H - 8, 12);
                ctx.fill();
                ctx.stroke();
                ctx.restore();

                const cy = top + ROW_H / 2;
                drawMemberStatusIcon(ctx, rx0 + 22, cy, m.status);

                const badgeW = 80;
                const oweW = 114;
                const amtWCol = 128;
                const barW = 152;
                const nameW = mw - 42 - badgeW - oweW - amtWCol - barW - 44;

                ctx.textBaseline = 'middle';
                ctx.textAlign = 'left';
                ctx.fillStyle = X.white;
                ctx.font = bodyFont(600, 15);
                ctx.fillText(truncateText(ctx, m.displayName, nameW), rx0 + 40, cy + 1);

                const barX = rx0 + 40 + nameW + 12;
                const fillBar = m.status === 'paid' ? '#2FA682' : m.status === 'partial' ? X.gold : X.magenta;
                drawProgressTrack(ctx, barX, cy - 4, barW - 42, 7, m.progressRatio, '#06030F', fillBar, 3.5);
                ctx.textAlign = 'right';
                ctx.fillStyle = X.muted;
                ctx.font = bodyFont(600, 12);
                ctx.fillText(`${m.progressPct}%`, barX + barW, cy + 1);

                const amtRight = barX + barW + 12 + amtWCol;
                ctx.fillStyle = X.cream;
                ctx.font = bodyFont(500, 14);
                ctx.fillText(truncateText(ctx, `${plainAmount(m.paid)} / ${plainAmount(m.target)} บ.`, amtWCol), amtRight, cy + 1);

                const oweRight = amtRight + 12 + oweW;
                ctx.fillStyle = m.remaining > 0 ? X.gold : X.emeraldText;
                ctx.font = bodyFont(700, 14);
                ctx.fillText(truncateText(ctx, m.remaining > 0 ? `ค้าง ${plainAmount(m.remaining)}` : 'ครบ 0 บ.', oweW), oweRight, cy + 1);

                drawPill(ctx, 0, cy - 12, 24, 12, statusText, {
                    font: bodyFont(700, 11),
                    bg: rgba(statusColor, 0.14),
                    border: rgba(statusColor, 0.45),
                    textColor: statusColor,
                    padX: 10,
                    alignRight: rx0 + mw - 12,
                });
                ctx.textBaseline = 'alphabetic';
            };

            const drawCompactRow = (m: FundReportMemberRow, rx0: number, mw: number, top: number) => {
                const statusColor = m.status === 'paid' ? X.emeraldText : m.status === 'partial' ? X.gold : '#FCA5A5';
                const borderColor = m.status === 'paid' ? rgba(X.emeraldText, 0.3) : m.status === 'partial' ? rgba(X.gold, 0.35) : rgba(X.magenta, 0.42);
                const statusText = m.status === 'paid' ? 'จ่ายครบ' : m.status === 'partial' ? 'บางส่วน' : 'ยังไม่จ่าย';

                ctx.save();
                ctx.fillStyle = X.ink;
                ctx.strokeStyle = borderColor;
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                ctx.roundRect(rx0, top + 4, mw, ROW_H - 8, 12);
                ctx.fill();
                ctx.stroke();
                ctx.restore();

                drawMemberStatusIcon(ctx, rx0 + 20, top + 24, m.status);

                const pillW = drawPill(ctx, 0, top + 13, 22, 11, statusText, {
                    font: bodyFont(700, 11),
                    bg: rgba(statusColor, 0.14),
                    border: rgba(statusColor, 0.45),
                    textColor: statusColor,
                    padX: 8,
                    alignRight: rx0 + mw - 12,
                });

                ctx.textBaseline = 'alphabetic';
                ctx.textAlign = 'left';
                ctx.fillStyle = X.white;
                ctx.font = bodyFont(600, 14);
                ctx.fillText(truncateText(ctx, m.displayName, mw - pillW - 56), rx0 + 36, top + 29);

                const barX = rx0 + 14;
                const barW = 90;
                const fillBar = m.status === 'paid' ? '#2FA682' : m.status === 'partial' ? X.gold : X.magenta;
                drawProgressTrack(ctx, barX, top + 49, barW, 6, m.progressRatio, '#06030F', fillBar, 3);

                ctx.fillStyle = X.muted;
                ctx.font = bodyFont(500, 12);
                ctx.fillText(`${plainAmount(m.paid)}/${plainAmount(m.target)} บ. (${m.progressPct}%)`, barX + barW + 10, top + 56);

                ctx.textAlign = 'right';
                ctx.fillStyle = m.remaining > 0 ? X.gold : X.emeraldText;
                ctx.font = bodyFont(700, 12);
                ctx.fillText(m.remaining > 0 ? `ค้าง ${plainAmount(m.remaining)}` : 'ครบ 0 บ.', rx0 + mw - 12, top + 56);
            };

            for (const section of sections) {
                drawFourPointStar(ctx, rx + 5, curY + 18, 4.5, section.color);
                ctx.textAlign = 'left';
                ctx.fillStyle = section.color;
                ctx.font = titleFont(600, 14);
                ctx.fillText(section.label, rx + 16, curY + 23);
                curY += SECTION_H;

                if (twoCol) {
                    for (let i = 0; i < section.members.length; i += 2) {
                        const left = section.members[i];
                        const right = section.members[i + 1];
                        if (left) drawCompactRow(left, rx, colW, curY);
                        if (right) drawCompactRow(right, rx + colW + colGap, colW, curY);
                        curY += ROW_H;
                    }
                } else {
                    for (const m of section.members) {
                        drawSingleRow(m, rx, rw, curY);
                        curY += ROW_H;
                    }
                }
            }
        }

        // 6. New Year Footer & Decorative Gifts
        drawGiftBox(ctx, PAD, HEIGHT - 60, 20, 17, X.magenta, X.gold);
        drawGiftBox(ctx, PAD + 26, HEIGHT - 56, 15, 13, '#7C3AED', X.magenta);
        drawGiftBox(ctx, WIDTH - PAD - 22, HEIGHT - 58, 19, 16, X.gold, X.magenta);

        ctx.strokeStyle = rgba(X.gold, 0.35);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(PAD, HEIGHT - 34);
        ctx.lineTo(WIDTH - PAD, HEIGHT - 34);
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.fillStyle = X.cream;
        ctx.font = bodyFont(600, 13);
        ctx.fillText('Happy New Year 2027 • สวัสดีปีใหม่  •  NotStack ระบบเก็บเงินตามเป้า', PAD, HEIGHT - 14);
        ctx.textAlign = 'right';
        ctx.fillStyle = X.gold;
        ctx.fillText(`อัปเดต ${data.generatedAtLabel}`, WIDTH - PAD, HEIGHT - 14);

        return encode();
    },
};
