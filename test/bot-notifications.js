"use strict";
const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
class Embed {
    constructor() { this.data = {}; }
    setTitle(v) { this.data.title = v; return this; }
    setDescription(v) { this.data.description = v; return this; }
    setColor(v) { this.data.color = v; return this; }
    setTimestamp() { return this; }
    setFooter(v) { this.data.footer = v; return this; }
    setImage(v) { this.data.image = v; return this; }
    addFields(...fields) { this.data.fields = fields; return this; }
}
function load(file, imports, extra = {}) {
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(file, "utf8"), {
        require: id => { assert.ok(Object.hasOwn(imports, id), id); return imports[id]; },
        module, exports: module.exports, console, Buffer, process: { env: { HOSTED_PILOT_BINDING: "test" } },
        ...extra,
    }, { filename: file });
    return module.exports;
}

(async () => {
    let balance = 30, stock = true, sold = 0, orderCount = 0, testimonial;
    const emoji = { WL: "WL", ARROW: ">", Benar: "OK", CROWN: "*", Dolar: "$", BALANCE: "BAL", Buy: "BUY", Warning: "!", COLOR: 1, imageUrl: "https://example.com/image.png" };
    const customBanner = "https://example.com/buyer-banner.gif?gevra_banner=1";
    const storefront = { notificationBannerUrl: async () => customBanner, rupiahCredit: "idr", models: { model1: "model1", classic: "classic" }, componentEmoji: value => ({ name: value }),
        interactionEmojis: async () => ({ wl: emoji.WL, arrow: emoji.ARROW, success: emoji.Benar, crown: emoji.CROWN, price: emoji.Dolar,
            balanceMark: emoji.BALANCE, sold: emoji.Buy, warning: emoji.Warning, paymentCancelButton: "❌", paymentLog: "📥", paymentPending: "⏳" }) };
    const product = { _id: "p", code: "TEST", name: "Test Product", type: "yes" };
    const stockQuery = () => ({ sort: () => ({ limit: () => ({ lean: async () => stock ? [{ _id: "s", data: "SECRET" }] : [] }) }) });
    const file = "bot/src/events/client/interactionBuy.js";
    const { handlePurchase } = load(file, {
        "discord.js": { InteractionType: { ModalSubmit: 5 }, EmbedBuilder: Embed },
        mongoose: { connection: { transaction: fn => fn({}) } },
        "../../config/config.json": { Owner: "owner", Admin: [] },
        "../../config/configemoji.json": emoji,
        "../../config/storefront": storefront,
        "../../Schema/balance.js": { findOneAndUpdate: async (_q, update) => { balance += update.$inc.Balance; return { Balance: balance }; } },
        "../../Schema/shop.js": { find: stockQuery, deleteMany: async () => { stock = false; return { deletedCount: 1 }; } },
        "../../Schema/list.js": { findOne: async () => product, updateOne: async () => { sold++; } },
        "../../Schema/priceproduct.js": { findOne: async () => ({ price: 10 }) },
        "../../Schema/orderproduct.js": { findOneAndUpdate: async () => ({ Order: 1 }) },
        "../../Schema/orderlog.js": { create: async () => { orderCount++; } },
        "../../Schema/maintenance.js": { exists: () => ({ setOptions: async () => null }) },
        "../../Schema/SettingChannel.js": { findOne: async () => ({ ChanelTesti: "channel" }) },
        "../../Schema/discount.js": { findOne: async () => null },
        "../../Schema/bulkdiscount.js": { findOne: () => ({ sort: async () => null }) },
        "../../index.js": { on() {}, users: { fetch: async () => ({ send: async () => {} }) } },
    });
    let reply;
    await handlePurchase({
        type: 5, customId: "buysamount::TEST", fields: { getTextInputValue: () => "1" },
        user: { id: "buyer", username: "Buyer", displayAvatarURL: () => "https://example.com/avatar.png", send: async () => { throw Error("DM closed"); } },
        guild: { channels: { cache: new Map([["channel", { isTextBased: () => true, send: async payload => { testimonial = payload; throw Error("Forbidden"); } }]]) }, members: { cache: new Map() } },
        deferReply: async () => {}, editReply: async payload => { reply = payload; },
    });
    assert.equal(balance, 20);
    assert.equal(sold, 1);
    assert.equal(orderCount, 1);
    assert.equal(reply.files[0].attachment.toString(), "SECRET");
    assert.match(reply.embeds[0].data.title, /Purchase Details/);
    assert.equal(testimonial.embeds[0].data.description,
        "> Buyer: **<@buyer>**\n> Product: **Test Product**\n> Quantity: **1**\n> Total Price: **10.0** WL\n\n**Thanks For Purchasing Our Product** OK");
    assert.equal(testimonial.embeds[0].data.image, customBanner);
    console.log("PASS original testimonial and receipt embeds, private DM fallback, single debit on logging failure");

    let manualTestimonial;
    const manual = load("bot/src/slashCommands/information/sendproduct.js", {
        "discord.js": { EmbedBuilder: Embed, ApplicationCommandOptionType: {} },
        "../../config/config.json": { Owner: "owner" },
        "../../config/configemoji.json": emoji,
        "../../config/storefront": storefront,
        "../../Schema/shop.js": { find: async () => [{ data: "SECRET" }], findOne: async () => ({ data: "SECRET" }) },
        "../../Schema/list.js": { findOne: async () => ({ ...product, type: "script" }) },
        "../../Schema/priceproduct.js": { findOne: async () => ({ price: 10 }) },
        "../../Schema/orderproduct.js": { findOneAndUpdate: async () => ({ Order: 3 }) },
        "../../Schema/SettingChannel.js": { findOne: async () => ({ ChanelTesti: "channel" }) },
    });
    await manual.run({ users: { fetch: async () => ({ send: async () => {} }) }, user: { displayAvatarURL: () => "https://example.com/avatar.png" } }, {
        guildId: "100000000000000001", user: { id: "admin", username: "Admin" },
        options: { getString: () => "TEST", getNumber: () => 1, getUser: () => ({ id: "buyer", username: "Buyer" }) },
        guild: { members: { cache: new Map([["buyer", { roles: { cache: { some: () => true } } }]]) },
            channels: { cache: new Map([["channel", { send: async payload => { manualTestimonial = payload; } }]]) } },
        reply: async () => {}, followUp: async payload => { assert.notEqual(payload.content, "ADA ERROR!"); },
    });
    assert.equal(manualTestimonial.embeds[0].data.image, customBanner);
    console.log("PASS /send testimony uses the same buyer banner as automatic purchases");

    const tx = { _id: "t", orderId: "DP-TEST", panelManaged: true, grossAmount: 1000, wlAmount: 114, status: "pending", logMessageId: "m", logChannelId: "c", notificationPending: false };
    let notifications = 0, updates = 0, paid = false;
    const model = {
        find: () => ({ sort: () => ({ limit: async () => tx.status === "pending" || tx.notificationPending ? [tx] : [] }) }),
        updateOne: async (_query, update) => { Object.assign(tx, update.$set); },
    };
    const { syncHostedDepositLogs } = load("bot/src/utils/hostedDepositLogs.js", {
        "../config/config.json": { PanelInternalUrl: "http://localhost" },
        "../Schema/qris": model,
        "discord.js": { EmbedBuilder: Embed },
        "../config/configemoji.json": emoji,
        "../config/storefront": storefront,
        "./depositWatcher": {
            sendDepositLog: async () => { throw Error("existing log should be reused"); },
            updateDepositLog: async (_doc, status) => { assert.equal(status, "SUCCESS"); notifications++; return true; },
            fetchDmMessage: async () => ({ edit: async () => { updates++; } }),
            depositEmojis: storefront.interactionEmojis,
            formatDepositCredit: tx => tx.wlAmount + " WL",
        },
    }, { fetch: async () => ({ ok: true, json: async () => ({ amount: 1000, wl: 114, credited: paid }) }), AbortSignal });
    await syncHostedDepositLogs();
    assert.equal(tx.status, "pending");
    assert.equal(notifications, 0);
    paid = true;
    await syncHostedDepositLogs();
    await syncHostedDepositLogs();
    assert.equal(tx.status, "credited");
    assert.equal(notifications, 1);
    assert.equal(updates, 1);
    console.log("PASS hosted payment log waits for confirmed credit and updates once without a balance write");

    let claimed = false, sends = 0;
    const doc = { _id: "000000000000000000000001", panelManaged: true, orderId: "DP-ONE", grossAmount: 1000, wlAmount: 100 };
    class Row { addComponents(...components) { this.components = components; return this; } }
    class Button {
        setLabel(label) { this.label = label; return this; }
        setEmoji() { return this; }
        setStyle() { return this; }
        setCustomId(id) { this.customId = id; return this; }
    }
    const { sendDepositLog } = load("bot/src/utils/depositWatcher.js", {
        "discord.js": { EmbedBuilder: Embed, ActionRowBuilder: Row, ButtonBuilder: Button, ButtonStyle: { Danger: 4 } },
        "../index.js": { channels: { fetch: async () => ({
            id: "channel", send: async payload => {
                sends++;
                assert.equal(payload.enforceNonce, true);
                assert.equal(payload.nonce, doc._id);
                assert.equal(payload.components[0].components[0].label, "Cancel");
                return { id: "message" };
            },
        }) } },
        "../Schema/qris.js": {
            findOneAndUpdate: async () => { if (claimed) return null; claimed = true; return doc; },
            updateOne: async () => {},
        },
        "../Schema/balance.js": {},
        "../Schema/SettingChannel.js": { findOne: () => Promise.resolve({ ChannelDonation: "channel" }) },
        "../config/configemoji.json": emoji,
        "../config/config.json": { serverId: "" },
        "../config/storefront": storefront,
    });
    await Promise.all([sendDepositLog(doc), sendDepositLog(doc)]);
    assert.equal(sends, 1);
    console.log("PASS concurrent QRIS log senders create one message with a cancel button");
})().catch(error => { console.error(error); process.exitCode = 1; });
