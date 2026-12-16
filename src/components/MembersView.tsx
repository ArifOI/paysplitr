import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Crown,
  Loader2,
  QrCode,
  Share2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  CurrencyCode,
  DecryptedExpense,
  ExpenseGroup,
  GroupMember,
  GroupSettlement,
  MemberBalance,
} from '../types';
import { convertCurrency, formatMoney } from '../lib/currency';
import { CustomSelect } from './CustomSelect';
import { UPI_ID_PATTERN, UpiQrCard } from './UpiQrCard';

export type MemberRemovalSettlementOption =
  | { mode: 'distribute_all' }
  | { mode: 'assign_one'; targetMemberId: string }
  | { mode: 'write_off' };

interface MembersViewProps {
  group: ExpenseGroup;
  groupDisplayName: string;
  members: GroupMember[];
  expenses: DecryptedExpense[];
  settlements: GroupSettlement[];
  balances: MemberBalance[];
  displayCurrency: CurrencyCode;
  currentUserUid: string;
  currentUserPhotoUrl?: string;
  isGroupOwner: boolean;
  copiedInvite: boolean;
  onCopyInviteCode: () => void;
  onOpenShareInvite: () => void;
  onAddPlaceholderMember: (name: string, upiId: string) => Promise<void>;
  onMigratePlaceholderMember: (
    placeholderMember: GroupMember,
    targetRealMember: GroupMember
  ) => Promise<void>;
  onRemoveMember: (
    member: GroupMember,
    settlementOption: MemberRemovalSettlementOption
  ) => Promise<void>;
}

