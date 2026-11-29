// ==============================================================================
// SECURITY & INPUT VALIDATION MODULE (SEKITARNYA BEKASI)
// Protects against XSS, script injection, suspicious links, and unsafe uploads
// ==============================================================================

(function (root) {
  const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB
  const ALLOWED_IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'];
  const ALLOWED_IMAGE_EXT = ['jpg', 'jpeg', 'png', 'webp'];

  const SHORTENER_HOSTS = new Set([
    'bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 's.id', 'cutt.ly', 'rb.gy',
    'is.gd', 'ow.ly', 'rebrand.ly', 'shorturl.at', 'tiny.cc', 'buff.ly',
    'adf.ly', 'v.gd', 'bit.do', 'lnkd.in', 'youtu.be', 'clck.ru', 'q.gs'
  ]);

  const PRIVATE_HOST_PATTERNS = [
    /^localhost$/i,
    /^127\./,
    /^10\./,
    /^192\.168\./,
    /^172\.(1[6-9]|2\d|3[0-1])\./,
    /^169\.254\./,
    /^0\.0\.0\.0$/,
    /^\[?::1\]?$/,
    /\.local$/i,
    /\.internal$/i
  ];

  // HTML escape untuk mencegah XSS pada semua output dinamis
  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/`/g, '&#96;')
      .replace(/\//g, '&#x2F;');
  }

  // Deteksi pola skrip berbahaya, tag HTML, event handler, dan injeksi
  function containsMaliciousScript(text) {
    if (!text) return false;
    const s = String(text);

    const patterns = [
      /<[^>]*>/i,
      /<\s*\/?\s*(script|iframe|object|embed|applet|svg|math|img|style|link|meta|form|input|button|textarea|select|video|audio|source|body|html|head|base|frame|frameset|marquee|details|summary)\b/i,
      /\bon[a-z]{2,25}\s*=/i,
      /\b(?:javascript|vbscript|data|file|filesystem|blob|about)\s*:/i,
      /(?:%3c|<|\\x3c|\\u003c|&#x?0*(?:60|3c);?)\s*\/?\s*(?:script|img|svg|iframe|body|object|embed)/i,
      /\b(?:eval|Function|setTimeout|setInterval|execScript)\s*\(/i,
      /\bdocument\s*\.\s*(?:cookie|write|writeln|location|domain)\b/i,
      /\bwindow\s*\.\s*(?:location|open|eval)\b/i,
      /\.\s*(?:innerHTML|outerHTML|insertAdjacentHTML)\s*=/i,
      /expression\s*\(/i,
      /(?:'|"|;)\s*(?:OR|AND)\s+['"]?\w+['"]?\s*=\s*['"]?\w+/i,
      /;\s*(?:DROP|DELETE|TRUNCATE|ALTER|INSERT|UPDATE)\s+(?:TABLE|DATABASE|INTO|FROM)\b/i,
      /\bUNION\s+(?:ALL\s+)?SELECT\b/i
    ];

    return patterns.some((re) => re.test(s));
  }

  // Deteksi tautan mencurigakan / URL eksternal pada komentar & input teks
  function containsSuspiciousLink(text) {
    if (!text) return false;
    const s = String(text);

    // 1. Protokol URL eksplisit atau protocol-relative
    if (/(?:https?|ftp|ws|wss):\/\/\S+/i.test(s)) return true;
    if (/(?:^|\s)\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+/i.test(s)) return true;

    // 2. Prefix www.
    if (/\bwww\.[a-z0-9-]+(?:\.[a-z0-9-]+)+/i.test(s)) return true;

    // 3. Sintaks markdown link [label](target) atau href=
    if (/\[[^\]]+\]\([^)]+\)/.test(s)) return true;
    if (/\bhref\s*=|\bsrc\s*=/i.test(s)) return true;

    // 4. Alamat IPv4 mentah
    if (/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?(?:\/\S*)?\b/.test(s)) return true;

    // 5. URL shortener terkenal
    const shortenerRe = /\b(?:bit\.ly|tinyurl\.com|t\.co|goo\.gl|s\.id|cutt\.ly|rb\.gy|is\.gd|ow\.ly|rebrand\.ly|shorturl\.at|tiny\.cc|buff\.ly|adf\.ly|v\.gd|bit\.do|lnkd\.in|youtu\.be|clck\.ru|q\.gs)(?:\/\S*)?\b/i;
    if (shortenerRe.test(s)) return true;

    // 6. Domain tautan umum (tidak memicu singkatan jalan seperti "Jl. Ir. H. Juanda" atau angka "1.5")
    const domainRe = /(?:^|[\s(])([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:com|net|org|info|biz|xyz|top|tk|ml|ga|cf|gq|ru|cn|click|link|site|online|shop|club|vip|icu|pw|cc|ws|tv|me|io|app|dev|co|id|co\.id|go\.id|ac\.id|or\.id|sch\.id|web\.id)(?:\/\S*)?)(?=$|[\s),.!?;:])/i;
    if (domainRe.test(s)) return true;

    return false;
  }

  // Validasi input teks/komentar (melarang skrip berbahaya & tautan mencurigakan)
  function validateTextInput(value, fieldName, options = {}) {
    const label = fieldName || 'Input teks';
    const required = options.required !== false;
    const minLength = options.minLength || 0;
    const maxLength = options.maxLength || 2000;
    const raw = value === null || value === undefined ? '' : String(value);
    const cleaned = raw.replace(/\u0000/g, '').trim();

    if (required && !cleaned) {
      return { valid: false, value: '', error: `${label} wajib diisi.` };
    }
    if (!cleaned) {
      return { valid: true, value: '' };
    }
    if (minLength > 0 && cleaned.length < minLength) {
      return { valid: false, value: cleaned, error: `${label} minimal ${minLength} karakter.` };
    }
    if (cleaned.length > maxLength) {
      return { valid: false, value: cleaned, error: `${label} maksimal ${maxLength} karakter.` };
    }
    if (containsMaliciousScript(cleaned)) {
      return {
        valid: false,
        value: cleaned,
        error: `${label} ditolak: skrip berbahaya, tag HTML, atau pola injeksi DILARANG.`
      };
    }
    if (!options.allowLinks && containsSuspiciousLink(cleaned)) {
      return {
        valid: false,
        value: cleaned,
        error: `${label} ditolak: tautan/URL atau link mencurigakan DILARANG pada kolom komentar dan teks.`
      };
    }

    return { valid: true, value: cleaned };
  }

  function validateUsername(username) {
    const cleaned = String(username || '').trim().toLowerCase();
    if (!cleaned) {
      return { valid: false, value: '', error: 'Username wajib diisi.' };
    }
    if (!/^[a-z0-9_.-]{3,30}$/.test(cleaned)) {
      return {
        valid: false,
        value: cleaned,
        error: 'Username hanya boleh huruf kecil, angka, titik, garis bawah (_), atau strip (-) dengan panjang 3-30 karakter.'
      };
    }
    return { valid: true, value: cleaned };
  }

  function validateEmail(email) {
    const cleaned = String(email || '').trim().toLowerCase();
    if (!cleaned) {
      return { valid: false, value: '', error: 'Email wajib diisi.' };
    }
    if (cleaned.length > 150 || containsMaliciousScript(cleaned)) {
      return { valid: false, value: cleaned, error: 'Format email tidak valid atau mengandung karakter terlarang.' };
    }
    if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(cleaned)) {
      return { valid: false, value: cleaned, error: 'Format alamat email tidak valid.' };
    }
    return { valid: true, value: cleaned };
  }

  function validateIdentifier(identifier) {
    const cleaned = String(identifier || '').trim();
    if (!cleaned) {
      return { valid: false, value: '', error: 'Username atau Email wajib diisi.' };
    }
    if (containsMaliciousScript(cleaned) || /[,();"'\\]/.test(cleaned)) {
      return { valid: false, value: cleaned, error: 'Karakter pada identifier login tidak diizinkan.' };
    }
    if (cleaned.includes('@')) {
      return validateEmail(cleaned);
    }
    return validateUsername(cleaned);
  }

  function validateCoordinates(lat, lng) {
    const latNum = Number(lat);
    const lngNum = Number(lng);
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
      return { valid: false, error: 'Koordinat latitude dan longitude harus berupa angka yang valid.' };
    }
    if (latNum < -90 || latNum > 90 || lngNum < -180 || lngNum > 180) {
      return { valid: false, error: 'Nilai koordinat berada di luar batas geografis yang valid.' };
    }
    return { valid: true, latitude: latNum, longitude: lngNum };
  }

  // Validasi URL gambar/unggah (hanya HTTPS aman atau Data URL gambar tervalidasi)
  function validateUploadUrl(url) {
    const cleaned = String(url || '').trim();
    if (!cleaned) {
      return { valid: true, value: '' };
    }

    if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(cleaned)) {
      if (cleaned.length > 2_800_000) {
        return { valid: false, value: '', error: 'Ukuran gambar unggahan terlalu besar (maksimal 2 MB).' };
      }
      return { valid: true, value: cleaned };
    }

    if (containsMaliciousScript(cleaned)) {
      return { valid: false, value: '', error: 'URL foto ditolak karena mengandung pola skrip berbahaya.' };
    }

    if (cleaned.length > 500) {
      return { valid: false, value: '', error: 'URL foto maksimal 500 karakter.' };
    }

    let parsed;
    try {
      parsed = new URL(cleaned);
    } catch (e) {
      return { valid: false, value: '', error: 'Format URL foto tidak valid.' };
    }

    if (parsed.protocol !== 'https:') {
      return { valid: false, value: '', error: 'URL foto wajib menggunakan protokol aman HTTPS (https://).' };
    }

    if (parsed.username || parsed.password) {
      return { valid: false, value: '', error: 'URL foto tidak boleh menyertakan kredensial.' };
    }

    const host = parsed.hostname.toLowerCase();
    if (SHORTENER_HOSTS.has(host)) {
      return { valid: false, value: '', error: 'URL pemendek tautan (shortener) mencurigakan DILARANG.' };
    }

    if (PRIVATE_HOST_PATTERNS.some((re) => re.test(host)) || /^\d+\.\d+\.\d+\.\d+$/.test(host)) {
      return { valid: false, value: '', error: 'URL foto tidak boleh mengarah ke alamat lokal/IP privat.' };
    }

    // Tolak ekstensi berbahaya yang disamarkan
    if (/\.(?:html?|php|js|mjs|svg|exe|bat|cmd|sh|ps1|zip|rar)(?:$|\?)/i.test(parsed.pathname + parsed.search)) {
      return { valid: false, value: '', error: 'Ekstensi URL tidak valid untuk unggahan foto.' };
    }

    return { valid: true, value: parsed.toString() };
  }

  function sanitizeImageSrc(src) {
    const check = validateUploadUrl(src);
    return check.valid ? check.value : '';
  }

  // Pemeriksaan magic bytes file gambar
  function hasValidImageMagicBytes(bytes, mime) {
    if (!bytes || bytes.length < 12) return false;
    // JPEG: FF D8 FF
    if (mime === 'image/jpeg') {
      return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    }
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (mime === 'image/png') {
      return (
        bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
        bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
      );
    }
    // WEBP: RIFF....WEBP
    if (mime === 'image/webp') {
      return (
        bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
      );
    }
    return false;
  }

  // Validasi & sanitasi unggahan file gambar (browser)
  async function validateAndProcessImageFile(file) {
    if (!file || typeof file.name !== 'string') {
      return { valid: false, error: 'File unggahan tidak valid.' };
    }

    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (!ALLOWED_IMAGE_EXT.includes(ext)) {
      return { valid: false, error: 'Format file ditolak. Hanya JPG, JPEG, PNG, atau WEBP yang diizinkan.' };
    }

    if (!ALLOWED_IMAGE_MIME.includes(file.type)) {
      return { valid: false, error: 'Tipe MIME file tidak diizinkan. Unggah gambar JPG, PNG, atau WEBP asli.' };
    }

    if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
      return { valid: false, error: 'Ukuran file gambar harus antara 1 byte hingga 2 MB.' };
    }

    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);

    if (!hasValidImageMagicBytes(bytes, file.type)) {
      return { valid: false, error: 'Header file (magic bytes) tidak cocok dengan format gambar yang valid.' };
    }

    // Tolak file polyglot yang menyisipkan tag skrip / PHP / SVG
    const sampleLen = Math.min(bytes.length, 4096);
    let sampleText = '';
    for (let i = 0; i < sampleLen; i++) {
      sampleText += String.fromCharCode(bytes[i]);
    }
    if (/<\s*script|<\?php|<\s*svg|javascript:|onerror\s*=|onload\s*=/i.test(sampleText)) {
      return { valid: false, error: 'File ditolak: terdeteksi konten skrip berbahaya di dalam file.' };
    }

    // Re-encode melalui canvas untuk menghapus EXIF & payload tersembunyi
    const blobUrl = URL.createObjectURL(file);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 1280;
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (!w || !h) {
            reject(new Error('Dimensi gambar tidak valid.'));
            return;
          }
          if (w > maxDim || h > maxDim) {
            const ratio = Math.min(maxDim / w, maxDim / h);
            w = Math.round(w * ratio);
            h = Math.round(h * ratio);
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          const outMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
          resolve(canvas.toDataURL(outMime, 0.82));
        };
        img.onerror = () => reject(new Error('Gambar rusak atau tidak dapat diproses.'));
        img.src = blobUrl;
      });
      return { valid: true, dataUrl };
    } catch (err) {
      return { valid: false, error: err.message || 'Gagal memproses file gambar.' };
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  }

  const api = {
    MAX_IMAGE_BYTES,
    escapeHtml,
    containsMaliciousScript,
    containsSuspiciousLink,
    validateTextInput,
    validateUsername,
    validateEmail,
    validateIdentifier,
    validateCoordinates,
    validateUploadUrl,
    sanitizeImageSrc,
    hasValidImageMagicBytes,
    validateAndProcessImageFile
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.SecurityApp = api;
})(typeof window !== 'undefined' ? window : globalThis);
