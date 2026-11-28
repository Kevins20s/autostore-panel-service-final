const { EmbedBuilder, PermissionFlagsBits } = require("discord.js");
const mongoose = require("mongoose");
const { Owner, Admin = [] } = require("../../config/config.json");
const { COLOR } = require("../../config/configemoji.json");
const { collection, storefrontModel, notificationBannerUrl } = require("../../config/storefront");
const { helpContent } = require("../../utils/helpGuide");

module.exports = {
    name: "help",
    description: "Panduan belanja dan daftar perintah sesuai aksesmu.",
    accessableby: "everyone",
    run: async (client, interaction) => {
        await interaction.deferReply({ ephemeral: true });
        try {
            const db = mongoose.connection;
            const [storefront, catalog, preorder] = await Promise.all([
                db.collection(collection).findOne({ _id: interaction.guildId }),
                db.collection("realtimechannels").findOne({ kategori: "ALL", messageId: { $type: "string" } })
                    .then(row => row || db.collection("realtimechannels").findOne({ messageId: { $type: "string" } })),
                db.collection("preordersettings").findOne({ guildId: interaction.guildId }),
            ]);
            const guide = helpContent(client.slash.values(), {
                model: storefrontModel(storefront), channelId: catalog?.channelId,
                owner: interaction.user.id === Owner, admin: Admin.includes(interaction.user.id),
                preorderStaff: !!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
                    || !!(preorder?.staffRoleId && interaction.member?.roles?.cache.has(preorder.staffRoleId)),
            });
            const embed = new EmbedBuilder().setTitle(guide.title).setDescription(guide.description)
                .addFields(...guide.fields).setColor(COLOR).setTimestamp()
                .setFooter({ text: "Hanya perintah sesuai akses akunmu yang ditampilkan." })
                .setImage(await notificationBannerUrl(interaction.guildId));
            await interaction.editReply({ embeds: [embed] });
        } catch (error) {
            console.error("[HELP]", error.code || error.name);
            await interaction.editReply({ content: "Panduan belum bisa dimuat. Coba lagi sebentar atau hubungi admin toko." });
        }
    },
};
