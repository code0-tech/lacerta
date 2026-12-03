const Constants = require('./../../data/constants');
const { Mongo, ENUMS } = require('../models/Mongo');

const removeDuplicateUsers = async (MongoDb) => {
    const duplicates = await MongoDb.aggregate(ENUMS.DCB.USERS, [
        { $group: { _id: '$id', count: { $sum: 1 } } },
        { $match: { count: { $gt: 1 } } }
    ]);

    for (const duplicate of duplicates) {
        console.log(`[MongoDb::Check] found duplicates for ${duplicate._id}, count: ${duplicate.count}`, Constants.CONSOLE.FOUND);

        const packets = await MongoDb.find(ENUMS.DCB.USERS, { id: duplicate._id });
        const keep = packets.reduce((best, packet) => ((packet.rawxp ?? 0) > (best.rawxp ?? 0) ? packet : best), packets[0]);

        for (const packet of packets) {
            if (packet._id.equals(keep._id)) continue;

            await MongoDb.deleteOne(ENUMS.DCB.USERS, { _id: packet._id });
            console.log(`[MongoDb::Check] removed ${packet._id} with Dc id: ${packet.id}`, Constants.CONSOLE.FOUND);
        }
    }
};

const INDEXES = [
    { where: ENUMS.DCB.USERS, spec: { id: 1 }, options: { unique: true } },
    { where: ENUMS.DCB.USERS, spec: { rawxp: -1 } },
    { where: ENUMS.DCB.USERS, spec: { 'stats.messages.count': -1 } },
    { where: ENUMS.DCB.USERS, spec: { 'stats.voice.activeTime': -1 } },
    { where: ENUMS.DCB.USERS, spec: { 'stats.invites.real': -1 } },
    { where: ENUMS.DCB.USERS, spec: { 'stats.invites.usersInvited.id': 1 } },
    { where: ENUMS.DCB.CHANNELS, spec: { channelId: 1, type: 1 } },
    { where: ENUMS.DCB.GITHUB_COMMITS, spec: { time: 1 } },
    { where: ENUMS.DCB.AUTO_SLOWMO_CHANNELS, spec: { channelId: 1 } },
    { where: ENUMS.DCB.LOGS, spec: { run_id: 1 } },
    { where: ENUMS.DCB.TEMP, spec: { identifier: 1, identifierAddition: 1 } },
    { where: ENUMS.DCB.TEMP, spec: { validUntil: 1 }, options: { expireAfterSeconds: 0 } }
];

const ensureIndexes = async (MongoDb) => {
    for (const { where, spec, options = {} } of INDEXES) {
        try {
            await MongoDb.createIndex(where, spec, options);
        } catch (err) {
            console.log(`[MongoDb::Indexes] Could not create index ${JSON.stringify(spec)} @${where.db}.${where.t}: ${err?.message}`, Constants.CONSOLE.ERROR);
        }
    }

    console.log(`[MongoDb::Indexes] Indexes checked`, Constants.CONSOLE.GOOD);
};

const run = async () => {
    const MongoDb = new Mongo();

    try {
        await removeDuplicateUsers(MongoDb);
    } catch (err) {
        console.log(`[MongoDb::Check] Duplicate check failed: ${err?.message}`, Constants.CONSOLE.ERROR);
    }

    await ensureIndexes(MongoDb);
};

module.exports = { run };
