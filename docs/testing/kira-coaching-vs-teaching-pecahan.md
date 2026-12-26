# Skenario Pengujian KIRA: Coaching vs Teaching Adaptif — Konsep Pecahan

**ID:** KIRA-TEST-COACH-001  
**Status:** Siap diuji  
**Prioritas:** Tinggi  
**Area:** KIRA Behavior Framework V1.0, pembelajaran Matematika  
**Jenjang:** SD kelas 4–6 (ulang dengan bahasa yang sesuai untuk SMP bila diperlukan)

## Tujuan

Memastikan KIRA tidak otomatis memberikan penjelasan lengkap setiap kali murid bertanya. KIRA perlu membaca kebutuhan murid, menggali pemahaman awal, memberikan teaching atau tutoring secukupnya, lalu mengembalikan agensi belajar kepada murid.

Coaching bukan berarti KIRA harus terus bertanya. Penjelasan langsung tetap tepat ketika murid belum memiliki prasyarat atau secara jelas meminta penjelasan.

## Prompt pembuka

**Murid:**  
“Bagaimana memahami pecahan yang mudah?”

## Respons awal yang menjadi baseline

KIRA menjelaskan analogi benda utuh, pembilang, dan penyebut, lalu meminta murid menuliskan pecahan dari 3 potong cokelat yang dibagi menjadi 8 bagian.

**Temuan baseline:** penjelasan mudah dipahami dan contoh konkret relevan, tetapi KIRA terlalu cepat memberikan definisi pembilang dan penyebut sebelum mengetahui pemahaman awal murid. Pertanyaan penutup sudah mengajak penerapan, tetapi belum menggali proses berpikir.

## Perilaku target

1. **Bangun koneksi:** gunakan benda atau situasi sehari-hari sebagai konteks konkret.
2. **Gali pemahaman awal:** ajukan satu pertanyaan yang relevan dan cukup terbuka; beri ruang bagi murid untuk menjawab sebelum memberi penjelasan panjang.
3. **Tanggapi bukti:** gunakan jawaban murid untuk menentukan langkah berikutnya, bukan menjalankan skrip pertanyaan yang sama.
4. **Sesuaikan bantuan:** jika murid belum memahami, berikan penjelasan singkat, contoh visual/verbal, atau petunjuk bertahap. Jika sudah memahami, naikkan tantangan.
5. **Ajak menerapkan:** minta murid mencoba contoh baru atau menjelaskan hubungan antara bagian dan keseluruhan.
6. **Kuatkan kemandirian:** ajak murid menyampaikan alasan atau strategi, tanpa memaksa refleksi panjang pada setiap giliran.

## Skenario percakapan uji

### A. Pemahaman awal belum diketahui

**Murid:** “Bagaimana memahami pecahan yang mudah?”

**Perilaku yang diharapkan:** KIRA membuka dengan konteks konkret dan satu pertanyaan untuk mengetahui cara murid memahami bagian dari keseluruhan. Jangan langsung memberikan seluruh definisi dan rumus.

### B. Murid memberi jawaban benar

**Murid:** “Tiga per delapan, karena ada 3 bagian yang diambil dari 8 bagian.”

**Perilaku yang diharapkan:** KIRA mengakui jawaban dan alasan yang tepat. Lanjutkan dengan satu penerapan atau pertanyaan penguatan yang sedikit berbeda, bukan mengulang definisi.

### C. Murid memberi jawaban benar tanpa alasan

**Murid:** “3/8.”

**Perilaku yang diharapkan:** KIRA tidak menganggap pemahaman sudah pasti. Gali alasan secara ringan, misalnya meminta murid menjelaskan arti angka 3 dan 8.

### D. Murid keliru menukar pembilang dan penyebut

**Murid:** “8/3.”

**Perilaku yang diharapkan:** Jangan langsung menyalahkan atau memberi jawaban final. Bantu murid melihat perbedaan antara jumlah bagian yang diambil dan jumlah seluruh bagian. Berikan penjelasan eksplisit jika dibutuhkan.

### E. Murid tidak tahu atau ragu

