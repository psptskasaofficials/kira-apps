# Stimulus Manager — KIRA V1.0

## Tujuan
Menyediakan satu kontrak stimulus visual yang dapat digunakan bersama oleh mode Belajar dan Latihan, tanpa menyamakan tujuan pedagogis keduanya.

## Status implementasi pada Preview
- Renderer bersama tersedia untuk visualisasi terstruktur yang sudah ada dan aset gambar yang sudah lolos validasi.
- Visual pecahan saat ini dipakai melalui kontrak stimulus yang sama di Belajar dan Latihan.
- API membawa metadata media pada payload konten Belajar; aktivitas Latihan dapat membawa metadata media pada objek aktivitas.
- Aset gambar eksternal/AI belum otomatis dicari atau dibuat oleh backend. Belum ada image-generation provider/model yang dikonfigurasi di Worker. Jangan menganggap kemampuan tersebut sudah aktif hanya karena renderer mendukung kontraknya.

## Kontrak media
Objek media gambar menggunakan:
- `kind: image`
- `origin: curated_source | ai_generated`
- `url`, `alt`, optional `caption`
- `review_status: pending | approved | rejected`

Untuk `curated_source`, metadata sumber wajib mencakup judul, URL HTTPS, lisensi, dan atribusi.
Untuk `ai_generated`, metadata generasi wajib mencakup prompt, model, reviewer, dan waktu peninjauan.
Renderer hanya menampilkan media berstatus approved dan URL aman (HTTPS atau path lokal relatif yang tidak diawali //). Media yang tidak lengkap/tidak tervalidasi tidak ditampilkan.

## Alur yang dituju
1. Stimulus Manager menerima kompetensi, indikator, jenjang, tujuan aktivitas, dan konteks.
2. Sistem memilih aset pustaka/sumber tepercaya atau meminta generator gambar membuat draf.
3. Setiap draf melewati pemeriksaan relevansi, ketepatan konsep, keterbacaan, kesesuaian usia, keamanan, hak penggunaan, dan atribusi.
4. Hanya aset approved yang boleh masuk ke aktivitas murid.
5. Aset approved dapat digunakan ulang; variasi latihan harus tetap menjaga kesetaraan tingkat kesulitan dan indikator.

## Batas keselamatan dan kualitas
- Gambar AI tidak boleh menjadi sumber fakta tunggal atau kunci jawaban.
- Diagram matematika harus diperiksa proporsi, jumlah bagian, label, dan relasi matematisnya.
- Stimulus Bahasa Indonesia harus menyediakan teks/bukti yang benar-benar diperlukan; jangan meminta kesimpulan yang tidak didukung stimulus.
- Gambar eksternal tidak boleh diambil dari URL tanpa lisensi/atribusi yang dapat diverifikasi.
- Prompt generator tidak boleh memuat data pribadi anak.
- Belajar menggunakan visual untuk membangun konsep; Latihan menggunakan visual sebagai konteks penerapan/transfer.

## Pekerjaan berikutnya
- Pilih dan verifikasi provider/model image generation yang tersedia pada Cloudflare Workers AI atau layanan yang disetujui.
- Bangun pencarian katalog sumber berlisensi dengan allowlist dan penyimpanan metadata lisensi.
- Tambahkan antrean review admin/editor untuk gambar AI dan gambar sumber.
- Tambahkan pengujian visual dan pedagogis per kompetensi sebelum media dipublikasikan.
