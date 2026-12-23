/** Password rules, shared by the server (enforced) and the forms (shown as you type). */
export const PASSWORD_MIN = 10;
// bcrypt ignores everything past 72 bytes, so longer passwords would be
// weaker than they look. Counted in bytes: Indian scripts use 3 per letter.
export const PASSWORD_MAX_BYTES = 72;

const COMMON = [
  'password', 'passw0rd', 'qwerty', 'qwertyuiop', 'asdfghjkl', 'iloveyou', 'letmein', 'welcome', 'admin', 'administrator',
  'abc123', 'abcd1234', '123456', '1234567890', '0987654321', '111111', 'changeme', 'secret', 'monkey', 'dragon', 'football',
  'cricket', 'india', 'viralis',
];

/** Why this password can't be used, or null when it's fine. */
export function passwordProblem(password: unknown, email?: string | null): string | null {
  if (typeof password !== 'string' || [...password].length < PASSWORD_MIN) return `Use a password of at least ${PASSWORD_MIN} characters.`;
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) return 'That password is too long. Use at most 72 characters.';
  const lower = password.toLowerCase();
  if (new Set(lower).size < 5) return 'Use more varied characters in your password.';
  // "password123!" and friends: a common word plus padding.
  const core = lower.replace(/[^a-z]/g, '');
  const digits = lower.replace(/\D/g, '');
  if (COMMON.includes(lower) || COMMON.includes(core) || (core === '' && /^(0123456789|1234567890|0987654321|9876543210)/.test(digits))) {
    return 'That password is too easy to guess. Try a few unrelated words.';
  }
  const local = (email || '').split('@')[0].toLowerCase();
  if (local.length >= 4 && lower.includes(local)) return 'Don’t use your email address in your password.';
  return null;
}

/** 0–4 for the strength bar. Length counts most; it's what makes guessing expensive. */
export function passwordStrength(password: string, email?: string): 0 | 1 | 2 | 3 | 4 {
  if (!password) return 0;
  if (passwordProblem(password, email)) return 1;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  const score = (password.length >= 16 ? 2 : password.length >= 13 ? 1 : 0) + (kinds >= 3 ? 1 : 0);
  return Math.min(4, 2 + score) as 2 | 3 | 4;
}
