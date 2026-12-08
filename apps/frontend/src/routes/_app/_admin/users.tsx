import { tr } from '../../../lib/i18n';
import { Spinner } from '@/components/ui/spinner';
import { passwordFieldSchema, ROLES, usernameFieldSchema, type AdminUser, type UpdateUserInput, type UserRole } from '@notstack/shared';
import { useForm } from '@tanstack/react-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import type { ColumnDef } from '@tanstack/react-table';
import {
    Activity,
    Eye,
    EyeOff,
    KeyRound,
    LockOpen,
    LogOut,
    MoreHorizontal,
    RotateCcw,
    ShieldCheck,
    Trash2,
    UserCheck,
    UserPlus,
    Users,
} from '@/components/icons';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { z } from 'zod';
import { usersApi, usersQuery } from '@/api/admin';
import { useConfirm } from '@/components/confirm-dialog';
import { DataTable } from '@/components/data-table';
import { Field } from '@/components/field';
import { PageHeader } from '@/components/page-header';
import { KpiStrip } from '@/components/report';
import { SearchInput } from '@/components/search-input';
import { UsersTableSkeleton } from '@/components/skeleton/app-pages';
import { ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { errorMessage } from '@/lib/api';
import { DEFAULT_AVATAR, formatDateTime, formatNumber } from '@/lib/format';
import { replaceSession } from '@/lib/session';

export const Route = createFileRoute('/_app/_admin/users')({
    loader: ({ context }) => context.queryClient.ensureQueryData(usersQuery).catch(() => undefined),
    component: UsersPage,
});

const ALL = '__all__';
type StatusFilter = typeof ALL | 'active' | 'disabled' | 'locked';

// ==========================================
// เพิ่มผู้ใช้ (Dialog พร้อมป้ายกำกับทุกช่อง + ปุ่มดูรหัสผ่าน) — ตรวจด้วยกฎเดียวกับ API (@notstack/shared)
// ==========================================
const createUserFormSchema = z.object({
    username: usernameFieldSchema,
    displayName: z.string(),
    password: passwordFieldSchema,
    role: z.enum(ROLES),
});

function CreateUserDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const queryClient = useQueryClient();
    const [showPassword, setShowPassword] = useState(false);
    const form = useForm({
        defaultValues: { username: '', displayName: '', password: '', role: 'USER' as UserRole },
        validators: { onSubmit: createUserFormSchema },
        onSubmit: async ({ value, formApi }) => {
            try {
                await usersApi.create(value);
                toast.success(tr('users.userAdded', { 0: value.username }));
                formApi.reset();
                setShowPassword(false);
                onOpenChange(false);
                await queryClient.invalidateQueries({ queryKey: usersQuery.queryKey });
            } catch (err) {
                toast.error(tr('users.failedToAddUser'), { description: errorMessage(err) });
            }
        },
    });

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>{tr('users.addUserUsernamePassword')}</DialogTitle>
                    <DialogDescription>{tr('users.serverOwnersLoggingInWithDiscord')}</DialogDescription>
                </DialogHeader>
                <form
                    className="space-y-4"
                    onSubmit={(e) => {
                        e.preventDefault();
                        void form.handleSubmit();
                    }}
                >
                    <form.Field name="username">
                        {(field) => (
                            <Field label={tr('users.usernameLabel')} htmlFor="create-username" error={field.state.meta.errors[0]?.message}>
                                <Input
                                    id="create-username"
                                    placeholder="username (a-z 0-9 _ . -)"
                                    autoComplete="off"
                                    value={field.state.value}
                                    onChange={(e) => field.handleChange(e.target.value)}
                                />
                            </Field>
                        )}
                    </form.Field>
                    <form.Field name="displayName">
                        {(field) => (
                            <Field label={tr('users.displayNameLabel')} htmlFor="create-display-name">
                                <Input
                                    id="create-display-name"
                                    placeholder={tr('users.displayNameOptional')}
                                    autoComplete="off"
                                    value={field.state.value}
                                    onChange={(e) => field.handleChange(e.target.value)}
                                />
                            </Field>
                        )}
                    </form.Field>
                    <form.Field name="password">
                        {(field) => (
                            <Field label={tr('users.passwordLabel')} htmlFor="create-password" error={field.state.meta.errors[0]?.message}>
                                <div className="relative">
                                    <Input
                                        id="create-password"
                                        type={showPassword ? 'text' : 'password'}
                                        placeholder={tr('users.passwordAtLeast8Characters')}
                                        autoComplete="new-password"
                                        className="pr-10"
                                        value={field.state.value}
                                        onChange={(e) => field.handleChange(e.target.value)}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword((v) => !v)}
                                        aria-label={showPassword ? tr('users.hidePassword') : tr('users.showPassword')}
                                        className="absolute top-1/2 right-2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                    >
                                        {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                                    </button>
                                </div>
                            </Field>
                        )}
                    </form.Field>
                    <form.Field name="role">
                        {(field) => (
                            <Field label={tr('users.roleLabel')} hint={tr('users.roleHint')}>
                                <Select value={field.state.value} onValueChange={(value) => field.handleChange(value as UserRole)}>
                                    <SelectTrigger className="w-full" aria-label={tr('users.roleLabel')}>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="USER">USER</SelectItem>
                                        <SelectItem value="OWNER">OWNER</SelectItem>
                                        <SelectItem value="ADMIN">ADMIN</SelectItem>
                                    </SelectContent>
                                </Select>
                            </Field>
                        )}
                    </form.Field>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                            {tr('common.cancel')}
                        </Button>
                        <form.Subscribe selector={(state) => state.isSubmitting}>
                            {(isSubmitting) => (
                                <Button type="submit" disabled={isSubmitting}>
                                    {isSubmitting ? <Spinner /> : <UserPlus />} {tr('users.addUser')}
                                </Button>
                            )}
                        </form.Subscribe>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

// ==========================================
// ตั้งรหัสผ่านให้ผู้ใช้ (บัญชีจาก Discord ต้องกำหนด username ด้วย)
// ==========================================
function SetPasswordDialog({ user, onClose, onSave }: { user: AdminUser | null; onClose: () => void; onSave: (input: UpdateUserInput) => Promise<void> }) {
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [saving, setSaving] = useState(false);
    const needsUsername = Boolean(user && !user.username);

    useEffect(() => {
        setUsername('');
        setPassword('');
        setShowPassword(false);
    }, [user?.id, user]);

    const submit = async () => {
        setSaving(true);
        try {
            await onSave({ password, ...(needsUsername ? { username: username.trim() } : {}) });
            setUsername('');
            setPassword('');
            setShowPassword(false);
            onClose();
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open={user !== null} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>
                        {tr('users.setPasswordFor')} {user?.displayName}
                    </DialogTitle>
                    <DialogDescription>{tr('users.theUserWillBeLoggedOut')}</DialogDescription>
                </DialogHeader>
                <form
                    className="space-y-4"
                    onSubmit={(e) => {
                        e.preventDefault();
                        void submit();
                    }}
                >
                    {needsUsername && (
                        <Field label="username" htmlFor="reset-username" hint={tr('users.thisAccountComesFromDiscordYou')}>
                            <Input
                                id="reset-username"
                                placeholder="username (a-z 0-9 _ . -)"
                                autoComplete="off"
                                value={username}
                                onChange={(e) => setUsername(e.target.value)}
                            />
                        </Field>
                    )}
                    <Field label={tr('users.newPassword')} htmlFor="reset-password">
                        <div className="relative">
                            <Input
                                id="reset-password"
                                type={showPassword ? 'text' : 'password'}
                                placeholder={tr('users.atLeast8Characters')}
                                autoComplete="new-password"
                                className="pr-10"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword((v) => !v)}
                                aria-label={showPassword ? tr('users.hidePassword') : tr('users.showPassword')}
                                className="absolute top-1/2 right-2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            >
                                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                            </button>
                        </div>
                    </Field>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose}>
                            {tr('common.cancel')}
                        </Button>
                        <Button type="submit" disabled={saving || !password}>
                            {saving && <Spinner />} {tr('common.save')}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

function UsersPage() {
    const { data, isLoading, error } = useQuery(usersQuery);
    const queryClient = useQueryClient();
    const confirm = useConfirm();
    const navigate = useNavigate();
    const [createOpen, setCreateOpen] = useState(false);
    const [passwordFor, setPasswordFor] = useState<AdminUser | null>(null);
    const [search, setSearch] = useState('');
    const [roleFilter, setRoleFilter] = useState<string>(ALL);
    const [statusFilter, setStatusFilter] = useState<StatusFilter>(ALL);

    const refresh = () => queryClient.invalidateQueries({ queryKey: usersQuery.queryKey });
    const update = useMutation({
        mutationFn: ({ id, input }: { id: number; input: UpdateUserInput }) => usersApi.update(id, input),
        onSettled: refresh,
    });

    const users = useMemo(() => data ?? [], [data]);

    const summary = useMemo(() => {
        const active = users.filter((u) => u.isActive).length;
        const disabled = users.length - active;
        const privileged = users.filter((u) => u.role === 'ADMIN' || u.role === 'OWNER').length;
        const locked = users.filter((u) => Boolean(u.lockedUntil)).length;
        const sessions = users.reduce((sum, u) => sum + u.activeSessions, 0);
        return { total: users.length, active, disabled, privileged, locked, sessions };
    }, [users]);

    const filteredUsers = useMemo(() => {
        const q = search.trim().toLowerCase();
        return users.filter((u) => {
            if (roleFilter !== ALL && u.role !== roleFilter) return false;
            if (statusFilter === 'active' && !u.isActive) return false;
            if (statusFilter === 'disabled' && u.isActive) return false;
            if (statusFilter === 'locked' && !u.lockedUntil) return false;
            if (!q) return true;
            const hay = `${u.id} ${u.displayName} ${u.username ?? ''} ${u.discordUsername ?? ''} ${u.discordId ?? ''}`.toLowerCase();
            return hay.includes(q);
        });
    }, [users, search, roleFilter, statusFilter]);

    const hasFilters = Boolean(search.trim()) || roleFilter !== ALL || statusFilter !== ALL;
    const resetFilters = () => {
        setSearch('');
        setRoleFilter(ALL);
        setStatusFilter(ALL);
    };

    const run = async (task: () => Promise<unknown>, success: string, failure: string) => {
        try {
            await task();
            toast.success(success);
        } catch (err) {
            toast.error(failure, { description: errorMessage(err) });
            throw err;
        } finally {
            void refresh();
        }
    };

    const changeRole = async (user: AdminUser, role: UserRole) => {
        const ok = await confirm({
            title: tr('users.changeRoleTo', { 0: role }),
            description:
                role === 'ADMIN'
                    ? tr('users.willAccessEveryMenuIncludingUser', { 0: user.displayName })
                    : role === 'OWNER'
                      ? tr('users.willSeeAndConfigureBotSettings', { 0: user.displayName })
                      : tr('users.willSeeOnlyTheirOwnServers', { 0: user.displayName }),
            confirmText: tr('users.changeRole'),
            destructive: role === 'ADMIN',
        });
        if (ok) await run(() => update.mutateAsync({ id: user.id, input: { role } }), tr('users.roleChanged'), tr('users.failedToChangeRole')).catch(() => {});
    };

    const toggleActive = async (user: AdminUser, isActive: boolean) => {
        if (!isActive) {
            const ok = await confirm({
                title: tr('users.disableThisAccount'),
                description: tr('users.willBeLoggedOutImmediatelyAnd', { 0: user.displayName }),
                confirmText: tr('common.disable'),
                destructive: true,
            });
            if (!ok) return;
        }
        await run(
            () => update.mutateAsync({ id: user.id, input: { isActive } }),
            isActive ? tr('users.accountEnabled') : tr('users.accountDisabled'),
            tr('common.failed'),
        ).catch(() => {});
    };

    const revokeSessions = async (user: AdminUser) => {
        const ok = await confirm({
            title: tr('users.forceLogoutEverywhere'),
            description: user.isSelf ? tr('users.includingThisDeviceYoullNeedTo') : tr('users.willBeLoggedOutOfEvery', { 0: user.displayName }),
            confirmText: tr('common.logOutEverywhere'),
            destructive: true,
        });
        if (!ok) return;
        try {
            const result = await usersApi.revokeSessions(user.id);
            if (user.isSelf) {
                replaceSession(queryClient, null);
                void navigate({ to: '/login' });
                return;
            }
            toast.success(tr('users.loggedOutSessions', { 0: result.revoked }));
            void refresh();
        } catch (err) {
            toast.error(tr('common.failed'), { description: errorMessage(err) });
        }
    };

    const remove = async (user: AdminUser) => {
        const ok = await confirm({
            title: tr('users.deleteUser2', { 0: user.displayName }),
            description: tr('users.permanentAndCantBeUndoneAudit'),
            confirmText: tr('users.deleteUser'),
            destructive: true,
        });
        if (ok) await run(() => usersApi.remove(user.id), tr('users.userDeleted'), tr('users.failedToDeleteUser')).catch(() => {});
    };

    const columns: ColumnDef<AdminUser>[] = [
        {
            id: 'user',
            accessorKey: 'displayName',
            header: 'User',
            cell: ({ row: { original: u } }) => (
                <div className="flex items-center gap-3">
                    <img src={u.avatarUrl ?? DEFAULT_AVATAR} alt="" className="size-9 shrink-0 rounded-full ring-1 ring-border" />
                    <div className="min-w-0">
                        <p className="flex items-center gap-1.5 font-medium">
                            <span className="truncate">{u.displayName}</span>
                            {u.isSelf && <Badge variant="secondary">{tr('users.you')}</Badge>}
                        </p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                            #{u.id} · {tr('users.joined')} {formatDateTime(u.createdAt)}
                        </p>
                    </div>
                </div>
            ),
        },
        {
            id: 'methods',
            header: tr('users.loginMethods'),
            cell: ({ row: { original: u } }) => (
                <div className="flex flex-col items-start gap-1">
                    {u.hasPassword && <Badge variant="outline">🔑 {u.username}</Badge>}
                    {u.discordId && (
                        <Badge className="bg-[#5865F2]/15 text-[#4752C4] dark:bg-[#5865F2]/20 dark:text-[#c9cdfb]">Discord @{u.discordUsername}</Badge>
                    )}
                </div>
            ),
        },
        {
            accessorKey: 'role',
            header: 'Role',
            cell: ({ row: { original: u } }) => (
                <Select value={u.role} disabled={u.isSelf} onValueChange={(role) => void changeRole(u, role as UserRole)}>
                    <SelectTrigger
                        size="sm"
                        className="w-28"
                        aria-label={`Role: ${u.username ?? u.displayName}`}
                        title={u.isSelf ? tr('users.youCantChangeYourOwnRole') : undefined}
                    >
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="USER">USER</SelectItem>
                        <SelectItem value="OWNER">OWNER</SelectItem>
                        <SelectItem value="ADMIN">ADMIN</SelectItem>
                    </SelectContent>
                </Select>
            ),
        },
        {
            accessorKey: 'isActive',
            header: tr('common.status'),
            cell: ({ row: { original: u } }) => (
                <div className="flex items-center gap-2">
                    <Switch
                        aria-label={`${tr('common.status')}: ${u.username ?? u.displayName}`}
                        checked={u.isActive}
                        disabled={u.isSelf}
                        onCheckedChange={(checked) => void toggleActive(u, checked)}
                    />
                    {u.lockedUntil && (
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Badge variant="destructive">{tr('users.temporarilyLocked')}</Badge>
                            </TooltipTrigger>
                            <TooltipContent>
                                {tr('users.lockedUntil')} {formatDateTime(u.lockedUntil)}
                            </TooltipContent>
                        </Tooltip>
                    )}
                </div>
            ),
        },
        {
            accessorKey: 'activeSessions',
            header: 'Sessions',
            cell: ({ row }) => <span className="font-medium tabular-nums">{row.original.activeSessions}</span>,
        },
        {
            accessorKey: 'lastLoginAt',
            header: tr('users.lastLogin'),
            cell: ({ row }) => <span className="text-xs text-muted-foreground tabular-nums">{formatDateTime(row.original.lastLoginAt)}</span>,
        },
        {
            id: 'actions',
            header: tr('common.actions'),
            cell: ({ row: { original: u } }) => (
                <div className="flex items-center gap-1">
                    {u.lockedUntil && (
                        <Button
                            size="xs"
                            variant="outline"
                            onClick={() =>
                                void run(
                                    () => update.mutateAsync({ id: u.id, input: { unlock: true } }),
                                    tr('users.accountUnlocked'),
                                    tr('users.failedToUnlock'),
                                ).catch(() => {})
                            }
                        >
                            <LockOpen /> {tr('users.unlock')}
                        </Button>
                    )}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button size="icon-sm" variant="ghost" aria-label={`${tr('users.moreActions')}: ${u.displayName}`}>
                                <MoreHorizontal className="size-4" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-52">
                            <DropdownMenuItem onSelect={() => setPasswordFor(u)}>
                                <KeyRound /> {tr('users.setPassword')}
                            </DropdownMenuItem>
                            {u.lockedUntil && (
                                <DropdownMenuItem
                                    onSelect={() =>
                                        void run(
                                            () => update.mutateAsync({ id: u.id, input: { unlock: true } }),
                                            tr('users.accountUnlocked'),
                                            tr('users.failedToUnlock'),
                                        ).catch(() => {})
                                    }
                                >
                                    <LockOpen /> {tr('users.unlock')}
                                </DropdownMenuItem>
                            )}
                            <DropdownMenuItem onSelect={() => void revokeSessions(u)} className="text-warning focus:text-warning">
                                <LogOut /> {tr('users.kickFromAllDevices')}
                            </DropdownMenuItem>
                            {!u.isSelf && (
                                <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem variant="destructive" onSelect={() => void remove(u)}>
                                        <Trash2 /> {tr('users.deleteUser')}
                                    </DropdownMenuItem>
                                </>
                            )}
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            ),
        },
    ];

    return (
        <>
            <PageHeader
                help="users"
                title={tr('common.users')}
                description={tr('users.manageDashboardUsersSetRolesDisable')}
                actions={
                    <Button onClick={() => setCreateOpen(true)}>
                        <UserPlus /> {tr('users.addUser')}
                    </Button>
                }
            />

            {!isLoading && !error && (
                <KpiStrip
                    items={[
                        { label: tr('users.totalUsers'), value: formatNumber(summary.total), icon: Users },
                        {
                            label: tr('users.activeAccounts'),
                            value: formatNumber(summary.active),
                            icon: UserCheck,
                            tone: summary.active > 0 ? 'up' : undefined,
                            foot: summary.disabled > 0 ? tr('users.disabledCount', { count: formatNumber(summary.disabled) }) : undefined,
                        },
                        { label: tr('users.adminsAndOwners'), value: formatNumber(summary.privileged), icon: ShieldCheck },
                        {
                            label: tr('users.activeSessions'),
                            value: formatNumber(summary.sessions),
                            icon: Activity,
                            tone: summary.locked > 0 ? 'down' : undefined,
                            foot: summary.locked > 0 ? tr('users.lockedCount', { count: formatNumber(summary.locked) }) : undefined,
                        },
                    ]}
                />
            )}

            <Card>
                <CardContent className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                        <SearchInput
                            value={search}
                            onChange={setSearch}
                            placeholder={tr('users.searchPlaceholder')}
                            className="w-full sm:w-72"
                        />
                        <Select value={roleFilter} onValueChange={setRoleFilter}>
                            <SelectTrigger className="w-36" aria-label={tr('users.roleLabel')}>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value={ALL}>{tr('users.allRoles')}</SelectItem>
                                {ROLES.map((role) => (
                                    <SelectItem key={role} value={role}>
                                        {role}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as StatusFilter)}>
                            <SelectTrigger className="w-40" aria-label={tr('common.status')}>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value={ALL}>{tr('users.allStatuses')}</SelectItem>
                                <SelectItem value="active">{tr('users.statusActive')}</SelectItem>
                                <SelectItem value="disabled">{tr('users.statusDisabled')}</SelectItem>
                                <SelectItem value="locked">{tr('users.statusLocked')}</SelectItem>
                            </SelectContent>
                        </Select>
                        {hasFilters && (
                            <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
                                <RotateCcw className="size-3.5" /> {tr('common.resetFilters')}
                            </Button>
                        )}
                        {!isLoading && !error && (
                            <Badge variant="secondary" className="ms-auto tabular-nums">
                                {formatNumber(filteredUsers.length)} / {formatNumber(users.length)}
                            </Badge>
                        )}
                    </div>

                    {isLoading ? (
                        <UsersTableSkeleton />
                    ) : error ? (
                        <ErrorState error={error} onRetry={() => void refresh()} />
                    ) : (
                        <DataTable
                            label={tr('common.users')}
                            columns={columns}
                            data={filteredUsers}
                            empty={hasFilters ? tr('users.noMatchingUsers') : tr('users.noUsersYet')}
                            rowClassName={(u) => (u.isActive ? undefined : 'opacity-60')}
                        />
                    )}
                </CardContent>
            </Card>

            <CreateUserDialog open={createOpen} onOpenChange={setCreateOpen} />
            <SetPasswordDialog
                user={passwordFor}
                onClose={() => setPasswordFor(null)}
                onSave={(input) => run(() => update.mutateAsync({ id: passwordFor!.id, input }), tr('users.passwordSet'), tr('users.failedToSetPassword'))}
            />
        </>
    );
}
