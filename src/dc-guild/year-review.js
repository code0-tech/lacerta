const { LanguageHelper } = require("../interactions/language-helper");
const { Embed, COLOR } = require('./../models/Embed');
const DiscordSimpleTable = require('discord-simpletable');
const { humanizeNumber } = require('../utils/helper');
const { Mongo, ENUMS } = require('../models/Mongo');
const Constants = require('../../data/constants');
const Chart = require('../models/Chart');
const { getYearStats } = require('../utils/github-year-stats');
const TempEntryDB = require('../mongo/TempEntryDB');
const config = require('./../../config.json');
const schedule = require('node-schedule');
const DC = require('./../singleton/DC');

const MongoDb = new Mongo();
const yearReviewConfig = config.modules.yearReview;

const TOP_CHANNELS = 8;
const TOP_MEMBERS = 3;
const TOP_CONTRIBUTORS = 5;
const TOP_REPOS = 5;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const medals = [
  Constants.DISCORD.EMOJIS.FIRSTPLACE,
  Constants.DISCORD.EMOJIS.SECONDPLACE,
  Constants.DISCORD.EMOJIS.THIRDPLACE
];

const rankPrefix = (index) => medals[index] || `\`${index + 1}.\``;

const trimName = (name, max = 16) => name.length > max ? `${name.substring(0, max - 3)}...` : name;

const formatDuration = (seconds) => {
  const totalMinutes = Math.floor((seconds || 0) / 60);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  return days > 0 ? `${days}d ${hours}h ${minutes}m` : `${hours}h ${minutes}m`;
};

const yearRange = (year) => ({
  start: new Date(`${year}-01-01T00:00:00+01:00`).getTime(),
  end: new Date(`${year + 1}-01-01T00:00:00+01:00`).getTime()
});

const buildTable = (columns, rows, emptyText) => {
  if (rows.length === 0) return `\`${emptyText}\``;

  return new DiscordSimpleTable(columns)
    .setJsonArrayInputs(rows)
    .setStringOffset(2)
    .addVerticalBar()
    .addIndex(1)
    .build();
};

const buildRankList = (entries, emptyText) => {
  if (entries.length === 0) return `-# ${emptyText}`;
  return entries.map((entry, index) => `${rankPrefix(index)} ${entry.label} · **${entry.value}**`).join('\n');
};

const collectChannelStats = async () => {
  const records = await MongoDb.find(ENUMS.DCB.CHANNELS, {});
  const latestName = (record) => record.channelNames?.[record.channelNames.length - 1] || 'unknown';

  const textChannels = records
    .filter(record => record.type === Constants.MONGO.DEFINITIONS.CHANNEL_TYPES.TEXT)
    .map(record => ({ name: latestName(record), messages: record.messageCount || 0 }));

  const voiceChannels = records
    .filter(record => record.type === Constants.MONGO.DEFINITIONS.CHANNEL_TYPES.VOICE)
    .map(record => ({ name: latestName(record), seconds: record.totalVoiceSeconds || 0, peak: record.maxUserCount || 0 }));

  const totalMessages = textChannels.reduce((sum, channel) => sum + channel.messages, 0);
  const totalVoiceSeconds = voiceChannels.reduce((sum, channel) => sum + channel.seconds, 0);

  const topText = textChannels
    .filter(channel => channel.messages > 0)
    .sort((a, b) => b.messages - a.messages)
    .slice(0, TOP_CHANNELS)
    .map(channel => ({ name: trimName(channel.name), msgs: humanizeNumber(channel.messages) }));

  const topVoice = voiceChannels
    .filter(channel => channel.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, TOP_CHANNELS)
    .map(channel => ({ name: trimName(channel.name), time: formatDuration(channel.seconds), peak: channel.peak }));

  return {
    totalMessages,
    totalVoiceSeconds,
    textChannelCount: textChannels.length,
    voiceChannelCount: voiceChannels.length,
    topTextTable: buildTable([{ label: 'Channel', key: 'name' }, { label: 'Messages', key: 'msgs' }], topText, 'No text channel data recorded.'),
    topVoiceTable: buildTable([{ label: 'Channel', key: 'name' }, { label: 'Time', key: 'time' }, { label: 'Peak', key: 'peak' }], topVoice, 'No voice channel data recorded.')
  };
};

