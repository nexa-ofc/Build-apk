# Laporan Audit — NEXA APK BUILDER

Tanggal audit: 6 Desember 2026

## Pemeriksaan yang berhasil

- `node --check server/index.js`: lulus.
- `node --check public/app.js`: lulus.
- `python3 -m py_compile scripts/build_project.py scripts/test_build_project.py`: lulus.
- `python3 scripts/test_build_project.py`: 7/7 tes lulus.
- Workflow `.github/workflows/build-apk.yml` berhasil diparse oleh YAML parser.
- Pemeriksaan struktur job workflow: `prepare`, `build`, `publish` tersedia.
- Tidak ditemukan file `.env`, master key, atau konfigurasi token nyata di arsip.

Tes generator mencakup pembuatan proyek Website WebView, nama aplikasi dengan karakter khusus, izin runtime yang dipilih/tidak dipilih, proyek Android ZIP bersarang, metadata Gradle Groovy dan Kotlin DSL, serta penolakan ZIP path traversal dan nama entri duplikat.

## Yang belum dapat diuji di lingkungan audit ini

- Instalasi dependency npm gagal karena DNS ke `registry.npmjs.org` tidak tersedia (`EAI_AGAIN`). Karena itu tidak ada `package-lock.json` hasil resolusi yang dapat diverifikasi.
- Runtime audit lokal adalah Node.js 22.16.0; deklarasi proyek menerima Node.js 22+, dan image Docker memakai Node.js 26.
- Android SDK dan Gradle tidak terpasang pada lingkungan audit ini.
- Tidak ada GitHub Actions run nyata, sehingga belum ada APK hasil kompilasi dari runner.
- Tidak ada emulator atau perangkat Android yang dapat dipakai untuk uji instalasi, pembukaan aplikasi, login website, kamera, mikrofon, lokasi, unggah file, atau perilaku website.

## Batas dukungan saat ini

- Mode Website menghasilkan Android WebView dengan compileSdk/targetSdk 36, minimum Android sesuai pilihan, navigasi HTTPS host asal (termasuk pasangan `www`/non-`www`), form upload file, izin runtime Kamera/Mikrofon/Lokasi jika dipilih, tombol kembali, dan error/SSL handling.
- Tautan ke host HTTPS lain dan unduhan HTTPS dibuka dengan aplikasi browser sistem. Web Push, Web Bluetooth, background service, pembayaran khusus, dan download `blob:` tidak dijanjikan oleh template dasar.
- Mode ZIP ditujukan untuk proyek Android Gradle konvensional. Flavor/split APK, plugin native khusus, signing config wajib, version catalog yang kompleks, SDK tidak tersedia, atau skrip Gradle khusus bisa memerlukan penyesuaian.
- Workflow memeriksa zip alignment, tanda tangan APK, package name, version code/name, dan minimum SDK. Pemeriksaan ini tidak membuktikan seluruh fitur aplikasi berjalan pada setiap perangkat.
- Output saat ini adalah debug APK bertanda tangan debug. Untuk update tanpa uninstall dan distribusi produksi diperlukan keystore release yang stabil; setup keystore release belum termasuk dalam versi ini.

- Pengujian interaksi browser dengan Chromium tidak dapat dijalankan karena kebijakan lingkungan memblokir navigasi (`ERR_BLOCKED_BY_ADMINISTRATOR`); klik Setup belum diverifikasi melalui browser otomatis maupun perangkat fisik.

## Kesimpulan audit

Source, generator, dan struktur workflow lolos pemeriksaan statis serta tes generator. Proyek belum boleh disebut teruji end-to-end sampai dependency berhasil dipasang, workflow dijalankan pada repository GitHub yang benar, APK berhasil dibuat, dan APK dipasang serta diuji pada perangkat Android sasaran.

Tidak mungkin menjamin build selalu berhasil untuk URL atau ZIP sembarang. Sistem ini mengurangi kegagalan dengan validasi input, isolasi job, pemeriksaan APK, dan pelaporan error; sumber yang rusak atau membutuhkan konfigurasi khusus tetap dapat gagal dengan status yang ditampilkan.


## Pembaruan antarmuka mobile dan akses Setup

- Tombol kiri atas kini berupa tautan **SETUP** dengan ikon gear line-art dan label yang terlihat; klik membuka panel Setup dan URL memakai hash `#setupOverlay` agar tetap mendukung hosting statis/rewrites sederhana.
- Tautan Setup bisa dibuka langsung melalui `/#setupOverlay`; setelah login, panel Setup dibuka otomatis.
- CSS dashboard ditulis ulang dengan breakpoint mobile 520px dan 360px, safe-area insets, kontrol sumber yang tidak lagi memakan lebar horizontal kartu, tombol sentuh, dan setup sheet yang dapat di-scroll.
- Cache-busting query string diterapkan pada stylesheet dan script agar deployment terbaru tidak memakai aset UI lama dari cache browser.
- Pengujian statis tambahan: semua ID yang dirujuk JavaScript ditemukan di HTML; stylesheet berhasil diparse tanpa syntax error.
- Browser end-to-end tidak dapat dijalankan di lingkungan ini karena Chromium memblokir navigasi lokal (`ERR_BLOCKED_BY_ADMINISTRATOR`). Karena itu interaksi visual terakhir belum diklaim lulus di perangkat.
