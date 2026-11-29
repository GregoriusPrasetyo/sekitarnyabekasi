# Sekitarnya Bekasi - Portal Aspirasi Fasilitas Umum Kota Bekasi

Aplikasi web pemetaan kolaboratif & penampung aspirasi fasilitas umum Kota Bekasi berbasis **Supabase Cloud Serverless** (tanpa backend server lokal).

---

## ⚡ Arsitektur Serverless (Supabase Only)

Aplikasi ini tidak memerlukan server Node.js atau Docker lokal. Seluruh operasi database berjalan langsung melalui **Supabase JavaScript Client v2** dari browser secara aman:

- **Frontend**: Single Page Application (HTML5, Tailwind CSS, Leaflet JS).
- **Backend / Database**: Supabase Cloud (PostgreSQL + PostgREST API).
- **Hosting**: Siap di-deploy langsung ke **Vercel**, Netlify, atau GitHub Pages.

---

## 👥 3 Peran Pengguna (Multi-Role)
1. **Masyarakat**: Menyampaikan aspirasi dan keluhan fasilitas umum (Jalan, Jembatan, Drainase, Halte, dll) dengan menentukan titik lokasi pada peta interaktif Leaflet.
2. **Pemda (Pemerintah Daerah)**: Menerima aspirasi masuk, mengklarifikasi status, dan **wajib memberikan balasan resmi & foto bukti perbaikan** pada setiap masalah yang telah ditangani.
3. **Admin (Super Administrator)**: Hak akses tertinggi untuk memoderasi konten spam, menyunting postingan, mengelola hak akses akun, dan meninjau laporan kendala website.

---
