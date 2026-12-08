import { tr } from '../../../lib/i18n';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { ArrowDownToLine, Copy, Download, FileText, RefreshCw, WrapText } from '@/components/icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { logFileQuery, logFilesQuery } from '@/api/bot';
import { PageHeader } from '@/components/page-header';
import { PillTabs } from '@/components/report';
import { SearchInput } from '@/components/search-input';
import { LogContentSkeleton } from '@/components/skeleton/app-pages';
import { EmptyState, ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';

export const Route = createFileRoute('/_app/_admin/logs')({
    loader: ({ context }) => context.queryClient.ensureQueryData(logFilesQuery).catch(() => undefined),
    component: LogsPage,
});

type LogLevel = 'all' | 'error' | 'warn' | 'info';

function detectLevel(line: string): Exclude<LogLevel, 'all'> | null {
    if (/\b(ERROR|FATAL|ERR|EXCEPTION|UNHANDLED)\b|❌/i.test(line)) return 'error';
    if (/\b(WARN|WARNING)\b|⚠️/i.test(line)) return 'warn';
    if (/\b(INFO|READY|LOG)\b/i.test(line)) return 'info';
    return null;
}

function LogsPage() {
    const [selectedFile, setSelectedFile] = useState('');
    const [search, setSearch] = useState('');
    const [level, setLevel] = useState<LogLevel>('all');
    const [wrap, setWrap] = useState(true);
    const files = useQuery(logFilesQuery);
    // เลือกไฟล์แรกอัตโนมัติเมื่อโหลดรายชื่อเสร็จ จะได้เห็นข้อมูลทันทีโดยไม่ต้องคลิกซ้ำ
    const file = selectedFile || files.data?.[0] || '';
    const content = useQuery(logFileQuery(file));
    const viewer = useRef<HTMLDivElement>(null);

    const parsed = useMemo(() => {
        if (!content.data) return { lines: [] as { num: number; text: string; level: Exclude<LogLevel, 'all'> | null }[], counts: { error: 0, warn: 0, info: 0 } };
        const raw = content.data.split(/\r?\n/);
        const counts = { error: 0, warn: 0, info: 0 };
        const lines = raw.map((text, idx) => {
            const lvl = detectLevel(text);
            if (lvl) counts[lvl]++;
            return { num: idx + 1, text, level: lvl };
        });
        return { lines, counts };
    }, [content.data]);

    const visibleLines = useMemo(() => {
        const q = search.trim().toLowerCase();
        return parsed.lines.filter((entry) => {
            if (level !== 'all' && entry.level !== level) return false;
            if (q && !entry.text.toLowerCase().includes(q)) return false;
            return true;
        });
    }, [parsed.lines, level, search]);

    const scrollToBottom = () => {
        if (viewer.current) viewer.current.scrollTop = viewer.current.scrollHeight;
    };

    // เลื่อนไปท้ายไฟล์ (บรรทัดล่าสุด) เมื่อเปิดไฟล์ใหม่หรือโหลดเสร็จ
    useEffect(() => {
        if (!search && level === 'all') scrollToBottom();
    }, [content.data, file, search, level]);

    const copyLogs = () => {
        const text = visibleLines.map((l) => l.text).join('\n');
        if (!text) return;
        void navigator.clipboard.writeText(text).then(
            () => toast.success(tr('common.copied', { 0: file || 'logs' })),
            () => toast.error(tr('common.copyFailed')),
        );
    };

    const downloadLogs = () => {
        if (!content.data || !file) return;
        const blob = new Blob([content.data], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = file;
        link.click();
        URL.revokeObjectURL(url);
    };

    return (
        <>
            <PageHeader
                help="logs"
                title={tr('common.botLogFiles')}
                description={tr('logs.botActivityAndNotificationsChatMessages')}
                actions={
                    <Button
                        variant="outline"
                        onClick={() => void (file ? content.refetch() : files.refetch())}
                        disabled={content.isFetching || files.isFetching}
                    >
                        <RefreshCw className={content.isFetching || files.isFetching ? 'animate-spin' : undefined} /> {tr('common.refresh')}
                    </Button>
                }
            />

            <Card>
                <CardContent className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                        <Select
                            value={file}
                            onValueChange={(next) => {
                                setSelectedFile(next);
                                setSearch('');
                                setLevel('all');
                            }}
                            disabled={!files.data?.length}
                        >
                            <SelectTrigger className="w-full sm:w-72" aria-label={tr('logs.pickALogFile')}>
                                <FileText className="size-4 text-muted-foreground" />
                                <SelectValue
                                    placeholder={
                                        files.isLoading ? tr('logs.loadingFile') : files.data?.length ? tr('logs.pickALogFile') : tr('logs.noLogFilesYet')
                                    }
                                />
                            </SelectTrigger>
                            <SelectContent className="max-h-80">
                                {files.data?.map((name) => (
                                    <SelectItem key={name} value={name}>
                                        {name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>

                        <SearchInput
                            value={search}
                            onChange={setSearch}
                            placeholder={tr('logs.searchInFile')}
                            className="w-full sm:w-64"
                        />

                        <PillTabs<LogLevel>
                            label="Log level"
                            value={level}
                            onChange={setLevel}
                            options={[
                                { value: 'all', label: tr('logs.levelAll') },
                                { value: 'error', label: `${tr('logs.levelError')}${parsed.counts.error ? ` (${parsed.counts.error})` : ''}` },
                                { value: 'warn', label: `${tr('logs.levelWarn')}${parsed.counts.warn ? ` (${parsed.counts.warn})` : ''}` },
                                { value: 'info', label: tr('logs.levelInfo') },
                            ]}
                        />

                        <div className="ms-auto flex items-center gap-1">
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <Button
                                        type="button"
                                        variant={wrap ? 'secondary' : 'outline'}
                                        size="icon"
                                        aria-pressed={wrap}
                                        aria-label={tr('logs.wrapLines')}
                                        onClick={() => setWrap((w) => !w)}
                                    >
                                        <WrapText />
                                    </Button>
                                </TooltipTrigger>
                                <TooltipContent>{tr('logs.wrapLines')}</TooltipContent>
                            </Tooltip>
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="icon"
                                        disabled={!visibleLines.length}
                                        aria-label={tr('logs.copyLogs')}
                                        onClick={copyLogs}
                                    >
                                        <Copy />
                                    </Button>
                                </TooltipTrigger>
                                <TooltipContent>{tr('logs.copyLogs')}</TooltipContent>
                            </Tooltip>
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="icon"
                                        disabled={!content.data}
                                        aria-label={tr('logs.downloadLog')}
                                        onClick={downloadLogs}
                                    >
                                        <Download />
                                    </Button>
                                </TooltipTrigger>
                                <TooltipContent>{tr('logs.downloadLog')}</TooltipContent>
                            </Tooltip>
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="icon"
                                        disabled={!visibleLines.length}
                                        aria-label={tr('logs.jumpToLatest')}
                                        onClick={scrollToBottom}
                                    >
                                        <ArrowDownToLine />
                                    </Button>
                                </TooltipTrigger>
                                <TooltipContent>{tr('logs.jumpToLatest')}</TooltipContent>
                            </Tooltip>
                        </div>
                    </div>

                    {files.error && <ErrorState error={files.error} onRetry={() => void files.refetch()} />}

                    {file && !content.isLoading && !content.error && (
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            <span className="font-mono font-medium text-foreground">{file}</span>
                            <span aria-hidden>·</span>
                            <span className="tabular-nums">
                                {tr('logs.linesSummary', { shown: formatNumber(visibleLines.length), total: formatNumber(parsed.lines.length) })}
                            </span>
                            {parsed.counts.error > 0 && (
                                <Badge variant="destructive" className="tabular-nums">
                                    {parsed.counts.error} {tr('logs.levelError')}
                                </Badge>
                            )}
                            {parsed.counts.warn > 0 && (
                                <Badge variant="warning" className="tabular-nums">
                                    {parsed.counts.warn} {tr('logs.levelWarn')}
                                </Badge>
                            )}
                        </div>
                    )}

                    {!file ? (
                        <EmptyState icon={FileText}>{tr('logs.pickALogFileAboveTo')}</EmptyState>
                    ) : content.isLoading ? (
                        <div className="rounded-xl border bg-muted/40 p-4">
                            <LogContentSkeleton />
                        </div>
                    ) : content.error ? (
                        <ErrorState error={content.error} title={tr('logs.failedToLoadLogFileContent')} onRetry={() => void content.refetch()} />
                    ) : !content.data ? (
                        <EmptyState icon={FileText}>{tr('logs.emptyFile')}</EmptyState>
                    ) : visibleLines.length === 0 ? (
                        <EmptyState icon={FileText}>{tr('logs.noMatchingLines')}</EmptyState>
                    ) : (
                        <div
                            ref={viewer}
                            role="log"
                            aria-label={file}
                            className="h-[62vh] overflow-auto rounded-xl border border-border bg-muted/40 font-mono text-xs leading-relaxed"
                        >
                            <div className="divide-y divide-border/30 py-1">
                                {visibleLines.map((entry) => (
                                    <div
                                        key={entry.num}
                                        className={cn(
                                            'flex gap-3 px-3 py-0.5 hover:bg-muted/70',
                                            entry.level === 'error' && 'bg-destructive/8 text-destructive',
                                            entry.level === 'warn' && 'bg-warning/8 text-warning',
                                        )}
                                    >
                                        <span className="w-10 shrink-0 text-right text-[11px] text-muted-foreground/60 tabular-nums select-none">
                                            {entry.num}
                                        </span>
                                        <span className={cn('min-w-0 flex-1', wrap ? 'break-words whitespace-pre-wrap' : 'whitespace-pre')}>
                                            {entry.text || ' '}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </CardContent>
            </Card>
        </>
    );
}
