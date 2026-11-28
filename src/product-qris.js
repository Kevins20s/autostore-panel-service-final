"use strict";

const { getDb, COL } = require("./shopdb");
const { hostedDbName } = require("./shared-tenants");
const { WalletError } = require("./walletdb");
const { models, collection, qrisPriceMax, validQrisPrice, storefrontBannerUrl } = require("../bot/src/config/storefront");

const codePattern = /^[A-Za-z0-9_-]{1,32}$/;
const buyerPattern = /^\d{17,20}$/;
const sellable = code => ({ code, data: { $type: "string", $ne: "" } });
const orderStock = stock => Array.isArray(stock) ? stock : stock ? [stock] : [];
const orderData = order => orderStock(order.stock).map(item => item.data).join("\n");
const isScript = product => product.type?.includes("script") === true;

function checkoutAmount(product, quantity) {
    if (!Number.isSafeInteger(quantity) || quantity < 1) throw new WalletError("Jumlah harus berupa bilangan bulat minimal 1.");
    if (isScript(product) && quantity !== 1) throw new WalletError("Produk tipe script dibeli satu per pesanan.");
    const total = product.priceIdr * quantity;
    if (!Number.isSafeInteger(total) || total > qrisPriceMax) throw new WalletError("Total QRIS maksimal Rp1.000.000 per pesanan.");
    return total;
}

