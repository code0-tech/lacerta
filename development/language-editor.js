const http = require('http');
const path = require('path');
const fs = require('fs');

const LANGUAGE_DIR = path.join(__dirname, '..', 'data', 'languages');
const HTML_FILE = path.join(__dirname, 'language-editor.html');
const HOST = process.env.EDITOR_HOST || '127.0.0.1';
const PORT = Number(process.env.EDITOR_PORT) || 3000;
const MAX_BODY_BYTES = 20 * 1024 * 1024;
const LANGUAGE_NAME = /^[a-zA-Z0-9_-]+$/;

class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

const serialize = (data) => JSON.stringify(data, null, 4);

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function getLanguageFiles() {
    if (!fs.existsSync(LANGUAGE_DIR)) {
        fs.mkdirSync(LANGUAGE_DIR, { recursive: true });
    }
    return fs.readdirSync(LANGUAGE_DIR)
        .filter(file => file.endsWith('.json') && LANGUAGE_NAME.test(path.basename(file, '.json')))
        .sort();
}

function loadAllLanguageData() {
    const languages = {};
    const errors = {};

    for (const file of getLanguageFiles()) {
        const langName = path.basename(file, '.json');
        try {
            languages[langName] = JSON.parse(fs.readFileSync(path.join(LANGUAGE_DIR, file), 'utf8'));
        } catch (err) {
            errors[langName] = err.message;
            console.error(`[Language Editor] Failed to parse ${file}: ${err.message}`);
        }
    }

    return { languages, errors };
}

function writeFileAtomic(filePath, content) {
    const tempPath = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tempPath, content, 'utf8');
    fs.renameSync(tempPath, filePath);
}

function saveLanguages(payload) {
    if (!isPlainObject(payload)) {
        throw new HttpError(400, 'Payload must be an object of languages.');
    }

    const { errors } = loadAllLanguageData();
    const files = [];

    for (const [langName, data] of Object.entries(payload)) {
        if (!LANGUAGE_NAME.test(langName)) {
            throw new HttpError(400, `Invalid language name "${langName}".`);
        }
        if (!isPlainObject(data)) {
            throw new HttpError(400, `Language "${langName}" must be an object.`);
        }
        if (errors[langName]) {
            throw new HttpError(409, `${langName}.json could not be parsed on disk, fix it by hand first.`);
        }
        files.push({ langName, filePath: path.join(LANGUAGE_DIR, `${langName}.json`), content: serialize(data) });
    }

    const written = [];
    const unchanged = [];

    for (const { langName, filePath, content } of files) {
        const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
        if (existing === content) {
            unchanged.push(langName);
            continue;
        }
        writeFileAtomic(filePath, content);
        written.push(langName);
    }

    if (written.length > 0) {
        console.log(`[Language Editor] Saved: ${written.map(name => `${name}.json`).join(', ')}`);
    }

    return { written, unchanged };
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;

        req.on('data', chunk => {
            size += chunk.length;
            if (size > MAX_BODY_BYTES) {
                reject(new HttpError(413, 'Payload too large.'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        req.on('error', reject);
    });
}

function sendJson(res, status, data) {
    if (res.headersSent) return;
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
}

function assertSameOrigin(req) {
    const origin = req.headers.origin;
    if (origin && origin !== `http://${req.headers.host}`) {
        throw new HttpError(403, 'Cross-origin requests are not allowed.');
    }
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
        throw new HttpError(415, 'Content-Type must be application/json.');
    }
}

async function handleRequest(req, res) {
    const { pathname } = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'GET' && pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(fs.readFileSync(HTML_FILE, 'utf8'));
        return;
    }

    if (req.method === 'GET' && pathname === '/api/languages') {
        sendJson(res, 200, loadAllLanguageData());
        return;
    }

    if (req.method === 'POST' && pathname === '/api/languages') {
        assertSameOrigin(req);

        let payload;
        try {
            payload = JSON.parse(await readBody(req));
        } catch (err) {
            if (err instanceof HttpError) throw err;
            throw new HttpError(400, 'Invalid JSON body.');
        }

        sendJson(res, 200, { status: 'ok', ...saveLanguages(payload) });
        return;
    }

    sendJson(res, 404, { error: 'Not Found' });
}

const server = http.createServer(async (req, res) => {
    try {
        await handleRequest(req, res);
    } catch (err) {
        const status = err instanceof HttpError ? err.status : 500;
        if (status === 500) console.error('[Language Editor] Server error:', err);
        sendJson(res, status, { error: err.message });
    }
});

server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        console.error(`[Language Editor] Port ${PORT} is already in use. Start with EDITOR_PORT=<port> to use another one.`);
    } else {
        console.error('[Language Editor] Server error:', err.message);
    }
    process.exit(1);
});

server.listen(PORT, HOST, () => {
    console.log(`\n==================================================`);
    console.log(`[Language Editor] IDE is active at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
    console.log(`[Language Editor] Editing files in ${LANGUAGE_DIR}`);
    console.log(`==================================================\n`);
});

const quit = () => {
    console.log('\n[Language Editor] Shutting down server...');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
};

process.on('SIGINT', quit);
process.on('SIGTERM', quit);
