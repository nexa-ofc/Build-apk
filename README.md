# NEXA APK BUILDER

Dashboard APK Builder dengan desain neon-green / white / black seperti referensi, backend Node.js, dan build runner GitHub Actions.

## Fitur yang sudah dibuat

- Pemilih sumber horizontal: Website URL atau Upload ZIP.
- Input nama aplikasi.
- Panel Package & Version yang dapat dibuka/tutup dari tombol di samping nama aplikasi.
- Package name, version name, version code, minimum Android, dan orientasi.
- Upload ikon PNG/JPG/WEBP dengan pratinjau.
- Pilihan permission dengan ikon line-art dan toggle.
- Tombol BUILD APK berada di luar panel utama.
- Backend API untuk validasi input, upload, antrean build, status, riwayat, dan unduh APK.
- Workflow GitHub Actions dengan tiga tahap: prepare, build, dan publish.
- Project ZIP diekstrak dengan pemeriksaan path traversal, jumlah file, ukuran ekstraksi, dan symbolic link.
- Secret backend tidak diberikan ke job yang menjalankan Gradle dari proyek ZIP yang diunggah.

## Batasan versi awal

1. Mode Website menghasilkan aplikasi Android WebView. URL website harus HTTPS.
2. Mode ZIP ditujukan untuk proyek Android berbasis Gradle yang memiliki `settings.gradle[.kts]` atau `build.gradle[.kts]`. Build yang memerlukan konfigurasi khusus mungkin perlu penyesuaian.
3. Field metadata di mode ZIP diterapkan secara best-effort pada file Gradle konvensional. Proyek dengan konfigurasi flavor atau build script khusus perlu pemeriksaan manual.
4. Upload ikon diterapkan pada mode Website. Untuk mode ZIP, ikon launcher yang sudah berada di source project dipertahankan.
5. Daftar izin menambahkan deklarasi ke `AndroidManifest.xml`. Izin runtime dan integrasi fitur WebView tertentu (kamera, lokasi, pemilih file, notifikasi) masih perlu implementasi native tambahan sesuai kebutuhan aplikasi.
6. APK yang dihasilkan adalah **debug APK** yang ditandatangani dengan debug key otomatis Android Gradle Plugin. Signing release dengan keystore milik pengguna belum diaktifkan.
7. Penyimpanan metadata saat ini menggunakan JSON file dan satu instance backend. Untuk pemakaian publik/multi-user, ganti dengan database dan object storage, tambahkan autentikasi pengguna, kuota, dan kebijakan retensi.

## 1. Persiapan

- Node.js 20.11 atau lebih baru.
- Akun GitHub dan satu repository yang akan menyimpan source NEXA APK Builder.
- Backend yang dapat diakses melalui HTTPS oleh browser dan GitHub Actions.
- Storage persisten untuk direktori `storage/` dan `data/`.

## 2. Pasang backend

```bash
npm install
cp .env.example .env
```

Isi `.env`:

| Variabel | Isi |
|---|---|
| `PORT` | Port server, default `3000` |
| `GH_OWNER` | Username/organisasi pemilik repository builder |
| `GH_REPO` | Nama repository builder |
| `GH_REF` | Branch yang berisi workflow, biasanya `main` |
| `GH_WORKFLOW_FILE` | Default `build-apk.yml` |
| `GH_TOKEN` | Fine-grained token untuk repository tersebut |
| `PUBLIC_BASE_URL` | URL HTTPS publik backend, tanpa slash di akhir |
| `BUILDER_WEBHOOK_SECRET` | Secret acak panjang untuk komunikasi worker |
| `MAX_UPLOAD_MB` | Batas upload ZIP, default 100 MB |
| `DASHBOARD_PASSWORD` | Kata sandi dashboard; wajib diisi pada deployment publik |

Token GitHub sebaiknya dibatasi hanya ke repository builder dengan izin minimum yang dibutuhkan: **Actions: Read and write** dan **Contents: Read**. Jangan pernah menaruh token GitHub di file frontend atau mengirimkannya ke browser.

Buat nilai rahasia acak untuk `BUILDER_WEBHOOK_SECRET`, lalu simpan nilai yang sama pada backend dan GitHub Actions secret. Jangan menaruh nilai rahasia ini di source code.

## 3. Atur GitHub Actions

Commit seluruh isi proyek ini ke repository GitHub yang ditentukan pada `GH_OWNER` dan `GH_REPO`, termasuk file:

```text
.github/workflows/build-apk.yml
```

Di repository GitHub, tambahkan:

**Repository variable**

- `BACKEND_URL` = URL HTTPS backend, contoh `https://builder.example.com`

**Repository secret**

- `BUILDER_WEBHOOK_SECRET` = nilai yang sama dengan `.env` backend.

Pastikan Actions diizinkan berjalan pada repository tersebut.

## 4. Jalankan server

```bash
npm start
```

Buka `http://localhost:3000` untuk pengembangan lokal. GitHub Actions tidak dapat mengakses `localhost`; untuk build sungguhan `PUBLIC_BASE_URL` / `BACKEND_URL` harus mengarah ke backend HTTPS yang dapat dijangkau GitHub.

### Opsional: jalankan dengan Docker

```bash
docker compose up -d --build
docker compose logs -f
```

Compose mengikat port ke `127.0.0.1:3000`, sehingga deployment publik sebaiknya memakai reverse proxy HTTPS di depannya. Direktori `data/` dan `storage/` dipasang sebagai volume persisten.

## 5. Alur build

1. Dashboard mengirim konfigurasi dan file ke backend.
2. Backend memvalidasi data dan memanggil `workflow_dispatch`.
3. Job `prepare` mengambil input dari backend menggunakan worker secret.
4. Job `build` berjalan terpisah. Job ini tidak menerima worker secret dan mengompilasi APK.
5. Job `publish` mengirim APK kembali ke backend.
6. Dashboard memantau status dan menampilkan tombol download ketika APK tersedia.

## 6. Keamanan deployment

- Jangan publikasikan dashboard tanpa autentikasi. Isi `DASHBOARD_PASSWORD` dan gunakan HTTPS.
- Simpan direktori `storage/` dan `data/` pada persistent disk. Jangan gunakan filesystem sementara untuk deployment yang sering restart.
- Jangan menjalankan backend sebagai root.
- Batasi akses repository GitHub ke orang yang dipercaya.
- Proyek ZIP dapat berisi skrip Gradle yang menjalankan kode. Workflow memisahkan job build dari job yang menyimpan worker secret, tetapi tetap jalankan hanya proyek yang memang boleh diproses oleh servermu.
- Tambahkan database, object storage, kuota, batas antrean, audit log, dan kebijakan penghapusan file sebelum membuka layanan untuk pengguna lain.

## Struktur proyek

```text
nexa-apk-builder/
├── .github/workflows/build-apk.yml
├── android-template/          # Template WebView Android
├── public/                    # Dashboard HTML/CSS/JS
├── scripts/build_project.py   # Persiapan source dan kompilasi APK
├── server/                    # API, upload, workflow dispatch, status
├── data/                      # Metadata build (persistent)
├── storage/                   # ZIP, ikon, dan hasil APK (persistent)
├── .env.example
└── package.json
```
