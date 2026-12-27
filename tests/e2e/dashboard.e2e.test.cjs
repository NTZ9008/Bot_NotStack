const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const { findBrowserExecutable, getPdfBrowser } = require('../../apps/backend/dist/custom-summary/pdf-browser.manager');
const { startFrontendGateway } = require('../helpers/frontend-gateway.cjs');
const { getFreePort, REPO_ROOT, startSystemServer } = require('../helpers/system-server.cjs');

const reqBackend = createRequire(path.join(REPO_ROOT, 'apps', 'backend', 'package.json'));
const puppeteer = reqBackend('puppeteer-core');

const E2E_GUILD_ID = '930000000000000001';
const RESULTS_DIR = path.join(REPO_ROOT, 'test-results', 'e2e');

// หกคนสองวง: สามคนในวงอยู่ห้องเสียงเดียวกันนานพอจะได้ระดับสนิท คนแรกชื่อยาว 32 ตัวไม่มีเว้นวรรคไว้จับหน้าล้นจอ
const PEOPLE = ['Abcdefghijklmnopqrstuvwxyz012345', 'Bee', 'Cat', 'Dan', 'Eve', 'Fon'].map((name, i) => ({ id: `93000000000000010${i + 1}`, name }));

let server;
let gateway;
let webUrl;
let browser;
let ownsBrowser = false;

async function launchE2eBrowser() {
    const executablePath = findBrowserExecutable();
    if (executablePath) {
        ownsBrowser = true;
        return puppeteer.launch({
            executablePath,
            headless: true,
            args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--window-size=1440,900'],
        });
    }
    // Fallback to pdf-browser.manager auto-downloader when no system Chrome/Chromium exists
    return getPdfBrowser();
}

async function withBrowserSession(name, run) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.setViewport({ width: 1440, height: 900 });
    page.setDefaultTimeout(20_000);
    page.setDefaultNavigationTimeout(25_000);

    const pageErrors = [];
    const server5xx = [];
    const consoleLogs = [];

    page.on('pageerror', (err) => pageErrors.push(err instanceof Error ? err.stack || err.message : String(err)));
    page.on('console', (msg) => {
        if (msg.type() === 'error') consoleLogs.push(msg.text());
    });
    page.on('response', (res) => {
        if (res.status() === 500 && res.url().startsWith(webUrl)) {
            server5xx.push(`${res.status()} ${res.request().method()} ${res.url()}`);
        }
    });

    try {
        await run(page);
        assert.deepEqual(pageErrors, [], `Uncaught browser pageerror(s) in "${name}":\n${pageErrors.join('\n')}`);
        assert.deepEqual(server5xx, [], `Unexpected HTTP 5xx response(s) in "${name}":\n${server5xx.join('\n')}`);
    } catch (err) {
        try {
            fs.mkdirSync(RESULTS_DIR, { recursive: true });
            const slug = name.replace(/[^a-z0-9_-]+/gi, '-').toLowerCase();
            await page.screenshot({ path: path.join(RESULTS_DIR, `${slug}.png`), fullPage: true });
            const html = await page.content();
            fs.writeFileSync(path.join(RESULTS_DIR, `${slug}.html`), html, 'utf8');
            fs.writeFileSync(
                path.join(RESULTS_DIR, `${slug}.log`),
                [
                    `URL: ${page.url()}`,
                    `PageErrors:\n${pageErrors.join('\n')}`,
                    `ConsoleErrors:\n${consoleLogs.join('\n')}`,
                    `5xx:\n${server5xx.join('\n')}`,
                ].join('\n\n'),
                'utf8',
            );
        } catch {
            // Best-effort failure artifact capture
        }
        throw err;
    } finally {
        await context.close().catch(() => {});
    }
}

async function fillInput(page, selector, value) {
    await page.waitForSelector(selector, { visible: true });
    await page.focus(selector);
    await page.click(selector, { clickCount: 3 });
    await page.keyboard.press('Backspace');
    // Ensure input is empty before typing
    const current = await page.$eval(selector, (el) => el.value);
    if (current) {
        await page.$eval(selector, (el) => {
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            setter.call(el, '');
            el.dispatchEvent(new Event('input', { bubbles: true }));
        });
    }
    if (value) {
        await page.type(selector, value);
    }
}

