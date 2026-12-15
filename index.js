require('dotenv').config()
const { Client, Collection, GatewayIntentBits, Partials, ButtonBuilder, ButtonStyle, ComponentType, Events, inlineCode } = require('discord.js');
const { ArtificialInteraction } = require('./models/artificialInteraction');
const { SendContentAsEmbed, BuildSelectionPrompt, PromptSelection } = require('./utilities/messageHelper');
const { DAY_MILLIS, SECOND_MILLIS, INTERACT_TIMEOUT, LOAD_APOLOGY } = require('./constants')
const fs = require('fs');
const { cardOfTheDayLoop } = require('./utilities/cardOfTheDayHelper');
const { CardDao } = require('./dao/cardDao');
const { ReportError } = require('./utilities/errorHelper');
const { QueueCompiledResult, CreateSelectBox } = require('./utilities/cardHelper');
const { LogCardResult, LogCommand } = require('./utilities/logHelper');
const { deckOfTheWeekLoop } = require('./utilities/deckOfTheWeekHelper');
const { InitializeCachesAndWatchers, ShutdownCachesAndMongo } = require('./utilities/cacheHelper');

const client = new Client({
    allowedMentions: { repliedUser: false },
    intents: [GatewayIntentBits.DirectMessages, GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildMessagePolls, GatewayIntentBits.MessageContent],
    partials: [Partials.Channel]
});

client.commands = new Collection();
const globalCommandFiles = fs.readdirSync('./global_commands').filter(file => file.endsWith('.js'));

for (const globalCommandFile of globalCommandFiles) {
    const globalCommand = require(`./global_commands/${globalCommandFile}`);
    client.commands.set(globalCommand.data.name, globalCommand);
}

function millisUntilEight() {
    let now = new Date();
    let millis = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 13, 0, 0, 0) - now;

    if (millis < 0) millis += DAY_MILLIS;

    console.log(`There are ${millis/SECOND_MILLIS} seconds until the next 'Card of the Day' message...`);
    
    return millis;
}

function millisUntilMonday() {
    let now = new Date();
    let nextMonday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 13, 0, 0, 0);
    nextMonday.setDate(nextMonday.getDate() + (1 + 7 - nextMonday.getDay()) % 7);

    let millis = nextMonday - now;

    if (millis < 0) millis += DAY_MILLIS * 7;

    console.log(`There are ${millis/SECOND_MILLIS} seconds until the next 'Deck of the Week' message...`);
    
    return millis;
}

client.once(Events.ClientReady, async () => {
    await InitializeCachesAndWatchers();

    console.log(`Logged in as ${client.user.tag}!`);

    setTimeout(function() {
        cardOfTheDayLoop(client);
        setInterval(function() {
            cardOfTheDayLoop(client);
        }, DAY_MILLIS)
    }, millisUntilEight());

    setTimeout(function() {
        deckOfTheWeekLoop(client);
        setInterval(function() {
            deckOfTheWeekLoop(client);
        }, DAY_MILLIS * 7)
    }, millisUntilMonday());
});

const withCommandOptions = function(context, official, terms) {
    const options = new ArtificialInteraction(official, terms);

    return new Proxy(context, {
        get(target, prop) {
            if (prop === 'options') return options;
            const value = Reflect.get(target, prop, target);
            return typeof value === 'function' ? value.bind(target) : value;
        }
    });
};

client.on('messageCreate', async context => {
    if (context.author.bot) return;

    if (context.mentions.users.find(x => x === client.user)) {
        context.react('💕').catch(() => {});
    }

    let queries = [];

    let matches = context.content.match(/({{.+?}}|<<.+?>>)/gi);

    if (matches) {
        for (let match of matches) {
            queries.push({
                match: match.replace(/[<>{}]/gmi, ''),
                official: new RegExp(/{{.+?}}/gi).test(match)
            });
        }
    }

    let officialRuleMatches = context.content.match(/\(\(.+?\)\)/gi);

    const cardTask = queries.length > 1
        ? PromptForConsolidation(context, queries)
        : HandleCardQueries(context, queries);

    const ruleTask = (async () => {
        if (!officialRuleMatches) return;

        const command = client.commands.get('rule');

        for (let match of officialRuleMatches) {
            const ruleContext = withCommandOptions(context, true, match.replace(/[()]/gmi, ''));

            try {
                await command.execute(ruleContext);
            }
            catch (error) {
                console.error(error);

                SendContentAsEmbed(context, 'There was an error while executing this command!', null, true);
            }
        }
    })();

    await Promise.all([cardTask, ruleTask]);
});

