import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ArrowUpRight, Check, Search } from '@/components/icons';
import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { appInfoQuery, DEFAULT_BOT } from '@/api/app';
import { DiscordIcon } from '@/components/discord-icon';
import { Button } from '@/components/ui/button';
import { usePageMeta } from '@/hooks/use-page-meta';
import { yearProgress } from '@/lib/new-year';
import { CommandSearch } from './command-search';
import { LoyKrathongRaft, loyKrathongCrew } from './festival/loy-krathong'; // 🪷 ชั่วคราว: ลบได้หลังเทศกาล (ดู festival/loy-krathong.tsx)
import { NewYearCountdown } from './festival/new-year'; // 🎆 ชั่วคราว: ลบได้หลังปีใหม่ (ดู festival/new-year.tsx)
import { FEATURE_GROUPS, TEAM } from './content';
import { FeatureIllustration } from './feature-illustrations';
import { GrowthSection } from './growth-chart';
import { HeroShowcase } from './hero-showcase';
import { chipClass, PublicFooter, PublicHeader, PublicShell, Stage } from './public-shell';
import { prefersReducedMotion, Reveal, useInView } from './reveal';
import { SystemStatus } from './system-status';
import crewGold from './mascot/crew-gold.webp';
import crewNavy from './mascot/crew-navy.webp';
import crewWhite from './mascot/crew-white.webp';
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
// จัดแบบหน้าดูคลิป: hero เป็น player ที่มีเวทีมาสคอต 3 คน + รายการ "ถัดไป", แถว chip ไปแต่ละส่วน, การ์ดแบบภาพอยู่บน ชื่ออยู่ล่าง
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

const STEPS = byLang(() => [
    { title: tr('servers.inviteBot'), text: tr('landing.stepInviteText') },
    { title: 'Login', text: tr('landing.stepLoginText') },
    { title: tr('landing.stepSetup'), text: tr('landing.stepSetupText') },
]);

const STEP_MS = 4500;

// ท่ามาสคอตของแต่ละขั้น (เรียงตาม STEPS): ชี้ชวนเชิญ → เปิดโน้ตบุ๊ก login → ตั้งค่า
const STEP_MASCOTS = [mascotPoint, mascotLaptop, mascotLaptop2];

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
    return (
        <img
            src={src}
            alt=""
            aria-hidden
            draggable={false}
            loading={eager ? 'eager' : 'lazy'}
            decoding={eager ? 'sync' : 'async'}
            style={delay ? { animationDelay: `${delay}ms` } : undefined}
            className={`landing-mascot landing-mascot-${motion} ${className}`}
        />
    );
}

// ปุ่มเชิญบอท — ลิงก์มาจาก /version (null = บอทยังไม่ออนไลน์ / backend รุ่นเก่า)
function InviteButton({ inviteUrl, className = '' }: { inviteUrl?: string | null; className?: string }) {
    if (!inviteUrl) {
        return (
            <Button size="lg" disabled title={tr('landing.botOffline')} className={className}>
                <DiscordIcon /> {tr('landing.addToDiscord')}
            </Button>
        );
    }
    return (
        <Button size="lg" asChild className={className}>
            <a href={inviteUrl} target="_blank" rel="noopener noreferrer">
                <DiscordIcon /> {tr('landing.addToDiscord')}
            </a>
        </Button>
    );
}

function DashboardLink() {
    return (
        <Button size="lg" variant="secondary" asChild>
            <Link to="/dashboard">
                {tr('landing.openDashboard')} <ArrowUpRight />
            </Link>
        </Button>
    );
}

