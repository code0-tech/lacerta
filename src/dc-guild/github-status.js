const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { githubRequest, mapLimited, listOrgRepos } = require('../utils/github-api');
const { Embed, COLOR } = require('./../models/Embed');
const DiscordSimpleTable = require('discord-simpletable');
const TempEntryDB = require('../mongo/TempEntryDB');
const Constants = require('../../data/constants');
const config = require('./../../config.json');
const schedule = require('node-schedule');
const DC = require('./../singleton/DC');

const statusConfig = config.modules.githubStatus;

const githubApi = Constants.GIT.API;
const statusConstants = Constants.GIT.STATUS;
const ACTIVE_RUN_STATES = new Set(statusConstants.ACTIVE_RUN_STATES);
const FAILED_RUN_CONCLUSIONS = new Set(statusConstants.FAILED_RUN_CONCLUSIONS);

let isUpdating = false;
let lastAttemptAt = 0;

const trimName = (name, max) => name.length > max ? `${name.substring(0, max - 3)}...` : name;

const isIgnoredRun = (repoName, run) => (statusConfig.ignoredWorkflows ?? [])
    .some(entry => entry.repo === repoName && entry.workflows.includes(run.name));

const relativeTime = (time) => DC.timestamp(time, Constants.DC_ENUMS.TIMESTAMP.RELATIVE);

const countOpenPerRepo = async (org) => {
    const ignoredAuthors = statusConfig.ignoredAuthors ?? [];
    const visibility = statusConfig.includePrivateRepos ? '' : ' is:public';
    const result = {};

    for (const [key, kind] of [['issues', 'issue'], ['pulls', 'pull-request']]) {
        const counts = new Map();
        let hidden = 0;
        const query = encodeURIComponent(`org:${org} is:${kind} is:open${visibility}`);

        for (let page = 1; page <= githubApi.SEARCH_MAX_PAGES; page++) {
            const { body } = await githubRequest(`/search/issues?q=${query}&per_page=100&page=${page}`);
            const items = body?.items ?? [];

            for (const item of items) {
                if (ignoredAuthors.includes(item.user?.login)) {
                    hidden++;
                    continue;
                }
                const repoName = item.repository_url.split('/').pop();
                counts.set(repoName, (counts.get(repoName) || 0) + 1);
            }

            if (items.length < 100) break;
        }

        result[key] = { counts, hidden };
    }

    return result;
};

const fetchRepoRuns = async (org, repo) => {
    const { body } = await githubRequest(`/repos/${org}/${repo.name}/actions/runs?per_page=${statusConfig.runsPerRepo}`);
    const runs = (body?.workflow_runs ?? []).filter(run => !isIgnoredRun(repo.name, run));

    const active = runs.filter(run => ACTIVE_RUN_STATES.has(run.status));

    const latestPerWorkflow = new Map();
    for (const run of runs) {
        if (run.head_branch !== repo.default_branch || run.status !== 'completed') continue;
        if (!latestPerWorkflow.has(run.workflow_id)) latestPerWorkflow.set(run.workflow_id, run);
    }

    const failing = [...latestPerWorkflow.values()]
        .filter(run => FAILED_RUN_CONCLUSIONS.has(run.conclusion));

    return { repo: repo.name, active, failing };
};

const collectStatus = async () => {
    const org = config.github.org;

    const repoType = statusConfig.includePrivateRepos ? 'all' : 'public';
    const repos = (await listOrgRepos(org, repoType)).filter(repo => !repo.archived);

    const [{ issues, pulls }, runs] = await Promise.all([
        countOpenPerRepo(org),
        mapLimited(repos, githubApi.PARALLEL_REQUESTS, async (repo) => {
            try {
                return await fetchRepoRuns(org, repo);
            } catch (err) {
                console.log(`[GitHubStatus::Runs] Could not load runs for ${repo.name}: ${err?.message}`, Constants.CONSOLE.ERROR);
                return { repo: repo.name, active: [], failing: [], error: true };
            }
        })
    ]);

    const runsByRepo = new Map(runs.map(entry => [entry.repo, entry]));

    const rows = repos.map(repo => {
        const repoRuns = runsByRepo.get(repo.name);
        return {
            name: repo.name,
            issues: issues.counts.get(repo.name) || 0,
            pulls: pulls.counts.get(repo.name) || 0,
            running: repoRuns?.active.filter(run => run.status === 'in_progress').length || 0,
            queued: repoRuns?.active.filter(run => run.status !== 'in_progress').length || 0,
            failing: repoRuns?.failing.length || 0
        };
    });

    return {
        org,
        repoCount: repos.length,
        rows,
        hiddenIssues: issues.hidden,
        hiddenPulls: pulls.hidden,
        activeRuns: runs.flatMap(entry => entry.active.map(run => ({ ...run, repoName: entry.repo }))),
        failingRuns: runs.flatMap(entry => entry.failing.map(run => ({ ...run, repoName: entry.repo }))),
        failedRepos: runs.filter(entry => entry.error).length
    };
};

