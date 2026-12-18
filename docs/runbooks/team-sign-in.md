# Masuk dengan Google dan akun tim

Anggota tim masuk memakai akun Google (ADR 0004). Google hanya membuktikan
identitas; akses dan peran diberikan oleh administrator di gateway. Akun Google
yang belum diundang ditolak.

## 1. Buat OAuth client di Google

1. Buka https://console.cloud.google.com dan pilih atau buat satu project.
2. Buka **Google Auth Platform** (atau **APIs & Services → OAuth consent
   screen**), lalu isi nama aplikasi dan email dukungan.
3. Pilih audience:
   - **Internal** jika semua anggota memakai akun Google Workspace instansi.
   - **External** untuk akun Gmail biasa. Selama statusnya *Testing*, hanya
     alamat di daftar **Test users** yang bisa masuk; tambahkan semua anggota di
     sana, atau terbitkan aplikasinya (*Publish app*).
4. Buka **Clients → Create client**, pilih **Web application**.
5. Di **Authorized redirect URIs**, isi alamat berikut persis:
   - lokal: `http://localhost:3001/api/v1/auth/google/callback`
   - produksi: `https://<alamat halaman admin>/api/v1/auth/google/callback`
6. Simpan **Client ID** dan **Client secret**. Gateway hanya meminta scope
   `openid`, `email` dan `profile`.

Alamat yang dipakai adalah alamat halaman admin, bukan port API. Alamat tunnel
yang berubah-ubah tidak cocok.

## 2. Isi `.env`

```dotenv
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_REDIRECT_URL=http://localhost:3001/api/v1/auth/google/callback
```

Ketiganya harus diisi bersama, lalu API dinyalakan ulang. `GOOGLE_REDIRECT_URL`
harus sama persis dengan yang didaftarkan di Google, dan memakai `https` kecuali
di `localhost`. Jangan menaruh client secret di chat, tiket, atau git.

## 3. Buat administrator pertama

Jalankan migrasi (`npm run db:migrate`), lalu dengan `DATABASE_URL` yang sesuai:

```powershell
$env:ORGANIZATION_NAME = "<nama organisasi di gateway>"
$env:ADMIN_EMAIL = "<email akun Google>"
npm run admin:create
```

Buka `/login` di halaman admin dan masuk dengan akun itu. Anggota lain diundang
dari halaman **Tim**. Gateway tidak mengirim email undangan; beri tahu orangnya
sendiri.

Perintah yang sama memulihkan akses jika tidak ada administrator yang bisa masuk.

## Peran

| Peran | Akses |
| --- | --- |
| Administrator | Semua fitur, termasuk tim dan persetujuan campaign besar |
| Pengelola campaign | Kontak, campaign, template, laporan |
| Analis | Melihat campaign, kontak, template, laporan |
| Agen percakapan | Hanya membaca, membalas, dan membagi percakapan |

## Yang perlu diketahui

- Sesi berlaku 12 jam. Perubahan peran langsung berlaku pada sesi yang terbuka.
- Menonaktifkan anggota mengembalikan percakapannya yang masih terbuka ke
  "Belum ditangani", supaya anggota lain bisa mengambilnya.
- Menonaktifkan anggota langsung mengakhiri semua sesinya. Menonaktifkan akun
  Google saja **tidak** mengakhiri sesi di gateway.
- Setelah masuk pertama kali, anggota dikenali dari ID akun Google, bukan email.
  Jika akunnya diganti, nonaktifkan anggota itu lalu undang lagi.
- Administrator aktif terakhir tidak bisa diturunkan atau dinonaktifkan.
  Undangan yang belum dipakai tidak dihitung.
- Percobaan masuk dibatasi 20 permintaan per menit per alamat dan 120 secara
  keseluruhan. Di produksi, proxy di depan halaman admin harus menambahkan
  alamat pengguna ke `X-Forwarded-For`; tanpa itu semua orang berbagi satu batas.
- Undangan, perubahan peran, penonaktifan, masuk dan keluar tercatat di
  `AuditLog` sebagai `team.member.*`.

## Masalah umum

| Gejala | Penyebab |
| --- | --- |
| `redirect_uri_mismatch` di halaman Google | `GOOGLE_REDIRECT_URL` berbeda dengan yang didaftarkan, termasuk port dan `http`/`https` |
| `access_denied` di halaman Google | Aplikasi masih *Testing* dan alamatnya belum ada di **Test users** |
| "Akun Google ini tidak bisa dipakai" | Belum diundang, sudah dinonaktifkan, atau akun lain terpilih. Alasannya ada di log API: `google_sign_in_refused` |
| "Google atau gateway sedang bermasalah" | Lihat `google_sign_in_failed` di log API: `invalid_client` berarti client ID atau secret salah, `no_active_sender` berarti belum ada sender aktif |
| "Proses masuk sudah kedaluwarsa" | Lebih dari 10 menit, atau dibuka dari browser atau alamat lain (misalnya `127.0.0.1`, bukan `localhost`) |