// section ของหน้า: มาสคอตเป็นพิธีกรพูดผ่านกล่องคำพูด แล้วชื่อ section
function Section({
    id,
    title,
    accent,
    aside,
    host,
    say,
    children,
}: {
    id: string;
    title: string;
    accent: string;
    aside?: string;
    host: string;
    say: string;
    children: ReactNode;
}) {
    return (
        <section id={id} className="scroll-mt-28 border-t py-10 md:py-14">
            <div className="mb-6 flex items-end gap-3 sm:gap-5 md:mb-8">
                <Mascot src={host} className="h-28 w-auto shrink-0 sm:h-36" />
                <div className="min-w-0 pb-1">
                    <p className="landing-bubble relative inline-block max-w-sm rounded-xl bg-secondary px-3 py-2 text-sm text-pretty">{say}</p>
                    <h2 className="mt-3 text-2xl leading-tight font-bold tracking-tight md:text-4xl">
                        {title} <span className="text-[var(--ld-blue-ink)]">{accent}</span>
                    </h2>
                    {aside && <p className="mt-1 text-sm text-pretty text-muted-foreground md:text-base">{aside}</p>}
                </div>
            </div>
            <Reveal>{children}</Reveal>
        </section>
    );
}

// section ที่อยู่กลางจอตอนนี้ (ไว้ไฮไลต์ในแถว chip)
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

// คลิกลิงก์ #section (chip / รายการ "ถัดไป") → เลื่อนแบบ smooth ไปหาเนื้อหา (คนที่ปิด animation จะกระโดดไปทันที)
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

// เลื่อนไปที่ช่องค้นหาคำสั่งพร้อมให้พิมพ์ (กด / ก็ได้ — ดู command-search.tsx)
function focusCommandSearch() {
    const input = document.getElementById('command-search');
    input?.focus({ preventScroll: true });
    input?.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}

function SearchPill() {
    return (
        <button
            type="button"
            onClick={focusCommandSearch}
            className="dash-spot hidden h-10 w-full max-w-xl min-w-0 flex-1 items-center gap-3 rounded-full border border-input bg-background px-4 text-sm text-muted-foreground transition-colors hover:text-foreground md:flex"
        >
            <Search className="size-4 shrink-0" />
            <span className="truncate">{tr('landing.searchCommands')}</span>
            <kbd className="ml-auto hidden rounded-sm bg-secondary px-1.5 py-0.5 font-sans text-xs text-foreground lg:block">/</kbd>
        </button>
    );
}

// แถว chip ไปแต่ละส่วนของหน้า — จอเล็กเลื่อนแนวนอนได้ และเลื่อนตาม section ที่กำลังดู
function SectionChips({ active }: { active: string | null }) {
    const ref = useRef<HTMLElement>(null);
    useEffect(() => {
        const row = ref.current;
        const chip = row?.querySelector<HTMLElement>('[aria-current]');
        if (row && chip) row.scrollTo({ left: chip.offsetLeft - 48, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }, [active]);
    return (
        <nav ref={ref} aria-label={tr('landing.pageSections')} className="relative flex gap-2 overflow-x-auto px-3 pb-2 [scrollbar-width:none] md:px-6 md:pb-3">
            {NAV_LINKS().map((link) => {
                const current = active === link.href.slice(1);
                return (
                    <a key={link.href} href={link.href} aria-current={current ? 'location' : undefined} className={chipClass(current)}>
                        {link.label}
                    </a>
                );
            })}
        </nav>
    );
}

// ฟีเจอร์เด่นที่มาสคอตถืออยู่ — ภาพจริงจาก renderer ของ backend (วาดด้วยข้อมูลตัวอย่าง) + ป้ายชื่อฟีเจอร์
function HeldCard({ src, label, className }: { src: string; label: string; className: string }) {
    return (
        <figure
            aria-hidden
            className={`absolute z-20 rounded-lg border border-white/20 bg-card p-1 shadow-xl shadow-black/40 ${className}`}
        >
            <img src={src} alt="" className="w-full rounded-md" />
            <figcaption className="absolute -top-2.5 left-2 rounded-md bg-primary px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-white sm:text-xs">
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
            className: 'bottom-[101%] -left-[8cqw] w-[28cqw] -rotate-6 sm:right-[92%] sm:bottom-[52%] sm:left-auto sm:w-[23cqw]',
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
            className: '-right-[8cqw] bottom-[101%] w-[28cqw] rotate-6 sm:right-auto sm:bottom-[44%] sm:left-[92%] sm:w-[23cqw]',
        },
    },
]);

