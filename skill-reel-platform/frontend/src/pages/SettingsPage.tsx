import {
  Bell,
  Check,
  Eye,
  HardDrive,
  KeyRound,
  Lock,
  LogOut,
  Monitor,
  Moon,
  Palette,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  UserCog,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Notice, PageLoader, Spinner } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useTheme, type ThemeChoice } from '../context/ThemeContext';
import { api, getConnectionMode } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { cx, timeAgo } from '../lib/format';
import { checkPasswordStrength, isGmailEmail } from '../lib/security';
import type { SecurityOtpResult, SecurityOverview, TotpSetupResult, UserSettings } from '../types';

const LOCAL_KEYS: Array<{ key: string; label: string }> = [
  { key: 'skillpulse_offline_db_v4', label: 'Offline demo data (reels, chats and demo settings saved in this browser)' },
  { key: 'skillpulse_token', label: 'Sign-in session on this device' },
  { key: 'skillpulse_theme', label: 'Theme choice on this device' },
];

function readLocalUsage() {
  const items: Array<{ key: string; label: string; bytes: number }> = [];
  let total = 0;
  try {
    for (const item of LOCAL_KEYS) {
      const value = localStorage.getItem(item.key);
      if (value === null) continue;
      const bytes = new Blob([value]).size;
      total += bytes;
      items.push({ ...item, bytes });
    }
  } catch {
    // Storage may be blocked by the browser.
  }
  return { items, total };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const DEFAULTS: UserSettings = {
  theme: 'system',
  email_notifications: true,
  message_notifications: true,
  message_sounds: true,
  profile_visible: true,
};

const THEME_OPTIONS: Array<{ value: ThemeChoice; label: string; hint: string; icon: typeof Sun }> = [
  { value: 'light', label: 'Light', hint: 'Bright surfaces', icon: Sun },
  { value: 'dark', label: 'Dark', hint: 'Low-light comfort', icon: Moon },
  { value: 'system', label: 'System', hint: 'Follow this device', icon: Monitor },
];

function Card({ icon: Icon, title, subtitle, children }: { icon: typeof Sun; title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="card card-pad min-w-0 w-full overflow-hidden">
      <div className="flex items-start gap-3">
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ink/[0.05] text-ink">
          <Icon className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-base font-bold text-ink">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs leading-relaxed text-ink-soft">{subtitle}</p>}
        </div>
      </div>
      <div className="mt-4 min-w-0">{children}</div>
    </section>
  );
}

function ToggleRow({
  icon: Icon,
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  icon: typeof Sun;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-slate-100 py-3 last:border-b-0 last:pb-0 first:pt-0">
      <div className="flex min-w-0 items-start gap-3">
        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-ink-soft" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">{label}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-ink-soft">{hint}</p>
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx(
          'relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:opacity-50',
          checked ? 'bg-coral' : 'bg-slate-300',
        )}
      >
        <span className={cx('inline-block h-5 w-5 rounded-full bg-white shadow transition', checked ? 'translate-x-[22px]' : 'translate-x-0.5')} />
      </button>
    </div>
  );
}

