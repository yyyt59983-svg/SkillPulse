const GMAIL_REGEX = /^[a-z0-9](?:[a-z0-9._+-]{0,62}[a-z0-9])?@(?:gmail|googlemail)\.com$/;

export function isGmailEmail(email: string): boolean {
  return GMAIL_REGEX.test(email.trim().toLowerCase());
}

export interface PasswordCheck {
  valid: boolean;
  rules: Array<{ label: string; ok: boolean }>;
  error: string;
}

export function checkPasswordStrength(password: string, email = ''): PasswordCheck {
  const local = email.trim().toLowerCase().split('@')[0] ?? '';
  const noEmail = local.length < 4 || !password.toLowerCase().includes(local);
  const rules = [
    { label: '8+ chars', ok: password.length >= 8 && password.length <= 128 },
    { label: 'Uppercase (A-Z)', ok: /[A-Z]/.test(password) },
    { label: 'Lowercase (a-z)', ok: /[a-z]/.test(password) },
    { label: 'Number (0-9)', ok: /\d/.test(password) },
    { label: 'Symbol (!@#...)', ok: /[^A-Za-z0-9\s]/.test(password) },
    { label: 'Not email name', ok: noEmail },
  ];
  const failed = rules.filter((item) => !item.ok);
  return {
    valid: failed.length === 0,
    rules,
    error: failed.length > 0 ? `Password needs: ${failed.map((item) => item.label).join(', ')}.` : '',
  };
}