const hiddenNote = (count) => count > 0 ? ` (+${count} from bots)` : '';

const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);

// failing first, then repos with running or queued pipelines, then the rest
const ciRank = (row) => row.failing > 0 ? 2 : (row.running + row.queued > 0 ? 1 : 0);

const buildRepoTable = (rows) => {
    const shown = rows
        .filter(row => row.issues + row.pulls > 0)
        .sort((a, b) => (ciRank(b) - ciRank(a)) || (b.pulls - a.pulls) || (b.issues - a.issues));

    if (shown.length === 0) return '-# Nothing open right now.';

    const table = new DiscordSimpleTable([
        { label: 'Repo', key: 'name' },
        { label: 'Issues', key: 'issues' },
        { label: 'PRs', key: 'pulls' },
        { label: 'CI', key: 'ci' }
    ])
        .setJsonArrayInputs(shown.map(row => ({
            name: trimName(row.name, statusConfig.maxRepoNameLength),
            issues: row.issues,
            pulls: row.pulls,
            ci: row.failing > 0 ? 'failing' : (row.running + row.queued > 0 ? `${row.running + row.queued} active` : 'ok')
        })))
        .setStringOffset(2)
        .addVerticalBar()
        .build();

    return table;
};

const buildRunList = (runs, formatter) => {
    const lines = runs.slice(0, statusConfig.maxRuns).map(formatter);
    if (runs.length > statusConfig.maxRuns) lines.push(`-# and ${runs.length - statusConfig.maxRuns} more`);
    return lines.join('\n');
};

const buildEmbed = (status) => {
    const { org, rows, activeRuns, failingRuns } = status;
    const running = activeRuns.filter(run => run.status === 'in_progress').length;
    const queued = activeRuns.length - running;

    const sections = [
        `-# Last updated ${relativeTime(Date.now())}`,
        `**${sum(rows, 'issues')}** open issues${hiddenNote(status.hiddenIssues)} · **${sum(rows, 'pulls')}** open PRs${hiddenNote(status.hiddenPulls)} · **${running}** running · **${queued}** queued`,
        `### Repositories\n${buildRepoTable(rows)}`
    ];

    if (activeRuns.length > 0) {
        const startedAt = (run) => new Date(run.run_started_at || run.created_at).getTime();
        const sorted = [...activeRuns].sort((a, b) => startedAt(b) - startedAt(a));
        sections.push(`### Running pipelines\n${buildRunList(sorted, run =>
            `${run.status === 'in_progress' ? Constants.DISCORD.EMOJIS.YELLOW_CIRCLE : Constants.DISCORD.EMOJIS.WHITE_CIRCLE} [${run.repoName} · ${run.name}](${run.html_url}) on \`${run.head_branch}\` ${relativeTime(run.run_started_at || run.created_at)}`
        )}`);
    }

    if (failingRuns.length > 0) {
        sections.push(`### Failing on default branch\n${buildRunList(failingRuns, run =>
            `${Constants.DISCORD.EMOJIS.RED_CIRCLE} [${run.repoName} · ${run.name}](${run.html_url}) ${relativeTime(run.updated_at)}`
        )}`);
    }

    let description = '';
    for (const section of sections) {
        const next = description ? `${description}\n${section}` : section;
        if (next.length > Constants.DISCORD.LIMITS.EMBED_DESCRIPTION) break;
        description = next;
    }

    let color = COLOR.SUCCESS;
    if (activeRuns.length > 0) color = COLOR.IN_PROGRESS;
    if (failingRuns.length > 0) color = COLOR.DANGER;

    const footer = status.failedRepos > 0
        ? `Updates every ${statusConfig.intervalMinutes} min · runs of ${status.failedRepos} repos could not be loaded`
        : `Updates every ${statusConfig.intervalMinutes} min · ${status.repoCount} repos`;

    return new Embed()
        .setTitle(`GitHub status · ${org}`)
        .setURL(`https://github.com/${org}`)
        .setColor(color)
        .setDescription(description)
        .setFooter(footer)
        .setTimestamp();
};

