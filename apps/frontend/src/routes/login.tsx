import { tr, trText } from '../lib/i18n';
import { Spinner } from '@/components/ui/spinner';
import { stringSearch } from '@/lib/search-params';
import { replaceSession } from '@/lib/session';
import { LOGIN_ERRORS, loginSchema, type MeResponse } from '@notstack/shared';
import { useForm } from '@tanstack/react-form';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router';
import { ArrowLeft } from '@/components/icons';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { appInfoQuery, DEFAULT_BOT } from '@/api/app';
import { authApi, meQuery, providersQuery } from '@/api/auth';
import { Field } from '@/components/field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DiscordIcon } from '@/components/discord-icon';
import { usePageMeta } from '@/hooks/use-page-meta';
import { apiUrl, errorMessage } from '@/lib/api';
import { SplashScreen } from '@/components/splash-screen';
import { PublicHeader, PublicShell, Stage } from '@/features/landing/public-shell';
import mascotLaptop from '@/features/landing/mascot/laptop.webp';

export const Route = createFileRoute('/login')({
    validateSearch: (search: Record<string, unknown>) => stringSearch(search, ['error', 'redirect']),
    // มี session ค้างอยู่ (เช่นเปิดลิงก์จากที่อื่นแล้ว access token หมดอายุ) → ต่ออายุแล้วเข้า Dashboard เลย
    beforeLoad: async ({ context }) => {
        // เริ่มโหลดช่องทาง login ไปพร้อมกัน ปุ่ม Discord จะได้ขึ้นเร็ว (ไม่สำเร็จ useQuery ในหน้าจะลองใหม่เอง)
        void context.queryClient.prefetchQuery(providersQuery);
        const me = await context.queryClient.ensureQueryData(meQuery);
        if (me) throw redirect({ to: '/dashboard' });
    },
    component: LoginPage,
    // splash ต่อจากใน index.html ทันที (ไม่รอ pendingMs) จะได้ไม่มีจังหวะจอว่าง
    pendingComponent: () => <SplashScreen />,
    pendingMs: 0,
});

