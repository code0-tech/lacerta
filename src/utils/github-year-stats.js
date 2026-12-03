const { githubRequest, mapLimited, listOrgRepos, GitHubRateLimitError } = require('./github-api');
const TempEntryDB = require('../mongo/TempEntryDB');
const Constants = require('../../data/constants');
const config = require('./../../config.json');

const CACHE_HOURS = 6;
const PENDING_RETRIES = 4;
const PENDING_WAIT_MS = 5_000;
const CACHE_IDENTIFIER = 'githubYearStatsV2';

const gitRankUsers = config.modules.gitRank.users;
const memoryCache = new Map();
const runningRequests = new Map();

const isBotAccount = (login) => !login
    || gitRankUsers.blackList.includes(login)
    || login.endsWith(gitRankUsers.blackListTag);

const yearRange = (year) => ({
    start: Date.UTC(year, 0, 1),
    end: Date.UTC(year + 1, 0, 1)
});

const fetchContributorStats = async (org, repos) => {
    const stats = new Map();
    let pending = repos.map(repo => repo.name);

    for (let attempt = 0; attempt <= PENDING_RETRIES && pending.length > 0; attempt++) {
        if (attempt > 0) {
            await new Promise(resolve => setTimeout(resolve, PENDING_WAIT_MS));
        }

        const results = await mapLimited(pending, Constants.GIT.API.PARALLEL_REQUESTS, async (name) => {
            const { status, body } = await githubRequest(`/repos/${org}/${name}/stats/contributors`);
            return { name, status, body };
        });

        pending = [];
        for (const { name, status, body } of results) {
            if (status === 202) pending.push(name);
            else stats.set(name, Array.isArray(body) ? body : []);
        }
    }

    return { stats, pending };
};

const searchCount = async (query) => {
    const { body } = await githubRequest(`/search/issues?q=${encodeURIComponent(query)}&per_page=1`);
    return body?.total_count ?? 0;
};

const collectYearStats = async (year) => {
    const org = config.github.org;
    const { start, end } = yearRange(year);
    const dateRange = `${year}-01-01..${year}-12-31`;

    const allRepos = await listOrgRepos(org);
    const repos = allRepos.filter(repo => new Date(repo.pushed_at).getTime() >= start);
    const stars = allRepos.reduce((sum, repo) => sum + (repo.stargazers_count || 0), 0);
    const newRepos = allRepos.filter(repo => {
        const created = new Date(repo.created_at).getTime();
        return created >= start && created < end;
    }).length;
    const { stats, pending } = await fetchContributorStats(org, repos);

    const contributors = new Map();
    const repoCommits = new Map();
    const monthly = new Array(12).fill(0);
    let totalCommits = 0;
    let additions = 0;
    let deletions = 0;

    for (const [repoName, repoStats] of stats) {
        for (const contributor of repoStats) {
            const login = contributor.author?.login;
            if (isBotAccount(login)) continue;

            for (const week of contributor.weeks || []) {
                const weekStart = week.w * 1000;
                if (weekStart < start || weekStart >= end || !week.c) continue;

                totalCommits += week.c;
                additions += week.a || 0;
                deletions += week.d || 0;
                monthly[new Date(weekStart).getUTCMonth()] += week.c;
                repoCommits.set(repoName, (repoCommits.get(repoName) || 0) + week.c);

                const entry = contributors.get(login) || { login, commits: 0, additions: 0, deletions: 0 };
                entry.commits += week.c;
                entry.additions += week.a || 0;
                entry.deletions += week.d || 0;
                contributors.set(login, entry);
            }
        }
    }

    const [mergedPrs, openedPrs, openedIssues] = await Promise.all([
        searchCount(`org:${org} is:pr is:merged merged:${dateRange}`),
        searchCount(`org:${org} is:pr created:${dateRange}`),
        searchCount(`org:${org} is:issue created:${dateRange}`)
    ]);

    return {
        year,
        org,
        source: 'github',
        fetchedAt: Date.now(),
        totalCommits,
        additions,
        deletions,
        contributors: contributors.size,
        repos: repoCommits.size,
        mergedPrs,
        openedPrs,
        openedIssues,
        stars,
        newRepos,
        monthly,
        topContributors: [...contributors.values()].sort((a, b) => b.commits - a.commits).slice(0, 10),
        topRepos: [...repoCommits.entries()].map(([name, commits]) => ({ name, commits })).sort((a, b) => b.commits - a.commits).slice(0, 10),
        pendingRepos: pending
    };
};

const readCache = async (year) => {
    const cached = memoryCache.get(year);
    if (cached && Date.now() - cached.fetchedAt < CACHE_HOURS * Constants.TIME_MULTIPLIER_MS.MINUTE * 60) {
        return cached;
    }

    try {
        const entry = await new TempEntryDB().setIdentifiers(CACHE_IDENTIFIER, year).restore();
        const data = entry.getData();
        if (data?.fetchedAt) {
            memoryCache.set(year, data);
            return data;
        }
    } catch (err) {
        console.log(`[GitHubYearStats::Cache] Could not read cache: ${err?.message}`, Constants.CONSOLE.ERROR);
    }

    return null;
};

const writeCache = async (year, data) => {
    memoryCache.set(year, data);

    try {
        await new TempEntryDB()
            .setIdentifiers(CACHE_IDENTIFIER, year)
            .setData(data)
            .setValidTimeInHours(CACHE_HOURS)
            .save();
    } catch (err) {
        console.log(`[GitHubYearStats::Cache] Could not write cache: ${err?.message}`, Constants.CONSOLE.ERROR);
    }
};

const getYearStats = async (year, { refresh = false } = {}) => {
    if (!refresh) {
        const cached = await readCache(year);
        if (cached && cached.pendingRepos.length === 0) return cached;
    }

    if (runningRequests.has(year)) return runningRequests.get(year);

    const request = (async () => {
        console.log(`[GitHubYearStats::Fetch] Fetching ${year} stats for ${config.github.org}`, Constants.CONSOLE.WORKING);
        const data = await collectYearStats(year);
        await writeCache(year, data);
        console.log(`[GitHubYearStats::Fetch] ${data.totalCommits} commits from ${data.repos} repos, ${data.pendingRepos.length} still computing`, Constants.CONSOLE.GOOD);
        return data;
    })();

    runningRequests.set(year, request);

    try {
        return await request;
    } finally {
        runningRequests.delete(year);
    }
};

module.exports = { getYearStats, GitHubRateLimitError };
