const { ButtonBuilder, ButtonStyle, ActionRowBuilder } = require("discord.js");
const { Embed, COLOR, replacePlaceHolders } = require("../models/Embed");
const { LanguageHelper } = require("../interactions/language-helper");
const TempEntryDB = require('../mongo/TempEntryDB');
const DcButtons = require("../singleton/DcButtons");
const Constants = require("../../data/constants");
const DC = require("../singleton/DC");
const { guildById } = DC;
const config = require('../../config.json');
const { Events } = require('discord.js');

const MAX_TIMERS = 1000;
const MAX_TIMER_WINDOW_MS = 1000 * 60 * 60 * 24 * Constants.SETTINGS.PREREMINDER_EVENTS.MAX_TIMER_WINDOW_DAYS; // Only allow reminders within "Constants.SETTINGS.PREREMINDER_EVENTS.MAX_TIMER_WINDOW_DAYS" days

let eventTimers = [];
let listenerIsSetup = false;
let rebuildQueue = Promise.resolve();

const hasResponses = (data) => (data?.acceptedInvite?.length || 0)
    + (data?.acceptedInviteButComeLater?.length || 0)
    + (data?.unAcceptedInvite?.length || 0) > 0;

const attendanceDescription = (baseDescription, data, Lang) => {
    const mentions = (ids = []) => ids.length > 0 ? ids.map(id => `<@${id}>`).join(', ') : Lang.string('texts.none');

    const accepted = data.acceptedInvite || [];
    const later = data.acceptedInviteButComeLater || [];
    const declined = data.unAcceptedInvite || [];

    return [
        baseDescription,
        '',
        `**${Lang.string('texts.total-participants')}:** ${accepted.length + later.length + declined.length}`,
        `✅ **${Lang.string('texts.accepted')} (${accepted.length}):**`,
        mentions(accepted),
        '',
        `⏱️ **${Lang.string('texts.accepted-but-come-later')} (${later.length}):**`,
        mentions(later),
        '',
        `❌ **${Lang.string('texts.declined')} (${declined.length}):**`,
        mentions(declined)
    ].join('\n');
};

const eventEntry = (eventId) => new TempEntryDB().setIdentifiers('eventPreReminderInviteButtons', eventId);

const fetchUpcomingEvents = async (guild) => {
    return await guild.scheduledEvents.fetch();
};

const runEventInfo = async (channelId, title, eventInfo, client, eventConfig, eventId, timer, timeInMinutes) => {
    console.log(`[Prereminder::Events] Time remaining ${timeInMinutes} min for "${title}"`, Constants.CONSOLE.INFO);

    const startTime = DC.timestamp(eventInfo.startTimestamp, Constants.DC_ENUMS.TIMESTAMP.FULL);
    const startRelative = DC.timestamp(eventInfo.startTimestamp, Constants.DC_ENUMS.TIMESTAMP.RELATIVE);

    const placeholders = { title, minutesRemaining: timeInMinutes, startTime, startRelative, eventUrl: eventInfo.url };

    const descriptionArray = (eventConfig.embed.descriptions[timeInMinutes] ?? eventConfig.embed.descriptions.default);
    const descriptionString = descriptionArray.at(Math.floor(Math.random() * descriptionArray.length));

    const embedTitle = replacePlaceHolders(eventConfig.embed.title, placeholders);
    const embedDescription = `${replacePlaceHolders(descriptionString, placeholders)}\n\n${Constants.DISCORD.EMOJIS.CLOCK} ${startTime} (${startRelative})`;

    let shownDescription = embedDescription;
    if (eventConfig.invitationAcceptButtons) {
        const existing = (await eventEntry(eventId).restore()).getData();
        if (hasResponses(existing)) {
            const Lang = new LanguageHelper(client).createStandalonePack()
                .setPackCommandPath('event-prereminder')
                .buildPack();
            shownDescription = attendanceDescription(embedDescription, existing, Lang);
        }
    }

    const embedMessage = new Embed()
        .setTitle(embedTitle)
        .setURL(eventInfo.url)
        .setDescription(shownDescription)
        .setColor(COLOR.INFO);

    if (eventConfig.embed.mention) {
        embedMessage.setContent(`<@&${config.server.roles[eventConfig.embed.mention]}>`);
    }

    if (eventConfig.invitationAcceptButtons) {
        const acceptInvite = new ButtonBuilder()
            .setCustomId(DcButtons.createString('eventPreReminderInviteButton', { acceptInvite: "0" }))
            .setLabel(eventConfig.invitationAcceptButtons.acceptText)
            .setStyle(ButtonStyle.Success);

        const acceptInviteButComeLater = new ButtonBuilder()
            .setCustomId(DcButtons.createString('eventPreReminderInviteButton', { acceptInvite: "1" }))
            .setLabel(eventConfig.invitationAcceptButtons.acceptButComeLaterText)
            .setStyle(ButtonStyle.Primary);

        const unAcceptInvite = new ButtonBuilder()
            .setCustomId(DcButtons.createString('eventPreReminderInviteButton', { acceptInvite: "2" }))
            .setLabel(eventConfig.invitationAcceptButtons.unAcceptText)
            .setStyle(ButtonStyle.Danger);

        embedMessage.setComponents([
            new ActionRowBuilder().addComponents(acceptInvite, acceptInviteButComeLater, unAcceptInvite)
        ])
    }

    eventTimers = eventTimers.filter(t => t.timer !== timer);

    const messageId = (await embedMessage.responseToChannel(channelId, client)).id;

    if (!eventConfig.invitationAcceptButtons) return;

    const tempEntry = await eventEntry(eventId).restore();

    let tempEntryForEvent = tempEntry.getData();

    if (!tempEntryForEvent.messages) {
        tempEntryForEvent.messages = [];
        tempEntryForEvent.messageContents = {};
        tempEntryForEvent.acceptedInvite = [];
        tempEntryForEvent.acceptedInviteButComeLater = [];
        tempEntryForEvent.unAcceptedInvite = [];
        tempEntryForEvent.eventTitle = title;
    }

    tempEntryForEvent.messageContents[messageId] = {
        title: embedTitle,
        description: embedDescription,
        url: eventInfo.url
    }

    tempEntryForEvent.messages.push(messageId);

    console.log(`[Prereminder::Events] Event "${title}" contains inviteButtons, current added messages are ${tempEntryForEvent.messages.length}`, Constants.CONSOLE.INFO);

    tempEntry.setData(tempEntryForEvent)
        .setValidTimeInDays(1)
        .save();
};

