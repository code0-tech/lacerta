const { ButtonBuilder, ButtonStyle, ActionRowBuilder, StringSelectMenuBuilder } = require("discord.js");
const { msToHumanReadableTime, convertUnixToTimestamp, waitMs } = require('./../utils/time');
const { Embed, progressBar, COLOR } = require('./../models/Embed');
const { sendGitRankMessage } = require('../dc-guild/git-rank');
const { SlashCommandBuilder } = require('@discordjs/builders');
const { PermissionFlagsBits } = require("discord.js");
const { Mongo, ENUMS } = require('../models/Mongo');
const DcButtons = require("../singleton/DcButtons");
const config = require('./../../config.json');
const DC = require('./../singleton/DC');
const { buildYearReview, postYearReview } = require('../dc-guild/year-review');

const MongoDb = new Mongo();

const MAX_SELECT_OPTIONS = 25;
const MAX_USER_LIST_CHARS = 3500;

const data = new SlashCommandBuilder()
    .setName('debug')
    .setDescription('CodeZero Debug commands.')
    .setDescriptionLocalizations({
        de: 'CodeZero Debug Befehle.',
    })
    .addStringOption(option =>
        option.setName('action')
            .setDescription('Select a command.')
            .setDescriptionLocalizations({
                de: 'Wähl ein Befehl aus.',
            })
            .setRequired(true)
            .addChoices(
                { name: '[Client] => Display current session time', value: 'clientSessionTime' },
                { name: '[MongoDB] => Compare MongoDb users with Discord Members', value: 'mongoLeftUsers' },
                { name: '[MongoDB] => Create todays githubcommits Chart', value: 'chartFromGithubTotalCommits' },
                { name: '[DC.Server] => Show Bots roles/channels config', value: 'pingAllDiscordServerConfigs' },
                { name: '[YearReview] => Preview year review (only you)', value: 'yearReviewPreview' },
                { name: '[YearReview] => Post year review to the channel now', value: 'yearReviewPost' }
            ))
    .addIntegerOption(option =>
        option.setName('year')
            .setDescription('Year for the year review actions (default: current year, in January last year).')
            .setDescriptionLocalizations({
                de: 'Jahr für die Jahresrückblick Aktionen (Standard: aktuelles Jahr, im Januar letztes Jahr).',
            })
            .setMinValue(2023)
            .setMaxValue(2100)
            .setRequired(false))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)


const reviewYear = (interaction) => {
    const now = new Date();
    return interaction.options.getInteger('year') ?? (now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear());
};

