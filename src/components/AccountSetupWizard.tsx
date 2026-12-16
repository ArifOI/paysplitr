import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bell,
  BellRing,
  Camera,
  Check,
  CheckCircle2,
  Download,
  Fingerprint,
  Globe,
  KeyRound,
  Lock,
  MessageSquare,
  Phone,
  QrCode,
  Receipt,
  Share,
  Shuffle,
  Smartphone,
  User as UserIcon,
  UserPlus,
  WifiOff,
  Zap,
} from 'lucide-react';
import { CurrencyCode, PhoneRegistryEntry, UserProfile } from '../types';
import {
  COUNTRY_CURRENCY_OPTIONS,
  CURRENCY_LIST,
  detectDefaultCountryCode,
  getCurrencyForCountry,
} from '../lib/currency';
import {
  APP_SERVICE_EMAIL,
  COUNTRY_DIAL_OPTIONS,
  formatPhoneDisplay,
  normalizePhoneE164,
  splitE164Phone,
} from '../lib/phone';
import { generateCuteAvatarDataUrl } from '../lib/avatar';
import {
  EXPENSE_BIOMETRIC_DEFAULT_ENABLED,
  getBiometricMethodLabel,
  isBiometricAvailable,
  registerPasskey,
} from '../lib/biometric';
import { hashPin } from '../lib/crypto';
import {
  dispatchBrowserNotification,
  getPushNotificationStatus,
  PushNotificationStatus,
  requestPushPermission,
} from '../lib/notifications';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { CustomSelect } from './CustomSelect';
import { PhotoEditorModal } from './PhotoEditorModal';
import { UPI_ID_PATTERN, UpiQrCard } from './UpiQrCard';
import { BrandLogo } from './BrandLogo';

export interface OnboardingResult {
  displayName: string;
  phoneNumber: string;
  loginPassword?: string;
  photoUrl: string;
  country: string;
  defaultCurrency: CurrencyCode;
  upiId: string;
  expenseBiometricEnabled: boolean;
  notificationsEnabled: boolean;
  webauthnCredentialId?: string;
  pinHash?: string;
}

export interface PhoneAvailabilityResult {
  available: boolean;
  existingEntry?: PhoneRegistryEntry;
}

interface AccountSetupWizardProps {
  profile: UserProfile;
  initialPhoneNumber?: string;
  hasPasswordProvider?: boolean;
  onCheckPhoneAvailability: (e164Phone: string) => Promise<PhoneAvailabilityResult>;
  onSwitchToExistingPhoneAccount: (e164Phone: string, password: string) => Promise<void>;
  onSwitchToExistingGoogleAccount: () => Promise<void>;
  onSendPhonePasswordReset: (e164Phone: string) => Promise<string>;
  onComplete: (result: OnboardingResult) => Promise<void>;
}

