# New Year 2027 + YouTube-style Redesign Implementation Plan

> **สถานะ 26 ธ.ค. 2026:** ยกเลิกส่วน redesign แบบ YouTube ตามที่ผู้ใช้ขอ ใช้ UI เดิม
> ที่ทำจริง: ธีมเหลือ 2 แบบคือสว่างกับมืด (มืดใช้สีของ "สีเดิม") ตกแต่งปีใหม่ 2027 ทั้งสองธีมถึง 15 ม.ค. 2027, แก้สคริปต์ธีมที่ถูก CSP บล็อก และเปลี่ยนการ์ดรายงานเก็บเงินเป็นธีมปีใหม่

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (inline). Steps use checkbox (`- [ ]`) syntax.

**Goal:** Replace the Christmas theme with New Year 2027 and rebuild the shell, shared components and landing page in a YouTube-like layout language.

**Architecture:** Tokens in `apps/frontend/src/index.css` and the primitives in `components/ui` carry the look, so pages change through them first. One delegated pointer listener drives every hover gradient. Theme restore moves from a CSP-blocked inline script to a same-origin file.

**Tech Stack:** React 19, TanStack Router, Tailwind 4, Radix, node:test.

**Spec:** `docs/superpowers/specs/2026-12-26-new-year-2027-redesign-design.md`

## Global Constraints

- No API, database or permission changes. No new dependencies. CSP is not relaxed.
- Radius: controls 8px, cards/menus 12px, dialogs 16px, buttons pill.
- Season: until 2027-01-15 Bangkok time; preview with `?festival=new-year`.
- Touch controls ≥ 40px, bottom bar targets ≥ 44px. WCAG AA contrast. `prefers-reduced-motion` respected.
- Every string exists in `th.json` and `en.json`.
- Tests use a temporary Postgres only; never `.env`, never the live bot.
- Commits authored as `boatngin` with the GitHub noreply address, no co-author line.

## Review Focus

- Storage blocked (private mode): page still loads and gets the seasonal default. (Task 1)
- Saved `christmas` theme, for the dashboard and per fund topic: becomes New Year, not the default. (Tasks 1, 6)
- Page left open across midnight on 1 January: countdown flips to the greeting, never shows negatives. (Task 1)
- View-only member or no guild selected: bottom bar shows only reachable pages. (Task 3)
- Unsaved-changes bar and toasts on a phone: never covered by the bottom bar. (Task 3)

### Task 1: Theme restore and New Year theme

**Files:** Create `apps/frontend/public/theme-boot.js`, `src/lib/new-year.ts`, `src/components/layout/new-year-promo.tsx`, `src/features/landing/festival/new-year.{tsx,css}`. Modify `index.html`, `src/hooks/use-theme.ts`, `theme-toggle.tsx`, `_app.tsx`, `landing-page.tsx`, `index.css`, locales, `tests/frontend-lib.test.cjs`, `tests/e2e/dashboard.e2e.test.cjs`. Delete all Christmas files and `xmas-*.webp`.

**Produces:** `isNewYearSeason(): boolean`; `countdownTo2027(now?: number): { days, hours, minutes, seconds } | null` (null once 2027 starts); `yearProgress(now?: number): { year: number; percent: number }`; `Theme = 'light' | 'dark' | 'classic' | 'newyear'`; landing exports `newYearTheme()`, `NewYearSky`, `NewYearConfetti`, `NewYearCountdown`.

- [ ] Tests: season edges in Bangkok time; countdown at 1s before, at, and after midnight; `yearProgress` stays 0–100; boot script run in a `vm` for each row of the spec's user table, with storage blocked, and its season window equal to `isNewYearSeason`.
- [ ] Run `node --test tests/frontend-lib.test.cjs`, see the new tests fail, implement, see them pass.
- [ ] `grep -ri 'christmas\|xmas' apps/frontend/src` returns only the saved-theme migration and the fund card (Task 6). Commit.

### Task 2: Tokens, primitives, pointer glow

**Files:** Create `src/lib/pointer-glow.ts`. Modify `index.css`, `main.tsx`, `components/ui/*`, `components/report.tsx`, `routes/_app/servers/index.tsx`.

**Produces:** `trackPointerGlow(doc?: Document): () => void`, writing `--mx`/`--my` in px on hovered `[data-slot=card], [data-slot=button], .dash-spot` elements.

- [ ] Test: mouse updates once per frame, touch is ignored, cleanup removes the listener. Fail, implement, pass.
- [ ] Remove the per-card `spotlight` handler. Typecheck, build, commit.

### Task 3: Dashboard shell

**Files:** Create `src/components/layout/mobile-nav.tsx`. Modify `top-bar.tsx`, `app-sidebar.tsx`, `components/ui/sidebar.tsx`, `command-palette.tsx`, `profile-menu.tsx`, `guild-switcher.tsx`, `page-controls.tsx`, `ui/sonner.tsx`, `_app.tsx`, `nav-items.ts`.

**Produces:** `mobileNavItems(guildId, access): NavItem[]` in `nav-items.ts`; CSS variable `--dash-bottom` (bottom bar height, 0 from 768px).

- [ ] Test `mobileNavItems` for no guild, view access and manage access. Fail, implement, pass.
- [ ] Check 375/768/1024/1440 by screenshot. Commit.

### Task 4: Landing, login, policy pages

**Files:** Modify `features/landing/*`, `routes/login.tsx`, locales.

- [ ] Hero as a watch page, chips row, lockup cards, plain manifesto. All sections and their ids stay.
- [ ] Check four widths, no horizontal overflow. Commit.

### Task 5: Dashboard page sweep

- [ ] Seed a temporary database, visit every route at four widths, and fix hard-coded colours, overflow and leftovers of the old look. Commit.

### Task 6: Fund report card

**Files:** `packages/shared/src/fund.ts`, `apps/backend/src/fund/themes/*`, `report-theme-selector.tsx`, `report-card.tsx`, locales, fund and frontend tests.

- [ ] Tests: `new-year-2027` renders a PNG at all four mascot stages; `christmas-wonderland` parses to `new-year-2027` in the schema, `resolveFundReportTheme` and stored values. Fail, implement, pass. Look at the rendered image. Commit.

### Task 7: Verification

- [ ] Typecheck, lint, unit and e2e. Lighthouse and traces per the spec, served with the production CSP. Review the whole diff. Commit fixes.
