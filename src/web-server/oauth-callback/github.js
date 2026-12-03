const { checkOpenContributor } = require('./../../utils/github');
const { decryptString } = require('./../../utils/crypto');
const Constants = require('./../../../data/constants');
const httpConfig = require('./../../../http-config.json');

const sendText = (res, status, text) => {
    res.writeHead(status, { 'Content-Type': 'text/plain' });
    res.end(text);
};

module.exports = (req, res, client, requestUrl) => {
    const code = requestUrl.searchParams.get('code');
    const state = requestUrl.searchParams.get('state');

    if (!code || !state) {
        sendText(res, 400, 'Missing code or state.');
        return;
    }

    let data;
    try {
        data = JSON.parse(decryptString(state));
    } catch (err) {
        console.log(`[OAuth::GitHub] Invalid state received`, Constants.CONSOLE.ERROR);
        sendText(res, 400, 'Invalid state.');
        return;
    }

    if (!data || typeof data.awaitCodeId !== 'string') {
        sendText(res, 400, 'Invalid state.');
        return;
    }

    checkOpenContributor(data, code);

    res.writeHead(302, {
        'Location': httpConfig.oauth.githubconnected,
    });
    res.end();
};
