# NEXA APK BUILDER

> Panduan pemasangan paling sederhana: buka [MULAI-DI-SINI.md](MULAI-DI-SINI.md) terlebih dahulu.

Dashboard APK Builder berbahasa Indonesia dengan gaya visual neon-green / white / black, backend Node.js, dan GitHub Actions. Pengaturan GitHub sekarang dilakukan melalui halaman **Setup** di dashboard; pemilik tidak perlu mengubah file kode atau `.env` untuk memasukkan username, repository, token, branch, maupun URL backend.

## Yang tersedia

- Dashboard responsif dengan pemilih sumber horizontal: Website URL atau Upload ZIP.
- Form Nama Aplikasi, Package Name, Version Name, Version Code, Minimum Android, dan Orientasi.
- Upload ikon aplikasi dengan preview.
- Pilihan izin aplikasi.
- Tombol **SETUP** di kiri atas (ikon roda gigi + label) membuka **Setup Build**. Tautan Setup juga menggunakan hash `#setupOverlay`, jadi tetap dapat dibuka langsung tanpa konfigurasi rewrite route khusus.
- Wizard admin saat pertama kali dibuka: buat kata sandi admin, lalu masuk.
- Form Setup untuk GitHub username/organisasi, repository template, branch, lokasi workflow, token, dan URL backend HTTPS.
- Tombol Uji Koneksi untuk memeriksa akun, repository, dan workflow.
- Tombol Simpan & Hubungkan yang otomatis memasang repository variable `BACKEND_URL` dan repository secret `BUILDER_WEBHOOK_SECRET` di GitHub Actions.
- Token GitHub disimpan terenkripsi menggunakan AES-256-GCM di backend, bukan di browser.
- Build queue, status, riwayat build, dan unduhan APK.
- Workflow memisahkan job pengambilan input, build Gradle, dan publikasi hasil. Worker secret tidak diberikan ke job yang menjalankan skrip Gradle dari ZIP proyek.

## Prasyarat satu kali

