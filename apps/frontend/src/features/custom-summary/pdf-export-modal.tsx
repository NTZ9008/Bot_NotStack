import { tr } from '../../lib/i18n';
import { Checkbox } from '@/components/ui/checkbox';
import { Spinner } from '@/components/ui/spinner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import type {
    CustomSummaryDetailMode,
    CustomSummaryPdfRequestInput,
    CustomSummaryPdfTheme,
    CustomSummaryResponse,
    CustomSummarySendFormat,
} from '@notstack/shared';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Download, FileSpreadsheet, FileText, Moon, Send, Sun } from '@/components/icons';
import { useEffect, useMemo, useState } from 'react';
import { exportCustomSummaryCsv, exportCustomSummaryPdf, sendCustomSummaryDiscord } from '@/api/custom-summary';
import { guildChannelsQuery } from '@/api/guilds';
import { ChannelSelect } from '@/components/channel-select';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { downloadBlob, errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { formatBangkokDateTime } from './timezone';

export interface PdfExportModalProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    guildId: string;
    adminName: string;
    summary: CustomSummaryResponse;
    queryPayload: CustomSummaryPdfRequestInput | null;
}

/** Modal ตั้งค่าและดาวน์โหลดรายงาน PDF/CSV หรือส่งเข้าห้อง Discord โดยตรง (Bottom-Sheet บนมือถือ) */
export function PdfExportModal({ open, onOpenChange, guildId, adminName, summary, queryPayload }: PdfExportModalProps) {
    const defaultTitle = tr('customSummary.serverActivitySummaryFor', { 0: summary.guild.name });
    const [title, setTitle] = useState(defaultTitle);
    const [theme, setTheme] = useState<CustomSummaryPdfTheme>('dark');
    const [detailMode, setDetailMode] = useState<CustomSummaryDetailMode>('executive');
    const [maskIds, setMaskIds] = useState(false);
    const [targetChannelId, setTargetChannelId] = useState('');
    const [sendFormat, setSendFormat] = useState<CustomSummarySendFormat>('both');
    const [busyMode, setBusyMode] = useState<'pdf' | 'csv' | 'discord' | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [lastExportInfo, setLastExportInfo] = useState<string | null>(null);

    const { data: guildChannels = [] } = useQuery({ ...guildChannelsQuery(guildId), enabled: open });
    const sendableChannels = useMemo(
        () => guildChannels.filter((ch) => !ch.isCategory && !ch.isVoice && ch.sendable),
        [guildChannels],
    );

    useEffect(() => {
        if (open) {
            setError(null);
            setLastExportInfo(null);
            setTitle((prev) => prev.trim() || defaultTitle);
        }
    }, [open, defaultTitle]);

    const busy = busyMode !== null;

    const handleDownloadPdf = async () => {
        if (!queryPayload || busy) return;
        const cleanTitle = title.trim();
        if (!cleanTitle) {
            setError(tr('customSummary.pleaseEnterAReportTitle'));
            return;
        }

        setBusyMode('pdf');
        setError(null);
        setLastExportInfo(null);

        try {
            const { blob, filename } = await exportCustomSummaryPdf(guildId, {
                ...queryPayload,
                title: cleanTitle,
                theme,
                detailMode,
                includeDetailedLogs: detailMode === 'detailed',
                maskIds,
            });

            downloadBlob(blob, filename || `notstack-summary-${guildId}.pdf`);

            const kb = Math.max(1, Math.round(blob.size / 1024));
            setLastExportInfo(tr('customSummary.pdfCreatedKbDownloaded', { 0: kb.toLocaleString('en-US') }));
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setBusyMode(null);
        }
    };

    const handleDownloadCsv = async () => {
        if (!queryPayload || busy) return;
        const cleanTitle = title.trim();
        if (!cleanTitle) {
            setError(tr('customSummary.pleaseEnterAReportTitle'));
            return;
        }

        setBusyMode('csv');
        setError(null);
        setLastExportInfo(null);

        try {
            const { blob, filename } = await exportCustomSummaryCsv(guildId, {
                ...queryPayload,
                title: cleanTitle,
                includeDetailedLogs: detailMode === 'detailed',
                maskIds,
            });

            downloadBlob(blob, filename || `notstack-summary-${guildId}.csv`);

            const kb = Math.max(1, Math.round(blob.size / 1024));
            setLastExportInfo(tr('customSummary.csvCreatedDownloaded', { 0: kb.toLocaleString('en-US') }));
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setBusyMode(null);
        }
    };

    const handleSendDiscord = async () => {
        if (!queryPayload || busy) return;
        const cleanTitle = title.trim();
        if (!cleanTitle) {
            setError(tr('customSummary.pleaseEnterAReportTitle'));
            return;
        }
        if (!targetChannelId) {
            setError(tr('customSummary.pleaseSelectTargetChannel'));
            return;
        }

        setBusyMode('discord');
        setError(null);
        setLastExportInfo(null);

        try {
            const result = await sendCustomSummaryDiscord(guildId, {
                ...queryPayload,
                title: cleanTitle,
                theme,
                detailMode,
                includeDetailedLogs: detailMode === 'detailed',
                maskIds,
                targetChannelId,
                format: sendFormat,
            });
            setLastExportInfo(tr('customSummary.sentToDiscordSuccess', { 0: result.channelName }));
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setBusyMode(null);
        }
    };

    const isLight = theme === 'light';

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="inset-x-0 top-auto bottom-0 left-0 flex h-[92dvh] max-h-[92dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-t-3xl rounded-b-none border-border bg-card p-0 text-foreground sm:inset-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:h-auto sm:max-h-[90dvh] sm:max-w-2xl sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl">
                <div aria-hidden="true" className="flex justify-center bg-card pt-2 sm:hidden">
                    <span className="h-1 w-10 rounded-full bg-border" />
                </div>

                <DialogHeader className="shrink-0 border-b border-border px-4 py-3.5 pr-11 sm:px-5 sm:py-4">
                    <DialogTitle className="flex items-center gap-2 text-base text-foreground sm:text-lg">
                        <FileText className="size-5 text-highlight" />
                        {tr('customSummary.pdfReportExportSettings')}
                    </DialogTitle>
                    <DialogDescription className="text-xs text-muted-foreground">{tr('customSummary.createsAnA4PdfWithFull')}</DialogDescription>
                </DialogHeader>

                <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-4 py-3.5 sm:px-5 sm:py-4">
                    {/* 1. ชื่อหัวข้อรายงาน */}
                    <div className="space-y-1.5">
                        <Label htmlFor="pdf-report-title" className="text-xs font-medium text-muted-foreground">
                            {tr('customSummary.reportTitle')}
                        </Label>
                        <Input
                            id="pdf-report-title"
                            value={title}
                            maxLength={160}
                            onChange={(e) => setTitle(e.target.value)}
                            placeholder={tr('customSummary.eGMonthlyNotstackoverflowServerActivity')}
                            className="h-9 border-border bg-background text-sm text-foreground"
                        />
                    </div>

                    {/* 2. เลือกโทนสี PDF */}
                    <div className="space-y-1.5">
                        <span id="pdf-theme-label" className="block text-xs font-medium text-muted-foreground">
                            {tr('customSummary.pdfColorScheme')}
                        </span>
                        <div role="group" aria-labelledby="pdf-theme-label" className="grid gap-2.5 sm:grid-cols-2 sm:gap-3">
                            <button
                                type="button"
                                aria-pressed={theme === 'dark'}
                                onClick={() => setTheme('dark')}
                                className={cn(
                                    'flex items-start gap-3 rounded-xl border p-3 text-left transition-all',
                                    theme === 'dark' ? 'border-highlight bg-highlight/15' : 'border-border bg-background hover:border-border',
                                )}
                            >
                                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-highlight">
                                    <Moon className="size-4" />
                                </span>
                                <div>
                                    <div className="text-xs font-semibold text-foreground">Dark Theme</div>
                                    <p className="mt-0.5 text-[11px] text-muted-foreground">{tr('customSummary.navyBackground0b0e17BestForViewing')}</p>
                                </div>
                            </button>

                            <button
                                type="button"
                                aria-pressed={theme === 'light'}
                                onClick={() => setTheme('light')}
                                className={cn(
                                    'flex items-start gap-3 rounded-xl border p-3 text-left transition-all',
                                    theme === 'light' ? 'border-highlight bg-highlight/15' : 'border-border bg-background hover:border-border',
                                )}
                            >
                                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-amber-700">
                                    <Sun className="size-4" />
                                </span>
                                <div>
                                    <div className="text-xs font-semibold text-foreground">Print-Friendly Light Theme</div>
                                    <p className="mt-0.5 text-[11px] text-muted-foreground">{tr('customSummary.whiteBackgroundFfffffSavesInkBest')}</p>
                                </div>
                            </button>
                        </div>
                    </div>

                    {/* 3. ซ่อน/แสดง Log รายบรรทัด */}
                    <div className="space-y-1.5">
                        <span id="pdf-detail-label" className="block text-xs font-medium text-muted-foreground">
                            {tr('customSummary.reportDetailLevel')}
                        </span>
                        <div role="group" aria-labelledby="pdf-detail-label" className="grid gap-2.5 sm:grid-cols-2 sm:gap-3">
                            <button
                                type="button"
                                aria-pressed={detailMode === 'executive'}
                                onClick={() => setDetailMode('executive')}
                                className={cn(
                                    'rounded-xl border p-3 text-left transition-all',
                                    detailMode === 'executive' ? 'border-highlight bg-highlight/15' : 'border-border bg-background hover:border-border',
                                )}
                            >
                                <div className="text-xs font-semibold text-foreground">Executive Summary</div>
                                <p className="mt-0.5 text-[11px] text-muted-foreground">{tr('customSummary.kpiSummaryComparisonChartsAndTables')}</p>
                            </button>

                            <button
                                type="button"
                                aria-pressed={detailMode === 'detailed'}
                                onClick={() => setDetailMode('detailed')}
                                className={cn(
                                    'rounded-xl border p-3 text-left transition-all',
                                    detailMode === 'detailed' ? 'border-highlight bg-highlight/15' : 'border-border bg-background hover:border-border',
                                )}
                            >
                                <div className="text-xs font-semibold text-foreground">Full Detailed Report</div>
                                <p className="mt-0.5 text-[11px] text-muted-foreground">
                                    {tr('customSummary.everythingAboveALineByLine')}
                                    {summary.detailedLogs.length} {tr('customSummary.entries2')}
                                </p>
                            </button>
                        </div>
                    </div>

                    {/* ตัวเลือกความเป็นส่วนตัวในไฟล์ */}
                    <label
                        aria-label={tr('customSummary.hideDiscordUserIdsAndServer')}
                        className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs"
                    >
                        <div>
                            <div className="font-medium text-foreground">{tr('customSummary.hideDiscordUserIdsAndServer')}</div>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">{tr('customSummary.turnOnWhenSharingTheReport')}</p>
                        </div>
                        <Checkbox checked={maskIds} onCheckedChange={(checked) => setMaskIds(checked === true)} />
                    </label>

                    {/* 4. ส่งรายงานเข้าห้อง Discord โดยตรง */}
                    <div className="space-y-2.5 rounded-xl border border-border bg-muted/25 p-3.5">
                        <div>
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                                <Send className="size-3.5 text-highlight" />
                                {tr('customSummary.sendToDiscordSectionTitle')}
                            </div>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">{tr('customSummary.sendToDiscordSectionDesc')}</p>
                        </div>

                        <div className="grid gap-2.5 sm:grid-cols-2">
                            <div className="space-y-1">
                                <Label className="text-[11px] text-muted-foreground">{tr('customSummary.targetChannel')}</Label>
                                <ChannelSelect
                                    channels={sendableChannels}
                                    value={targetChannelId}
                                    onChange={setTargetChannelId}
                                    aria-label={tr('customSummary.targetChannel')}
                                    className="h-9 bg-background text-xs"
                                />
                            </div>
                            <div className="space-y-1">
                                <span className="block text-[11px] text-muted-foreground">{tr('customSummary.sendFormat')}</span>
                                <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-background p-1">
                                    {(
                                        [
                                            { id: 'both', label: tr('customSummary.sendFormatBoth') },
                                            { id: 'embed', label: tr('customSummary.sendFormatEmbed') },
                                            { id: 'pdf', label: tr('customSummary.sendFormatPdf') },
                                        ] as const
                                    ).map((opt) => (
                                        <button
                                            key={opt.id}
                                            type="button"
                                            aria-pressed={sendFormat === opt.id}
                                            onClick={() => setSendFormat(opt.id)}
                                            className={cn(
                                                'rounded-md px-1.5 py-1.5 text-[11px] font-medium transition-colors',
                                                sendFormat === opt.id
                                                    ? 'bg-primary text-primary-foreground'
                                                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                                            )}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>

                        <Button
                            type="button"
                            variant="outline"
                            onClick={handleSendDiscord}
                            disabled={busy || !queryPayload || !targetChannelId}
                            className="h-9 w-full border-highlight/40 bg-highlight/10 text-xs font-medium text-highlight hover:bg-highlight/20 hover:text-highlight sm:w-auto"
                        >
                            {busyMode === 'discord' ? <Spinner className="mr-1.5 size-4" /> : <Send className="mr-1.5 size-3.5" />}
                            {busyMode === 'discord' ? tr('customSummary.sendingToDiscord') : tr('customSummary.sendToDiscordBtn')}
                        </Button>
                    </div>

                    {/* 5. ตัวอย่างหัว-ท้ายหน้ากระดาษ A4 */}
                    <div
                        className={cn(
                            'rounded-xl border p-3.5 text-xs transition-colors',
                            isLight ? 'border-slate-300 bg-white text-slate-900' : 'border-border bg-background text-foreground',
                        )}
                    >
                        <div className="flex items-center justify-between gap-2 border-b pb-2 text-[11px] opacity-80">
                            <span className="truncate font-semibold text-highlight">Bot_NotStack V5.0.0 • {summary.guild.name}</span>
                            <span className="shrink-0">{tr('customSummary.a4AutomaticPageBreaks')}</span>
                        </div>
                        <div className="mt-2 font-semibold">{title.trim() || defaultTitle}</div>
                        <div className="mt-1 grid gap-1 text-[11px] opacity-75 sm:grid-cols-2">
                            <span>
                                {tr('customSummary.dataRange')} {formatBangkokDateTime(summary.range.from)} - {formatBangkokDateTime(summary.range.to)}
                            </span>
                            <span>
                                {tr('customSummary.exportedByAdmin')} {adminName}
                            </span>
                            <span>
                                {tr('customSummary.filteredChannels')}{' '}
                                {summary.filters.selectedChannels.length === 0
                                    ? tr('customSummary.allChannels', { 0: summary.availableChannels.length })
                                    : tr('customSummary.channels', { 0: summary.filters.selectedChannels.length })}
                            </span>
                            <span>
                                {tr('customSummary.mode')} {detailMode === 'detailed' ? 'Full Detailed Report' : 'Executive Summary'}
                            </span>
                        </div>
                        <div className="mt-2.5 flex items-center justify-between border-t pt-2 text-[10px] opacity-65">
                            <span>Generated by Bot_NotStack Dashboard</span>
                            <span>{tr('customSummary.page1OfY')}</span>
                        </div>
                    </div>

                    {error && (
                        <Alert variant="destructive">
                            <AlertDescription>{error}</AlertDescription>
                        </Alert>
                    )}
                    {lastExportInfo && (
                        <Alert variant="success">
                            <CheckCircle2 />
                            <AlertDescription>{lastExportInfo}</AlertDescription>
                        </Alert>
                    )}
                </div>

                <DialogFooter className="grid shrink-0 grid-cols-2 gap-2 border-t border-border bg-muted/40 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex sm:flex-row sm:items-center sm:justify-end sm:px-5">
                    <Button
                        type="button"
                        variant="ghost"
                        onClick={() => onOpenChange(false)}
                        className="h-9 text-muted-foreground hover:bg-muted hover:text-foreground sm:h-8"
                    >
                        {tr('customSummary.close')}
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        onClick={handleDownloadCsv}
                        disabled={busy || !queryPayload}
                        className="h-9 sm:h-8"
                    >
                        {busyMode === 'csv' ? <Spinner className="mr-1.5 size-4" /> : <FileSpreadsheet className="mr-1.5 size-4" />}
                        {busyMode === 'csv' ? tr('customSummary.exportingCsv') : tr('customSummary.exportCsv')}
                    </Button>
                    <Button
                        type="button"
                        onClick={handleDownloadPdf}
                        disabled={busy || !queryPayload}
                        className="col-span-2 h-9 bg-primary text-primary-foreground hover:bg-primary/80 sm:col-span-1 sm:h-8"
                    >
                        {busyMode === 'pdf' ? <Spinner className="mr-1.5 size-4" /> : <Download className="mr-1.5 size-4" />}
                        {busyMode === 'pdf' ? tr('customSummary.creatingPdf') : tr('customSummary.downloadPdf')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
