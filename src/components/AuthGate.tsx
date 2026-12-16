import React, { useRef, useState } from 'react';
import {
  ShieldCheck,
  Globe,
  WifiOff,
  ArrowRight,
  Plane,
  Home,
  User as UserIcon,
  Calendar,
  Mail,
  Lock,
  Phone,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import { ThemePreference } from '../types';
import { ParsedPendingInvite } from '../lib/inviteLinks';
import {
  APP_SERVICE_EMAIL,
  COUNTRY_DIAL_OPTIONS,
  getDefaultDialCode,
  normalizePhoneE164,
} from '../lib/phone';
import { PWAInstallButton } from './PWAInstallButton';
import { BrandLogo, FrontierForgeLogo, StormLabsLogo } from './BrandLogo';

export type LoginIdentifierPayload =
  | { type: 'phone'; phoneNumber: string }
  | { type: 'email'; email: string };

export interface CredentialSignInOutcome {
  ok: boolean;
  message?: string;
  needsPasswordSetup?: boolean;
  maskedEmail?: string;
}

export interface EmailSignUpOutcome {
  ok: boolean;
  message?: string;
  duplicatePhone?: boolean;
  duplicateEmail?: boolean;
  maskedEmail?: string;
}

export interface PasswordResetOutcome {
  ok: boolean;
  maskedEmail?: string;
  message?: string;
}

interface AuthGateProps {
  onSignIn: () => Promise<void>;
  onCredentialSignIn: (
    identifier: LoginIdentifierPayload,
    password: string
  ) => Promise<CredentialSignInOutcome>;
  onEmailSignUp: (payload: {
    displayName: string;
    phoneNumber: string;
    email: string;
    password: string;
  }) => Promise<EmailSignUpOutcome>;
  onSendPasswordReset: (identifier: LoginIdentifierPayload) => Promise<PasswordResetOutcome>;
  unverifiedUserEmail?: string | null;
  onCheckEmailVerified?: () => Promise<boolean>;
  onResendVerificationEmail?: () => Promise<void>;
  onCancelUnverifiedSignOut?: () => Promise<void>;
  theme: ThemePreference;
  onThemeChange: (t: ThemePreference) => void;
  error: string | null;
  pendingInvite?: ParsedPendingInvite | null;
}

type AuthViewMode = 'signin' | 'signup' | 'reset';
type IdentifierMode = 'phone' | 'email';

export const AuthGate: React.FC<AuthGateProps> = ({
  onSignIn,
  onCredentialSignIn,
  onEmailSignUp,
  onSendPasswordReset,
  unverifiedUserEmail,
  onCheckEmailVerified,
  onResendVerificationEmail,
  onCancelUnverifiedSignOut,
  theme,
  onThemeChange,
  error,
  pendingInvite,
}) => {
  const [signingIn, setSigningIn] = useState(false);
  const [viewMode, setViewMode] = useState<AuthViewMode>('signin');
  const [identifierMode, setIdentifierMode] = useState<IdentifierMode>('phone');
  const [displayName, setDisplayName] = useState('');
  const [dialCode, setDialCode] = useState<string>(() => getDefaultDialCode());
  const [phoneLocal, setPhoneLocal] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);
  const [googleOnlyHint, setGoogleOnlyHint] = useState<{
    maskedEmail: string;
    identifier: LoginIdentifierPayload;
  } | null>(null);
  const [duplicateConflict, setDuplicateConflict] = useState<{
    reason: 'phone' | 'email';
    maskedEmail?: string;
    message: string;
  } | null>(null);
  const [submittingForm, setSubmittingForm] = useState(false);
  const [checkingVerify, setCheckingVerify] = useState(false);
  const authCardRef = useRef<HTMLDivElement>(null);

  // Preserve the user's explicit theme preference across sign-outs (do not clobber localStorage)
  void theme;
  void onThemeChange;

  const handleHeaderLoginClick = () => {
    setViewMode('signin');
    clearBanners();
    authCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => {
      const targetId = identifierMode === 'phone' ? 'auth-phone' : 'auth-email';
      const el = document.getElementById(targetId) as HTMLInputElement | null;
      el?.focus();
    }, 250);
  };

  const clearBanners = () => {
    setLocalError(null);
    setLocalSuccess(null);
    setGoogleOnlyHint(null);
    setDuplicateConflict(null);
  };

  const handleGoogleClick = async () => {
    clearBanners();
    setSigningIn(true);
    try {
      await onSignIn();
    } finally {
      setSigningIn(false);
    }
  };

  const resolveCurrentIdentifier = (): LoginIdentifierPayload | null => {
    if (identifierMode === 'phone') {
      const normalized = normalizePhoneE164(dialCode, phoneLocal);
      if (!normalized) {
        setLocalError('Please enter a valid phone number (8 to 15 digits with country code).');
        return null;
      }
      return { type: 'phone', phoneNumber: normalized };
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setLocalError('Please enter a valid email address.');
      return null;
    }
    return { type: 'email', email: cleanEmail };
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearBanners();

    if (viewMode === 'signup') {
      const cleanName = displayName.trim();
      if (!cleanName || cleanName.length > 80) {
        setLocalError('Please enter your name (1 to 80 characters).');
        return;
      }
      const normalizedPhone = normalizePhoneE164(dialCode, phoneLocal);
      if (!normalizedPhone) {
        setLocalError('Please enter a valid phone number (8 to 15 digits with country code).');
        return;
      }
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        setLocalError('Please enter a valid email address.');
        return;
      }
      if (password.length < 6) {
        setLocalError('Password must be at least 6 characters.');
        return;
      }

      setSubmittingForm(true);
      try {
        const res = await onEmailSignUp({
          displayName: cleanName,
          phoneNumber: normalizedPhone,
          email: cleanEmail,
          password,
        });
        if (!res.ok) {
          if (res.duplicatePhone) {
            setDuplicateConflict({
              reason: 'phone',
              maskedEmail: res.maskedEmail,
              message:
                res.message ||
                'This phone number is already registered to another account. No two users can share the same phone number.',
            });
          } else if (res.duplicateEmail) {
            setDuplicateConflict({
              reason: 'email',
              maskedEmail: cleanEmail,
              message:
                res.message ||
                'An account with this email already exists. Sign in with your password or reset your password.',
            });
          } else if (res.message) {
            setLocalError(res.message);
          }
        }
      } catch (err) {
        setLocalError(err instanceof Error ? err.message : 'Unable to create account.');
      } finally {
        setSubmittingForm(false);
      }
      return;
    }

    const identifier = resolveCurrentIdentifier();
    if (!identifier) return;

    if (viewMode === 'reset') {
      setSubmittingForm(true);
      try {
        const res = await onSendPasswordReset(identifier);
        if (res.ok) {
          const dest = res.maskedEmail ? ` to ${res.maskedEmail}` : '';
          setLocalSuccess(
            res.message ||
              `Password reset email sent${dest}. Check your inbox or Spam folder and search for "PaySplitr" to set a new password.`
          );
        } else {
          setLocalError(res.message || 'Unable to send password reset email.');
        }
      } catch (err) {
        setLocalError(err instanceof Error ? err.message : 'Unable to send password reset email.');
      } finally {
        setSubmittingForm(false);
      }
      return;
    }

    if (password.length < 6) {
      setLocalError('Password must be at least 6 characters.');
      return;
    }

    setSubmittingForm(true);
    try {
      const outcome = await onCredentialSignIn(identifier, password);
      if (!outcome.ok) {
        if (outcome.needsPasswordSetup && outcome.maskedEmail) {
          setGoogleOnlyHint({
            maskedEmail: outcome.maskedEmail,
            identifier,
          });
        } else if (outcome.message) {
          setLocalError(outcome.message);
        }
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setSubmittingForm(false);
    }
  };

  const handleQuickResetFromHint = async () => {
    if (!googleOnlyHint) return;
    setLocalError(null);
    setLocalSuccess(null);
    setSubmittingForm(true);
    try {
      const res = await onSendPasswordReset(googleOnlyHint.identifier);
      if (res.ok) {
        setGoogleOnlyHint(null);
        setLocalSuccess(
          `Password setup/reset email sent to ${res.maskedEmail || googleOnlyHint.maskedEmail}. Open the email link to set your password.`
        );
      } else {
        setLocalError(res.message || 'Unable to send reset email.');
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to send reset email.');
    } finally {
      setSubmittingForm(false);
    }
  };

  const displayError = localError || error;

  return (
    <div className="h-dvh overflow-hidden flex flex-col bg-slate-50 dark:bg-[#090D16] text-slate-900 dark:text-slate-100">
      <header className="shrink-0 w-full pt-safe border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <BrandLogo className="h-7 shrink-0" />
        </div>
      </header>

      <main className="flex-1 min-h-0 seamless-scroll px-4 pt-8 pb-6 sm:pt-12 sm:pb-8">
        <div className="min-h-full w-full flex flex-col items-center justify-between gap-8">
          <div className="w-full max-w-4xl flex-1 flex items-center">
            <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-col items-start gap-1">
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      PaySplitr by
                    </span>
                    <FrontierForgeLogo className="h-10 sm:h-11" />
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <PWAInstallButton variant="header" />
                    <button
                      type="button"
                      onClick={handleHeaderLoginClick}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 text-white dark:text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Login
                    </button>
                  </div>
                </div>
                <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Split trip &amp; household expenses with effortless clarity.
                </h1>
                <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
                  Track shared bills across INR and global currencies, simplify group debts in real time, settle directly via UPI QR, and keep logging even offline.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <ShieldCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400 mb-2" />
                  <h2 className="text-sm font-semibold">Secure Multi-Device Sync</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Instant cloud history across devices + optional Passkey lock.
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <Globe className="w-5 h-5 text-emerald-700 dark:text-emerald-400 mb-2" />
                  <h2 className="text-sm font-semibold">INR &amp; Multi-Currency</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Switch currencies per account and per trip expense.
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <WifiOff className="w-5 h-5 text-emerald-700 dark:text-emerald-400 mb-2" />
                  <h2 className="text-sm font-semibold">Offline Traveler Sync</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Install directly from browser; auto-syncs on reconnect.
                  </p>
                </div>
              </div>
            </div>

            <div
              ref={authCardRef}
              className="lg:col-span-5 flex flex-col justify-between p-5 sm:p-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            >
              {unverifiedUserEmail ? (
                <div className="space-y-4">
                  <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 flex items-center justify-center text-emerald-700 dark:text-emerald-400">
                    <Mail className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                      Verify your email
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                      We sent a verification email to{' '}
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {unverifiedUserEmail}
                      </span>
                      . Confirm your email to finish creating your PaySplitr account.
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/35 border border-amber-200/90 dark:border-amber-900/80 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                    <span className="font-semibold">Can&apos;t find the email?</span> Check your{' '}
                    <span className="font-semibold">Spam</span> or{' '}
                    <span className="font-semibold">Junk</span> folder and search your inbox for{' '}
                    <span className="font-semibold">&ldquo;PaySplitr&rdquo;</span>.
                  </div>

                  {localSuccess && (
                    <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-400">
                      {localSuccess}
                    </div>
                  )}
                  {displayError && (
                    <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                      {displayError}
                    </div>
                  )}

                  <div className="space-y-2.5 pt-1">
                    <button
                      type="button"
                      disabled={checkingVerify}
                      onClick={async () => {
                        if (!onCheckEmailVerified) return;
                        setLocalError(null);
                        setLocalSuccess(null);
                        setCheckingVerify(true);
                        try {
                          const verified = await onCheckEmailVerified();
                          if (!verified) {
                            setLocalError(
                              'Email not verified yet. Open the verification email (check Spam or search "PaySplitr"), then tap again.'
                            );
                          }
                        } catch (err) {
                          setLocalError(
                            err instanceof Error
                              ? err.message
                              : 'Unable to check verification status right now. Check your connection and try again.'
                          );
                        } finally {
                          setCheckingVerify(false);
                        }
                      }}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 disabled:opacity-60 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <RefreshCw className={`w-4 h-4 ${checkingVerify ? 'animate-spin' : ''}`} />
                      <span>{checkingVerify ? 'Checking...' : "I've Verified — Continue"}</span>
                    </button>

                    <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                      <button
                        type="button"
                        onClick={async () => {
                          if (!onResendVerificationEmail) return;
                          setLocalError(null);
                          try {
                            await onResendVerificationEmail();
                            setLocalSuccess(
                              'Verification email resent. Check your inbox or Spam folder and search for "PaySplitr".'
                            );
                          } catch (err) {
                            setLocalError(
                              err instanceof Error ? err.message : 'Unable to resend email.'
                            );
                          }
                        }}
                        className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium cursor-pointer"
                      >
                        Resend email
                      </button>
                      <button
                        type="button"
                        onClick={() => onCancelUnverifiedSignOut?.()}
                        className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      >
                        Use another account
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {pendingInvite && (
                    <div className="p-3.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 space-y-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-lg bg-emerald-700/10 dark:bg-emerald-400/15 flex items-center justify-center text-emerald-700 dark:text-emerald-400 shrink-0">
                          {pendingInvite.kind === 'household' ? (
                            <Home className="w-4 h-4" />
                          ) : pendingInvite.kind === 'direct' ? (
                            <UserIcon className="w-4 h-4" />
                          ) : (
                            <Plane className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {pendingInvite.groupName || 'Shared Ledger'}
                          </p>
                          {pendingInvite.tripDate && (
                            <p className="text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                              <Calendar className="w-3 h-3" />
                              <span>{pendingInvite.tripDate}</span>
                            </p>
                          )}
                        </div>
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                        {pendingInvite.inviterName || 'A friend'} invited you to join the{' '}
                        {pendingInvite.groupName || 'Group'} on PaySplitr. Sign in to join with code{' '}
                        <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                          {pendingInvite.code}
                        </span>
                        .
                      </p>
                    </div>
                  )}

                  {/* Sign In / Create Account Switcher */}
                  {viewMode !== 'reset' && (
                    <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setViewMode('signin');
                          clearBanners();
                        }}
                        className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          viewMode === 'signin'
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        Sign In
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setViewMode('signup');
                          clearBanners();
                        }}
                        className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          viewMode === 'signup'
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        Create Account
                      </button>
                    </div>
                  )}

                  <div>
                    <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                      {pendingInvite
                        ? 'Sign in to join'
                        : viewMode === 'reset'
                        ? 'Reset password via email'
                        : viewMode === 'signup'
                        ? 'Create your FrontierForge account'
                        : 'Sign in to PaySplitr'}
                    </h2>
                    {viewMode === 'reset' && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        Enter your linked phone number or email. We will send a reset link to your email address.
                      </p>
                    )}
                  </div>

                  {/* Continue with Google */}
                  {viewMode !== 'reset' && (
                    <>
                      <button
                        type="button"
                        onClick={handleGoogleClick}
                        disabled={signingIn}
                        className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 disabled:opacity-60 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <span>
                          {signingIn ? 'Connecting Google Account...' : 'Continue with Google'}
                        </span>
                        <ArrowRight className="w-4 h-4" />
                      </button>

                      <div className="flex items-center gap-3">
                        <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                        <span className="text-[11px] text-slate-400 dark:text-slate-500">
                          {viewMode === 'signup'
                            ? 'or register with email & password'
                            : 'or sign in with phone / email'}
                        </span>
                        <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                      </div>
                    </>
                  )}

                  {/* Phone Number / Email Identifier Switcher (Sign In & Reset modes) */}
                  {viewMode !== 'signup' && (
                    <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setIdentifierMode('phone');
                          clearBanners();
                        }}
                        className={`min-h-[36px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                          identifierMode === 'phone'
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>Phone Number</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIdentifierMode('email');
                          clearBanners();
                        }}
                        className={`min-h-[36px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                          identifierMode === 'email'
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>Email</span>
                      </button>
                    </div>
                  )}

                  {duplicateConflict && (
                    <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-900 space-y-2.5">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-red-700 dark:text-red-400 shrink-0 mt-0.5" />
                        <div className="text-xs text-red-900 dark:text-red-200 space-y-0.5">
                          <p className="font-semibold">
                            {duplicateConflict.reason === 'phone'
                              ? 'Phone number already in use'
                              : 'Email already registered'}
                          </p>
                          <p className="text-red-800/90 dark:text-red-300/90 leading-relaxed">
                            {duplicateConflict.message}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setIdentifierMode(duplicateConflict.reason === 'phone' ? 'phone' : 'email');
                            setViewMode('signin');
                            clearBanners();
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
                        >
                          Enter Password
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIdentifierMode(duplicateConflict.reason === 'phone' ? 'phone' : 'email');
                            setViewMode('reset');
                            clearBanners();
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-xs font-medium cursor-pointer"
                        >
                          Reset Password
                        </button>
                      </div>
                    </div>
                  )}

                  {googleOnlyHint && (
                    <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 space-y-2.5">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div className="text-xs text-amber-900 dark:text-amber-200 space-y-0.5">
                          <p className="font-semibold">
                            Account found ({googleOnlyHint.maskedEmail})
                          </p>
                          <p className="text-amber-800/90 dark:text-amber-300/90">
                            No password is set on this account yet, or the password did not match. Sign in with Google, or send a password link to your email.
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleGoogleClick}
                          disabled={signingIn}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
                        >
                          Continue with Google
                        </button>
                        <button
                          type="button"
                          disabled={submittingForm}
                          onClick={handleQuickResetFromHint}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-xs font-medium cursor-pointer"
                        >
                          Email Reset Link
                        </button>
                      </div>
                    </div>
                  )}

                  {localSuccess && (
                    <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-400 flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{localSuccess}</span>
                    </div>
                  )}

                  {displayError && (
                    <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                      {displayError}
                    </div>
                  )}

                  <form onSubmit={handleFormSubmit} className="space-y-3">
                    {viewMode === 'signup' && (
                      <div>
                        <label
                          htmlFor="auth-name"
                          className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                        >
                          Full Name
                        </label>
                        <input
                          id="auth-name"
                          type="text"
                          autoComplete="name"
                          required
                          maxLength={80}
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="e.g., Arif Khan"
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                        />
                      </div>
                    )}

                    {(viewMode === 'signup' || identifierMode === 'phone') && (
                      <div>
                        <label
                          htmlFor="auth-phone"
                          className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                        >
                          {viewMode === 'signup' ? 'Phone Number' : 'Linked Phone Number'}
                        </label>
                        <div className="flex items-center gap-2 min-w-0">
                          <select
                            aria-label="Country dial code"
                            value={dialCode}
                            onChange={(e) => setDialCode(e.target.value)}
                            className="min-h-[42px] w-[86px] shrink-0 px-2 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                          >
                            {COUNTRY_DIAL_OPTIONS.map((opt) => (
                              <option
                                key={`${opt.countryCode}-${opt.dialCode}`}
                                value={opt.dialCode}
                              >
                                {opt.countryCode} {opt.dialCode}
                              </option>
                            ))}
                          </select>
                          <input
                            id="auth-phone"
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel-national"
                            required
                            maxLength={18}
                            value={phoneLocal}
                            onChange={(e) => setPhoneLocal(e.target.value.replace(/[^\d\s-]/g, ''))}
                            placeholder="98765 43210"
                            className="min-w-0 flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                          />
                        </div>
                      </div>
                    )}

                    {(viewMode === 'signup' || identifierMode === 'email') && (
                      <div>
                        <label
                          htmlFor="auth-email"
                          className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                        >
                          Email Address
                        </label>
                        <input
                          id="auth-email"
                          type="email"
                          autoComplete="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@example.com"
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                        />
                      </div>
                    )}

                    {viewMode !== 'reset' && (
                      <div>
                        <label
                          htmlFor="auth-password"
                          className="text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1"
                        >
                          <Lock className="w-3 h-3" />
                          <span>Password</span>
                        </label>
                        <input
                          id="auth-password"
                          type="password"
                          autoComplete={viewMode === 'signup' ? 'new-password' : 'current-password'}
                          required
                          minLength={6}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={
                            viewMode === 'signup'
                              ? 'Create a password (min 6 chars)'
                              : 'Enter your password'
                          }
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                        />
                        {viewMode === 'signin' && (
                          <div className="mt-1.5 flex justify-end">
                            <button
                              type="button"
                              onClick={() => {
                                setViewMode('reset');
                                clearBanners();
                              }}
                              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                            >
                              Forgot password?
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submittingForm}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <span>
                        {submittingForm
                          ? 'Please wait...'
                          : viewMode === 'reset'
                          ? 'Send Reset Link via Email'
                          : viewMode === 'signup'
                          ? 'Create Account'
                          : identifierMode === 'phone'
                          ? 'Sign In with Phone Number'
                          : 'Sign In with Email'}
                      </span>
                    </button>

                    {viewMode === 'reset' && (
                      <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <button
                          type="button"
                          onClick={() => {
                            setViewMode('signin');
                            clearBanners();
                          }}
                          className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium cursor-pointer"
                        >
                          Back to Sign In
                        </button>
                        <span className="truncate">Support: {APP_SERVICE_EMAIL}</span>
                      </div>
                    )}
                  </form>
                </div>
              )}

              <div className="pt-5 mt-5 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Browser-native Progressive Web App — no app store installation required.
                </p>
                <PWAInstallButton />
              </div>
            </div>
            </div>
          </div>

          <footer className="w-full max-w-4xl pt-4 border-t border-slate-200/70 dark:border-slate-800/70 flex items-center justify-center">
            <StormLabsLogo className="h-5" />
          </footer>
        </div>
      </main>
    </div>
  );
};
