# NEXA APK BUILDER — Arsitektur

## Tujuan
Dashboard web menjadi satu-satunya antarmuka konfigurasi. Pemilik mengatur GitHub satu kali melalui ikon Setup; setelah terhubung, build berikutnya tidak memerlukan perubahan source atau `.env`.

## Komponen
- `public/`: dashboard utama, autentikasi pertama kali, dan wizard Setup GitHub.
- `server/`: autentikasi admin, enkripsi token, penyimpanan konfigurasi, validasi input, GitHub REST API, dan API status build.
- `data/`: file keamanan, kunci enkripsi lokal, konfigurasi setup terenkripsi, dan metadata build.
- `storage/`: ZIP sumber, ikon, serta APK hasil build.
- `.github/workflows/build-apk.yml`: workflow `workflow_dispatch` dengan job prepare/build/publish.
- `scripts/build_project.py`: membuat template WebView Android target API 36 atau menyiapkan proyek Android Gradle konvensional dari ZIP, dengan validasi ekstraksi, metadata, manifest, dan ikon.

## Setup GitHub
1. Admin login melalui cookie HttpOnly.
2. Admin memasukkan owner/repository, ref, workflow file, token, dan URL HTTPS backend.
3. Backend memeriksa akses repository, file workflow, dan pemicu `workflow_dispatch` menggunakan token yang diberikan.
4. Backend meng-enkripsi token dengan AES-256-GCM dan menyimpannya pada `data/setup.json`.
5. Backend mengambil GitHub Actions public key, mengenkripsi `BUILDER_WEBHOOK_SECRET` memakai libsodium sealed box, lalu membuat/memperbarui secret repository.
6. Backend membuat/memperbarui repository variable `BACKEND_URL`.
7. Token tetap berada di server dan tidak dikirimkan kembali ke browser.

## Alur build
1. Browser mengirim multipart form ke `/api/builds`.
2. Backend memvalidasi metadata dan file; membuat UUID; dispatch workflow dengan input `build_id`.
3. Workflow `prepare` menggunakan `BACKEND_URL` dan `BUILDER_WEBHOOK_SECRET` untuk mengambil file dan metadata.
4. Workflow `build` mengompilasi Android. Job ini tidak diberi worker secret.
5. Workflow memeriksa alignment, tanda tangan APK, package name, version code/name, dan minimum SDK sebelum publikasi. Job `publish` mengunggah APK atau status gagal ke backend.
6. Browser memantau status dan mengunduh APK melalui endpoint admin.

## Batas kepercayaan
- GitHub token hanya di backend. Token dienkripsi pada disk dengan kunci di `data/.master-key`.
- Worker secret hanya dimiliki backend dan GitHub Actions secret. Job build yang menjalankan Gradle tidak menerima secret itu.
- `data/` dan `storage/` wajib persistent dan backup sebagai satu set.
- HTTPS diwajibkan karena token dan file proyek dikirim antara browser dan backend.

## Catatan deployment
GitHub Pages saja tidak cukup karena aplikasi memerlukan Node API, upload file, penyimpanan persisten, dan endpoint callback yang bisa diakses runner GitHub. Deploy container/Node backend di host HTTPS. Dashboard disajikan oleh backend yang sama.

## Kualitas dan batas hasil
- Workflow hanya menandai sukses setelah APK lolos `zipalign`, `apksigner`, dan pemeriksaan package/version/minimum SDK. Ini memverifikasi struktur serta identitas paket, bukan seluruh perilaku website atau aplikasi pada semua perangkat.
- Mode Website mendukung navigasi HTTPS dalam host asal (termasuk pasangan `www`/non-`www`), file chooser, dan permintaan izin kamera, mikrofon, serta lokasi yang dipilih pengguna. Tautan HTTPS ke host lain dibuka melalui aplikasi browser sistem.
- Hasil standar adalah debug APK, bukan release APK dengan keystore stabil. Build ulang dapat memerlukan uninstall sebelum install ulang.
- Tidak ada jaminan build sukses untuk ZIP Gradle rusak/khusus, dependency yang tidak tersedia, atau website dengan fitur yang tidak didukung WebView.


## Navigation Setup and mobile UI

The visible top-left `SETUP` anchor opens the Setup dialog through client-side navigation (`#setupOverlay`). The hash route is hosting-friendly and can be bookmarked as `/#setupOverlay`; after authentication the app opens the Setup dialog automatically. The dashboard CSS uses mobile-first breakpoints, safe-area insets, and full-width source cards with compact arrow controls.
