import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { FileText, ShieldCheck } from '@/components/icons';
import { Fragment, useEffect, type ReactNode } from 'react';
import { appInfoQuery, DEFAULT_BOT } from '@/api/app';
import { Button } from '@/components/ui/button';
import { usePageMeta } from '@/hooks/use-page-meta';
import { splitRichText, tr, type MessageKey } from '@/lib/i18n';
import { chipClass, PublicFooter, PublicHeader, PublicShell } from './public-shell';

function LegalLayout({
    active,
    icon,
    title,
    subtitle,
    children,
}: {
    active: 'privacy' | 'terms';
    icon: ReactNode;
    title: string;
    subtitle: string;
    children: ReactNode;
}) {
    const { data: info } = useQuery(appInfoQuery);
    const bot = info?.bot ?? DEFAULT_BOT;

    useEffect(() => {
        window.scrollTo({ top: 0 });
    }, [active]);

    return (
        <PublicShell>
            <PublicHeader
                botName={bot.name}
                actions={
                    <Button variant="outline" asChild>
                        <Link to="/dashboard">Dashboard</Link>
                    </Button>
                }
                chips={
                    <nav className="flex gap-2 overflow-x-auto px-3 pb-2 [scrollbar-width:none] md:px-6 md:pb-3">
                        <Link to="/" className={chipClass(false)}>
                            {tr('layout.home')}
                        </Link>
                        <Link to="/privacy" className={chipClass(active === 'privacy')}>
                            {tr('login.privacyPolicy')}
                        </Link>
                        <Link to="/terms" className={chipClass(active === 'terms')}>
                            {tr('login.termsOfService')}
                        </Link>
                    </nav>
                }
            />

            <main className="mx-auto w-full max-w-4xl px-3 py-8 md:px-6 md:py-12">
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    {icon}
                    {tr('legal.lastUpdated', { 0: tr('legal.lastUpdatedDate') })}
                </p>
                <h1 className="mt-2 text-2xl font-bold tracking-tight md:text-4xl">{title}</h1>
                <p className="mt-2 text-pretty text-muted-foreground">{subtitle}</p>
                <div className="mt-8 space-y-4 leading-relaxed">{children}</div>
            </main>

            <PublicFooter botName={bot.name} version={info?.version} />
        </PublicShell>
    );
}

function SectionBlock({ number, title, children }: { number: string; title: string; children: ReactNode }) {
    return (
        <section className="dash-spot space-y-3 rounded-xl border bg-card p-4 md:p-6">
            <h2 className="flex items-baseline gap-2.5 text-lg font-semibold text-foreground">
                <span className="text-sm text-[var(--ld-blue-ink)] tabular-nums">{number}</span>
                <span>{title}</span>
            </h2>
            <div className="space-y-2.5 text-foreground/85">{children}</div>
        </section>
    );
}

// ข้อความในคำแปลที่มี <b> / <code> / {slot} (ดู splitRichText)
function Rich({ k, slots }: { k: MessageKey; slots?: Record<string, ReactNode> }) {
    return splitRichText(tr(k)).map((token, i) =>
        token.tag === 'b' ? (
            <strong key={i}>{token.text}</strong>
        ) : token.tag === 'code' ? (
            <code key={i}>{token.text}</code>
        ) : token.tag === 'slot' ? (
            <Fragment key={i}>{slots?.[token.name]}</Fragment>
        ) : (
            <Fragment key={i}>{token.text}</Fragment>
        ),
    );
}

const List = ({ items }: { items: MessageKey[] }) => (
    <ul className="list-disc space-y-1.5 pl-5">
        {items.map((k) => (
            <li key={k}>
                <Rich k={k} />
            </li>
        ))}
    </ul>
);

const externalLink = (href: string, label: string) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-[var(--ld-blue-ink)] underline underline-offset-4 hover:text-foreground">
        {label}
    </a>
);

export function PrivacyPolicyPage() {
    usePageMeta('/privacy');

    return (
        <LegalLayout active="privacy" icon={<ShieldCheck className="size-3.5" />} title={tr('privacy.title')} subtitle={tr('privacy.subtitle')}>
            <SectionBlock number="01" title={tr('privacy.collectTitle')}>
                <p>{tr('privacy.collectIntro')}</p>
                <List items={['privacy.collectGuild', 'privacy.collectAccount', 'privacy.collectFeatures', 'privacy.collectLogs']} />
            </SectionBlock>

            <SectionBlock number="02" title={tr('privacy.isolationTitle')}>
                <p>
                    <Rich k="privacy.isolationIntro" />
                </p>
                <List items={['privacy.isolationOwner', 'privacy.isolationUser', 'privacy.isolationAdmin']} />
            </SectionBlock>

            <SectionBlock number="03" title={tr('privacy.securityTitle')}>
                <List items={['privacy.securityPasswords', 'privacy.securitySecrets', 'privacy.securityWebhook', 'privacy.securitySession']} />
            </SectionBlock>

            <SectionBlock number="04" title={tr('privacy.thirdPartyTitle')}>
                <p>{tr('privacy.thirdPartyIntro')}</p>
                <List items={['privacy.thirdPartyDiscord', 'privacy.thirdPartyGemini', 'privacy.thirdPartyWeather', 'privacy.thirdPartyDev']} />
            </SectionBlock>

            <SectionBlock number="05" title={tr('privacy.retentionTitle')}>
                <List items={['privacy.retentionAuto', 'privacy.retentionKick', 'privacy.retentionRequest']} />
            </SectionBlock>
        </LegalLayout>
    );
}

export function TermsOfServicePage() {
    usePageMeta('/terms');

    return (
        <LegalLayout active="terms" icon={<FileText className="size-3.5" />} title={tr('terms.title')} subtitle={tr('terms.subtitle')}>
            <SectionBlock number="01" title={tr('terms.acceptTitle')}>
                <p>
                    <Rich
                        k="terms.acceptBody"
                        slots={{
                            tos: externalLink('https://discord.com/terms', 'Discord Terms of Service'),
                            guidelines: externalLink('https://discord.com/guidelines', 'Discord Community Guidelines'),
                        }}
                    />
                </p>
            </SectionBlock>

            <SectionBlock number="02" title={tr('terms.scopeTitle')}>
                <List items={['terms.scopeOwner', 'terms.scopeResponsibility', 'terms.scopeNoSnooping']} />
            </SectionBlock>

            <SectionBlock number="03" title={tr('terms.useTitle')}>
                <p>{tr('terms.useIntro')}</p>
                <List items={['terms.useSpam', 'terms.useAttacks', 'terms.useAbuse']} />
            </SectionBlock>

            <SectionBlock number="04" title={tr('terms.availabilityTitle')}>
                <List items={['terms.availabilityFree', 'terms.availabilityMaintenance']} />
            </SectionBlock>

            <SectionBlock number="05" title={tr('terms.liabilityTitle')}>
                <List items={['terms.liabilitySuspend', 'terms.liabilityAsIs']} />
            </SectionBlock>
        </LegalLayout>
    );
}
