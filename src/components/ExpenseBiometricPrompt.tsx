import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Fingerprint, KeyRound, Settings, ShieldCheck, X } from 'lucide-react';
import {
  getBiometricMethodLabel,
  isBiometricAvailable,
  registerPasskey,
  verifyPasskey,
} from '../lib/biometric';
import { hashPin } from '../lib/crypto';
import { CurrencyCode } from '../types';
import { formatMoney } from '../lib/currency';

interface ExpenseBiometricPromptProps {
  open: boolean;
  mode?: 'create' | 'delete';
  uid: string;
  email: string;
  displayName: string;
  webauthnCredentialId?: string;
  pinHash?: string;
  expenseTitle: string;
  expenseAmount: number;
  expenseCurrency: CurrencyCode;
  onCredentialRegistered: (credId: string) => Promise<void>;
  onVerified: () => void;
  onCancel: () => void;
  onOpenSettings: () => void;
}

export const ExpenseBiometricPrompt: React.FC<ExpenseBiometricPromptProps> = ({
  open,
  mode = 'create',
  uid,
  email,
  displayName,
  webauthnCredentialId,
  pinHash,
  expenseTitle,
  expenseAmount,
  expenseCurrency,
  onCredentialRegistered,
  onVerified,
  onCancel,
  onOpenSettings,
}) => {
  const isDelete = mode === 'delete';
  const [busy, setBusy] = useState(false);
  const [bioSupported, setBioSupported] = useState(true);
  const [pinInput, setPinInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const autoTriggeredRef = useRef(false);

  const methodLabel = useMemo(() => getBiometricMethodLabel(), []);

  useEffect(() => {
    isBiometricAvailable().then(setBioSupported);
  }, []);

  const handleBiometricVerify = useCallback(async () => {
    setError(null);
    setBusy(true);
    try {
      if (webauthnCredentialId) {
        const ok = await verifyPasskey(webauthnCredentialId);
        if (ok) {
          onVerified();
          return;
        }
        setError('Biometric verification did not succeed. Please try again.');
      } else {
        const newCredId = await registerPasskey(uid, email, displayName);
        await onCredentialRegistered(newCredId);
        onVerified();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Biometric authentication cancelled.');
    } finally {
      setBusy(false);
    }
  }, [webauthnCredentialId, uid, email, displayName, onCredentialRegistered, onVerified]);

  useEffect(() => {
    if (!open) {
      autoTriggeredRef.current = false;
      setPinInput('');
      setError(null);
      return;
    }
    if (webauthnCredentialId && bioSupported && !autoTriggeredRef.current) {
      autoTriggeredRef.current = true;
      handleBiometricVerify();
    }
  }, [open, webauthnCredentialId, bioSupported, handleBiometricVerify]);

  const handlePinVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinHash) return;
    setError(null);
    setBusy(true);
    try {
      const computed = await hashPin(pinInput.trim(), uid);
      if (computed === pinHash) {
        onVerified();
      } else {
        setError('Incorrect PIN. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="expense-bio-title"
    >
      <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 sm:p-6 space-y-5 text-slate-900 dark:text-slate-100">
        <div className="flex items-start justify-between gap-3">
          <div
            className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${
              isDelete
                ? 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-900 text-red-600 dark:text-red-400'
                : 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-400'
            }`}
          >
            <ShieldCheck className="w-6 h-6" />
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Cancel biometric verification"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-1">
          <h2 id="expense-bio-title" className="font-display text-lg font-bold text-slate-900 dark:text-white">
            {isDelete ? 'Confirm expense deletion' : 'Confirm new expense'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isDelete
              ? `Authenticate with ${methodLabel} to permanently delete this entry.`
              : `Authenticate with ${methodLabel} to save this entry.`}
          </p>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
            {expenseTitle}
          </span>
          <span
            className={`font-mono text-sm font-bold shrink-0 ${
              isDelete
                ? 'text-red-600 dark:text-red-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {formatMoney(expenseAmount, expenseCurrency)}
          </span>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="space-y-3">
          <button
            type="button"
            disabled={busy}
            onClick={handleBiometricVerify}
            className={`w-full min-h-[46px] px-4 py-2.5 rounded-xl disabled:opacity-60 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer ${
              isDelete
                ? 'bg-red-600 hover:bg-red-700 text-white'
                : 'bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 text-white dark:text-slate-950'
            }`}
          >
            <Fingerprint className="w-5 h-5" />
            <span>
              {busy
                ? 'Verifying...'
                : webauthnCredentialId
                  ? isDelete
                    ? `Verify & Delete (${methodLabel})`
                    : `Verify with ${methodLabel}`
                  : `Set up & Verify (${methodLabel})`}
            </span>
          </button>

          {pinHash && (
            <form onSubmit={handlePinVerify} className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              <label htmlFor="expense-bio-pin" className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                Or verify with your 6-digit PIN
              </label>
              <div className="flex gap-2">
                <input
                  id="expense-bio-pin"
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••••"
                  className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm tracking-widest text-center focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                />
                <button
                  type="submit"
                  disabled={busy || pinInput.length < 4}
                  className="min-h-[42px] px-4 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Verify</span>
                </button>
              </div>
            </form>
          )}
        </div>

        <div className="pt-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              onCancel();
              onOpenSettings();
            }}
            className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Manage in Settings</span>
          </button>
        </div>
      </div>
    </div>
  );
};
