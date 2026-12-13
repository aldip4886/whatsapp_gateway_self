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
Meta. Buat baris itu dengan skrip berikut setelah `npm run db:migrate`:

```powershell
$env:ORGANIZATION_NAME = "Dev Organization"   # organisasi pemilik nomor
npm run sender:register
```

Skrip membaca `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_API_VERSION`,
`WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_PHONE_NUMBER_ID`, dan `DATABASE_URL`
dari environment. Muat `.env` lebih dulu, misalnya dengan
`node --env-file=.env node_modules/tsx/dist/cli.mjs scripts/register-sender.ts`.

Yang dilakukan skrip:

1. Bertanya ke Meta apakah phone number ID itu milik WABA tersebut. Jika token,
   WABA ID, atau phone number ID salah, skrip berhenti dengan pesan dari Meta
   dan **tidak menulis apa pun**.
2. Membuat atau memperbarui organisasi, WABA, dan sender (aman dijalankan ulang).
3. Mencetak `WHATSAPP_SENDER_ID=<uuid>`; salin ke `.env`.

Untuk uji lokal dengan data seed, pakai `ORGANIZATION_NAME="Dev Organization"`
agar sesi admin dari `npm run db:seed:dev` bisa melihat sender baru. Skrip akan
memperingatkan bahwa "Dev Sender" masih aktif; di dropdown draft campaign, pilih
sender dengan nomor asli.

## 9. Uji

1. **Template.** Buat template di **WhatsApp Manager → Message templates**,
   tunggu statusnya "Active", lalu klik "Sinkronkan dari Meta" di `/templates`.
   Template uji `hello_world` (bahasa `en_US`) biasanya sudah tersedia.
2. **Penerima.** Consent dicatat per sender, jadi kontak seed tidak berlaku untuk
   nomor asli. Daftarkan nomor WhatsApp Anda (yang terdaftar di langkah 2) dan
   catat consent-nya untuk sender asli. Dengan cookie sesi di `$session`:

   ```powershell
   $h = @("-H", "content-type: application/json", "-b", "wgw_session=$session")
   curl.exe -s @h -d '{"phone":"+62812xxxxxxx","name":"Uji Saya"}' http://localhost:3000/api/v1/contacts
   # pakai "id" dari jawaban di atas:
   curl.exe -s @h -d '{"senderId":"<WHATSAPP_SENDER_ID>","status":"OPTED_IN","source":"manual-test","scope":"marketing"}' http://localhost:3000/api/v1/contacts/<id>/consent
   ```

3. **Kirim.** Jalankan API dan worker (`npm run start:api`, `npm run start:worker`).
   Buat draft di `/campaigns` dengan sender asli, audiens "ID kontak" berisi
   kontak tadi, lalu kirim:

   ```powershell
   curl.exe -s -X POST -b "wgw_session=$session" http://localhost:3000/api/v1/campaigns/<campaign-id>/dispatch
   ```

   Jika jawabannya meminta persetujuan (campaign di atas ambang
   `CAMPAIGN_APPROVAL_THRESHOLD`), panggil dulu `POST .../<campaign-id>/approve`.
4. **Periksa.** Pesan masuk di HP. Log API menerima webhook status
   `sent` → `delivered` → `read`.

## Masalah umum

**Business portfolio dibatasi ("Meta restricted this app's business portfolio").**
Setup WhatsApp tidak bisa dilanjutkan sampai pembatasan dicabut. Buka
https://business.facebook.com/business-support-home, pilih portfolio yang
dipakai aplikasi, baca alasan pembatasannya, lalu ikuti tindakan yang ditawarkan
(misalnya "Request review" atau verifikasi bisnis di **Settings → Business info
→ Business verification** dengan dokumen legal usaha). Peninjauan bisa makan
beberapa hari. Jangan membuat portfolio baru untuk menghindari pembatasan; Meta
dapat ikut membatasi akun yang terhubung. Setelah dicabut, kembali ke tab setup
aplikasi; Meta memeriksa ulang otomatis.

| Gejala | Penyebab |
| --- | --- |
| `Invalid OAuth access token` | Token salah/kedaluwarsa; buat token System User (langkah 3) |
| "No permissions available" saat Generate token | Aplikasi belum di-assign ke system user; ulangi langkah 3.2 (Apps → Full control), lalu muat ulang dan generate lagi |
| `(#100) ... does not exist` | WABA ID atau Phone number ID tertukar |
| `Recipient phone number not in allowed list` | Penerima belum didaftarkan di langkah 2 |
| Verifikasi webhook gagal | API/tunnel mati, atau verify token berbeda |
| Webhook ditolak 401/403 di log API | `WHATSAPP_APP_SECRET` tidak sama dengan App secret aplikasi |
