# FamFin

FamFin — catatan keuangan keluarga yang simpel, privat, dan gratis. Semua data tersimpan di perangkat kamu sendiri. Tanpa daftar akun, tanpa internet, tanpa server.

> Catatan akurasi untuk "tanpa internet" dan "tanpa server": pemuatan **pertama** tetap butuh internet (file aplikasi diambil dari hosting statis), setelah itu aplikasi bisa dipakai offline. Data keuangan tidak pernah dikirim ke server mana pun. Teks "Tentang FamFin" di dalam aplikasi sudah menyertakan klarifikasi ini.

Dibangun dengan React + TypeScript + Vite + Dexie/IndexedDB. Data disimpan di browser pada perangkat pengguna; tidak ada backend atau cloud database.

## Fitur
- Dashboard saldo, pemasukan, pengeluaran, dan net cash flow bulan berjalan; transaksi terbaru dan saldo rekening bisa langsung diketuk (edit / filter), plus panel hutang/piutang jatuh tempo dan tombol privasi sembunyikan saldo
- Navigasi cepat bawah (Bottom Navigation) di layar HP (`<= 720px`) serta dialog konfirmasi dalam aplikasi (tanpa popup browser polos)
- Multi-rekening: tambah, edit (nama, jenis, saldo awal), arsipkan, dan aktifkan kembali lewat form
- Pencatatan pemasukan, pengeluaran, transfer, serta duplikat transaksi dan asisten input nominal (pratinjau ribuan & tombol `+10rb`/`+50rb`/`+100rb`/`+500rb`)
- Anggaran bulanan per kategori pengeluaran, dibanding realisasi, opsi rollover sisa bulan lalu, plus panel peringatan di Dashboard (lihat bagian Anggaran)
- Laporan: ringkasan bulan, tren 6 bulan (termasuk filter tren per kategori), pengeluaran & pemasukan per kategori, unduh CSV, dan cetak/simpan PDF (lihat bagian Laporan)
- Tagihan rutin: jadwal pembayaran berulang dengan pengingat jatuh tempo (lihat bagian Tagihan rutin)
- Tabungan: target tabungan yang terhubung ke satu rekening (lihat bagian Tabungan)
- Hutang & piutang: catat hutang saya dan piutang saya, cicilan/pembayaran, sisa, jatuh tempo, dan opsi catat otomatis ke transaksi rekening (lihat bagian Hutang & piutang)
- Edit transaksi (jenis, nominal, tanggal, rekening, kategori, keterangan) dengan tombol Urungkan
- Hapus lunak: transaksi yang dihapus masuk **Sampah** (tidak dihitung ke saldo), bisa diurungkan lewat notifikasi, dipulihkan, atau dihapus permanen
- Export backup JSON lewat unduhan atau menu Bagikan HP (Web Share), **Restore penuh** maupun **Gabung backup (Merge)** untuk sinkronisasi antar anggota keluarga (divalidasi penuh dengan Zod sebelum menyentuh database); restore/gabung menyimpan salinan otomatis data sebelumnya dan bisa diurungkan (lihat bagian Restore aman)
- Cari dan filter transaksi (keterangan, kategori, rekening, nominal; jenis, rekening, kategori, rentang tanggal) dengan pagination 50 baris per halaman (lihat bagian Cari & filter transaksi)
- Pengaturan tampilan & pengingat: pilih tema manual (Sistem / Terang / Gelap), mode privasi saldo, dan pengingat notifikasi lokal (opsional). Di Android (APK), notifikasi dijadwalkan per tagihan dan hutang/piutang jam 09.00 (H-1 dan hari-H) tanpa perlu membuka aplikasi; di browser/PWA notifikasi muncul sekali per hari saat aplikasi dibuka
- Pengingat backup: banner muncul kalau data belum pernah di-backup atau backup terakhir sudah 7 hari atau lebih
- Penyimpanan permanen (`navigator.storage.persist()`): diminta sekali setelah transaksi pertama disimpan, status dan tombol manual ada di halaman Backup & Restore
- Seed rekening dan kategori awal
- PWA: bisa di-install dan jalan offline setelah kunjungan pertama; font di-bundle lokal (tanpa Google Fonts)

## Rilis Play Store
Panduan lengkap (keystore, secret GitHub, jalur closed test, jawaban formulir Data safety, daftar periksa) ada di **`store/PLAY_STORE.md`**. Teks listing id-ID di `store/listing-id.json`, grafis di `store/graphics/` (`npm run store:assets` membuatnya ulang; screenshot harus diambil dari app yang berjalan). Di aplikasi Android kartu donasi QRIS sengaja disembunyikan demi kebijakan Payments Google Play; versi web/PWA tetap menampilkannya.

