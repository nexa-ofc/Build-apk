# Arsitektur NEXA APK Builder

## Komponen

- **Browser dashboard:** hanya mengirim konfigurasi dan file ke backend; tidak menyimpan GitHub token.
- **Node.js API:** memvalidasi input, menyimpan file, menyimpan status, dan memicu workflow.
- **GitHub Actions prepare:** mengambil file dari backend dengan worker secret.
- **GitHub Actions build:** menjalankan Android Gradle build tanpa worker secret.
- **GitHub Actions publish:** mengirim APK hasil ke backend menggunakan worker secret setelah proses Gradle selesai.
- **Storage:** menyimpan ZIP sumber, ikon, metadata, dan APK.

## Status

`queued` → `running` → `success` atau `failed`.

## Alasan pemisahan job

Source ZIP bisa berisi Gradle build script yang menjalankan kode pada runner. Karena itu worker secret tidak diekspor ke job kompilasi. Job dengan secret hanya menyiapkan input atau menerbitkan APK, dan tidak menjalankan Gradle dari file upload.

## Kontrak API ringkas

Dashboard:

- `GET /api/config`
- `GET /api/builds`
- `POST /api/builds` (multipart: `config`, optional `sourceZip`, optional `appIcon`)
- `GET /api/builds/:id`
- `GET /api/builds/:id/download`

GitHub Actions worker (semua memerlukan `Authorization: Bearer BUILDER_WEBHOOK_SECRET`):

- `GET /api/worker/builds/:id/input`
- `GET /api/worker/builds/:id/source`
- `GET /api/worker/builds/:id/icon`
- `POST /api/worker/builds/:id/status`
- `POST /api/worker/builds/:id/result`
- `POST /api/worker/builds/:id/fail`
