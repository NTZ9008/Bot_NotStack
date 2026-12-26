import { tr, byLang } from '../../lib/i18n';
import { PAGE_GUIDES, type PageGuideKey } from '../../lib/page-guides';
import type { GuildSummary, PluginId } from '@notstack/shared';
// import ตรงจาก lucide (ไม่ผ่าน alias @/) เพราะ tests/frontend-lib.test.cjs โหลดไฟล์นี้ด้วย Node
import type { LucideIcon } from 'lucide-react';
import {
    Blocks,
    CircleUser,
    CloudSun,
    Bot,
    Activity,
    CalendarClock,
    Coins,
    FileSpreadsheet,
    FileText,
    GitPullRequest,
    Headphones,
    HeartPulse,
    History,
    LifeBuoy,
    LineChart,
    Lock,
    Mic,
    Newspaper,
    ScrollText,
    Server,
    Settings,
    ShieldCheck,
    Sparkles,
    Ticket,
    Trophy,
    UserPlus,
    Users,
    Waypoints,
    Wind,
} from 'lucide-react';

export interface NavItem {
    // path ของ route (หน้าของเซิร์ฟเวอร์มี $guildId — ใส่ params ตอนสร้างลิงก์)
    to: string;
    label: string;
    guide: PageGuideKey;
    icon: LucideIcon;
    // คำค้นหา (ไทย/อังกฤษ) สำหรับช่องค้นหาหน้า Ctrl/⌘ + K
    keywords: string;
    // หน้าของเซิร์ฟเวอร์: ต้องมีสิทธิ์ระดับไหน (ไม่ระบุ = หน้าส่วนกลาง)
    guild?: 'manage' | 'view';
    adminOnly?: boolean;
    // แสดงเมนูเฉพาะเมื่อเซิร์ฟเวอร์ติดตั้งปลั๊กอินนี้แล้ว
    pluginId?: PluginId;
}

export interface NavGroup {
    label: string;
    items: NavItem[];
}