## Donasi (QRIS)
Kartu "Dukung FamFin" di halaman Pengaturan/Backup menampilkan QRIS lewat dialog (bisa disimpan sebagai gambar, karena QR tidak bisa discan dari layar HP yang sama).
- Taruh gambar QRIS kamu di **`public/qris.png`** (poster QRIS portrait maupun persegi, selama tajam, mis. lebar 600 px atau lebih; ditampilkan utuh tanpa dipotong). Gambar dibaca saat build: **tanpa file itu, kartu donasi tidak tampil sama sekali**. Setelah menambah/menghapus file, restart `npm run dev` atau build ulang.
- Semuanya lokal: tidak ada request pihak ketiga, tidak ada pelacakan donatur. Pembayaran terjadi di aplikasi e-wallet/bank penyumbang. Kebijakan privasi sudah menyebut ini.
- Sebelum dipublikasikan, scan sendiri QR-nya dan pastikan nama penerima yang muncul benar.

## SEO
FamFin adalah SPA tanpa routing, jadi yang diindeks hanya beranda (`/`) dan kebijakan privasi (`/privacy.html`).
- **URL produksi** dipakai untuk canonical, Open Graph, JSON-LD, `robots.txt`, dan `sitemap.xml`. Bawaan `https://famfin.github.io`. Pakai domain sendiri: set env `SITE_URL` saat build (`SITE_URL=https://domainmu.id npm run build`) atau isi Repository variable `SITE_URL` di GitHub (Settings > Secrets and variables > Actions > Variables) untuk workflow deploy.
- `index.html` sengaja **tidak** memuat URL absolut (ada test yang menjaganya, demi privasi/offline). Tempatnya ditulis token `__SITE_URL__` yang diganti plugin `famfin-seo` di `vite.config.ts`. `robots.txt` dan `sitemap.xml` juga dibuat plugin itu saat build, jadi tidak ada file yang harus diedit manual.
- Blok `#seo-fallback` di `index.html` adalah konten statis untuk crawler non-JS dan pratinjau tautan; otomatis tersembunyi begitu aplikasi tampil. **Kalau fitur berubah, perbarui teksnya** supaya tetap sama dengan isi aplikasi.
- Gambar share: `public/og-image.png` (1200x630).
- Setelah deploy: daftarkan properti di Google Search Console, kirim `sitemap.xml`, lalu uji tautan di debugger pratinjau (WhatsApp/Facebook) dan Rich Results Test.

## Laporan
- **Per kategori:** tiap kategori menunjukkan naik/turun dibanding periode sebelumnya (Rp dan %), dan bisa diketuk untuk melihat transaksi penyusunnya, dan tiap transaksi di rincian itu bisa diketuk untuk diedit (misalnya membetulkan kategori) lewat form edit yang sama dengan halaman Transaksi; laporan langsung ikut berubah. Periode yang masih berjalan dibandingkan dengan jumlah hari yang sama di periode lalu (apel dengan apel), bukan dengan periode penuh.
- **Laju pengeluaran** (hanya periode berjalan): rata-rata per hari, proyeksi pengeluaran sampai akhir periode, proyeksi sisa, dan batas aman per hari. Proyeksinya kasar (rata-rata harian x jumlah hari); tagihan atau belanja besar yang belum terjadi belum ikut. Tanpa pemasukan di periode itu, proyeksi sisa dan batas harian tidak dihitung.
- **Tren:** periode kosong sebelum data pertama tidak ditampilkan.
- **Unduh CSV:** transaksi periode terpilih (tanpa sampah), pemisah titik koma, UTF-8 BOM, nominal angka polos. Cocok dibuka di Excel (regional Indonesia) dan Google Sheets. Teks yang diawali = + - @ diberi awalan ' supaya tidak terbaca sebagai rumus.

## Periode keuangan (tanggal gajian)
Backup & Restore > Periode keuangan. Pilih tanggal mulai 1-28; default 1 = bulan kalender biasa. Dengan tanggal 25, periode berjalan 25 Nov – 24 Des dan diberi nama sesuai bulan tempat ia **berakhir** (periode Desember). Dashboard, Anggaran, dan Laporan (ringkasan, tren, per kategori) semuanya ikut. Transaksi, saldo rekening, tagihan rutin, dan hutang tidak terpengaruh.
- Pengaturan disimpan di localStorage perangkat (kunci `famfin_period_start_day`) **dan ikut file backup** (field opsional `settings.periodStartDay`). Restore memasangnya kembali; backup lama yang tidak membawanya tidak mengubah pengaturan yang sedang dipakai. App versi lama tetap bisa membuka backup baru (field itu diabaikan).
- Anggaran yang dibuat sebelum tanggal diganti tetap tersimpan dengan kunci bulan yang sama, jadi sekarang berlaku untuk periode yang berakhir di bulan itu.

