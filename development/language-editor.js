const http = require('http');
const path = require('path');
const fs = require('fs');

const LANGUAGE_DIR = path.join(__dirname, '..', 'data', 'languages');
const HTML_FILE = path.join(__dirname, 'language-editor.html');
const HOST = process.env.EDITOR_HOST || '127.0.0.1';
const PORT = Number(process.env.EDITOR_PORT) || 3000;
const MAX_BODY_BYTES = 20 * 1024 * 1024;
const LANGUAGE_NAME = /^[a-zA-Z0-9_-]+$/;
const ENV_FILE = path.join(__dirname, '..', '.env');
const AI_TIMEOUT_MS = 180_000;
const AI_MAX_ENTRIES = 150;
const AI_MAX_CHARS = 60_000;
const PLACEHOLDER_REGEX = /{([^{}]*)}/g;

function loadAiConfig() {
    let fileEnv = {};
    try {
        fileEnv = require('dotenv').parse(fs.readFileSync(ENV_FILE));
    } catch (err) {
        fileEnv = {};
    }
    const read = (key, fallback) => process.env[key] || fileEnv[key] || fallback;
    return {
        token: read('MXI_AI_TOKEN', ''),
        url: read('MXI_AI_URL', ''),
        model: read('MXI_AI_MODEL', '')
    };
}

const aiConfig = loadAiConfig();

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

const placeholdersOf = (text) => [...String(text).matchAll(PLACEHOLDER_REGEX)].map(m => m[1].trim()).sort();

function buildTranslationPrompt(targetLanguage, command, entries) {
    const system = [
        `You translate the user interface texts of a Discord bot called CodeZero from English to ${targetLanguage}.`,
        'You receive a JSON object. Return ONLY a JSON object with exactly the same keys, where every value is translated.',
        'Rules:',
        '- Keep every placeholder in curly braces exactly as it is, for example {memberName} or {level}. Never translate, rename, add or remove placeholders.',
        '- Keep Discord markdown and formatting exactly: **bold**, *italic*, __underline__, ~~strike~~, `code`, ```code blocks```, > quotes, # headers, -# subtext, lists and all line breaks.',
        '- Keep emojis, custom emoji codes like <:name:123>, mentions like <@123>, <@&123>, <#123>, timestamps like <t:123:R>, slash commands like /rank, URLs and brand names (CodeZero, Code0, GitHub, Discord) unchanged.',
        '- Keep the tone short, friendly and casual like the original. Address the user informally (in German use "du", never "Sie").',
        '- Technical words that developers use in English anyway (Commit, Pull Request, Repo, Branch, XP, Level) may stay in English.',
        '- Do not add explanations, comments or markdown fences around the JSON.'
    ].join('\n');

    const user = `Command: /${command}\n\n${JSON.stringify(entries, null, 2)}`;

    return [
        { role: 'system', content: system },
        { role: 'user', content: user }
    ];
}

function parseJsonObject(content) {
    const cleaned = String(content || '')
        .replace(/<think>[\s\S]*?<\/think>/g, '')
        .replace(/```(?:json)?/gi, '')
        .trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end <= start) throw new Error('The AI answer contained no JSON object.');
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    if (!isPlainObject(parsed)) throw new Error('The AI answer was not a JSON object.');
    return parsed;
}

async function requestAi(messages) {
    const res = await fetch(aiConfig.url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${aiConfig.token}`
        },
        body: JSON.stringify({
            model: aiConfig.model,
            messages,
            temperature: 0.2,
            chat_template_kwargs: {
                reasoning_effort: 'low'
            }
        }),
        signal: AbortSignal.timeout(AI_TIMEOUT_MS)
    });

    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new HttpError(502, `AI request failed (${res.status}): ${body?.error?.message || body?.message || 'unknown error'}`);
    }
    return body?.choices?.[0]?.message?.content;
}

async function translateEntries(payload) {
    if (!aiConfig.token) {
        throw new HttpError(503, 'MXI_AI_TOKEN is not set in .env.');
    }

    const { targetLanguage, command, entries } = payload || {};

    if (typeof targetLanguage !== 'string' || !targetLanguage.trim() || targetLanguage.length > 50) {
        throw new HttpError(400, 'targetLanguage is required.');
    }
    if (typeof command !== 'string' || command.length > 100) {
        throw new HttpError(400, 'command is required.');
    }
    if (!isPlainObject(entries) || Object.keys(entries).length === 0) {
        throw new HttpError(400, 'entries must be a non-empty object.');
    }
    if (Object.keys(entries).length > AI_MAX_ENTRIES) {
        throw new HttpError(413, `Too many texts at once (max ${AI_MAX_ENTRIES}).`);
    }
    if (Object.values(entries).some(value => typeof value !== 'string')) {
        throw new HttpError(400, 'All entries must be strings.');
    }
    if (JSON.stringify(entries).length > AI_MAX_CHARS) {
        throw new HttpError(413, 'Texts are too long for one request.');
    }

    const messages = buildTranslationPrompt(targetLanguage.trim(), command, entries);

    let parsed;
    let lastError;
    for (let attempt = 0; attempt < 2 && !parsed; attempt++) {
        try {
            parsed = parseJsonObject(await requestAi(messages));
        } catch (err) {
            if (err instanceof HttpError) throw err;
            lastError = err;
        }
    }
    if (!parsed) {
        throw new HttpError(502, `Could not read the AI answer: ${lastError?.message}`);
    }

    const translations = {};
    const warnings = {};

    for (const [key, source] of Object.entries(entries)) {
        const value = parsed[key];
        if (typeof value !== 'string' || !value.trim()) {
            warnings[key] = 'No translation returned.';
            continue;
        }
        translations[key] = value;
        if (placeholdersOf(source).join('|') !== placeholdersOf(value).join('|')) {
            warnings[key] = 'Placeholders differ from the English text.';
        }
    }

    console.log(`[Language Editor] AI translated ${Object.keys(translations).length}/${Object.keys(entries).length} texts of /${command} to ${targetLanguage}`);

    return { translations, warnings, model: aiConfig.model };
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

    if (req.method === 'GET' && pathname === '/api/ai') {
        sendJson(res, 200, { enabled: !!aiConfig.token, model: aiConfig.model });
        return;
    }

    if (req.method === 'POST' && pathname === '/api/translate') {
        assertSameOrigin(req);

        let payload;
        try {
            payload = JSON.parse(await readBody(req));
        } catch (err) {
            if (err instanceof HttpError) throw err;
            throw new HttpError(400, 'Invalid JSON body.');
        }

        sendJson(res, 200, await translateEntries(payload));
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
    console.log(`[Language Editor] AI translation ${aiConfig.token ? `enabled (${aiConfig.model})` : 'disabled, MXI_AI_TOKEN missing in .env'}`);
    console.log(`==================================================\n`);
});

const quit = () => {
    console.log('\n[Language Editor] Shutting down server...');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
};

process.on('SIGINT', quit);
process.on('SIGTERM', quit);
