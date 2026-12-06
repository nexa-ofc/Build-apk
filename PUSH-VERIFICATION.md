# Pemeriksaan sebelum push

Pemeriksaan dilakukan terhadap `nexa-ofc/Build-apk`, branch `main`, commit `ba463922e6648e45e458998748b1aae890747647`.

- `package.json` pada repository saat diperiksa: versi `1.0.0`.
- `package.json` pada arsip source ini: versi `1.2.0`.
- Semua 13 file utama yang dibandingkan memiliki Git blob SHA berbeda dari versi branch `main` saat pemeriksaan.
- Arsip ini juga memuat file tambahan, termasuk `CHANGELOG.md`, `VALIDATION-REPORT.md`, `MULAI-DI-SINI.md`, test dashboard, dan test generator.

Jalankan `bash push-termux.sh` dari folder hasil ekstrak di Termux. Script akan:
1. Memastikan source adalah versi 1.2.0.
2. Clone branch `main`.
3. Menampilkan ringkasan perubahan.
4. Membatalkan proses bila tidak ada perubahan staged.
5. Commit dan push.
6. Membandingkan commit lokal dengan SHA branch remote setelah push.

Token diminta secara tersembunyi dan tidak ditulis ke URL Git atau file source. Token perlu izin Contents: Read and write. Gunakan token dengan izin Workflows: Read and write jika perubahan mencakup workflow Actions.

Catatan: hasil perbandingan ini merekam kondisi repository saat pemeriksaan; commit remote dapat berubah jika ada push lain.