export const AccountSetupWizard: React.FC<AccountSetupWizardProps> = ({
  profile,
  initialPhoneNumber,
  hasPasswordProvider = false,
  onCheckPhoneAvailability,
  onSwitchToExistingPhoneAccount,
  onSwitchToExistingGoogleAccount,
  onSendPhonePasswordReset,
  onComplete,
}) => {
  const detectedCountry = useMemo(
    () => profile.country || detectDefaultCountryCode(),
    [profile.country]
  );

  const initialPhone = useMemo(
    () => splitE164Phone(profile.phoneNumber || initialPhoneNumber, detectedCountry),
    [profile.phoneNumber, initialPhoneNumber, detectedCountry]
  );

  const [step, setStep] = useState<number>(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [name, setName] = useState(profile.displayName || '');
  const [dialCode, setDialCode] = useState<string>(initialPhone.dialCode);
  const [phoneLocal, setPhoneLocal] = useState<string>(initialPhone.nationalNumber);
  const [loginPassword, setLoginPassword] = useState('');
  const [checkingPhone, setCheckingPhone] = useState(false);

  // Duplicate phone conflict recovery state
  const [duplicateMatch, setDuplicateMatch] = useState<{
    phoneNumber: string;
    maskedEmail: string;
    authMethod: 'google' | 'password';
  } | null>(null);
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryMsg, setRecoveryMsg] = useState<string | null>(null);

  // By default, assign a smooth random Discord-style avatar if none is saved yet
  const [photoUrl, setPhotoUrl] = useState<string>(
    () => profile.photoUrl || generateCuteAvatarDataUrl(`${profile.uid}-${Date.now()}`)
  );
  const [countryCode, setCountryCode] = useState<string>(detectedCountry);
  const [defaultCurrency, setDefaultCurrency] = useState<CurrencyCode>(
    profile.country ? profile.defaultCurrency : getCurrencyForCountry(detectedCountry)
  );
  const [upiId, setUpiId] = useState(profile.upiId || '');

  // Biometric setup state: off by default during testing, on by default in final rollout
  const [expenseBiometricEnabled, setExpenseBiometricEnabled] = useState<boolean>(
    profile.expenseBiometricEnabled ?? EXPENSE_BIOMETRIC_DEFAULT_ENABLED
  );
  const [bioSupported, setBioSupported] = useState<boolean>(false);
  const [credentialId, setCredentialId] = useState<string>(profile.webauthnCredentialId || '');
  const [enrollingBio, setEnrollingBio] = useState(false);
  const [fallbackPin, setFallbackPin] = useState('');

  // PWA install & Push notification setup states
  const { isInstallable, isInstalled, isStandalone, isIOS, install: triggerPwaInstall } = usePWAInstall();
  const [installingPwa, setInstallingPwa] = useState(false);
  const [pwaFeedback, setPwaFeedback] = useState<string | null>(null);
  const [pushStatus, setPushStatus] = useState<PushNotificationStatus>(() =>
    getPushNotificationStatus()
  );
  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(
    () => Boolean(profile.notificationsEnabled) || getPushNotificationStatus() === 'granted'
  );
  const [requestingPush, setRequestingPush] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const methodLabel = useMemo(() => getBiometricMethodLabel(), []);

  useEffect(() => {
    isBiometricAvailable().then(setBioSupported);
  }, []);

  useEffect(() => {
    const syncPush = () => setPushStatus(getPushNotificationStatus());
    window.addEventListener('focus', syncPush);
    document.addEventListener('visibilitychange', syncPush);
    return () => {
      window.removeEventListener('focus', syncPush);
      document.removeEventListener('visibilitychange', syncPush);
    };
  }, []);

  // Lock background scroll while full-screen onboarding is active
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const countryOptions = useMemo(
    () =>
      COUNTRY_CURRENCY_OPTIONS.map((c) => ({
        value: c.code,
        label: c.name,
        sublabel: c.currency,
      })),
    []
  );

  const currencyOptions = useMemo(
    () =>
      CURRENCY_LIST.map((c) => ({
        value: c.code,
        label: `${c.code} (${c.symbol})`,
        sublabel: c.name,
      })),
    []
  );

  const handleCountryChange = (nextCountry: string) => {
    setCountryCode(nextCountry);
    setDefaultCurrency(getCurrencyForCountry(nextCountry));
  };

  const [pendingPhotoFile, setPendingPhotoFile] = useState<File | null>(null);

  const handleUploadPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file (PNG, JPG, or WebP).');
      return;
    }
    setError(null);
    setPendingPhotoFile(file);
  };

  const handleSaveEditedPhoto = (croppedDataUrl: string) => {
    setPhotoUrl(croppedDataUrl);
    setPendingPhotoFile(null);
    setError(null);
  };

  const handleShuffleAvatar = () => {
    const next = generateCuteAvatarDataUrl(`${profile.uid}-${Date.now()}-${Math.random()}`);
    setPhotoUrl(next);
    setError(null);
  };

  const handleEnrollBiometrics = async () => {
    setError(null);
    setEnrollingBio(true);
    try {
      const cred = await registerPasskey(profile.uid, profile.email, name.trim() || profile.displayName);
      setCredentialId(cred);
      setExpenseBiometricEnabled(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not set up biometric verification.');
    } finally {
      setEnrollingBio(false);
    }
  };

  const goToStep = (nextStep: number) => {
    setDirection(nextStep >= step ? 1 : -1);
    setStep(nextStep);
  };

  const handleNext = async () => {
    setError(null);
    if (step === 0) {
      const trimmed = name.trim();
      if (!trimmed || trimmed.length > 80) {
        setError('Please enter a name between 1 and 80 characters.');
        return;
      }
      const normalizedPhone = normalizePhoneE164(dialCode, phoneLocal);
      if (!normalizedPhone) {
        setError('Please enter a valid mobile number (8 to 15 digits with country code).');
        return;
      }

      if (loginPassword.length > 0 && loginPassword.length < 6) {
        setError('Login password must be at least 6 characters, or leave it blank.');
        return;
      }

      setCheckingPhone(true);
      setDuplicateMatch(null);
      setRecoveryMsg(null);
      try {
        const check = await onCheckPhoneAvailability(normalizedPhone);
        if (!check.available && check.existingEntry) {
          setDuplicateMatch({
            phoneNumber: normalizedPhone,
            maskedEmail: check.existingEntry.maskedEmail,
            authMethod: check.existingEntry.authMethod,
          });
          return;
        }
        goToStep(1);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not verify phone number availability.');
      } finally {
        setCheckingPhone(false);
      }
      return;
    }
    if (step === 1) {
      goToStep(2);
      return;
    }
    if (step === 2) {
      goToStep(3);
      return;
    }
    if (step === 3) {
      const cleanUpi = upiId.trim();
      if (cleanUpi && (!UPI_ID_PATTERN.test(cleanUpi) || cleanUpi.length > 100)) {
        setError('Enter a valid UPI ID (e.g., name@okaxis) or clear the field to skip.');
        return;
      }
      goToStep(4);
      return;
    }
    if (step === 4) {
      if (expenseBiometricEnabled && fallbackPin.length > 0 && fallbackPin.length < 4) {
        setError('Fallback PIN must be 4 to 6 digits, or leave empty.');
        return;
      }
      goToStep(5);
      return;
    }
    if (step === 5) {
      goToStep(6);
    }
  };

  const handleInstallPwaAction = async () => {
    setError(null);
    setPwaFeedback(null);
    if (isInstalled) return;
    if (isInstallable) {
      setInstallingPwa(true);
      try {
        const accepted = await triggerPwaInstall();
        if (accepted) {
          setPwaFeedback('PaySplitr has been added to your device!');
        } else {
          setPwaFeedback('Install prompt dismissed — you can also install anytime from your browser menu or Settings.');
        }
      } finally {
        setInstallingPwa(false);
      }
      return;
    }
    setPwaFeedback(
      isIOS
        ? 'Follow the quick Safari steps above to add PaySplitr to your Home Screen.'
        : 'Look for the Install icon in your browser address bar or menu to install PaySplitr.'
    );
  };

  const handleEnablePushInWizard = async () => {
    setError(null);
    setPushFeedback(null);
    setRequestingPush(true);
    try {
      const statusBefore = getPushNotificationStatus();
      const perm = await requestPushPermission();
      const nextStatus = getPushNotificationStatus();
      setPushStatus(nextStatus);
      if (perm === 'granted') {
        setNotificationsEnabled(true);
        await dispatchBrowserNotification(
          'PaySplitr Alerts Enabled',
          'You will now get instant notifications for new expenses, friends joining, and chat texts.',
          { tag: 'paysplitr-onboarding-push' }
        );
        setPushFeedback('Push notifications are active on this device.');
      } else if (statusBefore === 'ios-needs-install') {
        setNotificationsEnabled(true);
        setPushFeedback(
          'In-app alerts are on. Open PaySplitr from your Home Screen icon to unlock iOS lock-screen banners.'
        );
      } else {
        setNotificationsEnabled(false);
        setPushFeedback(
          'Notification permission was not granted. You can allow PaySplitr notifications in your device or browser settings anytime.'
        );
      }
    } finally {
      setRequestingPush(false);
    }
  };

  const handleRecoverySignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!duplicateMatch) return;
    setError(null);
    setRecoveryMsg(null);
    if (recoveryPassword.length < 6) {
      setError('Please enter your account password (at least 6 characters).');
      return;
    }
    setRecoveryBusy(true);
    try {
      await onSwitchToExistingPhoneAccount(duplicateMatch.phoneNumber, recoveryPassword);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in to existing account.');
    } finally {
      setRecoveryBusy(false);
    }
  };

  const handleRecoveryEmailReset = async () => {
    if (!duplicateMatch) return;
    setError(null);
    setRecoveryMsg(null);
    setRecoveryBusy(true);
    try {
      const masked = await onSendPhonePasswordReset(duplicateMatch.phoneNumber);
      setRecoveryMsg(
        `Password reset email sent to ${masked || duplicateMatch.maskedEmail}. Check your inbox and spam folder.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send password reset email.');
    } finally {
      setRecoveryBusy(false);
    }
  };

  const finishSetup = async (skipNotificationsOverride = false) => {
    setError(null);
    const trimmedName = name.trim();
    if (!trimmedName || trimmedName.length > 80) {
      goToStep(0);
      setError('Please enter a valid name.');
      return;
    }
    const normalizedPhone = normalizePhoneE164(dialCode, phoneLocal);
    if (!normalizedPhone) {
      goToStep(0);
      setError('Please enter a valid mobile number.');
      return;
    }
    const cleanUpi = upiId.trim();
    if (cleanUpi && (!UPI_ID_PATTERN.test(cleanUpi) || cleanUpi.length > 100)) {
      goToStep(3);
      setError('Enter a valid UPI ID (e.g., name@okaxis) or clear the field.');
      return;
    }

    if (expenseBiometricEnabled && fallbackPin.length > 0 && fallbackPin.length < 4) {
      goToStep(4);
      setError('Fallback PIN must be 4 to 6 digits, or leave empty.');
      return;
    }

    const finalNotificationsEnabled = skipNotificationsOverride ? false : notificationsEnabled;

    setSaving(true);
    try {
      const computedPinHash =
        fallbackPin.length >= 4 ? await hashPin(fallbackPin, profile.uid) : profile.pinHash;

      await onComplete({
        displayName: trimmedName,
        phoneNumber: normalizedPhone,
        ...(loginPassword.length >= 6 ? { loginPassword } : {}),
        photoUrl: photoUrl || generateCuteAvatarDataUrl(profile.uid),
        country: countryCode,
        defaultCurrency,
        upiId: cleanUpi,
        expenseBiometricEnabled,
        notificationsEnabled: finalNotificationsEnabled,
        ...(credentialId ? { webauthnCredentialId: credentialId } : {}),
        ...(computedPinHash ? { pinHash: computedPinHash } : {}),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your setup. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const stepsMeta = [
    { label: 'Account', Icon: UserIcon },
    { label: 'Avatar', Icon: Camera },
    { label: 'Currency', Icon: Globe },
    { label: 'UPI ID', Icon: QrCode },
    { label: 'Biometrics', Icon: Fingerprint },
    { label: 'Install', Icon: Smartphone },
    { label: 'Alerts', Icon: Bell },
  ];

  const lastStepIndex = stepsMeta.length - 1;
  const hasValidUpi = UPI_ID_PATTERN.test(upiId.trim());
  const isPushGranted = pushStatus === 'granted' && notificationsEnabled;

  return (
    <div
      className="fixed inset-0 z-50 h-dvh w-screen bg-slate-50 dark:bg-[#090D16] text-slate-900 dark:text-slate-100 flex flex-col overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-wizard-title"
    >
      {/* Full-Width Top Progress Header */}
      <header className="w-full pt-safe border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shrink-0">
        <div className="max-w-xl mx-auto px-5 sm:px-8 pt-5 pb-4 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <BrandLogo className="h-6 sm:h-7" />
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              Step {step + 1} of {stepsMeta.length} · {stepsMeta[step]?.label}
            </span>
          </div>

          <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {stepsMeta.map(({ label, Icon }, idx) => {
              const completed = idx < step;
              const current = idx === step;
              return (
                <div key={label} className="space-y-1.5 min-w-0">
                  <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <motion.div
                      initial={false}
                      animate={{ width: completed || current ? '100%' : '0%' }}
                      transition={{ type: 'spring', stiffness: 260, damping: 28 }}
                      className="h-full rounded-full bg-emerald-700 dark:bg-emerald-400"
                    />
                  </div>
                  <div
                    className={`flex items-center justify-center sm:justify-start gap-1 text-[10px] sm:text-[11px] font-medium transition-colors duration-300 ${
                      current
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : completed
                          ? 'text-slate-700 dark:text-slate-300'
                          : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {completed ? <Check className="w-3 h-3 shrink-0" /> : <Icon className="w-3 h-3 shrink-0" />}
                    <span className="hidden sm:inline truncate">{label}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Centered Full-Screen Content */}
      <div className="flex-1 min-h-0 flex flex-col justify-center overflow-y-auto seamless-scroll">
        <div className="w-full max-w-xl mx-auto px-5 sm:px-8 py-6">
          {error && (
            <div className="mb-5 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <AnimatePresence mode="wait" initial={false}>
            {step === 0 && (
              <motion.div
                key="step-name"
                initial={{ opacity: 0, x: direction * 28, scale: 0.985 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: direction * -24, scale: 0.985 }}
                transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-5"
              >
                <div className="space-y-2">
                  <h2 id="setup-wizard-title" className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                    Welcome! Let&apos;s set up your account
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                    Your name appears on shared ledgers, and your phone number links uniquely to{' '}
                    <span className="font-medium text-slate-700 dark:text-slate-300">{profile.email}</span>{' '}
                    to prevent duplicate accounts.
                  </p>
                </div>

                <div className="space-y-4">
                  <div>
                    <label htmlFor="wizard-name" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                      Name
                    </label>
                    <input
                      id="wizard-name"
                      type="text"
                      maxLength={80}
                      autoFocus
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g., Arif Khan"
                      className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 text-base focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                    />
                  </div>

                  <div>
                    <label htmlFor="wizard-phone" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5 flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                      <span>Phone Number</span>
                    </label>
                    <div className="flex items-center gap-2 min-w-0">
                      <select
                        aria-label="Country dial code"
                        value={dialCode}
                        onChange={(e) => {
                          setDialCode(e.target.value);
                          setDuplicateMatch(null);
                        }}
                        className="min-h-[48px] w-[94px] shrink-0 px-2.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                      >
                        {COUNTRY_DIAL_OPTIONS.map((opt) => (
                          <option key={`${opt.countryCode}-${opt.dialCode}`} value={opt.dialCode}>
                            {opt.countryCode} {opt.dialCode}
                          </option>
                        ))}
                      </select>
                      <input
                        id="wizard-phone"
                        type="tel"
                        inputMode="tel"
                        maxLength={18}
                        value={phoneLocal}
                        onChange={(e) => {
                          setPhoneLocal(e.target.value.replace(/[^\d\s-]/g, ''));
                          setDuplicateMatch(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleNext();
                          }
                        }}
                        placeholder="98765 43210"
                        className="min-w-0 flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-mono text-base focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                      />
                    </div>
                  </div>
                  {!hasPasswordProvider && (
                    <div>
                      <label
                        htmlFor="wizard-login-password"
                        className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5 flex items-center gap-1.5"
                      >
                        <Lock className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                        <span>Login Password (Optional)</span>
                      </label>
                      <input
                        id="wizard-login-password"
                        type="password"
                        autoComplete="new-password"
                        minLength={6}
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="Set a password to sign in with your phone number"
                        className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                      />
                    </div>
                  )}
                </div>

                {/* Duplicate Account Match Recovery Card */}
                {duplicateMatch && (
                  <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-900 space-y-3.5">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                      <div className="space-y-1 min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">
                          Account already exists for this phone number
                        </p>
                        <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                          <span className="font-mono font-medium">
                            {formatPhoneDisplay(duplicateMatch.phoneNumber)}
                          </span>{' '}
                          is already linked to{' '}
                          <span className="font-mono font-medium">{duplicateMatch.maskedEmail}</span>.
                          Enter your password to sign in or reset your password via email.
                        </p>
                      </div>
                    </div>

                    {recoveryMsg && (
                      <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-400 flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{recoveryMsg}</span>
                      </div>
                    )}

                    <form onSubmit={handleRecoverySignIn} className="space-y-2.5">
                      <div>
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={recoveryPassword}
                          onChange={(e) => setRecoveryPassword(e.target.value)}
                          placeholder="Enter existing account password"
                          className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                        />
                        <div className="mt-1.5 flex justify-end">
                          <button
                            type="button"
                            disabled={recoveryBusy}
                            onClick={handleRecoveryEmailReset}
                            className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer disabled:opacity-60"
                          >
                            Forgot password? Send email reset link
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <button
                          type="submit"
                          disabled={recoveryBusy}
                          className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 disabled:opacity-60 text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>{recoveryBusy ? 'Please wait...' : 'Sign In to Existing Account'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={recoveryBusy}
                          onClick={async () => {
                            setRecoveryBusy(true);
                            setError(null);
                            try {
                              await onSwitchToExistingGoogleAccount();
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'Google sign-in failed.');
                            } finally {
                              setRecoveryBusy(false);
                            }
                          }}
                          className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                        >
                          Switch Google Account
                        </button>
                      </div>
                    </form>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-amber-200/70 dark:border-amber-900/60 text-[11px] text-slate-500 dark:text-slate-400">
                      <button
                        type="button"
                        onClick={() => {
                          setDuplicateMatch(null);
                          setRecoveryMsg(null);
                          setError(null);
                        }}
                        className="font-medium text-slate-700 dark:text-slate-300 hover:underline cursor-pointer"
                      >
                        Edit phone number
                      </button>
                      <span>Need help? {APP_SERVICE_EMAIL}</span>
                    </div>
                  </div>
                )}
              </motion.div>
            )}

            {step === 1 && (
              <motion.div
                key="step-photo"
                initial={{ opacity: 0, x: direction * 28, scale: 0.985 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: direction * -24, scale: 0.985 }}
                transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-6"
              >
                <div className="space-y-2 text-center sm:text-left">
                  <h2 id="setup-wizard-title" className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                    Choose your avatar
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                    Keep this random avatar, shuffle for another look, or upload your own photo.
                  </p>
                </div>

                <div className="flex flex-col items-center gap-6 py-4">
                  <motion.img
                    key={photoUrl}
                    initial={{ scale: 0.92, opacity: 0.7 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                    src={photoUrl}
                    alt="Profile avatar preview"
                    referrerPolicy="no-referrer"
                    className="w-32 h-32 sm:w-36 sm:h-36 rounded-full object-cover border-4 border-emerald-700/20 dark:border-emerald-400/25 shadow-md"
                  />

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleUploadPhoto}
                    className="hidden"
                  />

                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <Camera className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      <span>Upload Photo</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleShuffleAvatar}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <Shuffle className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      <span>Shuffle Avatar</span>
                    </button>
                  </div>
                </div>
                <PhotoEditorModal
                  file={pendingPhotoFile}
                  onCancel={() => setPendingPhotoFile(null)}
                  onSave={handleSaveEditedPhoto}
                />
              </motion.div>
            )}

            {step === 2 && (
              <motion.div
                key="step-country"
                initial={{ opacity: 0, x: direction * 28, scale: 0.985 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: direction * -24, scale: 0.985 }}
                transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-6"
              >
                <div className="space-y-2">
                  <h2 id="setup-wizard-title" className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                    Choose country to set your primary currency
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                    Used for live travel conversions
                  </p>
                </div>

                <div className="space-y-4">
                  <div>
                    <label htmlFor="wizard-country" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                      Country
                    </label>
                    <CustomSelect
                      id="wizard-country"
                      value={countryCode}
                      onChange={handleCountryChange}
                      options={countryOptions}
                    />
                  </div>

                  <div>
                    <label htmlFor="wizard-currency" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                      Primary Currency
                    </label>
                    <CustomSelect
                      id="wizard-currency"
                      value={defaultCurrency}
                      onChange={(v) => setDefaultCurrency(v as CurrencyCode)}
                      options={currencyOptions}
                      mono
                    />
                  </div>
                </div>
              </motion.div>
            )}

            {step === 3 && (
              <motion.div
                key="step-upi"
                initial={{ opacity: 0, x: direction * 28, scale: 0.985 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: direction * -24, scale: 0.985 }}
                transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-5"
              >
                <div className="space-y-1.5">
                  <h2 id="setup-wizard-title" className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                    Add your UPI ID
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                    Generate a scannable payment QR code so friends can settle directly.
                  </p>
                </div>

                <div>
                  <label htmlFor="wizard-upi" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    UPI ID (optional)
                  </label>
                  <input
                    id="wizard-upi"
                    type="text"
                    maxLength={100}
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="yourname@okaxis or 9876543210@ybl"
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                  />
                </div>

                {hasValidUpi && (
                  <UpiQrCard
                    upiId={upiId}
                    payeeName={name.trim() || profile.displayName}
                    size="inline"
                  />
                )}
              </motion.div>
            )}

            {step === 4 && (
              <motion.div
                key="step-biometrics"
                initial={{ opacity: 0, x: direction * 28, scale: 0.985 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: direction * -24, scale: 0.985 }}
                transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-5"
              >
                <div className="space-y-1.5">
                  <h2 id="setup-wizard-title" className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                    Biometric expense verification
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                    Require Face ID, Fingerprint, or Windows Hello whenever you log a new expense. You can disable this anytime in Settings.
                  </p>
                </div>

                {/* Toggle Switch Card */}
                <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 flex items-center justify-center text-emerald-700 dark:text-emerald-400 shrink-0">
                      <Fingerprint className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        Verify new expenses
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {EXPENSE_BIOMETRIC_DEFAULT_ENABLED
                          ? `Enabled by default · Uses ${methodLabel}`
                          : `Off by default during testing · Toggle on to use ${methodLabel}`}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={expenseBiometricEnabled}
                    aria-label="Require biometric authentication for new expenses"
                    onClick={() => setExpenseBiometricEnabled((v) => !v)}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      expenseBiometricEnabled
                        ? 'bg-emerald-700 dark:bg-emerald-400'
                        : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white dark:bg-slate-950 shadow-xs transition-transform ${
                        expenseBiometricEnabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {/* Enrollment & Fallback PIN Controls when enabled */}
                {expenseBiometricEnabled && (
                  <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white">
                          Device Biometrics ({methodLabel})
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {credentialId
                            ? 'Biometric passkey registered and ready.'
                            : bioSupported
                              ? 'Hardware authenticator detected on this device.'
                              : 'Platform biometrics unavailable here; set a fallback PIN below or enroll on a supported device.'}
                        </p>
                      </div>

                      {credentialId ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Ready</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={enrollingBio}
                          onClick={handleEnrollBiometrics}
                          className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 text-slate-900 dark:text-slate-100 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Fingerprint className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                          <span>{enrollingBio ? 'Setting up...' : `Set up ${methodLabel}`}</span>
                        </button>
                      )}
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                      <label htmlFor="wizard-bio-pin" className="block text-xs font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                        <span>
                          {profile.pinHash
                            ? 'Update 6-digit fallback PIN (optional)'
                            : 'Optional 6-digit fallback PIN (if biometrics unavailable)'}
                        </span>
                      </label>
                      <input
                        id="wizard-bio-pin"
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        value={fallbackPin}
                        onChange={(e) => setFallbackPin(e.target.value.replace(/\D/g, ''))}
                        placeholder={profile.pinHash ? 'PIN already configured' : '4–6 digits'}
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                      />
                    </div>
                  </div>
                )}
              </motion.div>
            )}

            {step === 5 && (
              <motion.div
                key="step-pwa"
                initial={{ opacity: 0, x: direction * 28, scale: 0.985 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: direction * -24, scale: 0.985 }}
                transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-5"
              >
                {isInstalled ? (
                  <>
                    <div className="space-y-2 text-center sm:text-left">
                      <div className="w-14 h-14 mx-auto sm:mx-0 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 flex items-center justify-center text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-7 h-7" />
                      </div>
                      <h2
                        id="setup-wizard-title"
                        className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white pt-1"
                      >
                        App installed as PWA
                      </h2>
                      <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                        {isStandalone
                          ? 'You are already running PaySplitr in full standalone app mode — enjoy faster launches, offline trip tracking, and native push alert support.'
                          : 'PaySplitr is installed on your device. Launch it directly from your Home Screen for the full-screen native experience.'}
                      </p>
                    </div>

                    <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900/70 space-y-3">
                      <div className="flex items-center gap-2.5 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Standalone PWA experience active</span>
                      </div>
                      <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                        <li className="flex items-center gap-2">
                          <Zap className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                          <span>Instant one-tap launch with zero browser chrome</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <WifiOff className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                          <span>Offline-first caching ready for flights and road trips</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <BellRing className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                          <span>Ready to enable live push notifications in the next step</span>
                        </li>
                      </ul>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="space-y-2">
                      <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 flex items-center justify-center text-emerald-700 dark:text-emerald-400">
                        <Smartphone className="w-6 h-6" />
                      </div>
                      <h2
                        id="setup-wizard-title"
                        className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white pt-1"
                      >
                        Install PaySplitr for the best experience
                      </h2>
                      <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                        Add PaySplitr to your Home Screen in seconds — no app store download, tiny footprint, and built to feel like a native app.
                      </p>
                    </div>

                    <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3.5">
                      <div className="flex items-start gap-3">
                        <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                          <Zap className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-white">
                            Full-Screen, Distraction-Free App
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Opens straight into your trips and friends without browser toolbars.
                          </p>
                        </div>
                      </div>

                      <div className="flex items-start gap-3">
                        <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                          <WifiOff className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-white">
                            Log Expenses Offline Anywhere
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Split bills on flights, beaches, or mountain roads — everything syncs automatically once you&apos;re back online.
                          </p>
                        </div>
                      </div>

                      <div className="flex items-start gap-3">
                        <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                          <BellRing className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-white">
                            Unlock Native Push Alerts
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Get instant alerts for new expenses, friends joining, and chat texts (especially on iPhone/iOS).
                          </p>
                        </div>
                      </div>
                    </div>

                    {isInstallable ? (
                      <button
                        type="button"
                        disabled={installingPwa}
                        onClick={handleInstallPwaAction}
                        className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 disabled:opacity-60 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                        <span>{installingPwa ? 'Opening Install Prompt...' : 'Install PaySplitr App'}</span>
                      </button>
                    ) : isIOS ? (
                      <div className="p-4 rounded-2xl bg-slate-100/80 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 space-y-2.5">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <Share className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                          <span>How to install on iPhone / iPad (takes 5 seconds)</span>
                        </p>
                        <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 list-decimal list-inside">
                          <li>
                            Tap the <strong>Share</strong> icon in Safari&apos;s bottom bar.
                          </li>
                          <li>
                            Scroll down and tap <strong>Add to Home Screen</strong>.
                          </li>
                          <li>
                            Tap <strong>Add</strong>, then open PaySplitr from your Home Screen.
                          </li>
                        </ol>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <button
                          type="button"
                          onClick={handleInstallPwaAction}
                          className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                        >
                          <Download className="w-4 h-4" />
                          <span>Install as PWA</span>
                        </button>
                      </div>
                    )}

                    {pwaFeedback && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 px-1">{pwaFeedback}</p>
                    )}
                  </>
                )}
              </motion.div>
            )}

            {step === 6 && (
              <motion.div
                key="step-notifications"
                initial={{ opacity: 0, x: direction * 28, scale: 0.985 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: direction * -24, scale: 0.985 }}
                transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-5"
              >
                <div className="space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 flex items-center justify-center text-emerald-700 dark:text-emerald-400">
                    <BellRing className="w-6 h-6" />
                  </div>
                  <h2
                    id="setup-wizard-title"
                    className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white pt-1"
                  >
                    Enable push notifications
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                    Stay updated automatically across all your trips, households, and friends — you can pause alerts anytime in Settings.
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-start gap-3">
                    <Receipt className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">
                        New Shared Expenses
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Know right away when a friend logs a bill or updates your balance.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <UserPlus className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">
                        Friends &amp; Members Joining
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Get notified when someone scans your QR or joins your trip group.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <MessageSquare className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">
                        Chat Texts &amp; Payment Nudges
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Receive real-time chat messages and friendly settlement reminders.
                      </p>
                    </div>
                  </div>
                </div>

                {isPushGranted ? (
                  <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 flex items-center gap-3 text-emerald-800 dark:text-emerald-300">
                    <CheckCircle2 className="w-5 h-5 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">Push notifications enabled</p>
                      <p className="text-xs text-emerald-700/90 dark:text-emerald-400/90">
                        You&apos;re all set to receive real-time alerts on this device.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      disabled={requestingPush}
                      onClick={handleEnablePushInWizard}
                      className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 disabled:opacity-60 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <BellRing className="w-4 h-4" />
                      <span>
                        {requestingPush
                          ? 'Requesting Permission...'
                          : pushStatus === 'ios-needs-install'
                            ? 'Enable In-App Alerts'
                            : 'Enable Push Notifications'}
                      </span>
                    </button>
                    {pushStatus === 'ios-needs-install' && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 px-1">
                        Tip: On iPhone, lock-screen push notifications activate once you open PaySplitr from your Home Screen PWA icon.
                      </p>
                    )}
                  </div>
                )}

                {pushFeedback && (
                  <p className="text-xs text-slate-600 dark:text-slate-400 px-1">{pushFeedback}</p>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Pinned Full-Width Footer Controls */}
      <footer className="w-full border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 pb-safe shrink-0">
        <div className="max-w-xl mx-auto px-5 sm:px-8 py-4 flex items-center justify-between gap-3">
          {step > 0 ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setError(null);
                goToStep(Math.max(0, step - 1));
              }}
              className="min-h-[44px] px-2 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white text-sm font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
          ) : (
            <div />
          )}

          {step < lastStepIndex ? (
            <div className="flex items-center gap-4">
              {step === 3 && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    goToStep(4);
                  }}
                  className="min-h-[44px] px-2 text-sm font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                >
                  Skip
                </button>
              )}
              {step === 4 && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setExpenseBiometricEnabled(false);
                    goToStep(5);
                  }}
                  className="min-h-[44px] px-2 text-sm font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                >
                  Skip
                </button>
              )}
              {step === 5 && !isInstalled && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    goToStep(6);
                  }}
                  className="min-h-[44px] px-2 text-sm font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                >
                  Skip
                </button>
              )}
              <button
                type="button"
                disabled={checkingPhone || Boolean(duplicateMatch)}
                onClick={handleNext}
                className="min-h-[44px] px-2 bg-transparent border-0 disabled:opacity-45 text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300 text-sm font-semibold flex items-center gap-1.5 transition-colors cursor-pointer group"
              >
                <span>{checkingPhone ? 'Checking...' : 'Continue'}</span>
                <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-4">
              {!isPushGranted && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => finishSetup(true)}
                  className="min-h-[44px] px-2 text-sm font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                >
                  Skip
                </button>
              )}
              <button
                type="button"
                disabled={saving}
                onClick={() => finishSetup(false)}
                className="min-h-[44px] px-5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 disabled:opacity-60 text-white dark:text-slate-950 text-sm font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>{saving ? 'Saving...' : 'Finish'}</span>
              </button>
            </div>
          )}
        </div>
      </footer>
    </div>
  );
};