async function waitForText(page, text, { selector = 'body', timeout = 15_000 } = {}) {
    await page.waitForFunction(
        (sel, expected) => {
            const root = document.querySelector(sel);
            return Boolean(root && root.textContent && root.textContent.includes(expected));
        },
        { timeout },
        selector,
        text,
    );
}

async function waitForPathname(page, expectedPrefix, timeout = 15_000) {
    await page.waitForFunction((prefix) => window.location.pathname.startsWith(prefix), { timeout }, expectedPrefix);
}

async function loginThroughUi(page, username, password) {
    await page.goto(`${webUrl}/login`, { waitUntil: 'networkidle0' });
    await fillInput(page, '#username', username);
    await fillInput(page, '#password', password);
    await page.click('button[type="submit"]');
    await waitForPathname(page, '/servers');
}

before(async () => {
    fs.rmSync(RESULTS_DIR, { recursive: true, force: true });
    const apiPort = await getFreePort();
    gateway = await startFrontendGateway({ apiPort });
    webUrl = gateway.baseUrl;
    server = await startSystemServer({
        port: apiPort,
        serveFrontend: false,
        dashboardUrl: webUrl,
        corsOrigins: webUrl,
        adminUsername: 'e2e_admin',
        adminPassword: 'E2eAdminPassword#2026',
    });
    await server.prisma.guildPlugin.deleteMany({ where: { guildId: E2E_GUILD_ID } });
    await server.prisma.config.deleteMany({ where: { guildId: E2E_GUILD_ID } });
    await server.prisma.guild.upsert({
        where: { id: E2E_GUILD_ID },
        create: { id: E2E_GUILD_ID, name: 'E2E Production Guild', ownerId: '890000000000000001', leftAt: null },
        update: { name: 'E2E Production Guild', ownerId: '890000000000000001', leftAt: null },
    });
    browser = await launchE2eBrowser();
});

after(async () => {
    if (browser && ownsBrowser) {
        await browser.close().catch(() => {});
    }
    if (gateway) {
        await gateway.stop().catch(() => {});
    }
    if (server) {
        await server.prisma.guildPlugin.deleteMany({ where: { guildId: E2E_GUILD_ID } }).catch(() => {});
        await server.prisma.config.deleteMany({ where: { guildId: E2E_GUILD_ID } }).catch(() => {});
        await server.prisma.activityEvent.deleteMany({ where: { guildId: E2E_GUILD_ID } }).catch(() => {});
        await server.prisma.guild.deleteMany({ where: { id: E2E_GUILD_ID } }).catch(() => {});
        await server.stop();
    }
});

test('E2E [1/6]: public Landing, Privacy, Terms pages render cleanly and protected routes redirect to /login', async () => {
    await withBrowserSession('e2e-1-public-and-auth-guard', async (page) => {
        await page.goto(`${webUrl}/`, { waitUntil: 'networkidle0' });
        await page.waitForSelector('h1', { visible: true });
        const homeHeading = await page.$eval('h1', (el) => el.textContent.trim());
        assert.ok(homeHeading.length > 0);

        await page.goto(`${webUrl}/privacy`, { waitUntil: 'networkidle0' });
        await page.waitForSelector('h1', { visible: true });
        const privacyTitle = await page.title();
        assert.ok(privacyTitle.length > 0);

        await page.goto(`${webUrl}/terms`, { waitUntil: 'networkidle0' });
        await page.waitForSelector('h1', { visible: true });

        // Visiting protected /servers while unauthenticated redirects to /login with redirect query param
        await page.goto(`${webUrl}/servers`, { waitUntil: 'networkidle0' });
        await waitForPathname(page, '/login');
        await page.waitForSelector('#username', { visible: true });
        await page.waitForSelector('#password', { visible: true });
        assert.match(page.url(), /\/login\?redirect=/);
    });
});

