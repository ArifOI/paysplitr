import { ExpenseGroup, GroupKind } from '../types';
import { getApiBaseUrl } from './api';

export interface InviteLinkPayload {
  code: string;
  groupName: string;
  inviterName: string;
  kind: GroupKind;
  tripDate?: string;
}

export interface ParsedPendingInvite {
  code: string;
  groupName?: string;
  inviterName?: string;
  kind?: GroupKind;
  tripDate?: string;
}

const INVITE_CODE_RE = /^[A-Za-z0-9_-]{4,64}$/;
const PENDING_INVITE_STORAGE_KEY = 'splitledger_pending_invite_v1';

export function formatIsoDateShort(isoDate: string): string {
  const trimmed = isoDate.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return trimmed;
  const [, y, m, d] = match;
  const dateObj = new Date(Number(y), Number(m) - 1, Number(d));
  if (isNaN(dateObj.getTime())) return trimmed;
  return dateObj.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function parseTripDateRange(raw?: string): { startDate: string; endDate: string } {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { startDate: '', endDate: '' };

  const rangeMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})\s*(?:\.\.|to)\s*(\d{4}-\d{2}-\d{2})$/i);
  if (rangeMatch) {
    return { startDate: rangeMatch[1], endDate: rangeMatch[2] };
  }

  const singleMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})$/);
  if (singleMatch) {
    return { startDate: singleMatch[1], endDate: '' };
  }

  return { startDate: '', endDate: '' };
}

export function encodeTripDateRange(startDate: string, endDate?: string): string {
  const start = startDate.trim();
  const end = (endDate || '').trim();
  if (!start && !end) return '';
  if (start && !end) return start;
  if (!start && end) return end;
  if (start === end) return start;
  return `${start}..${end}`;
}

export function formatTripDateRangeLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const { startDate, endDate } = parseTripDateRange(trimmed);
  if (!startDate) return formatIsoDateShort(trimmed);
  if (!endDate || startDate === endDate) {
    return formatIsoDateShort(startDate);
  }

  const d1 = new Date(
    Number(startDate.slice(0, 4)),
    Number(startDate.slice(5, 7)) - 1,
    Number(startDate.slice(8, 10))
  );
  const d2 = new Date(
    Number(endDate.slice(0, 4)),
    Number(endDate.slice(5, 7)) - 1,
    Number(endDate.slice(8, 10))
  );
  if (isNaN(d1.getTime()) || isNaN(d2.getTime())) {
    return `${formatIsoDateShort(startDate)} – ${formatIsoDateShort(endDate)}`;
  }

  if (startDate.slice(0, 4) === endDate.slice(0, 4)) {
    const left = d1.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const right = d2.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    return `${left} – ${right}`;
  }
  return `${formatIsoDateShort(startDate)} – ${formatIsoDateShort(endDate)}`;
}

export function resolveGroupTripDateLabel(
  group: Pick<ExpenseGroup, 'kind' | 'tripDate' | 'createdAt'>,
  expenses?: { expenseDate: string }[]
): string {
  if (group.tripDate && group.tripDate.trim()) {
    return formatTripDateRangeLabel(group.tripDate.trim());
  }

  if (group.kind === 'trip' && expenses && expenses.length > 0) {
    const sorted = expenses
      .map((e) => e.expenseDate)
      .filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d))
      .sort();
    if (sorted.length > 0) {
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      if (first === last) {
        return formatIsoDateShort(first);
      }
      const firstYear = first.slice(0, 4);
      const lastYear = last.slice(0, 4);
      const d1 = new Date(
        Number(first.slice(0, 4)),
        Number(first.slice(5, 7)) - 1,
        Number(first.slice(8, 10))
      );
      const d2 = new Date(
        Number(last.slice(0, 4)),
        Number(last.slice(5, 7)) - 1,
        Number(last.slice(8, 10))
      );
      if (!isNaN(d1.getTime()) && !isNaN(d2.getTime())) {
        if (firstYear === lastYear) {
          const left = d1.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
          const right = d2.toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          });
          return `${left} – ${right}`;
        }
        return `${formatIsoDateShort(first)} – ${formatIsoDateShort(last)}`;
      }
    }
  }

  if (group.kind === 'trip' && group.createdAt) {
    const raw = group.createdAt as { toDate?: () => Date; seconds?: number };
    const dateObj =
      typeof raw.toDate === 'function'
        ? raw.toDate()
        : typeof raw.seconds === 'number'
        ? new Date(raw.seconds * 1000)
        : null;
    if (dateObj && !isNaN(dateObj.getTime())) {
      return dateObj.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    }
  }

  return '';
}

