import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  Fingerprint,
  Globe,
  KeyRound,
  Lock,
  Mail,
  Monitor,
  Moon,
  Phone,
  QrCode,
  Shuffle,
  Sparkles,
  Sun,
  Upload,
  User as UserIcon,
} from 'lucide-react';
import { CurrencyCode, ThemePreference, UserProfile } from '../types';
import {
  COUNTRY_CURRENCY_OPTIONS,
  CURRENCY_LIST,
  detectDefaultCountryCode,
  getCurrencyForCountry,
} from '../lib/currency';
import {
  COUNTRY_DIAL_OPTIONS,
  normalizePhoneE164,
  splitE164Phone,
} from '../lib/phone';
import { generateCuteAvatarDataUrl } from '../lib/avatar';
import {
  getBiometricMethodLabel,
  isBiometricAvailable,
  registerPasskey,
} from '../lib/biometric';
import { hashPin } from '../lib/crypto';
import {
  dispatchBrowserNotification,
  getPushNotificationStatus,
  requestPushPermission,
} from '../lib/notifications';
import { PWAInstallButton } from './PWAInstallButton';
import { CustomSelect } from './CustomSelect';
import { PhotoEditorModal } from './PhotoEditorModal';
import { UPI_ID_PATTERN, UpiQrCard } from './UpiQrCard';
import type { PhoneAvailabilityResult } from './AccountSetupWizard';

interface SecurityVaultViewProps {
  profile: UserProfile;
  googlePhotoUrl?: string | null;
  hasPasswordProvider?: boolean;
  theme: ThemePreference;
  onThemeChange: (t: ThemePreference) => void;
  onUpdateProfile: (patch: Partial<UserProfile>) => Promise<void>;
  onProfileNameSaved?: (newName: string) => Promise<void>;
  onProfileUpiSaved?: (newUpiId: string) => Promise<void>;
  onSavePhoneNumber?: (e164Phone: string) => Promise<void>;
  onCheckPhoneAvailability?: (e164Phone: string) => Promise<PhoneAvailabilityResult>;
  onRequestPhoneChangeOtp?: (newE164Phone: string) => Promise<boolean>;
  onVerifyAndSavePhoneChange?: (newE164Phone: string, otp: string) => Promise<void>;
  onSetLoginPassword?: (password: string) => Promise<void>;
  onSendSelfPasswordReset?: () => Promise<void>;
  onOpenFullScreenQr?: () => void;
  onRepeatWelcome?: () => void;
  onReplayTutorial?: () => void;
}

