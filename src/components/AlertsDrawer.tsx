import React from 'react';
import {
  Bell,
  BellRing,
  Check,
  CheckCheck,
  MessageSquare,
  Receipt,
  Send,
  UserPlus,
  X,
} from 'lucide-react';
import { UserAlert } from '../types';
import { PushNotificationStatus } from '../lib/notifications';

interface AlertsDrawerProps {
  open: boolean;
  onClose: () => void;
  alerts: UserAlert[];
  notificationsEnabled: boolean;
  pushStatus: PushNotificationStatus;
  onEnablePushNotifications: () => Promise<void>;
  onMarkRead: (alertId: string) => Promise<void>;
  onMarkAllRead?: () => Promise<void>;
  onSelectAlert?: (alert: UserAlert) => void;
  onSendDebtReminder: () => Promise<void>;
}

function getAlertIcon(alertType: UserAlert['alertType']) {
  switch (alertType) {
    case 'new_expense':
      return <Receipt className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />;
    case 'friend_joined':
      return <UserPlus className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />;
    case 'new_message':
      return <MessageSquare className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />;
    default:
      return <Bell className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />;
  }
}

export const AlertsDrawer: React.FC<AlertsDrawerProps> = ({
  open,
  onClose,
  alerts,
  notificationsEnabled,
  pushStatus,
  onEnablePushNotifications,
  onMarkRead,
  onMarkAllRead,
  onSelectAlert,
  onSendDebtReminder,
}) => {
  if (!open) return null;

  const isPushLive = notificationsEnabled && pushStatus === 'granted';
  const hasUnread = alerts.some((a) => !a.read);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="alerts-drawer-title"
    >
      <div className="w-full max-w-md h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl text-slate-900 dark:text-slate-100">
        <div className="pt-safe bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="min-h-14 px-5 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2.5 min-w-0">
              <Bell className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <h2
                id="alerts-drawer-title"
                className="font-display text-base font-semibold text-slate-900 dark:text-white truncate"
              >
                Notifications &amp; Alerts
              </h2>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {hasUnread && onMarkAllRead && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 flex items-center gap-1 cursor-pointer"
                  title="Mark all as read"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>Read all</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close alerts drawer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>

        <div className="p-4 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
          {!isPushLive ? (
            <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/70 space-y-2">
              <div className="flex items-start gap-2.5">
                <BellRing className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    Live Push Notifications
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    {pushStatus === 'ios-needs-install'
                      ? 'Add PaySplitr to your iPhone Home Screen, then enable notifications for new expenses, friends joining, and chat texts.'
                      : pushStatus === 'denied'
                      ? 'Notifications are blocked in your browser or device settings. Allow notifications for PaySplitr to receive instant alerts.'
                      : 'Get instant alerts when a new expense is added, a friend joins, or a chat message arrives.'}
                  </p>
                </div>
              </div>
              {pushStatus !== 'ios-needs-install' && pushStatus !== 'unsupported' && (
                <button
                  type="button"
                  onClick={onEnablePushNotifications}
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 text-white dark:text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <BellRing className="w-3.5 h-3.5" />
                  <span>
                    {pushStatus === 'denied' ? 'Retry Notification Permission' : 'Enable Push Notifications'}
                  </span>
                </button>
              )}
            </div>
          ) : (
            <div className="px-3 py-2 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-900/60 flex items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-2 font-medium text-emerald-800 dark:text-emerald-300">
                <BellRing className="w-3.5 h-3.5 shrink-0" />
                <span>Push alerts on for expenses, friends &amp; chat</span>
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={onSendDebtReminder}
            className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center justify-center gap-2 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            <span>Dispatch Pending Debt Push Reminder</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 pb-safe">
          {alerts.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No notifications yet. New expenses, friends joining, and incoming messages will appear here.
            </div>
          ) : (
            alerts.map((alert) => (
              <div
                key={alert.id}
                className={`p-4 flex items-start justify-between gap-3 transition-colors ${
                  alert.read ? 'opacity-65' : 'bg-emerald-50/40 dark:bg-emerald-950/20'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (!alert.read) {
                      void onMarkRead(alert.id);
                    }
                    if (onSelectAlert) {
                      onSelectAlert(alert);
                    }
                  }}
                  className="flex-1 min-w-0 text-left flex items-start gap-2.5 cursor-pointer"
                >
                  {getAlertIcon(alert.alertType)}
                  <div className="space-y-1 min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-white leading-snug">
                      {alert.title}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed break-words">
                      {alert.message}
                    </p>
                  </div>
                </button>
                {!alert.read && (
                  <button
                    type="button"
                    onClick={() => onMarkRead(alert.id)}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 cursor-pointer shrink-0"
                    title="Mark as read"
                    aria-label="Mark alert as read"
                  >
                    <Check className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