export function getAppRootUrl(origin?: string): string {
  const baseOrigin =
    origin || (typeof window !== 'undefined' ? window.location.origin : '');
  const envBase = import.meta.env?.BASE_URL || '/';
  if (envBase && envBase !== './' && envBase !== '.') {
    const cleanBase = envBase.startsWith('/') ? envBase : `/${envBase}`;
    return `${baseOrigin}${cleanBase.endsWith('/') ? cleanBase : `${cleanBase}/`}`;
  }
  if (typeof window !== 'undefined') {
    const pathname = window.location.pathname;
    const inviteIdx = pathname.indexOf('/invite/');
    const stripped = inviteIdx >= 0 ? pathname.slice(0, inviteIdx + 1) : pathname;
    const dir = stripped.endsWith('/') ? stripped : stripped.replace(/[^/]*$/, '');
    return `${baseOrigin}${dir || '/'}`;
  }
  return `${baseOrigin}/`;
}

export function buildInviteUrl(payload: InviteLinkPayload, origin?: string): string {
  const appRoot = getAppRootUrl(origin);
  const params = new URLSearchParams();
  params.set('invite', payload.code);
  if (payload.groupName.trim()) params.set('g', payload.groupName.trim().slice(0, 60));
  if (payload.inviterName.trim()) params.set('n', payload.inviterName.trim().slice(0, 50));
  params.set('k', payload.kind);
  if (payload.tripDate && payload.tripDate.trim()) {
    params.set('d', payload.tripDate.trim().slice(0, 40));
  }
  return `${appRoot}?${params.toString()}`;
}

export function buildInvitePreviewImageUrl(payload: InviteLinkPayload, origin?: string): string {
  const apiBase = getApiBaseUrl();
  const baseUrl = apiBase ? `${apiBase}/` : getAppRootUrl(origin);
  const params = new URLSearchParams();
  params.set('code', payload.code);
  if (payload.groupName.trim()) params.set('g', payload.groupName.trim().slice(0, 60));
  if (payload.inviterName.trim()) params.set('n', payload.inviterName.trim().slice(0, 50));
  params.set('k', payload.kind);
  if (payload.tripDate && payload.tripDate.trim()) {
    params.set('d', payload.tripDate.trim().slice(0, 40));
  }
  return `${baseUrl}api/invite-preview.png?${params.toString()}`;
}

export function buildInviteHeadline(payload: InviteLinkPayload): string {
  const inviter = payload.inviterName.trim() || 'Someone';
  const groupLabel = payload.groupName.trim() || 'Group';
  return `${inviter} invited you to join the ${groupLabel} on PaySplitr`;
}

export function buildInviteShareMessage(payload: InviteLinkPayload, origin?: string): string {
  const headline = buildInviteHeadline(payload);
  const url = buildInviteUrl(payload, origin);
  return `${headline}\nInvite Code: ${payload.code}\nInvite Link: ${url}`;
}

export function extractInviteCode(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';

  // Direct code
  if (INVITE_CODE_RE.test(trimmed)) {
    return trimmed;
  }

  // Extract from /invite/CODE URL
  const pathMatch = trimmed.match(/\/invite\/([A-Za-z0-9_-]{4,64})/i);
  if (pathMatch?.[1]) {
    return pathMatch[1];
  }

  // Extract from "Invite Code: CODE" text block
  const labelMatch = trimmed.match(/Invite\s*Code\s*:\s*([A-Za-z0-9_-]{4,64})/i);
  if (labelMatch?.[1]) {
    return labelMatch[1];
  }

  // Extract from ?invite=CODE query param
  const queryMatch = trimmed.match(/[?&]invite=([A-Za-z0-9_-]{4,64})/i);
  if (queryMatch?.[1]) {
    return queryMatch[1];
  }

  return trimmed;
}

