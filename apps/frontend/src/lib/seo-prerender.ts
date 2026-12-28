// ==========================================
// 🏗️ ใช้ตอน build เท่านั้น (vite.config.ts) — เขียน <head> และเนื้อหา HTML ล่วงหน้าของแต่ละหน้าสาธารณะ
// แยกจาก seo.ts เพื่อไม่ให้เนื้อหา landing (content.ts) ติดไปกับ JS ของหน้า login / privacy / terms
// ห้ามใช้ DOM: รันบน Node
// ==========================================
import type { Plugin, Rollup } from 'vite';
import { FEATURE_GROUPS } from '../features/landing/content';
import { translate, type MessageKey } from './i18n';
import { LOGIN_MASCOT_SIZES, PAGES, SITE_ORIGIN, type PublicPath } from './seo';

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// HTML ล่วงหน้าเป็นภาษาไทยเสมอ (index.html lang="th")
const th = (key: MessageKey) => escapeHtml(translate('th', key));

const footerLinks = () =>
    `<nav><a href="/">${th('layout.home')}</a> · <a href="/login">${th('seo.loginDashboard')}</a> · <a href="/privacy">${th('login.privacyPolicy')}</a> · <a href="/terms">${th('login.termsOfService')}</a></nav>`;

const simpleBody = (heading: MessageKey, text: MessageKey) => () =>
    `<main class="seo-prerender"><h1>${th(heading)}</h1><p>${th(text)}</p>${footerLinks()}</main>`;

// ที่อยู่รูปมาสคอตหน้า login (ขนาดเต็ม / ย่อ)
interface LoginMascot {
    full: string;
    small: string;
}
const NO_MASCOT: LoginMascot = { full: '', small: '' };

// ฉากหน้า login (class ต้องตรงกับ routes/login.tsx) แทน splash: เห็นหน้าจริงได้ก่อน JavaScript โหลดเสร็จ — main.tsx คงฉากนี้ไว้จน route พร้อม
// ข้อความไทยซ่อนเมื่อผู้ใช้เลือก English (theme-boot.js ตั้ง lang ให้ก่อนวาดหน้า)
const TH_ONLY = '[&:lang(en)]:invisible';
const loginScene = (mascot = NO_MASCOT) =>
    `<div class="landing dark relative isolate flex min-h-svh flex-col overflow-hidden bg-[var(--ld-bg)] text-foreground">` +
    `<div aria-hidden="true" class="landing-stage-light absolute inset-0 -z-10"></div><div class="h-16"></div>` +
    `<main class="mx-auto grid w-full max-w-5xl flex-1 content-center items-center gap-8 px-4 py-10 lg:grid-cols-[1fr_26rem] lg:gap-14">` +
    `<div class="flex items-end gap-3 sm:gap-6">` +
    `<img src="${mascot.full}" srcset="${mascot.small} 252w, ${mascot.full} 505w" sizes="${LOGIN_MASCOT_SIZES}" alt="" width="505" height="1088" fetchpriority="high" class="landing-mascot h-36 w-auto shrink-0 sm:h-48 lg:h-80">` +
    `<div class="min-w-0 pb-3">` +
    `<p class="landing-bubble relative inline-block max-w-xs rounded-2xl bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 shadow-xl shadow-black/30 sm:text-base ${TH_ONLY}">${th('login.mascotSay')}</p>` +
    `<p class="mt-5 font-mono text-xs tracking-[0.3em] text-[var(--ld-blue-ink)] uppercase">Dashboard</p>` +
    `<h1 class="mt-1.5 text-[clamp(1.9rem,4.5vw,3.25rem)] leading-tight font-black tracking-tight">Bot_NotStack <span class="text-[var(--ld-blue-ink)]">Dashboard</span></h1>` +
    `<p class="mt-2 max-w-sm text-pretty text-slate-300 ${TH_ONLY}">${th('login.logInToManageTheBot')}</p></div></div>` +
    `<div class="mt-10 flex min-h-[33rem] flex-col items-center justify-center gap-6 rounded-[50%_50%_2.5rem_2.5rem/6rem_6rem_2.5rem_2.5rem] border border-white/12 bg-[var(--ld-card)]/85 px-6 py-14 text-center text-xs text-slate-400 lg:mt-0">` +
    `<div class="app-splash__bar"><span></span></div><div class="${TH_ONLY}">${footerLinks()}</div></div></main></div>`;

