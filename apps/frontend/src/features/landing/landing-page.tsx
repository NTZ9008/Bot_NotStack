import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ArrowUpRight, Check, Menu, X } from '@/components/icons';
import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { appInfoQuery, DEFAULT_BOT } from '@/api/app';
import { DiscordIcon } from '@/components/discord-icon';
import { usePageMeta } from '@/hooks/use-page-meta';
import { CommandSearch } from './command-search';
import { LoyKrathong, LoyKrathongRaft, loyKrathongCrew } from './festival/loy-krathong'; // 🪷 ชั่วคราว: ลบได้หลังเทศกาล (ดู festival/loy-krathong.tsx)
import { NewYearCountdown, NewYearSky, newYearTheme } from './festival/new-year'; // 🎆 ชั่วคราว: ลบได้หลังปีใหม่ (ดู festival/new-year.tsx)
import { FEATURE_GROUPS, TEAM } from './content';
import { FeatureIllustration } from './feature-illustrations';
import { GrowthSection } from './growth-chart';
import { HeroShowcase } from './hero-showcase';
import { LanguageToggle } from './language-toggle';
import { prefersReducedMotion, Reveal, useInView, useScrollProgress } from './reveal';
import { SystemStatus } from './system-status';
import './landing.css';
import crewGold from './mascot/crew-gold.webp';
import crewNavy from './mascot/crew-navy.webp';
import crewWhite from './mascot/crew-white.webp';
import headNavy from './mascot/head-navy.webp';
import headWhite from './mascot/head-white.webp';
import mascotKneel from './mascot/kneel.webp';
import mascotLaptop2 from './mascot/laptop-2.webp';
import mascotLaptop from './mascot/laptop.webp';
import mascotPockets from './mascot/pockets.webp';
import mascotPoint from './mascot/point.webp';
import mascotPresent from './mascot/present.webp';
import mascotSit from './mascot/sit.webp';
import mascotThumbs2 from './mascot/thumbs-up-2.webp';
import mascotThumbs3 from './mascot/thumbs-up-3.webp';
import mascotThumbs from './mascot/thumbs-up.webp';
import showcaseLevelUp from './showcase/level-up.webp';
import showcaseWeather from './showcase/weather.webp';
import showcaseWelcome from './showcase/welcome.webp';
import { byLang, tr } from '../../lib/i18n';

// ลูกโลกเป็นแค่ฉากหลัง — แยก chunk ไม่ให้ live-globe (+ zod ที่ติดมากับ @notstack/shared) ขวางการแสดงหน้าแรก
const LandingGlobe = lazy(() => import('@/features/live/live-globe').then((m) => ({ default: m.LandingGlobe })));

// ==========================================
// 🏠 หน้า landing (สาธารณะ) — แนะนำบอท ค้นหาคำสั่ง สถานะระบบ และทีมผู้พัฒนา
// โทนกรมท่าเข้ม + น้ำเงินไฟฟ้า: navbar ลอยด้านบน, hero เป็นเวทีมีมาสคอต 3 คน, หัว section มีตัวหนังสือลายน้ำ
// ==========================================

// ลำดับเดียวกับ section ในหน้า: รู้จัก → เริ่มใช้ → ใช้งาน → ความน่าเชื่อถือ → คนทำ
const NAV_LINKS = byLang(() => [
    { href: '#features', label: tr('section.navFeatures') },
    { href: '#start', label: tr('section.navStart') },
    { href: '#commands', label: tr('section.navCommands') },
    { href: '#status', label: tr('section.navStatus') },
    { href: '#growth', label: tr('section.navGrowth') },
    { href: '#team', label: tr('section.navTeam') },
]);

const SECTION_IDS = NAV_LINKS().map((link) => link.href.slice(1));

// ข้อความที่ค่อยๆ สว่างทีละคำตอนเลื่อนผ่าน
const MANIFESTO = byLang(() => tr('landing.manifesto').split(' '));

// การ์ดความสามารถแบบ bento (จอใหญ่ 6 คอลัมน์): กว้าง-แคบ / แคบ-กว้าง สลับกัน
const BENTO_SPANS = ['lg:col-span-4', 'lg:col-span-2', 'lg:col-span-2', 'lg:col-span-4'];

const STEPS = byLang(() => [
    { title: tr('servers.inviteBot'), text: tr('landing.stepInviteText') },
    { title: 'Login', text: tr('landing.stepLoginText') },
    { title: tr('landing.stepSetup'), text: tr('landing.stepSetupText') },
]);

const STEP_MS = 4500;

// ท่ามาสคอตของแต่ละขั้น (เรียงตาม STEPS): ชี้ชวนเชิญ → เปิดโน้ตบุ๊ก login → ตั้งค่า
const STEP_MASCOTS = [mascotPoint, mascotLaptop, mascotLaptop2];

// ขนาดจริงของรูป (กว้าง, สูง): จองที่ไว้ก่อนรูปโหลดเสร็จ หน้าจะได้ไม่ขยับ
const MASCOT_SIZES: Record<string, [number, number]> = {
    [mascotKneel]: [456, 876],
    [mascotLaptop]: [505, 1088],
    [mascotLaptop2]: [533, 1091],
    [mascotPockets]: [449, 1082],
    [mascotPoint]: [412, 1092],
    [mascotPresent]: [611, 1101],
    [mascotSit]: [476, 689],
    [mascotThumbs]: [450, 942],
    [mascotThumbs2]: [504, 937],
    [mascotThumbs3]: [464, 914],
};

