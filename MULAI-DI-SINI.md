# MULAI DI SINI — NEXA APK BUILDER

Panduan ini untuk pemasangan pertama kali. Setelah selesai, konfigurasi GitHub dilakukan dari tombol **SETUP** di kiri atas dashboard. Tidak perlu mengedit file kode untuk mengganti username, repository, token, atau branch.

## 1. Push source ke GitHub

1. Buat repository GitHub untuk proyek ini, misalnya `template-membuat-apk`.
2. Upload/push **seluruh isi folder proyek** ke branch `main`.
3. Pastikan file berikut ada di repository:
   - `.github/workflows/build-apk.yml`
   - `scripts/build_project.py`
   - `server/index.js`
   - `public/index.html`

Repository ini menjadi repository template yang akan menjalankan GitHub Actions.

## 2. Jalankan dashboard dan backend

NEXA APK BUILDER bukan situs statis. Hosting frontend statis saja (termasuk deploy static-only) tidak dapat menjalankan Node.js API, menerima upload ZIP, menyimpan riwayat, atau menerima APK dari runner. Backend Node.js harus berjalan sebagai layanan persisten.

Jalankan Docker Compose pada server/hosting yang mendukung Docker:

```bash
git clone <URL-REPOSITORY-KAMU>
cd <FOLDER-REPOSITORY>
docker compose up -d --build
```

Hubungkan port `3000` ke domain HTTPS melalui reverse proxy atau platform container yang menyediakan HTTPS. Buka domain tersebut di browser. Contoh bentuk URL: `https://builder.domain-kamu.tld`.

Backend dan dashboard disajikan dari aplikasi yang sama. URL tersebut nantinya dimasukkan ke kolom **URL Backend HTTPS** pada Setup.

## 3. Buat admin dashboard

Pada pembukaan pertama, buat kata sandi admin minimal 12 karakter. Simpan kata sandi itu dengan aman. Setelah login, Setup Build akan terbuka otomatis.

## 4. Hubungkan GitHub dari tombol **SETUP**

Isi bagian berikut:

| Kolom | Isi |
|---|---|
| Username / Organisasi | Username pemilik repository GitHub |
| Nama Repository | Nama repository yang baru di-push, misalnya `template-membuat-apk` |
| Branch | `main` jika menggunakan branch utama bernama main |
| File Workflow | `.github/workflows/build-apk.yml` |
| Token GitHub | Fine-grained personal access token untuk repository tersebut |
| URL Backend HTTPS | Domain HTTPS dashboard/backend yang sedang dibuka |

Fine-grained token hanya perlu diberi akses ke repository template ini dengan izin:

- Contents: Read
- Actions: Read and write
- Secrets: Read and write
- Variables: Read and write

Tekan **UJI KONEKSI**, lalu **SIMPAN & HUBUNGKAN**. Backend memasang variable `BACKEND_URL` dan secret `BUILDER_WEBHOOK_SECRET` ke repository Actions secara otomatis.

## 5. Build APK

Setelah koneksi berstatus siap:

1. Pilih Website URL atau Upload ZIP.
2. Isi Nama Aplikasi.
3. Buka panah di kanan Nama Aplikasi untuk mengisi Package Name, Version Name, Version Code, Minimum Android, dan Orientasi.
4. Pilih ikon aplikasi dan izin yang memang diperlukan.
5. Tekan **BUILD APK**.
6. Tunggu status berubah menjadi berhasil. Unduhan muncul pada bagian Build Terakhir.

## Jangan hilangkan data server

Simpan folder `data/` dan `storage/` pada penyimpanan persisten. Folder `data/` berisi akun admin, token GitHub terenkripsi, dan kunci enkripsinya. Folder `storage/` berisi file upload dan hasil APK. Jangan menghapus atau mengganti salah satu folder saat memperbarui aplikasi.

## Batas saat ini

- Hasil build adalah debug APK yang ditandatangani otomatis agar dapat dipasang untuk pengujian. Kunci debug dapat berbeda antar-runner; untuk memasang versi baru di atas versi lama, mungkin perlu menghapus versi lama. Untuk distribusi produksi dan pembaruan tanpa uninstall, diperlukan keystore release yang stabil.
- Website URL dibuat sebagai pembungkus Android WebView dan harus HTTPS.
- Upload ZIP ditujukan untuk proyek Android Gradle yang valid.
- Checkbox izin hanya mengatur entri permission manifest. Izin tersebut tidak otomatis membuat fitur kamera, mikrofon, lokasi, Bluetooth, atau notifikasi; aplikasi tetap harus mengimplementasikan fiturnya secara transparan dan meminta persetujuan pengguna.
