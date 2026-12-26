import { useEffect, useState, type CSSProperties } from 'react';
import { tr } from '@/lib/i18n';
import { countdownTo2027, isNewYearSeason } from '@/lib/new-year';
import './new-year.css';

// ==========================================
// 🎆 ธีมปีใหม่ 2027 (ชั่วคราว) — ท้องฟ้าเที่ยงคืน, พลุ, คอนเฟตติ, เส้นขอบฟ้าเมือง, เลข 2027 และนับถอยหลัง
// แสดงเองเฉพาะช่วงเทศกาล (ดู lib/new-year.ts) · อยากดูนอกช่วงเปิด /?festival=new-year
// จบเทศกาลแล้วเอาออก: ลบ new-year.tsx/.css, lib/new-year.ts, .new-year ใน index.css + ทุกที่ที่ import (landing-page, login, _app, top-bar, main)
// ==========================================

// ทับตัวแปรสีของ .landing ทั้งหน้า — ดู .ny-theme ใน new-year.css
export function newYearTheme() {
    return isNewYearSeason() ? 'ny-theme' : '';
}

// พลุ: [left %, top %, สี, delay s, ขนาด (% ของความกว้างเวที)]
const FIREWORKS = [
    [12, 20, '#ffd166', 0, 17],
    [30, 9, '#f472b6', -1.5, 11],
    [68, 11, '#a78bfa', -2.6, 13],
    [88, 24, '#67e8f9', -0.8, 16],
] as const;
const RAYS = Array.from({ length: 14 }, (_, index) => (index * 360) / 14);

// ค่าคูณแค่ให้กระจายดูสุ่มแต่ได้ผลเหมือนเดิมทุกครั้ง · delay ติดลบ = เปิดหน้ามาคอนเฟตติโปรยอยู่แล้ว
const CONFETTI_COLORS = ['#ffd166', '#f472b6', '#a78bfa', '#67e8f9', '#ffffff'];
const CONFETTI = Array.from({ length: 26 }, (_, index) => ({
    left: (index * 37) % 100,
    color: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
    duration: 6 + ((index * 29) % 6),
    delay: -((index * 53) % 12),
    drift: index % 2 ? 28 : -28,
}));

// ตึก: [x, กว้าง, สูง] บน viewBox 1200×200
const TOWERS = [
    [0, 70, 70],
    [74, 46, 112],
    [124, 60, 84],
    [188, 38, 150],
    [230, 74, 96],
    [308, 50, 66],
    [362, 60, 118],
    [426, 80, 58],
    [510, 54, 88],
    [568, 66, 62],
    [638, 48, 104],
    [690, 78, 72],
    [772, 44, 136],
    [820, 66, 90],
    [890, 52, 164],
    [946, 72, 80],
    [1022, 44, 122],
    [1070, 62, 74],
    [1136, 64, 108],
] as const;
const WINDOWS = TOWERS.flatMap(([x, width, height]) =>
    Array.from({ length: Math.floor(height / 18) }, (_, row) => ({
        x: x + 8 + ((row * 17 + x) % Math.max(1, width - 20)),
        y: 200 - height + 10 + row * 16,
    })),
);

