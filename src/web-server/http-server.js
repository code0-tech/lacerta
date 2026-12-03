const Constants = require('./../../data/constants');
const httpConfig = require('./../../http-config.json');
const http = require('http');

const oauthProviders = {
    github: require('./oauth-callback/github')
};

const sendText = (res, status, text) => {
    if (res.headersSent) return;
    res.writeHead(status, { 'Content-Type': 'text/plain' });
    res.end(text);
};

module.exports.setup = (client) => {
    const server = http.createServer(async (req, res) => {
        try {
            if (req.method !== 'GET') {
                sendText(res, 405, 'Method Not Allowed');
                return;
            }

            const requestUrl = new URL(req.url, 'http://localhost');
            const basePath = httpConfig.oauth.basepath;

            if (!requestUrl.pathname.startsWith(basePath)) {
                sendText(res, 404, 'Not Found');
                return;
            }

            const provider = requestUrl.pathname.slice(basePath.length);
            const handler = Object.hasOwn(oauthProviders, provider) ? oauthProviders[provider] : null;

            if (!handler) {
                sendText(res, 404, 'Not Found');
                return;
            }

            await handler(req, res, client, requestUrl);
        } catch (err) {
            console.log(`[HTTPServer::Request] Error handling ${req.url}: ${err?.message}`, Constants.CONSOLE.ERROR);
            sendText(res, 500, 'Internal Server Error');
        }
    });

    server.on('error', (err) => {
        console.log(`[HTTPServer::Server] Server error: ${err?.message}`, Constants.CONSOLE.ERROR);
    });

    server.listen(httpConfig.port, () => {
        console.log(`[HTTPServer::Git] Http Server => http://*:${httpConfig.port}`, Constants.CONSOLE.GOOD);
    });
};