## Anggaran
- Satu anggaran per **bulan + kategori pengeluaran** (indeks unik di database). Total anggaran = jumlah semua item, tidak disimpan terpisah, jadi tidak mungkin selisih.
- Realisasi = jumlah transaksi **expense** aktif pada bulan itu (zona waktu lokal). Pemasukan, transfer, dan transaksi di sampah tidak dihitung.
- Status per kategori: **Aman** di bawah 80%, **Hampir habis** mulai 80% sampai tepat 100%, **Melebihi** di atas 100%.
- Pengeluaran pada kategori yang belum punya anggaran ditampilkan terpisah ("Di luar anggaran") dengan tombol cepat untuk mengaturnya. Angka ini **tidak** ikut "Terpakai".
- "Salin dari bulan lalu" hanya menambah kategori yang belum ada di bulan ini dan tidak menimpa batas yang sudah diatur.
- **Peringatan di Dashboard:** panel "Anggaran perlu perhatian" menampilkan kategori **Hampir habis** dan **Melebihi** pada periode berjalan (yang melebihi di atas; maksimal 5 baris, sisanya diringkas). Panel tidak muncul kalau semua aman atau belum ada anggaran. Panel ini selalu memakai periode berjalan, bukan bulan yang terakhir dibuka di halaman Anggaran; tombol "Lihat anggaran" membuka periode berjalan itu. Ini hanya tampilan saat aplikasi dibuka, bukan notifikasi push.
- Anggaran ikut backup. Backup lama (sebelum fitur ini) tetap bisa di-restore dan akan mengosongkan anggaran. Database otomatis di-upgrade ke versi 2 tanpa mengubah data lama.
- Catatan desain: blueprint memisahkan `budgets` dan `budget_items`. Di sini disatukan jadi satu tabel `budgetItems` karena `totalLimit` terpisah hanya membuka peluang data tidak konsisten.

## Tagihan rutin
- Tagihan adalah **jadwal, bukan transaksi**. Saldo, anggaran, dan laporan baru berubah setelah kamu menekan **Bayar**, yang membuat transaksi pengeluaran biasa. Tagihan yang belum dibayar tidak dihitung ke mana pun.
- Bayar = membuat transaksi **dan** memajukan jatuh tempo dalam satu transaksi database (atomik: keduanya berhasil atau keduanya batal, jadi tidak mungkin saldo terpotong tanpa jadwal maju atau sebaliknya). Form bayar memakai ulang form transaksi: nominal sebenarnya boleh beda dari perkiraan, dan nominal perkiraan di jadwal tidak ikut berubah.
- Jadwal dimajukan dari **jatuh tempo yang dibayar**, bukan dari tanggal bayar, jadi bayar lebih awal atau terlambat tidak menggeser jadwal.
- Semua jatuh tempo dihitung dari **tanggal awal** (anchor): tagihan tiap tanggal 31 menjadi 28 Feb, 31 Mar, 30 Apr, dan seterusnya (tidak "terjebak" di tanggal 28 setelah Februari). Tahunan 29 Feb menjadi 28 Feb di tahun biasa dan kembali 29 Feb di tahun kabisat.
- Pengingat: lencana angka di menu Tagihan dan panel "Tagihan mendatang" di Dashboard (terlambat, hari ini, atau dalam 7 hari).
- **Lewati** memajukan jadwal tanpa transaksi. **Jeda** menyembunyikan tagihan dari pengingat; saat diaktifkan kembali, jatuh tempo yang sudah lampau digulirkan ke kemunculan berikutnya mulai hari ini (tidak kembali sebagai tumpukan "terlambat").
- Bayar, Lewati, dan Hapus bisa di-Urungkan. Urungkan bayar hanya jalan kalau transaksi dan jadwal belum berubah sejak itu.
- Bila terlambat lebih dari satu periode, Bayar/Lewati memproses **satu jatuh tempo per klik**.
- Anggaran ikut backup (backup lama tetap valid). Database otomatis di-upgrade ke versi 3.
- **Transaksi hasil Bayar ditautkan ke tagihannya** (`recurringId`, plus jatuh tempo yang dilunasi `recurringDue` dan `recurringPrevPaidAt`). Di daftar Transaksi baris itu diberi penanda "Tagihan". Tidak perlu database baru: ketiganya field opsional, dan ikut backup (backup lama tanpa field ini tetap valid; transaksi lama tetap tanpa tautan).
- **Menghapus pembayaran tagihan menampilkan pilihan**: *Hapus & mundurkan jadwal* (jadwal kembali ke jatuh tempo yang tadi dilunasi dan "Terakhir dibayar" dipulihkan, dalam satu transaksi database), *Hapus saja*, atau *Batal*. Pilihan hanya muncul kalau pembayaran itu **yang terakhir memajukan jadwal**. Kalau sudah ada pembayaran atau Lewati sesudahnya, atau jadwal diubah, mundur akan merusak jadwal, jadi transaksi langsung ke sampah dan jadwal tidak disentuh (notifikasi menyebutnya).
- **Memulihkan dari Sampah/Urungkan** memajukan jadwal lagi, tapi hanya kalau jadwalnya masih tepat di jatuh tempo yang dilunasi transaksi itu (artinya tadi dimundurkan). Hasilnya: hapus+mundur lalu pulihkan mengembalikan jadwal persis seperti semula. Kalau tadinya memilih "Hapus saja", atau sudah dibayar ulang, jadwal tidak disentuh.
- **Mengedit transaksi pembayaran** tidak memutus tautan (record dibangun ulang saat edit, jadi tautannya dibawa manual dan ada tesnya).
- Batasan: pembayaran dari **sebelum fitur ini** tidak punya tautan, jadi menghapusnya tidak menawarkan mundur. Setelah memundurkan jadwal, "Terakhir dibayar" memakai pembayaran tertaut terbaru yang masih aktif, atau nilai sebelum pembayaran itu bila tidak ada; kalau pembayaran sebelumnya sudah dihapus tanpa mundur, tanggalnya bisa mengacu ke pembayaran yang sudah dihapus.
- Mengubah nominal di transaksi pembayaran tidak mengubah jadwal (jadwal mengikuti jatuh tempo, bukan nominal).