test('E2E [2/6]: login error handling, Admin authentication, session persistence across reload, and /account view', async () => {
    await withBrowserSession('e2e-2-login-and-session-persistence', async (page) => {
        await page.goto(`${webUrl}/login`, { waitUntil: 'networkidle0' });

        // Wrong password keeps user on /login and shows error feedback
        await fillInput(page, '#username', server.adminUsername);
        await fillInput(page, '#password', 'WrongE2ePassword!123');
        await Promise.all([page.waitForResponse((res) => res.url().endsWith('/api/auth/login')), page.click('button[type="submit"]')]);
        await page.waitForSelector('button[type="submit"]:not([disabled])'); // ปุ่มล็อกระหว่างรอคำตอบ คลิกก่อนหน้านั้นจะหาย
        assert.equal(new URL(page.url()).pathname, '/login');

        // Correct password logs in and redirects to /servers showing the seeded guild card
        await fillInput(page, '#password', server.adminPassword);
        await page.click('button[type="submit"]');
        await waitForPathname(page, '/servers');
        await waitForText(page, 'E2E Production Guild', { selector: '#main-content' });

        // Full browser reload preserves HttpOnly cookie session
        await page.reload({ waitUntil: 'networkidle0' });
        assert.equal(new URL(page.url()).pathname, '/servers');
        await waitForText(page, 'E2E Production Guild', { selector: '#main-content' });

        // Navigate to /account and verify admin profile + password form render
        await page.goto(`${webUrl}/account`, { waitUntil: 'networkidle0' });
        await page.waitForSelector('#acct-current-pwd', { visible: true });
        await waitForText(page, 'ADMIN', { selector: '#main-content' });
    });
});

test('E2E [3/6]: Admin creates a new user in /users UI and non-admin browser session is blocked from /users', async () => {
    await withBrowserSession('e2e-3a-admin-create-user', async (page) => {
        await loginThroughUi(page, server.adminUsername, server.adminPassword);
        await page.goto(`${webUrl}/users`, { waitUntil: 'networkidle0' });
        await waitForText(page, server.adminUsername, { selector: '#main-content' });

        // Click header "Add user" / "เพิ่มผู้ใช้" button
        const openDialogBtn = await page.waitForSelector('#main-content button', { visible: true });
        assert.ok(openDialogBtn);
        await page.evaluate(() => {
            const headerButtons = [...document.querySelectorAll('#main-content button')];
            const addBtn = headerButtons.find((btn) => btn.textContent && (btn.textContent.includes('เพิ่มผู้ใช้') || btn.textContent.includes('Add user')));
            if (!addBtn) throw new Error('Add user button not found');
            addBtn.click();
        });

        await page.waitForSelector('#create-username', { visible: true });
        await fillInput(page, '#create-username', 'e2e_member');
        await fillInput(page, '#create-display-name', 'E2E Member');
        await fillInput(page, '#create-password', 'E2eMemberPass#1');

        await page.click('[role="dialog"] button[type="submit"]');
        await waitForText(page, 'e2e_member', { selector: '#main-content' });
        await waitForText(page, 'E2E Member', { selector: '#main-content' });
    });

    // Separate browser context for standard USER: logs in, cannot open /users, and can change own password on /account
    await withBrowserSession('e2e-3b-member-rbac-and-account', async (page) => {
        await loginThroughUi(page, 'e2e_member', 'E2eMemberPass#1');

        // Attempting to open /users redirects non-admin immediately back to /servers
        await page.goto(`${webUrl}/users`, { waitUntil: 'networkidle0' });
        await waitForPathname(page, '/servers');
        assert.equal(new URL(page.url()).pathname, '/servers');

        // Change own password via /account form
        await page.goto(`${webUrl}/account`, { waitUntil: 'networkidle0' });
        await fillInput(page, '#acct-current-pwd', 'E2eMemberPass#1');
        await fillInput(page, '#acct-new-pwd', 'E2eMemberPass#2');
        await fillInput(page, '#acct-confirm-pwd', 'E2eMemberPass#2');
        await page.click('#main-content form button[type="submit"]');
        // Form resets on success
        await page.waitForFunction(() => {
            const input = document.querySelector('#acct-current-pwd');
            return Boolean(input && input.value === '');
        });
    });
});

