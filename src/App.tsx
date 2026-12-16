import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  linkWithCredential,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { AnimatePresence, motion } from 'motion/react';
import {
  Archive,
  ArchiveRestore,
  ArrowRightLeft,
  Bell,
  BellRing,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CloudOff,
  Edit3,
  Globe,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  PieChart,
  Plane,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Trash2,
  User as UserIcon,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  CurrencyCode,
  DecryptedExpense,
  DecryptedSettlement,
  EncryptedExpenseData,
  ExpenseCategory,
  ExpenseGroup,
  FriendCard,
  GroupExpense,
  GroupKind,
  GroupMember,
  GroupMessage,
  GroupSettlement,
  PhoneRegistryEntry,
  SettlementMethod,
  SimplifiedDebt,
  SplitType,
  UserAlert,
  UserProfile,
} from './types';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from './lib/firebase';
import {
  decryptPayload,
  getGroupKeyLocally,
  importGroupKeyFromBase64,
} from './lib/crypto';
import {
  CATEGORY_LABELS,
  CURRENCY_LIST,
  convertCurrency,
  detectDefaultCountryCode,
  formatConversionRateLabel,
  formatMoney,
  getCurrencyForCountry,
  useLiveExchangeRates,
} from './lib/currency';
import {
  aggregateMonthlySpending,
  computeGroupBalances,
  simplifyDebts,
} from './lib/balances';
import {
  dispatchBrowserNotification,
  getPushNotificationStatus,
  PushNotificationStatus,
  requestPushPermission,
} from './lib/notifications';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useTheme } from './hooks/useTheme';
import {
  AuthGate,
  CredentialSignInOutcome,
  EmailSignUpOutcome,
  LoginIdentifierPayload,
  PasswordResetOutcome,
} from './components/AuthGate';
import { ResetPasswordPage } from './components/ResetPasswordPage';
import { AlertsDrawer } from './components/AlertsDrawer';
import { ChatView } from './components/ChatView';
import { MemberRemovalSettlementOption, MembersView } from './components/MembersView';
import { DebtDistributionChart, MonthlySpendingChart } from './components/Charts';
import { CustomSelect } from './components/CustomSelect';
import { CurrencyIcon } from './components/CurrencyIcon';
import { buildApiUrl, getApiBaseUrl } from './lib/api';
import { EXPENSE_BIOMETRIC_DEFAULT_ENABLED } from './lib/biometric';
import {
  decryptEmailFromPhoneRegistry,
  encryptEmailForPhoneRegistry,
  hashPhoneNumber,
  maskEmailAddress,
} from './lib/phone';
import type { OnboardingResult, PhoneAvailabilityResult } from './components/AccountSetupWizard';
import { BrandLogo, FrontierForgeLogo } from './components/BrandLogo';
import { GroupSpendHeroCard } from './components/GroupSpendHeroCard';

const AddExpenseSheet = lazy(() =>
  import('./components/AddExpenseSheet').then((m) => ({ default: m.AddExpenseSheet }))
);
const SettleUpModal = lazy(() =>
  import('./components/SettleUpModal').then((m) => ({ default: m.SettleUpModal }))
);
const CreateJoinGroupModal = lazy(() =>
  import('./components/CreateJoinGroupModal').then((m) => ({ default: m.CreateJoinGroupModal }))
);
const AddFriendModal = lazy(() =>
  import('./components/AddFriendModal').then((m) => ({ default: m.AddFriendModal }))
);
const AnalyticsReportsView = lazy(() =>
  import('./components/AnalyticsReportsView').then((m) => ({ default: m.AnalyticsReportsView }))
);
const SecurityVaultView = lazy(() =>
  import('./components/SecurityVaultView').then((m) => ({ default: m.SecurityVaultView }))
);
const ProfileAnalyticsView = lazy(() =>
  import('./components/ProfileAnalyticsView').then((m) => ({ default: m.ProfileAnalyticsView }))
);
const AccountSetupWizard = lazy(() =>
  import('./components/AccountSetupWizard').then((m) => ({ default: m.AccountSetupWizard }))
);
const ExpenseBiometricPrompt = lazy(() =>
  import('./components/ExpenseBiometricPrompt').then((m) => ({ default: m.ExpenseBiometricPrompt }))
);
const WelcomeTutorialModal = lazy(() =>
  import('./components/WelcomeTutorialModal').then((m) => ({ default: m.WelcomeTutorialModal }))
);
const FullScreenUpiQrModal = lazy(() =>
  import('./components/FullScreenUpiQrModal').then((m) => ({ default: m.FullScreenUpiQrModal }))
);
const ShareInviteModal = lazy(() =>
  import('./components/ShareInviteModal').then((m) => ({ default: m.ShareInviteModal }))
);
import {
  ParsedPendingInvite,
  buildFriendCardDocId,
  clearPendingFriendUid,
  clearPendingInvite,
  encodeTripDateRange,
  extractInviteCode,
  getAppRootUrl,
  loadPendingFriendUid,
  loadPendingInvite,
  parseFriendUidFromLocation,
  parseInviteFromLocation,
  parseTripDateRange,
  resolveGroupTripDateLabel,
  savePendingFriendUid,
  savePendingInvite,
} from './lib/inviteLinks';

type WorkspaceTab = 'overview' | 'expenses' | 'analytics' | 'chat' | 'members' | 'settings' | 'profile';

const PENDING_SIGNUP_META_KEY = 'splitledger_pending_signup_meta_v1';

interface PendingSignupMeta {
  email: string;
  displayName: string;
  phoneNumber: string;
}