// มาสคอต (ภาพตกแต่ง) — motion = ท่าเคลื่อนไหวตอนอยู่เฉยๆ, ชี้เมาส์แล้วเด้ง
function Mascot({
    src,
    motion = 'bob',
    delay = 0,
    eager = false,
    className = '',
}: {
    src: string;
    motion?: 'bob' | 'sway' | 'jump' | 'pop' | 'none';
    delay?: number;
    eager?: boolean;
    className?: string;
}) {
    const [width, height] = MASCOT_SIZES[src] ?? [];
    return (
        <img
            src={src}
            alt=""
            aria-hidden
            width={width}
            height={height}
            draggable={false}
            loading={eager ? 'eager' : 'lazy'}
            decoding="async"
            style={delay ? { animationDelay: `${delay}ms` } : undefined}
            className={`landing-mascot landing-mascot-${motion} ${className}`}
        />
    );
}

const pad2 = (value: number) => String(value).padStart(2, '0');

// ปุ่มเชิญบอท — ลิงก์มาจาก /version (null = บอทยังไม่ออนไลน์ / backend รุ่นเก่า)
function InviteButton({ inviteUrl, className = '', icon = <DiscordIcon /> }: { inviteUrl?: string | null; className?: string; icon?: ReactNode }) {
    const style = `inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-[transform,background-color] active:scale-[0.97] ${className}`;
    if (!inviteUrl) {
        return (
            <span aria-disabled title={tr('landing.botOffline')} className={`${style} cursor-not-allowed opacity-50`}>
                {icon} {tr('landing.addToDiscord')}
            </span>
        );
    }
    return (
        <a href={inviteUrl} target="_blank" rel="noopener noreferrer" className={`${style} hover:scale-[1.03]`}>
            {icon} {tr('landing.addToDiscord')}
        </a>
    );
}

function DashboardLink({ className = '' }: { className?: string }) {
    return (
        <Link
            to="/dashboard"
            className={`group inline-flex items-center justify-center gap-1.5 rounded-full border border-white/20 font-semibold transition-colors hover:border-white hover:bg-white hover:text-slate-950 ${className}`}
        >
            {tr('landing.openDashboard')}
            <ArrowUpRight className="size-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </Link>
    );
}

// หัว section ที่มีมาสคอตเป็นพิธีกร: มาสคอตยืนข้างๆ พูดผ่านกล่องคำพูด แล้วชื่อ section ตัวโต (flip = มาสคอตอยู่ขวา)
function SectionHead({
    eyebrow,
    title,
    accent,
    aside,
    host,
    say,
    flip = false,
}: {
    eyebrow: string;
    title: string;
    accent?: string;
    aside?: ReactNode;
    host: string;
    say: string;
    flip?: boolean;
}) {
    return (
        <div className={`relative isolate mb-12 flex items-end gap-3 sm:mb-16 sm:gap-8 ${flip ? 'flex-row-reverse text-right' : ''}`}>
            <p
                aria-hidden
                data-text={eyebrow}
                className="landing-watermark absolute inset-x-0 top-0 -z-10 text-center text-[clamp(3.5rem,13vw,10rem)] leading-none font-black tracking-[-0.04em] whitespace-nowrap uppercase select-none"
            />
            <Reveal from={flip ? 'right' : 'left'} className="shrink-0">
                <Mascot src={host} className="h-36 w-auto sm:h-48 lg:h-60" />
            </Reveal>
            <div className="min-w-0 flex-1 pb-3">
                <Reveal delay={150}>
                    <p
                        className={`landing-bubble ${flip ? 'landing-bubble-right' : ''} relative inline-block max-w-sm rounded-2xl bg-white px-4 py-2.5 text-left text-sm font-semibold text-slate-900 shadow-xl shadow-black/30 sm:text-base`}
                    >
                        {say}
                    </p>
                </Reveal>
                <Reveal delay={250}>
                    <p className="mt-5 font-mono text-xs tracking-[0.3em] text-[var(--ld-blue-ink)] uppercase">{eyebrow}</p>
                    <h2 className="mt-1.5 text-[clamp(2rem,5.5vw,3.75rem)] leading-tight font-black tracking-tight">
                        {title} {accent && <span className="text-[var(--ld-blue-ink)]">{accent}</span>}
                    </h2>
                    {aside && <p className={`mt-2 max-w-md text-pretty text-muted-foreground ${flip ? 'ml-auto' : ''}`}>{aside}</p>}
                </Reveal>
            </div>
        </div>
    );
}

function Marquee({ items, reverse, className = '' }: { items: string[]; reverse?: boolean; className?: string }) {
    // ทำซ้ำ 2 ชุดแล้วเลื่อนไปครึ่งหนึ่ง จะวนต่อกันได้ไม่สะดุด
    const row = items.flatMap((item) => [item, '✦']);
    return (
        <div className={`flex overflow-hidden whitespace-nowrap select-none ${className}`} aria-hidden>
            <div className={`landing-marquee flex shrink-0 gap-8 pr-8 ${reverse ? 'landing-marquee-reverse' : ''}`}>
                {[...row, ...row].map((item, index) => (
                    <span key={index} className={item === '✦' ? 'text-white/50' : undefined}>
                        {item}
                    </span>
                ))}
            </div>
        </div>
    );
}

// section ที่อยู่กลางจอตอนนี้ (ไว้ไฮไลต์ใน navbar)
function useActiveSection(ids: string[]) {
    const [active, setActive] = useState<string | null>(null);
    useEffect(() => {
        if (typeof IntersectionObserver === 'undefined') return;
        const observer = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) if (entry.isIntersecting) setActive(entry.target.id);
            },
            { rootMargin: '-45% 0px -50% 0px' },
        );
        for (const id of ids) {
            const element = document.getElementById(id);
            if (element) observer.observe(element);
        }
        return () => observer.disconnect();
    }, [ids]);
    return active;
}