## Tabungan
- Setiap target **terhubung ke satu rekening, dan progresnya = saldo rekening itu**. Tidak ada angka "terkumpul" yang diisi manual, jadi uang tidak pernah terhitung dua kali. Satu rekening hanya boleh dipakai satu target **aktif**; untuk beberapa target, buat rekening terpisah (seperti "kantong" di bank digital). Saat membuat target, tersedia pilihan "Buat rekening baru untuk target ini" (rekening dan target dibuat atomik).
- **Setor** mencatat **transfer** dari rekening sumber ke rekening target (bukan pengeluaran), sehingga total saldo tidak berubah dan laporan arus kas tidak terganggu. Form setor memakai ulang form transaksi dengan tujuan terkunci. Menghapus setoran (ke Sampah) menurunkan progres.
- Perkiraan "Perlu sekitar Rp X per bulan" memakai sisa target dibagi bulan kalender sampai tanggal target (minimal 1 bulan, dibulatkan ke atas). Ini perhitungan sederhana, bukan prediksi.
- Rekening yang dipakai target aktif tidak bisa diarsipkan. **Tandai selesai** membebaskan rekening untuk target lain; **Buka kembali** ditolak kalau rekeningnya sudah dipakai target aktif lain. Hapus target tidak menghapus rekening maupun transaksinya, dan bisa di-Urungkan.
- Target ikut backup (backup lama tetap valid). Database otomatis di-upgrade ke versi 4.
- **Tarik** (tombol di tiap target aktif) mencatat **transfer keluar** dari rekening target ke rekening lain, memakai ulang form transaksi: rekening asal terkunci ke rekening target, tujuan dipilih (tidak termasuk rekening target). Nominal **tidak boleh melebihi saldo tabungan** (menarik tepat semua saldo boleh), jadi progres tidak bisa jadi negatif. Tombol nonaktif saat saldo nol, dan tidak ada untuk target yang sudah selesai. Seperti Setor, ini transfer: total saldo dan laporan arus kas tidak berubah.

## Keamanan: PIN dan backup terenkripsi
**PIN kunci aplikasi** (Backup & restore > Kunci aplikasi)
- 6 angka, opsional. Disimpan sebagai hash PBKDF2-SHA256 (210.000 iterasi) + salt acak di localStorage, bukan teks asli. Memasukkan 6 digit langsung memverifikasi.
- Saat terkunci, isi aplikasi tidak dirender sama sekali. Terkunci lagi kalau tab/aplikasi tersembunyi 15 detik atau lebih.
- 5 kali salah berturut-turut memicu jeda 30 detik, lalu menggandakan tiap salah berikutnya (maks 15 menit). Jeda juga berlaku di Ubah/Matikan PIN, yang mewajibkan PIN lama.
- **Batasan jujur:** ini penghalang tampilan untuk orang yang meminjam HP, bukan enkripsi. Data di IndexedDB tetap polos; orang teknis yang menguasai browser ini (devtools, menghapus localStorage) bisa menembusnya. Jeda percobaan juga tersimpan di localStorage.
- Lupa PIN tidak bisa direset. Jalannya: hapus data situs di pengaturan browser lalu restore dari backup. Jadi backup rutin wajib.

**Backup terenkripsi** (opsional per export)
- Isi "Password backup" saat Download backup (minimal 8 karakter, ulangi untuk konfirmasi); kosongkan untuk backup biasa. Pakai password terpisah dari PIN: PIN 6 angka hanya 1 juta kemungkinan dan file backup bisa ditebak tanpa batas percobaan, jadi PIN tidak layak jadi kunci enkripsi.
- PBKDF2-SHA256 (600.000 iterasi) + AES-256-GCM lewat Web Crypto bawaan browser, tanpa library tambahan. Salt dan IV acak tiap export. Header terikat ke ciphertext (AAD), jadi file yang diutak-atik gagal didekripsi.
- Restore mendeteksi file terenkripsi dan meminta password. Password salah atau file rusak tidak menyentuh data yang ada (validasi penuh sebelum database disentuh). Backup lama yang polos tetap bisa di-restore.
- Password tidak disimpan di mana pun. Lupa password = file tidak bisa dibuka, tidak ada pemulihan.
- Tombol "Backup sekarang" di banner tidak diam-diam membuat file polos kalau backup terakhir dienkripsi: ia mengarahkan ke halaman Backup untuk mengisi password.