export const SecurityVaultView: React.FC<SecurityVaultViewProps> = ({
  profile,
  googlePhotoUrl,
  hasPasswordProvider = false,
  theme,
  onThemeChange,
  onUpdateProfile,
  onProfileNameSaved,
  onProfileUpiSaved,
  onSavePhoneNumber,
  onCheckPhoneAvailability,
  onRequestPhoneChangeOtp,
  onVerifyAndSavePhoneChange,
  onSetLoginPassword,
  onSendSelfPasswordReset,
  onOpenFullScreenQr,
  onRepeatWelcome,
  onReplayTutorial,
}) => {
  const initialPhoneParts = splitE164Phone(profile.phoneNumber, profile.country);
  const [bioSupported, setBioSupported] = useState(false);
  const [nameInput, setNameInput] = useState(profile.displayName || '');
  const [phoneDialCode, setPhoneDialCode] = useState(initialPhoneParts.dialCode);
  const [phoneInput, setPhoneInput] = useState(initialPhoneParts.nationalNumber);
  const [savingPhone, setSavingPhone] = useState(false);
  const [pendingPhoneChange, setPendingPhoneChange] = useState<string | null>(null);
  const [phoneOtpInput, setPhoneOtpInput] = useState('');
  const [verifyingPhoneOtp, setVerifyingPhoneOtp] = useState(false);
  const [loginPasswordInput, setLoginPasswordInput] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [sendingResetEmail, setSendingResetEmail] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingUpi, setSavingUpi] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [pendingPhotoFile, setPendingPhotoFile] = useState<File | null>(null);
  const [upiInput, setUpiInput] = useState(profile.upiId || '');
  const [pinInput, setPinInput] = useState('');
  const [togglingExpenseBio, setTogglingExpenseBio] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const biometricLabel = getBiometricMethodLabel();

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    isBiometricAvailable().then(setBioSupported);
  }, []);

  useEffect(() => {
    setNameInput(profile.displayName || '');
  }, [profile.displayName]);

  useEffect(() => {
    const parts = splitE164Phone(profile.phoneNumber, profile.country);
    setPhoneDialCode(parts.dialCode);
    setPhoneInput(parts.nationalNumber);
  }, [profile.phoneNumber, profile.country]);

  useEffect(() => {
    setPreviewFailed(false);
  }, [profile.photoUrl, googlePhotoUrl]);

  useEffect(() => {
    setUpiInput(profile.upiId || '');
  }, [profile.upiId]);

  const notify = (msg: string) => {
    setErrorMsg(null);
    setStatusMsg(msg);
  };

  const fail = (err: unknown) => {
    setStatusMsg(null);
    setErrorMsg(err instanceof Error ? err.message : 'Operation failed.');
  };

  const handleSaveDisplayName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed || trimmed.length > 80) {
      fail(new Error('Name must be between 1 and 80 characters.'));
      return;
    }
    setSavingProfile(true);
    try {
      await onUpdateProfile({ displayName: trimmed });
      if (onProfileNameSaved) {
        await onProfileNameSaved(trimmed);
      }
      notify('Name updated.');
    } catch (err) {
      fail(err);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePhone = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizePhoneE164(phoneDialCode, phoneInput);
    if (!normalized) {
      fail(new Error('Enter a valid phone number (8 to 15 digits with country code).'));
      return;
    }

    if (profile.phoneNumber && normalized === profile.phoneNumber) {
      notify(`Phone number ${normalized} is already linked to your account.`);
      return;
    }

    setSavingPhone(true);
    try {
      // Strictly enforce unique phone numbers before requesting OTP or saving
      if (onCheckPhoneAvailability) {
        const availability = await onCheckPhoneAvailability(normalized);
        if (!availability.available) {
          fail(
            new Error(
              'This phone number is already linked to another account. No two users can have the same phone number.'
            )
          );
          return;
        }
      }

      // Changing an existing linked phone number requires Email OTP verification when OTP server is available
      if (profile.phoneNumber && onRequestPhoneChangeOtp && onVerifyAndSavePhoneChange) {
        const otpSent = await onRequestPhoneChangeOtp(normalized);
        if (otpSent) {
          setPendingPhoneChange(normalized);
          setPhoneOtpInput('');
          notify(
            `A 6-digit verification code has been sent to ${profile.email}. Enter it below to confirm your new phone number.`
          );
          return;
        }
      }

      if (!onSavePhoneNumber) return;
      await onSavePhoneNumber(normalized);
      notify(`Phone number ${normalized} linked to your account.`);
    } catch (err) {
      fail(err);
    } finally {
      setSavingPhone(false);
    }
  };

  const handleConfirmPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingPhoneChange || !onVerifyAndSavePhoneChange) return;
    const cleanOtp = phoneOtpInput.replace(/\D/g, '').trim();
    if (cleanOtp.length !== 6) {
      fail(new Error('Enter the 6-digit OTP sent to your email.'));
      return;
    }
    setVerifyingPhoneOtp(true);
    try {
      await onVerifyAndSavePhoneChange(pendingPhoneChange, cleanOtp);
      const confirmedPhone = pendingPhoneChange;
      setPendingPhoneChange(null);
      setPhoneOtpInput('');
      notify(`Phone number updated to ${confirmedPhone}.`);
    } catch (err) {
      fail(err);
    } finally {
      setVerifyingPhoneOtp(false);
    }
  };

  const handleResendPhoneOtp = async () => {
    if (!pendingPhoneChange || !onRequestPhoneChangeOtp) return;
    setSavingPhone(true);
    try {
      await onRequestPhoneChangeOtp(pendingPhoneChange);
      notify(`Verification code resent to ${profile.email}.`);
    } catch (err) {
      fail(err);
    } finally {
      setSavingPhone(false);
    }
  };

  const handleSaveLoginPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loginPasswordInput.length < 6) {
      fail(new Error('Login password must be at least 6 characters.'));
      return;
    }
    if (!onSetLoginPassword) return;
    setSavingPassword(true);
    try {
      await onSetLoginPassword(loginPasswordInput);
      setLoginPasswordInput('');
      notify('Login password saved. You can now sign in with your linked phone number or email.');
    } catch (err) {
      fail(err);
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSendResetEmail = async () => {
    if (!onSendSelfPasswordReset) return;
    setSendingResetEmail(true);
    try {
      await onSendSelfPasswordReset();
      notify(
        `Password reset email sent to ${profile.email}. Check your inbox or Spam folder and search for "PaySplitr".`
      );
    } catch (err) {
      fail(err);
    } finally {
      setSendingResetEmail(false);
    }
  };

  const handleSaveUpiId = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = upiInput.trim();
    if (trimmed && (!UPI_ID_PATTERN.test(trimmed) || trimmed.length > 100)) {
      fail(new Error('Enter a valid UPI ID (for example, name@okaxis), or leave empty to clear.'));
      return;
    }
    setSavingUpi(true);
    try {
      await onUpdateProfile({ upiId: trimmed });
      if (onProfileUpiSaved) {
        await onProfileUpiSaved(trimmed);
      }
      notify(trimmed ? `UPI ID "${trimmed}" saved.` : 'UPI ID cleared.');
    } catch (err) {
      fail(err);
    } finally {
      setSavingUpi(false);
    }
  };

  const handlePhotoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      fail(new Error('Please select a valid image file.'));
      return;
    }
    setPendingPhotoFile(file);
  };

  const handleSaveEditedPhoto = async (croppedDataUrl: string) => {
    setUploadingPhoto(true);
    try {
      await onUpdateProfile({ photoUrl: croppedDataUrl });
      setPreviewFailed(false);
      setPendingPhotoFile(null);
      notify('Profile photo updated.');
    } catch (err) {
      fail(err);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleAssignCuteAvatar = async () => {
    setUploadingPhoto(true);
    try {
      const avatar = generateCuteAvatarDataUrl(`${profile.uid}-${Date.now()}-${Math.random()}`);
      await onUpdateProfile({ photoUrl: avatar });
      setPreviewFailed(false);
      notify('Avatar updated.');
    } catch (err) {
      fail(err);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const effectivePhoto = profile.photoUrl || googlePhotoUrl || '';
  const initials = (profile.displayName || profile.email || 'U')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  const handleEnrollPasskey = async () => {
    try {
      const credId = await registerPasskey(profile.uid, profile.email, profile.displayName);
      await onUpdateProfile({ webauthnCredentialId: credId, biometricEnabled: false });
      notify(`${biometricLabel} passkey enrolled.`);
    } catch (err) {
      fail(err);
    }
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput.length < 4) {
      fail(new Error('PIN must be 4–6 digits.'));
      return;
    }
    try {
      const pinHash = await hashPin(pinInput, profile.uid);
      await onUpdateProfile({ pinHash, biometricEnabled: false });
      setPinInput('');
      notify('Fallback PIN saved.');
    } catch (err) {
      fail(err);
    }
  };

  const handleToggleExpenseBiometric = async () => {
    setTogglingExpenseBio(true);
    try {
      if (profile.expenseBiometricEnabled) {
        await onUpdateProfile({ expenseBiometricEnabled: false });
        notify('Biometric verification disabled.');
      } else {
        if (!profile.webauthnCredentialId && bioSupported) {
          try {
            const credId = await registerPasskey(profile.uid, profile.email, profile.displayName);
            await onUpdateProfile({
              webauthnCredentialId: credId,
              expenseBiometricEnabled: true,
            });
            notify(`${biometricLabel} enabled for new expenses.`);
            return;
          } catch (err) {
            if (profile.pinHash) {
              await onUpdateProfile({ expenseBiometricEnabled: true });
              notify('Enabled using fallback PIN.');
              return;
            }
            fail(err);
            return;
          }
        }
        if (!profile.webauthnCredentialId && !bioSupported && !profile.pinHash) {
          fail(
            new Error(
              'Platform biometrics are unavailable in this browser. Set a 6-digit fallback PIN below before enabling expense verification.'
            )
          );
          return;
        }
        await onUpdateProfile({ expenseBiometricEnabled: true });
        notify('Biometric verification enabled.');
      }
    } catch (err) {
      fail(err);
    } finally {
      setTogglingExpenseBio(false);
    }
  };

  const handleToggleNotifications = async () => {
    try {
      const currentPerm = getPushNotificationStatus();
      if (!profile.notificationsEnabled || currentPerm === 'default') {
        const perm = await requestPushPermission();
        await onUpdateProfile({ notificationsEnabled: true });
        if (perm === 'granted') {
          await dispatchBrowserNotification(
            'PaySplitr Push Alerts Active',
            'You will be notified for new expenses, friends joining, and incoming chat messages.',
            { tag: 'paysplitr-welcome-push' }
          );
          notify('Push notifications enabled.');
        } else if (currentPerm === 'ios-needs-install') {
          notify('In-app alerts enabled. Add PaySplitr to your Home Screen for iOS push banners.');
        } else {
          notify('In-app alerts enabled. Allow notifications in device settings for push banners.');
        }
      } else {
        await onUpdateProfile({ notificationsEnabled: false });
        notify('Push notifications paused.');
      }
    } catch (err) {
      fail(err);
    }
  };

  const currencyOptions = CURRENCY_LIST.map((c) => ({
    value: c.code,
    label: `${c.code} (${c.symbol}) — ${c.name}`,
  }));

  const countryOptions = COUNTRY_CURRENCY_OPTIONS.map((c) => ({
    value: c.code,
    label: `${c.name} (${c.currency})`,
  }));

  const activeCountryCode = profile.country || detectDefaultCountryCode();

  const handleCountryChange = async (countryCode: string) => {
    const mappedCurrency = getCurrencyForCountry(countryCode);
    try {
      await onUpdateProfile({ country: countryCode, defaultCurrency: mappedCurrency });
      const countryName =
        COUNTRY_CURRENCY_OPTIONS.find((c) => c.code === countryCode)?.name || countryCode;
      notify(`Country set to ${countryName} (${mappedCurrency}).`);
    } catch (err) {
      fail(err);
    }
  };

  return (
    <div className="space-y-6 w-full max-w-4xl min-w-0">
      {statusMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-400">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Profile, Appearance & UPI ID */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5 min-w-0">
        <div className="space-y-0.5 min-w-0">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <UserIcon className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span>Profile</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
            {profile.email}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end gap-4 sm:gap-5 min-w-0">
          <div className="flex items-end gap-3.5 shrink-0">
            <div className="relative shrink-0">
              {effectivePhoto && !previewFailed ? (
                <img
                  src={effectivePhoto}
                  alt={profile.displayName}
                  referrerPolicy="no-referrer"
                  onError={() => setPreviewFailed(true)}
                  className="w-16 h-16 rounded-full object-cover border-2 border-slate-200 dark:border-slate-700"
                />
              ) : (
                <div className="w-16 h-16 rounded-full bg-emerald-700 dark:bg-emerald-400 text-white dark:text-slate-950 font-display text-lg font-bold flex items-center justify-center">
                  {initials}
                </div>
              )}
            </div>
            <div className="space-y-1.5 shrink-0">
              <span className="block text-xs leading-4 font-medium text-slate-600 dark:text-slate-400">
                Photo
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoFileChange}
                className="hidden"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => fileInputRef.current?.click()}
                  title={uploadingPhoto ? 'Uploading photo...' : 'Upload Photo'}
                  aria-label="Upload Photo"
                  className="w-[42px] h-[42px] rounded-full bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 disabled:opacity-60 text-white dark:text-slate-950 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                >
                  <Upload className={`w-4 h-4 ${uploadingPhoto ? 'animate-pulse' : ''}`} />
                </button>
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={handleAssignCuteAvatar}
                  title="Shuffle Avatar"
                  aria-label="Shuffle Avatar"
                  className="w-[42px] h-[42px] rounded-full border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                >
                  <Shuffle className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          <div className="flex-1 min-w-0">
            <form onSubmit={handleSaveDisplayName} className="space-y-1.5 min-w-0">
              <label
                htmlFor="profile-display-name"
                className="block text-xs leading-4 font-medium text-slate-600 dark:text-slate-400"
              >
                Name
              </label>
              <div className="flex items-center gap-2 min-w-0">
                <input
                  id="profile-display-name"
                  type="text"
                  maxLength={80}
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Your name"
                  className="min-w-0 flex-1 h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                  required
                />
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="h-[42px] w-[96px] sm:w-[112px] px-2.5 sm:px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 disabled:opacity-60 text-white dark:text-slate-950 text-xs font-semibold flex items-center justify-center shrink-0 cursor-pointer whitespace-nowrap"
                >
                  {savingProfile ? 'Saving...' : 'Save Name'}
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* Linked Phone Number (Email OTP required when changing an existing number) */}
        {(onSavePhoneNumber || onRequestPhoneChangeOtp) && (
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3 min-w-0">
            <form onSubmit={handleSavePhone} className="space-y-2 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="profile-phone"
                  className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5"
                >
                  <Phone className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span>Linked Phone Number</span>
                </label>
                {profile.phoneNumber && (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Email OTP required to change
                  </span>
                )}
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <select
                    aria-label="Country dial code"
                    value={phoneDialCode}
                    onChange={(e) => {
                      setPhoneDialCode(e.target.value);
                      setPendingPhoneChange(null);
                    }}
                    className="min-h-[42px] w-[88px] shrink-0 px-2 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                  >
                    {COUNTRY_DIAL_OPTIONS.map((opt) => (
                      <option key={`${opt.countryCode}-${opt.dialCode}`} value={opt.dialCode}>
                        {opt.countryCode} {opt.dialCode}
                      </option>
                    ))}
                  </select>
                  <input
                    id="profile-phone"
                    type="tel"
                    inputMode="tel"
                    maxLength={18}
                    value={phoneInput}
                    onChange={(e) => {
                      setPhoneInput(e.target.value.replace(/[^\d\s-]/g, ''));
                      setPendingPhoneChange(null);
                    }}
                    placeholder="98765 43210"
                    className="min-w-0 flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingPhone || verifyingPhoneOtp}
                  className="min-h-[42px] w-full sm:w-[112px] px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 disabled:opacity-60 text-white dark:text-slate-950 text-xs font-semibold flex items-center justify-center shrink-0 cursor-pointer whitespace-nowrap"
                >
                  {savingPhone
                    ? 'Sending...'
                    : profile.phoneNumber && onRequestPhoneChangeOtp
                    ? 'Send OTP'
                    : 'Save Phone'}
                </button>
              </div>
            </form>

            {pendingPhoneChange && (
              <form
                onSubmit={handleConfirmPhoneOtp}
                className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-900 space-y-2.5"
              >
                <div className="flex items-start gap-2">
                  <Mail className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                      Enter the 6-digit OTP sent to{' '}
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {profile.email}
                      </span>{' '}
                      to change your phone number to{' '}
                      <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                        {pendingPhoneChange}
                      </span>
                      .
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Can&apos;t find it? Check your Spam folder and search for &ldquo;PaySplitr&rdquo;.
                    </p>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
                  <input
                    id="profile-phone-otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={phoneOtpInput}
                    onChange={(e) => setPhoneOtpInput(e.target.value.replace(/\D/g, ''))}
                    placeholder="6-digit email OTP"
                    className="min-w-0 flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-slate-900 dark:text-slate-100 font-mono text-sm tracking-widest focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                    required
                  />
                  <button
                    type="submit"
                    disabled={verifyingPhoneOtp || phoneOtpInput.length !== 6}
                    className="min-h-[42px] w-full sm:w-[112px] px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 disabled:opacity-60 text-white dark:text-slate-950 text-xs font-semibold flex items-center justify-center shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    {verifyingPhoneOtp ? 'Verifying...' : 'Verify OTP'}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <button
                    type="button"
                    disabled={savingPhone || verifyingPhoneOtp}
                    onClick={handleResendPhoneOtp}
                    className="font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer disabled:opacity-60"
                  >
                    Resend OTP
                  </button>
                  <button
                    type="button"
                    disabled={verifyingPhoneOtp}
                    onClick={() => {
                      setPendingPhoneChange(null);
                      setPhoneOtpInput('');
                    }}
                    className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* Login Password (for Phone Number / Email Sign-In) */}
        {(onSetLoginPassword || onSendSelfPasswordReset) && (
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="profile-login-password"
                className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5"
              >
                <Lock className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>{hasPasswordProvider ? 'Login Password' : 'Set Login Password'}</span>
              </label>
              {onSendSelfPasswordReset && (
                <button
                  type="button"
                  disabled={sendingResetEmail}
                  onClick={handleSendResetEmail}
                  className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer disabled:opacity-60"
                >
                  {sendingResetEmail ? 'Sending...' : 'Reset via Email'}
                </button>
              )}
            </div>
            {onSetLoginPassword && (
              <form
                onSubmit={handleSaveLoginPassword}
                className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0"
              >
                <input
                  id="profile-login-password"
                  type="password"
                  autoComplete="new-password"
                  minLength={6}
                  value={loginPasswordInput}
                  onChange={(e) => setLoginPasswordInput(e.target.value)}
                  placeholder={
                    hasPasswordProvider
                      ? 'Enter new password (min 6 chars)'
                      : 'Add a password for phone-number sign-in'
                  }
                  className="min-w-0 flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                />
                <button
                  type="submit"
                  disabled={savingPassword}
                  className="min-h-[42px] w-full sm:w-[112px] px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 disabled:opacity-60 text-white dark:text-slate-950 text-xs font-semibold flex items-center justify-center shrink-0 cursor-pointer whitespace-nowrap"
                >
                  {savingPassword ? 'Saving...' : 'Save Password'}
                </button>
              </form>
            )}
          </div>
        )}

        {/* Appearance (Theme Mode) */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2 min-w-0">
          <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
            Appearance
          </span>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            {(
              [
                { id: 'system', label: 'System', Icon: Monitor },
                { id: 'light', label: 'Light', Icon: Sun },
                { id: 'dark', label: 'Dark', Icon: Moon },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  onThemeChange(id);
                  onUpdateProfile({ themePreference: id });
                }}
                className={`min-w-0 min-h-[40px] px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  theme === id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* UPI ID */}
        <form
          onSubmit={handleSaveUpiId}
          className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2 min-w-0"
        >
          <label
            htmlFor="acct-upi"
            className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5"
          >
            <QrCode className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span>Your UPI ID</span>
          </label>
          <div className="flex items-center gap-2 min-w-0">
            <input
              id="acct-upi"
              type="text"
              maxLength={100}
              value={upiInput}
              onChange={(e) => setUpiInput(e.target.value)}
              placeholder="yourname@okaxis or 9876543210@ybl"
              className="min-w-0 flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
            />
            <button
              type="submit"
              disabled={savingUpi}
              className="min-h-[42px] w-[96px] sm:w-[112px] px-2.5 sm:px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 disabled:opacity-60 text-white dark:text-slate-950 text-xs font-semibold flex items-center justify-center shrink-0 cursor-pointer whitespace-nowrap"
            >
              {savingUpi ? 'Saving...' : 'Save UPI ID'}
            </button>
          </div>

          {UPI_ID_PATTERN.test((upiInput || profile.upiId || '').trim()) && (
            <div className="pt-3">
              <UpiQrCard
                upiId={(upiInput || profile.upiId || '').trim()}
                payeeName={nameInput.trim() || profile.displayName}
                size="inline"
                onExpandFullScreen={onOpenFullScreenQr}
              />
            </div>
          )}
        </form>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 min-w-0">
        <section className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 min-w-0">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Currency
          </h3>

          <div>
            <label htmlFor="acct-country" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span>Present Country</span>
            </label>
            <CustomSelect
              id="acct-country"
              value={activeCountryCode}
              onChange={handleCountryChange}
              options={countryOptions}
            />
          </div>

          <div>
            <label htmlFor="acct-currency" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Primary Currency
            </label>
            <CustomSelect
              id="acct-currency"
              value={profile.defaultCurrency}
              onChange={(val) => onUpdateProfile({ defaultCurrency: val as CurrencyCode })}
              options={currencyOptions}
            />
          </div>
        </section>

        <section className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 min-w-0">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Fingerprint className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span>Biometric Expense Verification</span>
          </h3>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 min-w-0">
            <p className="text-xs font-semibold text-slate-900 dark:text-white min-w-0">
              Require Biometrics When Adding an Expense
            </p>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(profile.expenseBiometricEnabled)}
              aria-label="Require biometrics when adding a new expense"
              disabled={togglingExpenseBio}
              onClick={handleToggleExpenseBiometric}
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 cursor-pointer ${
                profile.expenseBiometricEnabled
                  ? 'bg-emerald-700 dark:bg-emerald-400'
                  : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white dark:bg-slate-950 shadow-xs transition-transform ${
                  profile.expenseBiometricEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div>
            <button
              type="button"
              onClick={handleEnrollPasskey}
              className="w-full sm:w-auto min-h-[42px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 text-white dark:text-slate-950 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Fingerprint className="w-4 h-4 shrink-0" />
              <span>{profile.webauthnCredentialId ? 'Re-enroll Passkey' : 'Enroll Passkey'}</span>
            </button>
          </div>

          <form onSubmit={handleSavePin} className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5 min-w-0">
            <label htmlFor="new-pin" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              6-Digit Fallback PIN
            </label>
            <div className="flex items-center gap-2 min-w-0">
              <input
                id="new-pin"
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                placeholder="6 digits"
                className="min-w-0 flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
              />
              <button
                type="submit"
                className="min-h-[42px] w-[96px] sm:w-[112px] px-2.5 sm:px-3 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                <span>Set PIN</span>
              </button>
            </div>
          </form>
        </section>
      </div>

      <section className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 min-w-0">
        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
          Alerts &amp; App
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 min-w-0">
          <div className="flex items-center justify-between gap-2.5 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <Bell className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                Push Notifications
              </p>
            </div>
            <button
              type="button"
              onClick={handleToggleNotifications}
              className={`min-h-[40px] w-[92px] sm:w-[112px] px-2.5 sm:px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-center shrink-0 cursor-pointer whitespace-nowrap ${
                profile.notificationsEnabled && getPushNotificationStatus() === 'granted'
                  ? 'bg-emerald-700 dark:bg-emerald-400 text-white dark:text-slate-950'
                  : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              {profile.notificationsEnabled && getPushNotificationStatus() === 'granted'
                ? 'Enabled'
                : 'Enable'}
            </button>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2.5 min-w-0">
            <span className="text-xs font-semibold text-slate-900 dark:text-white truncate min-w-0">
              Install App
            </span>
            <div className="shrink-0">
              <PWAInstallButton compact />
            </div>
          </div>
        </div>

        {(onRepeatWelcome || onReplayTutorial) && (
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
            <p className="text-xs font-semibold text-slate-900 dark:text-white">
              Onboarding &amp; Tour
            </p>
            <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2.5 w-full sm:w-auto min-w-0">
              {onRepeatWelcome && (
                <button
                  type="button"
                  onClick={onRepeatWelcome}
                  className="w-full sm:w-auto min-h-[42px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 text-white dark:text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>Repeat Account Welcome</span>
                </button>
              )}
              {onReplayTutorial && (
                <button
                  type="button"
                  onClick={onReplayTutorial}
                  className="w-full sm:w-auto min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <BookOpen className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span>Quick Home Tour</span>
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      <PhotoEditorModal
        file={pendingPhotoFile}
        onCancel={() => setPendingPhotoFile(null)}
        onSave={handleSaveEditedPhoto}
      />
    </div>
  );
};