test('E2E [4/6]: Server plugin catalog installs github-pr, dynamically reveals sidebar route, and opens PR Bot settings', async () => {
    await withBrowserSession('e2e-4-server-plugin-flow', async (page) => {
        await loginThroughUi(page, server.adminUsername, server.adminPassword);

        // Open guild Plugins catalog
        await page.goto(`${webUrl}/servers/${E2E_GUILD_ID}/plugins`, { waitUntil: 'networkidle0' });
        await waitForText(page, 'github-pr', { selector: '#main-content' });

        // Before install, /pr-bot link is absent from sidebar navigation
        const beforeSidebarHasPrBot = await page.evaluate(
            (gid) => Boolean(document.querySelector(`[data-sidebar="sidebar"] a[href="/servers/${gid}/pr-bot"]`)),
            E2E_GUILD_ID,
        );
        assert.equal(beforeSidebarHasPrBot, false);

        // Click Install button inside the github-pr PluginCard
        await page.evaluate(() => {
            const codes = [...document.querySelectorAll('#main-content code')];
            const targetCode = codes.find((el) => el.textContent?.trim() === 'github-pr');
            const card = targetCode?.closest('[data-slot="card"]') ?? targetCode?.closest('div.rounded-xl, div.border');
            const btn = card?.querySelector('button');
            if (!btn) throw new Error('Install button for github-pr card not found');
            btn.click();
        });

        // Configure link to /pr-bot appears on the card and in the left sidebar dynamically
        const prBotHref = `/servers/${E2E_GUILD_ID}/pr-bot`;
        await page.waitForSelector(`#main-content a[href="${prBotHref}"]`, { visible: true });
        await page.waitForSelector(`a[href="${prBotHref}"]`, { visible: true });

        // Navigate via the Configure link to the GitHub PR Alerts page and verify webhook URL input + switches render
        await page.click(`#main-content a[href="${prBotHref}"]`);
        await waitForPathname(page, prBotHref);
        await page.waitForFunction(
            (expectedSuffix) => [...document.querySelectorAll('#main-content input')].some((input) => input.value.includes(expectedSuffix)),
            { timeout: 15_000 },
            `/webhook/github/${E2E_GUILD_ID}`,
        );
        await page.waitForSelector('#main-content [role="switch"]', { visible: true });
    });
});

test('E2E [5/6]: System & Server Audit Logs display browser-triggered mutations and Profile Menu logout clears session', async () => {
    await withBrowserSession('e2e-5-audit-logs-and-logout', async (page) => {
        await loginThroughUi(page, server.adminUsername, server.adminPassword);

        // System Audit Logs (/audit-logs) shows user.create / auth.login entries
        await page.goto(`${webUrl}/audit-logs`, { waitUntil: 'networkidle0' });
        await waitForText(page, server.adminUsername, { selector: '#main-content' });

        // Server Audit Logs (/servers/:guildId/audit-logs) shows plugin.install entry
        await page.goto(`${webUrl}/servers/${E2E_GUILD_ID}/audit-logs`, { waitUntil: 'networkidle0' });
        await waitForText(page, 'github-pr', { selector: '#main-content' });

        // Open ProfileMenu in top header via real pointer event (Radix DropdownMenuTrigger listens to pointerdown)
        const profileTrigger = await page.waitForSelector('header button[data-slot="dropdown-menu-trigger"]', { visible: true });
        await profileTrigger.click();

        const logoutMenuItem = await page.waitForSelector('[role="menuitem"][data-variant="destructive"]', {
            visible: true,
        });
        await logoutMenuItem.click();

        // Confirm logout in AlertDialog
        await page.waitForSelector('[role="alertdialog"]', { visible: true });
        await page.evaluate(() => {
            const buttons = [...document.querySelectorAll('[role="alertdialog"] button')];
            const confirmBtn = buttons.at(-1);
            if (!confirmBtn) throw new Error('AlertDialog confirm button not found');
            confirmBtn.click();
        });

        await waitForPathname(page, '/login');
        await page.waitForSelector('#username', { visible: true });

        // Navigating back to /servers confirms session cookie was destroyed
        await page.goto(`${webUrl}/servers`, { waitUntil: 'networkidle0' });
        await waitForPathname(page, '/login');
    });
});

// เวลานับย้อนจากตอนรัน ข้อมูลจึงอยู่ในช่วง 30 วันเสมอ
async function seedRelationEvents() {
    const start = Date.now() - 2 * 86_400_000;
    const event = (eventKey, person, minute, extra) => ({
        guildId: E2E_GUILD_ID,
        eventKey,
        userId: person.id,
        userName: person.name,
        createdAt: new Date(start + minute * 60_000),
        ...extra,
    });
    const rooms = [
        { channelId: '930000000000000201', channelName: 'room-one', members: PEOPLE.slice(0, 3), minutes: 200 },
        { channelId: '930000000000000202', channelName: 'room-two', members: PEOPLE.slice(3), minutes: 150 },
    ];
    const data = rooms.flatMap(({ members, minutes, ...channel }) =>
        // คนที่สามของห้องออกก่อน 20 นาที ไม่ให้ "สนิทที่สุด" เสมอกันจนผลขึ้นกับลำดับแถว
        members.flatMap((person, i) => [event('voiceJoin', person, 0, channel), event('voiceLeave', person, i === 2 ? minutes - 20 : minutes, channel)]),
    );
    data.push(event('memberTimeout', PEOPLE[3], 300, { executorId: PEOPLE[0].id, executorName: PEOPLE[0].name }));
    await server.prisma.activityEvent.createMany({ data });
}

