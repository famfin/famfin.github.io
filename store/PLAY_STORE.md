# Rilis Play Store: FamFin

Dokumen kerja untuk menerbitkan APK/AAB. Isi teks listing ada di `store/listing-id.json` (dijaga tes `src/store.test.ts`), grafis di `store/graphics/` (dibuat ulang dengan `npm run store:assets`).

## 0. Yang berubah di kode demi rilis ini
- **Kartu donasi QRIS disembunyikan di aplikasi Android.** Kebijakan Payments Google Play melarang mengarahkan pengguna ke metode bayar selain Play Billing di dalam aplikasi; satu-satunya pengecualian donasi adalah untuk organisasi bebas pajak yang terverifikasi. Developer individu yang menaruh QRIS di dalam app berisiko di-flag atau ditolak. Versi web/PWA tetap menampilkannya. Kalau suatu hari mau donasi di Android, jalurnya harus lewat Play Billing atau tanpa tautan bayar sama sekali (mis. hanya di situs web).
- **`privacy.html` ditambah bagian 1a "Aplikasi Android"** (izin, pengingat lokal, penghapusan data, donasi tidak tampil). Tanggal berlaku diperbarui jadi 19 Desember 2026.
- **Workflow `android-build.yml`:** tag `v*` tanpa keystore sekarang gagal (tidak lagi diam-diam melampirkan AAB tanpa tanda tangan ke Release); secret setengah terisi ditolak; tanda tangan AAB diverifikasi dan sidik jarinya ditulis di ringkasan job.

## 1. Keystore dan secret GitHub (sekali saja)
```bash
keytool -genkeypair -v -keystore upload-keystore.jks -alias famfin-upload \
  -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 upload-keystore.jks   # macOS: base64 -i upload-keystore.jks
```
Isi 4 secret di GitHub (Settings > Secrets and variables > Actions): `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
- Simpan `upload-keystore.jks` dan password di tempat aman **di luar repo** (`*.jks` sudah di `.gitignore`). Aktifkan **Play App Signing** di Play Console: kunci ini hanya *upload key*, jadi kalau hilang masih bisa direset lewat Google. Tanpa App Signing, kunci hilang = tidak bisa update app.
- Rilis = push tag: `git tag v0.9.18 && git push origin v0.9.18`. Artefak: `famfin-<versi>-playstore-signed.aab`.
- `versionCode` dihitung dari versi (`0.9.18` jadi `918`). Harus naik di tiap unggahan. Kalau perlu lompat, jalankan workflow manual dengan input `version_code`.

## 2. Jalur menuju produksi (cek akun kamu dulu)
- **Akun personal yang dibuat setelah 13 Nov 2023:** wajib *closed test* dengan minimal **12 tester yang opt-in terus-menerus selama 14 hari** sebelum bisa ajukan akses produksi. Internal testing dan open testing tidak dihitung. Rencanakan sekitar 3 minggu dari unggahan pertama sampai publik. Rekrut 15-20 orang (buffer), pakai email Google mereka, dan jangan beli tester/instal, itu melanggar kebijakan.
- **Akun organisasi, atau personal sebelum tanggal itu:** bisa langsung produksi.
- **Target API:** sejak 31 Agustus 2026 aplikasi baru dan update wajib target Android 16 (API 36). Capacitor 8 sudah memakai `targetSdkVersion = 36`, jadi aman (dicek di `android/variables.gradle` hasil `android:prepare`).

Sumber (per Desember 2026, cek ulang sebelum submit): support.google.com/googleplay/android-developer/answer/14151465 (testing), /11926878 (target API), /9858738 (Payments).

## 3. Jawaban formulir Play Console
Semua berdasar pemeriksaan kode v0.9.18, bukan asumsi:

| Isian | Jawaban | Dasar |
|---|---|---|
| Kebijakan privasi | `https://famfin.github.io/privacy.html` (kalau pakai domain sendiri via `SITE_URL`, pakai itu) | `public/privacy.html` bagian 1a |
| Data safety: data dikumpulkan/dibagikan | **Tidak ada** | Tidak ada `fetch`/XHR/beacon/analitik di `src/`; tidak ada SDK pihak ketiga; font di-bundle |
| Data safety: enkripsi saat transit, penghapusan data | Tidak berlaku (tidak ada pengiriman, tidak ada akun) | Data hanya di penyimpanan aplikasi; uninstall menghapusnya; `allowBackup=false` |
| Akses aplikasi | Semua fitur terbuka tanpa login | Tidak ada akun |
| Iklan | Tidak ada iklan | |
| Target audiens | 18+ / bukan untuk anak, bukan program Designed for Families | |
| Kategori | Keuangan | |
| Fitur keuangan (deklarasi) | Pilih opsi yang menyatakan app **tidak** menyediakan layanan keuangan (tidak memproses uang, tidak ada pinjaman, tidak ada pembayaran) | Hanya pencatat. **Wording persis formulirnya tidak gue verifikasi**, baca opsinya sebelum menjawab |
| Rating konten (IARC) | Isi jujur: tidak ada kekerasan, konten dewasa, judi, interaksi pengguna, atau belanja | |

