const { SlashCommandBuilder } = require('discord.js');
const { CardDao } = require('../dao/cardDao');
const { QueueCardResult, SelectCardBox } = require('../utilities/cardHelper');
const { LogCommand } = require('../utilities/logHelper');
const { SendContentAsEmbed, Authorized } = require('../utilities/messageHelper');
const { ReportError } = require('../utilities/errorHelper');
const { ValidateQuerySyntax } = require('../utilities/queryHelper');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('query')
        .setDescription('Query cards with an advanced query language.')
        .addStringOption(option =>
            option
                .setName('input')
                .setDescription('The query string.')
                .setRequired(true))
        .addBooleanOption(option =>
            option
                .setName('validate')
                .setDescription('Whether to execute the query or merely evaluate it.')
                .setRequired(false)),
    async execute(context) {
        if (!Authorized(context)) return;

        try {
            let command = `/query`;
            let input = context.options.getString('input');
            let validate = context.options.getBoolean('validate');
            
            LogCommand(context, command, null).catch(console.error);

            let validation = ValidateQuerySyntax(input);

            if (!validation.result) {
                SendContentAsEmbed(context, validation.output, null, true);
                return;
            }
            else if (validate) {
                SendContentAsEmbed(context, `Your query was successfully validated! The trimmed and formatted rendition is as follows:\n\`\`\`${validation.output}\`\`\``, null, true);
                return;
            }
    
            let results = await CardDao.RetrieveWithAdvancedQueryLanguage(validation.output);
            
            if (!results || results.length === 0) SendContentAsEmbed(context, 'No results were found for the given query...');
            else if (results.length === 1) QueueCardResult(context, results[0]);
            else if (results.length > 1) SelectCardBox(context, results);
        }
        catch (e) {
            ReportError(context, e);
        }
    }
}