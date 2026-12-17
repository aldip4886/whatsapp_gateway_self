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

Meta memverifikasi webhook dengan memanggil URL Anda, jadi API harus sudah
berjalan dan `.env` sudah berisi `WHATSAPP_WEBHOOK_VERIFY_TOKEN` (langkah 7)
sebelum Anda menekan "Verify and save".

1. **Jalankan API** di terminal tersendiri dan biarkan terbuka. Langkah
   lengkapnya, termasuk menghentikan dan me-restart, ada di bagian
   [Menjalankan API dan worker](#menjalankan-api-dan-worker). Singkatnya:

   ```powershell
   node --env-file=.env node_modules/tsx/dist/cli.mjs src/api/main.ts
   ```

   Cek `http://localhost:3000/health/ready`; jawabannya harus
   `{"ready":true,"checks":{"database":"ok","redis":"ok"}}`.
2. **Jalankan tunnel** dari langkah 5 di terminal lain (`ngrok http 3000`).
   Error ngrok `ERR_NGROK_8012` berarti tunnel hidup tetapi API di port 3000
   belum berjalan.
3. **Uji jabat tangan secara lokal** sebelum ke dasbor Meta. Perintah ini meniru
   panggilan verifikasi Meta; jawabannya harus `12345`:

   ```powershell
   $verify = (Select-String -Path .env -Pattern '^WHATSAPP_WEBHOOK_VERIFY_TOKEN=(.*)$').Matches[0].Groups[1].Value
   curl.exe -s -G http://localhost:3000/webhooks/whatsapp --data-urlencode "hub.mode=subscribe" --data-urlencode "hub.verify_token=$verify" --data-urlencode "hub.challenge=12345"
   ```

   Jawaban 403 berarti token tidak cocok. Periksa nama variabel di `.env` (harus
   persis `WHATSAPP_WEBHOOK_VERIFY_TOKEN`) dan jangan ada spasi di sekitar `=`.
4. Di https://developers.facebook.com/apps → aplikasi Anda → **WhatsApp →
   Configuration** → bagian "Webhook" → "Edit":
   - Callback URL: `https://<alamat-tunnel>/webhooks/whatsapp`.
   - Verify token: nilai `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, sama persis.
5. Klik "Verify and save". Jika gagal padahal uji lokal di butir 3 berhasil,
   tunnel-lah yang bermasalah: buka alamat tunnel di browser untuk memastikan.
6. Pada "Webhook fields", klik "Subscribe" untuk **messages** (berisi status
   `sent`/`delivered`/`read` dan pesan masuk, termasuk balasan STOP atau
   BERHENTI) dan **user_preferences** (penerima menghentikan pesan pemasaran dari
   pengaturan WhatsApp). Tanpa `user_preferences`, gateway tidak tahu bahwa
   penerima sudah berhenti lewat pengaturan itu. Centang juga **account_update**,
   **account_review_update**, dan **phone_number_quality_update** untuk banner
   status akun.
7. **Langganankan aplikasi Anda ke WABA.** Verifikasi yang berhasil belum
   cukup: Meta hanya mengirim event WABA ke aplikasi yang berlangganan ke WABA
   itu. Periksa dan langganankan dengan token dari langkah 3:

   ```powershell
   node --env-file=.env -e "const u='https://graph.facebook.com/'+process.env.WHATSAPP_API_VERSION+'/'+process.env.WHATSAPP_BUSINESS_ACCOUNT_ID+'/subscribed_apps', h={authorization:'Bearer '+process.env.WHATSAPP_ACCESS_TOKEN}; fetch(u,{headers:h}).then(r=>r.json()).then(j=>console.log('sekarang:', JSON.stringify(j.data.map(a=>a.whatsapp_business_api_data.name))))"
   node --env-file=.env -e "const u='https://graph.facebook.com/'+process.env.WHATSAPP_API_VERSION+'/'+process.env.WHATSAPP_BUSINESS_ACCOUNT_ID+'/subscribed_apps', h={authorization:'Bearer '+process.env.WHATSAPP_ACCESS_TOKEN}; fetch(u,{method:'POST',headers:h}).then(r=>r.json()).then(j=>console.log(JSON.stringify(j)))"
   ```

   Perintah pertama hanya membaca. Jika daftarnya tidak memuat nama aplikasi
   Anda (misalnya hanya "WA DevX Webhook Events 1P App" milik Meta), jalankan
   perintah kedua; jawabannya `{"success":true}`. Tanpa langkah ini pesan tetap
   terkirim, tetapi status `delivered`/`read` tidak pernah sampai ke gateway.

Alamat ngrok dan `trycloudflare.com` gratis berganti setiap kali tunnel
dijalankan ulang. Setiap kali itu terjadi, ulangi butir 4–5 dengan alamat baru.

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
Meta. Buat baris itu dengan skrip berikut setelah `npm run db:migrate`, dari
folder proyek:

```powershell
$env:ORGANIZATION_NAME = "Dev Organization"   # organisasi pemilik nomor
node --env-file=.env node_modules/tsx/dist/cli.mjs scripts/register-sender.ts
```

Skrip membaca `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_API_VERSION`,
`WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_PHONE_NUMBER_ID`, dan `DATABASE_URL`
dari `.env`. (`npm run sender:register` juga bisa dipakai, tetapi hanya jika
variabel-variabel itu sudah ada di environment terminal, karena npm tidak
memuat `.env`.) Contoh hasil:

```text
Meta confirmed +1 555-xxx-xxxx (Test Number).
WHATSAPP_SENDER_ID=9795d016-e2c3-418e-9e2f-62a0110e635f
```

Tambahkan baris `WHATSAPP_SENDER_ID=...` itu ke `.env`, lalu restart API
(`Ctrl+C`, jalankan lagi) agar nilainya terbaca. Worker wajib memakai nilai ini.

Yang dilakukan skrip:

1. Bertanya ke Meta apakah phone number ID itu milik WABA tersebut. Jika token,
   WABA ID, atau phone number ID salah, skrip berhenti dengan pesan dari Meta
   dan **tidak menulis apa pun**.
2. Membuat atau memperbarui organisasi, WABA, dan sender (aman dijalankan ulang).
3. Mencetak `WHATSAPP_SENDER_ID=<uuid>`; salin ke `.env`.

Untuk uji lokal dengan data seed, pakai `ORGANIZATION_NAME="Dev Organization"`
agar sesi admin dari `npm run db:seed:dev` bisa melihat sender baru. Skrip akan
memperingatkan bahwa "Dev Sender" (sender dummy dari seed) masih aktif. Karena
deployment hanya boleh punya satu sender aktif, nonaktifkan sender dummy itu
(barisnya tidak dihapus dan bisa diaktifkan lagi):

```powershell
docker exec whatsapp_gateway_self-postgres-1 psql -U postgres -d whatsapp_gateway -c "UPDATE \""Sender\"" SET \""isActive\""=false WHERE \""providerPhoneNumberId\""='dev-phone-number';"
```

## 9. Uji

Uji kirim pertama memakai template `hello_world` (bahasa `en_US`) yang sudah
disediakan Meta untuk setiap WABA, sehingga tidak perlu menunggu persetujuan
template. Urutan ini sudah dijalankan berhasil pada 2026-12-13.

**Prasyarat**

- Langkah 6 selesai: API berjalan (dengan `.env` yang sudah berisi
  `WHATSAPP_SENDER_ID`) dan webhook terverifikasi.
- Nomor WhatsApp penerima sudah ada di daftar "To" pada halaman API Setup
  (langkah 2). Nomor tes Meta hanya bisa mengirim ke nomor di daftar itu.
- Cookie sesi admin: nilai `wgw_session` yang dicetak `npm run db:seed:dev`
  (juga tersimpan di file `.dev-session`).

**1. Jalankan worker** di terminal ketiga dan biarkan terbuka. Worker inilah yang
mengirim pesan ke Meta dan memproses status dari webhook:

```powershell
node --env-file=.env node_modules/tsx/dist/cli.mjs src/workers/main.ts
```

**2. Siapkan sesi PowerShell** di terminal keempat. Gunakan `Invoke-RestMethod`,
bukan `curl.exe`, karena PowerShell 5.1 membuang tanda kutip di dalam JSON yang
diteruskan ke program luar:

```powershell
$session = (Get-Content .dev-session).Trim()   # ditulis oleh npm run db:seed:dev
$senderId = "<WHATSAPP_SENDER_ID>"
$web = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$web.Cookies.Add((New-Object System.Net.Cookie("wgw_session", $session, "/", "localhost")))
function Invoke-Gateway($Method, $Path, $Body) {
  $params = @{ Method = $Method; Uri = "http://localhost:3000$Path"; WebSession = $web }
  if ($Body) { $params.ContentType = "application/json"; $params.Body = ($Body | ConvertTo-Json -Depth 5 -Compress) }
  Invoke-RestMethod @params
}
Invoke-Gateway GET "/api/v1/senders"   # harus menampilkan sender asli Anda
```

**3. Sinkronkan template dari Meta.** Hasilnya menyebut jumlah template yang
dibuat atau diperbarui. Template dummy dari seed yang tidak ada di Meta akan
dinonaktifkan (`deactivated`), dan itu wajar:

```powershell
Invoke-Gateway POST "/api/v1/templates/sync"
```

Tombol "Sinkronkan dari Meta" di halaman `/templates` melakukan hal yang sama.

**4. Daftarkan penerima dan consent-nya.** Consent dicatat per sender, jadi
kontak seed tidak berlaku untuk nomor asli. Mendaftarkan nomor yang sudah ada
aman: API mengembalikan kontak yang sama.

```powershell
$contact = Invoke-Gateway POST "/api/v1/contacts" @{ phone = "+62812xxxxxxx"; name = "Uji Saya" }
Invoke-Gateway POST "/api/v1/contacts/$($contact.id)/consent" @{ senderId = $senderId; status = "OPTED_IN"; source = "manual-test"; scope = "marketing" }
```

**5. Buat draft campaign.** `templateId` berisi nama template di Meta
(`hello_world`), bukan UUID dari database:

```powershell
$campaign = Invoke-Gateway POST "/api/v1/campaigns" @{
  name = "Uji kirim pertama"; senderId = $senderId; contactIds = @($contact.id)
  message = @{ kind = "template"; templateId = "hello_world"; language = "en_US"; variables = @{} }
}
$campaign   # state DRAFT, recipientCount 1
```

Draft yang sama juga bisa dibuat dari halaman `/campaigns`.

**6. Kirim:**

```powershell
Invoke-Gateway POST "/api/v1/campaigns/$($campaign.id)/dispatch"   # queued: 1, suppressed: 0
```

Jika `suppressed` bernilai 1, consent di butir 4 belum tercatat untuk sender
ini. Jika API meminta persetujuan (campaign di atas ambang
`CAMPAIGN_APPROVAL_THRESHOLD`), panggil dulu
`Invoke-Gateway POST "/api/v1/campaigns/$($campaign.id)/approve"`.

**7. Periksa hasilnya.** Pesan "Hello World" masuk di HP dalam beberapa detik.
Di database, status kiriman harus `SENT` dan memiliki ID pesan dari Meta:

```powershell
docker exec whatsapp_gateway_self-postgres-1 psql -U postgres -d whatsapp_gateway -c "SELECT status, \""failureClass\"", \""errorReason\"", \""providerMessageId\"" IS NOT NULL AS diterima_meta FROM \""MessageSendOutcome\"" ORDER BY \""createdAt\"" DESC LIMIT 5;"
```

Webhook status dari Meta (`sent` → `delivered` → `read`) tercatat di tabel
`WebhookEvent`. Jika tabel itu kosong padahal pesan sudah masuk di HP, periksa
langkah 6: tunnel masih hidup, Callback URL memakai alamat tunnel terbaru, dan
field **messages** sudah di-subscribe.

```powershell
docker exec whatsapp_gateway_self-postgres-1 psql -U postgres -d whatsapp_gateway -c "SELECT \""receivedAt\"", \""processedAt\"", payload#>>'{entry,0,changes,0,value,statuses,0,status}' AS status FROM \""WebhookEvent\"" ORDER BY \""receivedAt\"" DESC LIMIT 5;"
```

Jika status kiriman `FAILED`, kolom `errorReason` memuat pesan dari Meta. Lihat
juga tabel "Masalah umum" di bawah.

## Menjalankan API dan worker

Gateway terdiri dari dua proses Node yang berjalan bersamaan, ditambah
PostgreSQL dan Redis di Docker:

| Proses | Tugas | Port |
| --- | --- | --- |
| API | Halaman admin memanggilnya; menerima webhook Meta; memasukkan kiriman ke antrean | 3000 |
| Worker | Mengambil antrean, mengirim pesan ke Meta, memproses status dari webhook | – |

Tanpa API, webhook dan dashboard mati. Tanpa worker, campaign berhenti di
antrean dan status dari Meta tidak diproses.

### Persiapan (sekali, atau setelah `git pull`)

Jalankan dari folder proyek, dengan Docker Desktop aktif:

```powershell
docker compose up -d postgres redis   # database dan antrean
npm install                           # dependensi
npm run db:generate                   # Prisma client
npm run db:migrate                    # skema database terbaru
```

### Menyalakan

Buka **satu terminal PowerShell untuk tiap proses** di folder proyek dan biarkan
semuanya terbuka. Skrip `npm run start:api` dan `npm run start:worker` tidak
memuat `.env`, jadi gunakan Node dengan `--env-file`:

```powershell
# Terminal 1 — API
node --env-file=.env node_modules/tsx/dist/cli.mjs src/api/main.ts

# Terminal 2 — worker (butuh WHATSAPP_SENDER_ID di .env, lihat langkah 8)
node --env-file=.env node_modules/tsx/dist/cli.mjs src/workers/main.ts

# Terminal 3 — tunnel publik untuk webhook (langkah 5)
ngrok http 3000
```

Halaman admin (opsional) dijalankan di terminal keempat:

```powershell
cd apps/web
$env:API_ORIGIN = "http://localhost:3000"
$env:DEV_LOGIN = "1"
npx next dev -p 3001 -H localhost
```

lalu buka **http://localhost:3001/dev-login**. Halaman ini memasang cookie sesi
admin dari `npm run db:seed:dev` dan membawa Anda ke halaman utama. Jika muncul
"Sesi development belum ada", jalankan `npm run db:seed:dev` lalu muat ulang.
Sesi berlaku 7 hari; setelah itu jalankan seed lagi.

`/dev-login` sengaja hanya aktif di `next dev` dengan `DEV_LOGIN=1` dan lewat
`localhost`; di production atau lewat alamat lain jawabannya 404. Opsi
`-H localhost` membuat halaman admin tidak bisa dibuka dari komputer lain di
jaringan yang sama.

### Memeriksa

- `http://localhost:3000/health/ready` menjawab
  `{"ready":true,"checks":{"database":"ok","redis":"ok"}}`. Jika `database` atau
  `redis` tidak `ok`, container Docker-nya belum jalan (`docker ps`).
- Alamat lain seperti `/` menjawab `Authentication required.`; itu normal karena
  semua endpoint selain health dan webhook butuh login.
- Worker tidak mencetak apa pun saat diam. Baris JSON muncul ketika ada kiriman
  atau webhook yang diproses.

### Menghentikan dan me-restart

Tekan `Ctrl+C` di terminal proses tersebut, lalu jalankan lagi perintahnya.
**Restart API dan worker setiap kali** `.env` diubah atau kode diperbarui (misalnya
setelah `git pull`); keduanya hanya membaca `.env` dan kode saat dinyalakan.

Jika port 3000 masih terpakai setelah terminalnya ditutup, cari dan hentikan
prosesnya:

```powershell
Get-NetTCPConnection -LocalPort 3000 -State Listen | ForEach-Object { Get-CimInstance Win32_Process -Filter "ProcessId=$($_.OwningProcess)" } | Select-Object ProcessId, CommandLine
Stop-Process -Id <ProcessId>
```

### Pesan error saat menyalakan

| Pesan | Penyebab dan solusi |
| --- | --- |
| `Missing required environment variable: X` | `X` tidak ada di `.env`, salah ketik, atau ada spasi di sekitar `=` |
| `Worker requires WHATSAPP_ACCESS_TOKEN, WHATSAPP_SENDER_ID, ...` | Isi `WHATSAPP_SENDER_ID` dari langkah 8 |
| `EADDRINUSE ... 3000` | API lain masih berjalan; lihat "Menghentikan dan me-restart" |
| `ECONNREFUSED` ke 5432 atau 6379 | PostgreSQL/Redis belum jalan; `docker compose up -d postgres redis` |
| ngrok `ERR_NGROK_8012` | Tunnel hidup tetapi API di port 3000 belum berjalan |

## Masalah umum

**Pengiriman diblokir di sisi Meta (error `131031 Business Account locked`,
atau dispatch berhasil tetapi status webhook `failed`).** Periksa kesehatan akun
langsung dari Meta:

```powershell
node --env-file=.env -e "const h={authorization:'Bearer '+process.env.WHATSAPP_ACCESS_TOKEN}; fetch('https://graph.facebook.com/'+process.env.WHATSAPP_API_VERSION+'/'+process.env.WHATSAPP_BUSINESS_ACCOUNT_ID+'?fields=health_status',{headers:h}).then(r=>r.json()).then(j=>{for(const e of j.health_status.entities)console.log(e.entity_type, e.can_send_message, (e.errors||[]).map(x=>x.error_code+': '+x.error_description).join(' | '))})"
```

Setiap baris yang `BLOCKED` disertai kode dan penyebabnya. Penyebab yang umum:

- `141006`: metode pembayaran WABA bermasalah. Tambahkan atau perbaiki kartu
  di **WhatsApp Manager → Account tools → Payment methods** (atau Billing &
  payments di Business Settings).
- `141010`: bisnis belum lolos verifikasi. Mulai di **Business Settings →
  Security Center / Business info → Business verification**.
- `131000`: profil bisnis belum lengkap. Isi Legal Name, Country, dan Website
  di **Business Settings → Business info**.

Kode `138024`/`138025` (SIP) hanya terkait fitur panggilan dan tidak
menghalangi pengiriman pesan. Status `LIMITED` dengan `141010` saja ternyata
belum cukup: pada 2026-12-13, setelah pembayaran dan profil dibereskan, kiriman
masih ditolak `131031` sampai verifikasi bisnis selesai. Setelah masalahnya beres, jalankan lagi perintah
di atas sampai baris `WABA` dan `BUSINESS` menjadi `AVAILABLE`, lalu ulangi
langkah 9.

**ngrok diblokir Windows Defender ("file contains a virus or potentially
unwanted software").** Defender kadang menandai `ngrok.exe` sebagai PUA. Jangan
mematikan Defender; pakai quick tunnel Cloudflare sebagai gantinya (tanpa akun):

```powershell
& "C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --no-autoupdate --url http://localhost:3000
```

Salin URL `https://<nama-acak>.trycloudflare.com` yang muncul, tunggu beberapa
detik sampai `<url>/health/ready` bisa dibuka, lalu daftarkan
`<url>/webhooks/whatsapp` sebagai Callback URL (langkah 6). URL ini berubah
setiap kali cloudflared dinyalakan ulang, sama seperti ngrok gratis.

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