**Izin yang akan terlihat di manifest hasil merge:**
- `POST_NOTIFICATIONS`: pengingat opsional.
- `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`: dari plugin notifikasi, agar jadwal pengingat pulih setelah HP restart.
- `INTERNET`: bawaan template Capacitor untuk WebView; aplikasi tidak melakukan request jaringan. (Opsional: bisa dibuang lewat `tools:node="remove"` di `prepare-android.mjs`, tapi **harus diuji di HP** dulu karena belum gue buktikan WebView lokal jalan tanpanya.)
- `SCHEDULE_EXACT_ALARM`: sengaja **dibuang** (alarm pengingat tidak-exact).

## 4. Aset grafis
- `store/graphics/icon-512.png`: ikon 512x512, persegi penuh (Play memasang maskernya sendiri).
- `store/graphics/feature-graphic-1024x500.png`: feature graphic tanpa alpha.
- **Screenshot belum ada**: harus diambil dari aplikasi yang berjalan. Minimal 2, ideal 4-8, rasio portrait HP. Urutan usulan: (1) Dashboard, (2) catat transaksi, (3) anggaran, (4) tagihan rutin + hutang, (5) laporan, (6) backup. Pakai data contoh yang wajar, **jangan** data keuangan asli, dan nyalakan mode sembunyikan saldo kalau ragu. Batas ukuran yang gue ketahui: tiap sisi 320-3840 px, sisi terpanjang tidak lebih dari 2x sisi terpendek; cek lagi saat unggah di Play Console.

## 5. Checklist sebelum "Kirim untuk ditinjau"
- [ ] 4 secret keystore terisi, build bertag `v*` menghasilkan `...-playstore-signed.aab`, sidik jari di ringkasan job cocok dengan upload key di Play Console
- [ ] AAB diunggah ke closed test, 12+ tester opt-in, hitung 14 hari berturut-turut
- [ ] Uji di HP asli (bukan emulator saja): izin notifikasi Android 13+, pengingat terjadwal muncul jam 09.00, pengingat tetap ada setelah restart, backup/restore, Bagikan (Web Share)
- [ ] Uji di HP dengan penghemat baterai agresif (Xiaomi/Oppo/Vivo): alarm bisa dimatikan sistem
- [ ] Screenshot diunggah; teks listing disalin dari `store/listing-id.json`
- [ ] Data safety, rating konten, target audiens, deklarasi fitur keuangan terisi sesuai tabel di atas
- [ ] Nama "FamFin": cek PDKI dan pencarian Play Store (ada pemakaian serupa, lihat README)
- [ ] Scan QRIS di `public/qris.png` (hanya relevan untuk web/PWA)

## 6. Yang tidak bisa gue verifikasi dari sini
Build Gradle sungguhan, instalasi di perangkat, tampilan aplikasi di layar HP (jadi tidak ada screenshot), isi persis formulir Play Console, dan status akun developer kamu.
