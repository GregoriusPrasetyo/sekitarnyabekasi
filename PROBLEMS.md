# PROBLEMS — Laporan Bug, Celah Keamanan, & Error Program

Dokumen ini merangkum seluruh bug fungsional, celah keamanan, inkonsistensi skema/UI, dan error yang ditemukan pada seluruh berkas program **Sekitarnya Bekasi** berdasarkan inspeksi kode sumber dan pengujian langsung.

> [!NOTE]
> **Update Perbaikan Critical (Terintegrasi Penuh dengan Supabase, Tanpa Database Lokal):**
> Seluruh 4 temuan **CRITICAL (`CRIT-01` s.d. `CRIT-04`)** telah diperbaiki bersama sejumlah temuan terkait (`HIGH-01` bagian fallback lokal, `HIGH-02`, `HIGH-03`, `HIGH-05`, `MED-01`, `MED-05` refresh `all-reports`, dan `LOW-01`):
> - **RLS Ketat & RPC Server-Side ([`Database/supabase_schema.sql`](Database/supabase_schema.sql))**: Policy `Allow public all access` dihapus. Tabel `users`, `user_sessions`, `laporan_masalah`, `tindak_lanjut`, `komentar_laporan`, `notifikasi`, `validasi_ai`, dan `laporan_sistem` dikunci lewat RLS dan hanya diakses/dimutasi melalui fungsi RPC `SECURITY DEFINER`.
> - **Anti-Pemalsuan Sesi `localStorage` ([`auth.js`](auth.js), [`db.js`](db.js))**: Objek sesi JSON & `setSession()` dihapus; klien hanya menyimpan token acak 64-hex yang diverifikasi ulang ke tabel `user_sessions` melalui `rpc_get_session` dan divalidasi di setiap RPC PostgreSQL (`_resolve_session`).
> - **Registrasi Pemda Wajib Verifikasi Admin ([`pemda.html`](pemda.html), [`admin.html`](admin.html), [`Database/supabase_schema.sql`](Database/supabase_schema.sql))**: Akun `pemda` baru berstatus `menunggu_verifikasi` tanpa sesi login hingga disetujui/ditolak oleh Admin lewat menu Manajemen Pengguna (`rpc_admin_verify_user`).
> - **100% Supabase Cloud Tanpa Database Lokal ([`auth.js`](auth.js), [`db.js`](db.js))**: Seluruh mock `localStorage` (`sb_mock_*`, `defaultAccounts`) dan fallback autentikasi lokal dihapus; kegagalan koneksi/query Supabase langsung mengembalikan pesan error eksplisit.
>
> **Catatan Deploy:** Jalankan ulang [`Database/supabase_schema.sql`](Database/supabase_schema.sql) di **Supabase Dashboard → SQL Editor** agar tabel `user_sessions`, `komentar_laporan`, kolom `status_akun`, policy RLS baru, seed data, dan fungsi RPC tersedia.

---

## Ringkasan Temuan

| Tingkat Keparahan | Jumlah | Fokus Utama |
|---|---:|---|
| **CRITICAL** | 4 | Kebijakan RLS Supabase terbuka penuh, pemalsuan session `localStorage`, registrasi Pemda tanpa verifikasi admin, fallback autentikasi lokal saat DB gagal |
| **HIGH** | 8 | Silent data loss saat Supabase error / kuota `localStorage`, fitur komentar & notifikasi belum tersambung ke DB, seed `infrastruktur` SQL kosong (FK error), bypass validasi teks/URL, desinkronisasi file `*/index.html` |
| **MEDIUM** | 8 | Path relatif `../` rapuh di portal root, tombol Pengaturan Supabase hilang (dead modal), URL gambar rusak di `index.html`, refresh/filter UI dashboard tidak sinkron, status filter tidak lengkap, tidak ada proteksi double-submit |
| **LOW** | 5 | Kelas Tailwind v4 pada CDN v3, variabel mati `BASE`, null-check `timeAgo` & header admin hardcoded, aksesibilitas modal, header `X-XSS-Protection` usang |

