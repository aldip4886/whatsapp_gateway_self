# Menyiapkan kredensial Meta WhatsApp Cloud API

Panduan ini menyiapkan lima nilai untuk `.env`:

| Variabel | Isi | Dipakai untuk |
| --- | --- | --- |
| `WHATSAPP_ACCESS_TOKEN` | Token permanen System User | Kirim pesan, sinkronisasi template |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | ID WhatsApp Business Account (WABA) | Sinkronisasi template |
| `WHATSAPP_PHONE_NUMBER_ID` | ID nomor pengirim (bukan nomor teleponnya) | Worker pengiriman |
| `WHATSAPP_APP_SECRET` | App Secret aplikasi Meta | Verifikasi tanda tangan webhook |
| URL publik | Alamat HTTPS yang meneruskan ke API (port 3000) | Menerima webhook status/pesan masuk |

Tampilan dasbor Meta sering berubah. Jika nama menu berbeda, cari istilah dalam
tanda kutip di bawah.

> Jangan menempelkan token atau secret ke chat, tiket, atau commit. Isi hanya di
> `.env` (sudah di-ignore Git).

## 0. Prasyarat

- Akun Facebook pribadi untuk masuk ke Meta.
- Meta Business Portfolio (dulu "Business Manager") di https://business.facebook.com.
  Buat baru jika belum ada.
- Satu nomor WhatsApp pribadi milik Anda sebagai **penerima uji**.

## 1. Buat aplikasi Meta

1. Buka https://developers.facebook.com/apps lalu "Create app".
2. Pilih use case "Connect with customers through WhatsApp" (atau tipe
   "Business"), lalu hubungkan ke Business Portfolio Anda.
3. Setelah aplikasi jadi, buka produk **WhatsApp → API Setup** ("Quickstart").
   Meta otomatis membuat WABA uji dan **nomor tes** gratis.

## 2. Ambil `WHATSAPP_PHONE_NUMBER_ID` dan `WHATSAPP_BUSINESS_ACCOUNT_ID`

Di halaman **WhatsApp → API Setup**:

- "Phone number ID" di bawah nomor pengirim → `WHATSAPP_PHONE_NUMBER_ID`.
- "WhatsApp Business Account ID" → `WHATSAPP_BUSINESS_ACCOUNT_ID`.

Keduanya angka panjang. Phone number ID **bukan** nomor telepon.

Tambahkan juga penerima uji: pada bagian "To", pilih "Manage phone number list",
masukkan nomor WhatsApp Anda, lalu masukkan kode verifikasi yang dikirim ke
WhatsApp itu. Nomor tes hanya bisa mengirim ke maksimal 5 nomor terdaftar.

## 3. Buat token permanen (`WHATSAPP_ACCESS_TOKEN`)

Token di halaman API Setup kedaluwarsa dalam ±24 jam; pakai hanya untuk coba
cepat. Untuk gateway, buat token System User:

1. Buka https://business.facebook.com/settings → **Users → System users** → "Add".
   Beri nama (mis. `whatsapp-gateway`), peran **Admin**.
2. Pilih system user tersebut → "Assign assets":
   - **Apps**: aplikasi dari langkah 1, izin penuh ("Manage app").
   - **WhatsApp accounts**: WABA dari langkah 2, izin penuh.
3. Klik "Generate new token", pilih aplikasi, masa berlaku **Never**, dan centang
   izin:
   - `whatsapp_business_messaging` (kirim pesan)
   - `whatsapp_business_management` (baca template dan nomor)
4. Salin token sekali itu juga ke `.env` sebagai `WHATSAPP_ACCESS_TOKEN`. Meta
   tidak menampilkannya lagi; jika hilang, buat token baru dan cabut yang lama.

## 4. Ambil `WHATSAPP_APP_SECRET`

Di https://developers.facebook.com/apps → aplikasi Anda → **App settings → Basic**
→ "App secret" → "Show" (diminta kata sandi Facebook). Salin ke `.env`.

