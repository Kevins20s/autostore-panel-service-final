"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const { createRequire } = require("node:module");
const { helpContent } = require("../bot/src/utils/helpGuide");

async function run() {
    const guildA = "100000000000000001", guildB = "100000000000000002";
    const rows = new Map([[guildA, { bannerUrl: "https://example.com/a.gif", bannerVersion: 1 }],
        [guildB, { bannerUrl: "https://example.com/b.gif", bannerVersion: 2 }]]);
    let failed = false;
    const file = path.resolve(__dirname, "../bot/src/config/storefront.js");
    const nativeRequire = createRequire(file);
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(file, "utf8"), { module, URL, process: { env: {} }, require: id => {
        if (id === "./configemoji.json") return { imageUrl: "https://example.com/own-main.gif", imageUrl2: "https://example.com/own-realtime.gif" };
        if (id === "mongoose") return { connection: { collection: name => {
            assert.equal(name, "storefronts");
            return { findOne: async ({ _id }) => { if (failed) throw Error("offline"); return rows.get(_id); } };
        } } };
        return nativeRequire(id);
    } });
    const { notificationBannerUrl, storefrontBannerUrl, catalogBannerUrl } = module.exports;
    assert.equal(await notificationBannerUrl(guildA), "https://example.com/a.gif?gevra_banner=1");
    assert.equal(await notificationBannerUrl(guildB), "https://example.com/b.gif?gevra_banner=2");
    const attachment = "https://cdn.discordapp.com/attachments/100/200/banner.gif?ex=ffff&is=abcd&hm=signed";
    assert.equal(storefrontBannerUrl({ bannerUrl: attachment, bannerVersion: 4 }), attachment, "custom Discord attachment signatures must stay intact");
    const message = { attachments: new Map([["200", { url: attachment, name: "banner.gif" }]]) };
    assert.equal(catalogBannerUrl(message, attachment.replace("ex=ffff", "ex=bbbb")), "attachment://banner.gif", "a file used inside the embed must not also appear above it");
    assert.equal(catalogBannerUrl({ attachments: new Map() }, attachment), attachment, "other store messages use the hosted file URL");
    assert.equal(catalogBannerUrl(message, "https://example.com/banner.gif"), "https://example.com/banner.gif");
    rows.get(guildA).bannerVersion = 3;
    assert.equal(await notificationBannerUrl(guildA), "https://example.com/a.gif?gevra_banner=3", "saved banner updates without a restart");
    rows.delete(guildA);
    assert.equal(await notificationBannerUrl(guildA), "https://example.com/own-main.gif");
    assert.equal(storefrontBannerUrl(null), "https://example.com/own-realtime.gif");
    failed = true;
    assert.equal(await notificationBannerUrl(guildB), "https://example.com/own-main.gif", "an unavailable banner must not interrupt an order");

    const commands = [
        { name: "help", accessableby: "everyone" }, { name: "leaderboard", accessableby: "everyone" },
        { name: "addstock", accessableby: "admin" }, { name: "secret", accessableby: "owner" },
        { name: "setpreorder", accessableby: "everyone" },
    ];
    const text = content => JSON.stringify(content);
    const buyerHelp = helpContent(commands);
    assert(!text(buyerHelp).includes("/addstock"));
    assert(!text(buyerHelp).includes("/secret"));
    assert(!text(buyerHelp).includes("/setpreorder"));
    assert(text(helpContent(commands, { admin: true })).includes("/addstock"));
    assert(!text(helpContent(commands, { admin: true })).includes("/secret"));
    assert(text(helpContent(commands, { owner: true })).includes("/secret"));
    assert(text(helpContent(commands, { preorderStaff: true })).includes("/setpreorder"));
    assert.match(helpContent(commands, { model: "model3" }).description, /Tekan \*\*Buy\*\*/);
    assert(!helpContent(commands, { model: "model3" }).description.includes("dropdown"));
    assert.match(helpContent(commands, { model: "model2" }).description, /menu pertama/);
    assert.match(helpContent(commands, { model: "model1" }).description, /My Profile/);
    assert.match(buyerHelp.description, /Set GrowID/);

    const files = fs.readdirSync(path.resolve(__dirname, "../bot/src/slashCommands/information")).filter(name => name.endsWith(".js"));
    const actual = files.map(name => fs.readFileSync(path.resolve(__dirname, "../bot/src/slashCommands/information", name), "utf8"))
        .map(source => ({ name: /\bname:\s*['"]([^'"]+)/.exec(source)?.[1], accessableby: /\baccessableby:\s*['"]([^'"]+)/.exec(source)?.[1] })).filter(cmd => cmd.name);
    const full = helpContent(actual, { owner: true });
    assert(full.fields.every(field => field.value.length <= 1024));
    assert(full.fields.length <= 25);
    assert(full.title.length + full.description.length + full.fields.reduce((n, field) => n + field.name.length + field.value.length, 100) < 6000);
    let deferred = false, reply;
    class Embed {
        constructor() { this.data = {}; }
        setTitle(value) { this.data.title = value; return this; }
        setDescription(value) { this.data.description = value; return this; }
        addFields(...value) { this.data.fields = value; return this; }
        setColor() { return this; } setTimestamp() { return this; } setFooter() { return this; }
        setImage(value) { this.data.image = value; return this; }
    }
    const handlerModule = { exports: {} };
    const imports = {
        "discord.js": { EmbedBuilder: Embed, PermissionFlagsBits: { Administrator: 8n } },
        mongoose: { connection: { collection: name => ({ findOne: async () => {
            assert(deferred, "help acknowledges the interaction before reading the database");
            return name === "storefronts" ? { model: "model3" } : null;
        } }) } },
        "../../config/config.json": { Owner: "owner", Admin: [] },
        "../../config/configemoji.json": { COLOR: 1 },
        "../../config/storefront": { collection: "storefronts", storefrontModel: row => row.model,
            notificationBannerUrl: async () => "https://example.com/buyer.gif" },
        "../../utils/helpGuide": { helpContent },
    };
    vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, "../bot/src/slashCommands/information/helpcommand.js"), "utf8"), {
        module: handlerModule, console, require: id => imports[id],
    });
    await handlerModule.exports.run({ slash: new Map(commands.map(cmd => [cmd.name, cmd])) }, {
        guildId: guildA, user: { id: "buyer" },
        deferReply: async () => { deferred = true; }, editReply: async value => { reply = value; },
    });
    assert(reply.embeds, "help works even before log channels are configured");
    assert.match(reply.embeds[0].data.description, /Tekan \*\*Buy\*\*/);
    assert.equal(reply.embeds[0].data.image, "https://example.com/buyer.gif");
    console.log("PASS tenant banner isolation, live updates, own-bot fallback, model-aware help, permissions, Discord embed limits");
}
run().catch(error => { console.error(error); process.exitCode = 1; });