**Bagikan / simpan ke cloud (Web Share)**
- Di samping "Download backup" ada tombol **Bagikan / simpan ke cloud** yang membuka menu share sistem (Drive, WhatsApp, email, dll.). Tanpa login Google, tanpa OAuth, tanpa skrip pihak ketiga; berkas yang dibagikan sama dengan berkas unduhan (termasuk enkripsi kalau password diisi).
- Tombol hanya muncul kalau browser bilang bisa membagikan berkas (`navigator.canShare`). Kalau tidak muncul, pakai Download.
- Menu ditutup tanpa memilih tujuan **tidak** dihitung sebagai backup, dan isian password tetap. Backup baru dicatat setelah menu selesai; browser tidak bisa memastikan aplikasi tujuan benar-benar menyimpan berkasnya, jadi cek sendiri di Drive atau tujuan lain.
- Ini bukan sync: tidak ada pembaruan otomatis dan tidak ada penggabungan antar perangkat. Restore tetap mengganti seluruh data (dengan salinan otomatis yang bisa diurungkan).
- Kalau browser menolak `application/json`, FamFin mencoba `text/plain` dengan isi dan nama berkas .json yang sama. Urutan ini **belum diuji di perangkat sungguhan**; yang jadi acuan adalah jawaban `canShare` browser.
- Web Share butuh aksi pengguna yang baru saja terjadi. Di HP lambat, proses enkripsi yang lama bisa membuat browser menolak (NotAllowedError); aplikasi menampilkan pesan dan kamu tinggal menekan tombol lagi atau memakai Download.

## Hutang & piutang
- **Buku terpisah dari saldo.** Mencatat hutang atau pembayarannya **tidak** membuat transaksi dan tidak mengubah saldo rekening, anggaran, atau laporan. Kalau uangnya memang keluar/masuk lewat rekening, catat juga di halaman Transaksi. Ini disengaja: tidak ada angka yang bisa terhitung dua kali, dan pokok pinjaman tidak mengotori laporan pemasukan/pengeluaran.
- Dua jenis: **Hutang saya** (saya berhutang ke orang lain) dan **Piutang saya** (orang lain berhutang ke saya). Jenis tidak bisa diganti setelah dibuat.
- **Sisa dan status Lunas tidak disimpan**, selalu dihitung: sisa = nominal - total pembayaran. Total pembayaran tidak pernah boleh melebihi nominal (dicek ulang di dalam transaksi database), dan nominal tidak bisa diubah ke bawah total yang sudah dibayar.
- Pembayaran tidak boleh bertanggal sebelum tanggal mulai. Pembayaran bisa dihapus dan di-Urungkan; Urungkan ditolak kalau sisanya sudah tidak cukup.
- Jatuh tempo opsional. Yang belum lunas diberi status Terlambat / Segera (hari ini sampai 7 hari) / Berjalan, dihitung di kartu **Perlu perhatian** dan lencana di menu Hutang.
- Menghapus catatan ikut menghapus riwayat pembayarannya, atomik, dan bisa di-Urungkan.
- Ikut backup (backup lama tetap valid dan mengosongkan hutang). Database otomatis di-upgrade ke versi 5.
- Belum ada: bunga/denda, cicilan terjadwal otomatis, dan tautan ke rekening/transaksi.

## Laporan
- Kartu bulanan: Pemasukan, Pengeluaran, Surplus/Defisit, dan "Sisa dari pemasukan" (selisih dibagi pemasukan; bisa negatif; "—" kalau tidak ada pemasukan).
- Tren 6 bulan berakhir di bulan yang dipilih (bulan kosong tampil nol), dan pengeluaran per kategori beserta porsinya. Grafik berupa bar CSS tanpa library chart; angkanya selalu ditulis juga sebagai teks.
- Hanya transaksi income/expense aktif yang dihitung. Transfer dan isi Sampah tidak masuk. Bulan memakai zona waktu lokal.
- Perbandingan "Naik/Turun X% dibanding bulan lalu" hanya muncul untuk bulan yang sudah lewat, karena bulan berjalan belum selesai dan akan selalu tampak lebih kecil.

