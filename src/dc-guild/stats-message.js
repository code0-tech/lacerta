const { LanguageHelper } = require('../interactions/language-helper');
const { MongoUser, MongoUserConsts, levelFromRawXp } = require('../mongo/MongoUser');
const { Embed, COLOR, progressBar } = require('../models/Embed');
const { levenshteinDistance } = require('../utils/helper');
const Constants = require('../../data/constants');
const config = require('../../config.json');
const { Events } = require('discord.js');
const DC = require('../singleton/DC');

let userList = {};

const newPacket = (msg) => {
    return {
        last: {
            content: msg.content,
            length: msg.content.length,
            time: Date.now(),
            minMessageWriteTime: (msg.content.length / 10),
            messagePartsCount: msg.content.split(" ").length
        }
    }
};

const checkIfValid = (msg) => {
    let inValid = false;
    let info = [];
    const userId = msg.author.id;

    if (!userList[userId]) {
        userList[userId] = newPacket(msg);
        return { inValid, info: info };
    }

    if (Constants.REGEX.MESSAGE_CHECKS.REPEATED_CHARS.test(msg.content)) {
        info.push('Unusual character repetition');
        inValid = true;
    }

    if (msg.content == userList[userId].last.content) {
        info.push('Repeated message');
        inValid = true;
    }

    const contentToLastDistance = levenshteinDistance(msg.content, userList[userId].last.content);
    info.push(`Levenshtein Distance: ${contentToLastDistance}`);
    if (contentToLastDistance < 3) {
        info.push('Repeated message [similar]');
        inValid = true;
    }

    const timeSpan = (Date.now() - userList[userId].last.time);
    info.push(`Ms between this/last msg: ${timeSpan}`);
    if (timeSpan <= 900) {
        info.push('Quick messages v1');
        inValid = true;
    }

    userList[userId] = newPacket(msg);

    console.log(`[Stats::UserXp] user ${msg.author.id} got: ${info}`, Constants.CONSOLE.INFO);

    return { inValid, info: info };
};

const updateMemberLevelRole = async (member, level) => {
    const rolePaket = config.modules.messageStats.roles.find(r => r.r === level);

    if (!rolePaket) return;

    const targetRoleId = rolePaket.roleId;
    const allRankRoleIds = config.modules.messageStats.roles.map(r => r.roleId);

    const rolesToRemove = allRankRoleIds
        .filter(rankRoleId => rankRoleId !== targetRoleId && DC.memberHasRoleId(member, rankRoleId));

    await Promise.all(rolesToRemove.map(roleId => DC.memberRemoveRoleId(member, roleId)));

    if (!DC.memberHasRoleId(member, targetRoleId)) {
        await DC.memberAddRoleId(member, targetRoleId);
    }
};

const channelRankUpdateMessage = async (client, user) => {
    const guild = await DC.guildById(config.server.id, client);
    const rankMember = await DC.memberById(await user.getId(), guild);
    if (!rankMember) return;

    const { level, neededXp } = await user.getRank();
    const position = await user.getXpGlobalPosition();

    await updateMemberLevelRole(rankMember, level).catch(err => {
        console.log(`[Stats::RankRole] Could not update level role for ${rankMember.id}: ${err?.message}`, Constants.CONSOLE.ERROR);
    });

    const xp = 0;

    const Lang = new LanguageHelper(client).createStandalonePack()
        .setPackCommandPath('rank-updates')
        .buildPack()

    await new Embed()
        .setColor(COLOR.INFO)
        .setPbThumbnail(rankMember)
        .addLangContext(Lang.embed('update-embed', {
            rankuserid: await user.getId(),
            level,
            neededXp,
            xp,
            progressbar: progressBar(xp, neededXp),
            position
        }))
        .responseToChannel(config.server.channels.rankupdates, client)
};

const calculateXp = (msg) => {
    const { maxLength, maxXp, xpPerChar } = config.modules.messageStats.settings;

    const adjustedLength = Math.min(msg.content.length, maxLength);

    let xp = Math.min(Math.floor(adjustedLength * xpPerChar), maxXp);

    if (xp == 0 && msg.content.length > 1) {
        xp = 1;
    }

    return xp;
};

const showXpEmojis = async (msg, xp) => {
    if (xp <= 0) return;

    console.log(`[Stats::DebugEmojis] show xp with emojis for ${msg.author.id}`, Constants.CONSOLE.GOOD);

    const emojiMap = Constants.DISCORD.EMOJIS.NUMBERS;

    const sequence = [...xp.toString()]
        .map(digit => emojiMap[digit])
        .filter(emoji => emoji !== undefined);

    await DC.reactAndAutoRemove(
        msg,
        sequence,
        config.modules.messageStats.debugEmojiInfoTime
    );
};

const handleMessage = async (msg, client) => {
    const mongoUser = await new MongoUser().userById(msg.author.id);

    const words = msg.content.split(" ").length;
    const chars = msg.content.length;

    if (checkIfValid(msg).inValid) {
        await mongoUser.updateMessageStats(1, words, chars);
        return;
    }

    const xp = calculateXp(msg);

    const userDoc = await mongoUser.addMessageActivity({ count: 1, words, chars, xp });
    if (!userDoc) return;

    console.log(`[Stats::UserXp] added ${xp} xp for ${msg.author.id}`, Constants.CONSOLE.GOOD);

    if (userDoc.flags?.[MongoUserConsts.FLAGS.EMOJI_INFO_FOR_MESSAGE_XP] === true) {
        await showXpEmojis(msg, xp);
    }

    const previousLevel = levelFromRawXp(userDoc.rawxp - xp).level;
    const newLevel = levelFromRawXp(userDoc.rawxp).level;

    if (newLevel !== previousLevel) {
        await channelRankUpdateMessage(client, mongoUser);
    }
};

const start = (client) => {
    client.on(Events.MessageCreate, async msg => {
        if (msg.author.bot == true) return;
        if (msg.author.system == true) return;

        try {
            await handleMessage(msg, client);
        } catch (err) {
            console.log(`[Stats::Message] Error handling message from ${msg.author.id}: ${err?.message}`, Constants.CONSOLE.ERROR);
        }
    });
};

module.exports = { start };