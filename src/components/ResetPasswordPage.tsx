import React, { useEffect, useState } from 'react';
import { confirmPasswordReset, verifyPasswordResetCode } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { APP_SERVICE_EMAIL } from '../lib/phone';
import { BrandLogo } from './BrandLogo';
import { PWAInstallButton } from './PWAInstallButton';

interface ResetPasswordPageProps {
  oobCode: string;
  isSignedIn: boolean;
  onDone: (completedEmail?: string) => void;
}

type ResetStage = 'verifying' | 'ready' | 'success' | 'invalid';

export const ResetPasswordPage: React.FC<ResetPasswordPageProps> = ({
  oobCode,
  isSignedIn,
  onDone,
}) => {
  const [stage, setStage] = useState<ResetStage>('verifying');
  const [accountEmail, setAccountEmail] = useState<string>('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setStage('verifying');
    setErrorMsg(null);

    verifyPasswordResetCode(auth, oobCode)
      .then((email) => {
        if (!active) return;
        setAccountEmail(email);
        setStage('ready');
      })
      .catch((err) => {
        if (!active) return;
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code || '')
            : '';
        if (code === 'auth/expired-action-code') {
          setErrorMsg(
            'This password reset link has expired. Request a fresh link from the Sign In page.'
          );
        } else {
          setErrorMsg(
            'This password reset link is invalid or has already been used. Request a new link from PaySplitr.'
          );
        }
        setStage('invalid');
      });

    return () => {
      active = false;
    };
  }, [oobCode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (newPassword.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Passwords do not match. Please re-enter the same password.');
      return;
    }

    setSubmitting(true);
    try {
      await confirmPasswordReset(auth, oobCode, newPassword);
      setStage('success');
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/expired-action-code' || code === 'auth/invalid-action-code') {
        setErrorMsg(
          'This reset link has expired or was already used. Please request a fresh password reset email.'
        );
        setStage('invalid');
      } else if (code === 'auth/weak-password') {
        setErrorMsg('Please choose a stronger password (at least 6 characters).');
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Unable to update your password right now.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="h-dvh overflow-hidden flex flex-col bg-slate-50 dark:bg-[#090D16] text-slate-900 dark:text-slate-100">
      <header className="shrink-0 w-full pt-safe border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <BrandLogo className="h-7 shrink-0" />
          <button
            type="button"
            onClick={() => onDone()}
            className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{isSignedIn ? 'Back to App' : 'Back to Sign In'}</span>
          </button>
        </div>
      </header>

      <main className="flex-1 min-h-0 seamless-scroll px-4 py-8 sm:py-12">
        <div className="min-h-full w-full flex items-center justify-center">
          <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
              <div className="space-y-3">
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  Account Recovery
                </p>
                <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Securely update your PaySplitr password.
                </h1>
                <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
                  Your groups, balances, and encrypted trip history stay safely linked to your
                  account while you set a fresh password.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <ShieldCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400 mb-2" />
                  <h2 className="text-sm font-semibold">Protected Account</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Single-use reset verification link bound to your account email.
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <Globe className="w-5 h-5 text-emerald-700 dark:text-emerald-400 mb-2" />
                  <h2 className="text-sm font-semibold">INR &amp; Multi-Currency</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    All your shared trips and household ledgers remain intact.
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <WifiOff className="w-5 h-5 text-emerald-700 dark:text-emerald-400 mb-2" />
                  <h2 className="text-sm font-semibold">Offline Traveler Sync</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Sign back in on any device to resume seamless expense syncing.
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 flex flex-col justify-between p-5 sm:p-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              {stage === 'verifying' && (
                <div className="py-10 flex flex-col items-center justify-center text-center space-y-3">
                  <div className="w-9 h-9 rounded-full border-2 border-emerald-700 dark:border-emerald-400 border-t-transparent animate-spin" />
                  <div>
                    <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                      Verifying reset link...
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Checking your PaySplitr password reset link.
                    </p>
                  </div>
                </div>
              )}

              {stage === 'invalid' && (
                <div className="space-y-4">
                  <div className="w-11 h-11 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 flex items-center justify-center text-red-600 dark:text-red-400">
                    <AlertCircle className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                      Reset link unavailable
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                      {errorMsg ||
                        'This password reset link is invalid or has expired. Please request a fresh reset email.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDone()}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>{isSignedIn ? 'Return to PaySplitr' : 'Back to Sign In'}</span>
                  </button>
                </div>
              )}

              {stage === 'success' && (
                <div className="space-y-4">
                  <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 flex items-center justify-center text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                      Password updated
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                      Your PaySplitr password for{' '}
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {accountEmail}
                      </span>{' '}
                      has been updated. You can now sign in with your new password.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDone(accountEmail)}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>{isSignedIn ? 'Continue to PaySplitr' : 'Sign In with New Password'}</span>
                  </button>
                </div>
              )}

              {stage === 'ready' && (
                <div className="space-y-4">
                  <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 flex items-center justify-center text-emerald-700 dark:text-emerald-400">
                    <KeyRound className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                      Set a new password
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                      Enter a new password for{' '}
                      <span className="font-medium text-slate-800 dark:text-slate-200 break-all">
                        {accountEmail}
                      </span>
                      .
                    </p>
                  </div>

                  {errorMsg && (
                    <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                      {errorMsg}
                    </div>
                  )}

                  <form onSubmit={handleSubmit} className="space-y-3">
                    <div>
                      <label
                        htmlFor="reset-new-password"
                        className="text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1"
                      >
                        <Lock className="w-3 h-3" />
                        <span>New Password</span>
                      </label>
                      <div className="relative">
                        <input
                          id="reset-new-password"
                          type={showNewPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          minLength={6}
                          maxLength={128}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="At least 6 characters"
                          className="w-full min-h-[42px] pl-3 pr-10 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPassword((v) => !v)}
                          aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        >
                          {showNewPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="reset-confirm-password"
                        className="text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1"
                      >
                        <Lock className="w-3 h-3" />
                        <span>Confirm New Password</span>
                      </label>
                      <div className="relative">
                        <input
                          id="reset-confirm-password"
                          type={showConfirmPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          minLength={6}
                          maxLength={128}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter your new password"
                          className="w-full min-h-[42px] pl-3 pr-10 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword((v) => !v)}
                          aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        >
                          {showConfirmPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 disabled:opacity-60 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <span>{submitting ? 'Updating Password...' : 'Update Password'}</span>
                    </button>

                    <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <button
                        type="button"
                        onClick={() => onDone()}
                        className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium cursor-pointer"
                      >
                        Cancel
                      </button>
                      <span className="truncate">Support: {APP_SERVICE_EMAIL}</span>
                    </div>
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
      </main>
    </div>
  );
};
