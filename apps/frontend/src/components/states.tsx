import { tr } from '../lib/i18n';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { AlertCircle, Inbox, RefreshCw, type LucideIcon } from '@/components/icons';
import { isValidElement, type ReactNode } from 'react';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';

export function ErrorState({
    error,
    title = tr('common.failedToLoadData'),
    onRetry,
    className,
}: {
    error: unknown;
    title?: string;
    onRetry?: () => void;
    className?: string;
}) {
    return (
        <Alert variant="destructive" className={cn('rounded-xl p-4', className)}>
            <AlertCircle />
            <AlertTitle>{title}</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
                <span>{errorMessage(error)}</span>
                {onRetry && (
                    <Button type="button" size="sm" variant="outline" onClick={onRetry} className="shrink-0">
                        <RefreshCw /> {tr('common.tryAgain')}
                    </Button>
                )}
            </AlertDescription>
        </Alert>
    );
}

export function EmptyState({
    children,
    icon,
    title,
    description,
    action,
    className,
}: {
    children?: ReactNode;
    icon?: LucideIcon | ReactNode;
    title?: ReactNode;
    description?: ReactNode;
    action?: ReactNode;
    className?: string;
}) {
    const media = !icon ? <Inbox /> : isValidElement(icon) ? icon : typeof icon === 'function' || typeof icon === 'object' ? (() => {
        const IconComponent = icon as LucideIcon;
        return <IconComponent />;
    })() : icon;
    return (
        <Empty className={cn('rounded-2xl border border-dashed border-border/80 bg-muted/20', className)}>
            <EmptyHeader>
                <EmptyMedia variant="icon">{media}</EmptyMedia>
                {title && <EmptyTitle>{title}</EmptyTitle>}
                {description && <EmptyDescription>{description}</EmptyDescription>}
                {typeof children === 'string' ? <EmptyDescription>{children}</EmptyDescription> : null}
            </EmptyHeader>
            {(action || (children && typeof children !== 'string')) && (
                <EmptyContent className="text-sm text-muted-foreground">
                    {children && typeof children !== 'string' ? children : null}
                    {action}
                </EmptyContent>
            )}
        </Empty>
    );
}