Isi juga `WHATSAPP_WEBHOOK_VERIFY_TOKEN` dengan teks acak buatan Anda sendiri,
misalnya hasil `node -e "console.log(crypto.randomUUID())"`. Nilai yang sama
akan dimasukkan ke dasbor Meta di langkah 6.

## 5. Siapkan URL publik (tunnel ke port 3000)

Meta hanya mengirim webhook ke HTTPS publik. Untuk uji lokal, gunakan tunnel.

**Pilihan A — Cloudflare Tunnel (gratis, tanpa akun untuk mode cepat):**

```powershell
winget install --id Cloudflare.cloudflared
cloudflared tunnel --url http://localhost:3000
```

Catat alamat `https://<acak>.trycloudflare.com` yang dicetak. Alamat berubah
setiap kali perintah dijalankan ulang.

**Pilihan B — ngrok** (perlu akun gratis dan authtoken):

```powershell
winget install ngrok.ngrok
ngrok config add-authtoken <token-ngrok-anda>
ngrok http 3000
```

URL webhook gateway adalah alamat itu ditambah `/webhooks/whatsapp`, contoh:
`https://contoh.trycloudflare.com/webhooks/whatsapp`.

Untuk produksi, gunakan domain sendiri dengan sertifikat HTTPS di depan API,
bukan tunnel sementara.

## 6. Daftarkan webhook di Meta

1. Jalankan API dulu (lihat README) dan tunnel dari langkah 5.
2. Di dasbor aplikasi → **WhatsApp → Configuration** → bagian "Webhook" → "Edit":
   - Callback URL: URL dari langkah 5 (diakhiri `/webhooks/whatsapp`).
   - Verify token: nilai `WHATSAPP_WEBHOOK_VERIFY_TOKEN`.
3. Klik "Verify and save". Jika gagal, periksa API berjalan, tunnel aktif, dan
   verify token sama persis.
4. Pada "Webhook fields", klik "Subscribe" untuk **messages** (berisi status
   terkirim/dibaca dan pesan masuk).

## 7. Isi `.env`

```dotenv
WHATSAPP_API_VERSION=v23.0
WHATSAPP_ACCESS_TOKEN=<langkah 3>
WHATSAPP_BUSINESS_ACCOUNT_ID=<langkah 2>
WHATSAPP_PHONE_NUMBER_ID=<langkah 2>
WHATSAPP_APP_SECRET=<langkah 4>
WHATSAPP_WEBHOOK_VERIFY_TOKEN=<teks acak langkah 4>
WHATSAPP_SENDER_ID=<UUID sender di database, lihat langkah 8>
```

## 8. Daftarkan nomor sebagai sender di database

`WHATSAPP_SENDER_ID` adalah UUID baris `Sender` milik gateway, bukan ID dari
Meta. Baris itu harus menyimpan `WHATSAPP_PHONE_NUMBER_ID` yang asli.

Status: fungsi pemeriksa ke Meta (`src/adapters/whatsapp/meta-phone-numbers.ts`)
sudah ada; skrip `npm run sender:register` yang memakainya untuk membuat baris
sender **belum dibuat** (lihat HANDOFF). Sampai skrip itu ada, minta pengembang
mendaftarkan sender.

## 9. Uji

1. Template: buat template di **WhatsApp Manager → Message templates**, tunggu
   status "Active/Approved", lalu klik "Sinkronkan dari Meta" di `/templates`.
2. Penerima: tambahkan nomor WhatsApp Anda sebagai kontak dengan consent
   `OPTED_IN` untuk sender asli.
3. Buat draft di `/campaigns`, setujui, kirim, lalu periksa pesan masuk di HP dan
   status webhook di log API.

## Masalah umum

| Gejala | Penyebab |
| --- | --- |
| `Invalid OAuth access token` | Token salah/kedaluwarsa; buat token System User (langkah 3) |
| `(#100) ... does not exist` | WABA ID atau Phone number ID tertukar |
| `Recipient phone number not in allowed list` | Penerima belum didaftarkan di langkah 2 |
| Verifikasi webhook gagal | API/tunnel mati, atau verify token berbeda |
| Webhook ditolak 401/403 di log API | `WHATSAPP_APP_SECRET` tidak sama dengan App secret aplikasi |
