const { ButtonBuilder, ButtonStyle, ActionRowBuilder } = require("discord.js");
const { Embed, COLOR, progressBar } = require('./../models/Embed');
const { SlashCommandBuilder } = require('@discordjs/builders');
const DiscordSimpleTable = require('discord-simpletable');
const AsyncManager = require("../singleton/AsyncManager");
const { encryptString } = require('./../utils/crypto');
const Constants = require("../../data/constants");
const config = require('./../../config.json');
const DC = require('./../singleton/DC');

const dcServerRoles = config.server.roles;
const dcCommands = config.commands;

const data = new SlashCommandBuilder()
    .setName('open-contributor')
    .setDescription('Temporary link your Github account to check if you can be an Open-Contributor.')
    .setDescriptionLocalizations({
        de: 'Verknüpfe temporär deinen Github Account um nachzuschauen ob du bereits ein Open-Contributor bist.',
    })


const failedMessage = async (interaction, client, member, Lang, type) => {
    await new Embed()
        .setColor(COLOR.DANGER)
        .addLangContext(Lang.embed(type))
        .interactionResponse(interaction);
};

const createButtonRow = (data, Lang) => {
    const userIdEncrypted = encryptString(JSON.stringify(data));
    const oAuthLink = Constants.GIT.URL.OAUTH_LINK(userIdEncrypted, Constants.GIT.GITHUB_SCOPES);

    const oAuthLinkButton = new ButtonBuilder()
        .setLabel(Lang.string("texts.buttonLink"))
        .setURL(oAuthLink)
        .setStyle(ButtonStyle.Link);

    return new ActionRowBuilder().addComponents(oAuthLinkButton);
};

const execute = async (dcInteraction) => {
    const { interaction, client, member, guild, Lang } = dcInteraction;

    await DC.defer(interaction);

    if (await DC.memberHasRole(member, dcServerRoles.opencontributor)) {
        failedMessage(interaction, client, member, Lang, "errors.roleAlreadyAdded");
        return;
    }

    const awaitCodeId = AsyncManager.generateId();
    const data = {
        userId: interaction.user.id,
        awaitCodeId,
        reference: `${interaction.user.id}-open-contributor`
    };

    const row = createButtonRow(data, Lang);

    await new Embed()
        .setColor(COLOR.INFO)
        .addLangContext(Lang.embed("initialMessage", {
            neededCommits: dcCommands.opencontributor.commits,
            neededPr: dcCommands.opencontributor.pr
        }))
        .setComponents([row])
        .interactionResponse(interaction);

    const resolvedAwait = await AsyncManager.awaitAsyncAction(awaitCodeId, dcCommands.opencontributor.authTimeout, data.reference, true);

    if (!resolvedAwait) {
        failedMessage(interaction, client, member, Lang, resolvedAwait === false ? 'errors.timeout' : 'errors.similarInquiry');
        return;
    }

    if (resolvedAwait.error) {
        failedMessage(interaction, client, member, Lang, 'errors.githubFailed');
        return;
    }

    const { name, github } = resolvedAwait;

    let table = null;
    let messageType = '';

    if (github.contributions.length === 0) {
        messageType = 'results.noData';
    } else {
        const columns = [
            { label: Lang.string('texts.repo'), key: 'repository' },
            { label: Lang.string('texts.commits'), key: 'commitCount' },
            { label: Lang.string('texts.prs'), key: 'pullRequestCount' }
        ];

        table = new DiscordSimpleTable(columns)
            .setJsonArrayInputs(github.contributions)
            .setStringOffset(2)
            .addVerticalBar()
            .addIndex(1)
    }

    if (github.totalCommitContributions >= dcCommands.opencontributor.commits && github.totalPullRequests >= dcCommands.opencontributor.pr) {
        messageType = 'results.complete';
        await DC.memberAddRoleId(member, dcServerRoles.opencontributor);
    } else {
        messageType = 'results.missingPullOrCommits';
    }

    await new Embed()
        .setColor(COLOR.INFO)
        .addLangContext(Lang.embed(messageType, {
            tablestring: table ? table.build() : '',
            yourpr: github.totalPullRequests,
            neededpr: dcCommands.opencontributor.pr,

            pbpr: progressBar(github.totalPullRequests, dcCommands.opencontributor.pr),
            pbcm: progressBar(github.totalCommitContributions, dcCommands.opencontributor.commits),

            yourcommits: github.totalCommitContributions,
            neededcommits: dcCommands.opencontributor.commits,

            githubname: name
        }))
        .setComponents([])
        .interactionResponse(interaction);
};

module.exports = { execute, data };