import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useRouter, useRouterState } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { appInfoQuery, DEFAULT_BOT } from '@/api/app';
import { guildQuery } from '@/api/guilds';
import { ChevronDown } from '@/components/icons';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupContent,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarRail,
    SidebarSeparator,
    useSidebar,
} from '@/components/ui/sidebar';
import { useAuth } from '@/hooks/use-auth';
import { usePreloadTasks } from '@/hooks/use-preload-tasks';
import { GuildSwitcher } from './guild-switcher';
import { LanguageSwitcher, ThemeSwitcher } from './theme-toggle';
import { trText } from '@/lib/i18n';
import { visibleNavGroups } from './nav-items';
import { cn } from '@/lib/utils';

const COLLAPSED_GROUPS_KEY = 'notstack:sidebar-collapsed-groups';

function readCollapsedGroups(): Record<string, boolean> {
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem(COLLAPSED_GROUPS_KEY) ?? '{}');
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
    } catch {
        return {};
    }
}

function writeCollapsedGroups(next: Record<string, boolean>) {
    try {
        localStorage.setItem(COLLAPSED_GROUPS_KEY, JSON.stringify(next));
    } catch {
        /* ignore private mode */
    }
}

// ==========================================
// 🧭 เมนูซ้าย — เลือกเซิร์ฟเวอร์ด้านบน แล้วตามด้วยหน้าของเซิร์ฟเวอร์นั้น + หน้าส่วนกลาง (จอเล็กยุบเป็นลิ้นชัก)
// ==========================================
export function AppSidebar() {
    const { isAdmin } = useAuth();
    const router = useRouter();
    const { data: info } = useQuery(appInfoQuery);
    const { guildId } = useParams({ strict: false });
    const { data: guild } = useQuery({ ...guildQuery(guildId ?? ''), enabled: Boolean(guildId) });
    const routePath = useRouterState({ select: (state) => state.matches[state.matches.length - 1]?.fullPath?.replace(/\/$/, '') });
    const { isMobile, setOpenMobile, state: sidebarState } = useSidebar();
    const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(readCollapsedGroups);
    const bot = info?.bot ?? DEFAULT_BOT;
    const access = guild?.access;
    const installedPlugins = guild?.installedPlugins;

    const groups = useMemo(
        () => visibleNavGroups(isAdmin, guildId ? (guild ?? null) : null),
        [isAdmin, guildId, guild],
    );

    const tasks = useMemo(
        () =>
            visibleNavGroups(isAdmin, guildId && access ? { access, installedPlugins } : null)
                .flatMap((group) => group.items)
                .map((item) => ({
                    key: `${guildId ?? ''}:${item.to}`,
                    run: async () => {
                        const active = router.state.matches.at(-1)?.fullPath?.replace(/\/$/, '');
                        if (active !== item.to) await router.preloadRoute({ to: item.to, params: item.guild ? { guildId } : {}, search: {} });
                    },
                })),
        [router, isAdmin, guildId, access, installedPlugins],
    );
    // Preload sidebar tabs strictly on intent (hover/focus/touch) rather than firing 15–24 background requests on mount
    const prioritize = usePreloadTasks(tasks, { eager: false });

    const toggleGroup = (key: string, open: boolean) => {
        setCollapsedGroups((prev) => {
            const next = { ...prev, [key]: !open };
            writeCollapsedGroups(next);
            return next;
        });
    };

    const isIconMode = !isMobile && sidebarState === 'collapsed';

    return (
        // การ์ดลอยใต้แถบบน — ชิดขอบซ้ายของกรอบกลางจอ (max-w 1440px) เดียวกับแถบบน
        <Sidebar
            collapsible="icon"
            variant="floating"
            className="top-(--dash-top)! left-[max(0px,calc((100vw-1440px)/2))]! h-[calc(100svh-var(--dash-top))]! px-3 pt-0 pb-3 md:pr-0"
        >
            <SidebarHeader className="p-3 pb-1 group-data-[collapsible=icon]:px-2">
                <GuildSwitcher guildId={guildId} />
            </SidebarHeader>

            <SidebarContent className="pb-2">
                {groups.map((group, index) => {
                    const isGuildGroup = group.items.some((item) => Boolean(item.guild));
                    const prevIsGuildGroup = index > 0 && groups[index - 1]!.items.some((item) => Boolean(item.guild));
                    const hasActiveItem = group.items.some((item) => routePath === item.to);
                    const groupKey = `${isGuildGroup ? 'guild' : 'global'}:${group.items[0]?.to ?? group.label}`;
                    // โหมดย่อเหลือแต่ไอคอน หรือกลุ่มที่มีหน้าปัจจุบันอยู่ เปิดไว้เสมอเพื่อให้เข้าถึงได้ทันที
                    const isOpen = isIconMode || hasActiveItem || !collapsedGroups[groupKey];

                    return (
                        <div key={groupKey}>
                            {!isGuildGroup && prevIsGuildGroup && <SidebarSeparator className="my-1.5" />}
                            <Collapsible open={isOpen} onOpenChange={(open) => toggleGroup(groupKey, open)}>
                                <SidebarGroup className="px-3 py-1 group-data-[collapsible=icon]:px-2">
                                    <SidebarGroupLabel asChild>
                                        <CollapsibleTrigger className="group/label flex w-full items-center justify-between text-[11px] font-semibold tracking-wider text-sidebar-foreground/60 uppercase transition-colors hover:text-sidebar-foreground">
                                            <span className="truncate">{trText(group.label)}</span>
                                            <span className="flex items-center gap-1">
                                                {group.items.length > 3 && (
                                                    <span className="rounded-full bg-sidebar-accent/70 px-1.5 py-0.25 text-[10px] font-medium tabular-nums text-sidebar-foreground/70">
                                                        {group.items.length}
                                                    </span>
                                                )}
                                                <ChevronDown
                                                    aria-hidden
                                                    className={cn(
                                                        'size-3.5 transition-transform duration-200',
                                                        !isOpen && '-rotate-90',
                                                    )}
                                                />
                                            </span>
                                        </CollapsibleTrigger>
                                    </SidebarGroupLabel>
                                    <CollapsibleContent>
                                        <SidebarGroupContent>
                                            <SidebarMenu className="gap-0.5">
                                                {group.items.map((item) => {
                                                    const active = routePath === item.to;
                                                    return (
                                                        <SidebarMenuItem key={item.to}>
                                                            <SidebarMenuButton asChild isActive={active} tooltip={trText(item.label)}>
                                                                <Link
                                                                    to={item.to}
                                                                    params={item.guild ? { guildId } : {}}
                                                                    preload={false}
                                                                    aria-current={active ? 'page' : undefined}
                                                                    onMouseEnter={() => prioritize(`${guildId ?? ''}:${item.to}`)}
                                                                    onFocus={() => prioritize(`${guildId ?? ''}:${item.to}`)}
                                                                    onTouchStart={() => prioritize(`${guildId ?? ''}:${item.to}`)}
                                                                    onClick={() => isMobile && setOpenMobile(false)}
                                                                >
                                                                    <item.icon />
                                                                    <span>{trText(item.label)}</span>
                                                                </Link>
                                                            </SidebarMenuButton>
                                                        </SidebarMenuItem>
                                                    );
                                                })}
                                            </SidebarMenu>
                                        </SidebarGroupContent>
                                    </CollapsibleContent>
                                </SidebarGroup>
                            </Collapsible>
                        </div>
                    );
                })}
            </SidebarContent>

            <SidebarFooter className="p-3 pt-1">
                <div className="space-y-2 group-data-[collapsible=icon]:hidden">
                    {/* จอเล็กไม่มีที่บนแถบบน — ย้ายปุ่มธีม/ภาษามาไว้ในลิ้นชักเมนู */}
                    {isMobile && (
                        <>
                            <ThemeSwitcher />
                            <LanguageSwitcher />
                        </>
                    )}
                    <div className="flex items-center gap-2 rounded-2xl bg-sidebar-accent/50 px-3 py-2">
                        <img src={bot.avatar} alt="" width={24} height={24} className="size-6 shrink-0 rounded-full" />
                        <span className="min-w-0 flex-1 truncate text-xs font-medium">{bot.name}</span>
                        <span className="font-mono text-[10px] text-muted-foreground">{info ? `v${info.version}` : ''}</span>
                    </div>
                </div>
            </SidebarFooter>
            <SidebarRail />
        </Sidebar>
    );
}