## Cari & filter transaksi
Halaman Transaksi punya kotak cari dan tombol **Filter**.
- **Cari** (tidak peka huruf besar): keterangan, nama kategori, nama rekening asal atau tujuan. Kalau yang diketik angka (boleh `Rp` dan titik ribuan, mis. `Rp 75.000`), nominal ikut dicocokkan. Pencocokan nominal bersifat potongan angka: `75000` juga kena `1.750.000`.
- **Filter:** jenis, rekening (cocok dengan rekening asal **atau** tujuan transfer), kategori (pilihan mengikuti jenis; terkunci untuk transfer), dan rentang tanggal inklusif di kedua ujung (tanggal lokal). Tombol "Bulan ini"/"Periode ini" mengisi rentang periode berjalan. Rentang terbalik menampilkan peringatan dan daftar kosong. Semua kriteria digabung (AND).
- Saat filter aktif, ada ringkasan "Menampilkan X dari Y transaksi" dengan total masuk dan keluar hasil saring (transfer tidak dihitung).
- **Pagination:** 50 baris pertama, lalu "Tampilkan 50 lagi". Mengubah filter kembali ke halaman pertama. Pagination hanya mengurangi baris yang digambar: data tetap dimuat penuh ke memori dan saldo tetap dihitung dari semua transaksi, jadi ini bukan perbaikan performa untuk puluhan ribu transaksi.
- **Filter bertahan selama sesi:** disimpan di memori app, jadi tetap ada saat pindah ke halaman lain dan kembali (panel Filter langsung terbuka kalau filter lanjutan masih aktif). Dimuat ulang atau ditutup = kosong lagi; sengaja tidak disimpan permanen supaya filter lama tidak diam-diam menyembunyikan transaksi.
- **Filter yang sama berlaku di Sampah** (cari, jenis, rekening, kategori, tanggal, dan pagination). Ringkasan di Sampah tidak menampilkan total masuk/keluar karena transaksi di sampah tidak dihitung. "Kosongkan sampah" tetap mengosongkan **semua** isi sampah, bukan hanya hasil filter; tombolnya berubah jadi "Kosongkan semua sampah" saat filter aktif supaya jelas.
- Karena filter bertahan, transaksi baru yang tidak cocok dengan filter aktif tidak tampil di daftar. Cek tulisan "Menampilkan X dari Y" dan tombol Reset kalau transaksi terasa hilang.

## Restore aman
- Tiap restore (termasuk restore dari backup terenkripsi) menyimpan **satu salinan otomatis** data sebelumnya di tabel IndexedDB `snapshots` (database v6), dalam transaksi database yang sama dengan penggantian data: kalau restore gagal di tengah jalan, salinan dan data lama sama-sama tidak berubah. File rusak ditolak sebelum menyentuh apa pun dan tidak membuat salinan.
- Setelah restore ada tombol **Urungkan restore** di notifikasi, dan **Pulihkan data sebelum restore** di kartu Restore (menampilkan waktu dan jumlah transaksi salinan). Memulihkan salinan juga menyimpan data yang sedang dipakai sebagai salinan baru, jadi bisa dibalik lagi (saling tukar).
- Batasan: hanya satu tingkat (restore berikutnya menimpa salinan lama), tersimpan di browser yang sama dan ikut hilang kalau data situs dihapus, tidak ikut file backup, dan tidak terenkripsi (sama seperti data aslinya di perangkat).
- Salinan memuat pengaturan periode juga, jadi Urungkan mengembalikan tanggal mulai periode sebelumnya.

## Struktur kode
- `src/App.tsx` menjadi komponen koordinator (~630 baris) dengan state dan handler per domain dipisahkan ke custom hooks di `src/hooks/`: `useFinanceData`, `useTransactionActions`, `usePlanActions`, `useDebtActions`, dan `useBackupActions`, serta preferensi/pengingat di `src/preferences.ts` dan `src/reminders.ts`.
- Tampilan tiap halaman ada di komponen sendiri: `DashboardPage`, `TransactionsPage`, `BudgetPage`, `CategoryPage`, `RecurringPage`, `SavingsPage`, `DebtPage`, `ReportPage`, `AccountsPage`, `BackupPage`, serta `BottomNav` untuk layar HP.
- `ModalForm` adalah kerangka bersama form modal. Form transaksi (`TransactionModal`), form pembayaran hutang (`DebtPayModal`), input nominal (`AmountField`), dan dialog konfirmasi (`ConfirmDialog`) dipisahkan sebagai komponen sendiri.
- Logika murni (aturan, hitungan, filter) ada di berkas `*Rules.ts` / `transactionFilter.ts` dan diuji terpisah dari tampilan. Kueri terindeks dan cache agregasi bulanan tersedia di `src/db.ts`.
- Skrip pemeriksaan statis tersedia lewat `npm run check:code` (`scripts/check-code.mjs`).

## Edit transaksi
- Transaksi di rekening yang sedang diarsipkan tidak bisa diedit (aktifkan rekeningnya dulu).
- Mengubah jenis (misalnya expense jadi transfer) membuang field lama yang tidak relevan, jadi tidak ada `categoryId` sisa di transfer.
- "Urungkan" setelah edit hanya jalan kalau transaksi belum diubah atau dihapus lagi sejak itu.