// รายการ "ถัดไป" ข้าง player — ลิงก์ไปแต่ละส่วนของหน้า (ภาพย่อเป็นมาสคอตพิธีกรของส่วนนั้น)
const UP_NEXT = byLang(() => {
    const cards: [host: string, text: string][] = [
        [mascotPresent, tr('section.featuresAside')],
        [mascotSit, tr('section.startSay')],
        [mascotLaptop, tr('section.commandsAside')],
        [mascotKneel, tr('section.statusAside')],
        [mascotLaptop2, tr('section.growthAside')],
        [mascotPockets, tr('section.teamAside')],
    ];
    return NAV_LINKS().map((link, index) => ({ ...link, host: cards[index][0], text: cards[index][1] }));
});

function UpNext() {
    return (
        <aside aria-labelledby="up-next" className="min-w-0">
            <h2 id="up-next" className="mb-3 text-base font-semibold">
                {tr('landing.upNext')}
            </h2>
            <ul className="-mx-3 flex snap-x scroll-px-3 gap-3 overflow-x-auto px-3 pb-2 [scrollbar-width:none] md:-mx-6 md:scroll-px-6 md:px-6 lg:mx-0 lg:flex-col lg:gap-1 lg:overflow-visible lg:px-0">
                {UP_NEXT().map((item) => (
                    <li key={item.href} className="w-44 shrink-0 snap-start lg:w-auto">
                        <a href={item.href} className="dash-spot group flex flex-col gap-2 rounded-xl transition-colors hover:bg-secondary/60 lg:flex-row lg:gap-3 lg:p-1.5">
                            <span className="landing-thumb relative block aspect-video w-full shrink-0 overflow-hidden rounded-lg lg:w-36 xl:w-40">
                                <img
                                    src={item.host}
                                    alt=""
                                    loading="lazy"
                                    className="absolute inset-x-0 top-[12%] mx-auto w-[42%] transition-transform duration-300 group-hover:-translate-y-1 group-hover:scale-105"
                                />
                            </span>
                            <span className="min-w-0 px-1 pb-1 lg:px-0 lg:pt-0.5">
                                <span className="block text-sm font-semibold">{item.label}</span>
                                <span className="mt-0.5 line-clamp-2 block text-xs text-pretty text-muted-foreground">{item.text}</span>
                            </span>
                        </a>
                    </li>
                ))}
            </ul>
        </aside>
    );
}

