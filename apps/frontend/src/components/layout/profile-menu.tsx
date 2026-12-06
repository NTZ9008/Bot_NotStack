import { replaceSession } from '@/lib/session';
import { useT } from '@/lib/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { ChevronDown, CircleUser, LogOut } from '@/components/icons';
import { authApi } from '@/api/auth';
import { useConfirm } from '@/components/confirm-dialog';
import { RoleBadge } from '@/components/role-badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/hooks/use-auth';
import { DEFAULT_AVATAR } from '@/lib/format';

// ออกจากระบบ (ถามยืนยันก่อน) — ใช้ทั้งเมนูโปรไฟล์และช่อง ⌘K
export function useLogout(): () => Promise<void> {
    const confirm = useConfirm();
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const t = useT();
    return async () => {
        const ok = await confirm({
            title: t('layout.logOut'),
            description: t('layout.doYouWantToLogOut'),
            confirmText: t('layout.logOut2'),
            destructive: true,
        });
        if (!ok) return;
        await authApi.logout().catch(() => {});
        replaceSession(queryClient, null);
        void navigate({ to: '/login' });
    };
}

export function ProfileMenu() {
    const { user } = useAuth();
    const logout = useLogout();
    const t = useT();

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-10 gap-2 border-border bg-card/80 pr-3 pl-1 text-foreground hover:bg-muted">
                    <Avatar className="size-8 ring-1 ring-border">
                        <AvatarImage src={user.avatarUrl ?? DEFAULT_AVATAR} alt="" />
                        <AvatarFallback>{user.displayName.slice(0, 1)}</AvatarFallback>
                    </Avatar>
                    <span className="sr-only max-w-32 truncate text-sm font-medium sm:not-sr-only">{user.displayName}</span>
                    <ChevronDown className="size-4 text-muted-foreground transition-transform duration-200 group-aria-expanded/button:rotate-180" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{user.displayName}</span>
                    <RoleBadge role={user.role} />
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                    <Link to="/account">
                        <CircleUser />
                        {t('common.myAccount')}
                    </Link>
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={() => void logout()}>
                    <LogOut />
                    {t('layout.logOut2')}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