// หาด้วย role และชื่อที่อ่านออกเสียง แบบเดียวกับที่โปรแกรมอ่านหน้าจอเจอ
const byRole = (page, role, name) => page.waitForSelector(`::-p-aria([name="${name}"][role="${role}"])`, { visible: true });

const waitForSearch = (page, expected) =>
    page.waitForFunction(
        (want) => {
            const params = new URLSearchParams(window.location.search);
            // router ใส่เครื่องหมายคำพูดครอบ id ใน URL
            return Object.entries(want).every(([key, value]) => (params.get(key)?.replaceAll('"', '') ?? null) === value);
        },
        {},
        expected,
    );

test('E2E [6/6]: relations board walks from server to person to pair and back', async () => {
    await seedRelationEvents();
    const [long, bee] = PEOPLE;
    const serverHeading = '6 คน แบ่งได้ 2 วง';
    const personHeading = `${long.name} สนิทกับ ${bee.name} ที่สุด`;
    const pairHeading = `${long.name} กับ ${bee.name}`;

    await withBrowserSession('e2e-6-relations-walk', async (page) => {
        await loginThroughUi(page, server.adminUsername, server.adminPassword);
        const base = `${webUrl}/servers/${E2E_GUILD_ID}/relations`;

        await page.goto(base, { waitUntil: 'networkidle0' });
        await byRole(page, 'heading', serverHeading);
        await (await byRole(page, 'button', `${long.name} ดูว่าสนิทกับใคร`)).click();

        await waitForSearch(page, { person: long.id, with: null });
        await byRole(page, 'heading', personHeading);
        await page.waitForFunction((text) => document.activeElement?.tagName === 'H2' && document.activeElement.textContent === text, {}, personHeading);

        // ปุ่มบนวงแหวนชื่อขึ้นต้นด้วยคนนั้นและลงท้ายว่า "ดูคู่นี้" ส่วนรายชื่อข้างๆ ไม่ใช่
        const onRing = `::-p-xpath(//button[starts-with(@aria-label, "${bee.name} ") and contains(@aria-label, "ดูคู่นี้")])`;
        await (await page.waitForSelector(onRing, { visible: true })).click();
        await waitForSearch(page, { person: long.id, with: bee.id });
        await byRole(page, 'heading', pairHeading);
        // ตัวเลขรวมของคู่: อยู่ห้องเดียวกัน 200 นาที
        await page.waitForFunction(() =>
            [...document.querySelectorAll('dt')].some(
                (dt) => dt.textContent === 'อยู่ห้องเสียงด้วยกัน' && dt.nextElementSibling?.textContent === '3 ชม. 20 นาที',
            ),
        );

        await page.goBack();
        await waitForSearch(page, { person: long.id, with: null });
        await byRole(page, 'heading', personHeading);
        await page.goBack();
        await waitForSearch(page, { person: null, with: null });
        await byRole(page, 'heading', serverHeading);

        await page.setViewport({ width: 375, height: 812 });
        const views = [
            // จอแคบซ่อนหัวเรื่องของแผนที่ ชั้นเซิร์ฟเวอร์จึงรอหัวเรื่องของรายการวง
            ['', 'วงเพื่อน'],
            // id ยาวเกินตัวเลขที่ปลอดภัย ต้องใส่เครื่องหมายคำพูดแบบที่ router เขียนเอง
            [`?person="${long.id}"`, personHeading],
            [`?person="${long.id}"&with="${bee.id}"`, pairHeading],
            ['?tab=pairs', 'ใครสนิทกับใครที่สุด'],
            ['?tab=mods', 'ใครลงมือกับใคร'],
        ];
        for (const [search, heading] of views) {
            await page.goto(`${base}${search}`, { waitUntil: 'networkidle0' });
            await byRole(page, 'heading', heading);
            const width = await page.evaluate(() => document.documentElement.scrollWidth);
            assert.ok(width <= 375, `"${search || 'server'}" is ${width}px wide at 375px`);
        }
    });
});
