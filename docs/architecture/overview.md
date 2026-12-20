# Gambaran Arsitektur Awal KIRA

## Komponen
- Web client: React, Vite, TypeScript.
- API edge: Cloudflare Worker sebagai kerangka endpoint.
- Backend data dan autentikasi: belum dibuat pada tahap fondasi ini.

## Prinsip
1. Area Anak dan Area Orang Tua harus dipisahkan dari sisi pengalaman dan hak akses.
2. Data setiap profil anak harus terisolasi.
3. AI Tutor mendampingi proses belajar, bukan menggantikan proses berpikir anak.
4. Bukti latihan dengan bantuan AI dibedakan dari evaluasi mandiri.
5. Kredensial dan secrets tidak boleh disimpan di repository.

## Belum diputuskan / belum diimplementasikan
- Skema dan kebijakan akses Supabase.
- Alur autentikasi keluarga dan PIN profil anak.
- Integrasi AI Tutor, STT, dan TTS.
- Pembayaran, notifikasi, dan pengelolaan paket.
- Strategi deployment dan domain produksi.
