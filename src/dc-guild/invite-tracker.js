const { MongoUser, MongoUserConsts } = require('../mongo/MongoUser');
const Constants = require('../../data/constants');
const config = require('./../../config.json');
const { Collection, Events } = require('discord.js');
const DC = require('../singleton/DC');

const giftConfig = config.modules.invites.actions.gift;

// How long a deleted invite is remembered, so a join that used up a max-uses
// invite (Discord deletes it, often before guildMemberAdd arrives) can still be credited.
const RECENTLY_DELETED_TTL_MS = 30_000;

/** guildId => Collection<code, { uses, maxUses, inviterId }> */
const inviteCache = new Collection();
/** guildId => Collection<code, { uses, maxUses, inviterId, deletedAt }> */
const recentlyDeleted = new Collection();
/** guildId => Promise (serializes join handling per guild) */
const guildQueues = new Map();

const toCacheEntry = (invite) => ({
    uses: invite.uses ?? 0,
    maxUses: invite.maxUses ?? 0,
    inviterId: invite.inviterId ?? invite.inviter?.id ?? null
});

const buildCache = (invites) => new Collection(invites.map(i => [i.code, toCacheEntry(i)]));

const cacheGuildInvites = async (guild) => {
    const invites = await guild.invites.fetch();
    const cache = buildCache(invites);
    inviteCache.set(guild.id, cache);
    return cache;
};

const pruneRecentlyDeleted = (guildId) => {
    const deleted = recentlyDeleted.get(guildId);
    if (!deleted) return;

    const now = Date.now();
    deleted.sweep(entry => now - entry.deletedAt > RECENTLY_DELETED_TTL_MS);
};

const findUsedInvite = (guildId, oldInvites, newInvites) => {
    const increased = newInvites.find(i => i.uses > (oldInvites.get(i.code)?.uses ?? 0));
    if (increased) return { code: increased.code, inviterId: increased.inviterId ?? increased.inviter?.id ?? null };

    const candidates = [];

    for (const [code, entry] of oldInvites) {
        if (!newInvites.has(code)) candidates.push({ code, ...entry });
    }

    pruneRecentlyDeleted(guildId);
    const deleted = recentlyDeleted.get(guildId);
    if (deleted) {
        for (const [code, entry] of deleted) candidates.push({ code, ...entry });
    }

    const usedUp = candidates.find(c => c.maxUses > 0 && c.uses + 1 >= c.maxUses);
    if (usedUp) {
        deleted?.delete(usedUp.code);
        return { code: usedUp.code, inviterId: usedUp.inviterId };
    }

    return null;
};

const checkForInvitesGift = async (inviterMongoUser, inviterId, client) => {
    const userDoc = await inviterMongoUser.getJson();

    const realInvites = userDoc?.stats?.invites?.real ?? 0;
    if (realInvites < giftConfig.realInvites) return;

    if (userDoc?.flags?.[MongoUserConsts.FLAGS.INVITE_GIFT_RECEIVED] === true) return;

    const member = await DC.codeZeroMemberById(inviterId, client);
    if (!member) {
        console.log(`[InviteTracker::InviteCheck] Inviter ${inviterId} is not on the server, gift skipped.`, Constants.CONSOLE.INFO);
        return;
    }

    await DC.memberAddRoleId(member, giftConfig.roleId);
    await inviterMongoUser.setFlag(MongoUserConsts.FLAGS.INVITE_GIFT_RECEIVED, true);

    console.log(`[InviteTracker::InviteCheck] Member ${inviterId} was gifted "INVITE_GIFT".`, Constants.CONSOLE.GOOD);
};

const saveUserIfValidInvite = async (inviterId, invitedId, client) => {
    try {
        const inviterMongoUser = await new MongoUser().userById(inviterId);

        const existingInviterDoc = await inviterMongoUser.findOriginalInviter(invitedId);

        if (existingInviterDoc) {
            await inviterMongoUser.updateInvitesBy(MongoUserConsts.INVITES.TYPES.TOTAL, 1);
            console.log(`[InviteTracker::Join] Member ${invitedId} rejoined. Already credited to ${existingInviterDoc.id}. Updated total count only.`, Constants.CONSOLE.INFO);
        } else {
            console.log(`[InviteTracker::JoinCredits] Crediting ${inviterId} for inviting ${invitedId}.`, Constants.CONSOLE.INFO);

            await inviterMongoUser.updateInvitesBy(MongoUserConsts.INVITES.TYPES.TOTAL, 1);
            await inviterMongoUser.updateInvitesBy(MongoUserConsts.INVITES.TYPES.REAL, 1);
            await inviterMongoUser.addInvitedMember(invitedId);
        }

        await checkForInvitesGift(inviterMongoUser, inviterId, client);
    } catch (err) {
        console.log(`[InviteTracker::ErrorInfo] Error in saveUserIfValidInvite for inviter ${inviterId}: ${err?.message}`, Constants.CONSOLE.ERROR);
    }
};

