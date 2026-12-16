import React, { useEffect } from 'react';
import { QrCode, Settings, X } from 'lucide-react';
import { UPI_ID_PATTERN, UpiQrCard } from './UpiQrCard';

interface FullScreenUpiQrModalProps {
  open: boolean;
  onClose: () => void;
  payeeName: string;
  upiId?: string;
  avatarUrl?: string | null;
  onOpenSettings: () => void;
}

export const FullScreenUpiQrModal: React.FC<FullScreenUpiQrModalProps> = ({
  open,
  onClose,
  payeeName,
  upiId,
  avatarUrl,
  onOpenSettings,
}) => {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const hasValidUpi = !!upiId && UPI_ID_PATTERN.test(upiId.trim());
  const initials = (payeeName || 'U')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  return (
    <div
      className="fixed inset-0 z-50 h-dvh w-screen bg-slate-50 dark:bg-[#090D16] flex flex-col overflow-hidden no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fullscreen-qr-title"
    >
      {/* Top Bar */}
      <header className="pt-safe bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="h-16 px-4 sm:px-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <QrCode className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <h2
              id="fullscreen-qr-title"
              className="font-display text-base font-bold text-slate-900 dark:text-white truncate"
            >
              Receive UPI Payment
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Close payment QR"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Centered Full-Screen QR Content */}
      <div className="flex-1 flex flex-col items-center justify-center px-6 py-6 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">
        {hasValidUpi ? (
          <div className="w-full max-w-sm flex flex-col items-center space-y-5">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={payeeName}
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-full object-cover border-2 border-emerald-700/25 dark:border-emerald-400/30"
              />
            ) : (
              <div className="w-16 h-16 rounded-full bg-emerald-700 dark:bg-emerald-400 text-white dark:text-slate-950 font-display text-lg font-bold flex items-center justify-center">
                {initials}
              </div>
            )}

            <UpiQrCard upiId={upiId!} payeeName={payeeName} size="fullscreen" />
          </div>
        ) : (
          <div className="w-full max-w-sm text-center space-y-4">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 flex items-center justify-center text-emerald-700 dark:text-emerald-400">
              <QrCode className="w-8 h-8" />
            </div>
            <div className="space-y-1.5">
              <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                No UPI ID saved yet
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Add your UPI ID in Settings to generate a scannable payment QR code.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              className="min-h-[46px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 text-white dark:text-slate-950 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Settings className="w-4 h-4" />
              <span>Add UPI ID in Settings</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
