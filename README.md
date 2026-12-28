# Web Shortlink Cloudflare

Web shortlink pribadi berbasis **Cloudflare Workers + D1**.

## Fitur

- Dashboard admin di `/admin`
- Login memakai token rahasia `ADMIN_TOKEN`
- Slug custom, misalnya `/sinta`, atau slug acak otomatis
- Edit dan hapus shortlink
- Statistik jumlah klik
- Tombol salin shortlink
- Redirect `302` ke URL tujuan

## Struktur

- `src/index.js` — aplikasi Cloudflare Worker dan dashboard
- `schema.sql` — tabel database D1
- `wrangler.toml` — konfigurasi Worker dan binding D1
- `test/worker.test.js` — pengujian otomatis

## Deploy ke Cloudflare

Prasyarat: akun Cloudflare dan Node.js.

1. Install Wrangler dan login:

   ```sh
   npm install
   npx wrangler login
   ```

2. Buat database D1:

   ```sh
   npm run db:create
   ```

3. Salin `database_id` dari hasil perintah di atas ke `wrangler.toml`, mengganti `GANTI_DENGAN_DATABASE_ID`.

4. Buat tabel di database remote:

   ```sh
   npm run db:init:remote
   ```

5. Simpan token admin sebagai secret. Gunakan token panjang dan acak:

   ```sh
   npm run secret:admin
   ```

6. Deploy:

   ```sh
   npm run deploy
   ```

Setelah deploy, buka URL `workers.dev` yang diberikan Cloudflare, lalu masuk ke `/admin` dan login dengan token admin.

## Memakai domain sendiri

Domain harus sudah aktif di akun Cloudflare yang sama. Di `wrangler.toml`, aktifkan bagian routes dan ganti domainnya, misalnya:

```toml
[[routes]]
pattern = "link.domainkamu.com"
custom_domain = true
```

Lalu jalankan lagi:

```sh
npm run deploy
```

Shortlink kemudian berbentuk `https://link.domainkamu.com/sinta`.

## Menjalankan lokal

```sh
cp .dev.vars.example .dev.vars
npm run db:init:local
npm run dev
```

Ganti isi `ADMIN_TOKEN` di `.dev.vars` sebelum menjalankan lokal. File `.dev.vars` sudah masuk `.gitignore`.

## Pengujian

```sh
npm test
```

## Keamanan

- Jangan membagikan `ADMIN_TOKEN`.
- Jangan memasukkan token ke Git atau chat.
- Hanya URL `http://` dan `https://` yang diterima sebagai tujuan.
- Slug `admin`, `api`, `login`, dan `logout` tidak dapat dipakai karena dipakai sistem.