const debugs = {
    async yearReviewPreview(interaction, client) {
        const year = reviewYear(interaction);

        await new Embed()
            .setTitle(`⏳ Building CodeZero Rewind ${year}...`)
            .setDescription('Collecting Discord stats and asking GitHub, this can take up to a minute.')
            .setColor(COLOR.IN_PROGRESS)
            .interactionResponse(interaction);

        try {
            const review = await buildYearReview(client, year, { refresh: true });
            await interaction.editReply({ embeds: review.embeds, files: review.files });
        } catch (err) {
            await new Embed()
                .setTitle('Year review failed')
                .setDescription(`\`${err?.message}\``)
                .setColor(COLOR.DANGER)
                .interactionResponse(interaction);
        }
    },

    async yearReviewPost(interaction, client) {
        const year = reviewYear(interaction);

        await new Embed()
            .setTitle(`⏳ Posting CodeZero Rewind ${year}...`)
            .setDescription('Building the review and sending it to the year review channel.')
            .setColor(COLOR.IN_PROGRESS)
            .interactionResponse(interaction);

        try {
            const { channel, message, githubFailed } = await postYearReview(client, year);
            await new Embed()
                .setTitle(`Posted CodeZero Rewind ${year}`)
                .setDescription(`Sent to ${DC.mentionChannel(channel.id)}: ${message.url}${githubFailed ? '\n\n⚠️ GitHub data could not be loaded, the GitHub part shows an error.' : ''}`)
                .setColor(githubFailed ? COLOR.WARNING : COLOR.SUCCESS)
                .interactionResponse(interaction);
        } catch (err) {
            await new Embed()
                .setTitle('Posting the year review failed')
                .setDescription(`\`${err?.message}\``)
                .setColor(COLOR.DANGER)
                .interactionResponse(interaction);
        }
    },

    async mongoLeftUsers(interaction, client, guild, member, Lang) {
        await new Embed()
            .setColor(COLOR.INFO)
            .addLangContext(Lang.embed('mongo-left-users-loading', { totaluser: 0, checked: 0, found: 0 }))
            .interactionResponse(interaction);

        const userIds = await MongoDb.aggregate(ENUMS.DCB.USERS, [
            { $project: { id: 1, _id: 0 } }
        ]);

        const members = await guild.members.fetch();

        const usersLeft = userIds
            .map(userPacket => userPacket.id)
            .filter(userId => !members.has(userId));

        const selectMenuOptions = usersLeft.slice(0, MAX_SELECT_OPTIONS).map(userId => ({
            label: `${userId}`,
            description: `${Lang.string('texts.remove')} ${userId}`,
            value: `${userId}`
        }));

        const button = new ButtonBuilder()
            .setCustomId(DcButtons.createString('debug', { type: 'mongoLeftUsers' }))
            .setLabel(Lang.string('texts.left-user-reload'))
            .setStyle(ButtonStyle.Primary);

        const rowWithReloadButton = new ActionRowBuilder().addComponents(button);

        const components = [rowWithReloadButton];

        if (selectMenuOptions.length > 0) {
            const selectMenu = new StringSelectMenuBuilder()
                .setCustomId(DcButtons.createString('debug', { type: 'removefromDB' }))
                .setPlaceholder(Lang.string('texts.left-user-remove'))
                .addOptions(selectMenuOptions);

            components.unshift(new ActionRowBuilder().addComponents(selectMenu));
        }

        let userstring = usersLeft.length == 0 ? `${Lang.string('texts.found-none')}` : '';
        let shown = 0;
        for (const userId of usersLeft) {
            if (userstring.length + userId.length + 1 > MAX_USER_LIST_CHARS) break;
            userstring += `${userId}\n`;
            shown++;
        }
        if (shown < usersLeft.length) {
            userstring += `... +${usersLeft.length - shown}`;
        }

        new Embed()
            .setColor(COLOR.INFO)
            .addLangContext(Lang.embed('mongo-left-users', {
                userstring,
                progressbar: progressBar(usersLeft.length, userIds.length) + ` [${usersLeft.length}|${userIds.length}]`
            }))
            .setComponents(components)
            .interactionResponse(interaction);
    },

    async clientSessionTime(interaction, client, guild, member, Lang) {
        const { d, h, m, s } = msToHumanReadableTime(Date.now() - client.startDate);

        const embed = new Embed()
            .setColor(COLOR.INFO)
            .addLangContext(Lang.embed('client-session-time', {
                upsince: convertUnixToTimestamp(client.startDate),
                days: d,
                hours: h,
                minutes: m,
                seconds: s
            }));

        const response = await embed.interactionResponse(interaction);
        if (response == null) return;

        await waitMs(5000);

        this.clientSessionTime(interaction, client, guild, member, Lang);
    },

    async chartFromGithubTotalCommits(interaction, client, guild, member, Lang) {
        const embed = await sendGitRankMessage(null);
        embed.interactionResponse(interaction);
    },

    async pingAllDiscordServerConfigs(interaction, client, guild, member, Lang) {
        let description = `${Lang.string('texts.channels')}\n\n`;

        for (const key in config.server.channels) {
            description += `${key} | ${DC.mentionChannel(config.server.channels[key])}\n`;
        }

        description += `\n${Lang.string('texts.roles')}\n\n`;

        for (const key in config.server.roles) {
            description += `${key} | ${DC.mentionRole(config.server.roles[key])}\n`;
        }

        description += `\n${Lang.string('texts.langroles')}\n\n`;

        for (const key in config.server.languageRoles) {
            description += `${key} | ${DC.mentionRole(key)}\n`;
        }

        new Embed()
            .setColor(COLOR.INFO)
            .setDescription(description)
            .interactionResponse(interaction);
    }
};

const removeFromDB = async (interaction, client, guild, member, Lang, componentData) => {
    const userId = componentData.selected;

    await MongoDb.deleteOne(ENUMS.DCB.USERS, { id: userId });

    const button = new ButtonBuilder()
        .setCustomId(DcButtons.createString('debug', { type: 'mongoLeftUsers' }))
        .setLabel(Lang.string('texts.left-user-reload'))
        .setStyle(ButtonStyle.Primary);

    const row = new ActionRowBuilder().addComponents(button);

    new Embed()
        .setColor(COLOR.INFO)
        .addLangContext(Lang.embed('mongo-removed-user', { removedId: userId }))
        .setComponents([row])
        .interactionResponse(interaction);
};

const execute = async (dcInteraction) => {
    const { interaction, client, member, guild, Lang } = dcInteraction;

    await DC.defer(interaction);

    const type = interaction.options.getString('action');

    debugs[type](interaction, client, guild, member, Lang);
};

const executeComponent = async (dcInteraction) => {
    const { interaction, client, guild, member, Lang, componentData } = dcInteraction;

    await DC.defer(interaction);

    if (componentData.type == 'removefromDB') {
        removeFromDB(interaction, client, guild, member, Lang, componentData);
        return;
    }

    if (debugs[componentData.type]) {
        debugs[componentData.type](interaction, client, guild, member, Lang, componentData);
    }
};

const componentIds = [
    'debug'
];

module.exports = { execute, executeComponent, componentIds, data };