function Hero({ bot, inviteUrl }: { bot: { name: string; avatar: string }; inviteUrl?: string | null }) {
    const festivalCrew = loyKrathongCrew(); // 🪷 ชั่วคราว: ชุดเทศกาล (null นอกช่วงเทศกาล)
    const [{ year, percent }] = useState(yearProgress);
    return (
        <section className="grid gap-x-6 gap-y-8 pt-2 pb-10 md:pt-3 lg:grid-cols-[minmax(0,1fr)_19rem] xl:grid-cols-[minmax(0,1fr)_25rem]">
            <div className="min-w-0">
                <Stage className="aspect-square sm:aspect-video">
                    {/* 🪷 ชั่วคราว: ช่วงลอยกระทงให้มาสคอตยืนบนกระทงยักษ์ — หลังเทศกาลถอด wrapper นี้ออก */}
                    <div aria-hidden className="absolute inset-x-0 bottom-2 flex justify-center">
                        <LoyKrathongRaft>
                            <div className="flex items-end">
                                {HERO_CREW().map((crew, index) => (
                                    // ขยับขึ้นลงทั้งตัวพร้อมการ์ด ให้ดูเหมือนถืออยู่จริง
                                    <div
                                        key={crew.src}
                                        className={`landing-mascot-bob relative ${crew.center ? 'z-10 -mx-1 sm:mx-2' : ''}`}
                                        style={{ animationDelay: `${crew.idle}ms` }}
                                    >
                                        <Mascot
                                            src={festivalCrew?.[index] ?? crew.src}
                                            motion="none"
                                            eager
                                            className={`w-auto max-w-none [aspect-ratio:auto_0.345] ${crew.center ? 'h-[60cqh] sm:h-[80cqh]' : 'h-[54cqh] sm:h-[73cqh]'}`}
                                        />
                                        {/* ช่วงเทศกาลคนกลางถือของอยู่ (โคม) ไม่ให้ป้ายบัง */}
                                        {!(festivalCrew && crew.center) && <HeldCard {...crew.card} />}
                                    </div>
                                ))}
                            </div>
                        </LoyKrathongRaft>
                    </div>
                    {/* ปีนี้ผ่านไปแล้วเท่าไร วาดเป็นแถบเวลาของ player (ตัวเลขเดียวกันเขียนไว้ในกล่องคำอธิบาย) */}
                    <div aria-hidden className="absolute inset-x-0 bottom-0 z-30 h-1 bg-white/25">
                        <div className="h-full bg-[#ff0033]" style={{ width: `${percent}%` }} />
                    </div>
                </Stage>

                <h1 className="mt-4 text-2xl leading-snug font-bold tracking-tight text-balance md:text-3xl">
                    {tr('landing.heroTitle')} {tr('landing.heroTitleAccent')}
                </h1>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                    <div className="flex min-w-0 items-center gap-3">
                        <img src={bot.avatar} alt="" width={40} height={40} className="size-10 rounded-full bg-muted" />
                        <div className="min-w-0">
                            <p className="truncate font-semibold">{bot.name}</p>
                            <p className="text-xs text-muted-foreground">Discord bot</p>
                        </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <InviteButton inviteUrl={inviteUrl} />
                        <DashboardLink />
                    </div>
                </div>
                <div className="mt-4 rounded-xl bg-secondary p-3 text-sm leading-relaxed md:p-4">
                    <div className="flex flex-wrap gap-x-3 font-semibold">
                        <NewYearCountdown />
                        <p>{tr('landing.yearProgress', { year, percent })}</p>
                    </div>
                    <p className="mt-1 text-pretty">
                        {tr('landing.heroLead')} {tr('landing.heroLeadAccent')}
                    </p>
                    <p id="manifesto" className="mt-2 text-pretty text-muted-foreground">
                        {tr('landing.manifesto')}
                    </p>
                </div>
            </div>
            <UpNext />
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
        <section className="grid items-center gap-8 border-t py-10 md:py-14 lg:grid-cols-2">
            <Reveal>
                <p className="text-sm font-medium text-[var(--ld-blue-ink)]">Every morning · 07:00</p>
                <h2 className="mt-2 text-3xl leading-tight font-bold tracking-tight md:text-5xl">
                    {tr('landing.morningTitle')} <span className="text-[var(--ld-blue-ink)]">{tr('landing.morningTitleAccent')}</span>
                </h2>
                <p className="mt-3 max-w-md text-pretty text-muted-foreground md:text-lg">{tr('landing.morningLead')}</p>
            </Reveal>
            <WhenVisible className="flex min-h-[32rem] items-center justify-center rounded-2xl bg-card p-3 sm:p-6">
                <div className="w-full max-w-md">
                    <HeroShowcase botName={botName} botAvatar={botAvatar} />
                </div>
            </WhenVisible>
        </section>
    );
}