1. **Repository template GitHub** harus berisi seluruh source proyek ini, termasuk `.github/workflows/build-apk.yml` dan `scripts/build_project.py`. Repository inilah yang dipilih dalam halaman Setup. Contoh nama: `template-membuat-apk`.
2. **Backend Node.js** harus dijalankan pada hosting/server yang mendukung Node.js 22+ atau Docker (image runtime proyek memakai Node.js 26) dan mempunyai penyimpanan persisten untuk folder `data/` dan `storage/`.
3. Backend harus dapat dibuka melalui **URL HTTPS publik**. Endpoint pengecekan kesehatan tersedia di `/api/health`. GitHub Actions tidak dapat memanggil `localhost`, file lokal di HP, atau dashboard statis GitHub Pages. Jika dashboard hanya dipublikasikan sebagai frontend statis (misalnya deploy static-only), halaman dapat terlihat tetapi API Setup dan build tidak akan berfungsi sampai backend Node.js ini juga di-deploy dan dipasangkan pada origin yang sama.
4. Buat Fine-grained personal access token GitHub untuk repository template tersebut. Pilih hanya repository yang diperlukan dan berikan izin minimum berikut:
   - Contents: Read
   - Actions: Read and write
   - Secrets: Read and write
   - Variables: Read and write

   Izin Secrets diperlukan agar Setup dapat mengunggah secret runner terenkripsi ke GitHub. Izin Variables diperlukan untuk menulis URL backend. Izin Actions diperlukan untuk memanggil workflow dispatch. Lihat dokumentasi GitHub untuk [Actions secrets](https://docs.github.com/en/rest/actions/secrets), [Actions variables](https://docs.github.com/en/rest/actions/variables), dan [workflow dispatch](https://docs.github.com/en/rest/actions/workflows).

## Deploy backend tanpa mengedit source

### Opsi Docker

Di server yang mendukung Docker:

```bash
git clone <URL-REPOSITORY-TEMPLATE>
cd <FOLDER-REPOSITORY>
docker compose up -d --build
```

Compose menjalankan Node.js pada port `3000` dan menyimpan `data/` serta `storage/` pada volume folder proyek. Letakkan reverse proxy HTTPS di depan port tersebut, atau gunakan platform container yang menyediakan domain HTTPS dan volume persisten. Jangan menghapus volume `data/`: file ini menyimpan kata sandi admin, kunci enkripsi lokal, dan konfigurasi GitHub terenkripsi.

### Opsi Node.js langsung

```bash
npm install
npm run check
npm start
```

Perintah `npm run check` memeriksa sintaks backend, dashboard, dan skrip pembuat proyek.

Set `PORT` hanya bila hosting mengharuskannya. Batas upload opsional dapat disesuaikan melalui `MAX_UPLOAD_MB` (default 100 MB). Tidak ada GH_OWNER, GH_REPO, GH_TOKEN atau BUILDER_WEBHOOK_SECRET yang perlu ditulis ke `.env`; semuanya diisi melalui halaman Setup.

## Setup dari dashboard

1. Buka domain HTTPS dashboard.
2. Saat pertama kali dibuka, buat kata sandi admin minimal 12 karakter. Kata sandi ini melindungi seluruh dashboard.
3. Klik tombol **SETUP** di kiri atas. Tombol ini sekarang memiliki label yang terlihat, dan dapat dibuka langsung dengan menambahkan `#setupOverlay` pada alamat dashboard.
4. Isi Username/Organisasi GitHub dan Nama Repository template.
5. Isi Branch, biasanya `main`, dan lokasi workflow `.github/workflows/build-apk.yml`.
6. Tempel Fine-grained token yang memiliki izin minimum pada bagian Prasyarat.
7. Isi URL backend HTTPS yang sama dengan domain dashboard.
8. Tekan **UJI KONEKSI**. Pastikan akun, repository, dan workflow ditemukan.
9. Tekan **SIMPAN & HUBUNGKAN**. Dashboard akan memasang `BACKEND_URL` serta `BUILDER_WEBHOOK_SECRET` ke GitHub Actions secara otomatis.
10. Setelah Setup berhasil, tutup panel. Pilih sumber, lengkapi detail APK, lalu tekan **BUILD APK**.

Saat Setup diubah, token boleh dikosongkan untuk menggunakan token tersimpan. Bila token diganti, tempel token baru lalu simpan kembali.

## Alur build

1. Dashboard mengunggah konfigurasi dan file proyek ke backend.
2. Backend memvalidasi data, membuat build ID, dan memanggil `workflow_dispatch` pada repository template.
3. Job `prepare` mengambil konfigurasi dan file dari backend menggunakan secret worker.
4. Job `build` berjalan terpisah untuk membuat APK. Job ini tidak menerima worker secret.
5. Job `publish` mengirim APK atau status gagal ke backend.
6. Dashboard memperbarui status dan menawarkan unduhan setelah APK tersedia.

## Batasan yang perlu diketahui

- Mode Website menghasilkan aplikasi Android WebView dengan compileSdk/targetSdk 36. URL website harus HTTPS. Navigasi host asal serta pasangan `www`/non-`www` tetap di dalam aplikasi; tautan HTTPS ke host lain dibuka di browser sistem.
- Mode ZIP ditujukan untuk proyek Android Gradle yang mempunyai `settings.gradle[.kts]` atau `build.gradle[.kts]`. Proyek dengan flavor, plugin, SDK, atau konfigurasi khusus mungkin memerlukan penyesuaian.
- Metadata dalam proyek ZIP diterapkan secara best-effort pada file Gradle konvensional. Selalu periksa hasil build.
- Upload ikon didukung pada mode Website maupun ZIP; pada ZIP, ikon launcher modul aplikasi utama akan diarahkan ke ikon yang diunggah. Proyek ZIP multi-app atau konfigurasi ikon adaptif khusus tetap perlu diperiksa.
- Izin aplikasi ditambahkan ke AndroidManifest. Pada mode Website, izin Kamera, Mikrofon, dan Lokasi memiliki alur runtime consent di WebView jika dipilih. Formulir unggah pada website diteruskan ke pemilih file Android; tautan unduhan HTTPS dialihkan ke browser sistem. Izin Foto/Video, Notifikasi, Bluetooth, dan Getaran hanya menambahkan deklarasi manifest; fitur tersebut tetap memerlukan implementasi aplikasi/website yang sesuai. Checkbox tidak otomatis menciptakan fitur perangkat.
- Output saat ini adalah **debug APK** yang ditandatangani otomatis oleh Gradle sehingga dapat dipasang untuk pengujian/sideload. Ini belum release APK dengan keystore pribadi. Karena runner GitHub bersifat sementara, kunci debug dapat berbeda antar-build; untuk memasang versi baru di atas versi lama, pengguna mungkin perlu menghapus versi lama terlebih dahulu. Untuk distribusi produksi dan pembaruan tanpa uninstall, tambahkan Setup keystore release yang stabil.
- Penyimpanan memakai JSON files dan local persistent storage untuk satu instance. Sebelum membuka layanan untuk banyak pengguna, tambahkan database, object storage, akun pengguna, kuota, antrean terkelola, backup, retensi, serta penandatanganan release dengan keystore stabil.

## Keamanan

- Jangan membagikan token GitHub. Setup mengirim token langsung ke backend melalui HTTPS; token tidak dikirim ke JavaScript setelah tersimpan.
- Token dienkripsi di backend dengan AES-256-GCM. Kunci enkripsi lokal berada di `data/.master-key` dengan permission file terbatas. Backup `data/` secara aman dan jangan kehilangan folder ini saat migrasi.
- Gunakan HTTPS. Cookie admin bersifat HttpOnly dan SameSite Strict.
- Pertahankan volume `data/` dan `storage/`. Jika hilang, Setup dan riwayat build akan hilang; token terenkripsi tidak dapat dipulihkan tanpa kunci.
- Proyek ZIP dapat berisi skrip Gradle yang menjalankan kode. Workflow memisahkan job build dari job yang mempunyai worker secret, tetapi proses build tetap hanya untuk proyek yang boleh diproses oleh pemilik server.

## Struktur

```text
nexa-apk-builder/
├── .github/workflows/build-apk.yml
├── public/                    # Dashboard + Setup UI
├── scripts/build_project.py
├── server/index.js            # Auth, setup, enkripsi, GitHub API, build API
├── data/                      # Admin, kunci lokal, setup terenkripsi, metadata build
├── storage/                   # ZIP, ikon, APK
├── Dockerfile
├── docker-compose.yml
└── package.json
```
