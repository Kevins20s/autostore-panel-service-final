"use strict";

const { ApplicationCommandOptionType, ChannelType } = require("discord.js");
const { refreshLeaderboard } = require("../../utils/leaderboard.js");

module.exports = {
    name: "leaderboard",
    description: "Atur leaderboard berdasarkan total belanja pelanggan",
    accessableby: "admin",
    options: [
        {
            name: "channel",
            description: "Channel untuk menampilkan leaderboard",
            type: ApplicationCommandOptionType.Channel,
            channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
            required: true,
        },
    ],
    run: async (client, interaction) => {
        await interaction.deferReply({ ephemeral: true });
        const channel = interaction.options.getChannel("channel", true);
        try {
            const permissions = channel.permissionsFor(client.user);
            if (!permissions?.has(["ViewChannel", "SendMessages"])) {
                await interaction.editReply("Bot perlu izin **View Channel** dan **Send Messages** di channel tujuan.");
                return;
            }
            await refreshLeaderboard(client, { channelId: channel.id });
            await interaction.editReply(`Leaderboard total pembelian sekarang tampil di ${channel}. Bot memperbarui pesan yang sama setiap 5 menit.`);
        } catch (error) {
            console.error("[LEADERBOARD] Gagal memperbarui:", error.code || error.name);
            await interaction.editReply("Leaderboard belum bisa dipasang. Pastikan bot dapat melihat dan mengirim pesan di channel tersebut.");
        }
    },
};