// ฉากหลังของเวทีใน hero (กล่องแม่ต้องเป็น relative + overflow-hidden)
// calm = หลังเนื้อหาของ Dashboard: พื้นโปร่ง จางและช้ากว่า สีตามธีมสว่าง/มืด
export function NewYearSky({ calm = false }: { calm?: boolean }) {
    if (!isNewYearSeason()) return null;
    return (
        <div aria-hidden className={`ny-sky ${calm ? 'ny-calm' : ''} pointer-events-none absolute inset-0 -z-10 overflow-hidden`}>
            {FIREWORKS.map(([left, top, color, delay, size]) => (
                <svg
                    key={left}
                    viewBox="-50 -50 100 100"
                    className="ny-firework absolute -translate-1/2"
                    style={{ left: `${left}%`, top: `${top}%`, width: `${size}%`, '--ny-color': color, animationDelay: `${delay}s` } as CSSProperties}
                >
                    {RAYS.map((angle) => (
                        <g key={angle} transform={`rotate(${angle})`}>
                            <line y1="-16" y2="-38" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                            <circle cy="-45" r="1.8" fill="currentColor" />
                        </g>
                    ))}
                </svg>
            ))}
            <svg viewBox="0 0 1200 200" preserveAspectRatio="xMidYMax slice" className="ny-city absolute inset-x-0 bottom-0 h-[42%] w-full">
                {TOWERS.map(([x, width, height]) => (
                    <rect key={x} x={x} y={200 - height} width={width} height={height} rx="2" className="ny-tower" />
                ))}
                {WINDOWS.map(({ x, y }) => (
                    <rect key={`${x}-${y}`} x={x} y={y} width="5" height="6" fill="#ffd166" opacity="0.55" />
                ))}
            </svg>
            {CONFETTI.slice(calm ? 14 : 0).map((piece, index) => (
                <span
                    key={index}
                    className="ny-confetti absolute -top-3 h-2.5 w-1.5 rounded-[1px]"
                    style={
                        {
                            left: `${piece.left}%`,
                            background: piece.color,
                            animationDuration: `${piece.duration}s`,
                            animationDelay: `${piece.delay}s`,
                            '--ny-drift': `${piece.drift}px`,
                            '--ny-still': `${(index * 29) % 90}cqh`,
                        } as CSSProperties
                    }
                />
            ))}
        </div>
    );
}

// ไฟประดับห้อยใต้แถบบนของ Dashboard (กล่องแม่ต้องเป็น relative) — [x, y, สี] ต่อหนึ่งช่วงสาย 120px
const BULBS = [
    [15, 5, '#f5b32e'],
    [45, 9, '#ec4899'],
    [75, 9, '#8b5cf6'],
    [105, 5, '#22b8cf'],
] as const;
export function NewYearLights() {
    if (!isNewYearSeason()) return null;
    return (
        <svg aria-hidden className="pointer-events-none absolute inset-x-6 top-full h-3.5 w-[calc(100%-3rem)]">
            <pattern id="ny-lights" width="120" height="14" patternUnits="userSpaceOnUse">
                <path d="M0 0Q60 13 120 0" fill="none" stroke="currentColor" strokeOpacity="0.35" />
                {BULBS.map(([x, y, color], index) => (
                    <circle key={x} cx={x} cy={y} r="3" fill={color} className="ny-bulb" style={{ animationDelay: `${index * -0.8}s` }} />
                ))}
            </pattern>
            <rect width="100%" height="100%" fill="url(#ny-lights)" />
        </svg>
    );
}

const pad2 = (value: number) => String(value).padStart(2, '0');

// นับถอยหลังถึงเที่ยงคืน 1 ม.ค. 2027 เวลาไทย แล้วเปลี่ยนเป็นคำอวยพรเอง
export function NewYearCountdown({ className = '' }: { className?: string }) {
    const show = isNewYearSeason();
    const [left, setLeft] = useState(countdownTo2027);
    const ended = left === null;
    useEffect(() => {
        if (!show || ended) return;
        const timer = setInterval(() => setLeft(countdownTo2027()), 1000);
        return () => clearInterval(timer);
    }, [show, ended]);
    if (!show) return null;
    if (!left) return <p className={`font-bold text-[#ffd166] ${className}`}>{tr('landing.happyNewYear')}</p>;
    const clock = `${pad2(left.hours)}:${pad2(left.minutes)}:${pad2(left.seconds)}`;
    return (
        <p role="timer" className={className}>
            {tr('landing.newYearIn')}{' '}
            <span className="font-bold whitespace-nowrap text-[#ffd166] tabular-nums">
                {left.days > 0 && `${tr('landing.newYearDays', { days: left.days })} `}
                {clock}
            </span>
        </p>
    );
}