// คลิกลิงก์ #section (navbar / โลโก้ / เมนูมือถือ) → เลื่อนแบบ smooth ไปหาเนื้อหา (คนที่ปิด animation จะกระโดดไปทันที)
// ไม่แก้ #hash ใน URL เพราะ router จะกระโดดไปที่ section ทันทีแล้วตัด smooth scroll ทิ้ง
function scrollToSection(event: MouseEvent) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[href^="#"]');
    const id = link?.getAttribute('href')?.slice(1);
    if (!id) return;
    const target = id === 'top' ? null : document.getElementById(id);
    if (id !== 'top' && !target) return;
    event.preventDefault();
    const behavior = prefersReducedMotion() ? 'auto' : 'smooth';
    if (target) target.scrollIntoView({ behavior, block: 'start' });
    else window.scrollTo({ top: 0, behavior });
}

// navbar แถบเดียวลอยด้านบน: โลโก้หัวมาสคอต + เมนู (ไฮไลต์ section ปัจจุบัน) + ปุ่มเชิญที่หัวมาสคอตโบกตอนชี้
// บนสุดของหน้าโปร่งใส เลื่อนลงแล้วเป็นกระจกฝ้า · จอเล็กมีปุ่มเปิดแผงเมนู · ขอบล่างเป็นแถบความคืบหน้าการเลื่อน
function TopNav({ active, botName, inviteUrl }: { active: string | null; botName: string; inviteUrl?: string | null }) {
    const [open, setOpen] = useState(false);
    // กดลิงก์ในเมนูแล้วปิดแผง (การเลื่อนไป section ทำที่ scrollToSection)
    const closeMenu = () => setOpen(false);
    const [scrolled, setScrolled] = useState(false);
    const progressRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        // เขียน transform ลง element ตรงๆ ไม่ต้อง re-render ทุกครั้งที่เลื่อน
        const update = () => {
            const max = document.documentElement.scrollHeight - window.innerHeight;
            progressRef.current?.style.setProperty('transform', `scaleX(${max > 0 ? Math.min(window.scrollY / max, 1) : 0})`);
            setScrolled(window.scrollY > 24);
        };
        update();
        window.addEventListener('scroll', update, { passive: true });
        window.addEventListener('resize', update);
        return () => {
            window.removeEventListener('scroll', update);
            window.removeEventListener('resize', update);
        };
    }, []);

    useEffect(() => {
        if (!open) return;
        const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);

    const linkClass = (href: string, mobile = false) =>
        `${mobile ? 'rounded-xl px-4 py-3 font-semibold' : 'rounded-lg px-3.5 py-2'} text-sm transition-colors ${
            active === href.slice(1)
                ? 'bg-[var(--ld-blue)] text-white shadow-lg shadow-[var(--ld-blue)]/30'
                : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
        }`;

    return (
        <header className="fixed inset-x-0 top-0 z-50 px-3 pt-3 sm:px-6">
            <nav
                aria-label={tr('landing.pageSections')}
                className={`relative mx-auto max-w-6xl rounded-2xl border transition-[background-color,border-color,box-shadow] duration-300 ${
                    scrolled || open ? 'border-white/12 bg-[var(--ld-card)]/85 shadow-2xl shadow-black/40 backdrop-blur-xl' : 'border-transparent'
                }`}
            >
                <div className="flex h-16 items-center gap-2 px-2.5">
                    <a href="#top" onClick={closeMenu} className="landing-brand group flex shrink-0 items-center gap-2.5 rounded-xl pr-2">
                        <span className="grid size-11 place-items-end overflow-hidden rounded-xl bg-gradient-to-br from-[var(--ld-blue-hi)] to-[var(--ld-blue-deep)] ring-1 ring-white/20">
                            <img
                                src={headWhite}
                                alt=""
                                className="size-11 translate-y-1 transition-transform duration-300 group-hover:translate-y-0 group-hover:scale-110"
                            />
                        </span>
                        <span className="leading-none">
                            <span className="block text-[15px] font-black tracking-tight">{botName}</span>
                            <span className="mt-1 block font-mono text-[10px] tracking-[0.25em] text-[var(--ld-blue-ink)] uppercase">Discord bot</span>
                        </span>
                    </a>

                    <div className="mx-auto hidden items-center gap-0.5 rounded-xl bg-white/[0.04] p-1 whitespace-nowrap lg:flex">
                        {NAV_LINKS().map((link) => (
                            <a key={link.href} href={link.href} className={linkClass(link.href)}>
                                {link.label}
                            </a>
                        ))}
                    </div>

                    <div className="ml-auto flex shrink-0 items-center gap-1.5 lg:ml-0">
                        <LanguageToggle />
                        <Link to="/dashboard" className="hidden rounded-xl px-3 py-2 text-sm text-slate-300 hover:text-white sm:block">
                            Dashboard
                        </Link>
                        {/* จอเล็กมาก ปุ่มเชิญย้ายไปอยู่ในแผงเมนู ไม่ให้แถบล้นจอ */}
                        <span className="hidden sm:block">
                            <InviteButton
                                inviteUrl={inviteUrl}
                                icon={<img src={headNavy} alt="" className="landing-nav-head size-7 rounded-full bg-white/20" />}
                                className="group h-10 bg-[var(--ld-blue)] pr-4 pl-1.5 text-sm text-white hover:bg-[var(--ld-blue-hi)]"
                            />
                        </span>
                        <button
                            type="button"
                            onClick={() => setOpen((value) => !value)}
                            aria-expanded={open}
                            aria-controls="landing-menu"
                            aria-label={open ? tr('landing.closeMenu') : tr('landing.openMenu')}
                            className="grid size-10 place-items-center rounded-xl text-slate-200 hover:bg-white/10 lg:hidden"
                        >
                            {open ? <X className="size-5" /> : <Menu className="size-5" />}
                        </button>
                    </div>
                </div>

                {open && (
                    <div id="landing-menu" className="flex items-end gap-3 overflow-hidden border-t border-white/10 px-3 pt-3 lg:hidden">
                        <div className="grid flex-1 grid-cols-2 gap-2 pb-4">
                            {NAV_LINKS().map((link) => (
                                <a key={link.href} href={link.href} onClick={closeMenu} className={`bg-white/[0.04] ${linkClass(link.href, true)}`}>
                                    {link.label}
                                </a>
                            ))}
                            <InviteButton inviteUrl={inviteUrl} className="col-span-2 h-12 bg-[var(--ld-blue)] text-sm text-white sm:hidden" />
                            <Link
                                to="/dashboard"
                                onClick={closeMenu}
                                className="col-span-2 rounded-xl border border-white/15 px-4 py-3 text-center text-sm font-semibold hover:bg-white/10"
                            >
                                {tr('landing.openDashboardArrow')}
                            </Link>
                        </div>
                        <Mascot src={mascotPresent} motion="pop" className="h-44 w-auto shrink-0 -scale-x-100" />
                    </div>
                )}

                <div aria-hidden className="absolute inset-x-4 bottom-0 h-0.5 overflow-hidden rounded-full">
                    <div ref={progressRef} className="h-full origin-left scale-x-0 bg-gradient-to-r from-[var(--ld-blue)] to-[var(--ld-blue-ink)]" />
                </div>
            </nav>
        </header>
    );
}