## PWA dan deployment
- Service worker hanya aktif di **build produksi** (`npm run build`), bukan di `npm run dev`. Coba lewat `npm run preview`.
- Service worker butuh **HTTPS** (kecuali `localhost`). Hosting statis seperti Vercel, Netlify, Cloudflare Pages, atau GitHub Pages sudah cukup.
- Manifest memakai `start_url` dan `scope` `/`. Kalau di-hosting di subfolder (misalnya GitHub Pages `user.github.io/repo/`), set `base` di `vite.config.ts` dan ubah `start_url`/`scope` di manifest.
- Mode update `prompt`: versi baru tidak dipasang otomatis supaya form yang sedang diisi tidak hilang. Tombol "Versi baru tersedia · Muat ulang" muncul di sidebar.
- Setelah deploy baru, pengguna yang sudah meng-install perlu membuka app dua kali (atau menekan "Muat ulang") untuk pindah ke versi baru.

## Aturan rekening
- Rekening hanya bisa diarsipkan kalau saldonya **nol** dan masih ada rekening aktif lain. Ini menjaga "Total saldo" (hanya rekening aktif) tetap benar.
- Rekening arsip tidak muncul di pilihan form transaksi, tapi riwayatnya tetap tampil.
- Transaksi di sampah tidak bisa dipulihkan ke rekening yang sedang diarsipkan. Aktifkan rekeningnya dulu.

## Menjalankan aplikasi
Butuh Node.js 20 atau lebih baru.

```bash
npm install
npm run dev
```

Buka URL lokal yang ditampilkan Vite.

## Build produksi
```bash
npm run build
npm run preview
```

Folder hasil build ada di `dist/`. Folder ini dapat di-deploy ke static hosting.

## Test
```bash
npm test          # sekali jalan
npm run test:watch
npm run lint      # ESLint + pemeriksaan accessibility JSX
```
Vitest + jsdom + fake-indexeddb. Mencakup logika saldo, aturan rekening, pengingat backup, validasi backup, migrasi database v1 sampai v6, anggaran, laporan, tagihan rutin, tabungan, branding/kesiapan publish (termasuk gerbang `check:publish`), aturan CSS khusus HP, dan alur UI (form rekening, arsip, edit, hapus/urungkan/sampah, banner backup, persist, PWA, anggaran, laporan, tagihan, tabungan, hutang, sinkronisasi antar-tab).

Untuk uji browser sungguhan:
```bash
npx playwright install chromium
npm run build
npm run test:e2e
```
E2E Playwright saat ini memeriksa backup/download dan membuka aplikasi dari build produksi saat offline setelah service worker aktif. Jalankan `npm run test:e2e` hanya setelah `npm run build`, karena server preview membaca folder `dist/`.

## Checklist sebelum publish
Jalankan `npm run check:publish` sebelum merilis. Skrip ini **gagal** selama ada yang belum siap (penanda `ISI-DULU` di kebijakan privasi, lisensi basi, ikon salah ukuran, isi `dist/` tidak lengkap) dan hanya memberi catatan untuk hal yang tidak bisa dicek otomatis.

**Sudah ada di proyek ini**
- Ikon asli FamFin (`public/icon.svg`): rumah + koin, digambar dari bentuk geometris dasar. Tidak memakai aset, font, atau path dari pihak lain. Semua PNG di `public/icons/` dirender dari SVG itu.
- Font DM Sans dan Plus Jakarta Sans (lisensi SIL OFL 1.1) di-bundle lokal lewat `@fontsource`. Tidak ada request ke Google Fonts atau server pihak ketiga (dijaga oleh tes).
- `public/THIRD_PARTY_NOTICES.txt`: pemberitahuan lisensi semua library dan font yang ikut terkirim (MIT, ISC, Apache-2.0, OFL-1.1), dapat dibuka dari halaman Backup & Restore. **Jalankan `npm run notices` setiap kali dependency berubah.** Ada tes yang gagal kalau berkas ini basi.
- `public/privacy.html`: kebijakan privasi (nama pengelola, hosting, tanggal, dan email kontak sudah terisi) yang mengikuti perilaku aplikasi (data lokal, tanpa akun/analitik/pelacak, pengakuan soal log akses hosting, backup tidak terenkripsi secara bawaan, enkripsi opsional). Ditautkan dari panel "Tentang FamFin" dan di-precache agar bisa dibuka offline.
- `package.json` diberi `"license": "UNLICENSED"` (kode FamFin milik kamu, belum diberi lisensi terbuka). Ganti kalau ingin merilisnya sebagai open source.

