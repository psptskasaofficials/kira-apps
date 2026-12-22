# QA KIRA — Respons Belajar & Latihan Seluruh Card

Tanggal pengujian: 2026-12-22  
Environment: Preview aktif  
URL yang diuji: https://feat-kira-response-playgroun.kira-web-bd2.pages.dev/  
Status: **FAIL — checkpoint belum layak merge**

> Catatan URL: alamat instruksi `https://feat-kira-response-playground.kira-web-bd2.pages.dev/` mengembalikan Deployment Not Found saat dicek. Pengujian dilakukan pada alias aktif yang tercantum di atas.

## Cakupan

Total **26 interaksi Q/A** pada empat card, masing-masing diuji dalam Belajar dan Latihan.

| Card | Belajar | Latihan | Total |
|---|---:|---:|---:|
| Pecahan | 4 interaksi (+1 blocked) | 6 | 10 |
| Bilangan sampai 10.000 | 3 | 5 | 8 |
| Ide pokok paragraf | 2 | 2 | 4 |
| Urutan peristiwa | 2 | 2 | 4 |
| **Total** | **11** | **15** | **26** |

## Temuan yang lulus

- Regresi pecahan pizza: jawaban `1/4` dikenali benar.
- Nilai tempat: nilai angka 2 pada 4.271, yaitu 200, dinilai benar dan tidak tercampur dengan soal sebelumnya.
- Feedback untuk jawaban salah sering relevan dan umumnya tidak membocorkan jawaban.
- Mode Latihan secara umum dapat melanjutkan aktivitas dengan baik.

## Temuan gagal / bug

### 1. Pengulangan dan ketidaksesuaian aktivitas — prioritas kritis

- UI mengulang soal yang sama.
- Teks KIRA kadang membahas soal berbeda dari aktivitas yang sedang terlihat.
- Kasus paling menonjol: Belajar Pecahan terkunci empat kali pada perbandingan 1/2 dan 1/4.
- Kriteria perbaikan: setiap respons harus merujuk ke activity_id dan prompt yang benar-benar sedang aktif; aktivitas hanya berubah ketika API mengirim aktivitas berikutnya yang valid.

### 2. Sinkronisasi sesi — prioritas kritis

- Pada Pecahan Latihan Q6, setelah jawaban follow-up “lebih kecil”, API menampilkan pesan: “Aktivitas tidak cocok dengan sesi ini. Muat ulang sesi agar soal dan konteks kembali sinkron.”
- Kriteria perbaikan: activity_id, stage, dan current_activity harus konsisten dari awal sampai akhir transisi; kegagalan 409 tidak boleh meninggalkan UI dengan aktivitas lama yang masih bisa dikirim.

### 3. Feedback generik / inkonsisten — prioritas tinggi

- Respons seperti “Terima kasih, jawabanmu sudah sesuai…” muncul berulang tanpa penguatan konsep yang spesifik.
- Ada follow-up yang membingungkan setelah murid menjawab benar.
- Kriteria perbaikan: feedback menyebut unsur jawaban atau konsep yang relevan, sesuai hasil evaluator, dan tidak mengajukan pertanyaan tentang soal sebelumnya setelah UI berganti soal.

### 4. Jawaban parsial diterima penuh — prioritas kritis

- Temuan sebelumnya menunjukkan alasan yang belum lengkap berisiko lolos sebagai jawaban benar.
- Kriteria perbaikan: status correct hanya jika kunci jawaban dan seluruh syarat rubrik yang diwajibkan terpenuhi. Jawaban parsial harus tetap partial dan mendapat petunjuk untuk melengkapi alasan/bukti.

## Persyaratan verifikasi ulang

1. Ulangi seluruh 26 interaksi pada empat card, pada mode Belajar dan Latihan.
2. Uji sedikitnya dua variasi ungkapan jawaban benar dan satu miskonsepsi untuk tiap card.
3. Pastikan UI dan teks tutor selalu merujuk aktivitas aktif yang sama.
4. Pastikan jawaban partial/incorrect di Latihan tetap pada aktivitas yang sama dengan petunjuk spesifik.
5. Pastikan jawaban correct memajukan aktivitas secara tepat dan tidak menampilkan feedback soal lama.
6. Pastikan tidak ada 409 mismatch pada transisi aktivitas maupun jawaban follow-up.
7. Uji regresi `1/4` dan nilai tempat 4.271.
8. Catat hasil aktual dan bukti per skenario sebelum checkpoint dinyatakan siap merge.

## Batas perubahan

Pengujian ini tidak mengubah kode, konfigurasi, database, Cloudflare, atau Production. Seluruh perbaikan berikutnya harus dilakukan di branch Preview `feat/kira-response-playground`.