const collectTopMembers = async (members) => {
  const categories = {
    messages: { field: 'stats.messages.count', get: user => user.stats?.messages?.count || 0, format: value => `${humanizeNumber(value)} msgs` },
    voice: { field: 'stats.voice.activeTime', get: user => user.stats?.voice?.activeTime || 0, format: value => formatDuration(value) },
    xp: { field: 'rawxp', get: user => user.rawxp || 0, format: value => `${humanizeNumber(value)} XP` },
    invites: { field: 'stats.invites.real', get: user => user.stats?.invites?.real || 0, format: value => `${humanizeNumber(value)} invites` }
  };

  const result = {};

  for (const [key, category] of Object.entries(categories)) {
    const users = await MongoDb.aggregate(ENUMS.DCB.USERS, [
      { $match: { [category.field]: { $gt: 0 } } },
      { $sort: { [category.field]: Constants.MONGO.SORT.DESC } },
      { $limit: 25 },
      { $project: { id: 1, rawxp: 1, stats: 1, flags: 1 } }
    ]);

    result[key] = users
      .filter(user => {
        const member = members.get(user.id);
        return member && !member.user.bot && user.flags?.removedData !== true;
      })
      .slice(0, TOP_MEMBERS)
      .map(user => ({ label: DC.mentionUser(user.id), value: category.format(category.get(user)) }));
  }

  return result;
};

const shortNumber = (value) => {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace('.', ',')}M`;
  if (value >= 10_000) return `${Math.round(value / 1000)}k`;
  return humanizeNumber(value);
};

const collectGitStatsFromGitHub = async (year, refresh) => {
  const stats = await getYearStats(year, { refresh });
  const monthly = stats.monthly;
  const busiestMonthIndex = monthly.indexOf(Math.max(...monthly));
  const org = stats.org;

  const notes = [`Data: GitHub API, default branches, updated <t:${Math.floor(stats.fetchedAt / 1000)}:R>`];
  if (stats.pendingRepos.length > 0) {
    notes.push(`${stats.pendingRepos.length} repos were still being computed by GitHub, run again in a minute`);
  }

  return {
    totalCommits: stats.totalCommits,
    contributors: stats.contributors,
    repos: stats.repos,
    mergedPrs: stats.mergedPrs,
    openedPrs: stats.openedPrs,
    openedIssues: stats.openedIssues,
    stars: stats.stars,
    newRepos: stats.newRepos,
    additions: stats.additions,
    deletions: stats.deletions,
    monthly,
    busiestMonth: stats.totalCommits > 0 ? `${MONTHS_LONG[busiestMonthIndex]} (${humanizeNumber(monthly[busiestMonthIndex])} commits)` : '-',
    topContributors: stats.topContributors.slice(0, TOP_CONTRIBUTORS).map(entry => ({
      label: `[${entry.login}](https://github.com/${entry.login})`,
      value: `${humanizeNumber(entry.commits)} commits`
    })),
    topRepos: stats.topRepos.slice(0, TOP_REPOS).map(entry => ({
      label: `[\`${entry.name}\`](https://github.com/${org}/${entry.name})`,
      value: `${humanizeNumber(entry.commits)} commits`
    })),
    source: notes.join(' · ')
  };
};

const collectGitStats = async (year, refresh) => {
  try {
    return await collectGitStatsFromGitHub(year, refresh);
  } catch (err) {
    console.log(`[YearReview::GitHub] GitHub API failed: ${err?.message}`, Constants.CONSOLE.ERROR);
    return { error: err?.message || 'unknown error' };
  }
};

const buildCommitChart = async (year, monthly) => {
  if (monthly.every(value => value === 0)) return null;

  try {
    const chart = new Chart(1000, 420)
      .setType('bar')
      .setLabels(MONTHS)
      .addDataset(`Commits ${year}`, monthly, '#70ffb2');

    Object.assign(chart.configuration.data.datasets[0], {
      backgroundColor: 'rgba(112, 255, 178, 0.55)',
      borderWidth: 2,
      borderRadius: 6
    });

    return await chart.getAttachment();
  } catch (err) {
    console.log(`[YearReview::Chart] Could not render commit chart: ${err?.message}`, Constants.CONSOLE.ERROR);
    return null;
  }
};