function savePendingSignupMeta(meta: PendingSignupMeta): void {
  try {
    sessionStorage.setItem(PENDING_SIGNUP_META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage unavailability
  }
}

function loadPendingSignupMeta(email?: string | null): PendingSignupMeta | null {
  try {
    const raw = sessionStorage.getItem(PENDING_SIGNUP_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingSignupMeta;
    if (
      !parsed ||
      typeof parsed.email !== 'string' ||
      typeof parsed.phoneNumber !== 'string'
    ) {
      return null;
    }
    if (email && parsed.email.toLowerCase() !== email.trim().toLowerCase()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function clearPendingSignupMeta(): void {
  try {
    sessionStorage.removeItem(PENDING_SIGNUP_META_KEY);
  } catch {
    // Ignore storage unavailability
  }
}

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function makeInviteCode(name: string): string {
  const clean = name
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4) || 'GRP';
  const rand = Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return `${clean}-${rand}`;
}

function formatFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  switch (code) {
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect credentials. Check your password or use Forgot password below.';
    case 'auth/email-already-in-use':
    case 'auth/provider-already-linked':
      return 'A login password is already linked to this account.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/requires-recent-login':
      return 'For security, sign out and sign back in with Google, or use Reset via Email to change your password.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment before trying again.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled yet in Firebase Authentication. Enable it in Firebase Console → Authentication → Sign-in method, or continue with Google.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before completing.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed. Please try again.';
  }
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [pendingPasswordResetCode, setPendingPasswordResetCode] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const mode = params.get('mode');
      const oobCode = (params.get('oobCode') || '').trim();
      if (mode === 'resetPassword' && oobCode.length > 0 && oobCode.length <= 512) {
        return oobCode;
      }
    } catch {
      // Ignore malformed URL query
    }
    return null;
  });

  const { theme, setTheme } = useTheme();
  const isOnline = useOnlineStatus();
  const liveFx = useLiveExchangeRates();

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('profile');
  const lastAuthedUidRef = useRef<string | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [groups, setGroups] = useState<ExpenseGroup[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [rawExpenses, setRawExpenses] = useState<GroupExpense[]>([]);
  const [decryptedExpenses, setDecryptedExpenses] = useState<DecryptedExpense[]>([]);
  const [rawSettlements, setRawSettlements] = useState<GroupSettlement[]>([]);
  const [decryptedSettlements, setDecryptedSettlements] = useState<DecryptedSettlement[]>([]);
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [alerts, setAlerts] = useState<UserAlert[]>([]);
  const [hasPendingSync, setHasPendingSync] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ExpenseCategory>('all');
  const [expenseSort, setExpenseSort] = useState<
    'date_desc' | 'date_asc' | 'added_desc' | 'added_asc' | 'amount_desc' | 'amount_asc' | 'title_asc'
  >('date_desc');
  const [showExpenseSheet, setShowExpenseSheet] = useState(false);
  const [editingExpense, setEditingExpense] = useState<DecryptedExpense | null>(null);
  const [settlingDebt, setSettlingDebt] = useState<SimplifiedDebt | null>(null);
  const [nudgingDebtKey, setNudgingDebtKey] = useState<string | null>(null);
  const [nudgeCooldowns, setNudgeCooldowns] = useState<Record<string, number>>(() => {
    try {
      const raw = window.localStorage.getItem('paysplitr_nudge_cooldowns_v1');
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
    } catch {
      return {};
    }
  });
  const [nudgeClockMs, setNudgeClockMs] = useState<number>(() => Date.now());
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [showInviteIndividualModal, setShowInviteIndividualModal] = useState(false);
  const [showAlertsDrawer, setShowAlertsDrawer] = useState(false);
  const [showArchivedInSidebar, setShowArchivedInSidebar] = useState(false);
  const [groupPendingDelete, setGroupPendingDelete] = useState<ExpenseGroup | null>(null);
  const [deletingGroup, setDeletingGroup] = useState(false);
  const [archivingGroup, setArchivingGroup] = useState(false);
  const [editingGroup, setEditingGroup] = useState<ExpenseGroup | null>(null);
  const [editGroupName, setEditGroupName] = useState('');
  const [editGroupTripStartDate, setEditGroupTripStartDate] = useState('');
  const [editGroupTripEndDate, setEditGroupTripEndDate] = useState('');
  const [editGroupError, setEditGroupError] = useState<string | null>(null);
  const [savingGroupEdit, setSavingGroupEdit] = useState(false);
  const [directOppositeNames, setDirectOppositeNames] = useState<Record<string, string>>({});
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [showShareInviteModal, setShowShareInviteModal] = useState(false);
  const [overviewYearFilter, setOverviewYearFilter] = useState<string>('all');
  const [pendingInvite, setPendingInvite] = useState<ParsedPendingInvite | null>(() => {
    const fromUrl = parseInviteFromLocation();
    if (fromUrl) {
      savePendingInvite(fromUrl);
      return fromUrl;
    }
    return loadPendingInvite();
  });
  const [joiningPendingInvite, setJoiningPendingInvite] = useState(false);
  const [pendingInviteError, setPendingInviteError] = useState<string | null>(null);
  const [pendingFriendUid, setPendingFriendUid] = useState<string | null>(() => {
    const fromUrl = parseFriendUidFromLocation();
    if (fromUrl) {
      savePendingFriendUid(fromUrl);
      return fromUrl;
    }
    return loadPendingFriendUid();
  });
  const [pendingFriendCard, setPendingFriendCard] = useState<FriendCard | null>(null);
  const [addingPendingFriend, setAddingPendingFriend] = useState(false);
  const [pendingFriendError, setPendingFriendError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [replaySetupOpen, setReplaySetupOpen] = useState(false);
  const [replayTutorialOpen, setReplayTutorialOpen] = useState(false);
  const [repeatWelcomeChained, setRepeatWelcomeChained] = useState(false);
  const [showFullScreenQr, setShowFullScreenQr] = useState(false);
  const [expensePendingDelete, setExpensePendingDelete] = useState<DecryptedExpense | null>(null);
  const [deletingExpense, setDeletingExpense] = useState(false);
  const [pendingExpenseBio, setPendingExpenseBio] = useState<{
    mode: 'create' | 'delete';
    title: string;
    amount: number;
    currency: CurrencyCode;
  } | null>(null);

  const [pushStatus, setPushStatus] = useState<PushNotificationStatus>(() =>
    getPushNotificationStatus()
  );

  const searchInputRef = useRef<HTMLInputElement>(null);
  const firedBudgetAlertRef = useRef<Set<string>>(new Set());
  const expenseBioResolverRef = useRef<((verified: boolean) => void) | null>(null);
  const fetchedDirectNameIdsRef = useRef<Set<string>>(new Set());
  const syncedOwnedGroupSigRef = useRef<Map<string, string>>(new Map());
  const syncedFriendCardSigRef = useRef<string>('');
  const sessionStartMsRef = useRef<number>(Date.now());
  const groupsNotifHydratedRef = useRef<boolean>(false);
  const knownGroupsMapRef = useRef<
    Map<string, { memberUids: string[]; name: string; kind: ExpenseGroup['kind'] }>
  >(new Map());
  const notifiedEventIdsRef = useRef<Set<string>>(new Set());
  const activeViewRef = useRef<{ groupId: string | null; tab: string }>({
    groupId: null,
    tab: 'overview',
  });
  const profileNotifEnabledRef = useRef<boolean>(false);
  const groupsRef = useRef<ExpenseGroup[]>([]);
  const directOppositeNamesRef = useRef<Record<string, string>>({});

  useEffect(() => {
    setOverviewYearFilter('all');
  }, [activeGroupId]);

  useEffect(() => {
    activeViewRef.current = { groupId: activeGroupId, tab: activeTab };
  }, [activeGroupId, activeTab]);

  useEffect(() => {
    profileNotifEnabledRef.current = Boolean(profile?.notificationsEnabled);
    setPushStatus(getPushNotificationStatus());
  }, [profile?.notificationsEnabled]);

  useEffect(() => {
    groupsRef.current = groups;
  }, [groups]);

  useEffect(() => {
    directOppositeNamesRef.current = directOppositeNames;
  }, [directOppositeNames]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncPermission = () => setPushStatus(getPushNotificationStatus());
    window.addEventListener('focus', syncPermission);
    document.addEventListener('visibilitychange', syncPermission);
    return () => {
      window.removeEventListener('focus', syncPermission);
      document.removeEventListener('visibilitychange', syncPermission);
    };
  }, []);

  // Handle Service Worker notification click deep-linking to group & tab
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const payload = event.data as
        | { type?: string; groupId?: string | null; tab?: string | null }
        | undefined;
      if (!payload || payload.type !== 'PAYSPLITR_NOTIFICATION_CLICK') return;
      if (payload.groupId && groupsRef.current.some((g) => g.id === payload.groupId)) {
        setActiveGroupId(payload.groupId);
      }
      if (
        payload.tab === 'overview' ||
        payload.tab === 'expenses' ||
        payload.tab === 'analytics' ||
        payload.tab === 'chat' ||
        payload.tab === 'members'
      ) {
        setActiveTab(payload.tab);
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    };
  }, []);

  const clearPendingInviteState = useCallback(() => {
    clearPendingInvite();
    setPendingInvite(null);
    setPendingInviteError(null);
    if (typeof document !== 'undefined') {
      document.title = 'PaySplitr — Encrypted Shared Expenses & Trip Settlements';
    }
    if (
      typeof window !== 'undefined' &&
      (window.location.pathname.includes('/invite/') || window.location.search.includes('invite='))
    ) {
      const rootHref = getAppRootUrl();
      try {
        const parsed = new URL(rootHref);
        window.history.replaceState({}, '', parsed.pathname);
      } catch {
        window.history.replaceState({}, '', '/');
      }
    }
  }, []);

  // If user is already a member of the group in the invite link, open it directly
  useEffect(() => {
    if (!firebaseUser || !pendingInvite || groups.length === 0) return;
    const existingGroup = groups.find(
      (g) => g.inviteCode.toUpperCase() === pendingInvite.code.toUpperCase()
    );
    if (existingGroup) {
      setActiveGroupId(existingGroup.id);
      setActiveTab('overview');
      clearPendingInviteState();
    }
  }, [firebaseUser, pendingInvite, groups, clearPendingInviteState]);

  const clearPendingFriendState = useCallback(() => {
    clearPendingFriendUid();
    setPendingFriendUid(null);
    setPendingFriendCard(null);
    setPendingFriendError(null);
    if (typeof window !== 'undefined' && window.location.search.includes('addFriend=')) {
      const rootHref = getAppRootUrl();
      try {
        const parsed = new URL(rootHref);
        window.history.replaceState({}, '', parsed.pathname);
      } catch {
        window.history.replaceState({}, '', '/');
      }
    }
  }, []);

  // Keep the signed-in verified user's public PII-free FriendCard in sync using a displayName-based document ID
  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified || !profile) return;
    const displayName = (profile.displayName || firebaseUser.displayName || 'PaySplitr User')
      .trim()
      .slice(0, 80);
    const photoUrl = (profile.photoUrl || firebaseUser.photoURL || '').slice(0, 65536);
    const upiId = (profile.upiId || '').trim().slice(0, 100);
    const defaultCurrency = profile.defaultCurrency || 'INR';
    const desiredCardId = buildFriendCardDocId(displayName, firebaseUser.uid);
    const sig = `${desiredCardId}|${firebaseUser.uid}|${displayName}|${upiId}|${defaultCurrency}|${photoUrl.length}|${photoUrl.slice(0, 48)}`;
    if (syncedFriendCardSigRef.current === sig) return;
    syncedFriendCardSigRef.current = sig;

    (async () => {
      try {
        const cardRef = doc(db, 'friendCards', desiredCardId);
        const [existingSnap, ownedSnap] = await Promise.all([
          getDoc(cardRef),
          getDocs(
            query(
              collection(db, 'friendCards'),
              where('uid', '==', firebaseUser.uid),
              limit(10)
            )
          ),
        ]);

        if (!existingSnap.exists()) {
          await setDoc(cardRef, {
            uid: firebaseUser.uid,
            displayName,
            photoUrl,
            upiId,
            defaultCurrency,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const prev = existingSnap.data() as FriendCard;
          if (
            prev.displayName !== displayName ||
            (prev.photoUrl || '') !== photoUrl ||
            (prev.upiId || '') !== upiId ||
            prev.defaultCurrency !== defaultCurrency
          ) {
            await updateDoc(cardRef, {
              displayName,
              photoUrl,
              upiId,
              defaultCurrency,
              updatedAt: serverTimestamp(),
            });
          }
        }

        // Clean up any legacy raw-UID or older displayName FriendCard documents for this user
        const staleDocs = ownedSnap.docs.filter((d) => d.id !== desiredCardId);
        for (const stale of staleDocs) {
          await deleteDoc(doc(db, 'friendCards', stale.id)).catch(() => {});
        }
      } catch {
        syncedFriendCardSigRef.current = '';
      }
    })();
  }, [firebaseUser, profile]);

  // Resolve pending friend link opened via phone camera / shared text
  useEffect(() => {
    if (!firebaseUser || !pendingFriendUid) return;
    const myCardId = profile
      ? buildFriendCardDocId(
          profile.displayName || firebaseUser.displayName || 'PaySplitr User',
          firebaseUser.uid
        )
      : '';
    if (pendingFriendUid === firebaseUser.uid || (myCardId && pendingFriendUid === myCardId)) {
      clearPendingFriendState();
      return;
    }
    const existingByUid = groups.find(
      (g) => g.kind === 'direct' && g.memberUids.includes(pendingFriendUid)
    );
    if (existingByUid) {
      setActiveGroupId(existingByUid.id);
      setActiveTab('overview');
      clearPendingFriendState();
      return;
    }

    let active = true;
    getDoc(doc(db, 'friendCards', pendingFriendUid))
      .then((snap) => {
        if (!active) return;
        if (!snap.exists()) {
          clearPendingFriendState();
          return;
        }
        const card = snap.data() as FriendCard;
        if (card.uid === firebaseUser.uid) {
          clearPendingFriendState();
          return;
        }
        const existingFriendLedger = groups.find(
          (g) => g.kind === 'direct' && g.memberUids.includes(card.uid)
        );
        if (existingFriendLedger) {
          setActiveGroupId(existingFriendLedger.id);
          setActiveTab('overview');
          clearPendingFriendState();
          return;
        }
        setPendingFriendCard(card);
      })
      .catch(() => {
        if (active) clearPendingFriendState();
      });
    return () => {
      active = false;
    };
  }, [firebaseUser, profile, pendingFriendUid, groups, clearPendingFriendState]);

  useEffect(() => {
    setAvatarFailed(false);
  }, [profile?.photoUrl, firebaseUser?.photoURL]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  useEffect(() => {
    testFirestoreConnection();
  }, []);

  const bootstrapVerifiedUserProfile = useCallback(
    async (user: User) => {
      const userRef = doc(db, 'users', user.uid);
      try {
        await user.getIdToken();
        let snap;
        try {
          snap = await getDoc(userRef);
        } catch (firstErr) {
          if (
            firstErr instanceof Error &&
            firstErr.message.toLowerCase().includes('permission')
          ) {
            await new Promise((r) => setTimeout(r, 350));
            await user.getIdToken(true);
            snap = await getDoc(userRef);
          } else {
            throw firstErr;
          }
        }
        if (snap.exists()) {
          const data = snap.data() as UserProfile;
          setProfile(data);
          if (data.themePreference) setTheme(data.themePreference);

          // Silently ensure phoneRegistry entry carries encryptedEmail + latest authMethod
          if (data.phoneNumber && data.phoneHash && user.email) {
            const regRef = doc(db, 'phoneRegistry', data.phoneHash);
            getDoc(regRef)
              .then(async (regSnap) => {
                if (!regSnap.exists()) return;
                const entry = regSnap.data() as Partial<PhoneRegistryEntry>;
                if (entry.uid !== user.uid) return;
                const currentMethod: 'google' | 'password' = user.providerData.some(
                  (p) => p.providerId === 'password'
                )
                  ? 'password'
                  : 'google';
                if (!entry.encryptedEmail || !entry.encryptedEmailIv || entry.authMethod !== currentMethod) {
                  const enc = await encryptEmailForPhoneRegistry(data.phoneNumber!, user.email!);
                  await updateDoc(regRef, {
                    maskedEmail: maskEmailAddress(user.email!),
                    encryptedEmail: enc.encryptedEmail,
                    encryptedEmailIv: enc.encryptedEmailIv,
                    authMethod: currentMethod,
                    updatedAt: serverTimestamp(),
                  });
                }
              })
              .catch(() => {});
          }
        } else {
          const pendingMeta = loadPendingSignupMeta(user.email);
          const detectedCountry = detectDefaultCountryCode();
          const fresh: UserProfile = {
            uid: user.uid,
            displayName:
              pendingMeta?.displayName ||
              user.displayName ||
              user.email?.split('@')[0] ||
              'Traveler',
            email: user.email || 'user@paysplitr.app',
            country: detectedCountry,
            defaultCurrency: getCurrencyForCountry(detectedCountry),
            themePreference: 'system',
            biometricEnabled: false,
            expenseBiometricEnabled: EXPENSE_BIOMETRIC_DEFAULT_ENABLED,
            notificationsEnabled: false,
            onboardingCompleted: false,
            tutorialSeen: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(userRef, fresh);
          setProfile(fresh);
        }
      } catch (err) {
        if (err instanceof Error && err.message.toLowerCase().includes('permission')) {
          handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
        }
      }
    },
    [setTheme]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAvatarFailed(false);
      setAuthReady(true);
      if (!user) {
        lastAuthedUidRef.current = null;
        setProfile(null);
        setGroups([]);
        setActiveGroupId(null);
        setActiveTab('profile');
        return;
      }

      if (!user.emailVerified) {
        lastAuthedUidRef.current = null;
        setProfile(null);
        setGroups([]);
        setActiveGroupId(null);
        setActiveTab('profile');
        return;
      }

      if (lastAuthedUidRef.current !== user.uid) {
        lastAuthedUidRef.current = user.uid;
        setActiveTab('profile');
      }

      try {
        await bootstrapVerifiedUserProfile(user);
      } catch (err) {
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Unable to load your profile. Please reload or sign in again.'
        );
      }
    });
    return () => unsub();
  }, [bootstrapVerifiedUserProfile]);

  const emitLiveActivityNotification = useCallback(
    async (params: {
      eventKey: string;
      groupId: string;
      tab: 'overview' | 'expenses' | 'analytics' | 'chat' | 'members';
      alertType: 'new_expense' | 'friend_joined' | 'new_message';
      title: string;
      message: string;
      toastText?: string;
    }) => {
      if (!firebaseUser) return;
      if (notifiedEventIdsRef.current.has(params.eventKey)) return;
      notifiedEventIdsRef.current.add(params.eventKey);

      const safeTitle = params.title.trim().slice(0, 140) || 'PaySplitr Update';
      const safeMessage = params.message.trim().slice(0, 400) || 'New activity in your ledger.';

      const isWatchingSameView =
        typeof document !== 'undefined' &&
        !document.hidden &&
        activeViewRef.current.groupId === params.groupId &&
        activeViewRef.current.tab === params.tab;

      const alertId = makeId('alrt');
      setDoc(doc(db, 'users', firebaseUser.uid, 'alerts', alertId), {
        id: alertId,
        userId: firebaseUser.uid,
        groupId: params.groupId,
        alertType: params.alertType,
        title: safeTitle,
        message: safeMessage,
        read: isWatchingSameView,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {
        // Ignore offline/transient alert write failures
      });

      if (profileNotifEnabledRef.current && (!isWatchingSameView || params.alertType !== 'new_message')) {
        void dispatchBrowserNotification(safeTitle, safeMessage, {
          tag: params.eventKey,
          groupId: params.groupId,
          tab: params.tab,
        });
      }

      if (!isWatchingSameView && typeof document !== 'undefined' && !document.hidden) {
        showToast(params.toastText || `${safeTitle}: ${safeMessage}`);
      }
    },
    [firebaseUser, showToast]
  );

  // Real-time groups listener (also detects friends & group members joining)
  useEffect(() => {
    groupsNotifHydratedRef.current = false;
    knownGroupsMapRef.current.clear();

    if (!firebaseUser || !firebaseUser.emailVerified || !profile) return;
    const q = query(
      collection(db, 'groups'),
      where('memberUids', 'array-contains', firebaseUser.uid)
    );
    const unsub = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snapshot) => {
        const list = snapshot.docs.map((d) => d.data() as ExpenseGroup);
        list.sort((a, b) => a.name.localeCompare(b.name));
        setGroups(list);
        setHasPendingSync(snapshot.metadata.hasPendingWrites);
        setActiveGroupId((prev) => {
          if (prev && list.some((g) => g.id === prev)) return prev;
          const firstActive = list.find((g) => !g.archived);
          return firstActive?.id ?? list[0]?.id ?? null;
        });

        if (!groupsNotifHydratedRef.current) {
          list.forEach((grp) => {
            knownGroupsMapRef.current.set(grp.id, {
              memberUids: [...(grp.memberUids || [])],
              name: grp.name,
              kind: grp.kind,
            });
          });
          groupsNotifHydratedRef.current = true;
          return;
        }

        if (!snapshot.metadata.hasPendingWrites) {
          for (const grp of list) {
            const prev = knownGroupsMapRef.current.get(grp.id);
            if (!prev) {
              if (grp.ownerId !== firebaseUser.uid) {
                if (grp.kind === 'direct') {
                  const friendName = grp.ownerDisplayName || grp.name || 'A friend';
                  void emitLiveActivityNotification({
                    eventKey: `friend_connected:${grp.id}`,
                    groupId: grp.id,
                    tab: 'overview',
                    alertType: 'friend_joined',
                    title: 'New Friend Joined',
                    message: `${friendName} added you to Friends on PaySplitr.`,
                    toastText: `${friendName} joined your Friends list`,
                  });
                } else {
                  void emitLiveActivityNotification({
                    eventKey: `group_added:${grp.id}`,
                    groupId: grp.id,
                    tab: 'members',
                    alertType: 'friend_joined',
                    title: `Joined ${grp.name}`,
                    message: `You are now a member of ${grp.name}.`,
                  });
                }
              }
            } else {
              const newlyAddedUids = (grp.memberUids || []).filter(
                (u) => !prev.memberUids.includes(u) && u !== firebaseUser.uid
              );
              for (const joinedUid of newlyAddedUids) {
                const eventKey = `member_joined:${grp.id}:${joinedUid}`;
                if (notifiedEventIdsRef.current.has(eventKey)) continue;
                (async () => {
                  let joinedName =
                    grp.kind === 'direct' ? grp.peerDisplayName || grp.name : 'A new friend';
                  try {
                    const mSnap = await getDocs(
                      query(
                        collection(db, 'groups', grp.id, 'members'),
                        where('groupMemberUids', 'array-contains', firebaseUser.uid)
                      )
                    );
                    const match = mSnap.docs
                      .map((d) => d.data() as GroupMember)
                      .find((m) => m.uid === joinedUid);
                    if (match?.displayName) {
                      joinedName = match.displayName;
                    }
                  } catch {
                    // Fallback to group display label
                  }
                  const grpLabel = grp.kind === 'direct' ? 'Friends' : grp.name;
                  void emitLiveActivityNotification({
                    eventKey,
                    groupId: grp.id,
                    tab: 'members',
                    alertType: 'friend_joined',
                    title: `Friend Joined ${grpLabel}`,
                    message: `${joinedName} joined ${grp.kind === 'direct' ? 'your Friends ledger' : grp.name}.`,
                    toastText: `${joinedName} joined ${grpLabel}`,
                  });
                })();
              }
            }
          }
        }

        const nextKnown = new Map<
          string,
          { memberUids: string[]; name: string; kind: ExpenseGroup['kind'] }
        >();
        list.forEach((grp) => {
          nextKnown.set(grp.id, {
            memberUids: [...(grp.memberUids || [])],
            name: grp.name,
            kind: grp.kind,
          });
        });
        knownGroupsMapRef.current = nextKnown;
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'groups')
    );
    return () => unsub();
  }, [firebaseUser, profile, emitLiveActivityNotification]);

  const watchedNotificationGroupIdsKey = useMemo(
    () =>
      groups
        .filter((g) => !g.archived)
        .slice(0, 15)
        .map((g) => g.id)
        .sort()
        .join(','),
    [groups]
  );

  // Real-time cross-group push notification listeners for new expenses & chat messages
  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified || !watchedNotificationGroupIdsKey) return;
    const groupIds = watchedNotificationGroupIdsKey.split(',').filter(Boolean);
    const unsubs: Array<() => void> = [];

    const resolveGroupLabel = (gid: string): string => {
      const grp = groupsRef.current.find((g) => g.id === gid);
      if (!grp) return 'PaySplitr';
      if (grp.kind === 'direct') {
        const opp = directOppositeNamesRef.current[gid];
        if (opp) return opp;
        return grp.ownerId === firebaseUser.uid
          ? grp.peerDisplayName || grp.name
          : grp.ownerDisplayName || grp.name;
      }
      return grp.name;
    };

    for (const gid of groupIds) {
      // Watch newly added expenses in this group
      let expInitialized = false;
      const seenExpIds = new Set<string>();
      const expQ = query(
        collection(db, 'groups', gid, 'expenses'),
        where('groupMemberUids', 'array-contains', firebaseUser.uid)
      );
      unsubs.push(
        onSnapshot(
          expQ,
          (snap) => {
            if (!expInitialized) {
              snap.docs.forEach((d) => seenExpIds.add(d.id));
              expInitialized = true;
              return;
            }
            for (const change of snap.docChanges()) {
              if (change.type !== 'added') continue;
              if (change.doc.metadata.hasPendingWrites) continue;
              if (seenExpIds.has(change.doc.id)) continue;
              seenExpIds.add(change.doc.id);

              const exp = change.doc.data() as GroupExpense;
              if (exp.createdBy === firebaseUser.uid) continue;

              const createdObj = exp.createdAt as { toMillis?: () => number } | undefined;
              if (
                createdObj &&
                typeof createdObj.toMillis === 'function' &&
                createdObj.toMillis() < sessionStartMsRef.current - 15000
              ) {
                continue;
              }

              (async () => {
                let expenseTitle = exp.title || exp.fallbackTitle || 'New expense';
                if (!exp.title && exp.encryptedPayload && exp.encryptedIv) {
                  try {
                    const keyB64 = await getGroupKeyLocally(gid);
                    if (keyB64) {
                      const imported = await importGroupKeyFromBase64(keyB64);
                      const plain = await decryptPayload<EncryptedExpenseData>(
                        imported.key,
                        exp.encryptedPayload,
                        exp.encryptedIv
                      );
                      if (plain?.title) expenseTitle = plain.title;
                    }
                  } catch {
                    // Fallback to fallbackTitle
                  }
                }
                const groupLabel = resolveGroupLabel(gid);
                const formatted = formatMoney(exp.amount, exp.currency);
                void emitLiveActivityNotification({
                  eventKey: `exp:${exp.id}`,
                  groupId: gid,
                  tab: 'expenses',
                  alertType: 'new_expense',
                  title: `New Expense · ${groupLabel}`,
                  message: `${expenseTitle} (${formatted})`,
                  toastText: `New expense in ${groupLabel}: ${expenseTitle} (${formatted})`,
                });
              })();
            }
          },
          () => {
            // Silently ignore transient listener errors on background groups
          }
        )
      );

      // Watch newly received chat messages in this group
      let msgInitialized = false;
      const seenMsgIds = new Set<string>();
      const msgQ = query(
        collection(db, 'groups', gid, 'messages'),
        where('groupMemberUids', 'array-contains', firebaseUser.uid),
        limit(250)
      );
      unsubs.push(
        onSnapshot(
          msgQ,
          (snap) => {
            if (!msgInitialized) {
              snap.docs.forEach((d) => seenMsgIds.add(d.id));
              msgInitialized = true;
              return;
            }
            for (const change of snap.docChanges()) {
              if (change.type !== 'added') continue;
              if (change.doc.metadata.hasPendingWrites) continue;
              if (seenMsgIds.has(change.doc.id)) continue;
              seenMsgIds.add(change.doc.id);

              const msg = change.doc.data() as GroupMessage;
              if (msg.senderUid === firebaseUser.uid) continue;
              if (msg.sentAtMs < sessionStartMsRef.current - 15000) continue;

              const groupLabel = resolveGroupLabel(gid);
              const preview = msg.text.length > 140 ? `${msg.text.slice(0, 137)}...` : msg.text;
              void emitLiveActivityNotification({
                eventKey: `msg:${msg.id}`,
                groupId: gid,
                tab: 'chat',
                alertType: 'new_message',
                title: `${msg.senderName} · ${groupLabel}`,
                message: preview,
                toastText: `${msg.senderName}: ${preview.slice(0, 60)}`,
              });
            }
          },
          () => {
            // Silently ignore transient listener errors on background groups
          }
        )
      );
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [firebaseUser, watchedNotificationGroupIdsKey, emitLiveActivityNotification]);

  // Real-time alerts listener
  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified || !profile) return;
    const q = query(
      collection(db, 'users', firebaseUser.uid, 'alerts'),
      orderBy('createdAt', 'desc')
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setAlerts(snap.docs.map((d) => d.data() as UserAlert));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${firebaseUser.uid}/alerts`)
    );
    return () => unsub();
  }, [firebaseUser, profile]);

  const activeGroup = useMemo(
    () => groups.find((g) => g.id === activeGroupId) || null,
    [groups, activeGroupId]
  );

  // Real-time active group subcollections
  useEffect(() => {
    setMembers([]);
    setRawExpenses([]);
    setDecryptedExpenses([]);
    setRawSettlements([]);
    setDecryptedSettlements([]);
    setMessages([]);

    if (!firebaseUser || !activeGroupId) {
      return;
    }

    const membersQ = query(
      collection(db, 'groups', activeGroupId, 'members'),
      where('groupMemberUids', 'array-contains', firebaseUser.uid)
    );
    const expensesQ = query(
      collection(db, 'groups', activeGroupId, 'expenses'),
      where('groupMemberUids', 'array-contains', firebaseUser.uid)
    );
    const settlementsQ = query(
      collection(db, 'groups', activeGroupId, 'settlements'),
      where('groupMemberUids', 'array-contains', firebaseUser.uid)
    );
    const messagesQ = query(
      collection(db, 'groups', activeGroupId, 'messages'),
      where('groupMemberUids', 'array-contains', firebaseUser.uid),
      limit(250)
    );

    const unsubM = onSnapshot(
      membersQ,
      (snap) => setMembers(snap.docs.map((d) => d.data() as GroupMember)),
      (err) => handleFirestoreError(err, OperationType.LIST, `groups/${activeGroupId}/members`)
    );

    const unsubE = onSnapshot(
      expensesQ,
      { includeMetadataChanges: true },
      (snap) => {
        setHasPendingSync(snap.metadata.hasPendingWrites);
        const items = snap.docs.map((d) => ({
          ...(d.data() as GroupExpense),
          hasPendingWrites: d.metadata.hasPendingWrites,
        }));
        items.sort((a, b) => b.expenseDate.localeCompare(a.expenseDate));
        setRawExpenses(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `groups/${activeGroupId}/expenses`)
    );

    const unsubS = onSnapshot(
      settlementsQ,
      { includeMetadataChanges: true },
      (snap) => {
        const items = snap.docs.map((d) => ({
          ...(d.data() as GroupSettlement),
          hasPendingWrites: d.metadata.hasPendingWrites,
        }));
        setRawSettlements(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `groups/${activeGroupId}/settlements`)
    );

    const unsubMsg = onSnapshot(
      messagesQ,
      { includeMetadataChanges: true },
      (snap) => {
        const items = snap.docs.map((d) => ({
          ...(d.data() as GroupMessage),
          hasPendingWrites: d.metadata.hasPendingWrites,
        }));
        items.sort((a, b) => a.sentAtMs - b.sentAtMs);
        setMessages(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `groups/${activeGroupId}/messages`)
    );

    return () => {
      unsubM();
      unsubE();
      unsubS();
      unsubMsg();
    };
  }, [firebaseUser, activeGroupId]);

  // Sync groupMemberUids across all owned groups when new members join via invite,
  // and clean up 1-to-1 placeholder companion once the real peer joins
  useEffect(() => {
    if (!firebaseUser || groups.length === 0) return;
    const ownedMulti = groups.filter(
      (g) => g.ownerId === firebaseUser.uid && g.memberUids.length > 1
    );
    for (const grp of ownedMulti) {
      const sig = [...grp.memberUids].sort().join(',');
      if (syncedOwnedGroupSigRef.current.get(grp.id) === sig) continue;
      syncedOwnedGroupSigRef.current.set(grp.id, sig);

      (async () => {
        try {
          const [mSnap, eSnap, sSnap, msgSnap] = await Promise.all([
            getDocs(
              query(
                collection(db, 'groups', grp.id, 'members'),
                where('groupMemberUids', 'array-contains', firebaseUser.uid)
              )
            ),
            getDocs(
              query(
                collection(db, 'groups', grp.id, 'expenses'),
                where('groupMemberUids', 'array-contains', firebaseUser.uid)
              )
            ),
            getDocs(
              query(
                collection(db, 'groups', grp.id, 'settlements'),
                where('groupMemberUids', 'array-contains', firebaseUser.uid)
              )
            ),
            getDocs(
              query(
                collection(db, 'groups', grp.id, 'messages'),
                where('groupMemberUids', 'array-contains', firebaseUser.uid)
              )
            ),
          ]);

          const hasAllUids = (arr: string[]) =>
            arr.length === grp.memberUids.length && grp.memberUids.every((u) => arr.includes(u));

          const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

          mSnap.docs.forEach((d) => {
            const m = d.data() as GroupMember;
            if (!hasAllUids(m.groupMemberUids || [])) {
              ops.push((b) =>
                b.update(d.ref, { groupMemberUids: grp.memberUids, updatedAt: serverTimestamp() })
              );
            }
          });
          eSnap.docs.forEach((d) => {
            const e = d.data() as GroupExpense;
            if (!hasAllUids(e.groupMemberUids || [])) {
              ops.push((b) =>
                b.update(d.ref, { groupMemberUids: grp.memberUids, updatedAt: serverTimestamp() })
              );
            }
          });
          sSnap.docs.forEach((d) => {
            const s = d.data() as GroupSettlement;
            if (!hasAllUids(s.groupMemberUids || [])) {
              ops.push((b) => b.update(d.ref, { groupMemberUids: grp.memberUids }));
            }
          });
          msgSnap.docs.forEach((d) => {
            const msg = d.data() as GroupMessage;
            if (!hasAllUids(msg.groupMemberUids || [])) {
              ops.push((b) => b.update(d.ref, { groupMemberUids: grp.memberUids }));
            }
          });

          // If this is a 1-to-1 direct ledger and the real peer has joined, merge placeholder companion
          if (grp.kind === 'direct') {
            const allMembers = mSnap.docs.map((d) => d.data() as GroupMember);
            const joinedPeer = allMembers.find(
              (m) => m.uid && m.uid !== grp.ownerId
            );
            const placeholder = allMembers.find(
              (m) => !m.uid && m.role === 'companion' && m.createdBy === grp.ownerId
            );
            if (joinedPeer && placeholder) {
              const allSettlements = sSnap.docs.map((d) => d.data() as GroupSettlement);
              const usedInSettlement = allSettlements.some(
                (s) => s.fromMemberId === placeholder.id || s.toMemberId === placeholder.id
              );
              eSnap.docs.forEach((d) => {
                const exp = d.data() as GroupExpense;
                const nextSplits = { ...(exp.splits || {}) };
                let changed = false;
                if (placeholder.id in nextSplits) {
                  nextSplits[joinedPeer.id] = Number(
                    ((nextSplits[joinedPeer.id] || 0) + nextSplits[placeholder.id]).toFixed(2)
                  );
                  delete nextSplits[placeholder.id];
                  changed = true;
                }
                const nextPaidBy =
                  exp.paidByMemberId === placeholder.id ? joinedPeer.id : exp.paidByMemberId;
                if (nextPaidBy !== exp.paidByMemberId) changed = true;
                if (changed) {
                  ops.push((b) =>
                    b.update(d.ref, {
                      paidByMemberId: nextPaidBy,
                      splits: nextSplits,
                      groupMemberUids: grp.memberUids,
                      updatedAt: serverTimestamp(),
                    })
                  );
                }
              });
              if (!usedInSettlement) {
                ops.push((b) =>
                  b.delete(doc(db, 'groups', grp.id, 'members', placeholder.id))
                );
              }
            }
          }

          for (let i = 0; i < ops.length; i += 400) {
            const batch = writeBatch(db);
            ops.slice(i, i + 400).forEach((fn) => fn(batch));
            await batch.commit();
          }
        } catch {
          syncedOwnedGroupSigRef.current.delete(grp.id);
        }
      })();
    }
  }, [firebaseUser, groups]);

  // Also sync any newly added docs in the active group if owner sees stale groupMemberUids
  useEffect(() => {
    if (!firebaseUser || !activeGroup || activeGroup.ownerId !== firebaseUser.uid) return;
    const targetLen = activeGroup.memberUids.length;
    const staleMembers = members.filter((m) => m.groupMemberUids.length !== targetLen);
    const staleExpenses = rawExpenses.filter((e) => e.groupMemberUids.length !== targetLen);
    const staleSettlements = rawSettlements.filter((s) => s.groupMemberUids.length !== targetLen);
    const staleMessages = messages.filter((msg) => msg.groupMemberUids.length !== targetLen);

    const directPlaceholder =
      activeGroup.kind === 'direct'
        ? members.find((m) => !m.uid && m.role === 'companion' && m.createdBy === activeGroup.ownerId)
        : undefined;
    const directJoinedPeer =
      activeGroup.kind === 'direct'
        ? members.find((m) => m.uid && m.uid !== activeGroup.ownerId)
        : undefined;

    if (
      staleMembers.length +
        staleExpenses.length +
        staleSettlements.length +
        staleMessages.length ===
        0 &&
      !(directPlaceholder && directJoinedPeer)
    ) {
      return;
    }

    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
    staleMembers.forEach((m) => {
      ops.push((b) =>
        b.update(doc(db, 'groups', activeGroup.id, 'members', m.id), {
          groupMemberUids: activeGroup.memberUids,
          updatedAt: serverTimestamp(),
        })
      );
    });
    staleExpenses.forEach((e) => {
      ops.push((b) =>
        b.update(doc(db, 'groups', activeGroup.id, 'expenses', e.id), {
          groupMemberUids: activeGroup.memberUids,
          updatedAt: serverTimestamp(),
        })
      );
    });
    staleSettlements.forEach((s) => {
      ops.push((b) =>
        b.update(doc(db, 'groups', activeGroup.id, 'settlements', s.id), {
          groupMemberUids: activeGroup.memberUids,
        })
      );
    });
    staleMessages.forEach((msg) => {
      ops.push((b) =>
        b.update(doc(db, 'groups', activeGroup.id, 'messages', msg.id), {
          groupMemberUids: activeGroup.memberUids,
        })
      );
    });

    if (directPlaceholder && directJoinedPeer) {
      const usedInSettlement = rawSettlements.some(
        (s) => s.fromMemberId === directPlaceholder.id || s.toMemberId === directPlaceholder.id
      );
      rawExpenses.forEach((exp) => {
        const nextSplits = { ...(exp.splits || {}) };
        let changed = false;
        if (directPlaceholder.id in nextSplits) {
          nextSplits[directJoinedPeer.id] = Number(
            ((nextSplits[directJoinedPeer.id] || 0) + nextSplits[directPlaceholder.id]).toFixed(2)
          );
          delete nextSplits[directPlaceholder.id];
          changed = true;
        }
        const nextPaidBy =
          exp.paidByMemberId === directPlaceholder.id ? directJoinedPeer.id : exp.paidByMemberId;
        if (nextPaidBy !== exp.paidByMemberId) changed = true;
        if (changed) {
          ops.push((b) =>
            b.update(doc(db, 'groups', activeGroup.id, 'expenses', exp.id), {
              paidByMemberId: nextPaidBy,
              splits: nextSplits,
              groupMemberUids: activeGroup.memberUids,
              updatedAt: serverTimestamp(),
            })
          );
        }
      });
      if (!usedInSettlement) {
        ops.push((b) =>
          b.delete(doc(db, 'groups', activeGroup.id, 'members', directPlaceholder.id))
        );
      }
    }

    (async () => {
      for (let i = 0; i < ops.length; i += 400) {
        const batch = writeBatch(db);
        ops.slice(i, i + 400).forEach((fn) => fn(batch));
        await batch.commit().catch(() => {});
      }
    })();
  }, [firebaseUser, activeGroup, members, rawExpenses, rawSettlements, messages]);

  // Keep the current user's member document photoUrl in sync for the active group
  useEffect(() => {
    if (!firebaseUser || !activeGroup || !profile) return;
    const desiredPhotoUrl = (profile.photoUrl || firebaseUser.photoURL || '').slice(0, 65536);
    if (!desiredPhotoUrl) return;
    const myMember = members.find((m) => m.uid === firebaseUser.uid);
    if (!myMember || (myMember.photoUrl || '') === desiredPhotoUrl) return;
    updateDoc(doc(db, 'groups', activeGroup.id, 'members', myMember.id), {
      photoUrl: desiredPhotoUrl,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }, [firebaseUser, activeGroup, profile, members]);

  // Resolve expense titles/notes & settlement memos (plaintext first, with graceful legacy decrypt fallback)
  useEffect(() => {
    let active = true;
    async function resolveRecords() {
      if (!activeGroupId) {
        if (active) {
          setDecryptedExpenses([]);
          setDecryptedSettlements([]);
        }
        return;
      }

      const needsLegacyKey =
        rawExpenses.some((e) => !e.title && e.encryptedPayload && e.encryptedIv) ||
        rawSettlements.some((s) => !s.memo && s.encryptedMemo && s.encryptedMemoIv);

      let cryptoKey: CryptoKey | null = null;
      if (needsLegacyKey) {
        const rawKey = await getGroupKeyLocally(activeGroupId);
        if (rawKey) {
          try {
            cryptoKey = (await importGroupKeyFromBase64(rawKey)).key;
          } catch {
            cryptoKey = null;
          }
        }
      }

      const decExps: DecryptedExpense[] = await Promise.all(
        rawExpenses.map(async (exp) => {
          if (exp.title) {
            return {
              ...exp,
              title: exp.title,
              notes: exp.notes,
              merchant: exp.merchant,
              isDecrypted: true,
            };
          }
          if (cryptoKey && exp.encryptedPayload && exp.encryptedIv) {
            try {
              const plain = await decryptPayload<EncryptedExpenseData>(
                cryptoKey,
                exp.encryptedPayload,
                exp.encryptedIv
              );
              return {
                ...exp,
                title: plain.title || exp.fallbackTitle,
                notes: plain.notes,
                merchant: plain.merchant,
                isDecrypted: true,
              };
            } catch {
              // Legacy key mismatch fallback
            }
          }
          return {
            ...exp,
            title: exp.fallbackTitle,
            isDecrypted: true,
          };
        })
      );

      const decSetts: DecryptedSettlement[] = await Promise.all(
        rawSettlements.map(async (st) => {
          if (st.memo) {
            return { ...st, memo: st.memo };
          }
          if (cryptoKey && st.encryptedMemo && st.encryptedMemoIv) {
            try {
              const plain = await decryptPayload<{ memo: string }>(
                cryptoKey,
                st.encryptedMemo,
                st.encryptedMemoIv
              );
              return { ...st, memo: plain.memo };
            } catch {
              return st;
            }
          }
          return st;
        })
      );

      if (active) {
        setDecryptedExpenses(decExps);
        setDecryptedSettlements(decSetts);
      }
    }
    resolveRecords();
    return () => {
      active = false;
    };
  }, [activeGroupId, rawExpenses, rawSettlements]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');

      if (e.key === 'Escape') {
        setShowExpenseSheet(false);
        setSettlingDebt(null);
        setShowGroupModal(false);
        setShowInviteIndividualModal(false);
        setShowAlertsDrawer(false);
        setMobileSidebarOpen(false);
        setGroupPendingDelete(null);
        return;
      }
      if (isTyping) return;
      if (e.key.toLowerCase() === 'n' && activeGroup) {
        e.preventDefault();
        setEditingExpense(null);
        setShowExpenseSheet(true);
      } else if (e.key === '/' && activeGroup) {
        e.preventDefault();
        setActiveTab('expenses');
        setTimeout(() => searchInputRef.current?.focus(), 60);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeGroup]);

  const accountCurrency: CurrencyCode = profile?.defaultCurrency || 'INR';
  const activeDisplayCurrency: CurrencyCode = activeGroup
    ? profile?.groupCurrencies?.[activeGroup.id] || activeGroup.baseCurrency || accountCurrency
    : accountCurrency;

  const pinnedGroupIds = useMemo(
    () => (Array.isArray(profile?.pinnedGroupIds) ? profile.pinnedGroupIds : []),
    [profile?.pinnedGroupIds]
  );
  const pinnedGroupSet = useMemo(() => new Set(pinnedGroupIds), [pinnedGroupIds]);

  const sortWithPinnedFirst = useCallback(
    (list: ExpenseGroup[]) => {
      if (pinnedGroupIds.length === 0) return list;
      return [...list].sort((a, b) => {
        const aIdx = pinnedGroupIds.indexOf(a.id);
        const bIdx = pinnedGroupIds.indexOf(b.id);
        const aPinned = aIdx !== -1;
        const bPinned = bIdx !== -1;
        if (aPinned && bPinned) return aIdx - bIdx;
        if (aPinned) return -1;
        if (bPinned) return 1;
        return 0;
      });
    },
    [pinnedGroupIds]
  );

  // Backfill opposite user's display name for pre-existing 1-to-1 non-group threads
  useEffect(() => {
    if (!firebaseUser || groups.length === 0) return;
    const directMissing = groups.filter((grp) => {
      if (grp.kind !== 'direct') return false;
      if (fetchedDirectNameIdsRef.current.has(grp.id)) return false;
      const alreadyHasOpposite =
        grp.ownerId === firebaseUser.uid ? !!grp.peerDisplayName : !!grp.ownerDisplayName;
      return !alreadyHasOpposite;
    });
    if (directMissing.length === 0) return;

    let cancelled = false;
    directMissing.forEach((grp) => fetchedDirectNameIdsRef.current.add(grp.id));

    Promise.all(
      directMissing.map(async (grp) => {
        try {
          const mSnap = await getDocs(
            query(
              collection(db, 'groups', grp.id, 'members'),
              where('groupMemberUids', 'array-contains', firebaseUser.uid)
            )
          );
          const list = mSnap.docs.map((d) => d.data() as GroupMember);
          const joinedOpposite = list.find((m) => m.uid && m.uid !== firebaseUser.uid);
          const fallbackOpposite = list.find((m) => m.uid !== firebaseUser.uid);
          const resolved = (joinedOpposite || fallbackOpposite)?.displayName;
          return resolved ? ([grp.id, resolved] as const) : null;
        } catch {
          return null;
        }
      })
    ).then((pairs) => {
      if (cancelled) return;
      const updates: Record<string, string> = {};
      for (const pair of pairs) {
        if (pair) updates[pair[0]] = pair[1];
      }
      if (Object.keys(updates).length > 0) {
        setDirectOppositeNames((prev) => ({ ...prev, ...updates }));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [firebaseUser, groups]);

  const activeSharedGroups = useMemo(
    () => sortWithPinnedFirst(groups.filter((g) => !g.archived && g.kind !== 'direct')),
    [groups, sortWithPinnedFirst]
  );
  const activeDirectContacts = useMemo(
    () => sortWithPinnedFirst(groups.filter((g) => !g.archived && g.kind === 'direct')),
    [groups, sortWithPinnedFirst]
  );
  const archivedGroups = useMemo(() => groups.filter((g) => !!g.archived), [groups]);

  const getGroupDisplayName = useCallback(
    (grp: ExpenseGroup) => {
      if (grp.kind === 'direct' && firebaseUser) {
        if (grp.id === activeGroupId && members.length > 0) {
          const joinedOpposite = members.find((m) => m.uid && m.uid !== firebaseUser.uid);
          if (joinedOpposite?.displayName) return joinedOpposite.displayName;
          const fallbackOpposite = members.find((m) => m.uid !== firebaseUser.uid);
          if (fallbackOpposite?.displayName) return fallbackOpposite.displayName;
        }
        if (directOppositeNames[grp.id]) {
          return directOppositeNames[grp.id];
        }
        if (grp.ownerId !== firebaseUser.uid) {
          return grp.ownerDisplayName || grp.name;
        }
        return grp.peerDisplayName || grp.name;
      }
      return grp.name;
    },
    [firebaseUser, activeGroupId, members, directOppositeNames]
  );

  const activeGroupDisplayName = activeGroup ? getGroupDisplayName(activeGroup) : '';

  const currentUserMember = useMemo(
    () => members.find((m) => m.uid === firebaseUser?.uid) || members[0],
    [members, firebaseUser]
  );

  const balances = useMemo(
    () => computeGroupBalances(members, decryptedExpenses, rawSettlements),
    [members, decryptedExpenses, rawSettlements]
  );

  const simplifiedDebts = useMemo(
    () => simplifyDebts(balances, members),
    [balances, members]
  );

  const totalGroupSpendBase = useMemo(
    () => decryptedExpenses.reduce((sum, e) => sum + e.baseAmount, 0),
    [decryptedExpenses]
  );

  // Automatic 80% / 100% Budget Threshold Alert Engine
  useEffect(() => {
    if (!firebaseUser || !activeGroup || activeGroup.budgetLimit <= 0) return;
    if (decryptedExpenses.length === 0) return;
    if (decryptedExpenses.some((e) => e.groupId !== activeGroup.id)) return;
    const ratio = totalGroupSpendBase / activeGroup.budgetLimit;
    const checkThreshold = async (threshold: 80 | 100, alertType: 'budget_80' | 'budget_100') => {
      const key = `${activeGroup.id}_${alertType}`;
      if (firedBudgetAlertRef.current.has(key)) return;
      const alreadyExists = alerts.some(
        (a) => a.groupId === activeGroup.id && a.alertType === alertType
      );
      if (alreadyExists) {
        firedBudgetAlertRef.current.add(key);
        return;
      }
      firedBudgetAlertRef.current.add(key);

      const alertId = makeId('alrt');
      const title =
        threshold === 100
          ? `${activeGroup.name} exceeded 100% of budget`
          : `${activeGroup.name} reached 80% of budget`;
      const message = `Total spend is ${formatMoney(
        totalGroupSpendBase,
        activeGroup.baseCurrency
      )} against your ${formatMoney(activeGroup.budgetLimit, activeGroup.baseCurrency)} cap.`;

      try {
        await setDoc(doc(db, 'users', firebaseUser.uid, 'alerts', alertId), {
          id: alertId,
          userId: firebaseUser.uid,
          groupId: activeGroup.id,
          alertType,
          title,
          message,
          read: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        if (profile?.notificationsEnabled) {
          dispatchBrowserNotification(title, message);
        }
      } catch {
        // Ignore offline/dup write
      }
    };

    if (ratio >= 1) {
      checkThreshold(100, 'budget_100');
    } else if (ratio >= 0.8) {
      checkThreshold(80, 'budget_80');
    }
  }, [firebaseUser, activeGroup, totalGroupSpendBase, alerts, profile?.notificationsEnabled]);

  const discoverAccountByPhone = useCallback(
    async (
      e164Phone: string
    ): Promise<{ entry: PhoneRegistryEntry; email: string | null } | null> => {
      const phoneHash = await hashPhoneNumber(e164Phone);
      let backendChecked = false;

      try {
        const resp = await fetch(buildApiUrl('/api/auth/phone-lookup'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phoneHash }),
        });
        const contentType = resp.headers.get('content-type') || '';
        const isJson = contentType.includes('application/json');

        if (resp.status === 429 && isJson) {
          const errPayload = (await resp.json().catch(() => ({}))) as { error?: string };
          throw new Error(
            errPayload.error || 'Too many phone lookup attempts. Please wait a few minutes.'
          );
        }

        if (resp.ok && isJson) {
          backendChecked = true;
          const payload = (await resp.json()) as {
            found?: boolean;
            entry?: PhoneRegistryEntry;
          };
          if (!payload.found || !payload.entry) {
            return null;
          }
          const entry = payload.entry;
          const email = await decryptEmailFromPhoneRegistry(
            e164Phone,
            entry.encryptedEmail,
            entry.encryptedEmailIv
          );
          return { entry, email };
        }
      } catch (err) {
        if (err instanceof Error && err.message.includes('Too many phone lookup attempts')) {
          throw err;
        }
        // Backend unreachable or static-only hosting; fall through carefully
      }

      if (!backendChecked) {
        try {
          const snap = await getDoc(doc(db, 'phoneRegistry', phoneHash));
          if (!snap.exists()) return null;
          const entry = snap.data() as PhoneRegistryEntry;
          const email = await decryptEmailFromPhoneRegistry(
            e164Phone,
            entry.encryptedEmail,
            entry.encryptedEmailIv
          );
          return { entry, email };
        } catch {
          if (getApiBaseUrl()) {
            throw new Error(
              'Phone lookup service is currently unavailable. Please sign in with your email address.'
            );
          }
          throw new Error(
            'Pre-login phone lookup requires the PaySplitr backend API. Sign in with your email address instead.'
          );
        }
      }

      return null;
    },
    []
  );

  const sendBrandedOrFirebaseVerificationEmail = async (user: User): Promise<void> => {
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch(buildApiUrl('/api/auth/email-verification/send'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ displayName: user.displayName || '' }),
      });
      if (resp.status === 429) {
        const errData = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Please wait before requesting another verification email.');
      }
      const data = (await resp.json().catch(() => ({}))) as { sent?: boolean };
      if (resp.ok && data.sent) {
        return;
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('Please wait')) {
        throw err;
      }
    }
    await sendEmailVerification(user);
  };

  const sendBrandedOrFirebasePasswordResetEmail = useCallback(async (email: string): Promise<void> => {
    const cleanEmail = email.trim().toLowerCase();
    try {
      const appBaseUrl = `${window.location.origin}${window.location.pathname}`;
      const resp = await fetch(buildApiUrl('/api/auth/password-reset/send'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: cleanEmail, appBaseUrl }),
      });
      if (resp.status === 429 || resp.status === 400) {
        const errData = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(
          errData.error || 'Please wait before requesting another password reset email.'
        );
      }
      const data = (await resp.json().catch(() => ({}))) as { sent?: boolean };
      if (resp.ok && data.sent) {
        return;
      }
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('Please wait') ||
          err.message.includes('Too many') ||
          err.message.includes('valid email'))
      ) {
        throw err;
      }
    }
    await sendPasswordResetEmail(auth, cleanEmail);
  }, []);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (cred.user && !cred.user.emailVerified) {
        await sendBrandedOrFirebaseVerificationEmail(cred.user).catch(() => {});
      }
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err));
    }
  };

  const handleCredentialSignIn = async (
    identifier: LoginIdentifierPayload,
    password: string
  ): Promise<CredentialSignInOutcome> => {
    setAuthError(null);
    if (identifier.type === 'phone') {
      let discovered: { entry: PhoneRegistryEntry; email: string | null } | null = null;
      try {
        discovered = await discoverAccountByPhone(identifier.phoneNumber);
      } catch (err) {
        return {
          ok: false,
          message:
            err instanceof Error
              ? err.message
              : 'Unable to look up this phone number right now. Please use your email address.',
        };
      }
      if (!discovered) {
        return {
          ok: false,
          message:
            'No account is linked to this phone number. Create a new account with Google first, or sign in with your email.',
        };
      }
      if (!discovered.email) {
        return {
          ok: false,
          needsPasswordSetup: true,
          maskedEmail: discovered.entry.maskedEmail,
        };
      }
      try {
        await signInWithEmailAndPassword(auth, discovered.email, password);
        return { ok: true };
      } catch (err) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code || '')
            : '';
        if (
          discovered.entry.authMethod === 'google' &&
          (code === 'auth/invalid-credential' ||
            code === 'auth/wrong-password' ||
            code === 'auth/user-not-found')
        ) {
          return {
            ok: false,
            needsPasswordSetup: true,
            maskedEmail: discovered.entry.maskedEmail,
          };
        }
        return {
          ok: false,
          message: formatFirebaseAuthError(err),
        };
      }
    }

    try {
      await signInWithEmailAndPassword(auth, identifier.email.trim(), password);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        message: formatFirebaseAuthError(err),
      };
    }
  };

  const handleEmailSignUp = async (payload: {
    displayName: string;
    phoneNumber: string;
    email: string;
    password: string;
  }): Promise<EmailSignUpOutcome> => {
    setAuthError(null);
    const cleanName = payload.displayName.trim().slice(0, 80);
    const cleanEmail = payload.email.trim().toLowerCase();

    // Enforce unique phone number strictly before creating an auth account
    let existingPhone: { entry: PhoneRegistryEntry; email: string | null } | null = null;
    try {
      existingPhone = await discoverAccountByPhone(payload.phoneNumber);
    } catch (err) {
      return {
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Unable to verify phone number right now. Please try again in a moment.',
      };
    }
    if (existingPhone) {
      return {
        ok: false,
        duplicatePhone: true,
        maskedEmail: existingPhone.entry.maskedEmail,
        message: `This phone number is already linked to another account (${existingPhone.entry.maskedEmail}). No two users can have the same phone number.`,
      };
    }

    try {
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, payload.password);
      if (cleanName) {
        await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
      }
      savePendingSignupMeta({
        email: cleanEmail,
        displayName: cleanName,
        phoneNumber: payload.phoneNumber,
      });
      await sendBrandedOrFirebaseVerificationEmail(cred.user).catch(() => {});
      return { ok: true };
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/email-already-in-use') {
        return {
          ok: false,
          duplicateEmail: true,
          message:
            'An account with this email already exists. Enter your password to sign in or reset your password via email.',
        };
      }
      return {
        ok: false,
        message: formatFirebaseAuthError(err),
      };
    }
  };

  const handleSendPasswordReset = async (
    identifier: LoginIdentifierPayload
  ): Promise<PasswordResetOutcome> => {
    setAuthError(null);
    if (identifier.type === 'phone') {
      let discovered: { entry: PhoneRegistryEntry; email: string | null } | null = null;
      try {
        discovered = await discoverAccountByPhone(identifier.phoneNumber);
      } catch (err) {
        return {
          ok: false,
          message:
            err instanceof Error
              ? err.message
              : 'Unable to look up this phone number right now. Try entering your email address directly.',
        };
      }
      if (!discovered || !discovered.email) {
        return {
          ok: false,
          message:
            'No account with a linked email was found for this phone number. Try entering your email address directly.',
        };
      }
      try {
        await sendBrandedOrFirebasePasswordResetEmail(discovered.email);
        return {
          ok: true,
          maskedEmail: discovered.entry.maskedEmail,
        };
      } catch (err) {
        return {
          ok: false,
          message: formatFirebaseAuthError(err),
        };
      }
    }

    const cleanEmail = identifier.email.trim().toLowerCase();
    try {
      await sendBrandedOrFirebasePasswordResetEmail(cleanEmail);
      return {
        ok: true,
        maskedEmail: cleanEmail,
      };
    } catch (err) {
      return {
        ok: false,
        message: formatFirebaseAuthError(err),
      };
    }
  };

  const handleCheckEmailVerified = async (): Promise<boolean> => {
    const current = auth.currentUser;
    if (!current) return false;
    await current.reload();
    if (!current.emailVerified) return false;
    await current.getIdToken(true);
    setFirebaseUser(current);
    await bootstrapVerifiedUserProfile(current);
    return true;
  };

  const handleResendVerificationEmail = async () => {
    const current = auth.currentUser;
    if (!current) return;
    try {
      await sendBrandedOrFirebaseVerificationEmail(current);
    } catch (err) {
      throw new Error(formatFirebaseAuthError(err));
    }
  };

  const handleCancelUnverifiedSignOut = async () => {
    await signOut(auth);
  };

  const checkPhoneAvailability = useCallback(
    async (e164Phone: string): Promise<PhoneAvailabilityResult> => {
      if (!firebaseUser) {
        return { available: false };
      }
      const phoneHash = await hashPhoneNumber(e164Phone);
      const regRef = doc(db, 'phoneRegistry', phoneHash);
      const snap = await getDoc(regRef);
      if (!snap.exists()) {
        return { available: true };
      }
      const entry = snap.data() as PhoneRegistryEntry;
      if (entry.uid === firebaseUser.uid) {
        return { available: true, existingEntry: entry };
      }
      return { available: false, existingEntry: entry };
    },
    [firebaseUser]
  );

  const claimPhoneNumber = useCallback(
    async (e164Phone: string, overrideAuthMethod?: 'google' | 'password'): Promise<void> => {
      if (!firebaseUser || !firebaseUser.emailVerified) {
        throw new Error('Please verify your email before linking a phone number.');
      }
      const phoneHash = await hashPhoneNumber(e164Phone);
      const regRef = doc(db, 'phoneRegistry', phoneHash);
      const regSnap = await getDoc(regRef);
      if (regSnap.exists()) {
        const existing = regSnap.data() as PhoneRegistryEntry;
        if (existing.uid !== firebaseUser.uid) {
          throw new Error(
            `This phone number is already linked to an existing account (${existing.maskedEmail}). Sign in with your password or reset your password via email.`
          );
        }
      }

      const accountEmail = (firebaseUser.email || profile?.email || '').trim().toLowerCase();
      const maskedEmail = maskEmailAddress(accountEmail);
      const { encryptedEmail, encryptedEmailIv } = await encryptEmailForPhoneRegistry(
        e164Phone,
        accountEmail
      );
      const authMethod: 'google' | 'password' =
        overrideAuthMethod ??
        (firebaseUser.providerData.some((p) => p.providerId === 'password')
          ? 'password'
          : 'google');

      if (regSnap.exists()) {
        await updateDoc(regRef, {
          maskedEmail,
          encryptedEmail,
          encryptedEmailIv,
          authMethod,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(regRef, {
          phoneHash,
          uid: firebaseUser.uid,
          maskedEmail,
          encryptedEmail,
          encryptedEmailIv,
          authMethod,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (profile?.phoneHash && profile.phoneHash !== phoneHash) {
        await deleteDoc(doc(db, 'phoneRegistry', profile.phoneHash)).catch(() => {});
      }

      const userRef = doc(db, 'users', firebaseUser.uid);
      await updateDoc(userRef, {
        phoneNumber: e164Phone,
        phoneHash,
        updatedAt: serverTimestamp(),
      });
      setProfile((prev) => (prev ? { ...prev, phoneNumber: e164Phone, phoneHash } : prev));
    },
    [firebaseUser, profile?.email, profile?.phoneHash]
  );

  const handleRequestPhoneChangeOtp = useCallback(
    async (newE164Phone: string): Promise<boolean> => {
      const current = auth.currentUser;
      if (!current || !current.emailVerified) {
        throw new Error('Please verify your account email before changing your phone number.');
      }

      // Check phone uniqueness before sending OTP
      const availability = await checkPhoneAvailability(newE164Phone);
      if (!availability.available) {
        throw new Error(
          'This phone number is already linked to another account. No two users can have the same phone number.'
        );
      }

      const idToken = await current.getIdToken();
      let resp: Response;
      try {
        resp = await fetch(buildApiUrl('/api/auth/phone-change/request-otp'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ newPhoneNumber: newE164Phone }),
        });
      } catch {
        // Static hosting (e.g., GitHub Pages) has no OTP backend endpoint
        return false;
      }
      const contentType = resp.headers.get('content-type') || '';
      if (resp.status === 404 || !contentType.includes('application/json')) {
        return false;
      }
      const data = (await resp.json().catch(() => ({}))) as { error?: string; sent?: boolean };
      if (!resp.ok || !data.sent) {
        throw new Error(data.error || 'Unable to send verification OTP to your email.');
      }
      return true;
    },
    [checkPhoneAvailability]
  );

  const handleVerifyAndSavePhoneChange = useCallback(
    async (newE164Phone: string, otp: string): Promise<void> => {
      const current = auth.currentUser;
      if (!current || !current.emailVerified) {
        throw new Error('Sign in with a verified email to update your phone number.');
      }

      // Re-verify uniqueness right before final verification & claim
      const availability = await checkPhoneAvailability(newE164Phone);
      if (!availability.available) {
        throw new Error(
          'This phone number is already linked to another account. No two users can have the same phone number.'
        );
      }

      const idToken = await current.getIdToken();
      const resp = await fetch(buildApiUrl('/api/auth/phone-change/verify-otp'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ newPhoneNumber: newE164Phone, otp }),
      });
      const data = (await resp.json().catch(() => ({}))) as { error?: string; verified?: boolean };
      if (!resp.ok || !data.verified) {
        throw new Error(data.error || 'Invalid or expired verification code.');
      }

      await claimPhoneNumber(newE164Phone);
    },
    [checkPhoneAvailability, claimPhoneNumber]
  );

  const handleSetLoginPassword = useCallback(
    async (newPassword: string): Promise<void> => {
      const current = auth.currentUser;
      if (!current || !current.email) {
        throw new Error('Sign in first to configure a login password.');
      }
      const alreadyHasPassword = current.providerData.some((p) => p.providerId === 'password');
      try {
        if (alreadyHasPassword) {
          await updatePassword(current, newPassword);
        } else {
          const cred = EmailAuthProvider.credential(current.email, newPassword);
          await linkWithCredential(current, cred);
        }
        await current.reload();
        setFirebaseUser(auth.currentUser);
        if (profile?.phoneNumber) {
          await claimPhoneNumber(profile.phoneNumber, 'password');
        }
      } catch (err) {
        throw new Error(formatFirebaseAuthError(err));
      }
    },
    [profile?.phoneNumber, claimPhoneNumber]
  );

  const handleSendSelfPasswordReset = useCallback(async (): Promise<void> => {
    const emailToReset = firebaseUser?.email || profile?.email;
    if (!emailToReset) {
      throw new Error('No email address is linked to this account.');
    }
    try {
      await sendBrandedOrFirebasePasswordResetEmail(emailToReset);
    } catch (err) {
      throw new Error(formatFirebaseAuthError(err));
    }
  }, [firebaseUser?.email, profile?.email, sendBrandedOrFirebasePasswordResetEmail]);

  const handleSwitchToExistingPhoneAccount = async (e164Phone: string, password: string) => {
    const outcome = await handleCredentialSignIn(
      { type: 'phone', phoneNumber: e164Phone },
      password
    );
    if (!outcome.ok) {
      if (outcome.needsPasswordSetup && outcome.maskedEmail) {
        throw new Error(
          `Account (${outcome.maskedEmail}) uses Google sign-in and has no password set yet. Use "Switch Google Account" or click "Forgot password?" to set one via email.`
        );
      }
      throw new Error(outcome.message || 'Sign in failed.');
    }
    showToast('Signed in to your existing account');
  };

  const handleSendPhonePasswordReset = async (e164Phone: string): Promise<string> => {
    const res = await handleSendPasswordReset({ type: 'phone', phoneNumber: e164Phone });
    if (!res.ok) {
      throw new Error(res.message || 'Unable to send password reset email.');
    }
    return res.maskedEmail || 'your email';
  };

  const handleSwitchToExistingGoogleAccount = async () => {
    try {
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      throw new Error(formatFirebaseAuthError(err));
    }
  };

  const handleUpdateProfile = async (patch: Partial<UserProfile>) => {
    if (!firebaseUser) return;
    const ref = doc(db, 'users', firebaseUser.uid);
    try {
      await updateDoc(ref, {
        ...patch,
        updatedAt: serverTimestamp(),
      });
      setProfile((prev) => (prev ? { ...prev, ...patch } : prev));
      if (patch.photoUrl !== undefined) {
        const syncedPhotoUrl = (patch.photoUrl || firebaseUser.photoURL || '').slice(0, 65536);
        Promise.all(
          groups.map(async (grp) => {
            try {
              const mSnap = await getDocs(
                query(
                  collection(db, 'groups', grp.id, 'members'),
                  where('groupMemberUids', 'array-contains', firebaseUser.uid)
                )
              );
              const mine = mSnap.docs.find((d) => (d.data() as GroupMember).uid === firebaseUser.uid);
              if (mine && ((mine.data() as GroupMember).photoUrl || '') !== syncedPhotoUrl) {
                await updateDoc(mine.ref, {
                  photoUrl: syncedPhotoUrl,
                  updatedAt: serverTimestamp(),
                });
              }
            } catch {
              // Non-fatal if offline on another group
            }
          })
        ).catch(() => {});
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}`);
    }
  };

  const handleProfileNameSaved = async (newName: string) => {
    if (!firebaseUser) return;
    await Promise.all(
      groups.map(async (grp) => {
        try {
          if (grp.ownerId === firebaseUser.uid) {
            await updateDoc(doc(db, 'groups', grp.id), {
              ownerDisplayName: newName,
              updatedAt: serverTimestamp(),
            });
          } else if (grp.kind === 'direct') {
            await updateDoc(doc(db, 'groups', grp.id), {
              peerDisplayName: newName,
              updatedAt: serverTimestamp(),
            });
          }
          const mSnap = await getDocs(
            query(
              collection(db, 'groups', grp.id, 'members'),
              where('groupMemberUids', 'array-contains', firebaseUser.uid)
            )
          );
          const mine = mSnap.docs.find((d) => (d.data() as GroupMember).uid === firebaseUser.uid);
          if (mine && (mine.data() as GroupMember).displayName !== newName) {
            await updateDoc(mine.ref, {
              displayName: newName,
              updatedAt: serverTimestamp(),
            });
          }
        } catch {
          // Non-fatal if offline on another group
        }
      })
    );
  };

  const handleProfileUpiSaved = async (newUpiId: string) => {
    if (!firebaseUser) return;
    await Promise.all(
      groups.map(async (grp) => {
        try {
          const mSnap = await getDocs(
            query(
              collection(db, 'groups', grp.id, 'members'),
              where('groupMemberUids', 'array-contains', firebaseUser.uid)
            )
          );
          const mine = mSnap.docs.find((d) => (d.data() as GroupMember).uid === firebaseUser.uid);
          if (mine && ((mine.data() as GroupMember).upiId || '') !== newUpiId) {
            await updateDoc(mine.ref, {
              upiId: newUpiId,
              updatedAt: serverTimestamp(),
            });
          }
        } catch {
          // Non-fatal if offline on another group
        }
      })
    );
  };

  const handleCompleteOnboarding = async (result: OnboardingResult) => {
    let linkedPassword = false;
    if (result.loginPassword && result.loginPassword.length >= 6 && auth.currentUser?.email) {
      try {
        const alreadyHasPassword = auth.currentUser.providerData.some(
          (p) => p.providerId === 'password'
        );
        if (!alreadyHasPassword) {
          await linkWithCredential(
            auth.currentUser,
            EmailAuthProvider.credential(auth.currentUser.email, result.loginPassword)
          );
          await auth.currentUser.reload();
          setFirebaseUser(auth.currentUser);
        }
        linkedPassword = true;
      } catch (err) {
        throw new Error(formatFirebaseAuthError(err));
      }
    }

    await claimPhoneNumber(result.phoneNumber, linkedPassword ? 'password' : undefined);
    await handleUpdateProfile({
      displayName: result.displayName,
      photoUrl: result.photoUrl,
      country: result.country,
      defaultCurrency: result.defaultCurrency,
      upiId: result.upiId,
      expenseBiometricEnabled: result.expenseBiometricEnabled,
      notificationsEnabled: result.notificationsEnabled,
      ...(result.webauthnCredentialId ? { webauthnCredentialId: result.webauthnCredentialId } : {}),
      ...(result.pinHash ? { pinHash: result.pinHash } : {}),
      onboardingCompleted: true,
    });
    if (result.displayName) {
      await handleProfileNameSaved(result.displayName);
    }
    if (result.upiId) {
      await handleProfileUpiSaved(result.upiId);
    }
    clearPendingSignupMeta();
    setReplaySetupOpen(false);
    if (repeatWelcomeChained) {
      setRepeatWelcomeChained(false);
      setActiveTab('overview');
      setReplayTutorialOpen(true);
    }
    showToast('Account setup saved');
  };

  const requestExpenseBiometricVerification = useCallback(
    (
      title: string,
      amount: number,
      currency: CurrencyCode,
      mode: 'create' | 'delete' = 'create'
    ): Promise<boolean> =>
      new Promise((resolve) => {
        if (expenseBioResolverRef.current) {
          expenseBioResolverRef.current(false);
        }
        expenseBioResolverRef.current = resolve;
        setPendingExpenseBio({ mode, title, amount, currency });
      }),
    []
  );

  const resolveExpenseBiometric = useCallback((verified: boolean) => {
    const resolver = expenseBioResolverRef.current;
    expenseBioResolverRef.current = null;
    setPendingExpenseBio(null);
    if (resolver) resolver(verified);
  }, []);

  const handleRepeatAccountWelcome = () => {
    setActiveTab('overview');
    setRepeatWelcomeChained(true);
    setReplaySetupOpen(true);
  };

  const handleReplayQuickTour = () => {
    setActiveTab('overview');
    setReplayTutorialOpen(true);
  };

  const handleFinishTutorial = async () => {
    setReplayTutorialOpen(false);
    if (profile && profile.tutorialSeen !== true) {
      await handleUpdateProfile({ tutorialSeen: true });
    }
  };

  const handleGroupDisplayCurrencyChange = async (nextCurrency: CurrencyCode) => {
    if (!activeGroup || !profile) return;
    const nextMap: Record<string, CurrencyCode> = {
      ...(profile.groupCurrencies || {}),
      [activeGroup.id]: nextCurrency,
    };
    await handleUpdateProfile({ groupCurrencies: nextMap });
    showToast(`${activeGroupDisplayName} display currency set to ${nextCurrency}`);
  };

  const handleTogglePinGroup = async (grp: ExpenseGroup) => {
    if (!profile) return;
    const currentPinned = Array.isArray(profile.pinnedGroupIds) ? profile.pinnedGroupIds : [];
    const alreadyPinned = currentPinned.includes(grp.id);
    const nextPinned = alreadyPinned
      ? currentPinned.filter((id) => id !== grp.id)
      : [grp.id, ...currentPinned.filter((id) => id !== grp.id)].slice(0, 100);
    // Optimistically update local profile immediately for instant UI responsiveness
    setProfile((prev) => (prev ? { ...prev, pinnedGroupIds: nextPinned } : prev));
    await handleUpdateProfile({ pinnedGroupIds: nextPinned });
  };

  const openEditGroupModal = (grp: ExpenseGroup) => {
    setEditingGroup(grp);
    setEditGroupName(grp.name);
    const parsedRange = parseTripDateRange(grp.tripDate);
    setEditGroupTripStartDate(parsedRange.startDate);
    setEditGroupTripEndDate(parsedRange.endDate);
    setEditGroupError(null);
  };

  const handleSaveGroupEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !editingGroup || editingGroup.ownerId !== firebaseUser.uid) return;
    const cleanedName = editGroupName.trim().slice(0, 100);
    if (!cleanedName) return;
    if (
      editingGroup.kind === 'trip' &&
      editGroupTripStartDate &&
      editGroupTripEndDate &&
      editGroupTripEndDate < editGroupTripStartDate
    ) {
      setEditGroupError('End date must be on or after the start date.');
      return;
    }
    setEditGroupError(null);
    setSavingGroupEdit(true);
    try {
      const patch: Record<string, unknown> = {
        name: cleanedName,
        updatedAt: serverTimestamp(),
      };
      if (editingGroup.kind === 'trip') {
        patch.tripDate = encodeTripDateRange(editGroupTripStartDate, editGroupTripEndDate).slice(
          0,
          40
        );
      }
      await updateDoc(doc(db, 'groups', editingGroup.id), patch);
      setEditingGroup(null);
      showToast(`Updated "${cleanedName}"`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `groups/${editingGroup.id}`);
    } finally {
      setSavingGroupEdit(false);
    }
  };

  const handleToggleArchiveGroup = async (group: ExpenseGroup) => {
    if (!firebaseUser || group.ownerId !== firebaseUser.uid) return;
    setArchivingGroup(true);
    try {
      const nextArchived = !group.archived;
      await updateDoc(doc(db, 'groups', group.id), {
        archived: nextArchived,
        updatedAt: serverTimestamp(),
      });
      if (nextArchived) {
        setShowArchivedInSidebar(true);
      }
      showToast(
        nextArchived
          ? `Archived "${group.name}"`
          : `Unarchived "${group.name}"`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `groups/${group.id}`);
    } finally {
      setArchivingGroup(false);
    }
  };

  const handleConfirmDeleteGroup = async () => {
    if (!firebaseUser || !groupPendingDelete || groupPendingDelete.ownerId !== firebaseUser.uid) return;
    const target = groupPendingDelete;
    setDeletingGroup(true);
    try {
      // Delete subcollection documents first while group doc exists so isGroupOwner() passes
      const [membersSnap, expensesSnap, settlementsSnap, messagesSnap] = await Promise.all([
        getDocs(
          query(
            collection(db, 'groups', target.id, 'members'),
            where('groupMemberUids', 'array-contains', firebaseUser.uid)
          )
        ),
        getDocs(
          query(
            collection(db, 'groups', target.id, 'expenses'),
            where('groupMemberUids', 'array-contains', firebaseUser.uid)
          )
        ),
        getDocs(
          query(
            collection(db, 'groups', target.id, 'settlements'),
            where('groupMemberUids', 'array-contains', firebaseUser.uid)
          )
        ),
        getDocs(
          query(
            collection(db, 'groups', target.id, 'messages'),
            where('groupMemberUids', 'array-contains', firebaseUser.uid)
          )
        ),
      ]);

      const nonMessageRefs = [
        ...expensesSnap.docs.map((d) => d.ref),
        ...settlementsSnap.docs.map((d) => d.ref),
        ...membersSnap.docs.map((d) => d.ref),
      ];

      for (let i = 0; i < nonMessageRefs.length; i += 400) {
        const batch = writeBatch(db);
        nonMessageRefs.slice(i, i + 400).forEach((r) => batch.delete(r));
        await batch.commit();
      }

      // Clean up invite lookup document if present
      if (target.inviteCode) {
        try {
          await deleteDoc(doc(db, 'invites', target.inviteCode));
        } catch {
          // Ignore if invite doc was already removed
        }
      }

      // Atomically delete group messages together with the parent group doc
      // (satisfies !existsAfter(groups/groupId) in firestore.rules)
      const messageRefs = messagesSnap.docs.map((d) => d.ref);
      const finalBatch = writeBatch(db);
      messageRefs.slice(0, 399).forEach((r) => finalBatch.delete(r));
      finalBatch.delete(doc(db, 'groups', target.id));
      await finalBatch.commit();

      // Remove deleted group's currency override and pin entry if stored
      const profilePatch: Partial<UserProfile> = {};
      if (profile?.groupCurrencies && target.id in profile.groupCurrencies) {
        const nextCurrencies = { ...profile.groupCurrencies };
        delete nextCurrencies[target.id];
        profilePatch.groupCurrencies = nextCurrencies;
      }
      if (profile?.pinnedGroupIds && profile.pinnedGroupIds.includes(target.id)) {
        profilePatch.pinnedGroupIds = profile.pinnedGroupIds.filter((id) => id !== target.id);
      }
      if (Object.keys(profilePatch).length > 0) {
        handleUpdateProfile(profilePatch).catch(() => {});
      }

      setGroupPendingDelete(null);
      showToast(`Deleted "${target.name}"`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `groups/${target.id}`);
    } finally {
      setDeletingGroup(false);
    }
  };

  const handleCreateGroup = async (payload: {
    name: string;
    kind: GroupKind;
    tripDate?: string;
    baseCurrency: CurrencyCode;
    budgetLimit: number;
  }) => {
    if (!firebaseUser || !profile) return;
    const groupId = makeId('grp');
    const inviteCode = makeInviteCode(payload.name);

    const groupDoc: ExpenseGroup = {
      id: groupId,
      ownerId: firebaseUser.uid,
      ownerDisplayName: profile.displayName,
      memberUids: [firebaseUser.uid],
      kind: payload.kind,
      name: payload.name,
      ...(payload.tripDate ? { tripDate: payload.tripDate.slice(0, 40) } : {}),
      archived: false,
      baseCurrency: payload.baseCurrency,
      budgetLimit: payload.budgetLimit,
      inviteCode,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'groups', groupId), groupDoc);
    batch.set(doc(db, 'invites', inviteCode), {
      code: inviteCode,
      groupId,
      groupName: payload.name,
      createdBy: firebaseUser.uid,
      createdAt: serverTimestamp(),
    });

    const ownerMemberId = makeId('mem');
    batch.set(doc(db, 'groups', groupId, 'members', ownerMemberId), {
      id: ownerMemberId,
      groupId,
      groupMemberUids: [firebaseUser.uid],
      uid: firebaseUser.uid,
      role: 'owner',
      displayName: profile.displayName,
      upiId: profile.upiId || '',
      photoUrl: (profile.photoUrl || firebaseUser.photoURL || '').slice(0, 65536),
      createdBy: firebaseUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
      setActiveGroupId(groupId);
      setActiveTab('overview');
      setMobileSidebarOpen(false);
      showToast(`Created group "${payload.name}"`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `groups/${groupId}`);
    }
  };

  const handleAddFriendByUid = async (rawCardIdOrUid: string) => {
    if (!firebaseUser || !profile) return;
    const targetCardId = rawCardIdOrUid.trim();
    if (!targetCardId) {
      throw new Error('Invalid friend QR code.');
    }
    const myCardId = buildFriendCardDocId(
      profile.displayName || firebaseUser.displayName || 'PaySplitr User',
      firebaseUser.uid
    );
    if (targetCardId === firebaseUser.uid || targetCardId === myCardId) {
      throw new Error("You can't add yourself as a friend.");
    }

    const friendCardSnap = await getDoc(doc(db, 'friendCards', targetCardId));
    if (!friendCardSnap.exists()) {
      throw new Error(
        'Friend profile not found. Ask your friend to sign in to PaySplitr first so their QR code is active.'
      );
    }

    const friendCard = friendCardSnap.data() as FriendCard;
    if (friendCard.uid === firebaseUser.uid) {
      throw new Error("You can't add yourself as a friend.");
    }

    // If already connected in Friends, open their existing 1-to-1 ledger immediately
    const existingDirect = groups.find(
      (g) => g.kind === 'direct' && g.memberUids.includes(friendCard.uid)
    );
    if (existingDirect) {
      setActiveGroupId(existingDirect.id);
      setActiveTab('overview');
      setMobileSidebarOpen(false);
      showToast(`Opened Friends ledger with ${getGroupDisplayName(existingDirect)}`);
      return;
    }

    const myDisplayName = (profile.displayName || firebaseUser.displayName || 'PaySplitr User')
      .trim()
      .slice(0, 80);
    const friendDisplayName = (friendCard.displayName || 'Friend').trim().slice(0, 80);
    const groupId = makeId('grp');
    const inviteCode = makeInviteCode(friendDisplayName);
    const pairMemberUids = [firebaseUser.uid, friendCard.uid];

    const groupDoc: ExpenseGroup = {
      id: groupId,
      ownerId: firebaseUser.uid,
      ownerDisplayName: myDisplayName,
      peerDisplayName: friendDisplayName,
      memberUids: pairMemberUids,
      kind: 'direct',
      name: friendDisplayName,
      archived: false,
      baseCurrency: profile.defaultCurrency || friendCard.defaultCurrency || 'INR',
      budgetLimit: 0,
      inviteCode,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'groups', groupId), groupDoc);
    batch.set(doc(db, 'invites', inviteCode), {
      code: inviteCode,
      groupId,
      groupName: friendDisplayName,
      createdBy: firebaseUser.uid,
      createdAt: serverTimestamp(),
    });

    const ownerMemberId = makeId('mem');
    batch.set(doc(db, 'groups', groupId, 'members', ownerMemberId), {
      id: ownerMemberId,
      groupId,
      groupMemberUids: pairMemberUids,
      uid: firebaseUser.uid,
      role: 'owner',
      displayName: myDisplayName,
      upiId: (profile.upiId || '').slice(0, 100),
      photoUrl: (profile.photoUrl || firebaseUser.photoURL || '').slice(0, 65536),
      createdBy: firebaseUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const peerMemberId = makeId('mem');
    batch.set(doc(db, 'groups', groupId, 'members', peerMemberId), {
      id: peerMemberId,
      groupId,
      groupMemberUids: pairMemberUids,
      uid: friendCard.uid,
      role: 'member',
      displayName: friendDisplayName,
      upiId: (friendCard.upiId || '').slice(0, 100),
      photoUrl: (friendCard.photoUrl || '').slice(0, 65536),
      createdBy: firebaseUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
      setActiveGroupId(groupId);
      setActiveTab('overview');
      setMobileSidebarOpen(false);
      showToast(`Added ${friendDisplayName} to Friends!`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `groups/${groupId}`);
      throw err;
    }
  };

  const handleSendMessage = async (text: string) => {
    if (!firebaseUser || !profile || !activeGroup) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    const msgId = makeId('msg');
    try {
      await setDoc(doc(db, 'groups', activeGroup.id, 'messages', msgId), {
        id: msgId,
        groupId: activeGroup.id,
        groupMemberUids: activeGroup.memberUids,
        senderUid: firebaseUser.uid,
        senderName: profile.displayName,
        text: trimmed.slice(0, 2000),
        sentAtMs: Date.now(),
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `groups/${activeGroup.id}/messages/${msgId}`);
    }
  };

  const handleRemindRecipientInChat = async (recipientName: string) => {
    await handleSendMessage(
      `Hi ${recipientName}, please add your UPI ID in Settings so I can settle our balance via UPI QR.`
    );
    showToast(`Sent UPI reminder to ${recipientName} in Chat`);
  };

  const NUDGE_COOLDOWN_MS = 12 * 60 * 60 * 1000;

  useEffect(() => {
    const syncClock = () => setNudgeClockMs(Date.now());
    const timer = window.setInterval(syncClock, 60_000);
    window.addEventListener('focus', syncClock);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', syncClock);
    };
  }, []);

  const getNudgeRecipientKey = useCallback(
    (debt: SimplifiedDebt): string => {
      const senderUid = firebaseUser?.uid || 'anon';
      const debtorMember = members.find((m) => m.id === debt.fromMemberId);
      const targetKey = debtorMember?.uid
        ? `uid:${debtorMember.uid}`
        : `member:${activeGroup?.id || 'grp'}:${debt.fromMemberId}`;
      return `${senderUid}:${targetKey}`;
    },
    [firebaseUser?.uid, members, activeGroup?.id]
  );

  const handleNudgeDebtor = async (debt: SimplifiedDebt) => {
    if (!activeGroup) return;
    const key = `${activeGroup.id}:${debt.fromMemberId}:${debt.toMemberId}`;
    const recipientCooldownKey = getNudgeRecipientKey(debt);
    const now = Date.now();
    const lastNudgedAt = nudgeCooldowns[recipientCooldownKey] || 0;
    if (nudgingDebtKey === key || now - lastNudgedAt < NUDGE_COOLDOWN_MS) return;
    setNudgingDebtKey(key);
    try {
      const amtDisplay = convertCurrency(
        debt.amountBase,
        activeGroup.baseCurrency,
        activeDisplayCurrency
      );
      const formatted = formatMoney(amtDisplay, activeDisplayCurrency);
      const upiHint = profile?.upiId ? ` (UPI: ${profile.upiId})` : '';
      await handleSendMessage(
        `Friendly nudge for ${debt.fromName}: please settle ${formatted}${upiHint} when you get a chance.`
      );
      const stampedAt = Date.now();
      setNudgeClockMs(stampedAt);
      setNudgeCooldowns((prev) => {
        const next: Record<string, number> = {};
        for (const [k, ts] of Object.entries(prev)) {
          if (stampedAt - ts < NUDGE_COOLDOWN_MS) {
            next[k] = ts;
          }
        }
        next[recipientCooldownKey] = stampedAt;
        try {
          window.localStorage.setItem('paysplitr_nudge_cooldowns_v1', JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
      showToast(`Nudged ${debt.fromName} for ${formatted}`);
    } finally {
      setNudgingDebtKey((prev) => (prev === key ? null : prev));
    }
  };

  const handleLoadGoaDemo = async () => {
    if (!firebaseUser || !profile) return;
    const groupId = makeId('grp');
    const inviteCode = makeInviteCode('GOA');

    const ownerId = makeId('mem');
    const aaravId = makeId('mem');
    const meeraId = makeId('mem');
    const kabirId = makeId('mem');

    const batch = writeBatch(db);
    batch.set(doc(db, 'groups', groupId), {
      id: groupId,
      ownerId: firebaseUser.uid,
      ownerDisplayName: profile.displayName,
      memberUids: [firebaseUser.uid],
      kind: 'trip',
      name: 'Goa Coast Escape',
      tripDate: '2026-10-18..2026-10-22',
      archived: false,
      baseCurrency: 'INR',
      budgetLimit: 45000,
      inviteCode,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'invites', inviteCode), {
      code: inviteCode,
      groupId,
      groupName: 'Goa Coast Escape',
      createdBy: firebaseUser.uid,
      createdAt: serverTimestamp(),
    });

    const seedMembers = [
      { id: ownerId, uid: firebaseUser.uid, role: 'owner', name: profile.displayName, upi: profile.upiId || '' },
      { id: aaravId, uid: '', role: 'companion', name: 'Aarav', upi: 'aarav@okicici' },
      { id: meeraId, uid: '', role: 'companion', name: 'Meera', upi: 'meera@ybl' },
      { id: kabirId, uid: '', role: 'companion', name: 'Kabir', upi: 'kabir@okhdfcbank' },
    ];
    for (const m of seedMembers) {
      batch.set(doc(db, 'groups', groupId, 'members', m.id), {
        id: m.id,
        groupId,
        groupMemberUids: [firebaseUser.uid],
        uid: m.uid,
        role: m.role,
        displayName: m.name,
        upiId: m.upi,
        createdBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const demoExpenses: {
      title: string;
      amount: number;
      currency: CurrencyCode;
      fx: number;
      paidBy: string;
      cat: ExpenseCategory;
      date: string;
      notes: string;
    }[] = [
      {
        title: 'Anjuna Beachfront Villa (3 Nights)',
        amount: 24000,
        currency: 'INR',
        fx: 1,
        paidBy: ownerId,
        cat: 'stay',
        date: '2026-10-18',
        notes: 'Split equally across all 4 guests',
      },
      {
        title: 'Thalassa Sunset Dinner',
        amount: 7600,
        currency: 'INR',
        fx: 1,
        paidBy: aaravId,
        cat: 'food',
        date: '2026-10-19',
        notes: 'Seafood platter and drinks',
      },
      {
        title: 'Duty-Free Lounge & Sim Cards',
        amount: 60,
        currency: 'USD',
        fx: 84.5,
        paidBy: ownerId,
        cat: 'shopping',
        date: '2026-11-02',
        notes: 'Logged in USD, converted to INR',
      },
      {
        title: 'Scooters & Fuel (4 Days)',
        amount: 4800,
        currency: 'INR',
        fx: 1,
        paidBy: meeraId,
        cat: 'transport',
        date: '2026-11-10',
        notes: '4 Activas from Vagator rental',
      },
    ];

    for (const item of demoExpenses) {
      const expId = makeId('exp');
      const each = Number((item.amount / 4).toFixed(2));
      batch.set(doc(db, 'groups', groupId, 'expenses', expId), {
        id: expId,
        groupId,
        groupMemberUids: [firebaseUser.uid],
        amount: item.amount,
        currency: item.currency,
        fxRateToBase: item.fx,
        baseAmount: Number((item.amount * item.fx).toFixed(2)),
        paidByMemberId: item.paidBy,
        splitType: 'equal',
        splits: {
          [ownerId]: each,
          [aaravId]: each,
          [meeraId]: each,
          [kabirId]: each,
        },
        category: item.cat,
        expenseDate: item.date,
        title: item.title,
        notes: item.notes,
        fallbackTitle: item.title,
        createdBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      setActiveGroupId(groupId);
      setActiveTab('overview');
      showToast('Loaded Goa Coast Escape sample trip');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `groups/${groupId}`);
    }
  };

  const handleJoinGroup = async (rawInviteCode: string) => {
    if (!firebaseUser || !profile) return;
    const inviteCode = extractInviteCode(rawInviteCode);
    const alreadyMemberGroup = groups.find(
      (g) => g.inviteCode.toUpperCase() === inviteCode.toUpperCase()
    );
    if (alreadyMemberGroup) {
      setActiveGroupId(alreadyMemberGroup.id);
      setActiveTab('overview');
      setMobileSidebarOpen(false);
      showToast(`Opened "${getGroupDisplayName(alreadyMemberGroup)}"`);
      return;
    }

    const invRef = doc(db, 'invites', inviteCode);
    const invSnap = await getDoc(invRef);
    if (!invSnap.exists()) {
      throw new Error('Invite code not found. Double-check the code with the group creator.');
    }
    const { groupId, groupName } = invSnap.data() as { groupId: string; groupName: string };

    await updateDoc(doc(db, 'groups', groupId), {
      memberUids: arrayUnion(firebaseUser.uid),
      peerDisplayName: profile.displayName.slice(0, 80),
      updatedAt: serverTimestamp(),
    });

    let allMemberUids: string[] = [firebaseUser.uid];
    try {
      const updatedGroupSnap = await getDoc(doc(db, 'groups', groupId));
      if (updatedGroupSnap.exists()) {
        const gData = updatedGroupSnap.data() as ExpenseGroup;
        if (Array.isArray(gData.memberUids) && gData.memberUids.length > 0) {
          allMemberUids = gData.memberUids;
        }
      }
    } catch {
      // Fallback to own uid
    }

    const memberId = makeId('mem');
    await setDoc(doc(db, 'groups', groupId, 'members', memberId), {
      id: memberId,
      groupId,
      groupMemberUids: allMemberUids,
      uid: firebaseUser.uid,
      role: 'member',
      displayName: profile.displayName,
      upiId: profile.upiId || '',
      photoUrl: (profile.photoUrl || firebaseUser.photoURL || '').slice(0, 65536),
      createdBy: firebaseUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    setActiveGroupId(groupId);
    setActiveTab('overview');
    setMobileSidebarOpen(false);
    showToast(`Joined "${groupName}"`);
  };

  const handleAddPlaceholderMember = async (name: string, upiId: string) => {
    if (!firebaseUser || !activeGroup) return;
    const cleanName = name.trim().slice(0, 80);
    if (!cleanName) return;
    const cleanUpi = upiId.trim().slice(0, 100);
    const mId = makeId('mem');
    try {
      await setDoc(doc(db, 'groups', activeGroup.id, 'members', mId), {
        id: mId,
        groupId: activeGroup.id,
        groupMemberUids: activeGroup.memberUids,
        uid: '',
        role: 'companion',
        displayName: cleanName,
        upiId: cleanUpi,
        createdBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast(`Added placeholder member "${cleanName}"`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `groups/${activeGroup.id}/members/${mId}`);
      throw err;
    }
  };

  const handleMigratePlaceholderMember = async (
    placeholderMember: GroupMember,
    targetRealMember: GroupMember
  ) => {
    if (!firebaseUser || !activeGroup) return;
    if (activeGroup.ownerId !== firebaseUser.uid) {
      throw new Error('Only the group owner can migrate placeholder members.');
    }
    if (placeholderMember.uid && placeholderMember.role !== 'companion') {
      throw new Error('Only placeholder members can be migrated.');
    }
    if (!targetRealMember.uid || targetRealMember.role === 'companion') {
      throw new Error('Target member must be a real signed-in user.');
    }
    if (placeholderMember.id === targetRealMember.id) {
      throw new Error('Cannot migrate a member to themselves.');
    }

    const groupId = activeGroup.id;
    try {
      const [eSnap, sSnap] = await Promise.all([
        getDocs(
          query(
            collection(db, 'groups', groupId, 'expenses'),
            where('groupMemberUids', 'array-contains', firebaseUser.uid)
          )
        ),
        getDocs(
          query(
            collection(db, 'groups', groupId, 'settlements'),
            where('groupMemberUids', 'array-contains', firebaseUser.uid)
          )
        ),
      ]);

      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

      // Move all expenses (payer + split shares) from placeholder to target real user
      eSnap.docs.forEach((d) => {
        const exp = d.data() as GroupExpense;
        const nextSplits = { ...(exp.splits || {}) };
        let changed = false;
        if (placeholderMember.id in nextSplits) {
          nextSplits[targetRealMember.id] = Number(
            ((nextSplits[targetRealMember.id] || 0) + nextSplits[placeholderMember.id]).toFixed(2)
          );
          delete nextSplits[placeholderMember.id];
          changed = true;
        }
        const nextPaidBy =
          exp.paidByMemberId === placeholderMember.id ? targetRealMember.id : exp.paidByMemberId;
        if (nextPaidBy !== exp.paidByMemberId) changed = true;
        if (changed) {
          ops.push((b) =>
            b.update(d.ref, {
              paidByMemberId: nextPaidBy,
              splits: nextSplits,
              updatedAt: serverTimestamp(),
            })
          );
        }
      });

      // Move settlements involving placeholder (recreate with remapped IDs; drop self-settlements)
      sSnap.docs.forEach((d) => {
        const st = d.data() as GroupSettlement;
        if (st.fromMemberId !== placeholderMember.id && st.toMemberId !== placeholderMember.id) {
          return;
        }
        const nextFrom =
          st.fromMemberId === placeholderMember.id ? targetRealMember.id : st.fromMemberId;
        const nextTo =
          st.toMemberId === placeholderMember.id ? targetRealMember.id : st.toMemberId;
        ops.push((b) => b.delete(d.ref));
        if (nextFrom !== nextTo) {
          const newStId = makeId('set');
          const migratedSettlement: Record<string, unknown> = {
            id: newStId,
            groupId,
            groupMemberUids: activeGroup.memberUids,
            fromMemberId: nextFrom,
            toMemberId: nextTo,
            amount: st.amount,
            currency: st.currency,
            fxRateToBase: st.fxRateToBase,
            baseAmount: st.baseAmount,
            method: st.method,
            status: 'completed',
            transactionRef: st.transactionRef,
            createdBy: firebaseUser.uid,
            createdAt: serverTimestamp(),
          };
          if (st.memo) migratedSettlement.memo = st.memo.slice(0, 300);
          if (st.encryptedMemo) migratedSettlement.encryptedMemo = st.encryptedMemo;
          if (st.encryptedMemoIv) migratedSettlement.encryptedMemoIv = st.encryptedMemoIv;
          ops.push((b) =>
            b.set(doc(db, 'groups', groupId, 'settlements', newStId), migratedSettlement)
          );
        }
      });

      // Delete the placeholder member once migrated
      ops.push((b) => b.delete(doc(db, 'groups', groupId, 'members', placeholderMember.id)));

      for (let i = 0; i < ops.length; i += 400) {
        const batch = writeBatch(db);
        ops.slice(i, i + 400).forEach((fn) => fn(batch));
        await batch.commit();
      }

      showToast(
        `Migrated ${placeholderMember.displayName} to ${targetRealMember.displayName}`
      );
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `groups/${groupId}/members/${placeholderMember.id}`
      );
      throw err;
    }
  };

  const handleRemoveMember = async (
    targetMember: GroupMember,
    settlementOption: MemberRemovalSettlementOption
  ) => {
    if (!firebaseUser || !activeGroup) return;
    if (activeGroup.ownerId !== firebaseUser.uid) {
      throw new Error('Only the group owner can remove members.');
    }
    if (targetMember.role === 'owner' || targetMember.uid === activeGroup.ownerId) {
      throw new Error('The group owner cannot be removed.');
    }

    const groupId = activeGroup.id;
    const hasAuthUidInGroup = Boolean(
      targetMember.uid && activeGroup.memberUids.includes(targetMember.uid)
    );
    const nextMemberUids = hasAuthUidInGroup
      ? activeGroup.memberUids.filter((uid) => uid !== targetMember.uid)
      : activeGroup.memberUids;

    // Prepare balance redistribution settlement records if needed
    const targetNetBase =
      balances.find((b) => b.memberId === targetMember.id)?.netBalanceBase || 0;
    const remainingMembers = members.filter((m) => m.id !== targetMember.id);
    const absBase = Number(Math.abs(targetNetBase).toFixed(2));
    const adjustments: Array<{ recipientId: string; amountBase: number; memo: string }> = [];

    if (absBase >= 0.01 && remainingMembers.length > 0 && settlementOption.mode !== 'write_off') {
      if (settlementOption.mode === 'distribute_all') {
        const totalCents = Math.round(absBase * 100);
        const baseCents = Math.floor(totalCents / remainingMembers.length);
        const remainderCents = totalCents - baseCents * remainingMembers.length;
        remainingMembers.forEach((recipient, idx) => {
          const shareCents = baseCents + (idx < remainderCents ? 1 : 0);
          if (shareCents > 0) {
            adjustments.push({
              recipientId: recipient.id,
              amountBase: Number((shareCents / 100).toFixed(2)),
              memo: `Balance share distributed from removed member ${targetMember.displayName}`,
            });
          }
        });
      } else if (settlementOption.mode === 'assign_one') {
        const recipient = remainingMembers.find((m) => m.id === settlementOption.targetMemberId);
        if (!recipient) {
          throw new Error('Selected member was not found in this group.');
        }
        adjustments.push({
          recipientId: recipient.id,
          amountBase: absBase,
          memo: `Unsettled balance transferred from removed member ${targetMember.displayName}`,
        });
      }
    }

    try {
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

      // Create rebalancing settlement records so computeGroupBalances reflects the chosen settlement option
      adjustments.forEach((adj) => {
        const stId = makeId('set');
        // If removed member owed money (targetNetBase < 0), recipient absorbs debt (net decreases -> toMemberId = recipient).
        // If removed member was owed money (targetNetBase > 0), recipient absorbs credit (net increases -> fromMemberId = recipient).
        const fromMemberId = targetNetBase < 0 ? targetMember.id : adj.recipientId;
        const toMemberId = targetNetBase < 0 ? adj.recipientId : targetMember.id;
        ops.push((b) =>
          b.set(doc(db, 'groups', groupId, 'settlements', stId), {
            id: stId,
            groupId,
            groupMemberUids: nextMemberUids,
            fromMemberId,
            toMemberId,
            amount: adj.amountBase,
            currency: activeGroup.baseCurrency,
            fxRateToBase: 1,
            baseAmount: adj.amountBase,
            method: 'cash',
            status: 'completed',
            transactionRef: `REBAL-${makeId('adj').slice(0, 14)}`,
            memo: adj.memo.slice(0, 300),
            createdBy: firebaseUser.uid,
            createdAt: serverTimestamp(),
          })
        );
      });

      ops.push((b) => b.delete(doc(db, 'groups', groupId, 'members', targetMember.id)));

      if (hasAuthUidInGroup) {
        const [mSnap, eSnap, sSnap, msgSnap] = await Promise.all([
          getDocs(
            query(
              collection(db, 'groups', groupId, 'members'),
              where('groupMemberUids', 'array-contains', firebaseUser.uid)
            )
          ),
          getDocs(
            query(
              collection(db, 'groups', groupId, 'expenses'),
              where('groupMemberUids', 'array-contains', firebaseUser.uid)
            )
          ),
          getDocs(
            query(
              collection(db, 'groups', groupId, 'settlements'),
              where('groupMemberUids', 'array-contains', firebaseUser.uid)
            )
          ),
          getDocs(
            query(
              collection(db, 'groups', groupId, 'messages'),
              where('groupMemberUids', 'array-contains', firebaseUser.uid)
            )
          ),
        ]);

        mSnap.docs.forEach((d) => {
          if (d.id === targetMember.id) return;
          ops.push((b) =>
            b.update(d.ref, { groupMemberUids: nextMemberUids, updatedAt: serverTimestamp() })
          );
        });
        eSnap.docs.forEach((d) => {
          ops.push((b) =>
            b.update(d.ref, { groupMemberUids: nextMemberUids, updatedAt: serverTimestamp() })
          );
        });
        sSnap.docs.forEach((d) => {
          ops.push((b) => b.update(d.ref, { groupMemberUids: nextMemberUids }));
        });
        msgSnap.docs.forEach((d) => {
          ops.push((b) => b.update(d.ref, { groupMemberUids: nextMemberUids }));
        });

        ops.push((b) =>
          b.update(doc(db, 'groups', groupId), {
            memberUids: nextMemberUids,
            updatedAt: serverTimestamp(),
          })
        );
      }

      for (let i = 0; i < ops.length; i += 400) {
        const batch = writeBatch(db);
        ops.slice(i, i + 400).forEach((fn) => fn(batch));
        await batch.commit();
      }

      showToast(`Removed ${targetMember.displayName} from ${activeGroupDisplayName}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `groups/${groupId}/members/${targetMember.id}`);
      throw err;
    }
  };

  const handleSaveExpense = async (payload: {
    id?: string;
    title: string;
    amount: number;
    currency: CurrencyCode;
    fxRateToBase: number;
    baseAmount: number;
    paidByMemberId: string;
    splitType: SplitType;
    splits: Record<string, number>;
    category: ExpenseCategory;
    expenseDate: string;
    notes: string;
  }): Promise<boolean> => {
    if (!firebaseUser || !activeGroup) return false;
    const cleanTitle = payload.title.trim().slice(0, 120);
    const cleanNotes = payload.notes.trim().slice(0, 1000);
    const expId = payload.id || makeId('exp');
    const expRef = doc(db, 'groups', activeGroup.id, 'expenses', expId);

    if (!payload.id && profile?.expenseBiometricEnabled) {
      const verified = await requestExpenseBiometricVerification(
        cleanTitle,
        payload.amount,
        payload.currency
      );
      if (!verified) {
        return false;
      }
    }

    try {
      if (payload.id) {
        await updateDoc(expRef, {
          amount: payload.amount,
          currency: payload.currency,
          fxRateToBase: payload.fxRateToBase,
          baseAmount: payload.baseAmount,
          paidByMemberId: payload.paidByMemberId,
          splitType: payload.splitType,
          splits: payload.splits,
          category: payload.category,
          expenseDate: payload.expenseDate,
          title: cleanTitle,
          notes: cleanNotes,
          fallbackTitle: cleanTitle,
          groupMemberUids: activeGroup.memberUids,
          updatedAt: serverTimestamp(),
        });
        showToast('Updated expense');
      } else {
        await setDoc(expRef, {
          id: expId,
          groupId: activeGroup.id,
          groupMemberUids: activeGroup.memberUids,
          amount: payload.amount,
          currency: payload.currency,
          fxRateToBase: payload.fxRateToBase,
          baseAmount: payload.baseAmount,
          paidByMemberId: payload.paidByMemberId,
          splitType: payload.splitType,
          splits: payload.splits,
          category: payload.category,
          expenseDate: payload.expenseDate,
          title: cleanTitle,
          ...(cleanNotes ? { notes: cleanNotes } : {}),
          fallbackTitle: cleanTitle,
          createdBy: firebaseUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        showToast(
          isOnline
            ? profile?.expenseBiometricEnabled
              ? 'Verified & saved expense'
              : 'Saved & synced expense'
            : 'Saved offline — queued for sync'
        );
      }
      return true;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `groups/${activeGroup.id}/expenses/${expId}`);
      return false;
    }
  };

  const handleConfirmDeleteExpense = async () => {
    if (!activeGroup || !expensePendingDelete || deletingExpense) return;
    const target = expensePendingDelete;
    setDeletingExpense(true);
    try {
      const verified = await requestExpenseBiometricVerification(
        target.title,
        target.amount,
        target.currency,
        'delete'
      );
      if (!verified) {
        return;
      }

      await deleteDoc(doc(db, 'groups', activeGroup.id, 'expenses', target.id));
      setExpensePendingDelete(null);
      showToast('Verified & deleted expense');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `groups/${activeGroup.id}/expenses/${target.id}`);
    } finally {
      setDeletingExpense(false);
    }
  };

  const handleConfirmSettlement = async (payload: {
    fromMemberId: string;
    toMemberId: string;
    amount: number;
    currency: CurrencyCode;
    fxRateToBase: number;
    baseAmount: number;
    method: SettlementMethod;
    transactionRef: string;
    memo: string;
  }) => {
    if (!firebaseUser || !activeGroup) return;
    const cleanMemo = payload.memo.trim().slice(0, 300);
    const stId = makeId('stl');
    try {
      await setDoc(doc(db, 'groups', activeGroup.id, 'settlements', stId), {
        id: stId,
        groupId: activeGroup.id,
        groupMemberUids: activeGroup.memberUids,
        fromMemberId: payload.fromMemberId,
        toMemberId: payload.toMemberId,
        amount: payload.amount,
        currency: payload.currency,
        fxRateToBase: payload.fxRateToBase,
        baseAmount: payload.baseAmount,
        method: payload.method,
        status: 'completed',
        transactionRef: payload.transactionRef,
        ...(cleanMemo ? { memo: cleanMemo } : {}),
        createdBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
      });
      showToast('UPI settlement recorded');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `groups/${activeGroup.id}/settlements/${stId}`);
    }
  };

  const handleMarkAlertRead = async (alertId: string) => {
    if (!firebaseUser) return;
    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid, 'alerts', alertId), {
        read: true,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}/alerts/${alertId}`);
    }
  };

  const handleMarkAllAlertsRead = async () => {
    if (!firebaseUser) return;
    const unread = alerts.filter((a) => !a.read);
    if (unread.length === 0) return;
    try {
      const batch = writeBatch(db);
      unread.forEach((a) => {
        batch.update(doc(db, 'users', firebaseUser.uid, 'alerts', a.id), {
          read: true,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}/alerts`);
    }
  };

  const handleEnablePushNotifications = async () => {
    try {
      const currentStatus = getPushNotificationStatus();
      const perm = await requestPushPermission();
      setPushStatus(getPushNotificationStatus());
      await handleUpdateProfile({ notificationsEnabled: true });
      if (perm === 'granted') {
        await dispatchBrowserNotification(
          'PaySplitr Push Alerts Active',
          'You will be notified for new expenses, friends joining, and incoming chat messages.',
          { tag: 'paysplitr-push-enabled' }
        );
        showToast('Push notifications enabled');
      } else if (currentStatus === 'ios-needs-install') {
        showToast('Add PaySplitr to Home Screen to enable iOS push alerts');
      } else {
        showToast('Allow notifications in browser/device settings for push banners');
      }
    } catch {
      showToast('Could not enable push notifications');
    }
  };

  const handleSelectAlert = (alert: UserAlert) => {
    if (alert.groupId && groups.some((g) => g.id === alert.groupId)) {
      setActiveGroupId(alert.groupId);
    }
    if (alert.alertType === 'new_expense') {
      setActiveTab('expenses');
    } else if (alert.alertType === 'new_message') {
      setActiveTab('chat');
    } else if (alert.alertType === 'friend_joined') {
      setActiveTab('members');
    } else {
      setActiveTab('overview');
    }
    setShowAlertsDrawer(false);
  };

  const handleSendDebtReminder = async () => {
    if (!firebaseUser || !activeGroup) return;
    const firstDebt = simplifiedDebts[0];
    const alertId = makeId('alrt');
    const title = firstDebt
      ? `Pending debt in ${activeGroup.name}`
      : `${activeGroup.name} balances are settled`;
    const message = firstDebt
      ? `${firstDebt.fromName} owes ${firstDebt.toName} ${formatMoney(
          convertCurrency(firstDebt.amountBase, activeGroup.baseCurrency, activeDisplayCurrency),
          activeDisplayCurrency
        )}.`
      : 'All group members are currently squared up.';

    try {
      await setDoc(doc(db, 'users', firebaseUser.uid, 'alerts', alertId), {
        id: alertId,
        userId: firebaseUser.uid,
        groupId: activeGroup.id,
        alertType: 'pending_debt',
        title,
        message,
        read: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const pushed = await dispatchBrowserNotification(title, message, {
        tag: `debt-reminder-${activeGroup.id}`,
        groupId: activeGroup.id,
        tab: 'overview',
      });
      showToast(pushed ? 'Push notification sent' : 'Added reminder to Alerts Drawer');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${firebaseUser.uid}/alerts/${alertId}`);
    }
  };

  const expenseOrderMap = useMemo(() => {
    const getCreatedMs = (exp: DecryptedExpense): number => {
      const ts = exp.createdAt as
        | { toMillis?: () => number; seconds?: number; nanoseconds?: number }
        | number
        | undefined;
      if (ts && typeof ts === 'object' && typeof ts.toMillis === 'function') {
        return ts.toMillis();
      }
      if (ts && typeof ts === 'object' && typeof ts.seconds === 'number') {
        return ts.seconds * 1000 + Math.floor((ts.nanoseconds || 0) / 1e6);
      }
      if (typeof ts === 'number' && Number.isFinite(ts)) {
        return ts;
      }
      return Number.MAX_SAFE_INTEGER;
    };

    const chronological = [...decryptedExpenses].sort((a, b) => {
      const diff = getCreatedMs(a) - getCreatedMs(b);
      if (diff !== 0) return diff;
      const dateDiff = a.expenseDate.localeCompare(b.expenseDate);
      if (dateDiff !== 0) return dateDiff;
      return a.id.localeCompare(b.id);
    });

    const map = new Map<string, number>();
    chronological.forEach((exp, idx) => {
      map.set(exp.id, idx + 1);
    });
    return map;
  }, [decryptedExpenses]);

  const filteredExpenses = useMemo(() => {
    const filtered = decryptedExpenses.filter((exp) => {
      if (categoryFilter !== 'all' && exp.category !== categoryFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const num = expenseOrderMap.get(exp.id);
        const matchNum =
          num !== undefined && (`${num}.` === q || `#${num}` === q || String(num) === q);
        const matchTitle = exp.title.toLowerCase().includes(q);
        const matchNote = (exp.notes || '').toLowerCase().includes(q);
        const matchCat = CATEGORY_LABELS[exp.category].toLowerCase().includes(q);
        return matchNum || matchTitle || matchNote || matchCat;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      const orderA = expenseOrderMap.get(a.id) ?? 0;
      const orderB = expenseOrderMap.get(b.id) ?? 0;
      switch (expenseSort) {
        case 'date_asc':
          return a.expenseDate.localeCompare(b.expenseDate) || orderA - orderB;
        case 'added_desc':
          return orderB - orderA;
        case 'added_asc':
          return orderA - orderB;
        case 'amount_desc':
          return b.baseAmount - a.baseAmount || orderB - orderA;
        case 'amount_asc':
          return a.baseAmount - b.baseAmount || orderA - orderB;
        case 'title_asc':
          return a.title.localeCompare(b.title) || orderA - orderB;
        case 'date_desc':
        default:
          return b.expenseDate.localeCompare(a.expenseDate) || orderB - orderA;
      }
    });
  }, [decryptedExpenses, categoryFilter, searchQuery, expenseSort, expenseOrderMap]);

  const unreadAlertCount = useMemo(() => alerts.filter((a) => !a.read).length, [alerts]);
  const memberLookup = useMemo(() => new Map(members.map((m) => [m.id, m.displayName])), [members]);

  if (!authReady) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-slate-50 dark:bg-[#090D16]">
        <div className="w-8 h-8 rounded-full border-2 border-emerald-700 dark:border-emerald-400 border-t-transparent animate-spin" />
      </div>
    );
  }

  if (pendingPasswordResetCode) {
    return (
      <ResetPasswordPage
        oobCode={pendingPasswordResetCode}
        isSignedIn={Boolean(firebaseUser && firebaseUser.emailVerified && profile)}
        onDone={(completedEmail) => {
          try {
            const url = new URL(window.location.href);
            url.searchParams.delete('mode');
            url.searchParams.delete('oobCode');
            url.searchParams.delete('apiKey');
            url.searchParams.delete('lang');
            url.searchParams.delete('continueUrl');
            const cleanUrl = `${url.pathname}${url.search}${url.hash}`;
            window.history.replaceState({}, '', cleanUrl || '/');
          } catch {
            // Ignore history state errors
          }
          setPendingPasswordResetCode(null);
          if (completedEmail && firebaseUser) {
            showToast('Password updated successfully.');
          }
        }}
      />
    );
  }

  if (!firebaseUser || !firebaseUser.emailVerified || !profile) {
    const unverifiedEmail =
      firebaseUser && !firebaseUser.emailVerified
        ? firebaseUser.email || 'your email address'
        : null;
    return (
      <AuthGate
        onSignIn={handleGoogleSignIn}
        onCredentialSignIn={handleCredentialSignIn}
        onEmailSignUp={handleEmailSignUp}
        onSendPasswordReset={handleSendPasswordReset}
        unverifiedUserEmail={unverifiedEmail}
        onCheckEmailVerified={handleCheckEmailVerified}
        onResendVerificationEmail={handleResendVerificationEmail}
        onCancelUnverifiedSignOut={handleCancelUnverifiedSignOut}
        theme={theme}
        onThemeChange={setTheme}
        error={authError}
        pendingInvite={pendingInvite}
      />
    );
  }

  const hasPasswordProvider = firebaseUser.providerData.some((p) => p.providerId === 'password');

  const myBalance = balances.find((b) => b.memberId === currentUserMember?.id);
  const myNetDisplay = activeGroup && myBalance
    ? convertCurrency(myBalance.netBalanceBase, activeGroup.baseCurrency, activeDisplayCurrency)
    : 0;
  const myNetAccount = activeGroup && myBalance
    ? convertCurrency(myBalance.netBalanceBase, activeGroup.baseCurrency, accountCurrency)
    : 0;
  const totalSpendDisplay = activeGroup
    ? convertCurrency(totalGroupSpendBase, activeGroup.baseCurrency, activeDisplayCurrency)
    : 0;
  const totalSpendAccount = activeGroup
    ? convertCurrency(totalGroupSpendBase, activeGroup.baseCurrency, accountCurrency)
    : 0;
  const budgetDisplay = activeGroup
    ? convertCurrency(activeGroup.budgetLimit, activeGroup.baseCurrency, activeDisplayCurrency)
    : 0;
  const isGroupCreator = !!activeGroup && activeGroup.ownerId === firebaseUser.uid;
  const activeGroupTripDateLabel = activeGroup
    ? resolveGroupTripDateLabel(activeGroup, decryptedExpenses)
    : '';
  const overviewAvailableYears = Array.from(
    new Set(
      decryptedExpenses
        .map((e) => e.expenseDate.slice(0, 4))
        .filter((yr) => /^\d{4}$/.test(yr))
    )
  ).sort().reverse();
  const overviewYearOptions = [
    { value: 'all', label: 'All Years' },
    ...overviewAvailableYears.map((yr) => ({ value: yr, label: yr })),
  ];
  const overviewMonthlyExpenses =
    activeGroup && activeGroup.kind !== 'trip' && overviewYearFilter !== 'all'
      ? decryptedExpenses.filter((e) => e.expenseDate.startsWith(overviewYearFilter))
      : decryptedExpenses;
  const foreignCurrency: CurrencyCode | null = activeGroup
    ? activeDisplayCurrency !== accountCurrency
      ? activeDisplayCurrency
      : activeGroup.baseCurrency !== accountCurrency
      ? activeGroup.baseCurrency
      : null
    : null;
  const showTravelAccountConversion =
    !!activeGroup && activeGroup.kind === 'trip' && activeDisplayCurrency !== accountCurrency;
  const showSetupWizard = profile.onboardingCompleted !== true || replaySetupOpen;
  const showWelcomeTutorial =
    !showSetupWizard && ((profile.tutorialSeen !== true && !!activeGroup) || replayTutorialOpen);

  const AccountCurrencyNavIcon: React.FC<{ className?: string }> = ({ className }) => (
    <CurrencyIcon currency={accountCurrency} className={className} />
  );

  const primaryNavItems: { id: 'overview' | 'expenses' | 'analytics' | 'chat' | 'members'; label: string; Icon: React.FC<{ className?: string }> }[] = [
    { id: 'overview', label: 'Overview', Icon: LayoutDashboard },
    { id: 'expenses', label: 'Expenses', Icon: AccountCurrencyNavIcon },
    { id: 'analytics', label: 'Analytics', Icon: PieChart },
    { id: 'chat', label: 'Chat', Icon: MessageSquare },
    { id: 'members', label: 'Members', Icon: Users },
  ];

  const currencySelectOptions = CURRENCY_LIST.map((c) => ({
    value: c.code,
    label: `${c.code} (${c.symbol}) — ${c.name}`,
  }));

  const categoryFilterOptions = [
    { value: 'all', label: 'All Categories' },
    ...Object.entries(CATEGORY_LABELS).map(([k, v]) => ({ value: k, label: v })),
  ];

  const expenseSortOptions = [
    { value: 'date_desc', label: 'Date: Newest first' },
    { value: 'date_asc', label: 'Date: Oldest first' },
    { value: 'added_desc', label: 'Added: Latest first' },
    { value: 'added_asc', label: 'Added: 1. first' },
    { value: 'amount_desc', label: 'Amount: High to low' },
    { value: 'amount_asc', label: 'Amount: Low to high' },
    { value: 'title_asc', label: 'Name: A to Z' },
  ];

  const userPhoto = profile.photoUrl || firebaseUser.photoURL;
  const userInitials = (profile.displayName || profile.email || 'U')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  const isGroupWorkspacePage = activeTab !== 'settings' && activeTab !== 'profile';

  const renderGroupListButton = (grp: ExpenseGroup, isMobileDrawer: boolean) => {
    const isActive = grp.id === activeGroupId && isGroupWorkspacePage;
    const grpCurrency = profile.groupCurrencies?.[grp.id] || grp.baseCurrency;
    const labelName = getGroupDisplayName(grp);
    const isPinned = pinnedGroupSet.has(grp.id);
    return (
      <div
        key={grp.id}
        className={`w-full min-h-[40px] rounded-xl flex items-center gap-0.5 transition-colors ${
          isActive
            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900 font-semibold'
            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 border border-transparent'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            setActiveGroupId(grp.id);
            if (!isGroupWorkspacePage) setActiveTab('overview');
            if (isMobileDrawer) setMobileSidebarOpen(false);
          }}
          className="flex-1 min-w-0 min-h-[40px] pl-3 pr-1 py-2 text-left flex items-center justify-between gap-2 cursor-pointer"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            {grp.archived ? (
              <Archive className="w-4 h-4 shrink-0 text-slate-400 dark:text-slate-500" />
            ) : grp.kind === 'direct' ? (
              <UserIcon className="w-4 h-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
            ) : grp.kind === 'trip' ? (
              <Plane className="w-4 h-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
            ) : (
              <Home className="w-4 h-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
            )}
            <span className={`text-xs truncate ${grp.archived ? 'text-slate-500 dark:text-slate-400' : ''}`}>
              {labelName}
            </span>
          </span>
          <span className="font-mono text-[11px] text-slate-400 shrink-0">
            {grpCurrency}
          </span>
        </button>

        {!grp.archived && (
          <button
            type="button"
            onClick={() => handleTogglePinGroup(grp)}
            aria-label={isPinned ? `Unpin ${labelName}` : `Pin ${labelName} to top`}
            aria-pressed={isPinned}
            title={isPinned ? 'Pinned to top — click to unpin' : 'Pin to top'}
            className="min-h-[36px] min-w-[30px] pr-2 pl-1 flex items-center justify-center rounded-r-xl transition-transform active:scale-90 cursor-pointer shrink-0"
          >
            <svg
              viewBox="0 0 24 24"
              className={`w-4 h-4 transition-colors ${
                isPinned
                  ? 'text-[#FF5A5F]'
                  : 'text-slate-300 dark:text-slate-600 hover:text-slate-400 dark:hover:text-slate-400'
              }`}
              fill={isPinned ? 'currentColor' : 'none'}
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 20.6c-.35 0-.7-.13-.97-.37C7.1 16.72 3.25 13.43 3.25 9.2c0-2.95 2.3-5.2 5.15-5.2 1.56 0 2.97.72 3.6 1.92.63-1.2 2.04-1.92 3.6-1.92 2.85 0 5.15 2.25 5.15 5.2 0 4.23-3.85 7.52-7.78 11.03-.27.24-.62.37-.97.37Z" />
            </svg>
          </button>
        )}
      </div>
    );
  };

  const renderSidebarBody = (isMobileDrawer: boolean) => (
    <div className="flex flex-col h-full min-h-0">
      {/* User Dashboard Card + Full-Screen Payment QR Button */}
      <div className="flex items-stretch gap-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            setActiveTab('profile');
            if (isMobileDrawer) setMobileSidebarOpen(false);
          }}
          className={`flex-1 min-w-0 text-left flex items-center gap-3 p-2.5 rounded-xl border transition-colors cursor-pointer ${
            activeTab === 'profile'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-900'
              : 'bg-slate-100/80 dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-emerald-700/40 dark:hover:border-emerald-400/40'
          }`}
          title="Open Dashboard"
        >
          {userPhoto && !avatarFailed ? (
            <img
              src={userPhoto}
              alt={profile.displayName}
              referrerPolicy="no-referrer"
              onError={() => setAvatarFailed(true)}
              className="w-10 h-10 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-emerald-700 dark:bg-emerald-400 text-white dark:text-slate-950 font-display text-xs font-bold flex items-center justify-center shrink-0">
              {userInitials}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              {profile.displayName}
            </p>
            <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium truncate flex items-center gap-1">
              <LayoutDashboard className="w-3 h-3 shrink-0" />
              <span>Dashboard</span>
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            if (isMobileDrawer) setMobileSidebarOpen(false);
            setShowFullScreenQr(true);
          }}
          className="min-w-[46px] px-2.5 rounded-xl bg-slate-100/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-700/40 dark:hover:border-emerald-400/40 hover:bg-emerald-50/70 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          aria-label="View payment QR code in full screen"
          title="View payment QR code"
        >
          <QrCode className="w-5 h-5" />
        </button>
      </div>

      {/* Single Smooth Scrollable Workspace List (No Visible Scrollbar) */}
      <div className="mt-4 flex-1 min-h-0 seamless-scroll pr-0.5 space-y-5">
        {/* Trips & Households */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Trips &amp; Households
            </span>
            <span className="font-mono text-[11px] text-slate-400">
              {activeSharedGroups.length}
            </span>
          </div>

          <div className="space-y-1">
            {activeSharedGroups.length > 0 ? (
              activeSharedGroups.map((grp) => renderGroupListButton(grp, isMobileDrawer))
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 px-1 py-1.5">
                No active trips or households yet.
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setMobileSidebarOpen(false);
              setShowGroupModal(true);
            }}
            className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-emerald-700 dark:text-emerald-400 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Create or Join Group</span>
          </button>
        </div>

        {/* Friends (1-to-1 Individuals) */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Friends
            </span>
            <span className="font-mono text-[11px] text-slate-400">
              {activeDirectContacts.length}
            </span>
          </div>

          <div className="space-y-1">
            {activeDirectContacts.length > 0 ? (
              activeDirectContacts.map((contact) => renderGroupListButton(contact, isMobileDrawer))
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 px-1 py-1.5">
                Track 1-to-1 expenses with friends outside groups.
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setMobileSidebarOpen(false);
              setShowInviteIndividualModal(true);
            }}
            className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-emerald-700 dark:text-emerald-400 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add Friends</span>
          </button>
        </div>

        {/* Archived Groups & Direct Ledgers */}
        {archivedGroups.length > 0 && (
          <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80">
            <button
              type="button"
              onClick={() => setShowArchivedInSidebar((v) => !v)}
              className="w-full px-2 py-1.5 rounded-lg text-left flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <Archive className="w-3.5 h-3.5" />
                <span>Archived ({archivedGroups.length})</span>
              </span>
              {showArchivedInSidebar ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>
            {showArchivedInSidebar && (
              <div className="mt-1 space-y-1">
                {archivedGroups.map((grp) => renderGroupListButton(grp, isMobileDrawer))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Settings Button */}
      <div className="pt-3 mt-3 border-t border-slate-200 dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => {
            setActiveTab('settings');
            setMobileSidebarOpen(false);
          }}
          className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
            activeTab === 'settings'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900 font-semibold'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 border border-transparent font-medium'
          }`}
        >
          <span className="flex items-center gap-2.5 text-xs">
            <Settings className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <span>Settings</span>
          </span>
        </button>
      </div>

      {/* Footer: Frontier Forge Logo + Sync + Sign Out */}
      <div className="pt-3 mt-3 border-t border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex flex-col items-start gap-0.5 shrink-0 pointer-events-none select-none">
            <FrontierForgeLogo className="h-7" />
            <span className="text-[10px] leading-tight text-slate-500 dark:text-slate-400">
              by StormLabs
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span
              className={`inline-flex items-center gap-1 whitespace-nowrap font-medium ${
                isOnline
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
              title={
                !isOnline
                  ? 'Offline — changes queued locally'
                  : hasPendingSync
                  ? 'Syncing changes...'
                  : 'Synced live'
              }
            >
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${
                  isOnline && hasPendingSync ? 'animate-spin' : ''
                }`}
              />
              <span>Sync</span>
            </span>

            <button
              type="button"
              onClick={() => signOut(auth)}
              className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              title="Sign out"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="h-dvh w-full max-w-full overflow-hidden print:h-auto print:overflow-visible flex flex-col bg-slate-50 dark:bg-[#090D16] text-slate-900 dark:text-slate-100">
      {/* Desktop Top Bar (Always Visible, Strict 3-Zone Contract) */}
      <header className="hidden lg:flex items-center justify-between gap-8 px-6 h-16 shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md z-30 no-print">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('profile');
          }}
          aria-label="PaySplitr Home"
          className="inline-flex items-center shrink-0"
        >
          <BrandLogo className="h-7" />
        </a>

        {isGroupWorkspacePage && activeGroup && (
          <nav className="flex items-center gap-6" aria-label="Primary workspace navigation">
            {primaryNavItems.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                data-tour={`tab-${id}`}
                onClick={() => setActiveTab(id)}
                className={`text-sm font-medium whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                  activeTab === id
                    ? 'border-emerald-700 dark:border-emerald-400 text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
        )}

        <div className="shrink-0">
          {isGroupWorkspacePage && activeGroup && (
            <button
              type="button"
              data-tour="add-expense"
              onClick={() => {
                setEditingExpense(null);
                setShowExpenseSheet(true);
              }}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Expense</span>
            </button>
          )}
        </div>
      </header>

      {/* Mobile Compact Header (< 1024px, Always Visible) with Safe-Area Seamless Fill */}
      <header className="lg:hidden shrink-0 z-30 pt-safe border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 no-print">
        <div className="h-14 px-3 sm:px-4 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              data-tour="sidebar-menu"
              onClick={() => setMobileSidebarOpen(true)}
              className="min-h-[44px] min-w-[44px] -ml-1.5 sm:-ml-2 flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              aria-label="Open sidebar menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                setActiveTab('profile');
              }}
              aria-label="PaySplitr Home"
              className="inline-flex items-center min-w-0 shrink"
            >
              <BrandLogo className="h-[18px] min-[360px]:h-[22px] sm:h-6 max-w-[122px] min-[360px]:max-w-full" />
            </a>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowAlertsDrawer(true)}
              className="relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 cursor-pointer"
              aria-label="Open notifications"
            >
              <Bell className="w-5 h-5" />
              {unreadAlertCount > 0 && (
                <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-red-600" />
              )}
            </button>
            {isGroupWorkspacePage && activeGroup && (
              <button
                type="button"
                data-tour="add-expense"
                onClick={() => {
                  setEditingExpense(null);
                  setShowExpenseSheet(true);
                }}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Expense</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Sidebar Slide-Over Drawer with Smooth Animation & Matching Topbar Height */}
      <AnimatePresence>
        {mobileSidebarOpen && (
          <div
            className="lg:hidden fixed inset-0 z-50 flex no-print"
            role="dialog"
            aria-modal="true"
            aria-label="Sidebar navigation"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 bg-black/50 backdrop-blur-xs"
              onClick={() => setMobileSidebarOpen(false)}
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-72 max-w-[85vw] h-full bg-white dark:bg-slate-950 border-r border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl"
            >
              {/* Exact pt-safe + h-14 topbar matching mobile page header with identical hamburger toggle */}
              <div className="pt-safe bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 shrink-0">
                <div className="h-14 px-3 sm:px-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => setMobileSidebarOpen(false)}
                      className="min-h-[44px] min-w-[44px] -ml-1.5 sm:-ml-2 flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      aria-label="Close sidebar menu"
                    >
                      <Menu className="w-5 h-5" />
                    </button>
                    <BrandLogo className="h-[22px] max-w-full" />
                  </div>
                </div>
              </div>
              <div className="flex-1 min-h-0 p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">{renderSidebarBody(true)}</div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <div className="flex-1 min-h-0 max-w-7xl w-full mx-auto flex flex-col lg:flex-row overflow-hidden print:overflow-visible">
        {/* Desktop Sidebar (full height below always-visible h-16 topbar) */}
        <aside
          data-tour="sidebar-menu"
          className="hidden lg:flex lg:w-64 lg:shrink-0 h-full flex-col border-r border-slate-200 dark:border-slate-800 bg-white/50 dark:bg-slate-950/40 p-4 no-print"
        >
          {renderSidebarBody(false)}
        </aside>

        {/* Workspace Column: Persistent Group/Friends Name Bar + Scrollable Canvas */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden print:overflow-visible">
          {/* Persistent Group / Friends / Page Name Bar (pinned directly below PaySplitr top bar) */}
          <div className="shrink-0 z-20 px-4 sm:px-6 lg:px-8 py-3 sm:py-3.5 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 no-print">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {activeTab === 'settings' ? (
                  <Settings className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                ) : activeTab === 'profile' ? (
                  <LayoutDashboard className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                ) : activeGroup?.archived ? (
                  <Archive className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0" />
                ) : activeGroup?.kind === 'direct' ? (
                  <UserIcon className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                ) : activeGroup?.kind === 'trip' ? (
                  <Plane className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                ) : (
                  <Home className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                )}
                <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white truncate">
                  {activeTab === 'settings'
                    ? 'Settings'
                    : activeTab === 'profile'
                    ? 'Dashboard'
                    : activeGroup
                    ? activeGroupDisplayName
                    : 'Welcome to PaySplitr'}
                </h1>
                {isGroupWorkspacePage &&
                  activeGroup &&
                  activeGroup.kind !== 'direct' &&
                  activeGroup.ownerId === firebaseUser.uid && (
                    <button
                      type="button"
                      onClick={() => openEditGroupModal(activeGroup)}
                      className="min-h-[32px] min-w-[32px] p-1.5 rounded-lg text-slate-400 hover:text-emerald-700 dark:text-slate-500 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors cursor-pointer shrink-0 flex items-center justify-center"
                      aria-label="Edit group name"
                      title="Edit group name"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                  )}
                {activeGroup?.archived && isGroupWorkspacePage && (
                  <span className="text-xs font-medium text-amber-700 dark:text-amber-400 shrink-0">
                    (Archived)
                  </span>
                )}
              </div>
              {activeGroup && isGroupWorkspacePage && (
                <div className="mt-1 space-y-1.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {activeGroup.kind === 'direct'
                      ? 'Friends · 1-to-1 Ledger'
                      : activeGroup.kind === 'trip'
                      ? `Trip Ledger${activeGroupTripDateLabel ? ` · ${activeGroupTripDateLabel}` : ''}`
                      : 'Household Ledger'}{' '}
                    · Base {activeGroup.baseCurrency} · Displaying in {activeDisplayCurrency}
                  </p>
                  {foreignCurrency && (
                    <div className="inline-flex flex-wrap items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-100/90 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
                      <Globe className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                        {formatConversionRateLabel(foreignCurrency, accountCurrency)}
                      </span>
                      <span className="text-slate-400 dark:text-slate-500">
                        ·{' '}
                        {liveFx.source === 'live'
                          ? 'Live FX'
                          : liveFx.source === 'cached'
                          ? 'Cached FX'
                          : 'Default FX'}
                      </span>
                      <button
                        type="button"
                        onClick={() => liveFx.refresh()}
                        disabled={liveFx.refreshing}
                        className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline disabled:opacity-50 cursor-pointer"
                        title="Refresh live exchange rate"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${liveFx.refreshing ? 'animate-spin' : ''}`}
                        />
                        <span>Refresh</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowAlertsDrawer(true)}
                className="hidden lg:flex relative min-h-[40px] px-3.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                <span>Alerts</span>
                {unreadAlertCount > 0 && (
                  <span className="font-mono text-[11px] font-bold text-red-600 dark:text-red-400">
                    ({unreadAlertCount})
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Main Workspace Canvas (seamless mouse-wheel & finger-swipe scroll, hidden scrollbar) */}
          <main className="flex-1 min-w-0 min-h-0 overflow-x-hidden seamless-scroll print:overflow-visible p-4 sm:p-6 lg:p-8 pb-6 lg:pb-8 space-y-5">
          {/* Empty State if user has no groups */}
          {!activeGroup && isGroupWorkspacePage && (
            <div className="p-8 sm:p-12 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center max-w-xl mx-auto space-y-5">
              <div className="w-12 h-12 mx-auto rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 flex items-center justify-center text-emerald-700 dark:text-emerald-400">
                <Users className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  Create your first trip or household ledger
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Start tracking shared INR and multi-currency expenses with real-time debt simplification and direct UPI settlements.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowGroupModal(true)}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create or Join Group</span>
                </button>
                <button
                  type="button"
                  onClick={handleLoadGoaDemo}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  <span>Load Sample Goa Trip (INR + USD)</span>
                </button>
              </div>
            </div>
          )}

          {/* OVERVIEW TAB */}
          {activeGroup && activeTab === 'overview' && (
            <div className="space-y-6">
              {/* Total Group Spend Hero Card with Dashboard-Matched Category Gradient */}
              <GroupSpendHeroCard
                expenses={decryptedExpenses}
                settlementsCount={rawSettlements.length}
                baseCurrency={activeGroup.baseCurrency}
                displayCurrency={activeDisplayCurrency}
                totalSpendDisplay={totalSpendDisplay}
                showTravelAccountConversion={showTravelAccountConversion}
                totalSpendAccount={totalSpendAccount}
                accountCurrency={accountCurrency}
              />

              {/* Secondary KPI Row: Your Net Position & Group Budget Cap */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Your Net Position
                  </p>
                  <p
                    className={`font-mono text-2xl font-bold mt-1.5 ${
                      myNetDisplay > 0.01
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : myNetDisplay < -0.01
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {myNetDisplay >= 0 ? '+' : '-'}
                    {formatMoney(Math.abs(myNetDisplay), activeDisplayCurrency)}
                  </p>
                  {showTravelAccountConversion && (
                    <p className="font-mono text-xs text-slate-400/75 dark:text-slate-500/80 mt-0.5">
                      ≈ {myNetAccount >= 0 ? '+' : '-'}
                      {formatMoney(Math.abs(myNetAccount), accountCurrency)}
                    </p>
                  )}
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {myNetDisplay > 0.01
                      ? 'You are owed by the group'
                      : myNetDisplay < -0.01
                      ? 'You owe toward group balances'
                      : 'All squared up'}
                  </p>
                </div>

                <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Group Budget Cap
                  </p>
                  <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white mt-1.5">
                    {budgetDisplay > 0 ? formatMoney(budgetDisplay, activeDisplayCurrency) : 'No Cap'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {budgetDisplay > 0
                      ? `${Math.round((totalSpendDisplay / budgetDisplay) * 100)}% utilized`
                      : 'Set a budget limit in group settings'}
                  </p>
                </div>
              </div>

              {/* Simplified Debts + Payment Gateway Settle Up */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <section className="lg:col-span-7 p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Simplified Trip Settlements
                    </h2>
                    <ArrowRightLeft className="w-4 h-4 text-slate-400" />
                  </div>

                  {simplifiedDebts.length === 0 ? (
                    <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                      Everyone is settled up. Log a new expense to update balances.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {simplifiedDebts.map((debt) => {
                        const amtDisplay = convertCurrency(
                          debt.amountBase,
                          activeGroup.baseCurrency,
                          activeDisplayCurrency
                        );
                        const isUserDebtor = Boolean(
                          currentUserMember && debt.fromMemberId === currentUserMember.id
                        );
                        const isUserCreditor = Boolean(
                          currentUserMember && debt.toMemberId === currentUserMember.id
                        );
                        const debtKey = `${activeGroup.id}:${debt.fromMemberId}:${debt.toMemberId}`;
                        const recipientCooldownKey = getNudgeRecipientKey(debt);
                        const lastNudgedAt = nudgeCooldowns[recipientCooldownKey] || 0;
                        const isNudging = nudgingDebtKey === debtKey;
                        const wasNudged = nudgeClockMs - lastNudgedAt < NUDGE_COOLDOWN_MS;

                        return (
                          <div
                            key={`${debt.fromMemberId}-${debt.toMemberId}`}
                            className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-slate-900 dark:text-white">
                                <span className="font-semibold">{debt.fromName}</span> owes{' '}
                                <span className="font-semibold">{debt.toName}</span>
                              </p>
                              <p className="font-mono text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5 flex-wrap">
                                <span>{formatMoney(amtDisplay, activeDisplayCurrency)}</span>
                                {showTravelAccountConversion && (
                                  <span className="text-[11px] text-slate-400/75 dark:text-slate-500/80">
                                    (≈{' '}
                                    {formatMoney(
                                      convertCurrency(
                                        debt.amountBase,
                                        activeGroup.baseCurrency,
                                        accountCurrency
                                      ),
                                      accountCurrency
                                    )}
                                    )
                                  </span>
                                )}
                              </p>
                            </div>

                            {isUserDebtor && (
                              <button
                                type="button"
                                onClick={() => setSettlingDebt(debt)}
                                className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 text-white dark:text-slate-950 text-xs font-semibold whitespace-nowrap cursor-pointer"
                              >
                                Pay via UPI
                              </button>
                            )}

                            {!isUserDebtor && isUserCreditor && (
                              <button
                                type="button"
                                disabled={isNudging || wasNudged}
                                onClick={() => handleNudgeDebtor(debt)}
                                className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                                  wasNudged
                                    ? 'border border-amber-500 dark:border-amber-400 bg-transparent text-amber-600 dark:text-amber-400 cursor-default'
                                    : 'bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-slate-950 cursor-pointer disabled:opacity-60'
                                }`}
                              >
                                {wasNudged ? (
                                  <Check className="w-3.5 h-3.5 shrink-0" />
                                ) : (
                                  <BellRing className="w-3.5 h-3.5 shrink-0" />
                                )}
                                <span>{isNudging ? 'Nudging...' : 'Nudge'}</span>
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Group Companions & Debt Distribution */}
                <section className="lg:col-span-5 p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Member Balance Distribution
                  </h2>

                  <DebtDistributionChart
                    balances={balances}
                    groupCurrency={activeGroup.baseCurrency}
                    displayCurrency={activeDisplayCurrency}
                  />
                </section>
              </div>

              {/* Monthly Trend Preview + Recent Transactions */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <section className="lg:col-span-6 p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Monthly Spending Pattern
                    </h2>
                    <div className="flex items-center gap-2.5">
                      {activeGroup.kind !== 'trip' && (
                        <CustomSelect
                          value={overviewYearFilter}
                          onChange={setOverviewYearFilter}
                          options={overviewYearOptions}
                          ariaLabel="Filter monthly spending by year"
                          compact
                          mono
                          className="w-28"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => setActiveTab('analytics')}
                        className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer whitespace-nowrap"
                      >
                        Full Report
                      </button>
                    </div>
                  </div>
                  <MonthlySpendingChart
                    data={aggregateMonthlySpending(
                      overviewMonthlyExpenses,
                      activeGroup.baseCurrency,
                      activeDisplayCurrency
                    )}
                    currency={activeDisplayCurrency}
                  />
                </section>

                <section className="lg:col-span-6 p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Recent Activity
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('expenses')}
                      className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      View All
                    </button>
                  </div>

                  {decryptedExpenses.length === 0 ? (
                    <div className="py-8 text-center space-y-3">
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        No expenses logged in {activeGroup.name} yet.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingExpense(null);
                          setShowExpenseSheet(true);
                        }}
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
                      >
                        Log First Expense
                      </button>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {decryptedExpenses.slice(0, 5).map((exp) => (
                        <div key={exp.id} className="py-3 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                              {exp.title}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                              {memberLookup.get(exp.paidByMemberId) || 'Member'} paid ·{' '}
                              {CATEGORY_LABELS[exp.category]} · {exp.expenseDate}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-mono text-sm font-semibold text-slate-900 dark:text-white">
                              {formatMoney(
                                convertCurrency(
                                  exp.baseAmount,
                                  activeGroup.baseCurrency,
                                  activeDisplayCurrency
                                ),
                                activeDisplayCurrency
                              )}
                            </p>
                            {showTravelAccountConversion && (
                              <p className="font-mono text-[11px] text-slate-400/75 dark:text-slate-500/80">
                                ≈{' '}
                                {formatMoney(
                                  convertCurrency(
                                    exp.baseAmount,
                                    activeGroup.baseCurrency,
                                    accountCurrency
                                  ),
                                  accountCurrency
                                )}
                              </p>
                            )}
                            {exp.currency !== activeDisplayCurrency &&
                              (!showTravelAccountConversion || exp.currency !== accountCurrency) && (
                                <p className="font-mono text-[11px] text-slate-400">
                                  {formatMoney(exp.amount, exp.currency)}
                                </p>
                              )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {/* Group-Specific Display Currency Switcher */}
              <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 flex items-center justify-center text-emerald-700 dark:text-emerald-400 shrink-0">
                    <Globe className="w-5 h-5" />
                  </div>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Display Currency for {activeGroupDisplayName}
                  </h2>
                </div>
                <div className="w-full sm:w-64 shrink-0">
                  <CustomSelect
                    id="overview-currency-select"
                    value={activeDisplayCurrency}
                    onChange={(val) => handleGroupDisplayCurrencyChange(val as CurrencyCode)}
                    options={currencySelectOptions}
                    ariaLabel="Select display currency for this ledger"
                    mono
                  />
                </div>
              </section>

              {/* Creator Management (Moved below Trip/Group Currency Selection Box) */}
              {isGroupCreator && (
                <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white min-w-0">
                    {activeGroup.kind === 'direct'
                      ? '1-to-1 Ledger Management'
                      : activeGroup.kind === 'trip'
                      ? 'Trip Management'
                      : 'Household Management'}
                  </h2>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={archivingGroup}
                      onClick={() => handleToggleArchiveGroup(activeGroup)}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {activeGroup.archived ? (
                        <>
                          <ArchiveRestore className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                          <span>Unarchive</span>
                        </>
                      ) : (
                        <>
                          <Archive className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                          <span>Archive</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setGroupPendingDelete(activeGroup)}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl border border-red-200 dark:border-red-900/80 bg-red-50/70 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-950/60 text-red-700 dark:text-red-400 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Delete</span>
                    </button>
                  </div>
                </section>
              )}
            </div>
          )}

          {/* EXPENSES TAB */}
          {activeGroup && activeTab === 'expenses' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search expenses or number... (press /)"
                    className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
                  />
                </div>

                <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 shrink-0">
                  <CustomSelect
                    value={categoryFilter}
                    onChange={(v) => setCategoryFilter(v as 'all' | ExpenseCategory)}
                    options={categoryFilterOptions}
                    ariaLabel="Filter by expense category"
                    className="w-full sm:w-44"
                  />
                  <CustomSelect
                    value={expenseSort}
                    onChange={(v) =>
                      setExpenseSort(
                        v as
                          | 'date_desc'
                          | 'date_asc'
                          | 'added_desc'
                          | 'added_asc'
                          | 'amount_desc'
                          | 'amount_asc'
                          | 'title_asc'
                      )
                    }
                    options={expenseSortOptions}
                    ariaLabel="Sort expenses"
                    className="w-full sm:w-48"
                  />
                </div>
              </div>

              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                {filteredExpenses.length === 0 ? (
                  <div className="p-10 text-center space-y-3">
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      No expenses found matching your filter.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingExpense(null);
                        setShowExpenseSheet(true);
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
                    >
                      Log Expense
                    </button>
                  </div>
                ) : (
                  filteredExpenses.map((exp) => {
                    const expenseNum = expenseOrderMap.get(exp.id) ?? 1;
                    return (
                      <div
                        key={exp.id}
                        className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <span
                            className="font-mono text-sm font-semibold text-slate-400 dark:text-slate-500 tabular-nums shrink-0 pt-0.5 min-w-[2.25ch]"
                            aria-label={`Expense number ${expenseNum}`}
                          >
                            {expenseNum}.
                          </span>
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                                {exp.title}
                              </p>
                              {exp.hasPendingWrites && (
                                <span className="text-[11px] font-mono text-amber-600 dark:text-amber-400">
                                  · Queued
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {exp.expenseDate} · {CATEGORY_LABELS[exp.category]} · Paid by{' '}
                              {memberLookup.get(exp.paidByMemberId) || 'Member'} · Split {exp.splitType}
                            </p>
                            {exp.notes && (
                              <p className="text-xs text-slate-600 dark:text-slate-400 italic">
                                {exp.notes}
                              </p>
                            )}
                          </div>
                        </div>

                      <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                        <div className="sm:text-right">
                          <p className="font-mono text-lg sm:text-xl font-extrabold tracking-tight tabular-nums text-slate-900 dark:text-white">
                            {formatMoney(
                              convertCurrency(
                                exp.baseAmount,
                                activeGroup.baseCurrency,
                                activeDisplayCurrency
                              ),
                              activeDisplayCurrency
                            )}
                          </p>
                          {showTravelAccountConversion && (
                            <p className="font-mono text-[11px] text-slate-400/75 dark:text-slate-500/80">
                              ≈{' '}
                              {formatMoney(
                                convertCurrency(
                                  exp.baseAmount,
                                  activeGroup.baseCurrency,
                                  accountCurrency
                                ),
                                accountCurrency
                              )}
                            </p>
                          )}
                          {exp.currency !== activeDisplayCurrency &&
                            (!showTravelAccountConversion || exp.currency !== accountCurrency) && (
                              <p className="font-mono text-[11px] text-slate-400">
                                Orig: {formatMoney(exp.amount, exp.currency)}
                              </p>
                            )}
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingExpense(exp);
                              setShowExpenseSheet(true);
                            }}
                            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                            aria-label="Edit expense"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpensePendingDelete(exp)}
                            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 cursor-pointer"
                            aria-label="Delete expense"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      </div>
                    );
                  })
                )}
              </div>

              {decryptedSettlements.length > 0 && (
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Recorded Settlements
                  </h3>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {decryptedSettlements.map((st) => {
                      const isRebalance = st.transactionRef.startsWith('REBAL-');
                      const fromLabel = memberLookup.get(st.fromMemberId) || 'Removed member';
                      const toLabel = memberLookup.get(st.toMemberId) || 'Removed member';
                      return (
                        <div key={st.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                          <div>
                            <p className="font-medium text-slate-800 dark:text-slate-200">
                              {isRebalance && st.memo
                                ? st.memo
                                : `${fromLabel} paid ${toLabel}`}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 mt-0.5">
                              {isRebalance
                                ? 'Balance adjustment'
                                : st.method === 'upi_qr'
                                ? 'UPI'
                                : st.method}{' '}
                              · Ref: {st.transactionRef}
                              {!isRebalance && st.memo ? ` · ${st.memo}` : ''}
                            </p>
                          </div>
                          <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                            {formatMoney(
                              convertCurrency(st.baseAmount, activeGroup.baseCurrency, activeDisplayCurrency),
                              activeDisplayCurrency
                            )}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ANALYTICS TAB */}
          {activeGroup && activeTab === 'analytics' && (
            <Suspense
              fallback={
                <div className="py-12 flex items-center justify-center">
                  <div className="w-7 h-7 rounded-full border-2 border-emerald-700 dark:border-emerald-400 border-t-transparent animate-spin" />
                </div>
              }
            >
              <AnalyticsReportsView
                group={activeGroup}
                displayName={activeGroupDisplayName}
                members={members}
                expenses={decryptedExpenses}
                balances={balances}
                reportCurrency={activeDisplayCurrency}
              />
            </Suspense>
          )}

          {/* CHAT TAB */}
          {activeGroup && activeTab === 'chat' && (
            <ChatView
              group={activeGroup}
              displayName={activeGroupDisplayName}
              currentUserUid={firebaseUser.uid}
              members={members}
              messages={messages}
              onSendMessage={handleSendMessage}
            />
          )}

          {/* MEMBERS TAB */}
          {activeGroup && activeTab === 'members' && (
            <MembersView
              group={activeGroup}
              groupDisplayName={activeGroupDisplayName}
              members={members}
              expenses={decryptedExpenses}
              settlements={rawSettlements}
              balances={balances}
              displayCurrency={activeDisplayCurrency}
              currentUserUid={firebaseUser.uid}
              currentUserPhotoUrl={userPhoto || undefined}
              isGroupOwner={isGroupCreator}
              copiedInvite={copiedInvite}
              onCopyInviteCode={() => {
                navigator.clipboard.writeText(activeGroup.inviteCode);
                setCopiedInvite(true);
                setTimeout(() => setCopiedInvite(false), 1800);
              }}
              onOpenShareInvite={() => setShowShareInviteModal(true)}
              onAddPlaceholderMember={handleAddPlaceholderMember}
              onMigratePlaceholderMember={handleMigratePlaceholderMember}
              onRemoveMember={handleRemoveMember}
            />
          )}

          {/* PROFILE & CROSS-GROUP ANALYTICS TAB */}
          {activeTab === 'profile' && (
            <Suspense
              fallback={
                <div className="py-12 flex items-center justify-center">
                  <div className="w-7 h-7 rounded-full border-2 border-emerald-700 dark:border-emerald-400 border-t-transparent animate-spin" />
                </div>
              }
            >
              <ProfileAnalyticsView
                profile={profile}
                currentUserUid={firebaseUser.uid}
                googlePhotoUrl={firebaseUser.photoURL}
                groups={groups}
                accountCurrency={accountCurrency}
                getGroupDisplayName={getGroupDisplayName}
                onOpenGroup={(groupId) => {
                  setActiveGroupId(groupId);
                  setActiveTab('overview');
                }}
              />
            </Suspense>
          )}

          {/* SETTINGS TAB */}
          {activeTab === 'settings' && (
            <Suspense
              fallback={
                <div className="py-12 flex items-center justify-center">
                  <div className="w-7 h-7 rounded-full border-2 border-emerald-700 dark:border-emerald-400 border-t-transparent animate-spin" />
                </div>
              }
            >
              <SecurityVaultView
                profile={profile}
                googlePhotoUrl={firebaseUser.photoURL}
                hasPasswordProvider={hasPasswordProvider}
                theme={theme}
                onThemeChange={setTheme}
                onUpdateProfile={handleUpdateProfile}
                onSavePhoneNumber={claimPhoneNumber}
                onCheckPhoneAvailability={checkPhoneAvailability}
                onRequestPhoneChangeOtp={handleRequestPhoneChangeOtp}
                onVerifyAndSavePhoneChange={handleVerifyAndSavePhoneChange}
                onSetLoginPassword={handleSetLoginPassword}
                onSendSelfPasswordReset={handleSendSelfPasswordReset}
                onProfileNameSaved={handleProfileNameSaved}
                onProfileUpiSaved={handleProfileUpiSaved}
                onOpenFullScreenQr={() => setShowFullScreenQr(true)}
                onRepeatWelcome={handleRepeatAccountWelcome}
                onReplayTutorial={handleReplayQuickTour}
              />
            </Suspense>
          )}
          </main>
        </div>
      </div>

      {/* Mobile Bottom Thumb-Zone Navigation (< 1024px, Only on Group / Trip / Friends Pages) */}
      {isGroupWorkspacePage && activeGroup && (
        <nav
          aria-label="Mobile bottom navigation"
          className="lg:hidden shrink-0 z-40 pt-2.5 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] px-1 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center no-print"
        >
          {primaryNavItems.map(({ id, label, Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                data-tour={`tab-${id}`}
                onClick={() => setActiveTab(id)}
                className={`py-1 min-h-[44px] flex flex-col items-center justify-center gap-1 cursor-pointer ${
                  isActive
                    ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span className="text-[10px] leading-none tracking-tight">{label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {/* Modals & Sheets */}
      <Suspense fallback={null}>
        {activeGroup && showExpenseSheet && (
          <AddExpenseSheet
            open={showExpenseSheet}
            onClose={() => {
              setShowExpenseSheet(false);
              setEditingExpense(null);
            }}
            groupCurrency={activeGroup.baseCurrency}
            members={members}
            currentUserMemberId={currentUserMember?.id || ''}
            editingExpense={editingExpense}
            requireBiometricForNew={Boolean(profile.expenseBiometricEnabled)}
            onSubmit={handleSaveExpense}
          />
        )}

        {pendingExpenseBio && (
          <ExpenseBiometricPrompt
            open={!!pendingExpenseBio}
            mode={pendingExpenseBio.mode}
            uid={firebaseUser.uid}
            email={profile.email}
            displayName={profile.displayName}
            webauthnCredentialId={profile.webauthnCredentialId}
            pinHash={profile.pinHash}
            expenseTitle={pendingExpenseBio.title}
            expenseAmount={pendingExpenseBio.amount}
            expenseCurrency={pendingExpenseBio.currency}
            onCredentialRegistered={async (credId) => {
              await handleUpdateProfile({ webauthnCredentialId: credId });
            }}
            onVerified={() => resolveExpenseBiometric(true)}
            onCancel={() => resolveExpenseBiometric(false)}
            onOpenSettings={() => {
              setShowExpenseSheet(false);
              setEditingExpense(null);
              setExpensePendingDelete(null);
              setActiveTab('settings');
            }}
          />
        )}

        {activeGroup && settlingDebt && (
          <SettleUpModal
            open={!!settlingDebt}
            onClose={() => setSettlingDebt(null)}
            debt={settlingDebt}
            groupName={activeGroupDisplayName}
            groupCurrency={activeGroup.baseCurrency}
            currentUserMemberId={currentUserMember?.id || ''}
            onOpenSettings={() => setActiveTab('settings')}
            onRemindRecipientInChat={handleRemindRecipientInChat}
            onConfirmSettlement={handleConfirmSettlement}
          />
        )}

        {showGroupModal && (
          <CreateJoinGroupModal
            open={showGroupModal}
            onClose={() => setShowGroupModal(false)}
            defaultCurrency={accountCurrency}
            onCreateGroup={handleCreateGroup}
            onJoinGroup={handleJoinGroup}
          />
        )}

        {showInviteIndividualModal && (
          <AddFriendModal
            open={showInviteIndividualModal}
            onClose={() => setShowInviteIndividualModal(false)}
            currentUserUid={firebaseUser.uid}
            currentUserFriendCardId={buildFriendCardDocId(
              profile.displayName || firebaseUser.displayName || 'PaySplitr User',
              firebaseUser.uid
            )}
            currentUserName={profile.displayName}
            currentUserPhotoUrl={userPhoto || undefined}
            onAddFriendByUid={handleAddFriendByUid}
          />
        )}

        {activeGroup && showShareInviteModal && (
          <ShareInviteModal
            open={showShareInviteModal}
            onClose={() => setShowShareInviteModal(false)}
            inviteCode={activeGroup.inviteCode}
            groupName={activeGroupDisplayName}
            inviterName={profile.displayName}
            kind={activeGroup.kind}
            tripDate={activeGroupTripDateLabel}
          />
        )}
      </Suspense>

      {/* Pending Invite Link Confirmation Modal */}
      {pendingInvite && !showSetupWizard && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="join-invite-link-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 flex items-center justify-center text-emerald-700 dark:text-emerald-400 shrink-0">
                  {pendingInvite.kind === 'household' ? (
                    <Home className="w-5 h-5" />
                  ) : pendingInvite.kind === 'direct' ? (
                    <UserIcon className="w-5 h-5" />
                  ) : (
                    <Plane className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <h2
                    id="join-invite-link-title"
                    className="font-display text-base font-bold text-slate-900 dark:text-white truncate"
                  >
                    {pendingInvite.groupName || 'Join Shared Ledger'}
                  </h2>
                  {pendingInvite.tripDate && (
                    <p className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1 mt-0.5">
                      <Calendar className="w-3.5 h-3.5" />
                      <span>{pendingInvite.tripDate}</span>
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                disabled={joiningPendingInvite}
                onClick={clearPendingInviteState}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Dismiss invite"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {pendingInvite.inviterName || 'A friend'} invited you to join the{' '}
              <strong className="text-slate-900 dark:text-white">
                {pendingInvite.groupName || 'Group'}
              </strong>{' '}
              on PaySplitr.
            </p>

            <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">Invite Code</span>
              <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                {pendingInvite.code}
              </span>
            </div>

            {pendingInviteError && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {pendingInviteError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={joiningPendingInvite}
                onClick={clearPendingInviteState}
                className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium cursor-pointer"
              >
                Not Now
              </button>
              <button
                type="button"
                disabled={joiningPendingInvite}
                onClick={async () => {
                  setJoiningPendingInvite(true);
                  setPendingInviteError(null);
                  try {
                    await handleJoinGroup(pendingInvite.code);
                    clearPendingInviteState();
                  } catch (err) {
                    setPendingInviteError(
                      err instanceof Error ? err.message : 'Unable to join with this invite link.'
                    );
                  } finally {
                    setJoiningPendingInvite(false);
                  }
                }}
                className="min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 disabled:opacity-60 text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Users className="w-4 h-4" />
                <span>{joiningPendingInvite ? 'Joining...' : 'Join Now'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pending Friend Link Confirmation Modal (opened via Phone Camera QR or Shared Link) */}
      {pendingFriendUid && pendingFriendCard && !pendingInvite && !showSetupWizard && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-friend-link-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-full overflow-hidden bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 flex items-center justify-center text-emerald-700 dark:text-emerald-400 shrink-0">
                  {pendingFriendCard.photoUrl ? (
                    <img
                      src={pendingFriendCard.photoUrl}
                      alt={pendingFriendCard.displayName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <UserPlus className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <h2
                    id="add-friend-link-title"
                    className="font-display text-base font-bold text-slate-900 dark:text-white truncate"
                  >
                    Add {pendingFriendCard.displayName} to Friends?
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    You&rsquo;ll both appear in each other&rsquo;s Friends list for 1-to-1 expenses and chat.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={clearPendingFriendState}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                aria-label="Dismiss"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {pendingFriendError && (
              <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-xl px-3 py-2">
                {pendingFriendError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={clearPendingFriendState}
                className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium cursor-pointer"
              >
                Not Now
              </button>
              <button
                type="button"
                disabled={addingPendingFriend}
                onClick={async () => {
                  setAddingPendingFriend(true);
                  setPendingFriendError(null);
                  try {
                    await handleAddFriendByUid(pendingFriendUid);
                    clearPendingFriendState();
                  } catch (err) {
                    setPendingFriendError(
                      err instanceof Error ? err.message : 'Unable to add friend right now.'
                    );
                  } finally {
                    setAddingPendingFriend(false);
                  }
                }}
                className="min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 disabled:opacity-60 text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>{addingPendingFriend ? 'Adding...' : 'Add Friend'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <AlertsDrawer
        open={showAlertsDrawer}
        onClose={() => setShowAlertsDrawer(false)}
        alerts={alerts}
        notificationsEnabled={Boolean(profile?.notificationsEnabled)}
        pushStatus={pushStatus}
        onEnablePushNotifications={handleEnablePushNotifications}
        onMarkRead={handleMarkAlertRead}
        onMarkAllRead={handleMarkAllAlertsRead}
        onSelectAlert={handleSelectAlert}
        onSendDebtReminder={handleSendDebtReminder}
      />

      {/* Edit Group Name Modal (Owner Only) */}
      {editingGroup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-group-title"
        >
          <form
            onSubmit={handleSaveGroupEdit}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <h2
                id="edit-group-title"
                className="font-display text-base font-bold text-slate-900 dark:text-white"
              >
                {editingGroup.kind === 'trip' ? 'Edit Trip' : 'Edit Group'}
              </h2>
              <button
                type="button"
                disabled={savingGroupEdit}
                onClick={() => setEditingGroup(null)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close edit dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="edit-group-name-input"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
                >
                  {editingGroup.kind === 'trip' ? 'Trip Name' : 'Group Name'}
                </label>
                <input
                  id="edit-group-name-input"
                  type="text"
                  required
                  maxLength={100}
                  autoFocus
                  value={editGroupName}
                  onChange={(e) => setEditGroupName(e.target.value)}
                  placeholder="Enter group name"
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
              </div>

              {editingGroup.kind === 'trip' && (
                <div>
                  <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                    Trip Date Range
                  </span>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="edit-group-start-date-input"
                        className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                      >
                        Start Date
                      </label>
                      <input
                        id="edit-group-start-date-input"
                        type="date"
                        value={editGroupTripStartDate}
                        onChange={(e) => {
                          const next = e.target.value;
                          setEditGroupTripStartDate(next);
                          if (editGroupTripEndDate && next && editGroupTripEndDate < next) {
                            setEditGroupTripEndDate(next);
                          }
                          setEditGroupError(null);
                        }}
                        className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="edit-group-end-date-input"
                        className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                      >
                        End Date
                      </label>
                      <input
                        id="edit-group-end-date-input"
                        type="date"
                        min={editGroupTripStartDate || undefined}
                        value={editGroupTripEndDate}
                        onChange={(e) => {
                          setEditGroupTripEndDate(e.target.value);
                          setEditGroupError(null);
                        }}
                        className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                      />
                    </div>
                  </div>
                  {editGroupError && (
                    <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{editGroupError}</p>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={savingGroupEdit}
                onClick={() => setEditingGroup(null)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingGroupEdit || !editGroupName.trim()}
                className="min-h-[40px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 disabled:opacity-60 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
              >
                {savingGroupEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Expense Confirmation Modal */}
      {expensePendingDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-expense-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <h2
                  id="delete-expense-title"
                  className="font-display text-base font-bold text-slate-900 dark:text-white truncate"
                >
                  Delete &ldquo;{expensePendingDelete.title}&rdquo;?
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  This permanently removes this expense and recalculates ledger balances. Biometric authentication is required to confirm deletion.
                </p>
              </div>
              <button
                type="button"
                disabled={deletingExpense}
                onClick={() => setExpensePendingDelete(null)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                aria-label="Cancel expense deletion"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                  {CATEGORY_LABELS[expensePendingDelete.category]}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  Paid by {memberLookup.get(expensePendingDelete.paidByMemberId) || 'Member'} ·{' '}
                  {expensePendingDelete.expenseDate}
                </p>
              </div>
              <span className="font-mono text-base font-bold text-red-600 dark:text-red-400 shrink-0 tabular-nums">
                {formatMoney(expensePendingDelete.amount, expensePendingDelete.currency)}
              </span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deletingExpense}
                onClick={() => setExpensePendingDelete(null)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingExpense}
                onClick={handleConfirmDeleteExpense}
                className="min-h-[40px] px-4 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingExpense ? 'Verifying...' : 'Verify & Delete'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Group Confirmation Modal */}
      {groupPendingDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-group-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 id="delete-group-title" className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Delete &ldquo;{getGroupDisplayName(groupPendingDelete)}&rdquo;?
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  This permanently deletes the{' '}
                  {groupPendingDelete.kind === 'direct'
                    ? '1-to-1 ledger'
                    : groupPendingDelete.kind === 'trip'
                      ? 'trip'
                      : 'household'}{' '}
                  and all its expenses, settlements, and invite code. This cannot be undone.
                </p>
              </div>
              <button
                type="button"
                disabled={deletingGroup}
                onClick={() => setGroupPendingDelete(null)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Cancel deletion"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingGroup}
                onClick={() => setGroupPendingDelete(null)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingGroup}
                onClick={handleConfirmDeleteGroup}
                className="min-h-[40px] px-4 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingGroup ? 'Deleting...' : 'Delete Permanently'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Payment QR Viewer */}
      <Suspense fallback={null}>
        {showFullScreenQr && (
          <FullScreenUpiQrModal
            open={showFullScreenQr}
            onClose={() => setShowFullScreenQr(false)}
            payeeName={profile.displayName}
            upiId={profile.upiId}
            avatarUrl={userPhoto}
            onOpenSettings={() => setActiveTab('settings')}
          />
        )}

        {/* Full-Screen First-Time Account Setup */}
        {showSetupWizard && (
          <AccountSetupWizard
            profile={profile}
            initialPhoneNumber={loadPendingSignupMeta(profile.email)?.phoneNumber}
            hasPasswordProvider={hasPasswordProvider}
            onCheckPhoneAvailability={checkPhoneAvailability}
            onSwitchToExistingPhoneAccount={handleSwitchToExistingPhoneAccount}
            onSwitchToExistingGoogleAccount={handleSwitchToExistingGoogleAccount}
            onSendPhonePasswordReset={handleSendPhonePasswordReset}
            onComplete={handleCompleteOnboarding}
          />
        )}

        {/* Live On-Screen Pointer Welcome Tour */}
        {showWelcomeTutorial && (
          <WelcomeTutorialModal
            open={showWelcomeTutorial}
            onFinish={handleFinishTutorial}
          />
        )}
      </Suspense>

      {/* Offline / Toast Feedback */}
      {!isOnline && (
        <div className="fixed bottom-16 lg:bottom-4 left-4 z-40 px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-medium shadow-lg flex items-center gap-2 no-print">
          <CloudOff className="w-4 h-4 shrink-0" />
          <span>Offline Traveler Mode — Changes queue locally &amp; sync on reconnect</span>
        </div>
      )}

      {toastMsg && (
        <div className="fixed bottom-16 lg:bottom-4 right-4 z-50 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-medium shadow-lg border border-slate-700 no-print">
          {toastMsg}
        </div>
      )}
    </div>
  );
}
