const { SlashCommandBuilder, inlineCode } = require('discord.js');
const { CardDao } = require('../dao/cardDao');
const { PackDao } = require('../dao/packDao');
const { SetDao } = require('../dao/setDao');
const { ResourceConverter, IsCampaignCard, QueueCardResult, SelectCardBox } = require('../utilities/cardHelper');
const { LogCommand } = require('../utilities/logHelper');
const { SendContentAsEmbed, Authorized } = require('../utilities/messageHelper');
const { ConfigurationDao } = require('../dao/configurationDao');
const { ReportError } = require('../utilities/errorHelper');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('card')
        .setDescription('Query cards.')
        .addStringOption(option =>
            option
                .setName('origin')
                .setDescription('The origin of the card.')
                .setRequired(true)
                .addChoices(
                    { name: 'official', value: 'official' },
                    { name: 'unofficial', value: 'unofficial' },
                    { name: 'all', value: 'all' }
                ))
        .addMentionableOption(option =>
            option
                .setName('author')
                .setDescription('Query unofficial cards by their author.')
                .setRequired(false))
        .addStringOption(option =>
            option
                .setName('classification')
                .setDescription('Query cards by their aspect or other classification.')
                .setRequired(false)
                .addChoices(
                    { name: '\'pool', value: '\'pool' },
                    { name: 'aggression', value: 'aggression' },
                    { name: 'aspect', value: 'aspect' },
                    { name: 'basic', value: 'basic' },
                    { name: 'determination', value: 'determination' },
                    { name: 'encounter', value: 'encounter' },
                    { name: 'hero', value: 'hero' },
                    { name: 'justice', value: 'justice' },
                    { name: 'leadership', value: 'leadership' },
                    { name: 'player', value: 'player' },
                    { name: 'protection', value: 'protection' }
                ))
        .addStringOption(option =>
            option
                .setName('cost')
                .setDescription('Query cards by their cost.')
                .setRequired(false))
        .addBooleanOption(option =>
            option
                .setName('excludecampaign')
                .setDescription('Whether to filter out campaign cards from query results. Defaults to `false`.')
                .setRequired(false))
        .addStringOption(option =>
            option
                .setName('name')
                .setDescription('Query cards by their title and subtitle.')
                .setRequired(false))
        .addStringOption(option =>
            option
                .setName('pack')
                .setDescription('Query cards by their pack.')
                .setRequired(false))
        .addStringOption(option =>
            option
                .setName('resource')
                .setDescription('Query cards by their printed resource.')
                .setRequired(false)
                .addChoices(
                    { name: 'energy', value: 'energy' },
                    { name: 'mental', value: 'mental' },
                    { name: 'physical', value: 'physical' },
                    { name: 'wild', value: 'wild' },
                    { name: 'none', value: 'none' }
                ))
        .addStringOption(option =>
            option
                .setName('set')
                .setDescription('Query cards by their set.')
                .setRequired(false))
        .addStringOption(option =>
            option
                .setName('text')
                .setDescription('Query cards by the text in their textbox.')
                .setRequired(false))
        .addStringOption(option =>
            option
                .setName('traits')
                .setDescription('Query cards by their traits.')
                .setRequired(false))
        .addStringOption(option =>
            option
                .setName('type')
                .setDescription('Query cards by their type.')
                .setRequired(false)
                .addChoices(
                    { name: 'ally', value: 'ally' },
                    { name: 'alter-ego', value: 'alter-ego' },
                    { name: 'attachment', value: 'attachment' },
                    { name: 'environment', value: 'environment' },
                    { name: 'event', value: 'event' },
                    { name: 'hero', value: 'hero' },
                    { name: 'leader', value: 'leader' },
                    { name: 'main scheme', value: 'main scheme' },
                    { name: 'minion', value: 'minion' },
                    { name: 'obligation', value: 'obligation' },
                    { name: 'player side scheme', value: 'player side scheme' },
                    { name: 'resource', value: 'resource' },
                    { name: 'side scheme', value: 'side scheme' },
                    { name: 'support', value: 'support' },
                    { name: 'treachery', value: 'treachery' },
                    { name: 'upgrade', value: 'upgrade' },
                    { name: 'villain', value: 'villain' },
                )),
    async execute(context) {
        if (!Authorized(context)) return;

        try {
            let command = `/card`;
            let origin = context.options.getString('origin');
            
            let authorOption = context.options.getMentionable('author');
            let author = authorOption ? authorOption.id : null;
            
            let classificationOption = context.options.getString('classification');
            let classification = classificationOption ? classificationOption.toLowerCase() : null;
            
            let cost = context.options.getString('cost');

            let excludeCampaignOption = context.options.getBoolean('excludecampaign');
            let excludeCampaign = excludeCampaignOption ?? false;
            
            let nameOption = context.options.getString('name');
            let name = nameOption ? nameOption.toLowerCase() : null;
            
            let packOption = context.options.getString('pack');
            let packIds = packOption ? PackDao.RetrieveByNameLocally(packOption, origin).map(x => x.Id) : null;
            
            let resourceOption = context.options.getString('resource');
            let resource = resourceOption ? ResourceConverter[resourceOption.toLowerCase()] : null;
            
            let setOption = context.options.getString('set');
            let setIds = setOption ? SetDao.RetrieveByNameLocally(setOption, origin).map(x => x.Id) : null;
            
            let textOption = context.options.getString('text');
            let text = textOption ? textOption.toLowerCase() : null;

            let traitsOption = context.options.getString('traits');
            let traits = traitsOption ? traitsOption.split(',').map(x => x.toLowerCase().replace(/[^a-z0-9]/gmi, '')) : null;
            
            let typeOption = context.options.getString('type');
            let type = typeOption ? typeOption.toLowerCase() : null;

            if (origin !== 'official' && context.guildId) {
                let restrictions = ConfigurationDao.CONFIGURATION.UnofficialRestrictions[context.guildId];

                if (restrictions && !restrictions.includes(context.channelId)) {
                    SendContentAsEmbed(context, `Unofficial content queries are restricted to the following channel${restrictions.length > 1 ? 's' : ''}:${restrictions.map(x => `\n<#${x}>`).join('')}`, null, true);
                    return;
                }
            }
            
            if (!classification && !author && !cost && !name && !packIds && !resource && !setIds && !text && !traits && !type) {
                SendContentAsEmbed(context, 'You must specify at least one search criteria...', null, true);
                return;
            }

            LogCommand(context, command, null).catch(console.error);

            let results = [];

            if ((packOption && packIds.length === 0) || (setOption && setIds.length === 0)) {
                results = [];
            }
            else {
                if (name) {
                    if (!name.match(/([a-z0-9])/gi)) {
                        SendContentAsEmbed(context, `${inlineCode(name)} is not a valid query...`);
                        return;
                    }
    
                    results = await CardDao.RetrieveByName(name, origin);
    
                    if (results) {
                        if (author) results = results.filter(card => card.AuthorId === author);
                        if (classification) {
                            if (classification === 'aspect') {
                                results = results.filter(card => card.Classification.toLowerCase() !== 'encounter' && card.Classification.toLowerCase() !== 'hero');
                            }
                            else if (classification === 'player') {
                                results = results.filter(card => card.Classification.toLowerCase() !== 'encounter');
                            }
                            else {
                                results = results.filter(card => card.Classification.toLowerCase() === classification);
                            }
                        }
                        if (cost) results = results.filter(card => card.Cost && card.Cost.toLowerCase() === cost);
                        if (excludeCampaign) results = results.filter(card => !IsCampaignCard(card));
                        if (packIds) {
                            results = results.filter(card => card.Printings.some(printing => packIds.includes(printing.PackId)));
                        }
                        if (resource) {
                            if (resource === 'none') {
                                results = results.filter(card => !card.Resource);
                            }
                            else {
                                results = results.filter(card => card.Resource && card.Resource.toLowerCase().includes(ResourceConverter[resource]));
                            }
                        }
                        if (setIds) {
                            results = results.filter(card => card.Printings.some(printing => setIds.includes(printing.SetId)));
                        }
                        if (text) results = results.filter(card => (card.Rules && card.Rules.toLowerCase().includes(text)) || (card.Special && card.Special.toLowerCase().includes(text)));
                        if (traits) results = results.filter(card => card.Traits && traits.every(element => card.Traits.find(trait => trait.toLowerCase() === element.trim())));
                        if (type) results = results.filter(card => card.Type.toLowerCase() === type);
                    }
                }
                else {
                    results = await CardDao.RetrieveWithFilters(origin, author, null, classification, cost, excludeCampaign, null, packIds, resource, setIds, text, traits, type);
                }
            }
            
            if (!results || results.length === 0) SendContentAsEmbed(context, 'No results were found for the given query...');
            else if (results.length === 1) QueueCardResult(context, results[0]);
            else if (results.length > 1) SelectCardBox(context, results);
        }
        catch (e) {
            ReportError(context, e);
        }
    }
}