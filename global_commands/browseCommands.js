const { StringSelectMenuBuilder, SlashCommandBuilder } = require('discord.js');
const { AuthorDao } = require('../dao/authorDao');
const { CardDao } = require('../dao/cardDao');
const { PackDao } = require('../dao/packDao');
const { SetDao } = require('../dao/setDao');
const { Imbibe } = require('../utilities/cardHelper');
const { LogCommand, LogCollectionResult } = require('../utilities/logHelper');
const { CreateEmbed, SendContentAsEmbed, Authorized, UpdateInteractionWithLoading, BuildSelectionPrompt, PromptSelection } = require('../utilities/messageHelper');
const { DEFAULT_ART_TOGGLE } = require('../constants');
const { ReportError } = require('../utilities/errorHelper');

const SelectBox = async function(context, collectionEntities, type) {
    try {
        let selector = new StringSelectMenuBuilder()
            .setCustomId('selector')
            .setPlaceholder(`No ${type} selected...`);

        let prompt = BuildSelectionPrompt(collectionEntities.length);
        let items = collectionEntities.slice(0, 25);

        for (let collectionEntity of items) {
            let author = AuthorDao.AUTHORS.find(x => x.Id === collectionEntity.AuthorId);
            let description = `${collectionEntity.Type}${!collectionEntity.Official && author ? ` by ${author.Name}` : ''}`;

            selector.addOptions([{
                label: collectionEntity.Name,
                description: description,
                value: collectionEntity.Id
            }]);
        }

        await PromptSelection({
            context,
            prompt,
            selectMenu: selector,
            onInteract: async (i, collector, message) => {
                let collectionEntity = items.find(x => x.Id === i.values[0]);

                collector.stop('selection');
                await UpdateInteractionWithLoading(i);
                QueueCollectionResult(context, collectionEntity, type, message);
            }
        });
    }
    catch (e) {
        ReportError(context, e);
    }
}

const QueueCollectionResult = async function(context, collectionEntity, type, message = null) {
    try {
        LogCollectionResult(context, collectionEntity, type).catch(console.error);

        type = type.charAt(0).toUpperCase() + type.slice(1);
        let collection = await CardDao.RetrieveByCollection(collectionEntity, type);

        if (!collection || collection.cards.length === 0) {
            const noResults = 'No cards were found in the given collection...';
            if (message) {
                await message.edit({
                    allowedMentions: { repliedUser: false },
                    components: [],
                    embeds: [CreateEmbed(noResults)]
                });
            }
            else {
                await SendContentAsEmbed(context, noResults);
            }
            return;
        }

        let card = collection.cards[0];
        let currentArtStyle = 0;
        let currentFace = collection.faces.length > 0 ? 0 : -1;
        let currentElement = 0;

        Imbibe(context, card, currentArtStyle, currentFace, currentElement, collection, false, DEFAULT_ART_TOGGLE, message);
    }
    catch (e) {
        ReportError(context, e);
    }
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('browse')
        .setDescription('Browse all of the cards in a collection.')
        .addSubcommandGroup(subcommand =>
            subcommand
                .setName('official')
                .setDescription('Browse all of the cards in an official collection.')
                .addSubcommand(subsubcommand => 
                    subsubcommand
                        .setName('pack')
                        .setDescription('Browse all of the cards in an official pack.')
                        .addStringOption(option => option.setName('name').setDescription('The name of the pack being queried.').setRequired(true)))
                .addSubcommand(subsubcommand => 
                    subsubcommand
                        .setName('set')
                        .setDescription('Browse all of the cards in an official set.')
                        .addStringOption(option => option.setName('name').setDescription('The name of the set being queried.').setRequired(true))))
        .addSubcommandGroup(subcommand =>
            subcommand
                .setName('unofficial')
                .setDescription('Browse all of the cards in an unofficial collection.')
                .addSubcommand(subsubcommand => 
                    subsubcommand
                        .setName('pack')
                        .setDescription('Browse all of the cards in an unofficial pack.')
                        .addStringOption(option => option.setName('name').setDescription('The name of the pack being queried.').setRequired(true)))
                .addSubcommand(subsubcommand => 
                    subsubcommand
                        .setName('set')
                        .setDescription('Browse all of the cards in an unofficial set.')
                        .addStringOption(option => option.setName('name').setDescription('The name of the set being queried.').setRequired(true)))),
    async execute(context) {
        if (!Authorized(context)) return;
        
        try {
            let subCommand = context.options.getSubcommand();
            let subCommandGroup = context.options.getSubcommandGroup();
            let command = `/browse ${subCommandGroup} ${subCommand}`;

            let query = context.options.getString('name');

            LogCommand(context, command, query).catch(console.error);

            let official = subCommandGroup === 'official';
            
            let convertedQuery = query.normalize('NFD').replace(/[^a-z0-9 -]/gmi, '').toLowerCase();
            let queryTokens = convertedQuery.replace(/[-]/gmi, ' ').split(' ');
            let strippedQuery = convertedQuery.replace(/[^a-z0-9]/gmi, '');

            let collections = subCommand === 'pack' ? PackDao.PACKS : SetDao.SETS;

            let results = collections.filter(collection => {
                if (collection.Official != official) return false;

                let convertedCollectionName = collection.Name.normalize('NFD').replace(/[^a-z0-9 -]/gmi, '').toLowerCase();
                let collectionNameTokens = convertedCollectionName.replace(/[-]/gmi, ' ').split(' ');
                let strippedCollectionName = convertedCollectionName.replace(/[^a-z0-9]/gmi, '');

                if (convertedCollectionName === convertedQuery) return true;
                else {
                    if (queryTokens.every(x => collectionNameTokens.includes(x))) return true;
                    else {
                        if (strippedCollectionName.includes(strippedQuery)) return true;
                        else return false;
                    }
                }
            });
            
            if (!results || results.length === 0) SendContentAsEmbed(context, 'No results were found for the given query...');
            else if (results.length > 1) SelectBox(context, results, subCommand);
            else if (results.length === 1) QueueCollectionResult(context, results[0], subCommand);
        }
        catch (e) {
            ReportError(context, e);
        }
    }
}