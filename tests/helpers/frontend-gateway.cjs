const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { REPO_ROOT } = require('./system-server.cjs');

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.ttf': 'font/ttf',
    '.txt': 'text/plain; charset=utf-8',
    '.xml': 'application/xml; charset=utf-8',
};

/**
 * Mirrors the production Cloudflare Worker / Vite edge gateway:
 * - Serves `apps/frontend/dist` static files, prerendered public HTML (`login.html`, `privacy.html`, `terms.html`), and SPA `index.html` fallback
 * - Proxies `/api/*` and `/webhook/*` to the running NestJS backend preserving cookies, Origin, and SSE streams
 */
async function startFrontendGateway({ apiHost = '127.0.0.1', apiPort, distDir = path.join(REPO_ROOT, 'apps', 'frontend', 'dist') }) {
    const rootDir = path.resolve(distDir);

    const resolveStaticFile = (pathname) => {
        const clean = decodeURIComponent(pathname.split('?')[0] || '/');
        const safeRel = clean.replace(/^\/+/, '');
        const direct = path.resolve(rootDir, safeRel || 'index.html');
        if (!direct.startsWith(rootDir)) return null;
        if (fs.existsSync(direct) && fs.statSync(direct).isFile()) return direct;

        if (!path.extname(safeRel)) {
            const prerendered = path.resolve(rootDir, `${safeRel}.html`);
            if (prerendered.startsWith(rootDir) && fs.existsSync(prerendered) && fs.statSync(prerendered).isFile()) {
                return prerendered;
            }
            return path.join(rootDir, 'index.html');
        }
        return null;
    };

    const server = http.createServer((req, res) => {
        const url = req.url || '/';
        if (url.startsWith('/api/') || url === '/api' || url.startsWith('/webhook/') || url === '/webhook') {
            const upstream = http.request(
                {
                    hostname: apiHost,
                    port: apiPort,
                    path: url,
                    method: req.method,
                    headers: {
                        ...req.headers,
                        host: req.headers.host || `127.0.0.1:${apiPort}`,
                    },
                },
                (upstreamRes) => {
                    res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
                    upstreamRes.pipe(res);
                },
            );
            upstream.on('error', () => {
                if (!res.headersSent) {
                    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
                }
                res.end(JSON.stringify({ error: 'Bad Gateway' }));
            });
            req.pipe(upstream);
            return;
        }

        const filePath = resolveStaticFile(url);
        if (!filePath || !fs.existsSync(filePath)) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Not Found');
            return;
        }

        const ext = path.extname(filePath).toLowerCase();
        const isHashedAsset = filePath.includes(`${path.sep}assets${path.sep}`);
        res.writeHead(200, {
            'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
            'Cache-Control': isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
        });
        fs.createReadStream(filePath).pipe(res);
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    return {
        port,
        baseUrl,
        stop: () => new Promise((resolve) => server.close(() => resolve())),
    };
}

module.exports = { startFrontendGateway };