const refreshButtonRow = () => new ActionRowBuilder().addComponents(
    new ButtonBuilder()
        .setCustomId(statusConstants.REFRESH_BUTTON.ID)
        .setLabel(statusConstants.REFRESH_BUTTON.LABEL)
        .setEmoji(statusConstants.REFRESH_BUTTON.EMOJI)
        .setStyle(ButtonStyle.Secondary)
);

const publish = async (client, embed) => {
    const channelId = config.server.channels[statusConfig.channelName];
    const channel = await DC.channelByIdOnly(channelId, client);
    if (!channel) {
        throw new Error(`Channel "${statusConfig.channelName}" (${channelId}) not found`);
    }

    const entry = await new TempEntryDB().setIdentifiers(statusConstants.MESSAGE_ENTRY, 'main').restore();
    const stored = entry.getData();

    let message = null;
    if (stored?.channelId === channel.id && stored.messageId) {
        message = await channel.messages.fetch(stored.messageId).catch(() => null);
    }

    if (message) {
        await message.edit({ embeds: [embed.getEmbed()], components: [refreshButtonRow()] });
    } else {
        message = await channel.send({ embeds: [embed.getEmbed()], components: [refreshButtonRow()] });
        console.log(`[GitHubStatus::Message] Posted new status message in #${channel.name}`, Constants.CONSOLE.GOOD);
    }

    await entry
        .setData({ channelId: channel.id, messageId: message.id })
        .setValidTimeInDays(statusConstants.MESSAGE_ENTRY_VALID_DAYS)
        .save();
};

/**
 * @returns {Promise<boolean>} true when the message was updated
 */
const update = async (client) => {
    if (isUpdating) return false;
    isUpdating = true;
    lastAttemptAt = Date.now();

    try {
        const status = await collectStatus();
        await publish(client, buildEmbed(status));
        console.log(`[GitHubStatus::Update] Status updated (${status.activeRuns.length} active runs, ${status.failingRuns.length} failing)`, Constants.CONSOLE.GOOD);
        return true;
    } catch (err) {
        console.log(`[GitHubStatus::Update] Update failed: ${err?.message}`, Constants.CONSOLE.ERROR);
        return false;
    } finally {
        isUpdating = false;
    }
};

/**
 * @returns {Promise<{ result: 'updated'|'cooldown'|'busy'|'failed', retryAt?: number }>}
 */
const refresh = async (client) => {
    const retryAt = lastAttemptAt + statusConfig.refreshCooldownSeconds * Constants.TIME_MULTIPLIER_MS.SECONDS;
    if (isUpdating) return { result: 'busy' };
    if (Date.now() < retryAt) return { result: 'cooldown', retryAt };

    return { result: await update(client) ? 'updated' : 'failed' };
};

const setup = (client) => {
    if (!statusConfig?.enabled) {
        console.log(`[GitHubStatus::Setup] Disabled in config`, Constants.CONSOLE.INFO);
        return;
    }

    if (!process.env.GITHUB_TOKEN) {
        console.log(`[GitHubStatus::Setup] GITHUB_TOKEN is not set, the 60 requests per hour without a token are not enough. Module disabled.`, Constants.CONSOLE.ERROR);
        return;
    }

    schedule.scheduleJob(`*/${statusConfig.intervalMinutes} * * * *`, () => update(client));
    update(client);

    console.log(`[GitHubStatus::Setup] Updating every ${statusConfig.intervalMinutes} min in #${statusConfig.channelName}`, Constants.CONSOLE.GOOD);
};

module.exports = { setup, update, refresh, collectStatus, buildEmbed };
