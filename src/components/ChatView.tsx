import React, { useEffect, useRef, useState } from 'react';
import { Lock, MessageSquare, Send } from 'lucide-react';
import { ExpenseGroup, GroupMember, GroupMessage } from '../types';

interface ChatViewProps {
  group: ExpenseGroup;
  displayName: string;
  currentUserUid: string;
  members: GroupMember[];
  messages: GroupMessage[];
  onSendMessage: (text: string) => Promise<void>;
}

function formatDayHeading(ms: number): string {
  const date = new Date(ms);
  const now = new Date();
  const todayStr = now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === todayStr) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });
}

function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getInitials(name: string): string {
  return (name || 'U')
    .split(' ')
    .map((part) => part[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

export const ChatView: React.FC<ChatViewProps> = ({
  group,
  displayName,
  currentUserUid,
  members,
  messages,
  onSendMessage,
}) => {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const feed = feedRef.current;
    if (feed) {
      feed.scrollTop = feed.scrollHeight;
    }
  }, [messages.length, group.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || sending) return;
    if (trimmed.length > 2000) {
      setError('Messages can be up to 2,000 characters.');
      return;
    }
    setError(null);
    setSending(true);
    try {
      await onSendMessage(trimmed);
      setDraft('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (draft.trim() && !sending) {
        void handleSubmit(e);
      }
    }
  };

  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col h-[calc(100dvh-15rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] sm:h-[calc(100dvh-15rem-env(safe-area-inset-top,0px))] lg:h-[calc(100vh-14.5rem)] min-h-[220px] lg:min-h-[420px] max-h-[720px] overflow-hidden">
      {/* Chat Header */}
      <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2 truncate">
            <MessageSquare className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span className="truncate">
              {group.kind === 'direct' ? `Direct Chat with ${displayName}` : `${displayName} Chat`}
            </span>
          </h2>
        </div>
        <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
          <Lock className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
          <span>Saved permanently</span>
        </div>
      </div>

      {/* Messages Feed */}
      <div ref={feedRef} className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 py-10 space-y-2.5">
            <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 flex items-center justify-center text-emerald-700 dark:text-emerald-400">
              <MessageSquare className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              Start the conversation
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
              {group.kind === 'direct'
                ? `Discuss expenses, split notes, or UPI settlement details directly with ${displayName}. All messages remain saved here permanently.`
                : `Coordinate plans, receipts, and settlements with everyone in ${displayName}. All messages remain saved here permanently.`}
            </p>
          </div>
        ) : (
          messages.map((msg, idx) => {
            const isMine = msg.senderUid === currentUserUid;
            const prevMsg = idx > 0 ? messages[idx - 1] : null;
            const showDayDivider =
              !prevMsg ||
              new Date(prevMsg.sentAtMs).toDateString() !== new Date(msg.sentAtMs).toDateString();

            return (
              <React.Fragment key={msg.id}>
                {showDayDivider && (
                  <div className="flex items-center gap-3 my-2">
                    <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
                    <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500 shrink-0">
                      {formatDayHeading(msg.sentAtMs)}
                    </span>
                    <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
                  </div>
                )}

                <div className={`flex items-end gap-2.5 ${isMine ? 'justify-end' : 'justify-start'}`}>
                  {!isMine && (
                    <div className="w-7 h-7 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-display text-[11px] font-bold flex items-center justify-center shrink-0">
                      {getInitials(msg.senderName)}
                    </div>
                  )}

                  <div className={`max-w-[82%] sm:max-w-[70%] space-y-1 ${isMine ? 'items-end flex flex-col' : ''}`}>
                    <div
                      className={`flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 px-1 ${
                        isMine ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      <span className="font-medium">{isMine ? 'You' : msg.senderName}</span>
                      <span className="font-mono">{formatTime(msg.sentAtMs)}</span>
                      {msg.hasPendingWrites && (
                        <span className="font-mono text-amber-600 dark:text-amber-400">· Queued</span>
                      )}
                    </div>

                    <div
                      className={`px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap break-words ${
                        isMine
                          ? 'bg-emerald-700 dark:bg-emerald-400 text-white dark:text-slate-950 rounded-br-sm'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-bl-sm'
                      }`}
                    >
                      {msg.text}
                    </div>
                  </div>
                </div>
              </React.Fragment>
            );
          })
        )}
      </div>

      {/* Message Composer */}
      <form
        onSubmit={handleSubmit}
        className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 shrink-0 space-y-2"
      >
        {error && (
          <p className="text-xs text-red-600 dark:text-red-400 px-1">{error}</p>
        )}
        <div className="flex items-end gap-2">
          <textarea
            rows={1}
            maxLength={2000}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Message..."
            aria-label={`Message ${displayName}`}
            className="flex-1 min-h-[44px] max-h-28 px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 text-sm leading-snug resize-none focus:outline-none focus:ring-2 focus:ring-emerald-700 dark:focus:ring-emerald-400"
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            className="min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 disabled:opacity-50 text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">{sending ? 'Sending...' : 'Send'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
