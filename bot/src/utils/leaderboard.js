"use strict";

const { EmbedBuilder } = require("discord.js");
const SettingChannel = require("../Schema/SettingChannel.js");
const OrderLog = require("../Schema/orderlog.js");
const WlRate = require("../Schema/wlrate.js");
const emojis = require("../config/configemoji.json");

const LIMIT = 5;
const RANK_BADGES = ["🥇", "🥈", "🥉"];

function formatSpent(user, pricePerWL, wlEmoji, dolarEmoji) {
    const idr = Number(user.spentIdr || 0);
    const wl = Number(user.spentWl || 0);
    if (idr > 0) {
        return `${dolarEmoji} Total Spent: **Rp${Math.round(idr).toLocaleString("id-ID")}**`;
    }
    if (pricePerWL > 0) {
        return `${dolarEmoji} Total Spent: **Rp${Math.round(wl * pricePerWL).toLocaleString("id-ID")}**`;
    }
    const amount = wl.toLocaleString("id-ID", { maximumFractionDigits: 2 });
    return `${wlEmoji} Total Spent: **${amount} ${wlEmoji}**`;
}

async function leaderboardEmbed() {
    const [totals, wlRate] = await Promise.all([
        OrderLog.aggregate([
            { $match: { discordId: { $type: "string", $ne: "" }, $or: [{ total: { $gt: 0 } }, { totalIdr: { $gt: 0 } }] } },
            { $sort: { createdAt: 1, _id: 1 } },
            {
                $group: {
                    _id: "$discordId",
                    spentWl: { $sum: { $ifNull: ["$total", 0] } },
                    spentIdr: { $sum: { $ifNull: ["$totalIdr", 0] } },
                    txCount: { $sum: 1 },
                    growId: { $last: "$growId" },
                },
            },
            { $sort: { spentIdr: -1, spentWl: -1, _id: 1 } },
            { $limit: LIMIT },
        ]),
        WlRate.findOne({}).lean().catch(() => null),
    ]);

    const crown = emojis.CROWN || "👑";
    const arrow = emojis.ARROW || "»";
    const dolar = emojis.Dolar || "💵";
    const buy = emojis.Buy || "🛒";
    const wl = emojis.WL || "WL";
    const color = emojis.COLOR || "#00FFFF";
    const pricePerWL = Number(wlRate?.pricePerWL || 0);
    const updated = Math.floor(Date.now() / 1000);

    const header = [
        `${crown} **TOP SPENDER**`,
        "",
        "Thank you to our amazing buyers! Your trust and support keep us growing. You're the best, and we wish you success always!",
        "",
        `**Last Updated:** <t:${updated}:R>`,
    ];

    if (!totals.length) {
        return new EmbedBuilder()
            .setColor(color)
            .setDescription([...header, "", "Belum ada transaksi pembelian."].join("\n"));
    }

    const entries = totals.map((user, index) => {
        const badge = RANK_BADGES[index] || `\`#${index + 1}\``;
        const growId = String(user.growId || "Pelanggan").replace(/[\r\n<>`*_|~]/g, "").trim().slice(0, 40) || "Pelanggan";
        const spentLine = formatSpent(user, pricePerWL, wl, dolar);
        const txLine = `${arrow} ${buy} Transactions: **${Number(user.txCount || 0).toLocaleString("id-ID")}x**`;
        return `${badge} **${growId}**\n${arrow} ${spentLine}\n${txLine}`;
    });

    return new EmbedBuilder()
        .setColor(color)
        .setDescription([...header, "", entries.join("\n\n")].join("\n"));
}

async function refreshLeaderboard(client, { channelId } = {}) {
    const settings = await SettingChannel.findOne({}).lean();
    const targetId = channelId || settings?.ChannelLeaderboard;
    if (!targetId) return { configured: false };

    const channel = await client.channels.fetch(targetId).catch(() => null);
    if (!channel?.isTextBased() || !channel.messages) throw new Error("Channel leaderboard tidak tersedia.");

    const embed = await leaderboardEmbed();
    let message = null;
    if (settings?.ChannelLeaderboard === targetId && settings?.LeaderboardMessageId) {
        message = await channel.messages.fetch(settings.LeaderboardMessageId).catch(() => null);
    }
    const payload = { content: "", embeds: [embed], allowedMentions: { parse: [] } };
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

module.exports = { refreshLeaderboard, leaderboardEmbed };