const setupTimers = (channelId, title, eventInfo, client, eventConfig, eventId) => {
    const time = eventInfo.startTimestamp - Date.now();

    eventConfig.reminderBeforeInMinutes.forEach(timeInMinutes => {
        const timeNew = time - (timeInMinutes * 1000 * 60);

        if (timeNew > 0 && timeNew < MAX_TIMER_WINDOW_MS) {
            if (eventTimers.length >= MAX_TIMERS) {
                console.log(`[Prereminder::Events] Too many active timers (${eventTimers.length}), skipping timer for "${title}" at ${timeInMinutes} minutes`);
                return;
            }

            const timer = setTimeout(() => {
                runEventInfo(channelId, title, eventInfo, client, eventConfig, eventId, timer, timeInMinutes).catch(err => {
                    console.log(`[Prereminder::Events] Reminder ${timeInMinutes} min before "${title}" failed: ${err?.message}`, Constants.CONSOLE.ERROR);
                });
            }, timeNew);

            eventTimers.push({ timer, title });

        } else {
            console.log(`[Prereminder::Events] "${title}" invalid timeout: ${timeNew} ${timeNew > MAX_TIMER_WINDOW_MS ? `not within ${Constants.SETTINGS.PREREMINDER_EVENTS.MAX_TIMER_WINDOW_DAYS} days` : ''}${timeNew < 0 ? 'timer is already in the past' : ''}, on call ${timeInMinutes} min before event`, Constants.CONSOLE.ERROR);
        }
    });
};

const deleteAllRunningTimers = () => {
    for (const { timer } of eventTimers) {
        clearTimeout(timer);
    }

    eventTimers = [];
    console.log(`[Prereminder::Events] Cleared all existing timers`, Constants.CONSOLE.INFO);
};

const buildNewTimer = (client, event) => {
    const nextDateUnix = event.scheduledStartTimestamp;

    const dateInHumanFormat = new Date(nextDateUnix).toLocaleString();
    console.log(`[Prereminder::Events] "${event.name}" next occurrence (Readable): ${dateInHumanFormat}`, Constants.CONSOLE.INFO);

    const eventConfig = config.modules.eventPreReminder.find(cfg => cfg.title === event.name);

    if (!eventConfig) {
        console.log(`[Prereminder::Events] No config found for "${event.name}", skipping...`, Constants.CONSOLE.INFO);
        return;
    }

    const eventMessageChannelId = config.server.channels[eventConfig.channelName];

    console.log(`[Prereminder::Events] Config found for "${event.name}"`, Constants.CONSOLE.GOOD);
    setupTimers(eventMessageChannelId, event.name, { startTimestamp: nextDateUnix, url: event.url }, client, eventConfig, event.id);
}

const reBuildTimer = async (client, guild) => {
    const events = await fetchUpcomingEvents(guild);

    deleteAllRunningTimers();

    for (const event of events.values()) {
        buildNewTimer(client, event);
    }
};

const timerUpdate = (client, guild) => {
    rebuildQueue = rebuildQueue
        .then(() => {
            console.log(`[Prereminder::Events] Timer update, rebuilding all timers...`, Constants.CONSOLE.INFO);
            return reBuildTimer(client, guild);
        })
        .catch(err => {
            console.log(`[Prereminder::Events] Rebuilding timers failed, keeping the current ones: ${err?.message}`, Constants.CONSOLE.ERROR);
        });

    return rebuildQueue;
};

const setupEventListener = (client, guild) => {
    if (listenerIsSetup) return;
    listenerIsSetup = true;

    client.on(Events.GuildScheduledEventUpdate, () => {
        console.log(`[Prereminder::Events] Event updated, rebuilding timers...`, Constants.CONSOLE.INFO);
        timerUpdate(client, guild);
    });

    client.on(Events.GuildScheduledEventDelete, () => {
        console.log(`[Prereminder::Events] Event deleted, rebuilding timers...`, Constants.CONSOLE.INFO);
        timerUpdate(client, guild);
    });

    client.on(Events.GuildScheduledEventCreate, () => {
        console.log(`[Prereminder::Events] Event created, rebuilding timers...`, Constants.CONSOLE.INFO);
        timerUpdate(client, guild);
    });
};

const setupEventMessages = async (client) => {
    const guild = await guildById(config.server.id, client);

    await timerUpdate(client, guild);
    setupEventListener(client, guild);

    setInterval(() => {
        timerUpdate(client, guild);
    }, Constants.SETTINGS.PREREMINDER_EVENTS.REBUILD_INTERVAL_HOURS * 60 * Constants.TIME_MULTIPLIER_MS.MINUTE);
};

module.exports = { setupEventMessages, attendanceDescription };