// หน้าของเซิร์ฟเวอร์ที่กำลังเลือก
const GUILD_GROUPS = byLang((): NavGroup[] => [
    {
        label: tr('layout.overview'),
        items: [
            {
                to: '/servers/$guildId/overview',
                label: PAGE_GUIDES().overview.title,
                guide: 'overview',
                icon: LineChart,
                guild: 'manage',
                keywords: 'overview ภาพรวม กราฟ สถิติ dashboard หน้าหลัก chart active',
            },
        ],
    },
    {
        label: tr('layout.basics'),
        items: [
            {
                to: '/servers/$guildId/config',
                label: PAGE_GUIDES().config.title,
                guide: 'config',
                icon: Settings,
                guild: 'manage',
                keywords: 'configuration config ตั้งค่า คอนฟิก ห้อง channel เปิดปิด anti spam คำหยาบ ai',
            },
            {
                to: '/servers/$guildId/ai',
                label: tr('common.aiChatSettings'),
                guide: 'ai',
                icon: Bot,
                guild: 'manage',
                keywords: 'AI Gemini Chat moderation API key rate limit usage ตั้งค่า AI',
            },
        ],
    },
    {
        label: tr('layout.membersMessages'),
        items: [
            {
                to: '/servers/$guildId/news',
                label: PAGE_GUIDES().news.title,
                guide: 'news',
                icon: Newspaper,
                guild: 'manage',
                keywords: 'news ข่าว ประกาศ แจ้งเตือน announce',
            },
            {
                to: '/servers/$guildId/welcome',
                label: PAGE_GUIDES().welcome.title,
                guide: 'welcome',
                icon: UserPlus,
                guild: 'manage',
                keywords: 'welcome ต้อนรับ สมาชิกใหม่ การ์ด รูปภาพ announcement ยินดีต้อนรับ card goodbye leave อำลา ออก',
            },
            {
                to: '/servers/$guildId/weather',
                label: PAGE_GUIDES().weather.title,
                guide: 'weather',
                icon: CloudSun,
                guild: 'manage',
                keywords: 'weather อากาศ สภาพอากาศ พยากรณ์ รายงาน ฝน ฝุ่น pm2.5 เรดาร์ forecast report radar',
            },
        ],
    },
    {
        label: tr('layout.moderation'),
        items: [
            {
                to: '/servers/$guildId/room-access',
                label: PAGE_GUIDES().roomAccess.title,
                guide: 'roomAccess',
                icon: Lock,
                guild: 'manage',
                keywords: 'room access สิทธิ์เข้าห้อง ตั๋ว ticket permission',
            },
            {
                to: '/servers/$guildId/voice-guard',
                label: PAGE_GUIDES().voiceGuard.title,
                guide: 'voiceGuard',
                icon: Mic,
                guild: 'manage',
                keywords: 'voice guard ห้องเสียง whitelist blacklist กันคนเข้า',
            },
            {
                to: '/servers/$guildId/voice-listen',
                label: PAGE_GUIDES().voiceListen.title,
                guide: 'voiceListen',
                icon: Headphones,
                guild: 'manage',
                keywords: 'voice listen ฟัง ห้องเสียง เสียงสด stream audio บอทเข้าห้อง headphones',
            },
            {
                to: '/servers/$guildId/log-manager',
                label: PAGE_GUIDES().logManager.title,
                guide: 'logManager',
                icon: FileText,
                guild: 'manage',
                keywords: 'log management จัดการ log ตั้งค่าล็อก event ตัวกรอง',
            },
        ],
    },
    {
        label: tr('layout.pluginsGroup'),
        items: [
            {
                to: '/servers/$guildId/plugins',
                label: PAGE_GUIDES().plugins.title,
                guide: 'plugins',
                icon: Blocks,
                guild: 'manage',
                keywords: 'plugins store manager addons install uninstall ปลั๊กอิน ติดตั้ง ส่วนเสริม',
            },
            {
                to: '/servers/$guildId/pr-bot',
                label: PAGE_GUIDES().prBot.title,
                guide: 'prBot',
                icon: GitPullRequest,
                guild: 'manage',
                pluginId: 'github-pr',
                keywords: 'pr bot github pull request webhook',
            },
            {
                to: '/servers/$guildId/grafana-alerts',
                label: PAGE_GUIDES().grafanaAlerts.title,
                guide: 'grafanaAlerts',
                icon: Activity,
                guild: 'manage',
                pluginId: 'grafana-alert',
                keywords: 'grafana alertmanager monitoring firing resolved webhook ops observability',
            },
            {
                to: '/servers/$guildId/jira',
                label: PAGE_GUIDES().jira.title,
                guide: 'jira',
                icon: Ticket,
                guild: 'manage',
                pluginId: 'jira-card',
                keywords: 'jira ticket card issue เปิดการ์ด แจ้งปัญหา bug task atlassian ห้องส่วนตัว',
            },
            {
                to: '/servers/$guildId/funds',
                label: PAGE_GUIDES().funds.title,
                guide: 'funds',
                icon: Coins,
                guild: 'manage',
                pluginId: 'savings-goal',
                keywords: 'funds money เก็บเงิน ยอดเงิน ทุน หารเงิน ค่าห้อง เป้าหมาย report รายงาน',
            },
            {
                to: '/servers/$guildId/uptime',
                label: PAGE_GUIDES().uptime.title,
                guide: 'uptime',
                icon: HeartPulse,
                guild: 'manage',
                pluginId: 'uptime-monitor',
                keywords: 'uptime monitor status ping http https latency response health ตรวจสอบสถานะ เว็บ api',
            },
            {
                to: '/servers/$guildId/reminders',
                label: PAGE_GUIDES().reminders.title,
                guide: 'reminders',
                icon: CalendarClock,
                guild: 'manage',
                pluginId: 'scheduled-reminders',
                keywords: 'scheduled reminders cron alarm timer schedule แจ้งเตือน นัดหมาย ตั้งเวลา เตือนความจำ รายวัน รายสัปดาห์',
            },
            {
                to: '/servers/$guildId/reaction-roles',
                label: PAGE_GUIDES().reactionRoles.title,
                guide: 'reactionRoles',
                icon: Sparkles,
                guild: 'manage',
                pluginId: 'reaction-roles',
                keywords: 'reaction roles self role button select menu ยศ ปุ่มกด เมนูเลือก รับยศ อัตโนมัติ',
            },
            {
                to: '/servers/$guildId/tickets',
                label: PAGE_GUIDES().tickets.title,
                guide: 'tickets',
                icon: LifeBuoy,
                guild: 'manage',
                pluginId: 'ticket-system',
                keywords: 'ticket system support helpdesk transcript claim เปิดตั๋ว แจ้งปัญหา ติดต่อทีมงาน ห้องส่วนตัว ประวัติแชท',
            },
            {
                to: '/servers/$guildId/pm25',
                label: PAGE_GUIDES().pm25.title,
                guide: 'pm25',
                icon: Wind,
                guild: 'manage',
                pluginId: 'pm25-monitor',
                keywords: 'pm25 pm2.5 air4thai aqi dust air quality ฝุ่น คุณภาพอากาศ กรมควบคุมมลพิษ แจ้งเตือนฝุ่น พยากรณ์',
            },
        ],
    },
    {
        label: tr('layout.dataHistory'),
        items: [
            {
                to: '/servers/$guildId/levels',
                label: PAGE_GUIDES().levels.title,
                guide: 'levels',
                icon: Trophy,
                guild: 'view',
                keywords: 'levels xp เลเวล อันดับ rank ประสบการณ์',
            },
            {
                to: '/servers/$guildId/relations',
                label: PAGE_GUIDES().relations.title,
                guide: 'relations',
                icon: Waypoints,
                guild: 'manage',
                keywords: 'relations relationship board detective กระดาน นักสืบ ความสัมพันธ์ เส้น สมาชิก diagram graph',
            },
            {
                to: '/servers/$guildId/audit-logs',
                label: PAGE_GUIDES().audit.title,
                guide: 'audit',
                icon: History,
                guild: 'manage',
                keywords: 'audit logs ประวัติ การกระทำ activity เหตุการณ์ discord',
            },
            {
                to: '/servers/$guildId/custom-summary',
                label: PAGE_GUIDES().customSummary.title,
                guide: 'customSummary',
                icon: FileSpreadsheet,
                guild: 'manage',
                keywords: 'custom summary report pdf รายงาน สรุปล็อก ห้องเสียง ข้อความ github pr devops export',
            },
        ],
    },
]);

