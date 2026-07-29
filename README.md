# Image Tournament

Aplikasi web **100% offline** untuk memilih gambar terbaik lewat sistem
turnamen ala sepak bola. Tidak ada server, backend, database online, API,
atau koneksi internet yang digunakan. Semua gambar dan progres tersimpan
di perangkat kamu sendiri lewat **IndexedDB**.

## Cara menjalankan

Ada dua cara memakai aplikasi ini — keduanya sepenuhnya offline setelah dibuka:

### 1. Cara paling sederhana — buka langsung
Klik dua kali `index.html`, atau buka lewat menu "Open File" di browser.
Semua fitur inti (upload, turnamen, bracket, undo, penyimpanan otomatis)
berfungsi penuh dengan cara ini.

> Catatan: saat dibuka lewat `file://`, browser tidak mengizinkan
> pendaftaran Service Worker maupun instalasi PWA (ini batasan browser,
> bukan batasan aplikasi). Aplikasi tetap 100% offline dan berfungsi
> normal, hanya saja tidak bisa "Add to Home Screen" sebagai app mandiri.

### 2. Agar bisa diinstal sebagai PWA (opsional)
Untuk fitur install-as-app (ikon di home screen, mode standalone, dan
caching Service Worker), folder ini perlu disajikan lewat server lokal
(masih 100% di perangkatmu sendiri, tanpa perlu internet):

```bash
# Python (biasanya sudah terpasang)
cd image-tournament
python3 -m http.server 8080
# lalu buka http://localhost:8080 di browser
```

atau

```bash
npx serve .
```

Setelah dibuka lewat `localhost`, browser akan menawarkan "Install App" /
"Add to Home Screen". Setelah terinstal, aplikasi tetap berjalan penuh
tanpa internet — server lokal di atas hanya diperlukan sekali untuk
mengaktifkan Service Worker & instalasi, bukan untuk pemakaian sehari-hari.

## Struktur proyek

```
image-tournament/
├── index.html            # shell halaman + kerangka SPA
├── manifest.json         # metadata PWA
├── service-worker.js     # cache app shell utk mode offline/PWA
├── css/
│   └── style.css         # tema dark, mobile-first
├── js/
│   ├── db.js             # wrapper IndexedDB (gambar + status turnamen)
│   ├── tournament.js     # logika murni bracket & babak kualifikasi
│   └── main.js           # router, render tiap halaman, upload, event
└── icons/
    └── icon.svg          # ikon aplikasi (PWA + favicon)
```

## Cara kerja Babak Kualifikasi

Nama babak utama tetap: **Babak Kualifikasi → 64 Besar → 32 Besar →
16 Besar → Perempat Final → Semifinal → Final → Juara**.

- Jika jumlah gambar sudah pas (64, 32, 16, dst.), Babak Kualifikasi
  otomatis dilewati.
- Jika tidak pas (mis. 86, 71, 103, 215, atau bahkan 1000+ gambar),
  aplikasi otomatis menjalankan satu atau beberapa ronde **Babak
  Kualifikasi** untuk memangkas peserta hingga tepat masuk ke ronde
  utama (64 Besar atau di bawahnya). Sebagian peserta mendapat "bye"
  (otomatis lolos) agar jumlahnya pas — ini yang membuat sebagian
  gambar tersingkir di tahap ini, sesuai yang diminta.
- Jumlah total pertandingan dihitung otomatis di awal turnamen sehingga
  progress bar & "Pertandingan ke-X dari Y" akurat sejak match pertama.

## Fitur

- Upload banyak gambar sekaligus (drag & drop atau pilih file),
  mendukung 1.000+ gambar, dengan thumbnail preview & progres proses.
- Setiap gambar disimpan dalam 2 varian ukuran (thumbnail ringan untuk
  daftar/bracket, versi lebih besar untuk layar pertandingan) supaya
  hemat memori saat jumlah gambar sangat banyak.
- Klik gambar langsung menentukan pemenang — tanpa tombol submit.
- Undo multi-langkah (kembali beberapa pertandingan sekaligus).
- Auto-save ke IndexedDB setiap ada perubahan — tutup aplikasi kapan
  saja, saat dibuka lagi turnamen otomatis lanjut dari posisi terakhir.
- Halaman Bracket menampilkan seluruh perjalanan turnamen per babak
  (bisa dibuka/tutup per babak agar tetap ringan untuk bracket besar).
- Halaman Juara dengan animasi confetti ringan + perjalanan lengkap
  sang juara.
- Tema dark, mobile-first, tombol berukuran nyaman untuk disentuh di HP.

## Reset

Tombol "Reset" (di pojok kanan atas, atau "Turnamen Baru" di halaman
juara) akan menghapus seluruh gambar dan progres dari IndexedDB secara
permanen di perangkat ini.

## Batasan yang perlu diketahui

- Ikon aplikasi menggunakan format SVG (bukan PNG) — didukung baik oleh
  Chrome/Android/desktop; sebagian versi iOS lama mungkin menampilkan
  ikon generik saat "Add to Home Screen", namun aplikasi tetap berfungsi
  penuh.
- Rotasi EXIF foto (mis. foto vertikal dari sebagian kamera HP) mengikuti
  cara browser menampilkan `<img>`/`<canvas>` bawaan; tidak ada koreksi
  EXIF manual tambahan.
- Untuk jumlah gambar sangat besar (ribuan), proses upload awal berjalan
  bertahap agar browser tidak macet — progres ditampilkan secara berkala.
