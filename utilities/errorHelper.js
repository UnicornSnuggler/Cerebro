const { WIZARD, COLORS } = require("../constants");
const { GetUser } = require("./userHelper");
const { EmbedBuilder } = require("discord.js");

exports.ReportError = async function(context, error) {
    try {
        console.log(error);

        if (context != null) {
            let replyEmbed = new EmbedBuilder()
                .setColor(COLORS.Default)
                .setDescription('Something went wrong... The error is being investigated.');
    
            if (context.channel?.send) {
                await context.channel.send({
                    embeds: [replyEmbed]
                }).catch(() => {});
            }
            
            let wizard = await GetUser(context, WIZARD);
            
            if (wizard) {
                let timestamp = Math.floor((context.createdTimestamp ?? Date.now()) / 1000).toString();
                let content = context.content
                    ?? (context.commandName ? `/${context.commandName}` : context.customId ?? 'Component Interaction');
                let channel = context.channel;
                let guild = context.guild;
                let user = context.author ?? context.user;

                const rawStack = error?.stack ?? String(error);
                const maxStackLength = 3900;
                const truncatedStack = rawStack.length > maxStackLength
                    ? `${rawStack.slice(0, maxStackLength)}\n... (truncated)`
                    : rawStack;

                let errorEmbed = new EmbedBuilder()
                    .setColor(COLORS.Default)
                    .setTitle('An Error Has Occurred...')
                    .setDescription(`\`\`\`${truncatedStack}\`\`\``);

                errorEmbed.addFields([
                    { name: 'Triggering User', value: user ? `<@${user.id}>` : 'Unknown' },
                    { name: 'Source', value: guild ? `${guild.name} — ${channel}` : 'DM Channel' },
                    { name: 'Initial Interaction', value: `\`${content}\`` },
                    { name: 'Timestamp', value: `<t:${timestamp}:f>` }
                ]);
                
                await wizard.send({
                    embeds: [errorEmbed]
                });
            }
        }
    }
    catch (e) {
        console.error(`An error occurred while reporting an error...\n\n${e.stack}`);
    }
}