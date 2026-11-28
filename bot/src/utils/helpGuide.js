"use strict";

const groups = [
    ["Perintah umum", {
        help: "Lihat panduan belanja dan perintah sesuai aksesmu.",
        leaderboard: "Lihat lima pelanggan dengan saldo WL tertinggi.",
    }],
    ["Produk & stok", {
        addproduct: "Buat produk baru dengan kode, nama, role, jenis, dan kategori.",
        addstock: "Tambah stok dari teks atau file; satu baris dihitung satu stok.",
        checkstock: "Periksa isi dan jumlah stok berdasarkan kode produk.",
        removestock: "Hapus sejumlah stok dari produk.",
        removeproduct: "Hapus produk berdasarkan kodenya.",
        changecode: "Ganti kode produk.", changename: "Ganti nama produk.",
        changekategori: "Pindahkan produk ke kategori lain.",
        changerole: "Ganti role Discord yang diberikan untuk produk.",
        changetype: "Ganti jenis produk.",
        setprice: "Atur harga produk dalam WL.",
        setpriceidr: "Atur harga tetap Rupiah per produk untuk QRIS Model 3.",
        setdiscount: "Atur diskon produk.", removediscount: "Hapus diskon produk.",
        setbulkdiscount: "Atur potongan per item untuk jumlah pembelian minimum.",
        removebulkdiscount: "Hapus salah satu tingkat diskon grosir.",
        send: "Kirim stok produk ke pelanggan melalui DM Discord.",
    }],
    ["Pelanggan & pembayaran", {
        checkuser: "Periksa GrowID dan saldo pelanggan.",
        addbalance: "Tambahkan saldo WL pelanggan secara manual.",
        removebalance: "Kurangi saldo WL pelanggan secara manual.",
        setdepo: "Atur world, pemilik world, dan nama bot deposit Growtopia.",
        setqris: "Pasang gambar QRIS untuk pembayaran manual.",
        setwlprice: "Atur kurs Rupiah untuk satu WL.",
        setapi: "Aktifkan atau matikan kurs live.",
    }],
    ["Pengaturan toko", {
        setchannel: "Pilih channel testimoni dan log deposit.",
        setrestockchannel: "Pilih channel notifikasi restock.",
        setrealtime: "Siapkan channel katalog untuk semua produk atau satu kategori.",
        startrealtime: "Jalankan pembaruan katalog pada channel yang sudah disiapkan.",
        setpreorder: "Siapkan panel preorder dan kategori untuk tiketnya.",
        setmaintenance: "Aktifkan atau matikan mode pemeliharaan toko.",
        resetcount: "Reset nomor urut testimoni.",
        uptime: "Lihat lama waktu bot berjalan.",
    }],
];

function helpContent(commands, { model = "classic", channelId, owner = false, admin = false, preorderStaff = false } = {}) {
    const catalog = /^\d{17,20}$/.test(channelId || "") ? `Buka katalog di <#${channelId}>.` : "Buka channel katalog yang disediakan admin toko.";
    const steps = model === "model3"
        ? "1. Tekan **Buy** di samping produk.\n2. Isi jumlah pembelian, lalu konfirmasi.\n3. Bayar QRIS yang diberikan bot.\n4. Setelah pembayaran terverifikasi, pesanan dikirim lewat DM."
        : model === "model2"
            ? "1. Buka menu pertama → **Set GrowID**.\n2. Pilih **Deposit**, **Deposit QRIS**, atau **Balance** sesuai kebutuhan.\n3. Pilih produk pada dropdown pembelian, lalu isi jumlah dan konfirmasi.\n4. Pesanan dikirim melalui DM Discord."
            : model === "model1"
                ? "1. Tekan **My Profile** untuk mengatur GrowID.\n2. Isi saldo melalui **Top Up WL** atau **QRIS Top Up**.\n3. Bila saldo QRIS masuk sebagai Rupiah, buka Deposit lalu **Convert Rp to WL**.\n4. Pilih produk pada dropdown, isi jumlah, lalu konfirmasi. Pesanan dikirim lewat DM."
                : "1. Atur GrowID melalui **Set GrowID**.\n2. Cek saldo lewat **Balance**, lalu isi melalui **Deposit** atau **Deposit QRIS**.\n3. Pilih produk di dropdown pembelian, isi jumlah, lalu konfirmasi.\n4. Pesanan dikirim melalui DM Discord.";
    const allowed = [...commands].filter(command => {
        if (command.name === "setpreorder") return owner || admin || preorderStaff;
        if (command.accessableby === "owner") return owner;
        if (command.accessableby === "admin") return owner || admin;
        return true;
    });
    const remaining = new Map(allowed.map(command => [command.name, command]));
    const fields = [];
    const addGroup = (name, entries) => {
        let value = "";
        for (const entry of entries) {
            if (value.length + entry.length + 2 > 1000 && value) {
                fields.push({ name, value });
                value = "";
            }
            value += (value ? "\n\n" : "") + entry;
        }
        if (value) fields.push({ name, value });
    };
    for (const [name, descriptions] of groups) {
        const entries = [];
        for (const [key, description] of Object.entries(descriptions)) {
            if (!remaining.has(key)) continue;
            remaining.delete(key);
            entries.push(`**/${key}** — ${description}`);
        }
        addGroup(name, entries);
    }
    addGroup("Perintah lainnya", [...remaining.values()].map(command =>
        `**/${command.name}** — ${String(command.description || "Lihat pilihan perintah di Discord.").slice(0, 100)}`));
    return { title: "Panduan Toko", description: `${catalog}\n\n**Cara membeli**\n${steps}\n\nPastikan DM dari server ini diizinkan. Jangan bagikan isi pesananmu.`, fields };
}

module.exports = { helpContent };