client.on('interactionCreate', async interaction => {
    if (!interaction.isCommand()) return;

    const command = client.commands.get(interaction.commandName);

    if (!command) return;

    try {
        await command.execute(interaction);
    }
    catch (error) {
        console.error(error);

        SendContentAsEmbed(interaction, 'There was an error while executing this command!', null, true);
    }
});

const PromptForConsolidation = async function(context, matches) {
    let buttons = [
        new ButtonBuilder()
            .setCustomId('separate')
            .setLabel('Separate')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId('together')
            .setLabel('Together')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId('cancel')
            .setLabel('Cancel')
            .setStyle(ButtonStyle.Danger)
    ];

    await PromptSelection({
        context,
        prompt: 'Multiple queries were detected! Would you like the results to be displayed separately or together?',
        buttons,
        timeoutSeconds: INTERACT_TIMEOUT,
        deleteOnSelect: true,
        onInteract: async (i, collector) => {
            await i.deferUpdate().catch(() => {});

            if (i.customId === 'separate') {
                collector.stop('selection');
                HandleCardQueries(context, matches);
            }
            else if (i.customId === 'together') {
                collector.stop('selection');
                HandleBatchQuery(context, matches);
            }
            else {
                collector.stop('cancel');
            }
        }
    });
}

const HandleCardQueries = async function(context, queries) {
    const command = client.commands.get('card');

    for (let query of queries) {
        const cardContext = withCommandOptions(context, query.official, query.match);

        try {
            await command.execute(cardContext);
        }
        catch (error) {
            console.error(error);
            
            SendContentAsEmbed(context, 'There was an error while executing this command!', null, true);
        }
    }
}

const HandleBatchQuery = async function(context, queries) {
    LogCommand(context, "/batch", null).catch(console.error);

    let cards = [];
    let missing = [];

    for (let query of queries) {
        let results = await ExecuteCardQuery(context, query.match, query.official);

        if (results) {
            cards = cards.concat(results);
        }
        else {
            missing.push(`${query.match} (${query.official ? 'O' : 'Uno'}fficial)`);
        }
    }

    if (cards.length > 0) {
        let message = await SendContentAsEmbed(context, LOAD_APOLOGY);

        QueueCompiledResult(context, cards, message, missing.length ? missing : null);
    }
    else if (missing.length > 0) {
        SendContentAsEmbed(context, 'No results were found for the given queries...');
    }
}

const ExecuteCardQuery = async function(context, query, official = true) {    
    if (!query.match(/([a-z0-9])/gi)) {
        SendContentAsEmbed(context, `${inlineCode(query)} is not a valid query...`);
        return null;
    }

    let origin = official ? 'official' : 'unofficial';
    let results = await CardDao.RetrieveByName(query, origin);

    if (!results || results.length === 0) return null;
    else if (results.length === 1) {
        LogCardResult(context, results[0]).catch(console.error);

        return results;
    }
    else if (results.length > 1) {
        let choice = await SelectBox(context, results);

        return choice;
    }
}

const SelectBox = async function(context, cards) {
    try {
        let items = cards.slice(0, 25);
        let prompt = BuildSelectionPrompt(cards.length);
        let selector = CreateSelectBox(items);
        let buttons = [
            new ButtonBuilder()
                .setCustomId('showAll')
                .setLabel('Show All')
                .setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
                .setCustomId('cancel')
                .setLabel('Cancel Selection')
                .setStyle(ButtonStyle.Danger)
        ];

        return await PromptSelection({
            context,
            prompt,
            selectMenu: selector,
            buttons,
            timeoutSeconds: INTERACT_TIMEOUT,
            deleteOnSelect: true,
            deleteOnEnd: true,
            onInteract: async (i, collector) => {
                await i.deferUpdate().catch(() => {});

                if (i.componentType === ComponentType.Button) {
                    if (i.customId === 'showAll') {
                        collector.stop('selection');
                        return cards;
                    }

                    collector.stop('cancel');
                    return null;
                }

                let card = items.find(x => x.Id === i.values[0]);
                LogCardResult(context, card).catch(console.error);
                collector.stop('selection');
                return [card];
            }
        });
    }
    catch (e) {
        ReportError(context, e);
        return null;
    }
}

const shutdown = async () => {
    await ShutdownCachesAndMongo();
    client.destroy();
    process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

client.login(process.env.discordToken);