const { StringSelectMenuBuilder, SlashCommandBuilder } = require('discord.js');
const { RuleDao } = require('../dao/ruleDao');
const { LogCommand, LogRuleResult } = require('../utilities/logHelper');
const { SendContentAsEmbed, SendMessageWithOptions, Authorized, BuildSelectionPrompt, PromptSelection } = require('../utilities/messageHelper');
const { BuildEmbed } = require('../utilities/ruleHelper');
const { SYMBOLS, TIMEOUT_APOLOGY } = require('../constants');
const { ReportError } = require('../utilities/errorHelper');

const SelectBox = async function(context, rules) {
    try {
        let selector = new StringSelectMenuBuilder()
            .setCustomId('selector')
            .setPlaceholder('No rule selected...');

        let prompt = BuildSelectionPrompt(rules.length, ' Only the top 25 results could be shown below.');
        let items = rules.slice(0, 25);

        for (let rule of items) {
            let emoji = undefined;
            let emojiMatch = rule.Title.match(/ \((\{[a-z]\})\)/i);

            let title = rule.Title;
            let description = rule.Reference ?? null;

            if (emojiMatch) {
                emoji = SYMBOLS[emojiMatch[1]];

                title = title.replace(emojiMatch[0], '');
                if (description) description = description.replace(emojiMatch[0], '');
            }

            selector.addOptions([{
                description: description ? `${description.substring(0, 50)}...` : undefined,
                emoji: emoji,
                label: title,
                value: rule.Id
            }]);
        }

        await PromptSelection({
            context,
            prompt,
            selectMenu: selector,
            timeoutMessage: TIMEOUT_APOLOGY,
            onInteract: async (i, collector) => {
                let rule = items.find(x => x.Id === i.values[0]);

                LogRuleResult(i, rule).catch(console.error);

                collector.stop('selection');

                await i.update({
                    allowedMentions: {
                        repliedUser: false
                    },
                    components: [],
                    embeds: [BuildEmbed(rule)]
                });
            }
        });
    }
    catch (e) {
        ReportError(context, e);
    }
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('rule')
        .setDescription('Query rules.')
        .addStringOption(option =>
            option
                .setName('origin')
                .setDescription('The origin of the rule.')
                .setRequired(true)
                .addChoices(
                    { name: 'official', value: 'official' },
                    { name: 'unofficial', value: 'unofficial' },
                    { name: 'all', value: 'all' }
                ))
        .addStringOption(option =>
            option
                .setName('title')
                .setDescription('Query an official Rules Reference entry by its title.')
                .setRequired(true)),
    async execute(context) {
        if (!Authorized(context)) return;
        
        try {
            let origin = context.options.getString('origin');
            let titleOption = context.options.getString('title');
            let command = `/rule`;

            LogCommand(context, command, null).catch(console.error);

            let results = await RuleDao.RetrieveByTerm(titleOption, origin);

            if (!results || results.length === 0) SendContentAsEmbed(context, 'No results were found for the given query...');
            else if (results.length === 1) {
                let rule = results[0];

                LogRuleResult(context, rule).catch(console.error);

                SendMessageWithOptions(context, { embeds: [BuildEmbed(rule)] });
            }
            else if (results.length > 1) SelectBox(context, results);
        }
        catch (e) {
            ReportError(context, e);
        }
    }
}