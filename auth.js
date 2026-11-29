// ==============================================================================
// AUTH & SUPABASE CLIENT HELPER (SEKITARNYA BEKASI)
// Terintegrasi penuh dengan Supabase Cloud RPC & Token Sesi Server-Side
// Tanpa database lokal & tanpa fallback autentikasi lokal saat DB gagal
// ==============================================================================

(function (root) {
  const TOKEN_KEY = 'sekitarnyabekasi_session_token';
  const LEGACY_SESSION_KEY = 'sekitarnyabekasi_session';
  const LEGACY_MOCK_USERS_KEY = 'sb_mock_users';

  let sbClient = null;
  let verifiedSession = null; // Hanya disimpan di memori setelah verifikasi RPC server

  function getSec() {
    return root.SecurityApp || null;
  }

  // 1. Ambil Kredensial Supabase
  function getCredentials() {
    try {
      const storedUrl = localStorage.getItem('supabase_url');
      const storedKey = localStorage.getItem('supabase_anon_key');
      if (storedUrl && storedKey) {
        return { url: storedUrl.trim(), key: storedKey.trim() };
      }
    } catch (e) {}
    if (root.SUPABASE_CONFIG && root.SUPABASE_CONFIG.url && root.SUPABASE_CONFIG.anonKey) {
      return { url: root.SUPABASE_CONFIG.url.trim(), key: root.SUPABASE_CONFIG.anonKey.trim() };
    }
    return null;
  }

  // 2. Inisialisasi Supabase Client
  function getSupabase() {
    if (sbClient) return sbClient;
    const creds = getCredentials();
    if (creds && creds.url && creds.key && root.supabase && typeof root.supabase.createClient === 'function') {
      try {
        sbClient = root.supabase.createClient(creds.url, creds.key);
      } catch (e) {
        console.warn('Gagal menginisialisasi client Supabase:', e);
      }
    }
    return sbClient;
  }

  // 3. Validasi Kekuatan Password (min 8, maks 128, huruf besar/kecil & simbol)
  function validatePassword(password) {
    const pw = String(password || '');
    const minLength = pw.length >= 8;
    const maxLength = pw.length <= 128;
    const hasLower = /[a-z]/.test(pw);
    const hasUpper = /[A-Z]/.test(pw);
    const hasSymbol = /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?~`]/.test(pw);

    const valid = minLength && maxLength && hasLower && hasUpper && hasSymbol;
    return {
      valid,
      minLength,
      maxLength,
      hasLower,
      hasUpper,
      hasSymbol,
      message: !maxLength
        ? 'Password maksimal 128 karakter.'
        : (valid
          ? 'Password memenuhi syarat'
          : 'Password harus minimal 8 karakter, kombinasi huruf besar & kecil, serta simbol.')
    };
  }

  // 4. Manajemen Token Sesi Server-Side (Anti-Pemalsuan localStorage)
  function sanitizeUser(user) {
    if (!user || typeof user !== 'object') return null;
    const clone = Object.assign({}, user);
    delete clone.password;
    delete clone.password_hash;
    return clone;
  }

  function storeToken(token) {
    if (!token || !/^[a-f0-9]{64}$/i.test(String(token))) return;
    try {
      localStorage.setItem(TOKEN_KEY, String(token));
      localStorage.removeItem(LEGACY_SESSION_KEY);
      localStorage.removeItem(LEGACY_MOCK_USERS_KEY);
    } catch (e) {}
  }

  function getToken() {
    try {
      const t = localStorage.getItem(TOKEN_KEY);
      if (t && /^[a-f0-9]{64}$/i.test(t.trim())) {
        return t.trim();
      }
    } catch (e) {}
    return null;
  }

  function clearSession() {
    verifiedSession = null;
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(LEGACY_SESSION_KEY);
      localStorage.removeItem(LEGACY_MOCK_USERS_KEY);
    } catch (e) {}
  }

  // Mengembalikan objek user yang SUDAH diverifikasi server pada siklus halaman ini
  function getSession() {
    return verifiedSession ? sanitizeUser(verifiedSession.user) : null;
  }

  // Memverifikasi token localStorage langsung ke Supabase PostgreSQL (tidak mempercayai isi localStorage)
  async function verifySession(expectedRole) {
    const token = getToken();
    if (!token) {
      verifiedSession = null;
      return { valid: false, error: 'Belum ada sesi aktif.' };
    }

    const client = getSupabase();
    if (!client) {
      verifiedSession = null;
      return {
        valid: false,
        networkError: true,
        error: 'Koneksi Supabase belum tersedia. Tidak dapat memverifikasi sesi.'
      };
    }

    try {
      const { data, error } = await client.rpc('rpc_get_session', { p_token: token });
      if (error) {
        verifiedSession = null;
        return {
          valid: false,
          networkError: true,
          error: 'Gagal memverifikasi sesi ke server Supabase: ' + (error.message || 'kesalahan server')
        };
      }

      if (!data || !data.valid || !data.user) {
        clearSession();
        return { valid: false, error: 'Sesi tidak valid, kedaluwarsa, atau dibatalkan. Silakan masuk kembali.' };
      }

      if (expectedRole && data.user.role !== expectedRole) {
        return {
          valid: false,
          wrongRole: true,
          actualRole: data.user.role,
          error: `Sesi aktif milik peran "${data.user.role}", bukan "${expectedRole}".`
        };
      }

      verifiedSession = {
        token,
        user: sanitizeUser(data.user)
      };
      return { valid: true, user: sanitizeUser(data.user) };
    } catch (err) {
      verifiedSession = null;
      return {
        valid: false,
        networkError: true,
        error: 'Koneksi ke Supabase terputus saat memverifikasi sesi.'
      };
    }
  }

  async function logout(redirectPath) {
    const token = getToken();
    const client = getSupabase();
    if (client && token) {
      try {
        await client.rpc('rpc_logout', { p_token: token });
      } catch (e) {}
    }
    clearSession();
    if (typeof window !== 'undefined') {
      window.location.href = redirectPath || 'index.html';
    }
  }

  // 5. Login Handler per Role (Masyarakat, Pemda, Admin) — Hanya via Supabase RPC
  async function login(role, identifier, password) {
    if (!['masyarakat', 'pemda', 'admin'].includes(role)) {
      return { success: false, error: 'Role portal tidak valid.' };
    }

    const sec = getSec();
    const idCheck = sec
      ? sec.validateIdentifier(identifier)
      : { valid: Boolean((identifier || '').trim()), value: (identifier || '').trim().toLowerCase() };

    if (!idCheck.valid) {
      return { success: false, error: idCheck.error || 'Username/Email tidak valid.' };
    }

    const idClean = idCheck.value.toLowerCase();
    const pwClean = String(password || '');
    if (!pwClean) {
      return { success: false, error: 'Password wajib diisi.' };
    }
    if (pwClean.length > 128) {
      return { success: false, error: 'Panjang password maksimal 128 karakter.' };
    }

    if (role === 'admin' && idClean !== 'admin') {
      return { success: false, error: 'Akses Admin hanya menggunakan username resmi admin.' };
    }

    const client = getSupabase();
    if (!client) {
      return {
        success: false,
        error: 'Koneksi database Supabase tidak tersedia. Pastikan kredensial Supabase sudah dikonfigurasi.'
      };
    }

    try {
      const { data, error } = await client.rpc('rpc_login', {
        p_role: role,
        p_identifier: idClean,
        p_password: pwClean
      });

      if (error) {
        return {
          success: false,
          error: 'Gagal terhubung ke layanan autentikasi Supabase: ' + (error.message || 'kesalahan server') + '. Pastikan skema SQL terbaru sudah dijalankan.'
        };
      }

      if (!data || !data.success) {
        return {
          success: false,
          error: (data && data.error) || 'Kredensial login tidak cocok.'
        };
      }

      storeToken(data.token);
      verifiedSession = {
        token: data.token,
        user: sanitizeUser(data.user)
      };
      return { success: true, user: sanitizeUser(data.user) };
    } catch (err) {
      return {
        success: false,
        error: 'Koneksi ke database Supabase gagal. Tidak dapat melakukan login tanpa verifikasi server.'
      };
    }
  }

  // 6. Sign Up Handler (Masyarakat aktif otomatis; Pemda menunggu verifikasi Admin; Admin diblokir)
  async function signUp(role, payload) {
    if (!['masyarakat', 'pemda'].includes(role)) {
      return { success: false, error: 'Registrasi publik hanya diizinkan untuk Masyarakat dan Pemda.' };
    }

    const sec = getSec();
    const { username, email, password, nama, domisili, no_telepon } = payload || {};

    const uCheck = sec
      ? sec.validateUsername(username)
      : { valid: Boolean((username || '').trim()), value: (username || '').trim().toLowerCase() };
    if (!uCheck.valid) return { success: false, error: uCheck.error };

    const eCheck = sec
      ? sec.validateEmail(email)
      : { valid: Boolean((email || '').trim()), value: (email || '').trim().toLowerCase() };
    if (!eCheck.valid) return { success: false, error: eCheck.error };

    const namaCheck = sec
      ? sec.validateTextInput(nama || uCheck.value, 'Nama Lengkap / OPD', { required: true, minLength: 2, maxLength: 150 })
      : { valid: true, value: (nama || uCheck.value).trim() };
    if (!namaCheck.valid) return { success: false, error: namaCheck.error };

    const domisiliCheck = sec
      ? sec.validateTextInput(domisili || 'Kota Bekasi', 'Domisili', { required: false, maxLength: 100 })
      : { valid: true, value: (domisili || 'Kota Bekasi').trim() };
    if (!domisiliCheck.valid) return { success: false, error: domisiliCheck.error };

    const telpCheck = sec
      ? sec.validateTextInput(no_telepon || '', 'Nomor Telepon', { required: false, maxLength: 25 })
      : { valid: true, value: (no_telepon || '').trim() };
    if (!telpCheck.valid) return { success: false, error: telpCheck.error };

    const pwCheck = validatePassword(password);
    if (!pwCheck.valid) {
      return { success: false, error: pwCheck.message };
    }

    const client = getSupabase();
    if (!client) {
      return {
        success: false,
        error: 'Koneksi database Supabase tidak tersedia. Pendaftaran membutuhkan koneksi Supabase.'
      };
    }

    try {
      const { data, error } = await client.rpc('rpc_signup', {
        p_role: role,
        p_username: uCheck.value,
        p_nama: namaCheck.value,
        p_email: eCheck.value,
        p_password: String(password),
        p_domisili: domisiliCheck.value || 'Kota Bekasi',
        p_no_telepon: telpCheck.value || ''
      });

      if (error) {
        return {
          success: false,
          error: 'Gagal mendaftar ke database Supabase: ' + (error.message || 'kesalahan server')
        };
      }

      if (!data || !data.success) {
        return {
          success: false,
          error: (data && data.error) || 'Pendaftaran gagal.'
        };
      }

      // Untuk Pemda: tunggu verifikasi Admin, JANGAN buat sesi login!
      if (data.requires_verification) {
        clearSession();
        return {
          success: true,
          requires_verification: true,
          message: data.message || 'Pendaftaran OPD berhasil! Menunggu persetujuan Admin sebelum dapat login.',
          user: sanitizeUser(data.user)
        };
      }

      storeToken(data.token);
      verifiedSession = {
        token: data.token,
        user: sanitizeUser(data.user)
      };
      return {
        success: true,
        requires_verification: false,
        user: sanitizeUser(data.user)
      };
    } catch (err) {
      return {
        success: false,
        error: 'Koneksi ke database Supabase gagal saat pendaftaran.'
      };
    }
  }

  const api = {
    getCredentials,
    getSupabase,
    validatePassword,
    getToken,
    getSession,
    verifySession,
    clearSession,
    logout,
    login,
    signUp
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.AuthApp = api;
})(typeof window !== 'undefined' ? window : globalThis);
