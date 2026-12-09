const { PermissionsBitField, EmbedBuilder, ActionRowBuilder, ComponentType, RESTJSONErrorCodes, MessageFlags } = require("discord.js");
const { COLORS, PRODUCTION_BOT, WIZARD, ACOLYTE, INTERACT_APOLOGY, LOAD_APOLOGY, SELECT_TIMEOUT, SECOND_MILLIS } = require("../constants");
const { ConfigurationDao } = require("../dao/configurationDao");
const { ReportError } = require("./errorHelper");
const { GetUserIdFromContext } = require("./userHelper");

exports.Authorized = function(context, adminLocked = false) {
    try {
        let userId = GetUserIdFromContext(context);
    
        if (adminLocked && userId !== WIZARD) {
            SendContentAsEmbed(context, "Only the bot administrator can use this command!", null, true);
            return false;
        }
        
        if (context.client.user.id !== PRODUCTION_BOT && !ConfigurationDao.CONFIGURATION.Donors.concat([WIZARD, ACOLYTE]).includes(userId)) {
            SendContentAsEmbed(context, "You do not possess beta access!", null, true);
            return false;
        }
    
        if (context.guildId) {
            let guild = context.client.guilds.resolve(context.guildId);
            let channel = guild?.channels.resolve(context.channelId) ?? context.channel;
            let permissionCheck = HasRequiredPermissions(guild, channel);

            if (permissionCheck && !permissionCheck.authorized) {
                let isInteraction = typeof context.isCommand === 'function' && context.isCommand();

                if (isInteraction || (permissionCheck.canSend && permissionCheck.canEmbed)) {
                    Promise.resolve(SendContentAsEmbed(context, "I don't have sufficient permissions here!", null, true)).catch(() => {});
                }
                else if (permissionCheck.canSend) {
                    context.reply({
                        allowedMentions: {
                            repliedUser: false
                        },
                        content: "I don't have sufficient permissions here!",
                        failIfNotExists: false
                    }).catch(() => {});
                }

                return false;
            }
        }
        
        return true;
    }
    catch (e) {
        ReportError(context, e);
    }
}

/**
 * Evaluates whether the bot holds the permissions needed to respond in a guild channel or thread.
 */
let HasRequiredPermissions = exports.HasRequiredPermissions = function(guild, channelOrId, { requireAttachFiles = true } = {}) {
    let channel = typeof channelOrId === 'string'
        ? guild?.channels.resolve(channelOrId)
        : channelOrId;
    let permissions = channel?.permissionsFor(guild?.members?.me);

    if (!permissions) return null;

    let sendPermission = channel.isThread()
        ? PermissionsBitField.Flags.SendMessagesInThreads
        : PermissionsBitField.Flags.SendMessages;

    let required = [
        PermissionsBitField.Flags.ViewChannel,
        sendPermission,
        PermissionsBitField.Flags.EmbedLinks
    ];

    if (requireAttachFiles) {
        required.push(PermissionsBitField.Flags.AttachFiles);
    }

    return {
        authorized: permissions.has(required),
        canSend: permissions.has(PermissionsBitField.Flags.ViewChannel) && permissions.has(sendPermission),
        canEmbed: permissions.has(PermissionsBitField.Flags.EmbedLinks)
    };
}

let CreateEmbed = exports.CreateEmbed = function(content, color = COLORS.Default, title = null) {
    const embed = new EmbedBuilder()
        .setColor(color)
        .setDescription(content);

    if (title != null) embed.setTitle(title);

    return embed;
}

exports.DirectMessageUser = async function(user, message) {            
    try {
        let embed = CreateEmbed(message, COLORS.Basic);

        await user.send({
            embeds: [embed]
        });
    }
    catch (e) {
        ReportError(null, e);
    }
}

let RemoveComponents = exports.RemoveComponents = async function(message, embedContent, removeFiles = true, removeContent = false) {
    try {
        let messageOptions = {
            allowedMentions: {
                repliedUser: false
            },
            components: []
        };
        
        if (removeFiles) {
            messageOptions.attachments = [];
            messageOptions.files = [];
        }

        if (removeContent) {
            messageOptions.content = null;
        }
        
        if (embedContent) messageOptions.embeds = [CreateEmbed(embedContent)];
        
        return await message.edit(messageOptions);
    }
    catch(e) {
        if (e?.code === RESTJSONErrorCodes.UnknownMessage || e?.code === RESTJSONErrorCodes.MissingPermissions) return null;

        ReportError(message, e);
        return null;
    }
}