export function parseInviteFromLocation(): ParsedPendingInvite | null {
  if (typeof window === 'undefined') return null;

  const { pathname, search } = window.location;
  const params = new URLSearchParams(search);
  let code = '';

  const pathMatch = pathname.match(/\/invite\/([A-Za-z0-9_-]{4,64})\/?$/);
  if (pathMatch?.[1]) {
    code = decodeURIComponent(pathMatch[1]);
  } else {
    const queryInvite = params.get('invite')?.trim() || '';
    if (INVITE_CODE_RE.test(queryInvite)) {
      code = queryInvite;
    }
  }

  if (!code || !INVITE_CODE_RE.test(code)) {
    return null;
  }

  const rawKind = params.get('k');
  const kind: GroupKind | undefined =
    rawKind === 'trip' || rawKind === 'household' || rawKind === 'direct' ? rawKind : undefined;

  return {
    code,
    groupName: params.get('g')?.trim().slice(0, 60) || undefined,
    inviterName: params.get('n')?.trim().slice(0, 50) || undefined,
    kind,
    tripDate: params.get('d')?.trim().slice(0, 40) || undefined,
  };
}

export function savePendingInvite(invite: ParsedPendingInvite): void {
  try {
    sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, JSON.stringify(invite));
  } catch {
    // Ignore storage unavailability
  }
}

export function loadPendingInvite(): ParsedPendingInvite | null {
  try {
    const raw = sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ParsedPendingInvite;
    if (!parsed || typeof parsed.code !== 'string' || !INVITE_CODE_RE.test(parsed.code)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingInvite(): void {
  try {
    sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

const FRIEND_UID_RE = /^[A-Za-z0-9_-]{6,128}$/;
const PENDING_FRIEND_STORAGE_KEY = 'splitledger_pending_friend_uid_v1';

export function buildFriendCardDocId(displayName: string, uid: string): string {
  const cleanName =
    (displayName || 'User')
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48) || 'User';
  const shortUid = (uid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 6);
  return shortUid ? `${cleanName}_${shortUid}` : cleanName;
}

export function buildFriendQrUrl(cardIdOrUid: string, origin?: string): string {
  const appRoot = getAppRootUrl(origin);
  const params = new URLSearchParams();
  params.set('addFriend', cardIdOrUid.trim());
  return `${appRoot}?${params.toString()}`;
}

export function buildFriendShareMessage(
  displayName: string,
  cardIdOrUid: string,
  origin?: string
): string {
  const cleanName = displayName.trim() || 'Your friend';
  const url = buildFriendQrUrl(cardIdOrUid, origin);
  return `${cleanName} wants to add you on PaySplitr! Open the app here: ${url}`;
}

export function extractFriendUidFromScan(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  try {
    const parsedUrl = new URL(trimmed);
    const paramUid = parsedUrl.searchParams.get('addFriend')?.trim() || '';
    if (FRIEND_UID_RE.test(paramUid)) {
      return paramUid;
    }
  } catch {
    // Not a full URL; check query pattern or raw UID below
  }

  const queryMatch = trimmed.match(/[?&]addFriend=([A-Za-z0-9_-]{6,128})/i);
  if (queryMatch?.[1] && FRIEND_UID_RE.test(queryMatch[1])) {
    return queryMatch[1];
  }

  if (FRIEND_UID_RE.test(trimmed)) {
    return trimmed;
  }

  return null;
}

export function parseFriendUidFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const uid = params.get('addFriend')?.trim() || '';
  return FRIEND_UID_RE.test(uid) ? uid : null;
}

export function savePendingFriendUid(uid: string): void {
  try {
    sessionStorage.setItem(PENDING_FRIEND_STORAGE_KEY, uid);
  } catch {
    // Ignore storage unavailability
  }
}

export function loadPendingFriendUid(): string | null {
  try {
    const val = sessionStorage.getItem(PENDING_FRIEND_STORAGE_KEY)?.trim() || '';
    return FRIEND_UID_RE.test(val) ? val : null;
  } catch {
    return null;
  }
}

export function clearPendingFriendUid(): void {
  try {
    sessionStorage.removeItem(PENDING_FRIEND_STORAGE_KEY);
  } catch {
    // Ignore
  }
}
