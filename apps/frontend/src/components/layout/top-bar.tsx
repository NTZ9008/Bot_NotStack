import { useQuery } from '@tanstack/react-query';
import { Link, useRouterState } from '@tanstack/react-router';
import { appInfoQuery, DEFAULT_BOT } from '@/api/app';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import headWhite from '@/features/landing/mascot/head-white.webp';
import { useT } from '@/lib/i18n';
import { CommandPalette } from './command-palette';
import { ProfileMenu } from './profile-menu';
import { LanguageSwitcher, ThemeSwitcher } from './theme-toggle';

// ==========================================
// 🧭 แถบบนเต็มความกว้าง: ☰ + โลโก้ | ช่องค้นหาตรงกลาง | ภาษา / ธีม / โปรไฟล์
// จอมือถือ: ☰ ย้ายไปแถบล่าง (mobile-nav.tsx) ช่องค้นหาเหลือแค่ปุ่ม ภาษา/ธีมอยู่ในลิ้นชักเมนู
// ==========================================
const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);

export function TopBar() {
    const t = useT();
    const { data: info } = useQuery(appInfoQuery);
    const bot = info?.bot ?? DEFAULT_BOT;
    const isNavigating = useRouterState({ select: (state) => state.isLoading });

    return (
        <header className="fixed inset-x-0 top-0 z-30 flex h-(--dash-top) items-center justify-between gap-3 bg-background/95 pt-[env(safe-area-inset-top)] pr-3 pl-3 backdrop-blur-md md:gap-6 md:pr-4 md:pl-4">
            <div className="flex shrink-0 items-center gap-2">
                <Tooltip>
                    <TooltipTrigger asChild>
                        <SidebarTrigger className="hidden size-10 rounded-full md:inline-flex" />
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="flex items-center gap-2">
                        <span>{t('layout.toggleSidebar')}</span>
                        <KbdGroup>
                            <Kbd>{isMac ? '⌘' : 'Ctrl'}</Kbd>
                            <Kbd>B</Kbd>
                        </KbdGroup>
                    </TooltipContent>
                </Tooltip>
                <Link to="/servers" className="landing-brand group flex items-center gap-2.5 rounded-lg pr-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="grid size-9 place-items-end overflow-hidden rounded-xl bg-primary">
                        <img
                            src={headWhite}
                            alt=""
                            width={36}
                            height={36}
                            className="size-9 translate-y-1 transition-transform duration-300 group-hover:translate-y-0 group-hover:scale-110"
                        />
                    </span>
                    <span className="max-w-40 truncate text-base font-bold tracking-tight">{bot.name}</span>
                </Link>
            </div>

            <div className="flex min-w-0 flex-1 items-center justify-end gap-2 md:contents">
                <CommandPalette />
                <div className="flex shrink-0 items-center gap-2">
                    <div className="hidden items-center gap-2 md:flex">
                        <LanguageSwitcher short />
                        <ThemeSwitcher iconOnly />
                    </div>
                    <ProfileMenu />
                </div>
            </div>

            {isNavigating && (
                <div role="progressbar" aria-label={t('app.openingPage')} className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden">
                    <div className="dash-progress h-full w-1/3 bg-[#ff0033]" />
                </div>
            )}
        </header>
    );
}