function SecurityOtpBox({
  idPrefix,
  otpCode,
  onOtpCodeChange,
  otpResult,
  sending,
  onRequestOtp,
}: {
  idPrefix: string;
  otpCode: string;
  onOtpCodeChange: (value: string) => void;
  otpResult: SecurityOtpResult | null;
  sending: boolean;
  onRequestOtp: () => void;
}) {
  return (
    <div className="min-w-0 space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-ink">Layer 2 · One-time security code</p>
          <p className="break-words text-[11px] leading-relaxed text-ink-soft">
            {otpResult
              ? otpResult.channels.email || otpResult.channels.sms
                ? `Code sent to ${otpResult.masked_email}${otpResult.masked_phone ? ` and ${otpResult.masked_phone}` : ''}`
                : 'Code printed in the SkillPulse Backend terminal window (configure Gmail SMTP / Twilio in backend/.env for live delivery).'
              : 'Enter your current password above, then request a 6-digit verification code.'}
          </p>
        </div>
        <button type="button" onClick={onRequestOtp} disabled={sending} className="btn-secondary btn-sm shrink-0">
          <Smartphone className="h-3.5 w-3.5" /> {sending ? 'Sending…' : otpResult ? 'Resend code' : 'Send code'}
        </button>
      </div>
      <div>
        <label className="label" htmlFor={`${idPrefix}-otp`}>
          6-digit verification code
        </label>
        <input
          id={`${idPrefix}-otp`}
          inputMode="numeric"
          maxLength={6}
          value={otpCode}
          onChange={(event) => onOtpCodeChange(event.target.value.replace(/\D/g, '').slice(0, 6))}
          placeholder="••••••"
          className="input text-center font-display text-base font-extrabold tracking-[0.35em]"
          required
        />
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const { user, updateUser, adoptToken, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();

  const [settings, setSettings] = useState<UserSettings>(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);

  const [account, setAccount] = useState({ name: '', email: '', phone: '', currentPassword: '', otpCode: '' });
  const [accountOtp, setAccountOtp] = useState<SecurityOtpResult | null>(null);
  const [sendingAccountOtp, setSendingAccountOtp] = useState(false);
  const [savingAccount, setSavingAccount] = useState(false);
  const [accountNotice, setAccountNotice] = useState('');
  const [accountError, setAccountError] = useState('');

  const [passwords, setPasswords] = useState({ current: '', next: '', confirm: '', otpCode: '' });
  const [passwordOtp, setPasswordOtp] = useState<SecurityOtpResult | null>(null);
  const [sendingPasswordOtp, setSendingPasswordOtp] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState('');
  const [passwordError, setPasswordError] = useState('');

  const [security, setSecurity] = useState<SecurityOverview | null>(null);
  const [securityBusy, setSecurityBusy] = useState(false);
  const [securityNotice, setSecurityNotice] = useState('');
  const [totpPassword, setTotpPassword] = useState('');
  const [totpSetup, setTotpSetup] = useState<TotpSetupResult | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [totpBusy, setTotpBusy] = useState(false);
  const [totpCopied, setTotpCopied] = useState(false);

  const [notice, setNotice] = useState('');
  const [localUsage, setLocalUsage] = useState(readLocalUsage);
  const [confirmClearLocal, setConfirmClearLocal] = useState(false);
  const [localNotice, setLocalNotice] = useState('');

  const [deleteForm, setDeleteForm] = useState({ currentPassword: '', otpCode: '', confirmation: '' });
  const [deleteOtp, setDeleteOtp] = useState<SecurityOtpResult | null>(null);
  const [sendingDeleteOtp, setSendingDeleteOtp] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const loadSecurity = useCallback(async () => {
    try {
      setSecurity(await api.settings.security());
    } catch {
      // Security panel falls back silently if unavailable.
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([api.settings.get(), api.settings.security().catch(() => null)])
      .then(([result, sec]) => {
        if (!active) return;
        setSettings(result);
        setTheme(result.theme);
        if (sec) setSecurity(sec);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [setTheme]);

  useEffect(() => {
    if (!user) return;
    setAccount((current) => ({ ...current, name: user.name, email: user.email, phone: user.phone }));
  }, [user]);

  if (!user) return null;
  if (loading) return <PageLoader label="Loading your settings…" />;

  const isSeeker = user.role === 'job_seeker';
  const accountIsGmail = isGmailEmail(user.email);

  const changeTheme = async (next: ThemeChoice) => {
    setTheme(next);
    setSettings((current) => ({ ...current, theme: next }));
    try {
      const saved = await api.settings.update({ theme: next });
      setSettings(saved);
      setNotice(`Theme set to ${next}. It is saved to your account.`);
    } catch (err) {
      setNotice(errorMessage(err, 'Theme applied on this device only.'));
    }
  };

  const patchToggle = async (key: keyof Pick<UserSettings, 'email_notifications' | 'message_notifications' | 'message_sounds' | 'profile_visible'>, value: boolean) => {
    const previous = settings;
    setSettings((current) => ({ ...current, [key]: value }));
    setSavingSettings(true);
    try {
      const saved = await api.settings.update({ [key]: value });
      setSettings(saved);
    } catch (err) {
      setSettings(previous);
      setNotice(errorMessage(err, 'Could not save that setting.'));
    } finally {
      setSavingSettings(false);
    }
  };

  const requestAccountOtp = async () => {
    setAccountNotice('');
    setAccountError('');
    if (!account.currentPassword) {
      setAccountError('Enter your current password before requesting a security code.');
      return;
    }
    const trimmedEmail = account.email.trim().toLowerCase();
    if (!isGmailEmail(trimmedEmail)) {
      setAccountError('Only Gmail accounts (@gmail.com) are allowed for account changes.');
      return;
    }
    setSendingAccountOtp(true);
    try {
      const res = await api.settings.requestSecurityOtp({
        purpose: 'account_change',
        current_password: account.currentPassword,
        target_email: trimmedEmail,
      });
      setAccountOtp(res);
    } catch (err) {
      setAccountError(errorMessage(err, 'Could not send account security code.'));
    } finally {
      setSendingAccountOtp(false);
    }
  };

  const saveAccount = async (event: FormEvent) => {
    event.preventDefault();
    setAccountNotice('');
    setAccountError('');
    const trimmedEmail = account.email.trim().toLowerCase();
    if (!isGmailEmail(trimmedEmail)) {
      setAccountError('Only Gmail accounts (@gmail.com) are allowed.');
      return;
    }
    if (!account.currentPassword) {
      setAccountError('Enter your current password.');
      return;
    }
    if (account.otpCode.length !== 6) {
      setAccountError('Enter the 6-digit security verification code.');
      return;
    }
    setSavingAccount(true);
    try {
      const result = await api.settings.updateAccount({
        name: account.name.trim(),
        email: trimmedEmail,
        phone: account.phone.trim(),
        current_password: account.currentPassword,
        otp_code: account.otpCode,
      });
      if (result.access_token) adoptToken(result.access_token);
      updateUser(result.user);
      setAccount((current) => ({ ...current, currentPassword: '', otpCode: '' }));
      setAccountOtp(null);
      setAccountNotice(result.access_token ? 'Account updated with Gmail verification. Other sessions were signed out.' : 'Account details updated.');
      void loadSecurity();
    } catch (err) {
      setAccountError(errorMessage(err, 'Could not update your account.'));
    } finally {
      setSavingAccount(false);
    }
  };

  const requestPasswordOtp = async () => {
    setPasswordNotice('');
    setPasswordError('');
    if (!passwords.current) {
      setPasswordError('Enter your current password before requesting a security code.');
      return;
    }
    setSendingPasswordOtp(true);
    try {
      const res = await api.settings.requestSecurityOtp({
        purpose: 'password_change',
        current_password: passwords.current,
      });
      setPasswordOtp(res);
    } catch (err) {
      setPasswordError(errorMessage(err, 'Could not send password security code.'));
    } finally {
      setSendingPasswordOtp(false);
    }
  };

  const savePassword = async (event: FormEvent) => {
    event.preventDefault();
    setPasswordNotice('');
    setPasswordError('');
    const pwCheck = checkPasswordStrength(passwords.next, user.email);
    if (!pwCheck.valid) {
      setPasswordError(pwCheck.error);
      return;
    }
    if (passwords.next !== passwords.confirm) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }
    if (passwords.otpCode.length !== 6) {
      setPasswordError('Enter the 6-digit security verification code.');
      return;
    }
    setSavingPassword(true);
    try {
      const result = await api.settings.changePassword({
        current_password: passwords.current,
        new_password: passwords.next,
        otp_code: passwords.otpCode,
      });
      if (result.access_token) adoptToken(result.access_token);
      setPasswordNotice(result.message);
      setPasswords({ current: '', next: '', confirm: '', otpCode: '' });
      setPasswordOtp(null);
      void loadSecurity();
    } catch (err) {
      setPasswordError(errorMessage(err, 'Could not change your password.'));
    } finally {
      setSavingPassword(false);
    }
  };

  const revokeOneSession = async (jti: string) => {
    setSecurityBusy(true);
    setSecurityNotice('');
    try {
      await api.settings.revokeSession(jti);
      setSecurityNotice('Session revoked.');
      await loadSecurity();
    } catch (err) {
      setSecurityNotice(errorMessage(err, 'Could not revoke session.'));
    } finally {
      setSecurityBusy(false);
    }
  };

  const startTotpSetup = async () => {
    setSecurityNotice('');
    if (!totpPassword) {
      setSecurityNotice('Enter your current password to set up an Authenticator App.');
      return;
    }
    setTotpBusy(true);
    try {
      const res = await api.settings.setupTotp(totpPassword);
      setTotpSetup(res);
      setTotpCode('');
    } catch (err) {
      setSecurityNotice(errorMessage(err, 'Could not start Authenticator setup.'));
    } finally {
      setTotpBusy(false);
    }
  };

  const confirmTotpEnable = async (event: FormEvent) => {
    event.preventDefault();
    setSecurityNotice('');
    setTotpBusy(true);
    try {
      const res = await api.settings.enableTotp(totpPassword, totpCode);
      updateUser(res.user);
      setTotpSetup(null);
      setTotpPassword('');
      setTotpCode('');
      setSecurityNotice('Authenticator App 2FA is now active on your account (no SMS needed).');
      await loadSecurity();
    } catch (err) {
      setSecurityNotice(errorMessage(err, 'Could not enable Authenticator App 2FA.'));
    } finally {
      setTotpBusy(false);
    }
  };

  const handleDisableTotp = async (event: FormEvent) => {
    event.preventDefault();
    setSecurityNotice('');
    setTotpBusy(true);
    try {
      const res = await api.settings.disableTotp(totpPassword, totpCode);
      updateUser(res.user);
      setTotpPassword('');
      setTotpCode('');
      setSecurityNotice('Authenticator App 2FA disabled.');
      await loadSecurity();
    } catch (err) {
      setSecurityNotice(errorMessage(err, 'Could not disable Authenticator App 2FA.'));
    } finally {
      setTotpBusy(false);
    }
  };

  const copyTotpSecret = async () => {
    if (!totpSetup) return;
    try {
      await navigator.clipboard.writeText(totpSetup.secret);
      setTotpCopied(true);
      window.setTimeout(() => setTotpCopied(false), 1800);
    } catch {
      setSecurityNotice('Copy the setup key manually.');
    }
  };

  const revokeAllOther = async () => {
    setSecurityBusy(true);
    setSecurityNotice('');
    try {
      const res = await api.settings.revokeAllSessions();
      if (res.access_token) adoptToken(res.access_token);
      setSecurityNotice(`Signed out ${res.revoked_count} session${res.revoked_count === 1 ? '' : 's'} and rotated your token.`);
      await loadSecurity();
    } catch (err) {
      setSecurityNotice(errorMessage(err, 'Could not revoke other sessions.'));
    } finally {
      setSecurityBusy(false);
    }
  };

  const signOut = () => {
    logout();
    navigate('/', { replace: true });
  };

  const clearLocalData = () => {
    try {
      for (const item of LOCAL_KEYS) localStorage.removeItem(item.key);
    } catch {
      // Storage may be blocked by the browser.
    }
    setLocalUsage(readLocalUsage());
    setConfirmClearLocal(false);
    setLocalNotice('Local data cleared. Reloading…');
    window.setTimeout(() => window.location.assign('/'), 400);
  };

  const requestDeleteOtp = async () => {
    setDeleteError('');
    if (!deleteForm.currentPassword) {
      setDeleteError('Enter your current password before requesting the deletion code.');
      return;
    }
    setSendingDeleteOtp(true);
    try {
      const res = await api.settings.requestSecurityOtp({
        purpose: 'delete_account',
        current_password: deleteForm.currentPassword,
      });
      setDeleteOtp(res);
    } catch (err) {
      setDeleteError(errorMessage(err, 'Could not send deletion verification code.'));
    } finally {
      setSendingDeleteOtp(false);
    }
  };

  const handleScheduleAccountDelete = async (event: FormEvent) => {
    event.preventDefault();
    setDeleteError('');
    if (!deleteForm.currentPassword) {
      setDeleteError('Enter your current password.');
      return;
    }
    if (deleteForm.otpCode.length !== 6) {
      setDeleteError('Enter the 6-digit Gmail OTP sent for account deletion.');
      return;
    }
    if (deleteForm.confirmation.trim().toUpperCase() !== 'DELETE') {
      setDeleteError('Type DELETE in uppercase to confirm.');
      return;
    }
    setDeletingAccount(true);
    try {
      const res = await api.settings.deleteAccount({
        current_password: deleteForm.currentPassword,
        otp_code: deleteForm.otpCode,
        confirmation: deleteForm.confirmation.trim(),
      });
      try {
        sessionStorage.setItem('skillpulse_deleted_notice', res.message);
      } catch {
        // Ignore sessionStorage restrictions.
      }
      logout();
      navigate('/', { replace: true });
    } catch (err) {
      setDeleteError(errorMessage(err, 'Could not schedule account deletion.'));
    } finally {
      setDeletingAccount(false);
    }
  };

  const connection = getConnectionMode();
  const pwStrength = checkPasswordStrength(passwords.next, user.email);

  return (
    <div className="min-w-0 space-y-5">

      {notice && (
        <Notice tone="info" onClose={() => setNotice('')}>
          {notice}
        </Notice>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card icon={Palette} title="Appearance" subtitle="Pick how SkillPulse looks on this account. The choice follows you to other devices.">
          <div className="grid grid-cols-3 gap-2.5">
            {THEME_OPTIONS.map((option) => {
              const Icon = option.icon;
              const active = theme === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => void changeTheme(option.value)}
                  aria-pressed={active}
                  className={cx(
                    'relative flex flex-col items-center gap-1.5 rounded-xl border px-3 py-4 text-center transition',
                    active ? 'border-ink bg-ink text-white shadow-card' : 'border-slate-200 bg-white text-ink hover:border-slate-300 hover:bg-slate-50',
                  )}
                >
                  {active && (
                    <span className="absolute right-2 top-2 inline-flex h-4 w-4 items-center justify-center rounded-full bg-coral text-white">
                      <Check className="h-2.5 w-2.5" />
                    </span>
                  )}
                  <Icon className="h-5 w-5" />
                  <span className="text-xs font-bold">{option.label}</span>
                  <span className={cx('text-[10px] leading-tight', active ? 'text-white/70' : 'text-ink-soft')}>{option.hint}</span>
                </button>
              );
            })}
          </div>
        </Card>

        <Card icon={UserCog} title="Account (Gmail-only)" subtitle="Changes require a @gmail.com email, your current password, and a 6-digit security code.">
          <form onSubmit={saveAccount} className="space-y-3">
            {!accountIsGmail && (
              <Notice tone="warn">
                This demo account uses a non-Gmail email. Enter a valid <strong>@gmail.com</strong> address below to update account details.
              </Notice>
            )}
            {accountNotice && (
              <Notice tone="success" onClose={() => setAccountNotice('')}>
                {accountNotice}
              </Notice>
            )}
            {accountError && (
              <Notice tone="error" onClose={() => setAccountError('')}>
                {accountError}
              </Notice>
            )}
            <div>
              <label className="label" htmlFor="settings-name">
                {isSeeker ? 'Full name' : 'Contact name'}
              </label>
              <input id="settings-name" className="input" value={account.name} onChange={(event) => setAccount({ ...account, name: event.target.value })} required minLength={2} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="settings-email">
                  Gmail address
                </label>
                <input
                  id="settings-email"
                  type="email"
                  className="input"
                  placeholder="yourname@gmail.com"
                  value={account.email}
                  onChange={(event) => setAccount({ ...account, email: event.target.value })}
                  required
                />
              </div>
              <div>
                <label className="label" htmlFor="settings-phone">
                  Phone
                </label>
                <input id="settings-phone" className="input" value={account.phone} onChange={(event) => setAccount({ ...account, phone: event.target.value })} placeholder="+91 98765 43210" />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="acct-current-pw">
                Layer 1 · Current password
              </label>
              <input
                id="acct-current-pw"
                type="password"
                className="input"
                autoComplete="current-password"
                value={account.currentPassword}
                onChange={(event) => setAccount({ ...account, currentPassword: event.target.value })}
                required
              />
            </div>
            <SecurityOtpBox
              idPrefix="acct"
              otpCode={account.otpCode}
              onOtpCodeChange={(otpCode) => setAccount((current) => ({ ...current, otpCode }))}
              otpResult={accountOtp}
              sending={sendingAccountOtp}
              onRequestOtp={() => void requestAccountOtp()}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-[11px] text-ink-soft">Role: {isSeeker ? 'Job Seeker' : 'Job Provider'} · locked</p>
              <button type="submit" className="btn-primary btn-sm" disabled={savingAccount}>
                {savingAccount ? 'Verifying…' : 'Verify & save account'}
              </button>
            </div>
          </form>
        </Card>

        <Card icon={KeyRound} title="Password" subtitle="Protected by current password + 6-digit OTP. Signs out all other devices on change.">
          <form onSubmit={savePassword} className="space-y-3">
            {passwordNotice && (
              <Notice tone="success" onClose={() => setPasswordNotice('')}>
                {passwordNotice}
              </Notice>
            )}
            {passwordError && (
              <Notice tone="error" onClose={() => setPasswordError('')}>
                {passwordError}
              </Notice>
            )}
            <div>
              <label className="label" htmlFor="pw-current">
                Layer 1 · Current password
              </label>
              <input
                id="pw-current"
                type="password"
                className="input"
                autoComplete="current-password"
                value={passwords.current}
                onChange={(event) => setPasswords({ ...passwords, current: event.target.value })}
                required
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="pw-next">
                  New strong password
                </label>
                <input
                  id="pw-next"
                  type="password"
                  className="input"
                  autoComplete="new-password"
                  value={passwords.next}
                  onChange={(event) => setPasswords({ ...passwords, next: event.target.value })}
                  required
                  minLength={8}
                />
              </div>
              <div>
                <label className="label" htmlFor="pw-confirm">
                  Confirm new password
                </label>
                <input
                  id="pw-confirm"
                  type="password"
                  className="input"
                  autoComplete="new-password"
                  value={passwords.confirm}
                  onChange={(event) => setPasswords({ ...passwords, confirm: event.target.value })}
                  required
                  minLength={8}
                />
              </div>
            </div>
            {passwords.next && (
              <div className="flex flex-wrap gap-1.5">
                {pwStrength.rules.map((rule) => (
                  <span
                    key={rule.label}
                    className={cx(
                      'rounded-md px-2 py-0.5 text-[10px] font-semibold',
                      rule.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-ink-soft',
                    )}
                  >
                    {rule.ok ? '✓ ' : ''}{rule.label}
                  </span>
                ))}
              </div>
            )}
            <SecurityOtpBox
              idPrefix="pw"
              otpCode={passwords.otpCode}
              onOtpCodeChange={(otpCode) => setPasswords((current) => ({ ...current, otpCode }))}
              otpResult={passwordOtp}
              sending={sendingPasswordOtp}
              onRequestOtp={() => void requestPasswordOtp()}
            />
            <div className="flex justify-end pt-1">
              <button type="submit" className="btn-primary btn-sm" disabled={savingPassword}>
                <Lock className="h-3.5 w-3.5" /> {savingPassword ? 'Updating…' : 'Verify & update password'}
              </button>
            </div>
          </form>
        </Card>

        <Card icon={ShieldCheck} title="Security & Active Sessions" subtitle="Stateful JWT session tracking, token rotation, brute-force lockouts, and security audit log.">
          <div className="space-y-3">
            {securityNotice && (
              <Notice tone="info" onClose={() => setSecurityNotice('')}>
                {securityNotice}
              </Notice>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div className="flex min-w-0 flex-1 items-center gap-2 text-xs">
                {security?.is_gmail ? (
                  <>
                    <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span className="font-semibold text-ink">Gmail-verified account</span>
                  </>
                ) : (
                  <>
                    <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
                    <span className="font-semibold text-ink">Legacy demo email · switch to @gmail.com to edit account</span>
                  </>
                )}
              </div>
              <button type="button" onClick={() => void revokeAllOther()} disabled={securityBusy} className="btn-secondary btn-sm shrink-0">
                Sign out other devices
              </button>
            </div>

            <div className="min-w-0 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-ink">Authenticator App (2FA · No Twilio needed)</p>
                  <p className="break-words text-[11px] text-ink-soft">
                    {security?.totp_enabled || user.totp_enabled
                      ? 'Enabled: Google / Microsoft Authenticator provides your 2nd factor.'
                      : 'Free offline 6-digit phone codes via Google or Microsoft Authenticator.'}
                  </p>
                </div>
                <span className={cx('shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold', security?.totp_enabled || user.totp_enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-200 text-slate-700')}>
                  {security?.totp_enabled || user.totp_enabled ? 'Active' : 'Off'}
                </span>
              </div>

              {security?.totp_enabled || user.totp_enabled ? (
                <form onSubmit={(event) => void handleDisableTotp(event)} className="grid gap-2 sm:grid-cols-[1fr_130px_auto]">
                  <input
                    type="password"
                    className="input !py-2 text-xs"
                    placeholder="Current password"
                    value={totpPassword}
                    onChange={(event) => setTotpPassword(event.target.value)}
                    required
                  />
                  <input
                    inputMode="numeric"
                    maxLength={6}
                    className="input !py-2 text-center text-xs font-bold tracking-widest"
                    placeholder="6-digit code"
                    value={totpCode}
                    onChange={(event) => setTotpCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                    required
                  />
                  <button type="submit" disabled={totpBusy} className="btn-danger btn-sm shrink-0">
                    {totpBusy ? 'Working…' : 'Disable'}
                  </button>
                </form>
              ) : totpSetup ? (
                <form onSubmit={(event) => void confirmTotpEnable(event)} className="space-y-2.5">
                  <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs">
                    <p className="font-semibold text-ink">1. Add this setup key in Google / Microsoft Authenticator:</p>
                    <p className="mt-1 break-all font-mono text-[11px] font-bold tracking-wider text-ink">
                      {totpSetup.secret}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" onClick={() => void copyTotpSecret()} className="btn-secondary btn-sm">
                        {totpCopied ? 'Copied!' : 'Copy setup key'}
                      </button>
                      <a href={totpSetup.otpauth_url} className="btn-ghost btn-sm">
                        Open in Authenticator app
                      </a>
                    </div>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                    <input
                      inputMode="numeric"
                      maxLength={6}
                      className="input !py-2 text-center font-display text-sm font-extrabold tracking-[0.3em]"
                      placeholder="Enter 6-digit app code"
                      value={totpCode}
                      onChange={(event) => setTotpCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                      required
                    />
                    <button type="submit" disabled={totpBusy} className="btn-primary btn-sm shrink-0">
                      {totpBusy ? 'Verifying…' : 'Confirm & enable'}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                  <input
                    type="password"
                    className="input !py-2 text-xs"
                    placeholder="Current password to set up 2FA"
                    value={totpPassword}
                    onChange={(event) => setTotpPassword(event.target.value)}
                  />
                  <button type="button" onClick={() => void startTotpSetup()} disabled={totpBusy} className="btn-secondary btn-sm shrink-0">
                    {totpBusy ? 'Starting…' : 'Enable Authenticator App'}
                  </button>
                </div>
              )}
            </div>

            <div>
              <p className="kicker mb-2">Active sessions ({security?.active_sessions.length ?? 0})</p>
              <ul className="space-y-2">
                {(security?.active_sessions ?? []).map((sess) => (
                  <li key={sess.jti} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-ink">
                        {sess.is_current ? 'Current device' : 'Signed-in session'} · {sess.ip_address}
                      </p>
                      <p className="truncate text-[11px] text-ink-soft">
                        Active {timeAgo(sess.last_seen_at)} · {sess.user_agent}
                      </p>
                    </div>
                    {sess.is_current ? (
                      <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">Active</span>
                    ) : (
                      <button type="button" onClick={() => void revokeOneSession(sess.jti)} disabled={securityBusy} className="btn-ghost btn-sm shrink-0 text-rose-600">
                        Revoke
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>

            {(security?.audit_logs.length ?? 0) > 0 && (
              <div>
                <p className="kicker mb-2">Recent security activity</p>
                <ul className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                  {security?.audit_logs.slice(0, 8).map((log) => (
                    <li key={log.id} className="flex items-start justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px]">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-ink">{log.event_type.replace(/_/g, ' ')}</p>
                        <p className="break-words text-ink-soft">{log.detail}</p>
                      </div>
                      <span className="shrink-0 text-ink-soft">{timeAgo(log.created_at)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Card>

        <Card icon={Bell} title="Notifications" subtitle="Choose which updates you want on your inbox and email.">
          <ToggleRow
            icon={Bell}
            label="Message notifications"
            hint="Show unread badges and new message alerts from your inbox."
            checked={settings.message_notifications}
            onChange={(value) => void patchToggle('message_notifications', value)}
            disabled={savingSettings}
          />
          <ToggleRow
            icon={Sun}
            label="Message sounds"
            hint="Play a small sound when a new message arrives."
            checked={settings.message_sounds}
            onChange={(value) => void patchToggle('message_sounds', value)}
            disabled={savingSettings}
          />
          <ToggleRow
            icon={Eye}
            label="Email notifications"
            hint="Receive application and account updates by email."
            checked={settings.email_notifications}
            onChange={(value) => void patchToggle('email_notifications', value)}
            disabled={savingSettings}
          />
        </Card>

        <Card icon={ShieldCheck} title="Privacy" subtitle="Control how other members see your profile in the directory.">
          <ToggleRow
            icon={Eye}
            label="Show my profile in search"
            hint="Turn this off to hide your profile from other members. Existing chats stay open."
            checked={settings.profile_visible}
            onChange={(value) => void patchToggle('profile_visible', value)}
            disabled={savingSettings}
          />
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs leading-relaxed text-ink-soft">
            <p className="font-semibold text-ink">What others can see</p>
            <p className="mt-1">
              Your name, photo, headline, bio, skills and public certificates. Your email, phone and resume file stay private and are never shared in the directory.
            </p>
          </div>
        </Card>

        <Card icon={LogOut} title="Session & about" subtitle="Sign out on this device or check the app version.">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink">{user.email}</p>
                <p className="mt-0.5 text-[11px] text-ink-soft">
                  {isSeeker ? 'Job Seeker account' : user.provider_profile?.company_name || 'Job Provider account'} · Data mode: {connection === 'live' ? 'Live server' : connection === 'offline' ? 'Offline demo' : 'Connecting'}
                </p>
              </div>
              <button type="button" onClick={signOut} className="btn-danger btn-sm shrink-0">
                <LogOut className="h-3.5 w-3.5" /> Log out
              </button>
            </div>
            <p className="text-[11px] leading-relaxed text-ink-soft">
              SkillPulse 1.0.0 · Layered session & token-version authentication enabled across API and realtime WebSockets.
            </p>
          </div>
        </Card>

        <Card icon={HardDrive} title="On this device" subtitle="SkillPulse saves demo-mode data, your theme and your session in this browser. Clear them here at any time.">
          <div className="space-y-3">
            {localNotice && <Notice tone="success">{localNotice}</Notice>}
            {localUsage.items.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-ink-soft">Nothing is saved in this browser right now.</p>
            ) : (
              <ul className="space-y-2">
                {localUsage.items.map((item) => (
                  <li key={item.key} className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                    <span className="min-w-0 flex-1 break-words text-xs leading-relaxed text-ink-soft">{item.label}</span>
                    <span className="shrink-0 text-xs font-bold text-ink">{formatBytes(item.bytes)}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-ink-soft">
                Total on this device: {formatBytes(localUsage.total)}
                {localUsage.items.some((item) => item.key === 'skillpulse_token') ? ' · clearing signs you out here' : ''}
              </p>
              {confirmClearLocal ? (
                <div className="flex gap-2">
                  <button type="button" onClick={() => setConfirmClearLocal(false)} className="btn-ghost btn-sm">
                    Cancel
                  </button>
                  <button type="button" onClick={clearLocalData} className="btn-danger btn-sm">
                    <Trash2 className="h-3.5 w-3.5" /> Yes, clear
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => setConfirmClearLocal(true)} disabled={localUsage.items.length === 0} className="btn-danger btn-sm disabled:opacity-50">
                  <Trash2 className="h-3.5 w-3.5" /> Clear local data
                </button>
              )}
            </div>
          </div>
        </Card>

        <Card
          icon={Trash2}
          title="Delete SkillPulse account"
          subtitle="Permanently removes your SkillPulse profile and data from the app database after a 24-hour recovery window."
        >
          <form onSubmit={(event) => void handleScheduleAccountDelete(event)} className="space-y-3">
            {deleteError && <Notice tone="error" onClose={() => setDeleteError('')}>{deleteError}</Notice>}
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-3.5 py-3 text-xs leading-relaxed text-rose-950">
              <p className="font-semibold">What happens when you delete:</p>
              <ul className="mt-1 list-disc space-y-1 pl-4">
                <li>Your SkillPulse profile, posts, jobs, resumes, certificates, and messages will be <strong>permanently deleted after 24 hours</strong>.</li>
                <li>Your Google / Gmail account itself is <strong>never deleted</strong> — only your SkillPulse account.</li>
                <li><strong>24-hour recovery:</strong> sign in within 24 hours and choose <em>Recover deleted account</em> to cancel deletion.</li>
                <li>After 24 hours, you can create a brand-new SkillPulse account using the same Gmail address.</li>
              </ul>
            </div>

            <div>
              <label htmlFor="delete-current-password" className="label">Layer 1 · Current password</label>
              <input
                id="delete-current-password"
                type="password"
                value={deleteForm.currentPassword}
                onChange={(event) => setDeleteForm((current) => ({ ...current, currentPassword: event.target.value }))}
                placeholder="Enter your current password"
                className="input"
                autoComplete="current-password"
              />
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-ink">Layer 2 · Gmail OTP confirmation</p>
                  <p className="mt-0.5 text-[11px] text-ink-soft">
                    Request a 6-digit security code sent to {user.email} before scheduling permanent deletion.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={sendingDeleteOtp}
                  onClick={() => void requestDeleteOtp()}
                  className="btn-secondary btn-sm shrink-0"
                >
                  {sendingDeleteOtp ? 'Sending…' : deleteOtp ? 'Resend OTP' : 'Send Gmail OTP'}
                </button>
              </div>
              {deleteOtp && (
                <div className="mt-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] text-sky-900">
                  {deleteOtp.channels.email ? (
                    <>6-digit security code sent to <strong>{deleteOtp.masked_email}</strong>.</>
                  ) : deleteOtp.dev_code ? (
                    <>Dev code: <strong>{deleteOtp.dev_code}</strong></>
                  ) : (
                    <>Check the backend terminal window for the verification code.</>
                  )}
                </div>
              )}
              <div className="mt-3">
                <label htmlFor="delete-otp-code" className="label">6-digit Gmail OTP</label>
                <input
                  id="delete-otp-code"
                  inputMode="numeric"
                  maxLength={6}
                  value={deleteForm.otpCode}
                  onChange={(event) => setDeleteForm((current) => ({ ...current, otpCode: event.target.value.replace(/\D/g, '').slice(0, 6) }))}
                  placeholder="••••••"
                  className="input text-center font-display text-base font-extrabold tracking-[0.35em]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="delete-confirm-word" className="label">Type DELETE to confirm</label>
              <input
                id="delete-confirm-word"
                type="text"
                value={deleteForm.confirmation}
                onChange={(event) => setDeleteForm((current) => ({ ...current, confirmation: event.target.value }))}
                placeholder="DELETE"
                className="input"
              />
            </div>

            <button
              type="submit"
              disabled={deletingAccount}
              className="btn-danger w-full !py-3 disabled:opacity-50"
            >
              {deletingAccount ? (
                <Spinner label="Scheduling deletion…" />
              ) : (
                <>
                  <Trash2 className="h-4 w-4" /> Schedule permanent deletion (24h recovery window)
                </>
              )}
            </button>
          </form>
        </Card>
      </div>
    </div>
  );
}
