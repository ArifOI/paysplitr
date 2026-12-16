import React, { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import {
  ArrowLeft,
  Camera,
  Check,
  Copy,
  ImageUp,
  Link2,
  Loader2,
  QrCode,
  ScanLine,
  Share2,
  X,
} from 'lucide-react';
import {
  buildFriendCardDocId,
  buildFriendQrUrl,
  buildFriendShareMessage,
  extractFriendUidFromScan,
} from '../lib/inviteLinks';

interface AddFriendModalProps {
  open: boolean;
  onClose: () => void;
  currentUserUid: string;
  currentUserFriendCardId?: string;
  currentUserName: string;
  currentUserPhotoUrl?: string;
  onAddFriendByUid: (friendCardIdOrUid: string) => Promise<void>;
}

function getInitials(name: string): string {
  const parts = (name || 'U').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const AddFriendModal: React.FC<AddFriendModalProps> = ({
  open,
  onClose,
  currentUserUid,
  currentUserFriendCardId,
  currentUserName,
  currentUserPhotoUrl,
  onAddFriendByUid,
}) => {
  const [view, setView] = useState<'qr' | 'scan'>('qr');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [sharedFeedback, setSharedFeedback] = useState(false);

  // Scanner state
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastDecodeAtRef = useRef<number>(0);
  const handlingScanRef = useRef<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const qrTargetId =
    currentUserFriendCardId || buildFriendCardDocId(currentUserName, currentUserUid);
  const friendUrl = buildFriendQrUrl(qrTargetId);
  const shareMessage = buildFriendShareMessage(currentUserName, qrTargetId);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  // Generate QR code when modal opens
  useEffect(() => {
    if (!open || !currentUserUid) return;
    let active = true;
    QRCode.toDataURL(friendUrl, {
      width: 320,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [open, currentUserUid, friendUrl]);

  // Reset state & stop camera when closing
  useEffect(() => {
    if (!open) {
      stopCamera();
      setView('qr');
      setCameraError(null);
      setScanError(null);
      setManualInput('');
      setConnecting(false);
      handlingScanRef.current = false;
    }
  }, [open, stopCamera]);

  const handleClose = useCallback(() => {
    if (connecting) return;
    stopCamera();
    onClose();
  }, [connecting, stopCamera, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, handleClose]);

  const processScannedPayload = useCallback(
    async (rawText: string) => {
      if (handlingScanRef.current) return;
      const friendUid = extractFriendUidFromScan(rawText);
      if (!friendUid) {
        setScanError('This QR code is not a valid PaySplitr friend code.');
        return;
      }
      if (friendUid === currentUserUid || friendUid === qrTargetId) {
        setScanError("That's your own QR code. Scan your friend's QR code to connect.");
        return;
      }

      handlingScanRef.current = true;
      setScanError(null);
      setConnecting(true);
      stopCamera();

      try {
        await onAddFriendByUid(friendUid);
        onClose();
      } catch (err) {
        setScanError(err instanceof Error ? err.message : 'Unable to add this friend right now.');
        handlingScanRef.current = false;
      } finally {
        setConnecting(false);
      }
    },
    [currentUserUid, qrTargetId, onAddFriendByUid, onClose, stopCamera]
  );

  // Live camera QR scanner lifecycle
  useEffect(() => {
    if (!open || view !== 'scan') {
      stopCamera();
      return;
    }

    let cancelled = false;
    setCameraError(null);
    setScanError(null);
    handlingScanRef.current = false;

    const startCamera = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError(
          'Camera scanning is not available in this browser. Upload a QR screenshot or paste a friend link below.'
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 720 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        video.setAttribute('playsinline', 'true');
        await video.play();
        if (cancelled) return;
        setCameraReady(true);

        const tick = (now: number) => {
          if (cancelled || handlingScanRef.current) return;
          if (
            now - lastDecodeAtRef.current >= 140 &&
            video.readyState === video.HAVE_ENOUGH_DATA &&
            video.videoWidth > 0 &&
            video.videoHeight > 0
          ) {
            lastDecodeAtRef.current = now;
            const canvas = canvasRef.current;
            if (canvas) {
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                canvas.width = video.videoWidth;
                canvas.height = video.videoHeight;
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const code = jsQR(imageData.data, imageData.width, imageData.height, {
                  inversionAttempts: 'dontInvert',
                });
                if (code?.data) {
                  void processScannedPayload(code.data);
                  return;
                }
              }
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };

        rafRef.current = requestAnimationFrame(tick);
      } catch {
        if (!cancelled) {
          setCameraError(
            'Camera permission was denied or unavailable. You can upload a QR screenshot or paste your friend’s link below.'
          );
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, view, processScannedPayload, stopCamera]);

  const handleShareLink = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Add me on PaySplitr',
          text: shareMessage,
          url: friendUrl,
        });
        setSharedFeedback(true);
        setTimeout(() => setSharedFeedback(false), 2000);
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        // Fallback to clipboard below
      }
    }

    try {
      await navigator.clipboard.writeText(shareMessage);
      setSharedFeedback(true);
      setTimeout(() => setSharedFeedback(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCopyLinkOnly = async () => {
    try {
      await navigator.clipboard.writeText(friendUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleQrImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setScanError(null);

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setScanError('Could not read the selected image.');
          return;
        }
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'attemptBoth',
        });
        if (!code?.data) {
          setScanError('No QR code was found in that image. Try a clearer screenshot.');
          return;
        }
        void processScannedPayload(code.data);
      };
      img.onerror = () => setScanError('Could not load that image file.');
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const handleManualConnect = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    void processScannedPayload(manualInput);
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-sm p-0 sm:p-4"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-friend-modal-title"
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100 max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 pt-3 pb-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-3 sm:hidden" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {view === 'scan' && (
                <button
                  type="button"
                  onClick={() => {
                    setView('qr');
                    setScanError(null);
                  }}
                  disabled={connecting}
                  aria-label="Back to My QR"
                  className="w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <h2
                id="add-friend-modal-title"
                className="font-display text-lg font-bold text-slate-900 dark:text-white truncate"
              >
                {view === 'qr' ? 'Add Friend' : 'Scan Friend QR'}
              </h2>
            </div>

            <button
              type="button"
              onClick={handleClose}
              disabled={connecting}
              className="w-9 h-9 rounded-full flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              aria-label="Close Add Friend dialog"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {view === 'qr' ? (
            <>
              {/* QR Card + Share button beside it */}
              <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col items-center text-center space-y-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full overflow-hidden bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center shrink-0">
                    {currentUserPhotoUrl ? (
                      <img
                        src={currentUserPhotoUrl}
                        alt={currentUserName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="font-display text-xs font-bold text-emerald-800 dark:text-emerald-300">
                        {getInitials(currentUserName)}
                      </span>
                    )}
                  </div>
                  <div className="text-left min-w-0">
                    <p className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                      {currentUserName}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      PaySplitr Friend QR
                    </p>
                  </div>
                </div>

                {/* QR Code + Share Button beside it */}
                <div className="flex items-center justify-center gap-3 w-full">
                  <div className="bg-white p-3.5 rounded-2xl shadow-sm border border-slate-200 shrink-0">
                    {qrDataUrl ? (
                      <img
                        src={qrDataUrl}
                        alt="PaySplitr Add Friend QR code"
                        className="w-48 h-48 sm:w-52 sm:h-52 object-contain block"
                      />
                    ) : (
                      <div className="w-48 h-48 sm:w-52 sm:h-52 flex items-center justify-center">
                        <div className="w-7 h-7 rounded-full border-2 border-emerald-700 border-t-transparent animate-spin" />
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleShareLink}
                      title="Share link via text"
                      aria-label="Share link via text"
                      className="min-h-[44px] px-3.5 py-2.5 rounded-2xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 text-white dark:text-slate-950 text-xs font-semibold flex flex-col items-center justify-center gap-1 shadow-xs transition-colors cursor-pointer"
                    >
                      {sharedFeedback ? (
                        <Check className="w-4 h-4" />
                      ) : (
                        <Share2 className="w-4 h-4" />
                      )}
                      <span>{sharedFeedback ? 'Shared' : 'Share'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleCopyLinkOnly}
                      title="Copy invite link"
                      aria-label="Copy invite link"
                      className="min-h-[42px] px-3.5 py-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-emerald-600 dark:hover:border-emerald-400 text-slate-700 dark:text-slate-200 text-[11px] font-medium flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer"
                    >
                      {copiedLink ? (
                        <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                      )}
                      <span>{copiedLink ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-xs">
                  Scan with any phone camera to open PaySplitr, or scan with PaySplitr&rsquo;s scanner to add each other to <strong className="text-slate-700 dark:text-slate-200">Friends</strong>.
                </p>
              </div>

              {/* Scan QR Code Action Button */}
              <button
                type="button"
                onClick={() => setView('scan')}
                className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <ScanLine className="w-4 h-4" />
                <span>Scan QR Code</span>
              </button>
            </>
          ) : (
            <div className="space-y-4">
              {/* Live Camera Viewfinder */}
              <div className="relative w-full aspect-square max-h-[300px] rounded-2xl overflow-hidden bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-center">
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  className={`w-full h-full object-cover ${cameraReady ? 'opacity-100' : 'opacity-0'}`}
                />
                <canvas ref={canvasRef} className="hidden" />

                {cameraReady && !connecting && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="w-52 h-52 rounded-2xl border-2 border-emerald-400 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)] relative">
                      <span className="absolute -top-0.5 -left-0.5 w-6 h-6 border-t-4 border-l-4 border-emerald-400 rounded-tl-xl" />
                      <span className="absolute -top-0.5 -right-0.5 w-6 h-6 border-t-4 border-r-4 border-emerald-400 rounded-tr-xl" />
                      <span className="absolute -bottom-0.5 -left-0.5 w-6 h-6 border-b-4 border-l-4 border-emerald-400 rounded-bl-xl" />
                      <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 border-b-4 border-r-4 border-emerald-400 rounded-br-xl" />
                    </div>
                  </div>
                )}

                {connecting && (
                  <div className="absolute inset-0 bg-slate-950/75 flex flex-col items-center justify-center gap-2.5 text-white p-4 text-center">
                    <Loader2 className="w-7 h-7 animate-spin text-emerald-400" />
                    <p className="text-sm font-semibold">Adding to Friends...</p>
                  </div>
                )}

                {!cameraReady && !cameraError && !connecting && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-300 p-4 text-center">
                    <Camera className="w-7 h-7 text-emerald-400 animate-pulse" />
                    <p className="text-xs">Starting camera...</p>
                  </div>
                )}

                {cameraError && !connecting && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-300 p-6 text-center">
                    <Camera className="w-7 h-7 text-slate-400" />
                    <p className="text-xs leading-relaxed">{cameraError}</p>
                  </div>
                )}
              </div>

              {scanError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
                  {scanError}
                </div>
              )}

              {/* Upload QR Screenshot Fallback */}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleQrImageUpload}
                className="hidden"
              />
              <button
                type="button"
                disabled={connecting}
                onClick={() => fileInputRef.current?.click()}
                className="w-full min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
              >
                <ImageUp className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <span>Scan from QR Photo / Screenshot</span>
              </button>

              {/* Paste Friend Link Fallback */}
              <form onSubmit={handleManualConnect} className="space-y-1.5">
                <label
                  htmlFor="paste-friend-link"
                  className="block text-[11px] font-medium text-slate-500 dark:text-slate-400"
                >
                  Or paste a shared friend link
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="paste-friend-link"
                      type="text"
                      value={manualInput}
                      onChange={(e) => setManualInput(e.target.value)}
                      placeholder="https://.../?addFriend=..."
                      className="w-full min-h-[40px] pl-8 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={connecting || !manualInput.trim()}
                    className="min-h-[40px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    Add
                  </button>
                </div>
              </form>

              <button
                type="button"
                disabled={connecting}
                onClick={() => {
                  setView('qr');
                  setScanError(null);
                }}
                className="w-full min-h-[40px] px-4 py-2 rounded-xl text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>Show My QR Code</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
