// ==============================================================================
// AUTH & SUPABASE CLIENT HELPER (SEKITARNYA BEKASI)
// Mendukung Login & Sign Up untuk Masyarakat, Pemda, dan Admin
// Password seluruh subjek di-hash dengan PBKDF2-HMAC-SHA256 + Salt Acak
// ==============================================================================

(function (root) {
  const PBKDF2_ITERATIONS = 100000;
  const PBKDF2_KEYLEN = 32; // 256-bit
  const SESSION_KEY = 'sekitarnyabekasi_session';
  const MOCK_USERS_KEY = 'sb_mock_users';

  let sbClient = null;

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
    if (creds && creds.url && creds.key && root.supabase) {
      try {
        sbClient = root.supabase.createClient(creds.url, creds.key);
      } catch (e) {
        console.warn('Gagal menginisialisasi client Supabase:', e);
      }
    }
    return sbClient;
  }

  // 3. Validasi Password Berdasarkan Ketentuan:
  // - Huruf kecil & besar (mixed lower & upper cases)
  // - Minimum 8 karakter
  // - Mengandung simbol / karakter khusus
  function validatePassword(password) {
    const pw = String(password || '');
    const minLength = pw.length >= 8;
    const hasLower = /[a-z]/.test(pw);
    const hasUpper = /[A-Z]/.test(pw);
    const hasSymbol = /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?~`]/.test(pw);

    const valid = minLength && hasLower && hasUpper && hasSymbol;
    return {
      valid,
      minLength,
      hasLower,
      hasUpper,
      hasSymbol,
      message: valid
        ? 'Password memenuhi syarat'
        : 'Password harus minimal 8 karakter, kombinasi huruf besar & kecil, serta simbol.'
    };
  }

  // ============================================================================
  // 4. CRYPTOGRAPHIC PASSWORD HASHING (PBKDF2-HMAC-SHA256)
  // ============================================================================
  function bytesToBase64(bytes) {
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(bytes).toString('base64');
    }
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(b64, 'base64'));
    }
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  function randomSalt(len = 16) {
    const buf = new Uint8Array(len);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(buf);
      return buf;
    }
    throw new Error('Secure random generator tidak tersedia.');
  }

  // Pure-JS SHA-256 + HMAC-SHA256 + PBKDF2 fallback jika crypto.subtle tidak tersedia (mis. konteks HTTP non-localhost)
  function sha256Bytes(msgBytes) {
    const K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const l = msgBytes.length;
    const bitLenHi = Math.floor((l * 8) / 0x100000000);
    const bitLenLo = (l * 8) >>> 0;
    const paddedLen = Math.ceil((l + 9) / 64) * 64;
    const padded = new Uint8Array(paddedLen);
    padded.set(msgBytes);
    padded[l] = 0x80;
    const dv = new DataView(padded.buffer);
    dv.setUint32(paddedLen - 8, bitLenHi, false);
    dv.setUint32(paddedLen - 4, bitLenLo, false);

    const W = new Uint32Array(64);
    const rotr = (n, x) => (x >>> n) | (x << (32 - n));
    for (let off = 0; off < paddedLen; off += 64) {
      for (let i = 0; i < 16; i++) W[i] = dv.getUint32(off + i * 4, false);
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(7, W[i - 15]) ^ rotr(18, W[i - 15]) ^ (W[i - 15] >>> 3);
        const s1 = rotr(17, W[i - 2]) ^ rotr(19, W[i - 2]) ^ (W[i - 2] >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
        const ch = (e & f) ^ (~e & g);
        const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
        const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + temp1) >>> 0;
        d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    const out = new Uint8Array(32);
    const outDv = new DataView(out.buffer);
    for (let i = 0; i < 8; i++) outDv.setUint32(i * 4, H[i], false);
    return out;
  }

  function hmacSha256Pure(keyBytes, msgBytes) {
    const blockSize = 64;
    let k = keyBytes.length > blockSize ? sha256Bytes(keyBytes) : keyBytes;
    const ipad = new Uint8Array(blockSize);
    const opad = new Uint8Array(blockSize);
    ipad.fill(0x36);
    opad.fill(0x5c);
    for (let i = 0; i < k.length; i++) {
      ipad[i] ^= k[i];
      opad[i] ^= k[i];
    }
    const inner = new Uint8Array(blockSize + msgBytes.length);
    inner.set(ipad);
    inner.set(msgBytes, blockSize);
    const innerHash = sha256Bytes(inner);
    const outer = new Uint8Array(blockSize + 32);
    outer.set(opad);
    outer.set(innerHash, blockSize);
    return sha256Bytes(outer);
  }

  function pbkdf2Pure(pwBytes, saltBytes, iterations, keyLen) {
    const blocks = Math.ceil(keyLen / 32);
    const dk = new Uint8Array(blocks * 32);
    for (let b = 1; b <= blocks; b++) {
      const saltBlock = new Uint8Array(saltBytes.length + 4);
      saltBlock.set(saltBytes);
      saltBlock[saltBytes.length] = (b >>> 24) & 0xff;
      saltBlock[saltBytes.length + 1] = (b >>> 16) & 0xff;
      saltBlock[saltBytes.length + 2] = (b >>> 8) & 0xff;
      saltBlock[saltBytes.length + 3] = b & 0xff;
      let u = hmacSha256Pure(pwBytes, saltBlock);
      const t = new Uint8Array(u);
      for (let i = 1; i < iterations; i++) {
        u = hmacSha256Pure(pwBytes, u);
        for (let j = 0; j < 32; j++) t[j] ^= u[j];
      }
      dk.set(t, (b - 1) * 32);
    }
    return dk.slice(0, keyLen);
  }

  async function derivePbkdf2(password, saltBytes, iterations) {
    const encoder = new TextEncoder();
    const pwBytes = encoder.encode(password);

    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const keyMaterial = await crypto.subtle.importKey(
        'raw',
        pwBytes,
        { name: 'PBKDF2' },
        false,
        ['deriveBits']
      );
      const bits = await crypto.subtle.deriveBits(
        {
          name: 'PBKDF2',
          salt: saltBytes,
          iterations,
          hash: 'SHA-256'
        },
        keyMaterial,
        PBKDF2_KEYLEN * 8
      );
      return new Uint8Array(bits);
    }

    return pbkdf2Pure(pwBytes, saltBytes, iterations, PBKDF2_KEYLEN);
  }

  function timingSafeEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
      diff |= a[i] ^ b[i];
    }
    return diff === 0;
  }

  async function hashPassword(password) {
    const pw = String(password || '');
    const salt = randomSalt(16);
    const derived = await derivePbkdf2(pw, salt, PBKDF2_ITERATIONS);
    return `$pbkdf2-sha256$${PBKDF2_ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(derived)}`;
  }

  async function verifyPassword(password, storedHash) {
    if (!password || !storedHash || typeof storedHash !== 'string') return false;
    const parts = storedHash.split('$');
    // Format: $pbkdf2-sha256$<iter>$<salt>$<hash> -> ["", "pbkdf2-sha256", iter, salt, hash]
    if (parts.length !== 5 || parts[1] !== 'pbkdf2-sha256') {
      return false;
    }
    const iterations = parseInt(parts[2], 10);
    if (!Number.isFinite(iterations) || iterations < 10000 || iterations > 2000000) {
      return false;
    }
    try {
      const salt = base64ToBytes(parts[3]);
      const expected = base64ToBytes(parts[4]);
      const actual = await derivePbkdf2(String(password), salt, iterations);
      return timingSafeEqual(actual, expected);
    } catch (e) {
      return false;
    }
  }

  // 5. Session Management (tanpa pernah menyimpan password/hash di session)
  function sanitizeUser(user) {
    if (!user || typeof user !== 'object') return null;
    const clone = Object.assign({}, user);
    delete clone.password;
    delete clone.password_hash;
    return clone;
  }

  function getSession() {
    try {
      const data = localStorage.getItem(SESSION_KEY);
      return data ? sanitizeUser(JSON.parse(data)) : null;
    } catch (e) {
      return null;
    }
  }

  function setSession(user) {
    const safeUser = sanitizeUser(user);
    if (!safeUser) return;
    localStorage.setItem(SESSION_KEY, JSON.stringify(safeUser));
  }

  function clearSession() {
    localStorage.removeItem(SESSION_KEY);
  }

  function logout(redirectPath) {
    clearSession();
    if (typeof window !== 'undefined') {
      window.location.href = redirectPath || 'index.html';
    }
  }

  // 6. Akun Seed (HANYA menyimpan hash PBKDF2-SHA256 — TANPA plaintext password!)
  const defaultAccounts = [
    {
      user_id: 1,
      username: 'admin',
      nama: 'Super Administrator',
      email: 'admin@sekitarnyabekasi.go.id',
      password_hash: '$pbkdf2-sha256$100000$RO6EUtm0Q315TR01bZ/kRA==$Z3bF46x92BUV/EgtASeLRYyGvBIpFMHl25NGLomTr2Y=',
      role: 'admin',
      domisili: 'Bekasi Selatan'
    },
    {
      user_id: 2,
      username: 'disbima_bekasi',
      nama: 'Dinas Bina Marga & SDA Kota Bekasi',
      email: 'disbima@bekasikota.go.id',
      password_hash: '$pbkdf2-sha256$100000$Wrm+1GgnUMioXaQujsStoQ==$S0+4t7LNBnXGjpQvkSLztnycxReXTz5bf8MUb61HMdA=',
      role: 'pemda',
      domisili: 'Bekasi Selatan'
    },
    {
      user_id: 3,
      username: 'dishub_bekasi',
      nama: 'Dinas Perhubungan Kota Bekasi',
      email: 'dishub@bekasikota.go.id',
      password_hash: '$pbkdf2-sha256$100000$1Pn2DCHpObTpAiHvvh2R2A==$HOntN0/Np9Jhx8lp0t91lPe3/tntKIsmFDoQ4lP6//4=',
      role: 'pemda',
      domisili: 'Bekasi Timur'
    },
    {
      user_id: 4,
      username: 'warga_bekasi',
      nama: 'Budi Santoso',
      email: 'budi.santoso@gmail.com',
      password_hash: '$pbkdf2-sha256$100000$a2tomxODTgp9PnVDtSphLQ==$YE6YM7ze9IPLBUtVXvjoAvdZcMY7cQoXyPXslM/J0Wo=',
      role: 'masyarakat',
      domisili: 'Bekasi Barat'
    }
  ];

  function getMockUsers() {
    let saved = [];
    try {
      const raw = localStorage.getItem(MOCK_USERS_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch (e) {}
    const merged = defaultAccounts.map((a) => Object.assign({}, a));
    (saved || []).forEach((u) => {
      if (!merged.some((m) => m.username === u.username)) {
        merged.push(u);
      }
    });
    return merged;
  }

  function saveMockUser(newUser) {
    try {
      const raw = localStorage.getItem(MOCK_USERS_KEY);
      const saved = raw ? JSON.parse(raw) : [];
      saved.push(newUser);
      localStorage.setItem(MOCK_USERS_KEY, JSON.stringify(saved));
    } catch (e) {}
  }

  // 7. Login Handler per Role (Masyarakat, Pemda, Admin) — Semuanya Terverifikasi Hash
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

    if (role === 'admin' && idClean !== 'admin') {
      return { success: false, error: 'Akses Admin hanya menggunakan username resmi admin.' };
    }

    const client = getSupabase();

    // Query aman ke Supabase tanpa mengirimkan password di query filter
    if (client) {
      try {
        let user = null;
        if (role === 'masyarakat' && idClean.includes('@')) {
          const { data, error } = await client
            .from('users')
            .select('user_id, username, nama, email, password, role, domisili, no_telepon, created_at')
            .eq('role', 'masyarakat')
            .eq('email', idClean)
            .limit(1);
          if (error) throw error;
          if (data && data.length > 0) user = data[0];
        } else {
          const { data, error } = await client
            .from('users')
            .select('user_id, username, nama, email, password, role, domisili, no_telepon, created_at')
            .eq('role', role)
            .eq('username', idClean)
            .limit(1);
          if (error) throw error;
          if (data && data.length > 0) user = data[0];
        }

        if (user) {
          const ok = await verifyPassword(pwClean, user.password);
          if (ok) {
            const safeUser = sanitizeUser(user);
            setSession(safeUser);
            return { success: true, user: safeUser };
          }
          return { success: false, error: 'Kredensial login tidak cocok. Periksa username/email dan password Anda.' };
        }
      } catch (err) {
        console.warn('Supabase query error, mencoba verifikasi akun lokal ter-hash:', err);
      }
    }

    // Fallback lokal menggunakan hash PBKDF2-SHA256
    const localUsers = getMockUsers();
    let candidate = null;
    if (role === 'masyarakat') {
      candidate = localUsers.find(
        (a) =>
          a.role === 'masyarakat' &&
          (a.username.toLowerCase() === idClean || a.email.toLowerCase() === idClean)
      );
    } else {
      candidate = localUsers.find(
        (a) => a.role === role && a.username.toLowerCase() === idClean
      );
    }

    if (candidate) {
      const hashToCheck = candidate.password_hash || candidate.password;
      const ok = await verifyPassword(pwClean, hashToCheck);
      if (ok) {
        const safeUser = sanitizeUser(candidate);
        setSession(safeUser);
        return { success: true, user: safeUser };
      }
    }

    return {
      success: false,
      error: 'Kredensial login tidak cocok. Pastikan username/email dan password sudah benar.'
    };
  }

  // 8. Sign Up Handler (Masyarakat & Pemda saja; Admin dilarang mendaftar publik)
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
      ? sec.validateTextInput(domisili || 'Bekasi', 'Domisili', { required: false, maxLength: 100 })
      : { valid: true, value: (domisili || 'Bekasi').trim() };
    if (!domisiliCheck.valid) return { success: false, error: domisiliCheck.error };

    const telpCheck = sec
      ? sec.validateTextInput(no_telepon || '', 'Nomor Telepon', { required: false, maxLength: 25 })
      : { valid: true, value: (no_telepon || '').trim() };
    if (!telpCheck.valid) return { success: false, error: telpCheck.error };

    const pwCheck = validatePassword(password);
    if (!pwCheck.valid) {
      return { success: false, error: pwCheck.message };
    }

    const uNameClean = uCheck.value;
    const emailClean = eCheck.value;
    const hashedPassword = await hashPassword(String(password));

    const client = getSupabase();
    if (client) {
      try {
        // Query terpisah untuk mencegah filter injection pada .or()
        const { data: existingU, error: errU } = await client
          .from('users')
          .select('user_id')
          .eq('username', uNameClean)
          .limit(1);
        if (errU) throw errU;
        if (existingU && existingU.length > 0) {
          return { success: false, error: 'Username sudah terdaftar! Pilih username lain.' };
        }

        const { data: existingE, error: errE } = await client
          .from('users')
          .select('user_id')
          .eq('email', emailClean)
          .limit(1);
        if (errE) throw errE;
        if (existingE && existingE.length > 0) {
          return { success: false, error: 'Email sudah terdaftar!' };
        }

        const newUser = {
          username: uNameClean,
          nama: namaCheck.value,
          email: emailClean,
          password: hashedPassword,
          domisili: domisiliCheck.value || 'Bekasi',
          no_telepon: telpCheck.value || '',
          role: role
        };

        const { data, error } = await client
          .from('users')
          .insert(newUser)
          .select('user_id, username, nama, email, role, domisili, no_telepon, created_at')
          .single();
        if (error) throw error;

        const safeUser = sanitizeUser(data);
        setSession(safeUser);
        return { success: true, user: safeUser };
      } catch (err) {
        return { success: false, error: err.message || 'Gagal mendaftar ke database.' };
      }
    }

    // Demo Mode Sign Up (lokal ter-hash)
    const localUsers = getMockUsers();
    if (localUsers.some((u) => u.username.toLowerCase() === uNameClean)) {
      return { success: false, error: 'Username sudah terdaftar! Pilih username lain.' };
    }
    if (localUsers.some((u) => u.email.toLowerCase() === emailClean)) {
      return { success: false, error: 'Email sudah terdaftar!' };
    }

    const newLocalUser = {
      user_id: Date.now(),
      username: uNameClean,
      nama: namaCheck.value,
      email: emailClean,
      password_hash: hashedPassword,
      domisili: domisiliCheck.value || 'Bekasi',
      no_telepon: telpCheck.value || '',
      role: role,
      created_at: new Date().toISOString()
    };
    saveMockUser(newLocalUser);
    const safeUser = sanitizeUser(newLocalUser);
    setSession(safeUser);
    return { success: true, user: safeUser };
  }

  const api = {
    getCredentials,
    getSupabase,
    validatePassword,
    hashPassword,
    verifyPassword,
    getSession,
    setSession,
    clearSession,
    logout,
    login,
    signUp,
    get defaultAccounts() {
      return getMockUsers().map(sanitizeUser);
    }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.AuthApp = api;
})(typeof window !== 'undefined' ? window : globalThis);
