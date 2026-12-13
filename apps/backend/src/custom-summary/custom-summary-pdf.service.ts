import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import type { CustomSummaryResponse } from '@notstack/shared';
import {
    closePdfBrowser,
    findBrowserExecutable,
    getPdfBrowser,
    setPdfBrowserIdleTimeoutMs,
    withPdfSlot,
    type BrowserDiscoveryOptions,
} from './pdf-browser.manager';
import { buildReportHtml, type RenderCustomSummaryPdfOptions } from './pdf-report-html.builder';

export { buildReportHtml, closePdfBrowser, findBrowserExecutable, setPdfBrowserIdleTimeoutMs };
export type { BrowserDiscoveryOptions, RenderCustomSummaryPdfOptions };

/**
 * สร้างไฟล์ PDF รายงานธุรกิจภาษาไทยขนาด A4 ด้วย headless Chromium (page.pdf)
 * พร้อมฝังฟอนต์ Sarabun และจัดวางข้อความภาษาไทยอย่างสมบูรณ์เพื่อให้สระ/วรรณยุกต์ไม่ตกหล่นเวลาเลือกหรือคัดลอกข้อความ
 */
export async function renderCustomSummaryPdf(
    summary: CustomSummaryResponse,
    opts: RenderCustomSummaryPdfOptions,
): Promise<Buffer> {
    return withPdfSlot(async () => {
        const printedAt = opts.printedAt ?? new Date();
        const html = buildReportHtml(summary, opts, printedAt);
        const browser = await getPdfBrowser();
        const page = await browser.newPage();

        try {
            // Defense-in-depth: disable untrusted page JS and block all non-data: network/file requests
            await page.setJavaScriptEnabled(false);
            await page.setRequestInterception(true);
            page.on('request', (req) => {
                const url = req.url();
                if (url === 'about:blank' || url.startsWith('data:')) {
                    void req.continue();
                } else {
                    void req.abort('blockedbyclient');
                }
            });

            await page.setContent(html, { waitUntil: 'load', timeout: 30_000 });
            await page.evaluate('document.fonts.ready');

            const pdfBytes = await page.pdf({
                format: 'A4',
                preferCSSPageSize: true,
                printBackground: true,
            });

            return Buffer.from(pdfBytes);
        } finally {
            await page.close().catch(() => undefined);
        }
    });
}

@Injectable()
export class CustomSummaryPdfService implements OnModuleDestroy {
    render(summary: CustomSummaryResponse, opts: RenderCustomSummaryPdfOptions): Promise<Buffer> {
        return renderCustomSummaryPdf(summary, opts);
    }

    async onModuleDestroy(): Promise<void> {
        await closePdfBrowser();
    }
}
