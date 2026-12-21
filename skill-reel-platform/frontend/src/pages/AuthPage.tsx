import {
  ArrowLeft,
  ArrowRight,
  Award,
  BadgeCheck,
  Building2,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Target,
  UserRound,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import EducationPicker from '../components/EducationPicker';
import { Logo, Notice, Spinner } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import {
  confirmFirebasePhoneOtp,
  resolveFirebaseConfig,
  sendFirebasePhoneOtp,
  verifyFirebaseGoogleEmail,
  type ConfirmationResult,
} from '../lib/firebase';
import { cx } from '../lib/format';
import { checkPasswordStrength, isGmailEmail } from '../lib/security';
import type { FirebasePublicConfig, Meta, OtpRequestResult, RegisterPayload, Role } from '../types';

const FALLBACK_DOMAINS = ['Cybersecurity', 'Data Analysis', 'Full-Stack', 'AI/ML', 'Cloud/DevOps'];

const DOMAIN_BLURBS: Record<string, string> = {
  Cybersecurity: 'SOC, AppSec, cloud security',
  'Data Analysis': 'SQL, BI, analytics, statistics',
  'Full-Stack': 'React, APIs, product engineering',
  'AI/ML': 'ML, LLMs, MLOps, data science',
  'Cloud/DevOps': 'AWS, Kubernetes, platform, SRE',
};

interface FormState {
  name: string;
  email: string;
  password: string;
  phone: string;
  headline: string;
  bio: string;
  college: string;
  degree: string;
  grad_year: string;
  portfolio_url: string;
  github_url: string;
  company_name: string;
  industry: string;
  website_url: string;
  company_size: string;
  location: string;
}

const EMPTY_FORM: FormState = {
  name: '', email: '', password: '', phone: '', headline: '', bio: '', college: '', degree: '', grad_year: '2026',
  portfolio_url: '', github_url: '', company_name: '', industry: '', website_url: '', company_size: '', location: '',
};

function DualOtpPanel({
  idPrefix,
  result,
  emailCode,
  phoneCode,
  onEmailCode,
  onPhoneCode,
  firebaseConfig,
  defaultPhone = '',
  expectedEmail = '',
  firebaseConfirmation,
  onFirebaseConfirmation,
  firebaseEmailToken = '',
  onFirebaseEmailToken,
}: {
  idPrefix: string;
  result: OtpRequestResult;
  emailCode: string;
  phoneCode: string;
  onEmailCode: (value: string) => void;
  onPhoneCode: (value: string) => void;
  firebaseConfig?: FirebasePublicConfig | null;
  defaultPhone?: string;
  expectedEmail?: string;
  firebaseConfirmation?: ConfirmationResult | null;
  onFirebaseConfirmation?: (value: ConfirmationResult | null) => void;
  firebaseEmailToken?: string;
  onFirebaseEmailToken?: (value: string) => void;
}) {
  const mode = result.verification_mode ?? 'email_only';
  const isFirebasePhone = mode === 'firebase_phone';
  const needsSecondCode = mode !== 'email_only';
  const secondLabel =
    mode === 'email_plus_totp'
      ? 'Authenticator Code'
      : isFirebasePhone
        ? 'Mobile SMS OTP (Firebase)'
        : 'Phone OTP';
  const needsTerminalHint =
    (!result.channels.email && !result.email_via_firebase) ||
    (mode === 'dual_sms' && !result.channels.sms);

  const recaptchaRef = useRef<HTMLDivElement | null>(null);
  const autoSentKeyRef = useRef('');
  const [fbPhoneInput, setFbPhoneInput] = useState(defaultPhone);
  const [fbSending, setFbSending] = useState(false);
  const [fbSentPhone, setFbSentPhone] = useState('');
  const [fbError, setFbError] = useState('');
  const [fbEmailBusy, setFbEmailBusy] = useState(false);

  useEffect(() => {
    setFbPhoneInput(defaultPhone);
    setFbSentPhone('');
    setFbError('');
    autoSentKeyRef.current = '';
  }, [result, defaultPhone]);

  const sendSmsViaFirebase = useCallback(
    async (targetRaw?: string) => {
      if (!firebaseConfig || !recaptchaRef.current) return;
      const target = (targetRaw ?? fbPhoneInput).trim();
      if (target.replace(/\D/g, '').length < 10) {
        setFbError(`Enter your registered mobile number (${result.masked_phone}) to receive the SMS OTP.`);
        return;
      }
      setFbSending(true);
      setFbError('');
      try {
        const { confirmation, phone } = await sendFirebasePhoneOtp(firebaseConfig, target, recaptchaRef.current);
        onFirebaseConfirmation?.(confirmation);
        setFbSentPhone(phone);
      } catch (err) {
        onFirebaseConfirmation?.(null);
        setFbError(errorMessage(err, 'Could not send Firebase SMS OTP. Check Firebase Phone Auth / reCAPTCHA domains.'));
      } finally {
        setFbSending(false);
      }
    },
    [firebaseConfig, fbPhoneInput, onFirebaseConfirmation, result.masked_phone],
  );

  useEffect(() => {
    if (!isFirebasePhone || !firebaseConfig || !defaultPhone.trim()) return;
    const key = `${idPrefix}:${result.masked_phone}:${defaultPhone}`;
    if (autoSentKeyRef.current === key) return;
    autoSentKeyRef.current = key;
    void sendSmsViaFirebase(defaultPhone);
  }, [isFirebasePhone, firebaseConfig, defaultPhone, idPrefix, result.masked_phone, sendSmsViaFirebase]);

  const handleGoogleVerify = async () => {
    if (!firebaseConfig) return;
    setFbEmailBusy(true);
    setFbError('');
    try {
      const res = await verifyFirebaseGoogleEmail(firebaseConfig, expectedEmail);
      onFirebaseEmailToken?.(res.idToken);
    } catch (err) {
      setFbError(errorMessage(err, 'Could not verify Gmail via Google popup.'));
    } finally {
      setFbEmailBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs leading-relaxed text-ink-soft">
        <p className="font-semibold text-ink">Verification destinations</p>
        <p className="mt-1">
          Email {result.masked_email}:{' '}
          {firebaseEmailToken
            ? 'verified via Google'
            : result.channels.email
              ? 'sent to Gmail inbox'
              : result.email_via_firebase
                ? 'verify with Google or check backend terminal'
                : 'printed in SkillPulse Backend terminal'}
        </p>
        {mode === 'dual_sms' && result.masked_phone && (
          <p>
            Mobile {result.masked_phone}: {result.channels.sms ? 'sent via SMS' : 'printed in SkillPulse Backend terminal'}
          </p>
        )}
        {isFirebasePhone && result.masked_phone && (
          <p>
            Mobile {result.masked_phone}:{' '}
            {fbSentPhone
              ? `SMS OTP sent via Google Firebase to ${fbSentPhone}`
              : fbSending
                ? 'sending real SMS OTP via Google Firebase…'
                : 'ready to send real SMS OTP via Google Firebase'}
          </p>
        )}
        {mode === 'email_plus_totp' && (
          <p>Second factor: 6-digit code from your Authenticator App</p>
        )}
        {needsTerminalHint && (
          <p className="mt-1.5 text-[11px] text-amber-700">
            Check the open <strong>SkillPulse Backend</strong> terminal window for any unconfigured channel code.
          </p>
        )}
      </div>

      {isFirebasePhone && firebaseConfig && (
        <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-xs">
          <div ref={recaptchaRef} />
          {!defaultPhone.trim() && (
            <div className="mb-2">
              <label htmlFor={`${idPrefix}-fb-phone`} className="label">
                Registered mobile ({result.masked_phone})
              </label>
              <input
                id={`${idPrefix}-fb-phone`}
                type="tel"
                inputMode="tel"
                value={fbPhoneInput}
                onChange={(event) => setFbPhoneInput(event.target.value)}
                placeholder="+91 98765 43210"
                className="input"
              />
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-sky-900">
              {firebaseConfirmation ? '✓ Real SMS dispatched to your phone' : 'Send 6-digit SMS via Firebase'}
            </span>
            <button
              type="button"
              disabled={fbSending}
              onClick={() => void sendSmsViaFirebase()}
              className="btn-secondary btn-sm"
            >
              {fbSending ? 'Sending…' : firebaseConfirmation ? 'Resend SMS OTP' : 'Send SMS OTP'}
            </button>
          </div>
          {fbError && <p className="mt-2 text-[11px] font-medium text-rose-700">{fbError}</p>}
        </div>
      )}

      {result.email_via_firebase && firebaseConfig && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-emerald-950">
              {firebaseEmailToken
                ? '✓ Gmail verified with Google Sign-In'
                : 'No SMTP needed: verify Gmail with Google in 1 click (or enter terminal code below)'}
            </span>
            <button
              type="button"
              disabled={fbEmailBusy || Boolean(firebaseEmailToken)}
              onClick={() => void handleGoogleVerify()}
              className="btn-secondary btn-sm"
            >
              {fbEmailBusy ? 'Verifying…' : firebaseEmailToken ? 'Gmail verified' : 'Verify Gmail with Google'}
            </button>
          </div>
          {!isFirebasePhone && fbError && <p className="mt-2 text-[11px] font-medium text-rose-700">{fbError}</p>}
        </div>
      )}

      <div className={cx('grid gap-3', needsSecondCode ? 'sm:grid-cols-2' : 'grid-cols-1')}>
        {!firebaseEmailToken && (
          <div>
            <label htmlFor={`${idPrefix}-email-otp`} className="label">Email OTP</label>
            <input
              id={`${idPrefix}-email-otp`}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required={!result.email_via_firebase}
              value={emailCode}
              onChange={(event) => onEmailCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="••••••"
              className="input text-center font-display text-lg font-extrabold tracking-[0.35em]"
            />
          </div>
        )}
        {needsSecondCode && (
          <div>
            <label htmlFor={`${idPrefix}-phone-otp`} className="label">{secondLabel}</label>
            <input
              id={`${idPrefix}-phone-otp`}
              inputMode="numeric"
              maxLength={6}
              required
              value={phoneCode}
              onChange={(event) => onPhoneCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="••••••"
              className="input text-center font-display text-lg font-extrabold tracking-[0.35em]"
            />
          </div>
        )}
      </div>
    </div>
  );
}

export default function AuthPage() {
  const { user, loading, login, verifyOtp, register, resetForgotPassword, recoverAccount, mode: connectionMode } = useAuth();
  const navigate = useNavigate();
  const [panel, setPanel] = useState<'signin' | 'signup'>('signin');
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [role, setRole] = useState<Role>('job_seeker');
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [interests, setInterests] = useState<string[]>([]);
  const [showPassword, setShowPassword] = useState(false);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [signinMethod, setSigninMethod] = useState<'password' | 'otp' | 'forgot' | 'recover'>('password');
  const [recoveryNotice, setRecoveryNotice] = useState('');
  const [canQuickRecover, setCanQuickRecover] = useState(false);
  const [otpIdentifier, setOtpIdentifier] = useState('');
  const [otpResult, setOtpResult] = useState<OtpRequestResult | null>(null);
  const [emailOtpCode, setEmailOtpCode] = useState('');
  const [phoneOtpCode, setPhoneOtpCode] = useState('');
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpInfo, setOtpInfo] = useState('');
  const [forgotPasswordNew, setForgotPasswordNew] = useState('');
  const [forgotPasswordConfirm, setForgotPasswordConfirm] = useState('');
  const [regOtpResult, setRegOtpResult] = useState<OtpRequestResult | null>(null);
  const [regEmailCode, setRegEmailCode] = useState('');
  const [regPhoneCode, setRegPhoneCode] = useState('');
  const [otpFbConf, setOtpFbConf] = useState<ConfirmationResult | null>(null);
  const [otpFbEmailToken, setOtpFbEmailToken] = useState('');
  const [regFbConf, setRegFbConf] = useState<ConfirmationResult | null>(null);
  const [regFbEmailToken, setRegFbEmailToken] = useState('');

  useEffect(() => {
    void api.meta().then(setMeta).catch(() => undefined);
    try {
      const msg = sessionStorage.getItem('skillpulse_deleted_notice');
      if (msg) {
        setRecoveryNotice(msg);
        sessionStorage.removeItem('skillpulse_deleted_notice');
      }
    } catch {
      // Ignore sessionStorage restrictions.
    }
  }, []);

  const setCollege = useCallback(
    (college: string) => setForm((current) => (current.college === college ? current : { ...current, college })),
    [],
  );
  const setDegree = useCallback(
    (degree: string) => setForm((current) => (current.degree === degree ? current : { ...current, degree })),
    [],
  );

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Logo />
          <Spinner label="Opening SkillPulse…" />
        </div>
      </div>
    );
  }
  const afterAuthPath = (() => {
    const next = new URLSearchParams(window.location.search).get('next') || '';
    return next.startsWith('/app/') ? next : '/app/reels';
  })();
  if (user) return <Navigate to={afterAuthPath} replace />;

  const domains = meta?.domains ?? FALLBACK_DOMAINS;
  const firebaseConfig = resolveFirebaseConfig(meta?.firebase);

  const set = (key: keyof FormState) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const switchPanel = (next: 'signin' | 'signup') => {
    setPanel(next);
    setStep(1);
    setError('');
    setSigninMethod('password');
    setOtpIdentifier('');
    setOtpResult(null);
    setEmailOtpCode('');
    setPhoneOtpCode('');
    setOtpInfo('');
    setOtpFbConf(null);
    setOtpFbEmailToken('');
    setForgotPasswordNew('');
    setForgotPasswordConfirm('');
    setRegOtpResult(null);
    setRegEmailCode('');
    setRegPhoneCode('');
    setRegFbConf(null);
    setRegFbEmailToken('');
  };
  const switchSigninMethod = (next: 'password' | 'otp' | 'forgot' | 'recover') => {
    setSigninMethod(next);
    setError('');
    setCanQuickRecover(false);
    setOtpInfo('');
    setOtpResult(null);
    setEmailOtpCode('');
    setPhoneOtpCode('');
    setOtpFbConf(null);
    setOtpFbEmailToken('');
    setForgotPasswordNew('');
    setForgotPasswordConfirm('');
  };
  const toggleInterest = (domain: string) => {
    setInterests((current) => (current.includes(domain) ? current.filter((item) => item !== domain) : [...current, domain]));
  };

  const handleLogin = async (email: string, password: string) => {
    setSubmitting(true);
    setError('');
    setCanQuickRecover(false);
    try {
      await login(email, password);
      navigate(afterAuthPath, { replace: true });
    } catch (err) {
      const msg = errorMessage(err, 'Could not sign in.');
      setError(msg);
      if (msg.toLowerCase().includes('scheduled for permanent deletion')) {
        setCanQuickRecover(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecoverAccount = async (identifierValue: string, passwordValue: string) => {
    setSubmitting(true);
    setError('');
    try {
      await recoverAccount(identifierValue.trim(), passwordValue);
      navigate(afterAuthPath, { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Could not recover account.'));
    } finally {
      setSubmitting(false);
    }
  };

  const submitRecover = (event: FormEvent) => {
    event.preventDefault();
    void handleRecoverAccount(form.email, form.password);
  };

  const submitSignIn = (event: FormEvent) => {
    event.preventDefault();
    void handleLogin(form.email.trim(), form.password);
  };

  const sendOtp = async (mode: 'otp' | 'forgot') => {
    if (otpIdentifier.trim().length < 3) {
      setError('Enter your email or mobile number.');
      return;
    }
    setOtpSending(true);
    setError('');
    setOtpInfo('');
    try {
      const result =
        mode === 'forgot'
          ? await api.auth.requestForgotPasswordOtp(otpIdentifier.trim())
          : await api.auth.requestOtp(otpIdentifier.trim());
      setOtpResult(result);
      setEmailOtpCode('');
      setPhoneOtpCode('');
      setOtpFbConf(null);
      setOtpFbEmailToken('');
      const modeLabel =
        result.verification_mode === 'email_only'
          ? `Verification code sent to ${result.masked_email}.`
          : result.verification_mode === 'firebase_phone'
            ? `Email verification & Firebase SMS OTP ready for ${result.masked_email} and ${result.masked_phone}.`
            : result.verification_mode === 'email_plus_totp'
              ? `Email code sent to ${result.masked_email}. Enter it with your Authenticator App code.`
              : `Separate verification codes were sent for ${result.masked_email} and ${result.masked_phone}.`;
      setOtpInfo(modeLabel);
    } catch (err) {
      setOtpResult(null);
      setEmailOtpCode('');
      setPhoneOtpCode('');
      setOtpFbConf(null);
      setOtpFbEmailToken('');
      setError(errorMessage(err, 'Could not send verification codes.'));
    } finally {
      setOtpSending(false);
    }
  };

  const submitOtp = async (event: FormEvent) => {
    event.preventDefault();
    if (!otpResult) {
      void sendOtp('otp');
      return;
    }
    const eCode = emailOtpCode.replace(/\D/g, '');
    const pCode = phoneOtpCode.replace(/\D/g, '');
    const isFbPhone = otpResult.verification_mode === 'firebase_phone';
    const needsSecond = otpResult.verification_mode !== 'email_only';
    const emailOk = eCode.length >= 4 || Boolean(otpFbEmailToken);
    if (!emailOk || (needsSecond && pCode.length < 4)) {
      setError(needsSecond ? 'Complete both email and mobile verification.' : 'Enter the 6-digit Email OTP.');
      return;
    }
    if (isFbPhone && !otpFbConf) {
      setError('Click Send SMS OTP first and enter the 6-digit code sent to your phone.');
      return;
    }
    setOtpVerifying(true);
    setError('');
    try {
      let firebasePhoneIdToken = '';
      if (isFbPhone && otpFbConf && firebaseConfig) {
        firebasePhoneIdToken = await confirmFirebasePhoneOtp(firebaseConfig, otpFbConf, pCode);
      }
      const needsSecond = Boolean(otpResult.verification_mode && otpResult.verification_mode !== 'email_only');
      await verifyOtp(otpIdentifier.trim(), eCode, needsSecond ? pCode : '', {
        otp_token: otpResult.otp_token,
        firebase_phone_id_token: firebasePhoneIdToken,
        firebase_email_id_token: otpFbEmailToken,
      });
      navigate(afterAuthPath, { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Could not verify both codes.'));
    } finally {
      setOtpVerifying(false);
    }
  };

  const submitForgotPassword = async (event: FormEvent) => {
    event.preventDefault();
    if (!otpResult) {
      void sendOtp('forgot');
      return;
    }
    const eCode = emailOtpCode.replace(/\D/g, '');
    const pCode = phoneOtpCode.replace(/\D/g, '');
    const isFbPhone = otpResult.verification_mode === 'firebase_phone';
    const needsSecond = otpResult.verification_mode !== 'email_only';
    const emailOk = eCode.length >= 4 || Boolean(otpFbEmailToken);
    if (!emailOk || (needsSecond && pCode.length < 4)) {
      setError(needsSecond ? 'Complete both email and mobile verification.' : 'Enter the 6-digit Email OTP.');
      return;
    }
    if (isFbPhone && !otpFbConf) {
      setError('Click Send SMS OTP first and enter the 6-digit code sent to your phone.');
      return;
    }
    const pwCheck = checkPasswordStrength(forgotPasswordNew, otpIdentifier.includes('@') ? otpIdentifier : '');
    if (!pwCheck.valid) {
      setError(pwCheck.error);
      return;
    }
    if (forgotPasswordNew !== forgotPasswordConfirm) {
      setError('New password and confirmation do not match.');
      return;
    }
    setOtpVerifying(true);
    setError('');
    try {
      let firebasePhoneIdToken = '';
      if (isFbPhone && otpFbConf && firebaseConfig) {
        firebasePhoneIdToken = await confirmFirebasePhoneOtp(firebaseConfig, otpFbConf, pCode);
      }
      await resetForgotPassword({
        identifier: otpIdentifier.trim(),
        email_code: eCode,
        phone_code: otpResult.verification_mode && otpResult.verification_mode !== 'email_only' ? pCode : '',
        new_password: forgotPasswordNew,
        otp_token: otpResult.otp_token,
        firebase_phone_id_token: firebasePhoneIdToken,
        firebase_email_id_token: otpFbEmailToken,
      });
      navigate(afterAuthPath, { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Could not reset password.'));
    } finally {
      setOtpVerifying(false);
    }
  };

  const sendRegistrationOtp = async () => {
    setOtpSending(true);
    setError('');
    try {
      const result = await api.auth.requestRegisterOtp({
        role,
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        phone: form.phone.trim(),
      });
      setRegOtpResult(result);
      setRegEmailCode('');
      setRegPhoneCode('');
      setRegFbConf(null);
      setRegFbEmailToken('');
      setStep(3);
    } catch (err) {
      setError(errorMessage(err, 'Could not send email and phone verification codes.'));
    } finally {
      setOtpSending(false);
    }
  };

  const submitSignUp = async (event: FormEvent) => {
    event.preventDefault();
    if (step === 1) {
      if (form.name.trim().length < 2) return setError('Enter your full name.');
      if (!isGmailEmail(form.email)) return setError('Only Gmail accounts (@gmail.com) are allowed for registration.');
      if (form.phone.replace(/\D/g, '').length < 10) return setError('Add your mobile number with country code for OTP verification.');
      const pwCheck = checkPasswordStrength(form.password, form.email);
      if (!pwCheck.valid) return setError(pwCheck.error);
      setError('');
      setStep(2);
      return;
    }
    if (step === 2) {
      if (role === 'job_seeker' && (!form.college.trim() || !form.degree.trim())) {
        return setError('Add your college and degree to continue.');
      }
      if (role === 'job_provider' && !form.company_name.trim()) {
        return setError('Add your company name to continue.');
      }
      await sendRegistrationOtp();
      return;
    }
    const eCode = regEmailCode.replace(/\D/g, '');
    const pCode = regPhoneCode.replace(/\D/g, '');
    const isFbPhone = regOtpResult?.verification_mode === 'firebase_phone';
    const needsSecond = Boolean(regOtpResult?.verification_mode && regOtpResult.verification_mode !== 'email_only');
    const emailOk = eCode.length >= 4 || Boolean(regFbEmailToken);
    if (!emailOk || (needsSecond && pCode.length < 4)) {
      return setError(needsSecond ? 'Complete both email and mobile verification to activate your account.' : 'Enter the 6-digit Email OTP sent to your Gmail.');
    }
    if (isFbPhone && !regFbConf) {
      return setError('Wait for or click Send SMS OTP, then enter the 6-digit SMS code sent to your phone.');
    }
    setSubmitting(true);
    setError('');
    try {
      let firebasePhoneIdToken = '';
      if (isFbPhone && regFbConf && firebaseConfig) {
        firebasePhoneIdToken = await confirmFirebasePhoneOtp(firebaseConfig, regFbConf, pCode);
      }
      const payload: RegisterPayload = {
        role,
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        phone: form.phone.trim(),
        email_code: eCode,
        phone_code: needsSecond ? pCode : '',
        ...(regOtpResult?.otp_token ? { otp_token: regOtpResult.otp_token } : {}),
        ...(firebasePhoneIdToken ? { firebase_phone_id_token: firebasePhoneIdToken } : {}),
        ...(regFbEmailToken ? { firebase_email_id_token: regFbEmailToken } : {}),
        headline: form.headline.trim(),
        bio: form.bio.trim(),
        interests,
        ...(role === 'job_seeker'
          ? {
              college: form.college.trim(),
              degree: form.degree.trim(),
              grad_year: form.grad_year ? Number(form.grad_year) : null,
              portfolio_url: form.portfolio_url.trim(),
              github_url: form.github_url.trim(),
            }
          : {
              company_name: form.company_name.trim(),
              industry: form.industry.trim(),
              website_url: form.website_url.trim(),
              company_size: form.company_size.trim(),
              location: form.location.trim(),
            }),
      };
      await register(payload);
      navigate(afterAuthPath, { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Could not create your account.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[1.02fr_1fr]">
      <section className="mesh-dark grid-lines relative flex flex-col justify-between overflow-hidden px-6 py-8 text-white sm:px-10 lg:min-h-screen lg:p-12 xl:p-14">
        <div className="relative">
          <Logo dark />
          <div className="mt-8 flex flex-wrap gap-2 lg:mt-14">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-bold text-white/90 backdrop-blur">
              <Sparkles className="h-3.5 w-3.5 text-coral" /> Dual-portal career reels
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-bold text-white/90 backdrop-blur">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" /> Closed-loop AI
            </span>
          </div>
          <h1 className="mt-5 max-w-xl font-display text-3xl font-extrabold leading-[1.12] tracking-[-0.03em] lg:text-4xl">
            Reels that show the work.
            <br />
            <span className="text-coral">Scores that show the gap.</span>
          </h1>
          <p className="mt-4 max-w-lg text-sm leading-relaxed text-white/70 sm:text-base">
            Watch real teams pitch real roles. Get a transparent 4-part fit score. Upload verified credentials and log interview feedback to watch your roadmap and matches change live.
          </p>

          <div className="mt-7 hidden max-w-xl grid-cols-2 gap-3 sm:grid lg:grid-cols-4">
            {[
              { pct: '50%', label: 'Hard skills', icon: Target, color: 'text-coral' },
              { pct: '25%', label: 'Vector fit', icon: Sparkles, color: 'text-violet-300' },
              { pct: '15%', label: 'Credentials', icon: Award, color: 'text-amber-300' },
              { pct: '10%', label: 'Feedback loop', icon: Zap, color: 'text-emerald-300' },
            ].map((item) => (
              <div key={item.label} className="rounded-2xl border border-white/10 bg-white/[0.07] p-3.5 backdrop-blur">
                <item.icon className={cx('h-4 w-4', item.color)} />
                <p className="mt-3 font-display text-2xl font-extrabold">{item.pct}</p>
                <p className="mt-0.5 text-[11px] font-semibold text-white/60">{item.label}</p>
              </div>
            ))}
          </div>

          <ul className="mt-7 hidden space-y-2.5 text-sm text-white/75 lg:block">
            {[
              'Job Seekers: Reels, Skill AI, Cert Hub+, Directory and a live pipeline profile.',
              'Job Providers: benchmark reels, post roles, publish teasers and move applicants through the pipeline.',
              'No black boxes: every fit pill opens its exact 50/25/15/10 math.',
            ].map((line) => (
              <li key={line} className="flex items-start gap-2.5">
                <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-400/15 text-emerald-300"><Check className="h-3 w-3" /></span>
                {line}
              </li>
            ))}
          </ul>
        </div>
        <div className="relative mt-8 hidden items-center gap-3 text-xs text-white/50 lg:flex">
          <span className={cx('h-2 w-2 rounded-full', connectionMode === 'live' ? 'bg-emerald-400' : connectionMode === 'offline' ? 'bg-amber-400' : 'bg-white/40')} />
          {connectionMode === 'live' ? 'Connected to the SkillPulse API' : connectionMode === 'offline' ? 'Local demo mode ready — no server needed' : 'Checking the SkillPulse API…'}
        </div>
      </section>

      <section className="flex items-center justify-center px-5 py-9 sm:px-8 lg:min-h-screen lg:py-12">
        <div className="w-full max-w-[480px]">
          <div className="mb-6">
            <h2 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              {panel === 'signin' ? 'Sign in to your account' : step === 1 ? 'Create your account' : 'Complete your profile'}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">
              {panel === 'signin'
                ? 'Sign in with your password, or get a 6-digit OTP code in your Gmail inbox.'
                : step === 1
                  ? 'Choose how you will use SkillPulse. The same login flow swaps the portal for your role.'
                  : role === 'job_seeker'
                    ? 'Add your education and pick the tracks you want to grow in. No resume yet? Your Interest Matrix seeds a cold-start score.'
                    : 'Tell seekers about your company and pick the tracks you hire for. Verification unlocks the Verified Recruiter badge.'}
            </p>
          </div>

          <div className="mb-5 inline-flex w-full rounded-full border border-ink/10 bg-white p-1 shadow-sm">
            <button type="button" onClick={() => switchPanel('signin')} className={cx('flex-1 rounded-full px-4 py-2.5 text-sm font-bold transition', panel === 'signin' ? 'bg-ink text-white shadow-sm' : 'text-ink-soft hover:text-ink')}>
              Sign in
            </button>
            <button type="button" onClick={() => switchPanel('signup')} className={cx('flex-1 rounded-full px-4 py-2.5 text-sm font-bold transition', panel === 'signup' ? 'bg-ink text-white shadow-sm' : 'text-ink-soft hover:text-ink')}>
              Create account
            </button>
          </div>

          {recoveryNotice && (
            <Notice tone="info" className="mb-4" onClose={() => setRecoveryNotice('')}>
              {recoveryNotice}
            </Notice>
          )}
          {error && <Notice tone="error" className="mb-4" onClose={() => { setError(''); setCanQuickRecover(false); }}>{error}</Notice>}
          {canQuickRecover && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
              <span>Account deletion is still inside the 24-hour recovery window.</span>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleRecoverAccount(form.email, form.password)}
                className="btn-secondary btn-sm"
              >
                Restore account now
              </button>
            </div>
          )}

          {panel === 'signin' ? (
            <div className="card card-pad space-y-4">
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-ink/10 bg-cloud/60 p-1">
                <button
                  type="button"
                  onClick={() => switchSigninMethod('password')}
                  aria-pressed={signinMethod === 'password'}
                  className={cx('inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition', signinMethod === 'password' ? 'bg-white text-ink shadow-sm' : 'text-ink-soft hover:text-ink')}
                >
                  <KeyRound className="h-3.5 w-3.5" /> Password
                </button>
                <button
                  type="button"
                  onClick={() => switchSigninMethod('otp')}
                  aria-pressed={signinMethod === 'otp'}
                  className={cx('inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition', signinMethod === 'otp' ? 'bg-white text-ink shadow-sm' : 'text-ink-soft hover:text-ink')}
                >
                  <Smartphone className="h-3.5 w-3.5" /> Email OTP
                </button>
              </div>

              {signinMethod === 'password' ? (
                <form onSubmit={submitSignIn} className="space-y-4">
                  <div>
                    <label htmlFor="signin-email" className="label">Email</label>
                    <input id="signin-email" type="email" required autoComplete="email" value={form.email} onChange={(event) => set('email')(event.target.value)} placeholder="you@example.com" className="input" />
                  </div>
                  <div>
                    <label htmlFor="signin-password" className="label">Password</label>
                    <div className="relative">
                      <input id="signin-password" type={showPassword ? 'text' : 'password'} required autoComplete="current-password" value={form.password} onChange={(event) => set('password')(event.target.value)} placeholder="Your password" className="input !pr-12" />
                      <button type="button" onClick={() => setShowPassword((value) => !value)} className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-ink-soft/60 transition hover:bg-ink/5 hover:text-ink" aria-label={showPassword ? 'Hide password' : 'Show password'}>
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                  <button type="submit" disabled={submitting} className="btn-coral w-full !py-3">
                    {submitting ? <Spinner label="Signing in…" className="!text-white" /> : <>Sign in to SkillPulse <ArrowRight className="h-4 w-4" /></>}
                  </button>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => switchSigninMethod('forgot')}
                      className="font-semibold text-linkedin hover:underline"
                    >
                      Forgot password?
                    </button>
                    <button
                      type="button"
                      onClick={() => switchSigninMethod('recover')}
                      className="font-semibold text-ink-soft hover:text-ink hover:underline"
                    >
                      Recover deleted account (24h)
                    </button>
                  </div>

                  <div className="border-t border-slate-200/80 pt-3.5">
                    <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-ink-soft">
                      Quick demo login (1-click test)
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {[
                        { label: 'Seeker (Aarav)', sub: 'Resume + Certs', email: 'aarav@skillpulse.dev', pass: 'demo1234' },
                        { label: 'Seeker (Riya)', sub: 'Gmail Verified', email: 'riyaverma.demo@gmail.com', pass: 'Demo@2026' },
                        { label: 'Company', sub: 'TechNova Labs', email: 'recruiter@technova.dev', pass: 'demo1234' },
                      ].map((demo) => (
                        <button
                          key={demo.email}
                          type="button"
                          disabled={submitting}
                          onClick={async () => {
                            setError('');
                            setRecoveryNotice('');
                            setCanQuickRecover(false);
                            set('email')(demo.email);
                            set('password')(demo.pass);
                            setSubmitting(true);
                            try {
                              await login(demo.email, demo.pass);
                              navigate(afterAuthPath, { replace: true });
                            } catch (err) {
                              setError(errorMessage(err, 'Demo sign-in failed.'));
                            } finally {
                              setSubmitting(false);
                            }
                          }}
                          className="rounded-xl border border-slate-200 bg-cloud/50 px-2.5 py-2 text-left transition hover:border-ink/30 hover:bg-cloud disabled:opacity-60"
                        >
                          <p className="truncate text-xs font-bold text-ink">{demo.label}</p>
                          <p className="truncate text-[10px] text-ink-soft">{demo.sub}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                </form>
              ) : signinMethod === 'recover' ? (
                <form onSubmit={submitRecover} className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-ink">Recover deleted account · 24h window</p>
                    <button type="button" onClick={() => switchSigninMethod('password')} className="text-xs font-semibold text-ink-soft hover:text-ink">
                      Back to login
                    </button>
                  </div>
                  <p className="text-xs leading-relaxed text-ink-soft">
                    If you scheduled your SkillPulse profile for deletion within the last 24 hours, enter your Gmail (or phone) and password below to restore it. After 24 hours, permanent deletion completes and you can register again with the same Gmail.
                  </p>
                  <div>
                    <label htmlFor="recover-identifier" className="label">Gmail address or mobile number</label>
                    <input
                      id="recover-identifier"
                      type="text"
                      required
                      value={form.email}
                      onChange={(event) => set('email')(event.target.value)}
                      placeholder="yourname@gmail.com or +91 98765 43210"
                      className="input"
                    />
                  </div>
                  <div>
                    <label htmlFor="recover-password" className="label">Account password</label>
                    <input
                      id="recover-password"
                      type="password"
                      required
                      value={form.password}
                      onChange={(event) => set('password')(event.target.value)}
                      placeholder="Your password"
                      className="input"
                    />
                  </div>
                  <button type="submit" disabled={submitting} className="btn-coral w-full !py-3">
                    {submitting ? <Spinner label="Restoring account…" className="!text-white" /> : <>Recover & restore account <ArrowRight className="h-4 w-4" /></>}
                  </button>
                </form>
              ) : signinMethod === 'otp' ? (
                <form onSubmit={(event) => void submitOtp(event)} className="space-y-4">
                  {otpInfo && <Notice tone="info" onClose={() => setOtpInfo('')}>{otpInfo}</Notice>}
                  <div>
                    <label htmlFor="signin-identifier" className="label">Email or mobile number</label>
                    <input
                      id="signin-identifier"
                      type="text"
                      required
                      autoComplete="username"
                      value={otpIdentifier}
                      onChange={(event) => {
                        setOtpIdentifier(event.target.value);
                        setOtpResult(null);
                        setEmailOtpCode('');
                        setPhoneOtpCode('');
                      }}
                      placeholder="yourname@gmail.com or +91 98765 43210"
                      className="input"
                    />
                    <p className="mt-1.5 text-[11px] leading-relaxed text-ink-soft">
                      We send a 6-digit verification code directly to your saved Gmail inbox.
                    </p>
                  </div>

                  {otpResult && (
                    <DualOtpPanel
                      idPrefix="signin"
                      result={otpResult}
                      emailCode={emailOtpCode}
                      phoneCode={phoneOtpCode}
                      onEmailCode={setEmailOtpCode}
                      onPhoneCode={setPhoneOtpCode}
                      firebaseConfig={firebaseConfig}
                      defaultPhone={otpIdentifier.includes('@') ? '' : otpIdentifier}
                      expectedEmail={otpIdentifier.includes('@') ? otpIdentifier : ''}
                      firebaseConfirmation={otpFbConf}
                      onFirebaseConfirmation={setOtpFbConf}
                      firebaseEmailToken={otpFbEmailToken}
                      onFirebaseEmailToken={setOtpFbEmailToken}
                    />
                  )}

                  <button type="submit" disabled={otpSending || otpVerifying} className="btn-coral w-full !py-3">
                    {otpSending ? (
                      <Spinner label="Sending OTP…" className="!text-white" />
                    ) : otpVerifying ? (
                      <Spinner label="Verifying…" className="!text-white" />
                    ) : otpResult ? (
                      <>
                        {otpResult.verification_mode === 'email_only'
                          ? 'Verify Email OTP & sign in'
                          : otpResult.verification_mode === 'email_plus_totp'
                            ? 'Verify Gmail & Authenticator'
                            : 'Verify both codes & sign in'}{' '}
                        <ArrowRight className="h-4 w-4" />
                      </>
                    ) : (
                      <>Send Verification OTP <ArrowRight className="h-4 w-4" /></>
                    )}
                  </button>
                  {otpResult && (
                    <button
                      type="button"
                      onClick={() => {
                        setOtpResult(null);
                        setEmailOtpCode('');
                        setPhoneOtpCode('');
                        setOtpInfo('');
                      }}
                      className="btn-ghost btn-sm w-full"
                    >
                      Use another email or number
                    </button>
                  )}
                  <p className="flex items-start gap-2 text-[11px] leading-relaxed text-ink-soft/80">
                    <Smartphone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-soft" />
                    {otpResult?.verification_mode === 'email_only'
                      ? 'Codes expire in 10 minutes. Add Authenticator App 2FA in Settings anytime for extra protection.'
                      : 'Both verification codes must match. Codes expire in 10 minutes.'}
                  </p>
                </form>
              ) : (
                <form onSubmit={(event) => void submitForgotPassword(event)} className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-ink">Forgot password · Email OTP reset</p>
                    <button type="button" onClick={() => switchSigninMethod('password')} className="text-xs font-semibold text-ink-soft hover:text-ink">
                      Back to login
                    </button>
                  </div>
                  {otpInfo && <Notice tone="info" onClose={() => setOtpInfo('')}>{otpInfo}</Notice>}
                  <div>
                    <label htmlFor="forgot-identifier" className="label">Account email or mobile number</label>
                    <input
                      id="forgot-identifier"
                      type="text"
                      required
                      value={otpIdentifier}
                      onChange={(event) => {
                        setOtpIdentifier(event.target.value);
                        setOtpResult(null);
                        setEmailOtpCode('');
                        setPhoneOtpCode('');
                      }}
                      placeholder="yourname@gmail.com or 9876543210"
                      className="input"
                    />
                  </div>

                  {otpResult && (
                    <>
                      <DualOtpPanel
                        idPrefix="forgot"
                        result={otpResult}
                        emailCode={emailOtpCode}
                        phoneCode={phoneOtpCode}
                        onEmailCode={setEmailOtpCode}
                        onPhoneCode={setPhoneOtpCode}
                        firebaseConfig={firebaseConfig}
                        defaultPhone={otpIdentifier.includes('@') ? '' : otpIdentifier}
                        expectedEmail={otpIdentifier.includes('@') ? otpIdentifier : ''}
                        firebaseConfirmation={otpFbConf}
                        onFirebaseConfirmation={setOtpFbConf}
                        firebaseEmailToken={otpFbEmailToken}
                        onFirebaseEmailToken={setOtpFbEmailToken}
                      />
                      <div>
                        <label htmlFor="forgot-pw-new" className="label">New strong password</label>
                        <input
                          id="forgot-pw-new"
                          type="password"
                          required
                          minLength={8}
                          value={forgotPasswordNew}
                          onChange={(event) => setForgotPasswordNew(event.target.value)}
                          placeholder="8+ chars, A-Z, a-z, 0-9, symbol"
                          className="input"
                        />
                        {forgotPasswordNew && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {checkPasswordStrength(forgotPasswordNew, otpIdentifier.includes('@') ? otpIdentifier : '').rules.map((rule) => (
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
                      </div>
                      <div>
                        <label htmlFor="forgot-pw-confirm" className="label">Confirm new password</label>
                        <input
                          id="forgot-pw-confirm"
                          type="password"
                          required
                          minLength={8}
                          value={forgotPasswordConfirm}
                          onChange={(event) => setForgotPasswordConfirm(event.target.value)}
                          className="input"
                        />
                      </div>
                    </>
                  )}

                  <button type="submit" disabled={otpSending || otpVerifying} className="btn-coral w-full !py-3">
                    {otpSending ? (
                      <Spinner label="Sending OTP…" className="!text-white" />
                    ) : otpVerifying ? (
                      <Spinner label="Resetting password…" className="!text-white" />
                    ) : otpResult ? (
                      <>
                        {otpResult.verification_mode === 'email_only'
                          ? 'Verify OTP & reset password'
                          : 'Verify both codes & reset password'}{' '}
                        <ArrowRight className="h-4 w-4" />
                      </>
                    ) : (
                      <>Send Verification OTP <ArrowRight className="h-4 w-4" /></>
                    )}
                  </button>
                </form>
              )}
            </div>
          ) : (
            <form onSubmit={(event) => void submitSignUp(event)} className="card card-pad space-y-4">
              <div className="flex items-center gap-2">
                {[1, 2, 3].map((item) => (
                  <div key={item} className="flex flex-1 items-center gap-1.5">
                    <span className={cx('inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold', step >= item ? 'bg-ink text-white' : 'bg-ink/[0.07] text-ink-soft')}>{item}</span>
                    <span className={cx('truncate text-[10px] font-bold uppercase tracking-wider', step >= item ? 'text-ink' : 'text-ink-soft/50')}>{item === 1 ? 'Account' : item === 2 ? 'Profile' : 'Email OTP'}</span>
                    {item < 3 && <span className={cx('h-px flex-1', step > item ? 'bg-ink/30' : 'bg-ink/10')} />}
                  </div>
                ))}
              </div>

              {step === 1 ? (
                <>
                  <div>
                    <span className="label">I am joining as</span>
                    <div className="grid grid-cols-2 gap-3">
                      {([
                        { value: 'job_seeker' as Role, title: 'Job Seeker', text: 'Reels, Skill AI, Cert Hub+', icon: UserRound },
                        { value: 'job_provider' as Role, title: 'Job Provider', text: 'Jobs, Studio, applicants', icon: Building2 },
                      ]).map((option) => (
                        <button key={option.value} type="button" onClick={() => setRole(option.value)} aria-pressed={role === option.value} className={cx('rounded-2xl border-2 p-3.5 text-left transition', role === option.value ? 'border-ink bg-ink text-white shadow-card' : 'border-ink/10 bg-white text-ink hover:border-ink/25')}>
                          <option.icon className={cx('h-5 w-5', role === option.value ? 'text-coral' : 'text-ink-soft')} />
                          <p className="mt-2.5 font-display text-sm font-extrabold">{option.title}</p>
                          <p className={cx('mt-0.5 text-[11px]', role === option.value ? 'text-white/65' : 'text-ink-soft')}>{option.text}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label htmlFor="signup-name" className="label">Full name</label>
                    <input id="signup-name" required minLength={2} value={form.name} onChange={(event) => set('name')(event.target.value)} placeholder="Your name" className="input" autoComplete="name" />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="signup-email" className="label">Gmail address</label>
                      <input id="signup-email" type="email" required value={form.email} onChange={(event) => set('email')(event.target.value)} placeholder="yourname@gmail.com" className="input" autoComplete="email" />
                      <p className="mt-1 text-[11px] text-ink-soft">Only @gmail.com accounts are allowed.</p>
                    </div>
                    <div>
                      <label htmlFor="signup-phone" className="label">Mobile number</label>
                      <input id="signup-phone" required value={form.phone} onChange={(event) => set('phone')(event.target.value)} placeholder="+91 98765 43210" className="input" autoComplete="tel" inputMode="tel" />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="signup-password" className="label">Strong password</label>
                    <div className="relative">
                      <input id="signup-password" type={showPassword ? 'text' : 'password'} required minLength={8} value={form.password} onChange={(event) => set('password')(event.target.value)} placeholder="8+ chars, A-Z, a-z, 0-9, symbol" className="input !pr-12" autoComplete="new-password" />
                      <button type="button" onClick={() => setShowPassword((value) => !value)} className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-ink-soft/60 transition hover:bg-ink/5 hover:text-ink" aria-label={showPassword ? 'Hide password' : 'Show password'}>
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    {form.password && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {checkPasswordStrength(form.password, form.email).rules.map((rule) => (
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
                  </div>
                  <button type="submit" className="btn-primary w-full !py-3">
                    Continue to profile <ArrowRight className="h-4 w-4" />
                  </button>
                </>
              ) : step === 2 ? (
                <>
                  {role === 'job_seeker' ? (
                    <>
                      <EducationPicker onCollegeChange={setCollege} onDegreeChange={setDegree} />
                      <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
                        <div>
                          <label htmlFor="signup-grad" className="label">Graduation year</label>
                          <input id="signup-grad" type="number" min={1950} max={2100} value={form.grad_year} onChange={(event) => set('grad_year')(event.target.value)} className="input" />
                        </div>
                        <div>
                          <label htmlFor="signup-headline" className="label">Headline</label>
                          <input id="signup-headline" value={form.headline} onChange={(event) => set('headline')(event.target.value)} placeholder="Aspiring data analyst · SQL & Python" className="input" />
                        </div>
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <label htmlFor="signup-portfolio" className="label">Portfolio <span className="normal-case tracking-normal text-ink-soft/50">(optional)</span></label>
                          <input id="signup-portfolio" value={form.portfolio_url} onChange={(event) => set('portfolio_url')(event.target.value)} placeholder="https://your-site.dev" className="input" />
                        </div>
                        <div>
                          <label htmlFor="signup-github" className="label">GitHub <span className="normal-case tracking-normal text-ink-soft/50">(optional)</span></label>
                          <input id="signup-github" value={form.github_url} onChange={(event) => set('github_url')(event.target.value)} placeholder="https://github.com/you" className="input" />
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <label htmlFor="signup-company" className="label">Company name</label>
                          <input id="signup-company" required value={form.company_name} onChange={(event) => set('company_name')(event.target.value)} placeholder="Acme Labs" className="input" />
                        </div>
                        <div>
                          <label htmlFor="signup-industry" className="label">Industry</label>
                          <input id="signup-industry" value={form.industry} onChange={(event) => set('industry')(event.target.value)} placeholder="Cloud infrastructure" className="input" />
                        </div>
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <label htmlFor="signup-website" className="label">Website <span className="normal-case tracking-normal text-ink-soft/50">(optional)</span></label>
                          <input id="signup-website" value={form.website_url} onChange={(event) => set('website_url')(event.target.value)} placeholder="https://company.com" className="input" />
                        </div>
                        <div>
                          <label htmlFor="signup-size" className="label">Company size</label>
                          <select id="signup-size" value={form.company_size} onChange={(event) => set('company_size')(event.target.value)} className="input">
                            <option value="">Select size</option>
                            {['1-10', '11-50', '51-120', '121-250', '251-1000', '1000+'].map((size) => <option key={size} value={size}>{size} people</option>)}
                          </select>
                        </div>
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <label htmlFor="signup-location" className="label">Location</label>
                          <input id="signup-location" value={form.location} onChange={(event) => set('location')(event.target.value)} placeholder="Bengaluru, India" className="input" />
                        </div>
                        <div>
                          <label htmlFor="signup-work-headline" className="label">Your headline</label>
                          <input id="signup-work-headline" value={form.headline} onChange={(event) => set('headline')(event.target.value)} placeholder="Talent Partner at Acme Labs" className="input" />
                        </div>
                      </div>
                    </>
                  )}

                  <div>
                    <span className="label">Interest Matrix · pick your tracks</span>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {domains.map((domain) => {
                        const active = interests.includes(domain);
                        return (
                          <button key={domain} type="button" onClick={() => toggleInterest(domain)} aria-pressed={active} className={cx('flex items-start gap-2.5 rounded-2xl border-2 px-3 py-2.5 text-left transition', active ? 'border-violet bg-violet/5' : 'border-ink/[0.08] bg-white hover:border-ink/20')}>
                            <span className={cx('mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 transition', active ? 'border-violet bg-violet text-white' : 'border-ink/20 bg-white')}>
                              {active && <Check className="h-3 w-3" />}
                            </span>
                            <span className="min-w-0">
                              <span className="block text-sm font-bold text-ink">{domain}</span>
                              <span className="mt-0.5 block text-[11px] leading-snug text-ink-soft">{DOMAIN_BLURBS[domain] ?? 'Career track'}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-2 text-[11px] leading-relaxed text-ink-soft/80">
                      {role === 'job_seeker' ? 'Powers your initial reel ranking and cold-start fit score before you upload a resume.' : 'Powers your benchmarking reel feed and company discovery.'}
                    </p>
                  </div>

                  <div>
                    <label htmlFor="signup-bio" className="label">{role === 'job_seeker' ? 'Short bio' : 'Company bio'} <span className="normal-case tracking-normal text-ink-soft/50">(optional)</span></label>
                    <textarea id="signup-bio" rows={3} value={form.bio} onChange={(event) => set('bio')(event.target.value)} placeholder={role === 'job_seeker' ? 'What you build, what you want to learn next…' : 'What your company does and why early-career hires love it…'} className="input resize-none" />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => { setStep(1); setError(''); }} className="btn-secondary flex-1 !py-3">
                      <ArrowLeft className="h-4 w-4" /> Back
                    </button>
                    <button type="submit" disabled={otpSending} className="btn-coral flex-[1.6] !py-3">
                      {otpSending ? <Spinner label="Sending OTP…" className="!text-white" /> : <><Smartphone className="h-4 w-4" /> Send Verification OTP</>}
                    </button>
                  </div>
                  <p className="flex items-start gap-2 text-[11px] leading-relaxed text-ink-soft/80">
                    <BadgeCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" />
                    {role === 'job_seeker'
                      ? 'You can upload a PDF/DOCX resume inside Skill AI right after onboarding.'
                      : 'New provider accounts start unverified. Complete the demo verification check in your Profile to unlock the Verified Recruiter badge.'}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-xs leading-relaxed text-ink-soft">
                    Enter the 6-digit verification code sent to your Gmail inbox to activate your account.
                  </p>
                  {regOtpResult && (
                    <DualOtpPanel
                      idPrefix="reg"
                      result={regOtpResult}
                      emailCode={regEmailCode}
                      phoneCode={regPhoneCode}
                      onEmailCode={setRegEmailCode}
                      onPhoneCode={setRegPhoneCode}
                      firebaseConfig={firebaseConfig}
                      defaultPhone={form.phone}
                      expectedEmail={form.email}
                      firebaseConfirmation={regFbConf}
                      onFirebaseConfirmation={setRegFbConf}
                      firebaseEmailToken={regFbEmailToken}
                      onFirebaseEmailToken={setRegFbEmailToken}
                    />
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => { setStep(2); setError(''); }} className="btn-secondary flex-1 !py-3">
                      <ArrowLeft className="h-4 w-4" /> Back
                    </button>
                    <button type="submit" disabled={submitting} className="btn-coral flex-[1.6] !py-3">
                      {submitting ? <Spinner label="Creating account…" className="!text-white" /> : <><Sparkles className="h-4 w-4" /> Verify & create account</>}
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={otpSending}
                    onClick={() => void sendRegistrationOtp()}
                    className="btn-ghost btn-sm w-full"
                  >
                    {otpSending
                      ? 'Resending…'
                      : regOtpResult?.verification_mode === 'email_only'
                        ? 'Resend Email OTP'
                        : 'Resend verification codes'}
                  </button>
                </>
              )}
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