function getInitials(name: string): string {
  const parts = (name || 'U').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function isPlaceholderMember(member: GroupMember): boolean {
  return member.role === 'companion' || !member.uid;
}

export const MembersView: React.FC<MembersViewProps> = ({
  group,
  groupDisplayName,
  members,
  expenses,
  settlements,
  balances,
  displayCurrency,
  currentUserUid,
  currentUserPhotoUrl,
  isGroupOwner,
  copiedInvite,
  onCopyInviteCode,
  onOpenShareInvite,
  onAddPlaceholderMember,
  onMigratePlaceholderMember,
  onRemoveMember,
}) => {
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [fullScreenQrMemberId, setFullScreenQrMemberId] = useState<string | null>(null);

  // Add Placeholder Member state
  const [placeholderName, setPlaceholderName] = useState('');
  const [placeholderUpi, setPlaceholderUpi] = useState('');
  const [addingPlaceholder, setAddingPlaceholder] = useState(false);
  const [addPlaceholderError, setAddPlaceholderError] = useState('');

  // Migrate Placeholder Member state
  const [memberToMigrate, setMemberToMigrate] = useState<GroupMember | null>(null);
  const [migrateTargetId, setMigrateTargetId] = useState('');
  const [migrating, setMigrating] = useState(false);
  const [migrateError, setMigrateError] = useState('');

  // Remove Member state
  const [memberToRemove, setMemberToRemove] = useState<GroupMember | null>(null);
  const [removeSettlementMode, setRemoveSettlementMode] = useState<
    'distribute_all' | 'assign_one' | 'write_off'
  >('distribute_all');
  const [assignTargetMemberId, setAssignTargetMemberId] = useState('');
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState('');
  const [copiedUpiId, setCopiedUpiId] = useState(false);

  const balanceMap = useMemo(() => {
    const map = new Map<string, MemberBalance>();
    balances.forEach((b) => map.set(b.memberId, b));
    return map;
  }, [balances]);

  const sortedMembers = useMemo(() => {
    return [...members].sort((a, b) => {
      const aOwner = a.role === 'owner' || a.uid === group.ownerId;
      const bOwner = b.role === 'owner' || b.uid === group.ownerId;
      if (aOwner !== bOwner) return aOwner ? -1 : 1;

      const aSelf = a.uid === currentUserUid;
      const bSelf = b.uid === currentUserUid;
      if (aSelf !== bSelf) return aSelf ? -1 : 1;

      const aPlaceholder = isPlaceholderMember(a);
      const bPlaceholder = isPlaceholderMember(b);
      if (aPlaceholder !== bPlaceholder) return aPlaceholder ? 1 : -1;

      return a.displayName.localeCompare(b.displayName);
    });
  }, [members, group.ownerId, currentUserUid]);

  // Real authenticated users eligible as migration targets (prefer non-owner joined peers first)
  const realMigrationTargets = useMemo(() => {
    return [...members]
      .filter((m) => !isPlaceholderMember(m))
      .sort((a, b) => {
        const aOwner = a.role === 'owner' || a.uid === group.ownerId;
        const bOwner = b.role === 'owner' || b.uid === group.ownerId;
        if (aOwner !== bOwner) return aOwner ? 1 : -1;
        return a.displayName.localeCompare(b.displayName);
      });
  }, [members, group.ownerId]);

  const remainingMembersForRemoval = useMemo(() => {
    if (!memberToRemove) return [];
    return sortedMembers.filter((m) => m.id !== memberToRemove.id);
  }, [sortedMembers, memberToRemove]);

  const selectedMember = useMemo(
    () => (selectedMemberId ? members.find((m) => m.id === selectedMemberId) || null : null),
    [members, selectedMemberId]
  );

  const fullScreenQrMember = useMemo(
    () => (fullScreenQrMemberId ? members.find((m) => m.id === fullScreenQrMemberId) || null : null),
    [members, fullScreenQrMemberId]
  );

  // Migration summary stats for the currently selected placeholder
  const migrationSummary = useMemo(() => {
    if (!memberToMigrate) return { expenseCount: 0, settlementCount: 0 };
    const id = memberToMigrate.id;
    const expenseCount = expenses.filter(
      (exp) => exp.paidByMemberId === id || id in (exp.splits || {})
    ).length;
    const settlementCount = settlements.filter(
      (st) => st.fromMemberId === id || st.toMemberId === id
    ).length;
    return { expenseCount, settlementCount };
  }, [memberToMigrate, expenses, settlements]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (fullScreenQrMemberId) {
        setFullScreenQrMemberId(null);
      } else if (memberToMigrate && !migrating) {
        setMemberToMigrate(null);
        setMigrateError('');
      } else if (memberToRemove && !removing) {
        setMemberToRemove(null);
        setRemoveError('');
      } else if (selectedMemberId) {
        setSelectedMemberId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullScreenQrMemberId, memberToMigrate, migrating, memberToRemove, removing, selectedMemberId]);

  const resolvePhotoUrl = (member: GroupMember): string => {
    if (member.photoUrl && member.photoUrl.trim()) return member.photoUrl.trim();
    if (member.uid && member.uid === currentUserUid && currentUserPhotoUrl) {
      return currentUserPhotoUrl;
    }
    return '';
  };

  const handleCopyUpi = (upiId: string) => {
    navigator.clipboard.writeText(upiId.trim());
    setCopiedUpiId(true);
    setTimeout(() => setCopiedUpiId(false), 1800);
  };

  const handleAddPlaceholderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = placeholderName.trim();
    if (!cleanName) return;
    setAddingPlaceholder(true);
    setAddPlaceholderError('');
    try {
      await onAddPlaceholderMember(cleanName, placeholderUpi.trim());
      setPlaceholderName('');
      setPlaceholderUpi('');
    } catch (err) {
      setAddPlaceholderError(
        err instanceof Error ? err.message : 'Unable to add placeholder member.'
      );
    } finally {
      setAddingPlaceholder(false);
    }
  };

  const openMigrateModal = (placeholder: GroupMember) => {
    setMigrateError('');
    setMemberToMigrate(placeholder);
    const defaultTarget = realMigrationTargets[0]?.id || '';
    setMigrateTargetId(defaultTarget);
  };

  const handleConfirmMigrate = async () => {
    if (!memberToMigrate) return;
    const targetMember = realMigrationTargets.find((m) => m.id === migrateTargetId);
    if (!targetMember) {
      setMigrateError('Select a real group member to migrate expenses to.');
      return;
    }
    setMigrating(true);
    setMigrateError('');
    try {
      await onMigratePlaceholderMember(memberToMigrate, targetMember);
      if (selectedMemberId === memberToMigrate.id) {
        setSelectedMemberId(null);
      }
      setMemberToMigrate(null);
    } catch (err) {
      setMigrateError(err instanceof Error ? err.message : 'Unable to complete migration.');
    } finally {
      setMigrating(false);
    }
  };

  const openRemoveModal = (member: GroupMember) => {
    setRemoveError('');
    setMemberToRemove(member);
    setRemoveSettlementMode('distribute_all');
    const firstRemaining = sortedMembers.find((m) => m.id !== member.id);
    setAssignTargetMemberId(firstRemaining?.id || '');
  };

  const handleConfirmRemove = async () => {
    if (!memberToRemove) return;
    const bal = balanceMap.get(memberToRemove.id);
    const hasUnsettled =
      bal !== undefined &&
      Math.abs(bal.netBalanceBase) >= 0.01 &&
      remainingMembersForRemoval.length > 0;

    let option: MemberRemovalSettlementOption = { mode: 'write_off' };
    if (hasUnsettled) {
      if (removeSettlementMode === 'distribute_all') {
        option = { mode: 'distribute_all' };
      } else if (removeSettlementMode === 'assign_one') {
        if (!assignTargetMemberId) {
          setRemoveError('Select a member to receive the unsettled balance.');
          return;
        }
        option = { mode: 'assign_one', targetMemberId: assignTargetMemberId };
      } else {
        option = { mode: 'write_off' };
      }
    }

    setRemoving(true);
    setRemoveError('');
    try {
      await onRemoveMember(memberToRemove, option);
      if (selectedMemberId === memberToRemove.id) {
        setSelectedMemberId(null);
      }
      setMemberToRemove(null);
    } catch (err) {
      setRemoveError(err instanceof Error ? err.message : 'Unable to remove member right now.');
    } finally {
      setRemoving(false);
    }
  };

  const removeMemberBalance = memberToRemove ? balanceMap.get(memberToRemove.id) : undefined;
  const removeNetBase = removeMemberBalance?.netBalanceBase || 0;
  const hasNonZeroRemoveBalance =
    Math.abs(removeNetBase) >= 0.01 && remainingMembersForRemoval.length > 0;
  const removeAbsDisplay = convertCurrency(
    Math.abs(removeNetBase),
    group.baseCurrency,
    displayCurrency
  );
  const perMemberShareDisplay =
    remainingMembersForRemoval.length > 0
      ? removeAbsDisplay / remainingMembersForRemoval.length
      : 0;

  const selectedPhotoUrl = selectedMember ? resolvePhotoUrl(selectedMember) : '';
  const selectedUpiClean = selectedMember?.upiId?.trim() || '';
  const selectedUpiValid = UPI_ID_PATTERN.test(selectedUpiClean);

  const migrationTargetOptions = realMigrationTargets.map((m) => {
    const roleTag =
      m.role === 'owner' || m.uid === group.ownerId
        ? 'Owner'
        : m.uid === currentUserUid
        ? 'You'
        : 'Member';
    return {
      value: m.id,
      label: `${m.displayName} (${roleTag})`,
    };
  });

  const removalAssignTargetOptions = remainingMembersForRemoval.map((m) => {
    const tag = isPlaceholderMember(m)
      ? 'Placeholder'
      : m.role === 'owner' || m.uid === group.ownerId
      ? 'Owner'
      : 'Member';
    return {
      value: m.id,
      label: `${m.displayName} (${tag})`,
    };
  });

  return (
    <div className="space-y-6">
      {/* Group Invite Code & Shareable Link */}
      <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2 min-w-0">
          <Users className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
          <span>{group.kind === 'direct' ? 'Friend Invite' : 'Group Invite'}</span>
        </h2>
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onCopyInviteCode}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-emerald-700/50 dark:hover:border-emerald-400/50 text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400 flex items-center justify-center gap-2 shrink-0 transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>{group.inviteCode}</span>
            {copiedInvite ? <CheckCircle2 className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onOpenShareInvite}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 text-white dark:text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Share2 className="w-4 h-4" />
            <span>Share Link</span>
          </button>
        </div>
      </section>

      {/* Add Placeholder Member (non-direct groups) */}
      {group.kind !== 'direct' && (
        <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <span>Add Placeholder Member</span>
          </h2>
          <form onSubmit={handleAddPlaceholderSubmit} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={placeholderName}
              onChange={(e) => setPlaceholderName(e.target.value)}
              maxLength={80}
              placeholder="Placeholder name (e.g. Rohan)"
              className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
            />
            <input
              type="text"
              value={placeholderUpi}
              onChange={(e) => setPlaceholderUpi(e.target.value)}
              maxLength={100}
              placeholder="UPI ID (optional)"
              className="sm:w-48 min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
            />
            <button
              type="submit"
              disabled={addingPlaceholder || !placeholderName.trim()}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors cursor-pointer disabled:opacity-50"
            >
              {addingPlaceholder ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <UserPlus className="w-3.5 h-3.5" />
              )}
              <span>Add Placeholder</span>
            </button>
          </form>
          {addPlaceholderError && (
            <p className="text-xs text-rose-600 dark:text-rose-400">{addPlaceholderError}</p>
          )}
        </section>
      )}

      {/* Interactive Members List */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <span>Members ({sortedMembers.length})</span>
          </h2>
          {isGroupOwner && (
            <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
              <Crown className="w-3.5 h-3.5" />
              <span>Owner controls enabled</span>
            </span>
          )}
        </div>

        {sortedMembers.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No members in this ledger yet.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {sortedMembers.map((member) => {
              const photoUrl = resolvePhotoUrl(member);
              const isOwnerMember = member.role === 'owner' || member.uid === group.ownerId;
              const isSelf = Boolean(member.uid && member.uid === currentUserUid);
              const isPlaceholder = isPlaceholderMember(member);
              const canRemove = isGroupOwner && !isOwnerMember;
              const canMigrate = isGroupOwner && isPlaceholder && realMigrationTargets.length > 0;
              const upiClean = member.upiId?.trim() || '';
              const hasValidUpi = UPI_ID_PATTERN.test(upiClean);

              return (
                <li
                  key={member.id}
                  className="flex items-center justify-between gap-2 sm:gap-3 px-4 sm:px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedMemberId(member.id)}
                    className="flex-1 min-w-0 flex items-center gap-3.5 text-left cursor-pointer focus:outline-none group"
                  >
                    <div
                      className={`w-11 h-11 rounded-full overflow-hidden shrink-0 border flex items-center justify-center ${
                        isPlaceholder
                          ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/80'
                          : 'bg-emerald-50 dark:bg-emerald-950/70 border-emerald-200 dark:border-emerald-800/80'
                      }`}
                    >
                      {photoUrl ? (
                        <img
                          src={photoUrl}
                          alt={member.displayName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span
                          className={`font-display text-sm font-bold ${
                            isPlaceholder
                              ? 'text-amber-800 dark:text-amber-300'
                              : 'text-emerald-800 dark:text-emerald-300'
                          }`}
                        >
                          {getInitials(member.displayName)}
                        </span>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors">
                          {member.displayName}
                        </span>
                        {isOwnerMember && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                            <Crown className="w-2.5 h-2.5" />
                            Owner
                          </span>
                        )}
                        {isSelf && (
                          <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                            You
                          </span>
                        )}
                        {isPlaceholder && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                            Placeholder
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                        {upiClean ? (
                          <span className="inline-flex items-center gap-1.5 font-mono truncate">
                            {hasValidUpi && (
                              <QrCode className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                            )}
                            <span className="truncate">{upiClean}</span>
                          </span>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-500">
                            No UPI ID added
                          </span>
                        )}
                      </div>
                    </div>

                    <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-700 dark:group-hover:text-emerald-400 shrink-0 transition-colors" />
                  </button>

                  {(canMigrate || canRemove) && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {canMigrate && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openMigrateModal(member);
                          }}
                          title={`Migrate ${member.displayName}'s expenses to a real user`}
                          className="min-h-[34px] px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Migrate</span>
                        </button>
                      )}

                      {canRemove && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openRemoveModal(member);
                          }}
                          aria-label={`Remove ${member.displayName} from ${groupDisplayName}`}
                          title={`Remove ${member.displayName}`}
                          className="w-9 h-9 rounded-full shrink-0 flex items-center justify-center text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 border border-transparent hover:border-rose-200 dark:hover:border-rose-900 transition-colors cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Interactive Member Contact Card Modal */}
      {selectedMember && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSelectedMemberId(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedMember.displayName} contact card`}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Member Contact Card
              </span>
              <button
                type="button"
                onClick={() => setSelectedMemberId(null)}
                aria-label="Close contact card"
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              {/* Avatar + Name + Role */}
              <div className="flex flex-col items-center text-center space-y-3">
                <div className="w-20 h-20 rounded-full overflow-hidden bg-emerald-50 dark:bg-emerald-950/70 border-2 border-emerald-200 dark:border-emerald-800 flex items-center justify-center shadow-sm">
                  {selectedPhotoUrl ? (
                    <img
                      src={selectedPhotoUrl}
                      alt={selectedMember.displayName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-display text-2xl font-bold text-emerald-800 dark:text-emerald-300">
                      {getInitials(selectedMember.displayName)}
                    </span>
                  )}
                </div>

                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                    {selectedMember.displayName}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center justify-center gap-1.5">
                    {selectedMember.role === 'owner' || selectedMember.uid === group.ownerId ? (
                      <>
                        <Crown className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                        <span>Group Owner</span>
                      </>
                    ) : isPlaceholderMember(selectedMember) ? (
                      <span>Placeholder Member</span>
                    ) : (
                      <span>Group Member</span>
                    )}
                    {selectedMember.uid === currentUserUid && <span>· You</span>}
                  </p>
                </div>
              </div>

              {/* UPI ID & QR Code */}
              {selectedUpiValid ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">
                        UPI ID
                      </p>
                      <p className="font-mono text-sm font-semibold text-slate-900 dark:text-white truncate mt-0.5">
                        {selectedUpiClean}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyUpi(selectedUpiClean)}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-emerald-600 dark:hover:border-emerald-400 text-xs font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                    >
                      {copiedUpiId ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>

                  <UpiQrCard
                    upiId={selectedUpiClean}
                    payeeName={selectedMember.displayName}
                    onExpandFullScreen={() => setFullScreenQrMemberId(selectedMember.id)}
                  />
                </div>
              ) : (
                <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center space-y-2">
                  <div className="w-10 h-10 rounded-full bg-slate-200/70 dark:bg-slate-800 mx-auto flex items-center justify-center text-slate-500 dark:text-slate-400">
                    <QrCode className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    {selectedUpiClean ? 'Invalid UPI ID format' : 'No UPI ID added yet'}
                  </p>
                  {selectedUpiClean ? (
                    <p className="font-mono text-xs text-slate-500 dark:text-slate-400 break-all">
                      {selectedUpiClean}
                    </p>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {selectedMember.uid === currentUserUid
                        ? 'Add your UPI ID in Settings to display your payment QR code here.'
                        : `${selectedMember.displayName} has not added a UPI ID yet.`}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Full Screen UPI QR Modal */}
      {fullScreenQrMember && fullScreenQrMember.upiId && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-6"
          onClick={() => setFullScreenQrMemberId(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`Full screen UPI QR for ${fullScreenQrMember.displayName}`}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Scan to Pay via UPI
              </span>
              <button
                type="button"
                onClick={() => setFullScreenQrMemberId(null)}
                aria-label="Close full screen QR"
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <UpiQrCard
              upiId={fullScreenQrMember.upiId}
              payeeName={fullScreenQrMember.displayName}
              size="fullscreen"
            />
          </div>
        </div>
      )}

      {/* One-Time Placeholder Member Migration Modal (Owner only) */}
      {memberToMigrate && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!migrating) {
              setMemberToMigrate(null);
              setMigrateError('');
            }
          }}
          role="dialog"
          aria-modal="true"
          aria-label={`Migrate placeholder ${memberToMigrate.displayName}`}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-emerald-700 dark:text-emerald-400 shrink-0">
                <ArrowRightLeft className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Migrate {memberToMigrate.displayName}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  One-time migration: moves all expenses and settlements from this placeholder member to a real signed-in member, then deletes the placeholder.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">Records to transfer</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-white">
                {migrationSummary.expenseCount}{' '}
                {migrationSummary.expenseCount === 1 ? 'expense' : 'expenses'}
                {migrationSummary.settlementCount > 0
                  ? ` · ${migrationSummary.settlementCount} ${
                      migrationSummary.settlementCount === 1 ? 'settlement' : 'settlements'
                    }`
                  : ''}
              </span>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="migrate-target-select"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Assign to real member
              </label>
              <CustomSelect
                id="migrate-target-select"
                value={migrateTargetId}
                onChange={setMigrateTargetId}
                options={migrationTargetOptions}
                ariaLabel="Select real member to migrate placeholder expenses to"
              />
              {realMigrationTargets.length === 1 &&
                realMigrationTargets[0].uid === group.ownerId && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                    No other signed-in members have joined yet. Share the invite link above so your friend can join first, or migrate to your own account.
                  </p>
                )}
            </div>

            {migrateError && (
              <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-xl px-3.5 py-2.5">
                {migrateError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={migrating}
                onClick={() => {
                  setMemberToMigrate(null);
                  setMigrateError('');
                }}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={migrating || !migrateTargetId}
                onClick={handleConfirmMigrate}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 text-white dark:text-slate-950 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {migrating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Migrating...</span>
                  </>
                ) : (
                  <>
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    <span>Migrate & Delete</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Owner Remove Member Confirmation & Settlement Options Modal */}
      {memberToRemove && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!removing) {
              setMemberToRemove(null);
              setRemoveError('');
            }
          }}
          role="dialog"
          aria-modal="true"
          aria-label={`Remove ${memberToRemove.displayName}`}
        >
          <div
            className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-900 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
                <UserMinus className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Remove {memberToRemove.displayName}?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {memberToRemove.uid
                    ? `${memberToRemove.displayName} will be removed from ${groupDisplayName} and will lose access to its expenses, settlements, and chat.`
                    : `${memberToRemove.displayName} will be removed from the members list in ${groupDisplayName}.`}
                </p>
              </div>
            </div>

            {hasNonZeroRemoveBalance ? (
              <div className="space-y-3">
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">Unsettled balance: </span>
                    {memberToRemove.displayName} currently{' '}
                    {removeNetBase > 0 ? 'is owed' : 'owes'}{' '}
                    <span className="font-mono font-semibold">
                      {formatMoney(removeAbsDisplay, displayCurrency)}
                    </span>
                    . Choose how to settle this balance before removing them:
                  </div>
                </div>

                {/* 3 Settlement Options */}
                <div className="space-y-2" role="radiogroup" aria-label="Settlement options">
                  {/* Option 1: Distribute onto every remaining member */}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={removeSettlementMode === 'distribute_all'}
                    onClick={() => setRemoveSettlementMode('distribute_all')}
                    className={`w-full text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                      removeSettlementMode === 'distribute_all'
                        ? 'border-emerald-600 dark:border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <span
                        className={`mt-0.5 w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
                          removeSettlementMode === 'distribute_all'
                            ? 'border-emerald-700 dark:border-emerald-400'
                            : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {removeSettlementMode === 'distribute_all' && (
                          <span className="w-2 h-2 rounded-full bg-emerald-700 dark:bg-emerald-400" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white">
                          Distribute across every remaining member
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Splits {formatMoney(removeAbsDisplay, displayCurrency)} equally across{' '}
                          {remainingMembersForRemoval.length}{' '}
                          {remainingMembersForRemoval.length === 1 ? 'member' : 'members'} (~
                          {formatMoney(perMemberShareDisplay, displayCurrency)} each).
                        </p>
                      </div>
                    </div>
                  </button>

                  {/* Option 2: Distribute onto another user (real or placeholder) */}
                  <div
                    className={`w-full rounded-xl border transition-colors ${
                      removeSettlementMode === 'assign_one'
                        ? 'border-emerald-600 dark:border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={removeSettlementMode === 'assign_one'}
                      onClick={() => setRemoveSettlementMode('assign_one')}
                      className="w-full text-left p-3.5 cursor-pointer"
                    >
                      <div className="flex items-start gap-2.5">
                        <span
                          className={`mt-0.5 w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
                            removeSettlementMode === 'assign_one'
                              ? 'border-emerald-700 dark:border-emerald-400'
                              : 'border-slate-300 dark:border-slate-600'
                          }`}
                        >
                          {removeSettlementMode === 'assign_one' && (
                            <span className="w-2 h-2 rounded-full bg-emerald-700 dark:bg-emerald-400" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-white">
                            Transfer onto another member (real or placeholder)
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Assigns the full {formatMoney(removeAbsDisplay, displayCurrency)}{' '}
                            balance onto a single member.
                          </p>
                        </div>
                      </div>
                    </button>

                    {removeSettlementMode === 'assign_one' && (
                      <div className="px-3.5 pb-3.5 pt-0.5 pl-10">
                        <CustomSelect
                          id="remove-assign-member-select"
                          value={assignTargetMemberId}
                          onChange={setAssignTargetMemberId}
                          options={removalAssignTargetOptions}
                          ariaLabel="Select member to receive the unsettled balance"
                        />
                      </div>
                    )}
                  </div>

                  {/* Option 3: Write off / Remove without redistributing */}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={removeSettlementMode === 'write_off'}
                    onClick={() => setRemoveSettlementMode('write_off')}
                    className={`w-full text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                      removeSettlementMode === 'write_off'
                        ? 'border-emerald-600 dark:border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <span
                        className={`mt-0.5 w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
                          removeSettlementMode === 'write_off'
                            ? 'border-emerald-700 dark:border-emerald-400'
                            : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {removeSettlementMode === 'write_off' && (
                          <span className="w-2 h-2 rounded-full bg-emerald-700 dark:bg-emerald-400" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white">
                          Write off & remove without redistributing
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Removes {memberToRemove.displayName} directly and leaves other members&apos;
                          existing balances unchanged.
                        </p>
                      </div>
                    </div>
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 flex items-center gap-2.5 text-xs text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {memberToRemove.displayName} has no unsettled balance and can be removed cleanly.
                </span>
              </div>
            )}

            {removeError && (
              <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-xl px-3.5 py-2.5">
                {removeError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={removing}
                onClick={() => {
                  setMemberToRemove(null);
                  setRemoveError('');
                }}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  removing ||
                  (hasNonZeroRemoveBalance &&
                    removeSettlementMode === 'assign_one' &&
                    !assignTargetMemberId)
                }
                onClick={handleConfirmRemove}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {removing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Removing...</span>
                  </>
                ) : (
                  <span>Remove Member</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
