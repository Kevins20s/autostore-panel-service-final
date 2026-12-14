"use strict";

const SettingChannel = require("../Schema/SettingChannel.js");
const OrderLog = require("../Schema/orderlog.js");
const Balance = require("../Schema/balance.js");
const { WL } = require("../config/configemoji.json");

const LIMIT = 5;

async function leaderboardText() {
    const totals = await OrderLog.aggregate([
        { $match: { discordId: { $type: "string", $ne: "" }, total: { $gt: 0 } } },
        { $sort: { createdAt: 1, _id: 1 } },
        { $group: { _id: "$discordId", spent: { $sum: "$total" }, growId: { $last: "$growId" } } },
        { $sort: { spent: -1, _id: 1 } },
        { $limit: LIMIT },
    ]);

    if (!totals.length) return "🏆 **Top Pembelanja Toko**\nBelum ada transaksi pembelian.";

    const lines = totals.map((user, index) => {
        const amount = Number(user.spent || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 });
        const growId = String(user.growId || "Pelanggan").replace(/[\r\n<>]/g, "").slice(0, 40);
        return `${index + 1}. **${growId}** · <@${user._id}> — **${amount} ${WL}**`;
    });
    const updated = Math.floor(Date.now() / 1000);
    return `🏆 **Top ${LIMIT} Pembelanja Toko**\n${lines.join("\n")}\n\n_Dihitung dari total transaksi sukses · diperbarui <t:${updated}:R>._`;
}

async function refreshLeaderboard(client, { channelId } = {}) {
    const settings = await SettingChannel.findOne({}).lean();
    const targetId = channelId || settings?.ChannelLeaderboard;
    if (!targetId) return { configured: false };

    const channel = await client.channels.fetch(targetId).catch(() => null);
    if (!channel?.isTextBased() || !channel.messages) throw new Error("Channel leaderboard tidak tersedia.");

    const content = await leaderboardText();
    let message = null;
    if (settings?.ChannelLeaderboard === targetId && settings?.LeaderboardMessageId) {
        message = await channel.messages.fetch(settings.LeaderboardMessageId).catch(() => null);
    }
    const payload = { content, allowedMentions: { parse: [] } };
    if (message) {
        await message.edit(payload);
    } else {
        message = await channel.send(payload);
    }

    await SettingChannel.findOneAndUpdate({}, {
        $set: { ChannelLeaderboard: targetId, LeaderboardMessageId: message.id },
    }, { upsert: true, new: true });
    return { configured: true, channelId: targetId, messageId: message.id };
}

module.exports = { refreshLeaderboard };
