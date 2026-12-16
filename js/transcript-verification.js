// Transcript Verification Service
// Handles unique code generation and database operations

/**
 * The transcript verification codes for the signed-in student (or, for an admin viewing a student, that student).
 * Codes are created and stored by the server (Edge Function portal-auth, action "transcript-codes"); the browser can no longer
 * write to the transcripts table. The same codes are returned on every visit, so the printed code and QR always verify.
 * @param {{ studentId?: string }} [opts]  studentId is only used with an admin session ("view as student")
 * @returns {Promise<{ ok: boolean, codes?: { standard: string, ministry: string, useval: string }, issueDate?: string, reason?: string }>}
 */
async function requestTranscriptCodes(opts = {}) {
  const cfg = (typeof SUPABASE_CONFIG !== 'undefined') ? SUPABASE_CONFIG : null;
  if (!cfg || !cfg.url) return { ok: false, reason: 'not_configured' };
  const read = (k) => { try { return sessionStorage.getItem(k) || localStorage.getItem(k) || ''; } catch (_) { return ''; } };
  const portalToken = read('portalToken');
  const adminToken = read('adminToken');
  // The demo account has no session token; its requests are answered locally by js/demo-student.js
  const demo = read('demoStudent') === 'true';
  if (!portalToken && !adminToken && !demo) return { ok: false, reason: 'no_session' };
  const body = { action: 'transcript-codes' };
  if (portalToken) body.portalToken = portalToken;
  if (adminToken) { body.adminToken = adminToken; if (opts.studentId) body.studentId = opts.studentId; }
  try {
    const res = await fetch(cfg.url + '/functions/v1/portal-auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey, Authorization: 'Bearer ' + cfg.anonKey },
      body: JSON.stringify(body)
    });
    const json = await res.json().catch(() => null);
    if (json && json.ok && json.codes && json.codes.standard) return json;
    return { ok: false, reason: (json && json.code) || ('http_' + res.status) };
  } catch (_) {
    return { ok: false, reason: 'unreachable' };
  }
}

/**
 * Verify a transcript by code (public). Uses the database function verify_transcript, which answers for one exact code only
 * and returns only what the result page shows (never DOB, GPA, credits or student ID).
 * @param {string} verificationCode - The code to verify
 * @returns {Promise<Object|null>} - { verification_code, status, student_name, program, issue_date, transcript_type } or null
 */
async function verifyTranscriptCode(verificationCode) {
  const client = initSupabase();
  if (!client) {
    throw new Error('Supabase client not initialized');
  }

  const { data, error } = await client.rpc('verify_transcript', { p_code: String(verificationCode || '').trim() });
  if (error) {
    console.error('Error verifying transcript:', error);
    throw error;
  }
  const row = Array.isArray(data) ? data[0] : data;
  return row || null;
}

/**
 * Verify a transcript by code and, optionally, the SHA-256 document fingerprint printed on it (public). Uses the database function
 * verify_transcript_document (supabase/transcripts-fingerprint.sql). integrity: match | mismatch | not_provided | unbound.
 * GPA and credits are returned only for a valid record whose fingerprint matched.
 * @returns {Promise<Object|null>}
 */
async function verifyTranscriptDocument(verificationCode, fingerprint) {
  const client = initSupabase();
  if (!client) {
    throw new Error('Supabase client not initialized');
  }
  const { data, error } = await client.rpc('verify_transcript_document', {
    p_code: String(verificationCode || '').trim(),
    p_fingerprint: String(fingerprint || '').replace(/[^0-9a-f]/gi, '').toUpperCase() || null
  });
  if (error) {
    console.error('Error verifying transcript:', error);
    throw error;
  }
  const row = Array.isArray(data) ? data[0] : data;
  return row || null;
}

// ── Certificate Functions ─────────────────────────────────────────

/**
 * Generate a cryptographically secure, unique certificate number.
 * Format: CERT-ACNHS-XXXXXXXXXXXXXXXX (8 random hex chars)
 */
function generateSecureCertNumber() {
  const array = new Uint8Array(5);
  crypto.getRandomValues(array);
  const hex = Array.from(array, b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `CERT-ACNHS-${hex}`;
}

/**
 * Save a certificate record to the public.certificates table.
 * Retries up to 5 times on collision (23505).
 * @param {Object} certData - Certificate fields
 * @returns {Promise<Object>} Saved row including cert_number
 */
async function saveCertificateToDatabase(certData) {
  const client = initSupabase();
  if (!client) throw new Error('Supabase client not initialized');

  const MAX_RETRIES = 5;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    const certNumber = certData.cert_number || generateSecureCertNumber();

    const record = {
      cert_number:     certNumber,
      student_id:      certData.student_id      || '',
      student_name:    certData.student_name,
      program:         certData.program         || '',
      exam_title:      certData.exam_title      || '',
      score:           certData.score           || null,
      grade:           certData.grade           || '',
      semester:        certData.semester        || null,
      academic_year:   certData.academic_year   || null,
      issue_date:      certData.issue_date,
      officer:         certData.officer         || null,
      officer_title:   certData.officer_title   || null,
      signatory2:      certData.signatory2      || null,
      signatory2_title:certData.signatory2_title|| null,
      status:          'valid'
    };

    const { data, error } = await client
      .from('certificates')
      .insert([record])
      .select()
      .single();

    if (!error) return data;

    if (error.code === '23505' && attempt < MAX_RETRIES) {
      console.warn(`Certificate number collision on attempt ${attempt}, retrying...`);
      // clear so a new one is generated next iteration
      delete certData.cert_number;
      continue;
    }

    console.error('Error saving certificate:', error);
    throw error;
  }
}

/**
 * Verify a certificate by its cert_number.
 * @param {string} certNumber - e.g. "CERT-ACNHS-A3F7..."
 * @returns {Promise<Object|null>}
 */
async function verifyCertificateCode(certNumber) {
  const client = initSupabase();
  if (!client) throw new Error('Supabase client not initialized');

  // Public verification: request only what the result page may display (no score, grade or student ID)
  const { data, error } = await client
    .from('certificates')
    .select('cert_number, status, student_name, program, exam_title, issue_date')
    .eq('cert_number', certNumber)
    .single();

  if (error) {
    if (error.code === 'PGRST116') return null; // not found
    console.error('Error verifying certificate:', error);
    throw error;
  }
  return data;
}

// Export functions
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    generateVerificationCode,
    generateSecureVerificationCode,
    saveTranscriptToDatabase,
    verifyTranscriptCode,
    verifyTranscriptDocument,
    updateTranscriptStatus,
    getStudentTranscripts,
    generateSecureCertNumber,
    saveCertificateToDatabase,
    verifyCertificateCode
  };
}