// หน้าส่วนกลาง (ไม่ผูกกับเซิร์ฟเวอร์)
const GLOBAL_GROUPS = byLang((): NavGroup[] => [
    {
        label: tr('layout.system'),
        items: [
            {
                to: '/servers',
                label: PAGE_GUIDES().servers.title,
                guide: 'servers',
                icon: Server,
                keywords: 'servers guilds เซิร์ฟเวอร์ เลือกเซิร์ฟเวอร์ เชิญบอท invite',
            },
            {
                to: '/users',
                label: PAGE_GUIDES().users.title,
                guide: 'users',
                icon: Users,
                adminOnly: true,
                keywords: 'users ผู้ใช้ จัดการผู้ใช้ role สิทธิ์ บัญชี',
            },
            {
                to: '/audit-logs',
                label: PAGE_GUIDES().systemAudit.title,
                guide: 'systemAudit',
                icon: ShieldCheck,
                adminOnly: true,
                keywords: 'system audit ประวัติทั้งระบบ login เข้าสู่ระบบ',
            },
            {
                to: '/logs',
                label: PAGE_GUIDES().logs.title,
                guide: 'logs',
                icon: ScrollText,
                adminOnly: true,
                keywords: 'logs ไฟล์ log ประวัติ system log แชท',
            },
            {
                to: '/account',
                label: PAGE_GUIDES().account.title,
                guide: 'account',
                icon: CircleUser,
                keywords: 'my account บัญชีของฉัน โปรไฟล์ รหัสผ่าน discord',
            },
        ],
    },
]);

// เมนูที่ผู้ใช้เห็น — หน้าที่ไม่มีสิทธิ์เข้า หรือปลั๊กอินที่ยังไม่ได้ติดตั้งจะไม่ขึ้นทั้งในเมนูและในผลการค้นหา
export function visibleNavGroups(isAdmin: boolean, guild: Pick<GuildSummary, 'access' | 'installedPlugins'> | null): NavGroup[] {
    const groups = [...(guild ? GUILD_GROUPS() : []), ...GLOBAL_GROUPS()];
    const installed = guild?.installedPlugins ?? [];
    return groups
        .map((group) => ({
            ...group,
            items: group.items.filter((item) => {
                if (item.adminOnly && !isAdmin) return false;
                if (item.guild === 'manage' && guild?.access !== 'manage') return false;
                if (item.pluginId && !installed.includes(item.pluginId)) return false;
                return true;
            }),
        }))
        .filter((group) => group.items.length > 0);
}

const ALL_ITEMS = byLang(() => [...GUILD_GROUPS(), ...GLOBAL_GROUPS()].flatMap((group) => group.items));

// แถบล่างบนมือถือ: หน้าที่ใช้บ่อย เฉพาะที่เข้าได้จริง (ยังโหลดสิทธิ์ไม่เสร็จ = ยังไม่โชว์หน้าที่ต้องจัดการได้)
export function mobileNavItems(guildId: string | undefined, access: GuildSummary['access'] | undefined): NavItem[] {
    const paths = [
        '/servers',
        ...(guildId && access === 'manage' ? ['/servers/$guildId/overview'] : []),
        ...(guildId ? ['/servers/$guildId/levels'] : []),
        '/account',
    ];
    return ALL_ITEMS().filter((item) => paths.includes(item.to)).sort((a, b) => paths.indexOf(a.to) - paths.indexOf(b.to));
}

// หน้าปัจจุบันจาก path ของ route (เช่น /servers/$guildId/config)
export function findNavItem(routePath: string | undefined): NavItem | undefined {
    if (!routePath) return undefined;
    const path = routePath.replace(/\/$/, '') || '/';
    return ALL_ITEMS().find((item) => item.to === path);
}