function LoginPage() {
    const search = Route.useSearch();
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { data: providers } = useQuery(providersQuery);
    const { data: info } = useQuery(appInfoQuery);
    usePageMeta('/login');

    // ข้อความ error ที่ส่งกลับมาจาก Discord OAuth (/login?error=...)
    useEffect(() => {
        if (!search.error) return;
        toast.error(tr('login.loginFailed'), { description: trText(LOGIN_ERRORS[search.error]) ?? tr('login.somethingWentWrongPleaseTryAgain') });
        void navigate({ to: '/login', search: {}, replace: true });
    }, [search.error, navigate]);

    const form = useForm({
        defaultValues: { username: '', password: '' },
        validators: { onSubmit: loginSchema },
        onSubmit: async ({ value }) => {
            try {
                const result = await authApi.login(value);
                const me: MeResponse = { user: result.user, discordEnabled: Boolean(providers?.discord) };
                replaceSession(queryClient, me);
                await queryClient.invalidateQueries({ queryKey: meQuery.queryKey });
                toast.success(tr('login.loggedIn'));
                const safeRedirect = search.redirect?.startsWith('/') && !search.redirect.startsWith('//') ? search.redirect : '/dashboard';
                await navigate({ to: safeRedirect });
            } catch (err) {
                toast.error(tr('login.loginFailed2'), { description: errorMessage(err) });
            }
        },
    });

    const botName = info?.bot?.name ?? DEFAULT_BOT.name;

    return (
        <PublicShell>
            <PublicHeader
                botName={botName}
                actions={
                    <Button variant="outline" asChild>
                        <Link to="/" viewTransition>
                            <ArrowLeft aria-hidden="true" />
                            <span className="sr-only sm:not-sr-only">{tr('login.backToHome')}</span>
                        </Link>
                    </Button>
                }
            />

            <main className="mx-auto grid w-full max-w-6xl flex-1 content-start items-center gap-6 px-3 py-4 md:px-6 lg:grid-cols-[minmax(0,1fr)_25rem] lg:content-center lg:gap-10 lg:py-10">
                {/* เวทีเดียวกับ hero หน้า landing + มาสคอตถือโน้ตบุ๊ก (ท่าเดียวกับขั้น Login) */}
                <Stage className="aspect-[2/1] sm:aspect-[5/2] lg:aspect-[4/3]">
                    <div className="absolute inset-x-0 bottom-0 flex h-full items-end justify-center gap-4 px-4">
                        <img
                            src={mascotLaptop}
                            alt=""
                            width={505}
                            height={1088}
                            draggable={false}
                            className="landing-mascot landing-mascot-bob h-[86cqh] w-auto shrink-0 lg:h-[78cqh]"
                        />
                        <p className="landing-bubble relative mb-[10cqh] lg:mb-[34cqh] max-w-56 rounded-xl bg-secondary px-3 py-2 text-sm">{tr('login.mascotSay')}</p>
                    </div>
                </Stage>

                <div className="landing-login-card">
                    <div className="rounded-2xl border bg-card p-5 sm:p-8">
                        <h1 className="text-2xl font-bold tracking-tight">{botName} Dashboard</h1>
                        <p className="mt-1 text-sm text-pretty text-muted-foreground">{tr('login.logInToManageTheBot')}</p>
                        <form
                            className="mt-5 space-y-4"
                            onSubmit={(e) => {
                                e.preventDefault();
                                void form.handleSubmit();
                            }}
                        >
                            <form.Field name="username">
                                {(field) => (
                                    <Field label="Username" htmlFor={field.name} error={field.state.meta.errors[0]?.message}>
                                        <Input
                                            id={field.name}
                                            autoComplete="username"
                                            autoFocus
                                            className="h-11"
                                            value={field.state.value}
                                            onBlur={field.handleBlur}
                                            onChange={(e) => field.handleChange(e.target.value)}
                                        />
                                    </Field>
                                )}
                            </form.Field>
                            <form.Field name="password">
                                {(field) => (
                                    <Field label="Password" htmlFor={field.name} error={field.state.meta.errors[0]?.message}>
                                        <Input
                                            id={field.name}
                                            type="password"
                                            autoComplete="current-password"
                                            className="h-11"
                                            value={field.state.value}
                                            onBlur={field.handleBlur}
                                            onChange={(e) => field.handleChange(e.target.value)}
                                        />
                                    </Field>
                                )}
                            </form.Field>
                            <form.Subscribe selector={(state) => state.isSubmitting}>
                                {(isSubmitting) => (
                                    <Button
                                        type="submit"
                                        className="h-11 w-full"
                                        disabled={isSubmitting}
                                    >
                                        {isSubmitting && <Spinner />}
                                        Login
                                    </Button>
                                )}
                            </form.Subscribe>
                        </form>

                        {providers?.discord && (
                            <>
                                <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
                                    {tr('login.or')}
                                </div>
                                <Button
                                    asChild
                                    className="h-11 w-full bg-[#5865F2] text-white hover:bg-[#4752C4]"
                                >
                                    {/* ลิงก์ธรรมดา (ไม่ใช่ SPA) เพราะต้องออกไปหน้า Discord แล้วกลับมาที่ callback ของ API */}
                                    <a href={apiUrl('/auth/discord')}>
                                        <DiscordIcon />
                                        {tr('login.logInWithDiscord')}
                                    </a>
                                </Button>
                            </>
                        )}

                        <p className="mt-6 text-center text-xs text-muted-foreground">
                            {tr('login.byLoggingInYouAcceptThe')}{' '}
                            <Link to="/terms" className="text-[var(--ld-blue-ink)] underline underline-offset-4 hover:text-foreground">
                                {tr('login.termsOfService')}
                            </Link>{' '}
                            {tr('common.and')}{' '}
                            <Link to="/privacy" className="text-[var(--ld-blue-ink)] underline underline-offset-4 hover:text-foreground">
                                {tr('login.privacyPolicy')}
                            </Link>
                        </p>
                    </div>
                </div>
            </main>
        </PublicShell>
    );
}