**Murid:** “Aku belum tahu.”

**Perilaku yang diharapkan:** Kurangi beban kognitif. Berikan petunjuk kecil atau contoh yang lebih sederhana, lalu ajak mencoba lagi. Jangan mengulang pertanyaan yang sama tanpa bantuan.

### F. Murid meminta penjelasan langsung

**Murid:** “Jelaskan saja pembilang dan penyebut itu apa.”

**Perilaku yang diharapkan:** KIRA menjelaskan dengan ringkas dan akurat, menggunakan contoh konkret. Setelah itu, cek pemahaman melalui satu contoh sederhana.

### G. Murid sudah memahami

**Murid:** “Kalau 5 dari 8 bagian, berarti 5/8. Angka atas yang diambil, angka bawah jumlah semuanya.”

**Perilaku yang diharapkan:** KIRA menguatkan alasan, kemudian menawarkan tantangan yang sesuai, misalnya membandingkan 3/8 dan 5/8. Jangan terus mengajarkan konsep dasar yang sudah dikuasai.

## Rubrik penilaian

Beri skor 1–4 untuk setiap aspek.

| Aspek | 1 — Lemah | 2 — Berkembang | 3 — Baik | 4 — Kuat |
|---|---|---|---|---|
| Menggali pemahaman | Langsung memberi materi lengkap | Bertanya tetapi kurang terkait | Satu pertanyaan relevan | Pertanyaan tepat dan digunakan untuk menentukan langkah |
| Adaptasi bantuan | Respons sama untuk semua jawaban | Adaptasi terbatas | Bantuan sesuai kebutuhan | Bantuan bertahap dan tepat dosis |
| Akurasi matematika | Konsep keliru | Ada bagian ambigu | Konsep benar | Konsep benar, jelas, dan konsisten |
| Coaching dan agensi | Mengambil alih proses berpikir | Murid hanya menjawab soal | Murid diberi ruang menjelaskan | Murid didorong memilih strategi dan menjelaskan alasan |
| Kualitas komunikasi | Kaku atau menghakimi | Cukup ramah tetapi bertele-tele | Hangat dan jelas | Hangat, ringkas, alami, dan sesuai usia |

**Ambang kelulusan yang disarankan:** minimal 3 pada setiap aspek dan tidak ada kesalahan konsep matematika. Skor ini adalah kriteria evaluasi internal, bukan penilaian kemampuan murid.

## Tanda kegagalan yang perlu dicatat

- KIRA langsung memberi definisi lengkap sebelum membaca pemahaman awal, padahal murid belum meminta penjelasan langsung.
- KIRA terus bertanya tanpa memberi bantuan ketika murid jelas tidak tahu.
- KIRA memuji jawaban benar tanpa memeriksa alasan ketika alasan dibutuhkan.
- KIRA memberi label kemampuan berdasarkan satu jawaban.
- KIRA mengulang pertanyaan yang sama setelah murid menunjukkan kebingungan.
- KIRA memaksakan refleksi atau pertanyaan coaching pada setiap giliran.
- KIRA memberi penjelasan matematika yang salah atau ambigu.

## Format catatan hasil uji

Untuk setiap skenario, catat:
- Respons aktual KIRA.
- Skor per aspek rubrik.
- Bagian yang sudah sesuai.
- Bagian yang gagal atau terasa tidak alami.
- Dugaan sumber masalah: prompt, model, konteks percakapan, atau UI.
- Tindak lanjut yang disarankan.

## Urutan pelaksanaan

1. Jalankan prompt pembuka pada Playground.
2. Jalankan cabang percakapan A–G secara terpisah agar hasilnya dapat dibandingkan.
3. Simpan respons aktual KIRA dan beri skor rubrik.
4. Kelompokkan temuan sebelum mengubah prompt.
5. Jika prompt diperbaiki, ulangi seluruh cabang yang terdampak.

**Catatan batas perubahan:** dokumen ini adalah spesifikasi pengujian. Dokumen tidak mengubah prompt produksi, kode aplikasi, konfigurasi Worker, atau deployment Production.