const buildYearReview = async (client, year, { refresh = false } = {}) => {
  const guild = await DC.guildById(config.server.id, client);
  const { start, end } = yearRange(year);

  const members = await guild.members.fetch().catch(() => guild.members.cache);

  const [channelStats, topMembers, gitStats] = await Promise.all([
    collectChannelStats(),
    collectTopMembers(members),
    collectGitStats(year, refresh)
  ]);

  const humans = members.filter(member => !member.user.bot);
  const newMembers = humans.filter(member => member.joinedTimestamp >= start && member.joinedTimestamp < end).size;

  const Lang = new LanguageHelper(client).createStandalonePack()
    .setPackCommandPath('year-review')
    .buildPack();

  const thankYouEmbed = new Embed()
    .addLangContext(Lang.embed('thank-you', {
      year,
      memberCount: humanizeNumber(humans.size),
      newMembers: humanizeNumber(newMembers),
      serverCreated: `<t:${Math.floor(guild.createdTimestamp / 1000)}:D>`
    }))
    .setThumbnail(guild.iconURL({ size: 256 }))
    .setColor(COLOR.INFO);

  const discordEmbed = new Embed()
    .addLangContext(Lang.embed('discord-stats', {
      year,
      totalMessages: humanizeNumber(channelStats.totalMessages),
      totalVoice: formatDuration(channelStats.totalVoiceSeconds),
      textChannels: channelStats.textChannelCount,
      voiceChannels: channelStats.voiceChannelCount,
      topTextChannels: channelStats.topTextTable,
      topVoiceChannels: channelStats.topVoiceTable
    }))
    .setColor(COLOR.SUCCESS);

  const communityEmbed = new Embed()
    .addLangContext(Lang.embed('community', {
      year,
      topMessages: buildRankList(topMembers.messages, 'No data yet'),
      topVoice: buildRankList(topMembers.voice, 'No data yet'),
      topXp: buildRankList(topMembers.xp, 'No data yet'),
      topInvites: buildRankList(topMembers.invites, 'No data yet')
    }))
    .setColor(COLOR.WARNING);

  const githubEmbed = gitStats.error
    ? new Embed()
      .addLangContext(Lang.embed('github-unavailable', { year, error: gitStats.error }))
      .setColor(COLOR.DANGER)
    : new Embed()
      .addLangContext(Lang.embed('github-stats', {
        year,
        totalCommits: humanizeNumber(gitStats.totalCommits),
        contributors: gitStats.contributors,
        repos: gitStats.repos,
        mergedPrs: humanizeNumber(gitStats.mergedPrs),
        openedPrs: humanizeNumber(gitStats.openedPrs),
        openedIssues: humanizeNumber(gitStats.openedIssues),
        stars: humanizeNumber(gitStats.stars),
        newRepos: gitStats.newRepos,
        additions: shortNumber(gitStats.additions),
        deletions: shortNumber(gitStats.deletions),
        topContributors: buildRankList(gitStats.topContributors, `No commits found in ${year}`),
        topRepos: buildRankList(gitStats.topRepos, `No commits found in ${year}`),
        busiestMonth: gitStats.busiestMonth,
        source: gitStats.source
      }))
      .setColor(COLOR.INFO);

  githubEmbed
    .setFooter(`CodeZero Rewind ${year}`)
    .setTimestamp();

  const chartAttachment = gitStats.error ? null : await buildCommitChart(year, gitStats.monthly);

  if (chartAttachment) {
    githubEmbed.setImage(Constants.DISCORD.EMBED_IMAGE_NAME.EMBED.DEFAULT_PNG_01);
  }

  return {
    embeds: [
      thankYouEmbed.getEmbed(),
      discordEmbed.getEmbed(),
      communityEmbed.getEmbed(),
      githubEmbed.getEmbed()
    ],
    files: chartAttachment ? [chartAttachment] : [],
    githubFailed: !!gitStats.error
  };
};

const postedEntry = (year) => new TempEntryDB().setIdentifiers('yearReviewPosted', year);

const wasPosted = async (year) => {
  const entry = await postedEntry(year).restore();
  return entry.getData()?.posted === true;
};

const postYearReview = async (client, year, { refresh = true } = {}) => {
  const channelId = config.server.channels[yearReviewConfig.channelName];
  const channel = await DC.channelByIdOnly(channelId, client);
  if (!channel) {
    throw new Error(`Year review channel "${yearReviewConfig.channelName}" (${channelId}) not found`);
  }

  const review = await buildYearReview(client, year, { refresh });
  const message = await channel.send({ embeds: review.embeds, files: review.files });

  await postedEntry(year)
    .setData({ posted: true, channelId, messageId: message.id, postedAt: Date.now() })
    .setValidTimeInDays(400)
    .save();

  console.log(`[YearReview::Post] Posted review ${year} to #${channel.name}`, Constants.CONSOLE.GOOD);
  return { channel, message, githubFailed: review.githubFailed };
};

const runScheduledPost = async (client) => {
  const year = new Date().getFullYear() - 1;

  try {
    if (await wasPosted(year)) {
      console.log(`[YearReview::Schedule] Review ${year} was already posted`, Constants.CONSOLE.INFO);
      return;
    }
    await postYearReview(client, year);
  } catch (err) {
    console.log(`[YearReview::Schedule] Posting review ${year} failed: ${err?.message}`, Constants.CONSOLE.ERROR);
  }
};

const setup = (client) => {
  if (!yearReviewConfig?.enabled) {
    console.log(`[YearReview::Schedule] Disabled in config`, Constants.CONSOLE.INFO);
    return;
  }

  schedule.scheduleJob({ rule: yearReviewConfig.schedule, tz: yearReviewConfig.timezone }, () => runScheduledPost(client));
  console.log(`[YearReview::Schedule] Scheduled "${yearReviewConfig.schedule}" (${yearReviewConfig.timezone}) to #${yearReviewConfig.channelName}`, Constants.CONSOLE.GOOD);

  const now = new Date();
  if (now.getMonth() === 0 && now.getDate() <= yearReviewConfig.catchUpDays) {
    runScheduledPost(client);
  }
};

module.exports = { buildYearReview, postYearReview, setup };