// ฟีเจอร์เด่นที่มาสคอตถืออยู่ — ภาพจริงจาก renderer ของ backend (วาดด้วยข้อมูลตัวอย่าง) + ป้ายชื่อฟีเจอร์
function HeldCard({ src, label, className }: { src: string; label: string; className: string }) {
    return (
        <figure
            aria-hidden
            className={`absolute z-20 rounded-xl border border-white/20 bg-[var(--ld-card)]/90 p-1 shadow-2xl shadow-black/50 backdrop-blur ${className}`}
        >
            <img src={src} alt="" className="w-full rounded-lg" />
            <figcaption className="absolute -top-3 left-3 rounded-full bg-[var(--ld-blue)] px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap text-white shadow-lg">
                {label}
            </figcaption>
        </figure>
    );
}

// สามคนยืนบนเวที แต่ละคนโชว์ฟีเจอร์เด่นของตัวเอง:
// ซ้ายชูนิ้วให้การ์ดเลเวลอัป · กลางถือป้ายการ์ดต้อนรับไว้หน้าอก · ขวากอดอกยืนข้างกราฟพยากรณ์อากาศ
// ตำแหน่งการ์ดเป็น % ของภาพมาสคอต จะได้อยู่ที่มือเสมอไม่ว่ามาสคอตสูงเท่าไร (จอเล็ก การ์ดของคนข้างๆ ย้ายไปลอยเหนือหัว ไม่งั้นล้นจอ)
const HERO_CREW = byLang(() => [
    {
        src: crewGold,
        mirror: false,
        center: false,
        delay: 250,
        idle: -1300,
        card: {
            src: showcaseLevelUp,
            label: tr('landing.cardLevels'),
            className: 'bottom-[101%] left-0 w-28 -rotate-6 md:right-[94%] md:bottom-[64%] md:left-auto md:w-36 lg:w-64',
        },
    },
    {
        src: crewWhite,
        mirror: false,
        center: true,
        delay: 100,
        idle: 0,
        card: { src: showcaseWelcome, label: tr('landing.cardWelcome'), className: 'top-[38%] left-1/2 w-[150%] -translate-x-1/2 rotate-2' },
    },
    {
        src: crewNavy,
        mirror: false,
        center: false,
        delay: 400,
        idle: -2600,
        card: {
            src: showcaseWeather,
            label: tr('landing.cardWeather'),
            className: 'right-0 bottom-[101%] w-28 rotate-6 md:right-auto md:bottom-[56%] md:left-[94%] md:w-36 lg:w-64',
        },
    },
]);

