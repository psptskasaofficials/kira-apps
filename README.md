# KIRA by KITAPANDU

Fondasi awal KIRA V1.0 — aplikasi belajar personal untuk siswa SD kelas 4–6 dan SMP kelas 7–9.

Tagline: **Belajar dengan tahu arahnya.**

## Struktur
- `apps/web`: antarmuka web React + Vite + TypeScript.
- `apps/api`: kerangka Cloudflare Worker.
- `docs/`: catatan arsitektur, prinsip UX, dan batas implementasi.

## Prasyarat
- Node.js >= 22.12
- pnpm >= 10

## Menjalankan aplikasi web
```bash
pnpm install
pnpm dev
```

## Menjalankan Worker lokal
```bash
pnpm --filter @kira/api dev
```

Endpoint pemeriksaan Worker: `GET /health`.

## Batas fondasi awal
Belum mencakup autentikasi, database/schema Supabase, integrasi AI Tutor, pembayaran, domain, secrets, maupun deployment produksi. Jangan menambahkan kredensial ke repository.