**Perlu kamu isi/putuskan sendiri**
- **Jaga `public/privacy.html` tetap akurat**: penanda `ISI-DULU` sudah terisi semua (skrip `check:publish` tetap menolak kalau ada yang tersisa, berguna kalau kamu memakai halaman ini sebagai templat). Ubah tanggal berlaku setiap kali isinya berubah. Halaman ini **bukan nasihat hukum**; sesuaikan dengan peraturan yang berlaku bagi kamu dan pengguna kamu. Kalau perilaku aplikasi berubah (analitik, login, sinkronisasi), kebijakan ini wajib ikut diperbarui.
- **Nama "FamFin":** pencarian singkat menemukan pemakaian lain, termasuk aplikasi catatan keuangan keluarga berbahasa Indonesia bernama "FamFina" (App Store dan Play Store) dan "FamFi" di App Store. Ini bukan izin merek, dan keputusan nama sengaja ditunda. Cek di PDKI (pdki-indonesia.dgip.go.id), pencarian Play Store/App Store, domain, dan akun media sosial sebelum memakainya secara komersial. Kalau diganti, ubah: `src/brand.ts`, `index.html`, `vite.config.ts` (manifest), `package.json`, `public/icon.svg` (judul/aria-label), `public/privacy.html`, README, dan tes `src/brand.test.ts`. **Jangan hapus `"FamFin"` dari `ACCEPTED_APP_IDS` di `src/backupSchema.ts`**, supaya backup lama tetap bisa di-restore.
- **Klaim di tagline:** "tanpa internet" dan "tanpa server" kurang akurat (pemuatan pertama butuh internet dan hosting statis). Lihat catatan akurasi di atas.
- **Uji di perangkat sungguhan** (lihat panduan di bawah).

**Hasil audit tampilan HP (statis, dari CSS)** sudah diperbaiki: input 16px di layar kecil (mencegah zoom otomatis iOS), target sentuh minimal ~40px di layar sentuh (tombol Ubah/Jeda/Hapus bersebelahan), sidebar bisa di-scroll, modal memakai `dvh`, dan kartu ringkasan tidak meluap di layar 320px. Aturan ini dijaga tes (`src/mobile.test.ts`), tetapi **layout sebenarnya belum dilihat di browser/perangkat**. Hal yang masih berupa catatan desain, bukan bug: teks meta berukuran 10-12px cukup kecil untuk dibaca di HP, dan tabel Transaksi memakai scroll horizontal (8 kolom) alih-alih tampilan kartu.

**Panduan uji di perangkat**
1. Tampilan: `npm run dev`, buka `http://<IP-laptop>:5173` dari HP di WiFi yang sama (server dev sudah mendengarkan semua antarmuka; jangan lakukan ini di WiFi publik). Cek tiap halaman dan tiap form, khususnya form di Tagihan, Tabungan, dan Anggaran, saat keyboard layar terbuka.
2. Install dan offline: PWA butuh HTTPS, jadi deploy dulu ke hosting statis (preview URL Vercel/Netlify/Cloudflare Pages cukup). Buka sekali, pasang ke layar utama, matikan data/WiFi, lalu buka lagi. Pastikan halaman Kebijakan privasi dan Lisensi juga terbuka offline.
3. Data: catat beberapa transaksi, backup, hapus data situs, restore. Pastikan semua halaman terisi lagi.

## Catatan penting
- Database berada di IndexedDB browser dan terpisah untuk setiap browser/profil/perangkat.
- Menghapus data situs/browser dapat menghapus database. Lakukan backup JSON berkala.
- Backup JSON secara bawaan tidak terenkripsi; isi password saat export untuk mengenkripsinya (lihat Keamanan). Simpan di lokasi yang aman.
- Restore mengganti data yang ada. Selalu export backup terbaru sebelum restore. Salinan otomatis sebelum restore hanya cadangan darurat (satu tingkat, di browser yang sama), bukan pengganti backup.
- `navigator.storage.persist()` hanyalah permintaan: keputusannya ada di browser dan bukan jaminan. Menghapus data situs secara manual tetap menghapus semuanya, jadi backup tetap wajib.
- Waktu "backup terakhir" dicatat saat unduhan dipicu. Browser tidak bisa memastikan file benar-benar tersimpan di tempat yang aman. Waktu ini disimpan di localStorage perangkat (tidak ikut file backup).
- Perilaku offline dan install PWA **belum diuji di browser sungguhan** pada rilis ini; yang sudah diverifikasi adalah isi build (manifest, precache, tidak ada request eksternal) dan logika UI. Uji manual: buka versi produksi, matikan jaringan, muat ulang.
- Enkripsi seluruh database di perangkat (data tetap polos di IndexedDB) belum ada.
- Data disegarkan saat tab kembali terlihat, jadi membuka FamFin di dua tab/jendela tidak lagi menampilkan data basi. Tetap hindari mengedit hal yang sama di dua tab sekaligus.
- Belum ada: ekspor PDF (CSV transaksi per periode sudah ada di halaman Laporan) dan notifikasi push (pengingat tagihan dan peringatan anggaran hanya terlihat saat aplikasi dibuka). Anggaran belum punya rollover sisa antar bulan.

## Build APK Android (v0.9.14+)

APK/AAB dibuat oleh workflow `.github/workflows/android-build.yml` (Actions → *Build Android* → Run workflow, atau push tag `v*`).
Plugin Capacitor (`app`, `filesystem`, `share`, `splash-screen`) sekarang ada di `package.json`, jadi ikut terdeteksi `cap sync`.
Di dalam APK, Download backup / Bagikan / Unduh CSV membuka menu Simpan-Bagikan Android (Drive, WhatsApp, dll.).
Lokal: `npm run build && npm run android:prepare` lalu `cd android && ./gradlew assembleDebug`.