async function replyAndResolveMessage(context, options, ephemeral = false) {
    const isInteraction = typeof context.isRepliable === 'function' && context.isRepliable();
    const payload = {
        ...options,
        allowedMentions: {
            repliedUser: false
        },
        failIfNotExists: false
    };

    if (isInteraction) {
        if (ephemeral) {
            payload.flags = MessageFlags.Ephemeral;
        }
        payload.withResponse = true;
        const response = await context.reply(payload);
        return response?.resource?.message ?? await context.fetchReply();
    }

    return await context.reply(payload);
}

let SendContentAsEmbed = exports.SendContentAsEmbed = async function(context, content, components = null, ephemeral = false) {
    try {
        let embed = CreateEmbed(content);

        return await replyAndResolveMessage(context, {
            components: components,
            embeds: [embed]
        }, ephemeral);
    }
    catch (e) {
        ReportError(context, e);
        return null;
    }
}

exports.SendMessageWithOptions = async function(context, options, ephemeral = false) {
    try {
        return await replyAndResolveMessage(context, options, ephemeral);
    }
    catch (e) {
        ReportError(context, e);
        return null;
    }
}

exports.UpdateInteractionWithLoading = async function(interaction, content = LOAD_APOLOGY) {
    return await interaction.update({
        allowedMentions: {
            repliedUser: false
        },
        attachments: [],
        components: [],
        content: null,
        embeds: [CreateEmbed(content)],
        files: []
    });
}

exports.BuildSelectionPrompt = function(totalCount, overflowSuffix = ' Only the top 25 results could be shown.') {
    let prompt = `${totalCount} results were found for the given query!`;

    if (totalCount > 25) {
        prompt += overflowSuffix;
    }

    return `${prompt}\n\nPlease select from the following...`;
}

exports.PromptSelection = async function({
    context,
    prompt,
    selectMenu = null,
    buttons = [],
    timeoutSeconds = SELECT_TIMEOUT,
    cancelMessage = 'Selection was canceled...',
    timeoutMessage = 'The timeout was reached...',
    deleteOnSelect = false,
    deleteOnEnd = false,
    onInteract
}) {
    try {
        let rows = [];

        if (selectMenu) rows.push(new ActionRowBuilder().addComponents(selectMenu));
        if (buttons.length > 0) rows.push(new ActionRowBuilder().addComponents(buttons));

        let message = await SendContentAsEmbed(context, prompt, rows);
        if (!message) return null;

        return await new Promise((resolve) => {
            let result = null;
            let collectorOptions = { time: timeoutSeconds * SECOND_MILLIS };

            if (selectMenu && buttons.length === 0) collectorOptions.componentType = ComponentType.StringSelect;
            else if (!selectMenu && buttons.length > 0) collectorOptions.componentType = ComponentType.Button;

            const collector = message.createMessageComponentCollector(collectorOptions);

            collector.on('collect', async i => {
                try {
                    let userId = GetUserIdFromContext(context);

                    if (i.user.id !== userId) {
                        await i.reply({ embeds: [CreateEmbed(INTERACT_APOLOGY)], flags: MessageFlags.Ephemeral });
                        return;
                    }

                    result = await onInteract(i, collector, message);
                }
                catch (e) {
                    ReportError(context, e);
                }
            });

            collector.on('end', async (collected, reason) => {
                try {
                    if (reason === 'selection') {
                        if (deleteOnSelect) await message.delete().catch(() => {});
                    }
                    else if (deleteOnEnd) {
                        await message.delete().catch(() => {});
                    }
                    else {
                        let content = reason === 'cancel' ? cancelMessage : timeoutMessage;
                        await RemoveComponents(message, content);
                    }
                }
                finally {
                    resolve(result);
                }
            });
        });
    }
    catch (e) {
        ReportError(context, e);
        return null;
    }
}