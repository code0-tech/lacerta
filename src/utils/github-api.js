const Constants = require('../../data/constants');

const githubApi = Constants.GIT.API;

class GitHubRateLimitError extends Error {
    constructor(resetAt) {
        super(`GitHub API rate limit reached, resets ${new Date(resetAt).toLocaleTimeString()}`);
        this.resetAt = resetAt;
    }
}

const githubHeaders = () => {
    const headers = {
        'Accept': 'application/vnd.github+json',
        'User-Agent': githubApi.USER_AGENT,
        'X-GitHub-Api-Version': githubApi.VERSION
    };
    if (process.env.GITHUB_TOKEN) {
        headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    }
    return headers;
};

const githubRequest = async (path) => {
    const res = await fetch(`${githubApi.URL}${path}`, {
        headers: githubHeaders(),
        signal: AbortSignal.timeout(githubApi.REQUEST_TIMEOUT_MS)
    });

    if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') {
        throw new GitHubRateLimitError(Number(res.headers.get('x-ratelimit-reset')) * 1000);
    }

    if (res.status === 403 || res.status === 429) {
        const body = await res.json().catch(() => null);
        if (body?.message?.toLowerCase().includes('secondary rate limit')) {
            const retryAfterMs = Number(res.headers.get('retry-after') || githubApi.SECONDARY_LIMIT_WAIT_SECONDS) * 1000;
            throw new GitHubRateLimitError(Date.now() + retryAfterMs);
        }
        throw new Error(`GitHub API ${path} answered ${res.status}`);
    }

    if (res.status === 202 || res.status === 204) {
        return { status: res.status, body: null, headers: res.headers };
    }

    if (!res.ok) {
        throw new Error(`GitHub API ${path} answered ${res.status}`);
    }

    return { status: res.status, body: await res.json(), headers: res.headers };
};

const mapLimited = async (items, limit, task) => {
    const results = new Array(items.length);
    let index = 0;

    const worker = async () => {
        while (index < items.length) {
            const current = index++;
            results[current] = await task(items[current]);
        }
    };

    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return results;
};

/**
 * List the repositories of an organization, forks excluded.
 * @param {string} org
 * @param {'all'|'public'|'private'} type - "all" returns private repos too when the token can see them.
 */
const listOrgRepos = async (org, type = 'public') => {
    const repos = [];

    for (let page = 1; page <= 10; page++) {
        const { body } = await githubRequest(`/orgs/${org}/repos?type=${type}&per_page=100&page=${page}`);
        repos.push(...body);
        if (body.length < 100) break;
    }

    return repos.filter(repo => !repo.fork);
};

module.exports = { githubRequest, mapLimited, listOrgRepos, GitHubRateLimitError };
