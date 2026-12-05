import type { ReactNode } from 'react';
import { trText } from '@/lib/i18n';
import { PageHelp } from '@/components/page-help';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { PAGE_GUIDES, type PageGuideKey } from '@/lib/page-guides';

// หัวของแต่ละหน้า: ชื่อ (h1) + คำอธิบายสั้นให้เข้าใจทันที + ปุ่มคู่มือ + ปุ่ม/สวิตช์ด้านขวา
export function PageHeader({ title, description, actions, help }: { title: string; description?: ReactNode; actions?: ReactNode; help?: PageGuideKey }) {
    title = trText(title);
    const guide = help ? PAGE_GUIDES()[help] : undefined;
    const resolvedDescription =
        description !== undefined ? (typeof description === 'string' ? trText(description) : description) : guide?.summary ? trText(guide.summary) : undefined;
    useDocumentTitle(title);
    return (
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/60 pb-4">
            <div className="min-w-0 flex-1 basis-72 space-y-1">
                <h1 className="text-2xl font-bold tracking-tight sm:text-[1.625rem]">{title}</h1>
                {resolvedDescription && <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">{resolvedDescription}</p>}
            </div>
            {(guide || actions) && (
                <div className="flex max-w-full flex-wrap items-center gap-2 pt-0.5">
                    {guide && <PageHelp guide={guide} />}
                    {actions}
                </div>
            )}
        </div>
    );
}
