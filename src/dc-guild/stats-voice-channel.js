const { Events, ChannelType } = require('discord.js');
const { MongoUser } = require('../mongo/MongoUser');
const Constants = require('../../data/constants');
const config = require('../../config.json');
const DC = require('../singleton/DC');

let voiceChatUser = {};

const validateActiveStatus = (member) => {
    const s = member?.voice;
    const channel = s?.channel;
    if (!channel) return false;

    if (s.selfDeaf || s.selfMute) return false;

    const unmutedMembers = channel.members.filter(m => !m.voice.selfMute && !m.user.bot);
    return unmutedMembers.size >= 2;
};

const snapshotState = (member) => ({
    active: validateActiveStatus(member),
    mute: !!member?.voice?.selfMute,
    deaf: !!member?.voice?.selfDeaf,
    streaming: !!member?.voice?.streaming
});

const startSession = (guild, userId, countJoin) => {
    voiceChatUser[userId] = {
        since: Date.now(),
        join: countJoin,
        switchs: 0,
        state: snapshotState(guild.members.cache.get(userId))
    };
};

const flushUser = async (guild, userId, { endSession = false } = {}) => {
    const session = voiceChatUser[userId];
    if (!session) return;

    const seconds = Math.floor((Date.now() - session.since) / Constants.TIME_MULTIPLIER_MS.SECONDS);
    const { state } = session;
    const joins = session.join ? 1 : 0;
    const switches = session.switchs;

    if (endSession) {
        delete voiceChatUser[userId];
    } else {
        session.since += seconds * Constants.TIME_MULTIPLIER_MS.SECONDS;
        session.join = false;
        session.switchs = 0;
        session.state = snapshotState(guild.members.cache.get(userId));
    }

    if (seconds <= 0 && joins === 0 && switches === 0) return;

    try {
        const user = await new MongoUser().userById(userId);

        await user.updateVoiceStats({
            activeTime: state.active ? seconds : 0,
            _totalCalculated: seconds,
            joins,
            switches,
            muteTime: state.mute ? seconds : 0,
            deafTime: state.deaf ? seconds : 0,
            streamingTime: state.streaming ? seconds : 0
        });
    } catch (err) {
        console.log(`[VoiceStats::Save] Could not save voice stats for ${userId}: ${err?.message}`, Constants.CONSOLE.ERROR);
    }
};

const flushChannelMembers = async (guild, channel, excludeUserId) => {
    if (!channel) return;

    const userIds = [...channel.members.keys()].filter(id => id !== excludeUserId && voiceChatUser[id]);
    await Promise.all(userIds.map(id => flushUser(guild, id)));
};

const updateAllUsers = async (guild) => {
    for (const userId of Object.keys(voiceChatUser)) {
        await flushUser(guild, userId);
    }
};

const handleVoiceStateUpdate = async (oldState, newState) => {
    const guild = newState.guild;
    const { state, userId, oldChannel, newChannel } = DC.checkVoiceStateChange(oldState, newState);

    switch (state) {
        case Constants.DC_ENUMS.VOICE.CHANNEL_JOIN:
            await flushUser(guild, userId, { endSession: true });
            await flushChannelMembers(guild, newChannel, userId);
            startSession(guild, userId, true);
            break;

        case Constants.DC_ENUMS.VOICE.CHANNEL_LEAVE:
            await flushUser(guild, userId, { endSession: true });
            await flushChannelMembers(guild, oldChannel, userId);
            break;

        case Constants.DC_ENUMS.VOICE.CHANNEL_SWITCH:
            if (voiceChatUser[userId]) {
                voiceChatUser[userId].switchs++;
                await flushUser(guild, userId);
            } else {
                startSession(guild, userId, false);
                voiceChatUser[userId].switchs++;
            }
            await flushChannelMembers(guild, oldChannel, userId);
            await flushChannelMembers(guild, newChannel, userId);
            break;

        case Constants.DC_ENUMS.VOICE.MUTE_ON:
        case Constants.DC_ENUMS.VOICE.MUTE_OFF:
        case Constants.DC_ENUMS.VOICE.DEAF_ON:
        case Constants.DC_ENUMS.VOICE.DEAF_OFF:
        case Constants.DC_ENUMS.VOICE.STREAM_ON:
        case Constants.DC_ENUMS.VOICE.STREAM_OFF:
            if (voiceChatUser[userId]) {
                await flushUser(guild, userId);
            } else {
                startSession(guild, userId, false);
            }
            await flushChannelMembers(guild, newChannel, userId);
            break;

        default:
            break;
    }
};

const start = async (client) => {
    const guild = await DC.guildById(config.server.id, client);
    if (!guild) return;

    const allChannels = await DC.channelsByGuild(guild);

    allChannels.forEach(channel => {
        if (channel.type === ChannelType.GuildVoice || channel.type === ChannelType.GuildStageVoice) {
            channel.members.forEach(member => {
                if (!voiceChatUser[member.id]) {
                    console.log(`[VoiceStats::Tracking] Pre-booting tracker for: ${member.user.tag}`, Constants.CONSOLE.FOUND);
                    startSession(guild, member.id, false);
                }
            });
        }
    });

    client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
        try {
            await handleVoiceStateUpdate(oldState, newState);
        } catch (err) {
            console.log(`[VoiceStats::Update] Error handling voice state update: ${err?.message}`, Constants.CONSOLE.ERROR);
        }
    });

    setInterval(() => {
        updateAllUsers(guild).catch(err => {
            console.log(`[VoiceStats::Interval] Error saving voice stats: ${err?.message}`, Constants.CONSOLE.ERROR);
        });
    }, Constants.SETTINGS.VOICE_STATS.UPDATE_INTERVAL);
};

module.exports = { start };