---

## 1. CRITICAL (Harus Segera Diperbaiki)

### [CRIT-01] Kebijakan Row-Level Security (RLS) Supabase Terbuka Penuh & Kolom `users.password` Terekspos Publik
- **Lokasi**: [`Database/supabase_schema.sql`](Database/supabase_schema.sql#L176-L195), [`supabase-config.js`](supabase-config.js#L13-L15), [`auth.js`](auth.js#L400-L418)
- **Deskripsi**: Seluruh 7 tabel (`users`, `infrastruktur`, `laporan_masalah`, `validasi_ai`, `tindak_lanjut`, `notifikasi`, `laporan_sistem`) memakai kebijakan RLS permisif:
  ```sql
  CREATE POLICY "Allow public all access on users" ON users FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
  ```
  Sementara `supabase-config.js` mengekspos `url` dan `anonKey` secara publik di sisi klien.
- **Dampak**: Siapa pun di internet yang menggunakan `anonKey` publik dapat memanggil REST API PostgREST Supabase secara langsung untuk:
  - Membaca seluruh isi tabel `users` (termasuk email, nomor telepon, dan hash PBKDF2 seluruh akun).
  - Menyisipkan akun `role = 'admin'` langsung ke database (melewati larangan di `AuthApp.signUp()`).
  - Menghapus atau memanipulasi seluruh `laporan_masalah`, `tindak_lanjut`, dan `laporan_sistem` tanpa login.
- **Solusi**: Gunakan Supabase Auth (JWT) atau Edge Functions / RPC untuk login & penulisan data, hapus policy `USING (true)` pada `users`, dan terapkan kebijakan RLS berbasis peran & `auth.uid()`.

### [CRIT-02] Autentikasi, Session, & RBAC Hanya Mengandalkan `localStorage` Tanpa Token Terverifikasi
- **Lokasi**: [`auth.js`](auth.js#L276-L289), [`auth.js`](auth.js#L580-L595), [`db.js`](db.js#L12-L21)
- **Deskripsi**: `AuthApp.setSession()` menyimpan objek JSON mentah ke `localStorage` (`sekitarnyabekasi_session`) tanpa masa kedaluwarsa, tanpa token/HMAC, dan tanpa verifikasi server. `DBService.requireSession()` hanya membaca ulang objek `localStorage` tersebut untuk menentukan hak akses (`masyarakat`, `pemda`, `admin`). Selain itu, `AuthApp.setSession` diekspos pada API publik `window.AuthApp`.
- **Dampak**: Pengguna mana pun dapat membuka DevTools Console dan menjalankan:
  ```js
  localStorage.setItem('sekitarnyabekasi_session', JSON.stringify({ user_id: 1, username: 'admin', role: 'admin' }));
  ```
  untuk langsung memperoleh akses penuh Super Admin pada antarmuka `admin.html` dan seluruh operasi `DBService`.
- **Solusi**: Gunakan sesi JWT resmi dari Supabase Auth (atau backend session cookie `HttpOnly`) sehingga verifikasi peran dilakukan di sisi server/PostgreSQL, bukan dari JSON `localStorage`.

### [CRIT-03] Pendaftaran Akun Pemda (`role = 'pemda'`) Langsung Aktif Tanpa Verifikasi Admin
- **Lokasi**: [`pemda.html`](pemda.html#L100-L102), [`pemda.html`](pemda.html#L387-L401), [`auth.js`](auth.js#L463-L578)
- **Deskripsi**: UI `pemda.html` menampilkan pemberitahuan *"Pendaftaran OPD baru memerlukan verifikasi admin"*, namun `AuthApp.signUp('pemda', ...)` langsung membuat akun dengan `role: 'pemda'`, memanggil `setSession(safeUser)`, dan membuka Dashboard Pemda dalam 1 detik tanpa mekanisme status `pending` / persetujuan admin.
- **Dampak**: Siapa saja di internet dapat mendaftar sebagai akun Pemerintah Daerah (OPD), langsung masuk ke portal Pemda, lalu mengubah status laporan warga (`selesai`, `ditolak`) serta mengirim tanggapan resmi palsu.
- **Solusi**: Tambahkan kolom `is_verified` / `status_akun` pada tabel `users`, tahan akun baru `pemda` dalam status pending, dan blokir login Pemda sebelum disetujui Admin.

### [CRIT-04] Fallback Diam-Diam ke Akun Seed Lokal Saat Query Supabase Gagal
- **Lokasi**: [`auth.js`](auth.js#L426-L454)
- **Deskripsi**: Pada fungsi `login()`, apabila client Supabase sudah terkonfigurasi tetapi query mengalami error jaringan/server, blok `catch (err)` hanya mencetak `console.warn` lalu jatuh ke verifikasi akun lokal `defaultAccounts` (`admin`, `disbima_bekasi`, `dishub_bekasi`, `warga_bekasi`).
- **Dampak**: Jika koneksi ke Supabase terganggu atau sengaja diblokir di sisi klien (mis. memblokir domain `*.supabase.co` di DevTools), kredensial seed lama tetap dapat dipakai untuk login lokal meskipun password akun di Supabase sudah diubah atau dinonaktifkan.
- **Solusi**: Pisahkan secara tegas antara "Supabase tidak dikonfigurasi (Mode Demo)" dengan "Supabase gagal diakses"; jangan lakukan fallback autentikasi jika Supabase aktif namun gagal merespons.

---

## 2. HIGH (Bug Fungsional & Celah Penting)

### [HIGH-01] Silent Data Loss: Kegagalan Write Supabase & `QuotaExceededError` `localStorage` Ditelan dan Tetap Mengembalikan `success: true`
- **Lokasi**: [`db.js`](db.js#L132-L136), [`db.js`](db.js#L281-L308), [`db.js`](db.js#L364-L386), [`db.js`](db.js#L401-L435), [`db.js`](db.js#L517-L535), [`auth.js`](auth.js#L357-L364)
- **Deskripsi**:
  1. Ketika operasi `insert`/`update`/`delete` ke Supabase gagal (misalnya ditolak constraint SQL atau jaringan putus), fungsi di `db.js` menangkap error, menyimpannya ke `localStorage` (`sb_mock_*`), dan **tetap mengembalikan `{ success: true }`**. Akibatnya pengguna mengira data tersimpan di server, padahal ketika `getLaporan()` dijalankan lagi saat Supabase online, data dari `localStorage` tidak pernah terlihat.
  2. Pada `submitTindakLanjut()` (`db.js:339-366`), jika `insert` ke `tindak_lanjut` berhasil namun `update` ke `laporan_masalah` gagal, terjadi penulisan parsial di Supabase sebelum fungsi jatuh ke `localStorage`.
  3. `setLocalData()` dan `saveMockUser()` membungkus `localStorage.setItem()` dengan `catch (e) {}` kosong. Karena `security.js:199` mengizinkan Data URL foto hingga `2_800_000` karakter (~2,8 MB; dan PNG dari canvas tidak terkompresi oleh argumen kualitas `0.82`), menyimpan 2 laporan berfoto langsung melampaui batas ~5 MB `localStorage`, memicu `QuotaExceededError` yang ditelan diam-diam, lalu UI tetap menampilkan *"Laporan berhasil dikirim!"*.
- **Solusi**: Kembalikan error eksplisit saat Supabase gagal ketika mode cloud aktif, serta tangkap dan laporkan `QuotaExceededError` saat penyimpanan lokal gagal.

### [HIGH-02] Fitur Komentar Forum Publik Tidak Memiliki Tabel Database & Tidak Tersimpan ke Supabase
- **Lokasi**: [`db.js`](db.js#L590-L625), [`masyarakat.html`](masyarakat.html#L565-L620), [`Database/supabase_schema.sql`](Database/supabase_schema.sql)
- **Deskripsi**: `DBService.getKomentar()` dan `DBService.addKomentar()` hanya membaca dan menulis ke `localStorage` (`sb_mock_komentar`). Tidak ada tabel `komentar` di `Database/supabase_schema.sql` dan tidak ada query Supabase sama sekali.
- **Dampak**: Komentar warga di Forum Publik hanya terlihat di browser pengirim sendiri dan tidak pernah disinkronkan ke pengguna lain maupun ke database Supabase Cloud.
- **Solusi**: Tambahkan tabel `komentar_laporan` pada `Database/supabase_schema.sql` beserta validasi & operasi `sb.from('komentar_laporan')` di `db.js`.

### [HIGH-03] Tabel `infrastruktur` SQL Kosong Tanpa Data Seed → Memicu Error Foreign Key saat `createLaporan()`
- **Lokasi**: [`Database/supabase_schema.sql`](Database/supabase_schema.sql#L76-L94), [`db.js`](db.js#L103-L108), [`db.js`](db.js#L256), [`db.js`](db.js#L293-L294), [`db.js`](db.js#L577-L587), [`masyarakat.html`](masyarakat.html#L703-L704)
- **Deskripsi**: `supabase_schema.sql` membuat tabel `infrastruktur` dan FK `laporan_masalah.infrastruktur_id REFERENCES infrastruktur(infrastruktur_id)`, tetapi **tidak menyertakan `INSERT INTO infrastruktur`** di skrip seed.
  - Saat database baru dijalankan, `getInfrastruktur()` melihat `data.length === 0` lalu jatuh ke `DEFAULT_INFRASTRUKTUR` (`id: 1..4`).
  - Saat warga memilih salah satu fasilitas tersebut dan mengirim laporan ke Supabase, PostgreSQL menolak `INSERT` karena pelanggaran Foreign Key (`infrastruktur_id` tidak ada di tabel `infrastruktur`), yang kemudian memicu bug `[HIGH-01]`.
  - Selain itu, pada fallback lokal (`db.js:293-294`), jika user tidak memilih fasilitas (`value=""`), `masyarakat.html:704` mengirim teks `'– Pilih Infrastruktur –'` sedangkan `db.js:293` mengganti `null` menjadi `infrastruktur_id: 1`.
- **Solusi**: Tambahkan data awal `INSERT INTO infrastruktur` di `supabase_schema.sql` dan biarkan `infrastruktur_id` bernilai `null` jika user tidak memilih opsi apa pun.

### [HIGH-04] Fitur `notifikasi` Dibuat di Database Namun Tidak Pernah Ditampilkan ke Masyarakat
- **Lokasi**: [`Database/supabase_schema.sql`](Database/supabase_schema.sql#L133-L140), [`db.js`](db.js#L353-L361), [`pemda.html`](pemda.html#L542), [`masyarakat.html`](masyarakat.html)
- **Deskripsi**: `submitTindakLanjut()` menyisipkan record ke tabel `notifikasi`, dan UI Pemda menampilkan pesan *"Pelapor akan menerima notifikasi"*. Namun `db.js` tidak memiliki fungsi `getNotifikasi()` dan `masyarakat.html` tidak memiliki antarmuka notifikasi sama sekali.
- **Dampak**: Pelapor tidak pernah melihat notifikasi tindak lanjut di portalnya.

### [HIGH-05] File Portal Root (`*.html`) Tidak Sinkron dengan Salinan Subdirektori (`*/index.html`)
- **Lokasi**: [`masyarakat.html`](masyarakat.html) vs [`masyarakat/index.html`](masyarakat/index.html), [`pemda.html`](pemda.html) vs [`pemda/index.html`](pemda/index.html), [`admin.html`](admin.html) vs [`admin/index.html`](admin/index.html)
- **Deskripsi**: Hasil `diff -u` menunjukkan ketiga file root telah dimodifikasi (kotak informasi keamanan di bawah form login dihapus pada `masyarakat.html`, `pemda.html`, `admin.html`), sedangkan file `*/index.html` masih versi sebelumnya.
- **Dampak**: Bergantung pada konfigurasi server/hosting (rewrite Vercel ke `/masyarakat.html` vs static hosting direktori `/masyarakat/`), pengguna mendapatkan tampilan HTML yang berbeda dan perbaikan di satu lokasi tidak otomatis tercermin di lokasi lain.

### [HIGH-06] Celah Bypass & False Positive pada Validasi Input (`security.js` & `supabase_schema.sql`)
- **Lokasi**: [`security.js`](security.js#L44-L134), [`security.js`](security.js#L192-L243), [`Database/supabase_schema.sql`](Database/supabase_schema.sql#L95-L96)
- **Deskripsi** (terverifikasi lewat uji Node.js):
  1. **False positive teks normal (`security.js:49`)**: Pola `/<[^>]*>/i` memblokir kalimat normal yang memiliki simbol `<` dan `>` dalam satu teks, misalnya `"Lubang lebar < 20 cm dan dalam > 15 cm"` ditolak sebagai skrip berbahaya.
  2. **False positive angka versi (`security.js:84`)**: Pola IPv4 memblokir angka versi biasa seperti `"Versi 1.2.3.4 rusak"` atau menyebutkan domain resmi seperti `"bekasikota.go.id"` sebagai tautan mencurigakan.
  3. **Bypass karakter zero-width (`security.js:104`)**: `validateTextInput()` hanya menghapus `\u0000`, bukan karakter zero-width (`\u200B`, `\u200C`, `\u200D`, `\uFEFF`), sehingga `https\u200b://evil.com` lolos `containsSuspiciousLink()`.
  4. **Bypass double-encoding (`security.js:53`)**: `%253Cscript%253E` tidak terdeteksi oleh `containsMaliciousScript()`.
  5. **Bypass ekstensi berbahaya pada query string (`security.js:238`)**: Regex `\.(?:html?|php|...|svg)(?:$|\?)` lolos jika setelah ekstensi ada parameter `&`, contoh: `https://evil.com/get?file=shell.php&v=1` menghasilkan `{ valid: true }`. Selain itu, URL non-gambar tanpa ekstensi seperti `https://evil.com/login` juga lolos `validateUploadUrl()`.
  6. **Konversi WebP → JPEG (`security.js:333`)**: Gambar `.webp` transparan dikonversi paksa menjadi `image/jpeg` sehingga transparansi hilang.
  7. **Constraint SQL tidak lengkap (`supabase_schema.sql:95-96, 124, 151`)**: Constraint `CHECK` hanya mengecek `<script` dan `https?://`, sehingga belum memblokir `<img onerror=...>`, `<svg onload=...>`, `javascript:`, `www.`, atau `catatan_admin`.

### [HIGH-07] Race Condition (TOCTOU) pada Pendaftaran `signUp()` & Risiko Tabrakan ID `Date.now()`
- **Lokasi**: [`auth.js`](auth.js#L509-L574), [`db.js`](db.js#L288), [`db.js`](db.js#L375), [`db.js`](db.js#L524), [`db.js`](db.js#L614)
- **Deskripsi**:
  - `signUp()` melakukan `SELECT` cek duplikat lalu `INSERT` secara terpisah (non-atomik), serta langsung mengembalikan `err.message` mentah dari PostgreSQL jika terjadi race condition conflict.
  - Mode lokal memakai `Date.now()` sebagai `user_id`, `laporan_id`, `tindak_lanjut_id`, `kendala_id`, dan `komentar_id`. Pembuatan data beruntun dalam 1 milidetik yang sama akan menghasilkan ID identik (menimbulkan tabrakan saat `Map.set` atau pencarian `.find()`).

### [HIGH-08] Tidak Ada Rate Limiting Login & Tidak Ada Batas Panjang Maksimum Password
- **Lokasi**: [`auth.js`](auth.js#L52-L70), [`auth.js`](auth.js#L202-L265), [`auth.js`](auth.js#L367-L460)
- **Deskripsi**: `AuthApp.login()` tidak memiliki pembatasan percobaan gagal (rate limiting / cooldown) dan `validatePassword()` maupun `login()` tidak membatasi panjang maksimum string password.
- **Dampak**: Pengiriman password sangat panjang (mis. jutaan karakter) memicu komputasi PBKDF2-SHA256 100.000 iterasi yang membebani CPU tab browser (khususnya jika fallback pure-JS `pbkdf2Pure()` aktif di HTTP non-localhost, di mana komputasi berjalan sinkron dan membekukan UI).

---

## 3. MEDIUM (Bug Logika, UI, & Pemeliharaan)

### [MED-01] Path Relatif `../` pada File HTML Root Berisiko 404 di Subpath Hosting (GitHub Pages / `file://`)
- **Lokasi**: [`masyarakat.html`](masyarakat.html#L13-L16), [`masyarakat.html`](masyarakat.html#L38), [`masyarakat.html`](masyarakat.html#L197), [`pemda.html`](pemda.html#L11-L14), [`admin.html`](admin.html#L11-L14)
- **Deskripsi**: Ketiga file portal di root direktori memakai `<script src="../supabase-config.js">`, `../security.js`, `../auth.js`, `../db.js`, serta `href="../index.html"` dan `AuthApp.logout('../index.html')`. Ini hanya kebetulan berjalan di root domain HTTP karena browser menghentikan `..` di `/`, tetapi akan **404 (membuat seluruh JS gagal dimuat)** jika di-deploy di subpath seperti `https://username.github.io/sekitarnyabekasi/masyarakat.html` (padahal `README.md` menyebut mendukung GitHub Pages) atau dibuka lewat `file://`.
- **Catatan**: `masyarakat.html:385` bahkan mendefinisikan `const BASE = location.pathname.includes('/masyarakat/') ? '../' : './';`, namun variabel tersebut tidak pernah digunakan sama sekali.

### [MED-02] Modal Konfigurasi Supabase (`#modal-config`) Tidak Bisa Dibuka dari UI (`openConfigModal` Yatim)
- **Lokasi**: [`index.html`](index.html#L295-L322), [`index.html`](index.html#L688-L711), [`supabase-config.js`](supabase-config.js#L5)
- **Deskripsi**: `index.html` masih mendefinisikan modal `#modal-config` beserta fungsi `openConfigModal()`, `closeConfigModal()`, dan `saveConfig()`, namun **tidak ada tombol/tautan di seluruh HTML** yang memanggil `openConfigModal()`. Footer di `index.html:271-274` hanya menampilkan teks hak cipta tanpa tombol pengaturan.

### [MED-03] URL Gambar Rusak (Corrupted Proxy URL) pada Tempat Ikonik "Summarecon Bekasi"
- **Lokasi**: [`index.html`](index.html#L472)
- **Deskripsi**: URL foto untuk item `Flyover & Bundaran Summarecon Bekasi` tertulis:
  `.../aHR0cHM6Ly9jbXMubWFsa2VsYXBhZ2FkaW5nLmNvbS9pbWFnZXMvY29tcGFueS9z/bWItaW1hZ2UtMS5q/cGcw=800&auto=format&fit=crop&q=80`
  Bagian Base64 terakhir (`cGcw` = `pg0`) dan tambahan parameter `=800&auto=format&fit=crop&q=80` merusak URL proxy gambar sehingga selalu gagal dimuat dan jatuh ke placeholder SVG.

### [MED-04] Peta Interaktif Masyarakat (`loadMap()`) Tidak Memuat Ulang Marker Setelah Laporan Baru Dibuat
- **Lokasi**: [`masyarakat.html`](masyarakat.html#L658-L678)
- **Deskripsi**: Baris 659 langsung keluar lebih awal: `if (mapInstance) { mapInstance.invalidateSize(); return; }`. Jika pengguna pernah membuka tab *Peta Interaktif*, lalu membuat laporan baru dan membuka tab peta kembali, marker laporan baru tidak pernah ditambahkan ke peta tanpa refresh halaman.

### [MED-05] Daftar `Semua Laporan` Admin & Filter Moderasi Tidak Sinkron Setelah Aksi Spam/Hapus
- **Lokasi**: [`admin.html`](admin.html#L555-L585)
- **Deskripsi**:
  1. `confirmToggleSpam()` dan `confirmDelete()` selalu memanggil `loadModeration('all'); loadStats();`, tanpa memanggil `loadAllReports()` dan tanpa memeriksa hasil `{ success, error }` dari `DBService`. Jika admin menandai spam atau menghapus laporan dari tab **Semua Laporan**, daftar pada tab tersebut tidak ter-refresh.
  2. Jika admin sedang memfilter tab Moderasi (`Spam` atau `Bersih`), setelah aksi `confirmToggleSpam`/`confirmDelete`, daftar direset kembali ke `'all'` tetapi tombol filter aktif (`#mod-btn-spam` / `#mod-btn-clean`) tetap tersorot ungu.

### [MED-06] Inkonsistensi Status Laporan di Portal Pemda, Admin, & Forum Masyarakat
- **Lokasi**: [`Database/supabase_schema.sql`](Database/supabase_schema.sql#L41-L48), [`masyarakat.html`](masyarakat.html#L329-L335), [`masyarakat.html`](masyarakat.html#L668), [`pemda.html`](pemda.html#L204-L209), [`pemda.html`](pemda.html#L273-L278), [`pemda.html`](pemda.html#L485-L500), [`admin.html`](admin.html#L192-L198), [`admin.html`](admin.html#L320-L321)
- **Deskripsi**:
  - Enum SQL memiliki 6 status (`menunggu_validasi`, `terverifikasi`, `dalam_tinjauan`, `sedang_dikerjakan`, `selesai`, `ditolak`).
  - Status `dalam_tinjauan` hilang dari filter Forum & warna marker peta di `masyarakat.html`, hilang dari filter antrean & dropdown `#tl-status` & `statusBadge()` di `pemda.html`, serta hilang dari filter & `statusBadge()` di `admin.html` (`admin.html` juga tidak punya filter `terverifikasi`).
  - Di `pemda.html:485`, antrean menyembunyikan status `ditolak`, sementara `loadResolved()` (`pemda.html:500`) hanya mengambil `selesai`—akibatnya laporan yang ditolak Pemda menghilang dari seluruh tab di Portal Pemda.

### [MED-07] Tidak Ada Proteksi Double-Submit & Konflik Timer `setTimeout` pada Form
- **Lokasi**: [`masyarakat.html`](masyarakat.html#L456-L484), [`masyarakat.html`](masyarakat.html#L607-L620), [`masyarakat.html`](masyarakat.html#L697-L740), [`pemda.html`](pemda.html#L380-L401), [`pemda.html`](pemda.html#L531-L566), [`admin.html`](admin.html#L601-L610)
- **Deskripsi**: Tidak ada tombol submit yang di-disable selama proses async `await`. Selain itu, `submitLaporan`, `doSignup`, `submitTindak`, dan `submitTicketResolve` memakai `setTimeout(..., 1000-1200)` untuk navigasi/menutup modal; klik ganda sebelum timer selesai memicu pengiriman ulang atau error duplikat. Di `masyarakat.html:619`, `submitForumComment` juga memanggil `loadForum()` yang me-render ulang seluruh halaman forum sehingga posisi scroll dan komentar yang sedang diketik di kartu lain ikut hilang.

### [MED-08] Validasi URL Foto Bukti Maksimal 500 Karakter Terlalu Pendek & `validateUploadUrl` Mengabaikan Redirect
- **Lokasi**: [`security.js`](security.js#L209-L211), [`masyarakat.html`](masyarakat.html#L285-L298), [`masyarakat.html`](masyarakat.html#L700)
- **Deskripsi**: URL gambar CDN modern (signed URL / proxy URL) sering kali melebihi 500 karakter sehingga ditolak oleh `validateUploadUrl()`. Selain itu, di `masyarakat.html:433` dan `pemda.html:359`, `handleLapFileUpload`/`handleTlFileUpload` langsung memanggil `SecurityApp.validateAndProcessImageFile` tanpa penjagaan jika `SecurityApp` gagal dimuat.

---

## 4. LOW (Kualitas Kode, Aksesibilitas, & Konfigurasi)

### [LOW-01] Header Admin Menampilkan Email Statis Hardcoded
- **Lokasi**: [`admin.html`](admin.html#L110)
- **Deskripsi**: Berbeda dengan `masyarakat.html` dan `pemda.html` yang mengisi nama/email dari objek `user`, header `admin.html` menuliskan `admin@sekitarnyabekasi.go.id` secara statis di HTML.

### [LOW-02] Kelas Tailwind v4 (`shadow-xs`, `backdrop-blur-xs`) Digunakan pada Tailwind v3 Play CDN
- **Lokasi**: [`index.html`](index.html#L35), [`index.html`](index.html#L279), [`index.html`](index.html#L296), [`index.html`](index.html#L548)
- **Deskripsi**: Tailwind CDN v3 tidak mengenal `shadow-xs` dan `backdrop-blur-xs` (utilitas baru di Tailwind v4; v3 menggunakan `shadow-sm` dan `backdrop-blur-sm`), sehingga efek tersebut tidak teraplikasikan. Sementara di [`admin.html`](admin.html#L358), kelas dinamis `bg-${s.color}-100 text-${s.color}-700` berisiko ter-purge bila proyek berpindah dari CDN ke build Tailwind.

### [LOW-03] `timeAgo()` di `masyarakat.html` & `pemda.html` Tidak Memiliki Penjagaan Nilai Kosong
- **Lokasi**: [`masyarakat.html`](masyarakat.html#L536-L543), [`pemda.html`](pemda.html#L434-L441)
- **Deskripsi**: Berbeda dengan `admin.html:330` yang mengecek `if (!iso) return '-';`, `timeAgo()` di `masyarakat.html` dan `pemda.html` akan menghasilkan `NaN` lalu jatuh ke `'Baru saja'` jika `iso` bernilai `null`/`undefined`.

### [LOW-04] Kurangnya Aksesibilitas & Konsistensi Tutup Modal (Keyboard `Escape` & ARIA)
- **Lokasi**: [`index.html`](index.html#L279-L293), [`pemda.html`](pemda.html#L258-L308), [`admin.html`](admin.html#L209-L253)
- **Deskripsi**: Modal di seluruh halaman belum memiliki `role="dialog"`, `aria-modal="true"`, atau focus trap. Modal di `pemda.html` dan `admin.html` juga belum mendukung penutupan dengan tombol `Escape` (hanya `index.html` yang mendukungnya), dan modal `admin.html` tidak menutup saat klik backdrop.

### [LOW-05] Header Keamanan `vercel.json` Menggunakan Header Usang & Belum Memiliki CSP
- **Lokasi**: [`vercel.json`](vercel.json#L10-L16)
- **Deskripsi**: Header `X-XSS-Protection: 1; mode=block` sudah berstatus deprecated pada browser modern, sedangkan `Content-Security-Policy` (CSP) belum diterapkan. Selain itu, halaman utama [`index.html`](index.html#L296) dan [`supabase-config.js`](supabase-config.js#L13-L15) masih menyisakan kredensial proyek Supabase bawaan langsung di kode sumber publik.