const handleMemberAdd = async (member, client) => {
    const { guild } = member;

    if (member.user.bot) return;

    try {
        const oldInvites = inviteCache.get(guild.id);
        const newInvitesRaw = await guild.invites.fetch();
        inviteCache.set(guild.id, buildCache(newInvitesRaw));

        if (!oldInvites) {
            console.log(`[InviteTracker::MemberAdd] ${member.user.tag} joined, but no invite baseline existed for guild ${guild.id}. Cache built now.`, Constants.CONSOLE.ERROR);
            return;
        }

        const usedInvite = findUsedInvite(guild.id, oldInvites, newInvitesRaw);

        if (!usedInvite) {
            console.log(`[InviteTracker::MemberAdd] ${member.user.tag} joined, but no invite match found (Vanity URL or OAuth2 likely).`, Constants.CONSOLE.ERROR);
            return;
        }

        if (!usedInvite.inviterId) {
            console.log(`[InviteTracker::MemberAdd] ${member.user.tag} joined using code ${usedInvite.code}, but the invite has no inviter (widget/system invite).`, Constants.CONSOLE.INFO);
            return;
        }

        if (usedInvite.inviterId === client.user.id) {
            console.log(`[InviteTracker::MemberAdd] ${member.user.tag} joined using bot invite ${usedInvite.code}, not credited.`, Constants.CONSOLE.INFO);
            return;
        }

        console.log(`[InviteTracker::MemberAdd] ${member.user.tag} joined using code ${usedInvite.code} from ${usedInvite.inviterId}`, Constants.CONSOLE.WORKING);

        await saveUserIfValidInvite(usedInvite.inviterId, member.id, client);
    } catch (err) {
        console.log(`[InviteTracker::MemberAdd] ${member.user.tag} Error handling guildMemberAdd invite tracking: ${err?.message}`, Constants.CONSOLE.ERROR);
    }
};

const enqueueForGuild = (guildId, task) => {
    const previous = guildQueues.get(guildId) ?? Promise.resolve();
    const next = previous.then(task, task);
    guildQueues.set(guildId, next);

    next.finally(() => {
        if (guildQueues.get(guildId) === next) guildQueues.delete(guildId);
    });

    return next;
};

const start = async (client) => {
    console.log(`[InviteTracker::StartInfo] Starting...`, Constants.CONSOLE.GOOD);

    for (const [guildId, guild] of client.guilds.cache) {
        try {
            const cache = await cacheGuildInvites(guild);
            console.log(`[InviteTracker::StartInfo] Cached ${cache.size} invites for guild ${guildId}.`, Constants.CONSOLE.GOOD);
        } catch (err) {
            console.log(`[InviteTracker::ErrorInfo] Could not cache invites for guild ${guildId} (missing Manage Server permission?): ${err?.message}`, Constants.CONSOLE.ERROR);
        }
    }

    client.on(Events.GuildMemberAdd, (member) => {
        enqueueForGuild(member.guild.id, () => handleMemberAdd(member, client));
    });

    client.on(Events.InviteCreate, (invite) => {
        if (!invite.guild) return;

        let guildInvites = inviteCache.get(invite.guild.id);
        if (!guildInvites) {
            guildInvites = new Collection();
            inviteCache.set(invite.guild.id, guildInvites);
        }

        guildInvites.set(invite.code, toCacheEntry(invite));
    });

    client.on(Events.InviteDelete, (invite) => {
        if (!invite.guild) return;

        const guildInvites = inviteCache.get(invite.guild.id);
        const entry = guildInvites?.get(invite.code);
        if (!entry) return;

        guildInvites.delete(invite.code);

        if (!recentlyDeleted.has(invite.guild.id)) recentlyDeleted.set(invite.guild.id, new Collection());
        recentlyDeleted.get(invite.guild.id).set(invite.code, { ...entry, deletedAt: Date.now() });
        pruneRecentlyDeleted(invite.guild.id);
    });
};

module.exports = { start };