function Hero({ inviteUrl }: { inviteUrl?: string | null }) {
    const festivalCrew = loyKrathongCrew(); // 🪷 ชั่วคราว: ชุดเทศกาล (null นอกช่วงเทศกาล)
    return (
        <section className="landing-grain relative isolate flex min-h-svh flex-col overflow-hidden pt-24">
            {/* พื้นหลังแบบเวที: ไฟส่องจากบน + วงคลื่นรอบตัวมาสคอต + พื้นเวทีเส้นตารางแบบมีมุมมอง */}
            <div aria-hidden className="landing-stage-light absolute inset-0 -z-10" />
            <div
                aria-hidden
                className="landing-stage-rings absolute bottom-[-40%] left-1/2 -z-10 aspect-square w-[170vw] -translate-x-1/2 md:w-[min(110vw,90rem)]"
            />
            <div aria-hidden className="landing-stage-floor absolute -inset-x-1/2 bottom-0 -z-10 h-[45%]" />
            {/* 🪷 ชั่วคราว: ลบได้หลังเทศกาล */}
            <LoyKrathong />
            <NewYearSky />
            <NewYearCountdown className="relative z-10 mb-4 text-center" />
            <div className="relative z-10 mx-auto max-w-4xl px-4 text-center">
                <Reveal delay={100}>
                    <h1 className="text-[clamp(2.2rem,5.5vw,3.75rem)] leading-[1.1] font-black tracking-tight">
                        {tr('landing.heroTitle')} <span className="whitespace-nowrap text-[var(--ld-blue-ink)]">{tr('landing.heroTitleAccent')}</span>
                    </h1>
                </Reveal>
                <Reveal delay={200}>
                    <p className="mx-auto mt-4 max-w-2xl text-pretty text-slate-300 sm:text-lg">
                        {tr('landing.heroLead')} <span className="text-white">{tr('landing.heroLeadAccent')}</span>
                    </p>
                </Reveal>
                <Reveal delay={300} className="mt-6 flex flex-wrap justify-center gap-3">
                    <InviteButton
                        inviteUrl={inviteUrl}
                        className="h-12 bg-[var(--ld-blue)] px-6 text-white shadow-lg shadow-[var(--ld-blue)]/40 hover:bg-[var(--ld-blue-hi)]"
                    />
                    <DashboardLink className="h-12 px-6" />
                </Reveal>
            </div>
            {/* เวที: สามคนยืนด้วยกัน + การ์ดผลงานลอยรอบๆ */}
            <div className="relative mx-auto mt-2 flex min-h-[18rem] w-full max-w-6xl flex-1 items-end justify-center px-4 md:min-h-[30rem]">
                <p
                    aria-hidden
                    data-text="NotStack"
                    className={`${newYearTheme() ? 'ny-year' : 'landing-watermark'} absolute inset-x-0 top-[6%] -z-10 text-center text-[clamp(5rem,19vw,17rem)] leading-none font-black tracking-[-0.06em] whitespace-nowrap uppercase select-none`}
                >
                    {newYearTheme() && '2027'}
                </p>
                {/* วงไฟใต้เท้า */}
                <div
                    aria-hidden
                    className="absolute bottom-0 left-1/2 -z-10 h-20 w-[min(92%,46rem)] -translate-x-1/2 rounded-[50%] bg-[var(--ld-blue)]/50 blur-2xl"
                />

                {/* 🪷 ชั่วคราว: ช่วงลอยกระทงให้มาสคอตยืนบนกระทงยักษ์ — หลังเทศกาลถอด wrapper นี้ออก */}
                <LoyKrathongRaft>
                    <div className="flex items-end">
                        {HERO_CREW().map((crew, index) => (
                            <Reveal key={crew.src} delay={crew.delay} className={crew.center ? 'z-10 -mx-1 sm:mx-2' : ''}>
                                {/* ขยับขึ้นลงทั้งตัวพร้อมการ์ด ให้ดูเหมือนถืออยู่จริง */}
                                <div className="landing-mascot-bob relative" style={{ animationDelay: `${crew.idle}ms` }}>
                                    <Mascot
                                        src={festivalCrew?.[index] ?? crew.src}
                                        motion="none"
                                        eager
                                        className={`w-auto object-contain object-bottom [aspect-ratio:auto_0.345] ${crew.mirror ? '-scale-x-100' : ''} ${
                                            crew.center ? 'h-[clamp(16rem,56svh,40rem)]' : 'h-[clamp(14.5rem,51svh,36rem)]'
                                        }`}
                                    />
                                    {/* ช่วงเทศกาลคนกลางถือของอยู่ (โคม) ไม่ให้ป้ายบัง */}
                                    {!(festivalCrew && crew.center) && <HeldCard {...crew.card} />}
                                </div>
                            </Reveal>
                        ))}
                    </div>
                </LoyKrathongRaft>
            </div>
        </section>
    );
}

// mount ของข้างในเมื่อเลื่อนมาถึง (ภาพที่มี animation ตามเวลา จะได้เริ่มเล่นตอนคนเห็นจริงๆ)
function WhenVisible({ children, className = '' }: { children: ReactNode; className?: string }) {
    const [ref, inView] = useInView<HTMLDivElement>(0.25);
    return (
        <div ref={ref} className={className}>
            {inView ? children : null}
        </div>
    );
}

// ตัวอย่างข้อความจริงที่บอทส่งเข้าเซิร์ฟ
function LiveShowcase({ botName, botAvatar }: { botName: string; botAvatar: string }) {
    return (
        <section className="px-4 pb-24 sm:px-8 sm:pb-32">
            <div className="mx-auto grid max-w-6xl items-center gap-14 lg:grid-cols-2">
                <Reveal>
                    <p className="font-mono text-xs tracking-[0.3em] text-[var(--ld-blue-ink)] uppercase">Every morning · 07:00</p>
                    <h2 className="mt-4 text-[clamp(3rem,8vw,6rem)] leading-none font-black tracking-tight">
                        {tr('landing.morningTitle')}
                        <br />
                        <span className="text-[var(--ld-blue-ink)]">{tr('landing.morningTitleAccent')}</span>
                    </h2>
                    <p className="mt-6 max-w-sm text-lg text-pretty text-slate-300">{tr('landing.morningLead')}</p>
                </Reveal>
                <WhenVisible className="flex min-h-[32rem] justify-center lg:justify-end">
                    <div className="w-full max-w-md rounded-[1.75rem] bg-white/10 p-2.5 shadow-2xl shadow-black/50 ring-1 ring-white/20 lg:[transform:perspective(1400px)_rotateY(-10deg)_rotateX(4deg)]">
                        <HeroShowcase botName={botName} botAvatar={botAvatar} />
                    </div>
                </WhenVisible>
            </div>
        </section>
    );
}

// แถบน้ำเงินเอียงเหมือนเทปแปะ: ลายน้ำตัวโต + ชื่อความสามารถวิ่งสวนกัน
function FeatureBand({ names }: { names: string[] }) {
    const half = Math.ceil(names.length / 2);
    return (
        <section
            aria-label={tr('landing.allFeatures')}
            className="landing-band landing-grain relative isolate overflow-hidden bg-[var(--ld-blue)] py-20 text-white [--outline-fill:var(--ld-blue)]"
        >
            <p
                aria-hidden
                data-text="All-in-one"
                className="landing-watermark absolute inset-x-0 top-1/2 -z-10 -translate-y-1/2 text-center text-[clamp(4rem,17vw,15rem)] leading-none font-black tracking-[-0.05em] whitespace-nowrap uppercase [-webkit-text-stroke-color:rgb(255_255_255/0.18)]"
            />
            <div className="space-y-4 text-[clamp(1.4rem,3.5vw,2.6rem)] font-black tracking-tight">
                <Marquee items={names.slice(0, half)} />
                <Marquee items={names.slice(half)} reverse className="text-white/55" />
            </div>
        </section>
    );
}

