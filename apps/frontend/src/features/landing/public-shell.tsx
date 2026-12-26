import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { LanguageToggle } from './language-toggle';
import { LoyKrathong } from './festival/loy-krathong'; // 🪷 ชั่วคราว: ลบได้หลังเทศกาล (ดู festival/loy-krathong.tsx)
import { NewYearSky, newYearTheme } from './festival/new-year'; // 🎆 ชั่วคราว: ลบได้หลังปีใหม่ (ดู festival/new-year.tsx)
import headWhite from './mascot/head-white.webp';
import { tr } from '@/lib/i18n';
import './landing.css';

// ==========================================
// 🖼️ โครงร่วมของหน้าสาธารณะ (landing / login / privacy / terms) — โทนมืดเสมอ ไม่ขึ้นกับธีมใน Dashboard
// แถบบนหน้าตาเดียวกับ Dashboard + แถว chip ใต้แถบบน
// ==========================================

export function PublicShell({ children }: { children: ReactNode }) {
    return <div className={`landing dark flex min-h-svh flex-col overflow-x-clip bg-background text-foreground ${newYearTheme()}`}>{children}</div>;
}

export function PublicHeader({ botName, center, actions, chips }: { botName: string; center?: ReactNode; actions: ReactNode; chips?: ReactNode }) {
    return (
        <header className="sticky top-0 z-40 bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur-md">
            <div className="flex h-14 items-center justify-between gap-3 px-3 md:gap-6 md:px-6">
                <Link to="/" viewTransition className="landing-brand group flex min-w-0 items-center gap-2.5 rounded-lg pr-1.5">
                    <span className="grid size-9 shrink-0 place-items-end overflow-hidden rounded-xl bg-primary">
                        <img
                            src={headWhite}
                            alt=""
                            width={36}
                            height={36}
                            className="size-9 translate-y-1 transition-transform duration-300 group-hover:translate-y-0 group-hover:scale-110"
                        />
                    </span>
                    <span className="truncate text-base font-bold tracking-tight">{botName}</span>
                </Link>
                {center}
                <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
                    <LanguageToggle />
                    {actions}
                </div>
            </div>
            {chips}
        </header>
    );
}

export function PublicFooter({ botName, version }: { botName: string; version?: string }) {
    const link = 'inline-flex min-h-10 items-center hover:text-foreground';
    return (
        <footer className="mt-auto border-t">
            <div className="mx-auto flex max-w-[90rem] flex-col gap-1 px-3 py-4 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between md:px-6">
                <p>
                    {botName}
                    {version ? ` v${version}` : ''} {tr('landing.footerBuiltBy')}
                </p>
                <div className="flex flex-wrap gap-x-5">
                    <Link to="/privacy" className={link}>
                        {tr('login.privacyPolicy')}
                    </Link>
                    <Link to="/terms" className={link}>
                        {tr('login.termsOfService')}
                    </Link>
                    <Link to="/dashboard" className={link}>
                        Dashboard
                    </Link>
                </div>
            </div>
        </footer>
    );
}

export const chipClass = (active: boolean) =>
    `inline-flex h-10 shrink-0 items-center rounded-lg px-3 text-sm font-medium whitespace-nowrap transition-colors md:h-8 ${
        active ? 'bg-foreground text-background' : 'bg-secondary text-foreground hover:bg-[color-mix(in_oklab,var(--secondary),white_10%)]'
    }`;

// กรอบแบบ player: เวที + ไฟ (ช่วงปีใหม่เป็นท้องฟ้าพลุ) และแสงฟุ้งรอบกรอบ
export function Stage({ className = '', children }: { className?: string; children: ReactNode }) {
    return (
        <div className="relative isolate">
            <div aria-hidden className="landing-ambient absolute -inset-x-6 -top-4 -bottom-10 -z-10" />
            <div className={`landing-player relative isolate w-full overflow-hidden rounded-xl md:rounded-2xl ${className}`}>
                <div aria-hidden className="landing-stage-light absolute inset-0 -z-10" />
                {!newYearTheme() && (
                    <>
                        <div aria-hidden className="landing-stage-rings absolute top-[10%] left-1/2 -z-10 aspect-square w-[130%] -translate-x-1/2" />
                        <div aria-hidden className="landing-stage-floor absolute -inset-x-1/2 bottom-0 -z-10 h-[40%]" />
                    </>
                )}
                <LoyKrathong />
                <NewYearSky />
                {children}
            </div>
        </div>
    );
}