// การ์ดแบบคลิป: ภาพอยู่บน, รูปโปรไฟล์ + ชื่ออยู่ล่าง
function Features({ botName, botAvatar }: { botName: string; botAvatar: string }) {
    return (
        <div className="grid gap-x-6 gap-y-10 md:grid-cols-2">
            {FEATURE_GROUPS().map((group) => (
                <article key={group.id} className="min-w-0">
                    <div className="dash-spot landing-thumb flex min-h-80 items-center justify-center overflow-hidden rounded-xl p-4 sm:p-6">
                        <div className="w-full min-w-0 [&>*]:mx-auto">
                            <FeatureIllustration group={group.id} botName={botName} botAvatar={botAvatar} />
                        </div>
                    </div>
                    <div className="mt-3 flex gap-3">
                        <img src={botAvatar} alt="" width={36} height={36} loading="lazy" className="size-9 shrink-0 rounded-full bg-muted" />
                        <div className="min-w-0 flex-1">
                            <h3 className="text-lg leading-snug font-semibold">{group.label}</h3>
                            <p className="text-sm text-muted-foreground">{group.intro}</p>
                            <ul className="mt-4 grid gap-x-6 gap-y-3 xl:grid-cols-2">
                                {group.features.map((feature) => (
                                    <li key={feature.title} className="flex gap-2">
                                        <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-[var(--ld-blue-ink)]" />
                                        <div className="min-w-0 text-sm">
                                            <p className="font-medium">{feature.title}</p>
                                            <p className="text-pretty text-muted-foreground">{feature.description}</p>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </div>
                </article>
            ))}
        </div>
    );
}

// ภาพจำลองเล็กๆ ของแต่ละขั้น
function StepMock({ step, botName, botAvatar }: { step: number; botName: string; botAvatar: string }) {
    const box = 'w-full max-w-sm rounded-xl bg-[#313338] p-5 text-sm text-slate-200 shadow-xl shadow-black/30';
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
                            className={`dash-spot relative w-full overflow-hidden rounded-xl border p-4 text-left transition-colors ${
                                index === active ? 'border-transparent bg-secondary' : 'hover:bg-secondary/50'
                            }`}
                        >
                            <p className="text-lg font-semibold">
                                <span className="mr-2 text-[var(--ld-blue-ink)]">{index + 1}</span>
                                {step.title}
                            </p>
                            <p className="mt-1 text-sm text-muted-foreground">{step.text}</p>
                            {index === active && auto && (
                                <span
                                    key={active}
                                    style={{ '--step-ms': `${STEP_MS}ms` } as CSSProperties}
                                    className="landing-progress absolute inset-x-0 bottom-0 h-1 bg-[#ff0033]"
                                />
                            )}
                        </button>
                    </li>
                ))}
            </ol>
            <div className="landing-thumb relative isolate flex min-h-80 items-center justify-center overflow-hidden rounded-xl p-6 sm:p-10 sm:pl-40 lg:pl-48">
                {/* มาสคอตเปลี่ยนท่าตามขั้น (key ใหม่ = เล่นท่าโผล่ใหม่) */}
                <Mascot
                    key={`mascot-${active}`}
                    src={STEP_MASCOTS[active]}
                    motion="pop"
                    className="absolute bottom-0 left-4 hidden h-[88%] max-h-80 sm:block"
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

    usePageMeta('/');

    return (
        <PublicShell>
            <PublicHeader
                botName={bot.name}
                center={<SearchPill />}
                actions={
                    <Button variant="outline" asChild>
                        <Link to="/dashboard">Dashboard</Link>
                    </Button>
                }
                chips={<SectionChips active={active} />}
            />

            <main id="top" className="mx-auto w-full max-w-[90rem] px-3 md:px-6">
                <Hero bot={bot} inviteUrl={inviteUrl} />

                <LiveShowcase botName={bot.name} botAvatar={bot.avatar} />

                <Section
                    id="features"
                    title={tr('section.featuresTitle')}
                    accent={tr('section.featuresAccent')}
                    aside={tr('section.featuresAside')}
                    host={mascotPresent}
                    say={tr('section.featuresSay')}
                >
                    <Features botName={bot.name} botAvatar={bot.avatar} />
                </Section>

                <Section id="start" title={tr('section.startTitle')} accent={tr('section.startAccent')} host={mascotSit} say={tr('section.startSay')}>
                    <Steps botName={bot.name} botAvatar={bot.avatar} />
                </Section>

                <Section
                    id="commands"
                    title={tr('section.commandsTitle')}
                    accent={tr('section.commandsAccent')}
                    aside={tr('section.commandsAside')}
                    host={mascotLaptop}
                    say={tr('section.commandsSay')}
                >
                    <CommandSearch />
                </Section>

                <Section
                    id="status"
                    title={tr('section.statusTitle')}
                    accent={tr('section.statusAccent')}
                    aside={tr('section.statusAside')}
                    host={mascotKneel}
                    say={tr('section.statusSay')}
                >
                    <SystemStatus />
                </Section>

                <Section
                    id="growth"
                    title={tr('section.growthTitle')}
                    accent={tr('section.growthAccent')}
                    aside={tr('section.growthAside')}
                    host={mascotLaptop2}
                    say={tr('section.growthSay')}
                >
                    <GrowthSection />
                </Section>

                <Section
                    id="team"
                    title={tr('section.teamTitle')}
                    accent={tr('section.teamAccent')}
                    aside={tr('section.teamAside')}
                    host={mascotPockets}
                    say={tr('section.teamSay')}
                >
                    <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                        {TEAM().map((member) => (
                            <li key={member.github} className="group min-w-0">
                                <div className="dash-spot landing-thumb grid aspect-video place-items-center overflow-hidden rounded-xl">
                                    <img
                                        src={`https://github.com/${member.github}.png?size=240`}
                                        alt=""
                                        loading="lazy"
                                        width={120}
                                        height={120}
                                        className="size-[40%] w-auto rounded-full bg-muted object-cover ring-4 ring-white/15 transition-transform duration-300 group-hover:scale-105"
                                    />
                                </div>
                                <p className="mt-3 font-semibold">{member.name}</p>
                                <p className="text-sm text-[var(--ld-blue-ink)]">{member.role}</p>
                                <p className="mt-1 text-sm text-pretty text-muted-foreground">{member.description}</p>
                                <a
                                    href={`https://github.com/${member.github}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="mt-1 inline-flex min-h-8 items-center gap-0.5 text-sm text-muted-foreground hover:text-foreground"
                                >
                                    @{member.github} <ArrowUpRight className="size-3.5" />
                                </a>
                            </li>
                        ))}
                    </ul>
                </Section>

                <section className="relative isolate mb-10 overflow-hidden rounded-2xl bg-gradient-to-br from-[var(--ld-blue)] to-[var(--ld-blue-deep)] px-5 pt-10 text-white md:px-12 md:pt-14">
                    {/* ลูกโลก (ข้อมูลจำลอง ไม่ใช่กิจกรรมจริง) */}
                    <Suspense fallback={null}>
                        <LandingGlobe className="absolute -top-10 -right-24 -z-10 aspect-square w-[min(80vw,40rem)] opacity-35 [mask-image:radial-gradient(circle,black_50%,transparent_70%)]" />
                    </Suspense>
                    <div className="grid items-end gap-8 md:grid-cols-[1fr_auto]">
                        <div className="md:pb-14">
                            <h2 className="text-4xl leading-none font-bold tracking-tight md:text-6xl">Just add it.</h2>
                            <div className="mt-6 flex flex-wrap gap-2">
                                <InviteButton inviteUrl={inviteUrl} className="bg-white text-black hover:bg-white/90" />
                                <DashboardLink />
                            </div>
                        </div>
                        {/* สามคนชูนิ้ว กระโดดไล่กันเป็นคลื่น */}
                        <div className="flex items-end justify-center -space-x-6">
                            {[mascotThumbs, mascotThumbs2, mascotThumbs3].map((src, index) => (
                                <Mascot
                                    key={src}
                                    src={src}
                                    motion="jump"
                                    delay={index * 400}
                                    className={index === 1 ? 'z-10 w-28 lg:w-36' : 'w-24 lg:w-28'}
                                />
                            ))}
                        </div>
                    </div>
                </section>
            </main>

            <PublicFooter botName={bot.name} version={info?.version} />
        </PublicShell>
    );
}