function createProductQris({ mongoUrl, botToken, openDb = getDb, discordFetch = fetch }) {
    const dbFor = tenantId => openDb("hosted:" + tenantId, mongoUrl, hostedDbName("autostore", tenantId));
    const transaction = (db, run) => db.client.withSession(session => session.withTransaction(
        () => run({ session }), { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } }));

    async function productAt(db, guildId, code, options) {
        if (!codePattern.test(code)) throw new WalletError("Kode produk tidak valid.");
        if ((await db.collection(collection).findOne({ _id: guildId }, options))?.model !== models.model3) {
            throw new WalletError("Katalog ini sudah berubah. Muat ulang katalog.", 409);
        }
        if (await db.collection(COL.mt).findOne({ mt: true }, options)) throw new WalletError("Toko sedang dalam pemeliharaan.", 409);
        const product = await db.collection(COL.list).findOne({ code }, options);
        if (!product) throw new WalletError("Produk tidak ditemukan.", 404);
        if (!validQrisPrice(product.priceIdr)) {
            throw new WalletError("Harga QRIS produk ini belum diatur.", 409);
        }
        return product;
    }

    async function quote(tenant, code, quantity) {
        const db = await dbFor(tenant.tenantId);
        const product = await productAt(db, tenant.guildId, code);
        return { product, amount: checkoutAmount(product, quantity) };
    }

    async function takeStock(db, code, script, quantity, options) {
        const col = db.collection(COL.shop);
        const stock = await col.find(sellable(code), options).sort({ _id: 1 }).limit(quantity).toArray();
        if (stock.length !== quantity) return null;
        const bytes = stock.reduce((total, item) => total + Buffer.byteLength(item.data) + 1, 0);
        if (bytes > 8 * 1024 * 1024) throw new WalletError("File pesanan terlalu besar. Kurangi jumlah item atau hubungi admin toko.");
        if (!script) {
            const removed = await col.deleteMany({ code, _id: { $in: stock.map(item => item._id) } }, options);
            if (removed.deletedCount !== quantity) throw new WalletError("Stok baru saja berubah. Coba lagi.", 409);
        }
        return stock;
    }

    async function reserve(dep) {
        const db = await dbFor(dep.hostedTenantId);
        return transaction(db, async options => {
            const { code, guildId, quantity = 1 } = dep.productOrder;
            const product = await productAt(db, guildId, code, options);
            if (checkoutAmount(product, quantity) !== dep.amount) throw new WalletError("Harga produk baru berubah. Pilih Buy lagi.", 409);
            const script = isScript(product);
            const stock = await takeStock(db, code, script, quantity, options);
            if (!stock) throw new WalletError("Stok tidak cukup untuk jumlah yang dipilih.", 409);
            await db.collection("qrisproductorders").insertOne({
                _id: dep.orderId, discordId: dep.discordId, productId: product._id,
                code, productName: product.name, role: product.role, amount: dep.amount, quantity, script, stock, status: "reserved",
            }, options);
        });
    }

    async function release(dep) {
        const db = await dbFor(dep.hostedTenantId);
        return transaction(db, async options => {
            const orders = db.collection("qrisproductorders");
            const order = await orders.findOne({ _id: dep.orderId, status: "reserved" }, options);
            if (!order) return;
            if (!order.script && await db.collection(COL.list).findOne({ _id: order.productId }, options)) {
                await db.collection(COL.shop).insertMany(orderStock(order.stock), options);
            }
            await orders.updateOne({ _id: order._id }, { $set: { status: "released" }, $unset: { stock: "" } }, options);
        });
    }

    async function fulfill(db, dep) {
        return transaction(db, async options => {
            const orders = db.collection("qrisproductorders");
            const order = await orders.findOne({ _id: dep.orderId, discordId: dep.discordId }, options);
            if (!order || order.amount !== dep.amount) return null;
            if (order.status === "fulfilled") return order;
            const quantity = order.quantity ?? 1;
            let stock = order.stock;
            if (order.status === "released") {
                // A late payment may use a replacement only from the original product.
                if (!await db.collection(COL.list).findOne({ _id: order.productId }, options)) return null;
                stock = await takeStock(db, order.code, order.script, quantity, options);
            }
            if (orderStock(stock).length !== quantity) return null;
            const counter = await db.collection("orders").findOneAndUpdate({}, { $inc: { Order: 1 } },
                { ...options, upsert: true, returnDocument: "after" });
            await db.collection(COL.list).updateOne({ _id: order.productId }, { $inc: { sold: quantity } }, options);
            await db.collection(COL.orderlog).insertOne({
                orderNumber: counter.Order, discordId: order.discordId, code: order.code, productName: order.productName,
                qty: quantity, totalIdr: order.amount, createdAt: new Date(),
            }, options);
            const result = { status: "fulfilled", orderNumber: counter.Order, stock };
            await orders.updateOne({ _id: order._id }, { $set: result }, options);
            return { ...order, ...result };
        });
    }

    function discord(path, init = {}) {
        return discordFetch("https://discord.com/api/v10" + path, {
            ...init, headers: { Authorization: "Bot " + botToken, ...init.headers }, signal: AbortSignal.timeout(8000),
        });
    }

    async function sendDm(order) {
        if (!botToken) return false;
        const channel = await discord("/users/@me/channels", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ recipient_id: order.discordId }),
        });
        if (!channel.ok) return false;
        const { id } = await channel.json();
        if (!buyerPattern.test(id)) return false;
        const form = new FormData();
        form.set("payload_json", JSON.stringify({
            content: `Pembayaran QRIS berhasil. File pesanan #${order.orderNumber} (${order.productName} ×${order.quantity ?? 1}) terlampir.`,
            allowed_mentions: { parse: [] }, nonce: order._id, enforce_nonce: true,
        }));
        form.set("files[0]", new Blob([orderData(order)], { type: "text/plain" }), `order-${order.orderNumber}.txt`);
        return (await discord("/channels/" + id + "/messages", { method: "POST", body: form })).ok;
    }

    async function recordDiscordSale(db, guildId, order) {
        if (!botToken) return;
        const log = async () => {
            const channelId = (await db.collection("setchannels").findOne({}))?.ChanelTesti;
            if (!buyerPattern.test(channelId)) return;
            const channel = await discord("/channels/" + channelId);
            if (!channel.ok || (await channel.json()).guild_id !== guildId) return;
            const storefront = await db.collection(collection).findOne({ _id: guildId });
            const response = await discord("/channels/" + channelId + "/messages", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    embeds: [{ title: "#Order Number: " + order.orderNumber, description:
                        `Buyer: <@${order.discordId}>\nProduct: ${order.productName}\nQuantity: ${order.quantity ?? 1}\nTotal Price: Rp${order.amount.toLocaleString("id-ID")} · QRIS`,
                        ...(storefront?.bannerUrl ? { image: { url: storefrontBannerUrl(storefront) } } : {}) }],
                    allowed_mentions: { parse: [] }, nonce: "sale-" + order._id, enforce_nonce: true,
                }),
            });
            if (!response.ok) throw new Error("Discord testimony " + response.status);
        };
        const grant = async () => {
            if (!buyerPattern.test(order.role) || order.role === guildId) return;
            const response = await discord(`/guilds/${guildId}/members/${order.discordId}/roles/${order.role}`, { method: "PUT" });
            if (!response.ok) throw new Error("Discord role " + response.status);
        };
        for (const result of await Promise.allSettled([log(), grant()])) {
            if (result.status === "rejected") console.warn("[PRODUCT QRIS] Discord order update failed:", order._id, result.reason.message);
        }
    }

    async function deliver(dep) {
        const db = await dbFor(dep.hostedTenantId);
        const order = await fulfill(db, dep);
        if (!order) return false;
        const orders = db.collection("qrisproductorders");
        if (order.sentAt) return true;
        const lease = Date.now() + 60000;
        const claimed = await orders.updateOne({ _id: order._id, sentAt: null, $or: [
            { sendLease: null }, { sendLease: { $lt: Date.now() } },
        ] }, { $set: { sendLease: lease } });
        if (!claimed.matchedCount) return false;
        let sent = false;
        try {
            if (!order.saleLoggedAt) {
                await recordDiscordSale(db, dep.productOrder.guildId, order);
                await orders.updateOne({ _id: order._id, sendLease: lease }, { $set: { saleLoggedAt: new Date() } });
            }
            sent = await sendDm(order);
            return sent;
        } finally {
            await orders.updateOne({ _id: order._id, sendLease: lease }, sent
                ? { $set: { sentAt: new Date() }, $unset: { sendLease: "" } } : { $unset: { sendLease: "" } });
        }
    }

    async function claim(dep) {
        const order = await fulfill(await dbFor(dep.hostedTenantId), dep);
        if (!order) throw new WalletError("Pembayaran diterima. Produk belum tersedia, hubungi admin toko dengan nomor QRIS ini.", 409);
        return { orderNumber: order.orderNumber, productName: order.productName, data: orderData(order) };
    }

    return { quote, reserve, release, deliver, claim };
}

module.exports = { createProductQris };
