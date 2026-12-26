import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useRouterState } from '@tanstack/react-router';
import { guildQuery } from '@/api/guilds';
import { Menu } from '@/components/icons';
import { useSidebar } from '@/components/ui/sidebar';
import { trText, useT } from '@/lib/i18n';
import { mobileNavItems } from './nav-items';

// ==========================================
// 📱 แถบเมนูล่าง (จอ < 768px) — หน้าที่ใช้บ่อย + ปุ่มเปิดลิ้นชักเมนูเต็ม
// ความสูงอยู่ใน --dash-bottom (index.css) ของที่ลอยติดขอบล่าง เช่น SaveBar / toast ใช้ค่านี้หลบแถบ
// ==========================================
const ITEM =
    'flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 text-[11px] leading-none font-medium outline-none transition-colors active:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&_svg]:size-5';

export function MobileNav() {
    const t = useT();
    const { guildId } = useParams({ strict: false });
    const { data: guild } = useQuery({ ...guildQuery(guildId ?? ''), enabled: Boolean(guildId) });
    const routePath = useRouterState({ select: (state) => state.matches.at(-1)?.fullPath?.replace(/\/$/, '') });
    const { openMobile, setOpenMobile } = useSidebar();

    return (
        <nav
            data-mobile-nav
            aria-label={t('app.quickNav')}
            className="fixed inset-x-0 bottom-0 z-30 grid h-(--dash-bottom) auto-cols-fr grid-flow-col border-t bg-background/95 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
        >
            {mobileNavItems(guildId, guild?.access).map((item) => {
                const active = routePath === item.to;
                return (
                    <Link
                        key={item.to}
                        to={item.to}
                        params={item.guild ? { guildId } : {}}
                        aria-current={active ? 'page' : undefined}
                        className={`${ITEM} ${active ? 'text-foreground [&_svg]:stroke-[2.6]' : 'text-muted-foreground'}`}
                    >
                        <item.icon aria-hidden />
                        <span className="max-w-full truncate py-0.5">{trText(item.label)}</span>
                    </Link>
                );
            })}
            <button type="button" aria-haspopup="dialog" aria-expanded={openMobile} onClick={() => setOpenMobile(true)} className={`${ITEM} text-muted-foreground`}>
                <Menu aria-hidden />
                <span className="py-0.5">{t('app.menu')}</span>
            </button>
        </nav>
    );
}
