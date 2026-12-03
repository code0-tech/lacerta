const { refresh } = require('../dc-guild/github-status');
const { Embed, COLOR } = require('./../models/Embed');
const Constants = require('../../data/constants');
const DC = require('./../singleton/DC');

const RESULT_COLORS = {
    updated: COLOR.SUCCESS,
    cooldown: COLOR.WARNING,
    busy: COLOR.IN_PROGRESS,
    failed: COLOR.DANGER
};

const executeComponent = async (dcInteraction) => {
    const { interaction, client, Lang } = dcInteraction;

    await DC.defer(interaction);

    const { result, retryAt } = await refresh(client);

    await new Embed()
        .setColor(RESULT_COLORS[result])
        .addLangContext(Lang.embed(result === 'updated' ? 'refreshed' : result, {
            retryAt: retryAt ? Math.ceil(retryAt / 1000) : ''
        }))
        .interactionResponse(interaction);
};

const componentIds = [Constants.GIT.STATUS.REFRESH_BUTTON.ID];

module.exports = { executeComponent, componentIds };
