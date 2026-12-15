const { PackDao } = require('../dao/packDao');
const { CreateEmbed, HasRequiredPermissions } = require('./messageHelper');
const { COLORS } = require('../constants')
const { CardDao } = require('../dao/cardDao');
const { BuildCardImagePath, GetPrintingByArtificialId } = require('./cardHelper');
const { LogDao } = require('../dao/logDao');
const { GetDateString } = require('./dateHelper');
const { ConfigurationDao } = require('../dao/configurationDao');
const { ReportError } = require('./errorHelper');
const { PermissionsBitField, PollLayoutType } = require('discord.js');

exports.cardOfTheDayLoop = async function cardOfTheDayLoop(client) {
    for (let [guildId, data] of Object.entries(ConfigurationDao.CONFIGURATION.CardOfTheDay ?? {})) {
        let guild = client.guilds.resolve(guildId);

        if (guild) {
            await cardOfTheDay(guild, data.channels, data.role);
        }
    }
}

const cardOfTheDay = exports.cardOfTheDay = async function(guild, channels, role) {
    try {
        let now = new Date();
        let encounter = now.getMonth() === 9 && now.getDate() >= 18;

        let card = await CardDao.RetrieveRandomCard(encounter);
        if (!card) return;

        let firstPrinting = GetPrintingByArtificialId(card, card.Id);
        let pack = firstPrinting ? PackDao.PACKS.find(x => x.Id === firstPrinting.PackId) : null;
        let reprints = card.Printings.length - 1;
        
        let baseEmbed = CreateEmbed(`The **${encounter ? 'Spooky ' : ''}Card of the Day** is [${card.Name}](${BuildCardImagePath(card)})!\n\n` +
            `This card first debuted in the **${pack ? `${pack.Name}${pack.Type !== 'Core Set' ? ` ${pack.Type}` : ''}` : 'Unknown Pack'}**.\n` +
            `${reprints > 0 ? `It has since been reprinted ${reprints} time${reprints === 1 ? '' : 's'}.` : 'It has never been reprinted.'}\n\n` +
            `${card.Queries > 0 ? `Cerebro users have collectively queried for this card ${card.Queries} time${card.Queries === 1 ? '' : 's'}.` : 'Cerebro users have never queried for this card.'}`,
            COLORS[card.Classification],
            `Card of the Day — ${GetDateString()}${encounter ? ' :ghost:' : ''}`
        );

        baseEmbed.setImage(BuildCardImagePath(card));

        for (const channelId of channels ?? []) {
            let channel = guild.channels.resolve(channelId);
            if (!channel) continue;

            let permissions = guild.members.me.permissionsIn(channelId);
            let permissionCheck = HasRequiredPermissions(guild, channel, { requireAttachFiles: false });
            if (!permissionCheck?.authorized) continue;

            let ping = `It's time for the **Card of the Day**!`;

            if (role) {
                ping = ping.replace('\*\*Card of the Day\*\*', `<@&${role}>`);
            }

            try {
                if (permissions.has(PermissionsBitField.Flags.CreatePublicThreads) && permissions.has(PermissionsBitField.Flags.SendMessagesInThreads)) {
                    const message = await channel.send({
                        embeds: [baseEmbed]
                    });
                    const thread = await message.startThread({
                        name: GetDateString(true)
                    });
                    await thread.send({
                        content: ping,
                        allowedMentions: {
                            parse: ['roles']
                        }
                    });
                    await thread.send({
                        poll: {
                            question: { text: 'How do you feel about this card?' },
                            answers: [
                                { text: 'I hate it', emoji: '1️⃣' },
                                { text: 'I dislike it', emoji: '2️⃣' },
                                { text: 'I\'m indifferent', emoji: '3️⃣' },
                                { text: 'I like it', emoji: '4️⃣' },
                                { text: 'I love it', emoji: '5️⃣' },
                            ],
                            allow_multiselect: false,
                            duration: 24,
                            layout_type: PollLayoutType.Default
                        }
                    });
                }
                else {
                    await channel.send({
                        content: ping,
                        allowedMentions: {
                            parse: ['roles']
                        },
                        embeds: [baseEmbed]
                    });
                }
            }
            catch (channelErr) {
                ReportError(null, channelErr);
            }
        }
    }
    catch (e) {
        ReportError(null, e);
    }
}