// ข้อความตัวใหญ่กลางจอ ค้างไว้ (sticky) แล้วคำค่อยๆ สว่างตามที่เลื่อน — คำล่าสุดเป็นสีน้ำเงิน
function Manifesto() {
    const [ref, progress] = useScrollProgress<HTMLElement>();
    const lit = Math.round(progress * (MANIFESTO().length + 1));
    return (
        <section id="manifesto" ref={ref} className="relative h-[220svh]">
            <div className="sticky top-0 flex h-svh items-center px-4 sm:px-8">
                <p className="mx-auto max-w-6xl text-[clamp(2.2rem,6.5vw,6rem)] leading-[1.15] font-black tracking-tight">
                    {MANIFESTO().map((word, index) => (
                        <span
                            key={word}
                            className={`transition-colors duration-300 motion-reduce:transition-none ${
                                index === lit - 1 ? 'text-[var(--ld-blue-ink)]' : index < lit ? 'text-white' : 'text-white/40'
                            }`}
                        >
                            {word}{' '}
                        </span>
                    ))}
                </p>
            </div>
        </section>
    );
}

function Features({ botName, botAvatar }: { botName: string; botAvatar: string }) {
    return (
        <div className="grid gap-5 lg:grid-cols-6">
            {FEATURE_GROUPS().map((group, index) => {
                const wide = BENTO_SPANS[index % BENTO_SPANS.length] === 'lg:col-span-4';
                return (
                    <Reveal
                        as="div"
                        key={group.id}
                        delay={(index % 2) * 120}
                        className={`group relative grid gap-8 overflow-hidden rounded-[1.75rem] border border-white/10 bg-[var(--ld-card)] p-6 hover:border-[var(--ld-blue)] sm:p-8 ${BENTO_SPANS[index % BENTO_SPANS.length]} ${wide ? 'xl:grid-cols-2 xl:items-center' : ''}`}
                    >
                        {/* แสงน้ำเงินมุมบนซ้าย */}
                        <div aria-hidden className="pointer-events-none absolute -top-24 -left-24 size-64 rounded-full bg-[var(--ld-blue)]/25 blur-3xl" />
                        <div className="relative">
                            <span className="inline-flex rounded-full bg-[var(--ld-blue)] px-3 py-1 font-mono text-xs font-semibold text-white">
                                {pad2(index + 1)}
                            </span>
                            <h3 className="mt-4 text-[clamp(1.75rem,3.5vw,2.5rem)] leading-tight font-black tracking-tight">{group.label}</h3>
                            <p className="mt-1 text-slate-300">{group.intro}</p>
                            <ul className={`mt-6 grid gap-x-6 gap-y-4 ${wide ? 'sm:grid-cols-2 xl:grid-cols-1' : ''}`}>
                                {group.features.map((feature) => (
                                    <li key={feature.title} className="flex gap-2.5">
                                        <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-[var(--ld-blue-ink)]" />
                                        <div>
                                            <p className="font-semibold">{feature.title}</p>
                                            <p className="text-sm text-pretty text-slate-400">{feature.description}</p>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        </div>
                        <div className="relative min-w-0">
                            <FeatureIllustration group={group.id} botName={botName} botAvatar={botAvatar} />
                        </div>
                    </Reveal>
                );
            })}
        </div>
    );
}

// ภาพจำลองเล็กๆ ของแต่ละขั้น
function StepMock({ step, botName, botAvatar }: { step: number; botName: string; botAvatar: string }) {
    const box = 'w-full max-w-sm rounded-2xl bg-[#313338] p-5 text-sm text-slate-200 shadow-2xl shadow-black/40';
    if (step === 0) {
        return (
            <div className={box}>
                <div className="flex items-center gap-3">
                    <img src={botAvatar} alt="" className="size-12 rounded-full" />
                    <div>
                        <p className="font-bold text-white">{botName}</p>
                        <p className="text-xs text-slate-400">{tr('landing.oauthWantsToJoin')}</p>
                    </div>
                </div>
                <p className="mt-5 text-xs font-semibold text-slate-400 uppercase">{tr('landing.oauthAddToServer')}</p>
                <div className="mt-1.5 rounded-md bg-[#1e1f22] px-3 py-2">{tr('landing.oauthMyServer')}</div>
                <div className="mt-5 rounded-md bg-[#5865F2] py-2 text-center font-semibold text-white">{tr('landing.oauthContinue')}</div>
            </div>
        );
    }
    if (step === 1) {
        return (
            <div className={`${box} text-center`}>
                <p className="text-lg font-bold text-white">Dashboard</p>
                <p className="mt-1 text-xs text-slate-400">{tr('landing.oauthNoSignup')}</p>
                <div className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#5865F2] px-5 py-2.5 font-semibold text-white">
                    <DiscordIcon /> {tr('login.logInWithDiscord')}
                </div>
            </div>
        );
    }
    return (
        <div className={`${box} space-y-3`}>
            {[tr('welcome.welcomeCards'), tr('landing.levelsXp'), tr('landing.featWeather')].map((name, index) => (
                <div key={name} className="flex items-center justify-between rounded-lg bg-[#2b2d31] px-3 py-2.5">
                    <span>{name}</span>
                    <span className={`flex h-5 w-9 items-center rounded-full p-0.5 ${index < 2 ? 'justify-end bg-[var(--ld-blue)]' : 'bg-slate-600'}`}>
                        <span className="size-4 rounded-full bg-white" />
                    </span>
                </div>
            ))}
        </div>
    );
}

// ขั้นตอนเริ่มใช้: รายการซ้าย (มีแถบนับเวลาเลื่อนขั้นเอง) + ภาพขั้นที่เลือกด้านขวา
function Steps({ botName, botAvatar }: { botName: string; botAvatar: string }) {
    const [ref, inView] = useInView<HTMLDivElement>(0.3);
    const [active, setActive] = useState(0);
    const auto = inView && !prefersReducedMotion();

    useEffect(() => {
        if (!auto) return;
        const timer = setTimeout(() => setActive((current) => (current + 1) % STEPS().length), STEP_MS);
        return () => clearTimeout(timer);
    }, [auto, active]);

    return (
        <div ref={ref} className="grid gap-6 lg:grid-cols-[minmax(0,24rem)_1fr]">
            <ol className="space-y-3">
                {STEPS().map((step, index) => (
                    <li key={step.title}>
                        <button
                            type="button"
                            onClick={() => setActive(index)}
                            aria-current={index === active ? 'step' : undefined}
                            className={`relative w-full overflow-hidden rounded-2xl border p-5 text-left transition-colors ${
                                index === active ? 'border-[var(--ld-blue)] bg-[var(--ld-card)]' : 'border-white/10 hover:bg-white/[0.03]'
                            }`}
                        >
                            <p className="text-xl font-bold">
                                <span className="mr-2 text-[var(--ld-blue-ink)]">{index + 1}</span>
                                {step.title}
                            </p>
                            <p className="mt-1 text-sm text-muted-foreground">{step.text}</p>
                            {index === active && auto && (
                                <span
                                    key={active}
                                    style={{ '--step-ms': `${STEP_MS}ms` } as CSSProperties}
                                    className="landing-progress absolute inset-x-0 bottom-0 h-1 bg-[var(--ld-blue)]"
                                />
                            )}
                        </button>
                    </li>
                ))}
            </ol>
            <div className="landing-grain relative isolate flex min-h-80 items-center justify-center overflow-hidden rounded-[1.75rem] bg-gradient-to-br from-[var(--ld-blue-hi)] to-[var(--ld-blue-deep)] p-6 sm:p-10 sm:pl-40 lg:pl-48">
                {/* มาสคอตเปลี่ยนท่าตามขั้น (key ใหม่ = เล่นท่าโผล่ใหม่) */}
                <Mascot
                    key={`mascot-${active}`}
                    src={STEP_MASCOTS[active]}
                    motion="pop"
                    className="absolute bottom-0 left-4 hidden h-[88%] max-h-80 sm:block"
                />
                <p
                    aria-hidden
                    data-text={pad2(active + 1)}
                    className="landing-watermark absolute -right-4 -bottom-10 -z-10 text-[14rem] leading-none font-black [--outline-fill:var(--ld-blue-deep)] [-webkit-text-stroke-color:rgb(255_255_255/0.25)]"
                />
                <div key={active} className="flex w-full justify-center animate-in fade-in slide-in-from-bottom-3 duration-500">
                    <StepMock step={active} botName={botName} botAvatar={botAvatar} />
                </div>
            </div>
        </div>
    );
}

export function LandingPage() {
    const { data: info } = useQuery(appInfoQuery);
    const bot = info?.bot ?? DEFAULT_BOT;
    const inviteUrl = info?.inviteUrl;
    const active = useActiveSection(SECTION_IDS);

    // ดักคลิกลิงก์ #section ทั้งหน้าที่ document (แทนการใส่ onClick บน div ที่ไม่ใช่ element กดได้)
    useEffect(() => {
        document.addEventListener('click', scrollToSection);
        return () => document.removeEventListener('click', scrollToSection);
    }, []);
    const featureNames = FEATURE_GROUPS().flatMap((group) => group.features.map((feature) => feature.title));

    usePageMeta('/');

    return (
        <div className={`landing dark min-h-svh overflow-x-clip bg-[var(--ld-bg)] text-foreground ${newYearTheme()}`}>
            <TopNav active={active} botName={bot.name} inviteUrl={inviteUrl} />

            <main id="top">
                <Hero inviteUrl={inviteUrl} />

                <FeatureBand names={featureNames} />

                <Manifesto />

                <LiveShowcase botName={bot.name} botAvatar={bot.avatar} />

                <section id="features" className="scroll-mt-20 px-4 pb-24 sm:px-8 sm:pb-32">
                    <div className="mx-auto max-w-6xl">
                        <SectionHead
                            eyebrow="Features"
                            title={tr('section.featuresTitle')}
                            accent={tr('section.featuresAccent')}
                            aside={tr('section.featuresAside')}
                            host={mascotPresent}
                            say={tr('section.featuresSay')}
                        />
                        <Features botName={bot.name} botAvatar={bot.avatar} />
                    </div>
                </section>

                <section id="start" className="scroll-mt-20 px-4 pb-24 sm:px-8 sm:pb-32">
                    <div className="mx-auto max-w-6xl">
                        <SectionHead
                            eyebrow="Get started"
                            title={tr('section.startTitle')}
                            accent={tr('section.startAccent')}
                            host={mascotSit}
                            say={tr('section.startSay')}
                            flip
                        />
                        <Steps botName={bot.name} botAvatar={bot.avatar} />
                    </div>
                </section>

                <section id="commands" className="scroll-mt-20 px-4 pb-24 sm:px-8 sm:pb-32">
                    <div className="mx-auto max-w-6xl">
                        <SectionHead
                            eyebrow="Commands"
                            title={tr('section.commandsTitle')}
                            accent={tr('section.commandsAccent')}
                            aside={tr('section.commandsAside')}
                            host={mascotLaptop}
                            say={tr('section.commandsSay')}
                        />
                        <Reveal delay={100}>
                            <CommandSearch />
                        </Reveal>
                    </div>
                </section>

                <section id="status" className="scroll-mt-20 px-4 pb-24 sm:px-8 sm:pb-32">
                    <div className="mx-auto max-w-6xl">
                        <SectionHead
                            eyebrow="Status"
                            title={tr('section.statusTitle')}
                            accent={tr('section.statusAccent')}
                            aside={tr('section.statusAside')}
                            host={mascotKneel}
                            say={tr('section.statusSay')}
                            flip
                        />
                        <Reveal delay={100}>
                            <SystemStatus />
                        </Reveal>
                    </div>
                </section>

                <section id="growth" className="scroll-mt-20 px-4 pb-24 sm:px-8 sm:pb-32">
                    <div className="mx-auto max-w-6xl">
                        <SectionHead
                            eyebrow="Growth"
                            title={tr('section.growthTitle')}
                            accent={tr('section.growthAccent')}
                            aside={tr('section.growthAside')}
                            host={mascotLaptop2}
                            say={tr('section.growthSay')}
                        />
                        <Reveal delay={100}>
                            <GrowthSection />
                        </Reveal>
                    </div>
                </section>

                <section id="team" className="scroll-mt-20 px-4 pb-32 sm:px-8 sm:pb-40">
                    <div className="mx-auto max-w-6xl">
                        <SectionHead
                            eyebrow="Team"
                            title={tr('section.teamTitle')}
                            accent={tr('section.teamAccent')}
                            aside={tr('section.teamAside')}
                            host={mascotPockets}
                            say={tr('section.teamSay')}
                            flip
                        />
                        <ul className="grid gap-4 md:grid-cols-2">
                            {TEAM().map((member, index) => (
                                <Reveal
                                    as="li"
                                    key={member.github}
                                    delay={index * 120}
                                    className="group relative flex gap-5 overflow-hidden rounded-[1.75rem] border border-white/10 bg-[var(--ld-card)] p-6 transition-colors hover:border-[var(--ld-blue)]"
                                >
                                    <img
                                        src={`https://github.com/${member.github}.png?size=160`}
                                        alt={member.name}
                                        width={80}
                                        height={80}
                                        loading="lazy"
                                        className="size-20 shrink-0 rounded-2xl bg-muted object-cover grayscale transition-[filter,scale] duration-500 group-hover:scale-105 group-hover:grayscale-0"
                                    />
                                    <div className="min-w-0">
                                        <p className="text-lg font-bold">{member.name}</p>
                                        <p className="text-sm text-[var(--ld-blue-ink)]">{member.role}</p>
                                        <p className="mt-2 text-sm text-pretty text-muted-foreground">{member.description}</p>
                                        <a
                                            href={`https://github.com/${member.github}`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="mt-3 inline-flex items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground"
                                        >
                                            @{member.github} <ArrowUpRight className="size-3" />
                                        </a>
                                    </div>
                                </Reveal>
                            ))}
                        </ul>
                    </div>
                </section>
            </main>

            {/* ปิดท้าย + footer ในบล็อกน้ำเงินเดียวกัน ขอบบนโค้ง */}
            <footer className="landing-cta landing-grain relative isolate overflow-hidden bg-gradient-to-b from-[var(--ld-blue)] to-[var(--ld-blue-deep)] px-4 pt-36 pb-10 text-white sm:px-8">
                {/* ลูกโลก (ข้อมูลจำลอง ไม่ใช่กิจกรรมจริง) */}
                <Suspense fallback={null}>
                    <LandingGlobe className="absolute top-10 -right-[30vw] -z-10 aspect-square w-[80vw] opacity-30 [mask-image:radial-gradient(circle,black_50%,transparent_70%)] md:-right-[12vw] md:w-[min(60vw,48rem)] md:opacity-50" />
                </Suspense>
                <div className="mx-auto max-w-6xl">
                    <div className="grid items-end gap-10 md:grid-cols-[1fr_auto]">
                        <div>
                            <Reveal>
                                <p className="font-mono text-xs tracking-[0.3em] text-white/70 uppercase">Ready?</p>
                                <h2 className="mt-4 text-[clamp(3.5rem,12vw,10rem)] leading-[0.85] font-black tracking-[-0.05em] uppercase">
                                    Just
                                    <br />
                                    add it.
                                </h2>
                            </Reveal>
                            <Reveal delay={150} className="mt-10 flex flex-wrap gap-3">
                                <InviteButton inviteUrl={inviteUrl} className="h-12 bg-white px-6 text-[var(--ld-blue)] hover:bg-indigo-50" />
                                <DashboardLink className="h-12 border-white/40 px-6 hover:text-[var(--ld-blue)]" />
                            </Reveal>
                        </div>
                        {/* สามคนชูนิ้ว โผล่ทีละคน แล้วกระโดดไล่กันเป็นคลื่น */}
                        <div className="flex items-end justify-center -space-x-6 md:justify-end">
                            {[mascotThumbs, mascotThumbs2, mascotThumbs3].map((src, index) => (
                                <Reveal key={src} delay={250 + index * 150} className={index === 1 ? 'z-10' : ''}>
                                    <Mascot
                                        src={src}
                                        motion="jump"
                                        delay={index * 400}
                                        className={index === 1 ? 'w-28 sm:w-36 lg:w-44' : 'w-24 sm:w-32 lg:w-36'}
                                    />
                                </Reveal>
                            ))}
                        </div>
                    </div>

                    <div className="mt-24 flex flex-col gap-3 border-t border-white/20 pt-6 text-sm text-white/75 sm:flex-row sm:items-center sm:justify-between">
                        <p>
                            {bot.name}
                            {info?.version ? ` v${info.version}` : ''} {tr('landing.footerBuiltBy')}
                        </p>
                        <div className="flex flex-wrap items-center gap-4">
                            <Link to="/privacy" className="hover:text-white">
                                {tr('login.privacyPolicy')}
                            </Link>
                            <Link to="/terms" className="hover:text-white">
                                {tr('login.termsOfService')}
                            </Link>
                            <Link to="/dashboard" className="hover:text-white">
                                Dashboard →
                            </Link>
                        </div>
                    </div>
                </div>
            </footer>
        </div>
    );
}
