// ==============================================================================
// DATABASE SERVICE (SEKITARNYA BEKASI)
// 100% Supabase Cloud RPC Integration (Tanpa database lokal / localStorage fallback)
// Seluruh sesi, otorisasi peran, & validasi teks/unggahan ditegakkan di klien & PostgreSQL
// ==============================================================================

window.DBService = (function () {
  function getSec() {
    return window.SecurityApp || null;
  }

  function getAuthClient(allowedRoles) {
    const auth = window.AuthApp;
    if (!auth) {
      return { ok: false, error: 'Modul autentikasi tidak tersedia.' };
    }
    const sb = auth.getSupabase();
    if (!sb) {
      return { ok: false, error: 'Koneksi database Supabase tidak tersedia.' };
    }
    const token = auth.getToken();
    const session = auth.getSession();
    if (!token || !session) {
      return { ok: false, error: 'Sesi login tidak valid atau belum terverifikasi. Silakan login ulang.' };
    }
    if (allowedRoles && !allowedRoles.includes(session.role)) {
      return { ok: false, error: 'Akses ditolak: peran Anda tidak memiliki izin untuk aksi ini.' };
    }
    return { ok: true, sb, token, session };
  }

  // 1. Ambil Laporan Masalah (via RPC Supabase)
  async function getLaporan(filter = {}) {
    const auth = window.AuthApp;
    const sb = auth ? auth.getSupabase() : null;
    if (!sb) {
      throw new Error('Koneksi database Supabase tidak tersedia.');
    }

    const token = auth ? auth.getToken() : null;
    const { data, error } = await sb.rpc('rpc_get_laporan', {
      p_token: token,
      p_status: filter.status_laporan || 'all',
      p_is_spam: filter.is_spam === undefined ? null : Boolean(filter.is_spam),
      p_mine_only: Boolean(filter.mine_only)
    });

    if (error) {
      throw new Error(error.message || 'Gagal memuat laporan dari Supabase.');
    }
    if (!data || !data.success) {
      throw new Error((data && data.error) || 'Gagal mengambil data laporan.');
    }
    return Array.isArray(data.data) ? data.data : [];
  }

  // 2. Buat Laporan Baru (Masyarakat / Pemda / Admin terautentikasi)
  async function createLaporan(payload) {
    const ctx = getAuthClient(['masyarakat', 'pemda', 'admin']);
    if (!ctx.ok) return { success: false, error: ctx.error };

    const sec = getSec();
    let judulClean = (payload.judul_laporan || '').trim();
    let deskClean = (payload.deskripsi_masalah || '').trim();
    let fotoClean = (payload.foto_bukti || '').trim();
    let latNum = parseFloat(payload.latitude);
    let lngNum = parseFloat(payload.longitude);

    if (sec) {
      const jCheck = sec.validateTextInput(payload.judul_laporan, 'Judul Laporan', { required: true, minLength: 5, maxLength: 255 });
      if (!jCheck.valid) return { success: false, error: jCheck.error };
      judulClean = jCheck.value;

      const dCheck = sec.validateTextInput(payload.deskripsi_masalah, 'Deskripsi / Komentar Laporan', { required: true, minLength: 10, maxLength: 2000 });
      if (!dCheck.valid) return { success: false, error: dCheck.error };
      deskClean = dCheck.value;

      const fCheck = sec.validateUploadUrl(payload.foto_bukti);
      if (!fCheck.valid) return { success: false, error: fCheck.error };
      fotoClean = fCheck.value;

      const cCheck = sec.validateCoordinates(payload.latitude, payload.longitude);
      if (!cCheck.valid) return { success: false, error: cCheck.error };
      latNum = cCheck.latitude;
      lngNum = cCheck.longitude;
    }

    const infraId = payload.infrastruktur_id ? parseInt(payload.infrastruktur_id, 10) : null;

    try {
      const { data, error } = await ctx.sb.rpc('rpc_create_laporan', {
        p_token: ctx.token,
        p_infrastruktur_id: Number.isFinite(infraId) ? infraId : null,
        p_judul: judulClean,
        p_deskripsi: deskClean,
        p_foto_bukti: fotoClean,
        p_latitude: latNum,
        p_longitude: lngNum
      });

      if (error) {
        return { success: false, error: 'Gagal menyimpan laporan ke Supabase: ' + error.message };
      }
      if (!data || !data.success) {
        return { success: false, error: (data && data.error) || 'Gagal menyimpan laporan.' };
      }
      return { success: true, data: data.data };
    } catch (err) {
      return { success: false, error: 'Koneksi ke Supabase terputus saat mengirim laporan.' };
    }
  }

  // 3. Tanggapan / Tindak Lanjut Resmi Masalah (Khusus Pemda terverifikasi & Admin)
  async function submitTindakLanjut(payload) {
    const ctx = getAuthClient(['pemda', 'admin']);
    if (!ctx.ok) return { success: false, error: ctx.error };

    const sec = getSec();
    const laporanId = parseInt(payload.laporan_id, 10);
    if (!Number.isFinite(laporanId)) {
      return { success: false, error: 'ID laporan tidak valid.' };
    }

    const allowedStatuses = ['terverifikasi', 'dalam_tinjauan', 'sedang_dikerjakan', 'selesai', 'ditolak'];
    const statusBaru = allowedStatuses.includes(payload.status_terbaru) ? payload.status_terbaru : 'selesai';

    let keterangan = (payload.keterangan_tindakan || '').trim();
    let foto = (payload.foto_hasil_perbaikan || '').trim();

    if (sec) {
      const kCheck = sec.validateTextInput(payload.keterangan_tindakan, 'Keterangan / Komentar Tindakan', { required: true, minLength: 5, maxLength: 2000 });
      if (!kCheck.valid) return { success: false, error: kCheck.error };
      keterangan = kCheck.value;

      const fCheck = sec.validateUploadUrl(payload.foto_hasil_perbaikan);
      if (!fCheck.valid) return { success: false, error: fCheck.error };
      foto = fCheck.value;
    }

    try {
      const { data, error } = await ctx.sb.rpc('rpc_submit_tindak_lanjut', {
        p_token: ctx.token,
        p_laporan_id: laporanId,
        p_status_terbaru: statusBaru,
        p_keterangan: keterangan,
        p_foto_hasil: foto
      });

      if (error) {
        return { success: false, error: 'Gagal menyimpan tindak lanjut ke Supabase: ' + error.message };
      }
      if (!data || !data.success) {
        return { success: false, error: (data && data.error) || 'Gagal mengirim tanggapan.' };
      }
      return { success: true, data: data.data };
    } catch (err) {
      return { success: false, error: 'Koneksi ke Supabase terputus saat menyimpan tindak lanjut.' };
    }
  }

  // 4. Moderasi Spam (Khusus Admin)
  async function toggleSpam(laporanId, currentStatus) {
    const ctx = getAuthClient(['admin']);
    if (!ctx.ok) return { success: false, error: ctx.error };

    const idNum = parseInt(laporanId, 10);
    if (!Number.isFinite(idNum)) return { success: false, error: 'ID laporan tidak valid.' };

    try {
      const { data, error } = await ctx.sb.rpc('rpc_admin_toggle_spam', {
        p_token: ctx.token,
        p_laporan_id: idNum,
        p_is_spam: Boolean(currentStatus)
      });
      if (error) return { success: false, error: error.message };
      if (!data || !data.success) return { success: false, error: (data && data.error) || 'Gagal memperbarui status spam.' };
      return { success: true, is_spam: data.is_spam };
    } catch (err) {
      return { success: false, error: 'Koneksi ke Supabase gagal saat memperbarui spam.' };
    }
  }

  // 5. Hapus Laporan (Khusus Admin)
  async function deleteLaporan(laporanId) {
    const ctx = getAuthClient(['admin']);
    if (!ctx.ok) return { success: false, error: ctx.error };

    const idNum = parseInt(laporanId, 10);
    if (!Number.isFinite(idNum)) return { success: false, error: 'ID laporan tidak valid.' };

    try {
      const { data, error } = await ctx.sb.rpc('rpc_admin_delete_laporan', {
        p_token: ctx.token,
        p_laporan_id: idNum
      });
      if (error) return { success: false, error: error.message };
      if (!data || !data.success) return { success: false, error: (data && data.error) || 'Gagal menghapus laporan.' };
      return { success: true };
    } catch (err) {
      return { success: false, error: 'Koneksi ke Supabase gagal saat menghapus laporan.' };
    }
  }

  // 6. Ambil Daftar Pengguna (Khusus Admin, tanpa password/hash)
  async function getUsers() {
    const ctx = getAuthClient(['admin']);
    if (!ctx.ok) throw new Error(ctx.error);

    const { data, error } = await ctx.sb.rpc('rpc_admin_get_users', { p_token: ctx.token });
    if (error) throw new Error(error.message || 'Gagal memuat pengguna dari Supabase.');
    if (!data || !data.success) throw new Error((data && data.error) || 'Akses ditolak.');
    return Array.isArray(data.data) ? data.data : [];
  }

  // 6b. Verifikasi / Ubah Status Akun Pengguna/Pemda (Khusus Admin)
  async function verifyUser(targetUserId, statusAkun) {
    const ctx = getAuthClient(['admin']);
    if (!ctx.ok) return { success: false, error: ctx.error };

    const idNum = parseInt(targetUserId, 10);
    if (!Number.isFinite(idNum)) return { success: false, error: 'ID pengguna tidak valid.' };

    try {
      const { data, error } = await ctx.sb.rpc('rpc_admin_verify_user', {
        p_token: ctx.token,
        p_target_user_id: idNum,
        p_status_akun: String(statusAkun || '')
      });
      if (error) return { success: false, error: error.message };
      if (!data || !data.success) return { success: false, error: (data && data.error) || 'Gagal memverifikasi akun.' };
      return { success: true, status_akun: data.status_akun };
    } catch (err) {
      return { success: false, error: 'Koneksi ke Supabase gagal saat memverifikasi akun.' };
    }
  }

  // 7. Laporan Kendala Sistem Website
  async function getLaporanSistem() {
    const ctx = getAuthClient(['admin']);
    if (!ctx.ok) throw new Error(ctx.error);

    const { data, error } = await ctx.sb.rpc('rpc_admin_get_laporan_sistem', { p_token: ctx.token });
    if (error) throw new Error(error.message || 'Gagal memuat tiket kendala.');
    if (!data || !data.success) throw new Error((data && data.error) || 'Gagal memuat tiket.');
    return Array.isArray(data.data) ? data.data : [];
  }

  async function createLaporanSistem(payload) {
    const ctx = getAuthClient(['masyarakat', 'pemda', 'admin']);
    if (!ctx.ok) return { success: false, error: ctx.error };

    const sec = getSec();
    let kategoriKendala = (payload.kategori_kendala || 'Bug Antarmuka').trim();
    let deskripsiKendala = (payload.deskripsi_kendala || '').trim();

    if (sec) {
      const katCheck = sec.validateTextInput(kategoriKendala, 'Kategori Kendala', { required: true, maxLength: 100 });
      if (!katCheck.valid) return { success: false, error: katCheck.error };
      kategoriKendala = katCheck.value;

      const dCheck = sec.validateTextInput(deskripsiKendala, 'Deskripsi Kendala', { required: true, minLength: 5, maxLength: 2000 });
      if (!dCheck.valid) return { success: false, error: dCheck.error };
      deskripsiKendala = dCheck.value;
    }

    try {
      const { data, error } = await ctx.sb.rpc('rpc_create_laporan_sistem', {
        p_token: ctx.token,
        p_kategori: kategoriKendala,
        p_deskripsi: deskripsiKendala
      });
      if (error) return { success: false, error: error.message };
      if (!data || !data.success) return { success: false, error: (data && data.error) || 'Gagal mengirim tiket.' };
      return { success: true, data: data.data };
    } catch (err) {
      return { success: false, error: 'Koneksi ke Supabase gagal saat mengirim tiket kendala.' };
    }
  }

  async function resolveLaporanSistem(kendalaId, status, catatan) {
    const ctx = getAuthClient(['admin']);
    if (!ctx.ok) return { success: false, error: ctx.error };

    const idNum = parseInt(kendalaId, 10);
    if (!Number.isFinite(idNum)) return { success: false, error: 'ID tiket tidak valid.' };

    const sec = getSec();
    const allowed = ['menunggu_penanganan', 'sedang_ditangani', 'selesai', 'tidak_valid'];
    const cleanStatus = allowed.includes(status) ? status : 'sedang_ditangani';

    let cleanCatatan = (catatan || '').trim();
    if (sec) {
      const cCheck = sec.validateTextInput(cleanCatatan, 'Catatan Admin', { required: false, maxLength: 1000 });
      if (!cCheck.valid) return { success: false, error: cCheck.error };
      cleanCatatan = cCheck.value;
    }

    try {
      const { data, error } = await ctx.sb.rpc('rpc_admin_resolve_laporan_sistem', {
        p_token: ctx.token,
        p_kendala_id: idNum,
        p_status: cleanStatus,
        p_catatan: cleanCatatan
      });
      if (error) return { success: false, error: error.message };
      if (!data || !data.success) return { success: false, error: (data && data.error) || 'Gagal memperbarui tiket.' };
      return { success: true };
    } catch (err) {
      return { success: false, error: 'Koneksi ke Supabase gagal saat memperbarui tiket.' };
    }
  }

  // 8. Ambil Infrastruktur Publik
  async function getInfrastruktur() {
    const auth = window.AuthApp;
    const sb = auth ? auth.getSupabase() : null;
    if (!sb) throw new Error('Koneksi database Supabase tidak tersedia.');

    const { data, error } = await sb.rpc('rpc_get_infrastruktur');
    if (error) throw new Error(error.message || 'Gagal memuat daftar infrastruktur.');
    return Array.isArray(data) ? data : [];
  }

  // 9. Komentar Publik Tervalidasi (Tersimpan di Supabase tabel komentar_laporan)
  async function addKomentar(laporanId, isiKomentar) {
    const ctx = getAuthClient(['masyarakat', 'pemda', 'admin']);
    if (!ctx.ok) return { success: false, error: ctx.error };

    const idNum = parseInt(laporanId, 10);
    if (!Number.isFinite(idNum)) return { success: false, error: 'ID laporan tidak valid.' };

    const sec = getSec();
    let cleanText = (isiKomentar || '').trim();
    if (sec) {
      const check = sec.validateTextInput(isiKomentar, 'Komentar', { required: true, minLength: 2, maxLength: 500 });
      if (!check.valid) return { success: false, error: check.error };
      cleanText = check.value;
    } else if (!cleanText) {
      return { success: false, error: 'Komentar wajib diisi.' };
    }

    try {
      const { data, error } = await ctx.sb.rpc('rpc_add_komentar', {
        p_token: ctx.token,
        p_laporan_id: idNum,
        p_isi_komentar: cleanText
      });
      if (error) return { success: false, error: error.message };
      if (!data || !data.success) return { success: false, error: (data && data.error) || 'Gagal mengirim komentar.' };
      return { success: true, data: data.data };
    } catch (err) {
      return { success: false, error: 'Koneksi ke Supabase gagal saat mengirim komentar.' };
    }
  }

  // 10. Notifikasi Pelapor
  async function getNotifikasi() {
    const ctx = getAuthClient(['masyarakat', 'pemda', 'admin']);
    if (!ctx.ok) return [];

    const { data, error } = await ctx.sb.rpc('rpc_get_notifikasi', { p_token: ctx.token });
    if (error || !data || !data.success) return [];
    return Array.isArray(data.data) ? data.data : [];
  }

  return {
    getLaporan,
    createLaporan,
    submitTindakLanjut,
    toggleSpam,
    deleteLaporan,
    getUsers,
    verifyUser,
    getLaporanSistem,
    createLaporanSistem,
    resolveLaporanSistem,
    getInfrastruktur,
    addKomentar,
    getNotifikasi
  };
})();
