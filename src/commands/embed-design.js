const { SlashCommandBuilder } = require('@discordjs/builders');
const { PermissionFlagsBits } = require('discord.js');
const { Embed, COLOR } = require('./../models/Embed');
const DC = require('./../singleton/DC');

const data = new SlashCommandBuilder()
  .setName('embed-design')
  .setDescription('Command for tests.')
  .setDescriptionLocalizations({
    de: 'Befehl zum testen.',
  })
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)

const execute = async (dcInteraction) => {
  const { interaction } = dcInteraction;

  await DC.defer(interaction);

  await new Embed()
    .setTitle('TEST')
    .setDescription('TEST')
    .setColor(COLOR.INFO)
    .interactionResponse(interaction);
};

const executeComponent = async (dcInteraction) => {
  const { interaction } = dcInteraction;
  await DC.defer(interaction);
};

module.exports = { execute, executeComponent, data };