// HTML ล่วงหน้าใน #root — บอทที่ไม่รัน JavaScript ยังเห็นเนื้อหา; React แทนที่ทั้งหมดตอนโหลดเสร็จ (ใช้ตอน build เท่านั้น ไม่ติดไปกับ JS ของหน้าเว็บ)
const BODIES: Record<PublicPath, (mascot?: LoginMascot) => string> = {
    '/': () =>
        `<main class="seo-prerender"><h1>${th('seo.homeH1')}</h1><p>${th('seo.homeIntro')}</p>` +
        FEATURE_GROUPS()
            .map(
                (group) =>
                    `<section><h2>${escapeHtml(group.label)} — ${escapeHtml(group.intro)}</h2><ul>` +
                    group.features.map((f) => `<li><strong>${escapeHtml(f.title)}</strong>: ${escapeHtml(f.description)}</li>`).join('') +
                    `</ul></section>`,
            )
            .join('') +
        `<section><h2>${th('seo.stepsTitle')}</h2><ol><li>${th('seo.stepInvite')}</li><li>${th('seo.stepLogin')}</li><li>${th('landing.stepSetupText')}</li></ol></section>` +
        `${footerLinks()}</main>`,
    '/privacy': simpleBody('seo.privacyH1', 'seo.privacyIntro'),
    '/terms': simpleBody('seo.termsH1', 'seo.termsIntro'),
    '/login': loginScene,
};

/** เขียน title / description / canonical / Open Graph / Twitter ของหน้านั้นลงใน index.html ที่ build แล้ว พร้อมเนื้อหาล่วงหน้าใน #root */
export function renderPageHtml(html: string, path: PublicPath, mascot?: LoginMascot): string {
    const page = { title: translate('th', PAGES[path].title), description: translate('th', PAGES[path].description) };
    const url = `${SITE_ORIGIN}${path}`;
    const meta: Record<string, string> = {
        description: page.description,
        'og:title': page.title,
        'og:description': page.description,
        'og:url': url,
        'twitter:title': page.title,
        'twitter:description': page.description,
    };
    let out = html.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(page.title)}</title>`);
    for (const [key, value] of Object.entries(meta)) {
        out = out.replace(new RegExp(`(<meta\\s+(?:name|property)="${key}"\\s+content=")[^"]*(")`), (_, a: string, b: string) => a + escapeHtml(value) + b);
    }
    out = out.replace(/(<link rel="canonical" href=")[^"]*(")/, (_, a: string, b: string) => a + url + b);
    // หน้า login มีฉากของตัวเอง ไม่ต้องมี splash บัง
    if (path === '/login') {
        const root = '<div id="root">';
        return `${out.slice(0, out.indexOf(root))}${root}${BODIES[path](mascot)}</div>\n  ${out.slice(out.lastIndexOf('</body>'))}`;
    }
    return out.replace('<div id="root">', `<div id="root">${BODIES[path]()}`);
}

// chunk ของหน้า login ทั้งหมด (ชื่อมี hash จึงหาจาก bundle) — ใส่ modulepreload ให้โหลดพร้อม JS หลัก ไม่ต้องรอเช็ค session ก่อน
function loginChunks(bundle: Rollup.OutputBundle): string[] {
    const chunks = Object.values(bundle).filter((file) => file.type === 'chunk');
    const found = new Set<string>();
    const walk = (chunk?: Rollup.OutputChunk) => {
        if (!chunk || chunk.isEntry || found.has(chunk.fileName)) return;
        found.add(chunk.fileName);
        for (const name of chunk.imports) walk(chunks.find((c) => c.fileName === name));
    };
    walk(chunks.find((c) => c.moduleIds.some((id) => id.includes('/routes/login.tsx?'))));
    return [...found];
}

// หน้าสาธารณะได้ไฟล์ HTML ของตัวเอง (privacy.html → /privacy บน Cloudflare) ที่มี <head> และเนื้อหาของหน้านั้นจริง
// บอทค้นหาที่ไม่รัน JavaScript จะได้ไม่เห็นแค่ splash และ canonical ไม่ชี้ไปหน้าแรกทุกหน้า
export function seoPagesPlugin(): Plugin {
    return {
        name: 'seo-pages',
        apply: 'build',
        enforce: 'post', // ต้องรันหลัง vite:build-html ที่สร้าง index.html
        generateBundle(_, bundle) {
            const index = bundle['index.html'];
            if (index?.type !== 'asset') return;
            const html = String(index.source);
            const asset = (name: string) => `/${Object.values(bundle).find((file) => file.type === 'asset' && file.names.includes(name))?.fileName}`;
            const mascot = { full: asset('laptop.webp'), small: asset('laptop-sm.webp') };
            const preloads = loginChunks(bundle).map((file) => `<link rel="modulepreload" fetchpriority="low" crossorigin href="/${file}">`);
            for (const path of Object.keys(PAGES) as PublicPath[]) {
                let source = renderPageHtml(html, path, mascot);
                if (path === '/login') source = source.replace('</head>', `${preloads.join('')}</head>`);
                if (path === '/') index.source = source;
                else this.emitFile({ type: 'asset', fileName: `${path.slice(1)}.html`, source });
            }
        },
    };
}
