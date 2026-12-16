import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Loader2,
  RotateCcw,
  RotateCw,
  RefreshCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

interface PhotoEditorModalProps {
  file: File | null;
  onCancel: () => void;
  onSave: (croppedDataUrl: string) => Promise<void> | void;
}

const VIEWPORT_SIZE = 280;
const CROP_SIZE = 244;
const OUTPUT_SIZE = 256;
const MAX_DATA_URL_LENGTH = 58_000;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

function getRotatedDimensions(natW: number, natH: number, rotationDeg: number) {
  const isSwapped = ((rotationDeg % 180) + 180) % 180 !== 0;
  return {
    rotW: isSwapped ? natH : natW,
    rotH: isSwapped ? natW : natH,
  };
}

function clampPanOffset(
  panX: number,
  panY: number,
  natW: number,
  natH: number,
  zoom: number,
  rotationDeg: number
): { x: number; y: number } {
  const { rotW, rotH } = getRotatedDimensions(natW, natH, rotationDeg);
  const baseScale = Math.max(CROP_SIZE / rotW, CROP_SIZE / rotH);
  const scale = baseScale * zoom;
  const maxX = Math.max(0, (rotW * scale - CROP_SIZE) / 2);
  const maxY = Math.max(0, (rotH * scale - CROP_SIZE) / 2);
  return {
    x: Math.min(maxX, Math.max(-maxX, panX)),
    y: Math.min(maxY, Math.max(-maxY, panY)),
  };
}

export const PhotoEditorModal: React.FC<PhotoEditorModalProps> = ({
  file,
  onCancel,
  onSave,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originPanX: number;
    originPanY: number;
  } | null>(null);

  const [imageReady, setImageReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!file) {
      imgRef.current = null;
      setImageReady(false);
      setLoadError(null);
      return;
    }

    let cancelled = false;
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    setImageReady(false);
    setLoadError(null);
    setZoom(1);
    setRotation(0);
    setPan({ x: 0, y: 0 });

    img.onload = () => {
      if (cancelled) return;
      imgRef.current = img;
      setImageReady(true);
    };

    img.onerror = () => {
      if (cancelled) return;
      imgRef.current = null;
      setLoadError('Unable to load this image. Please choose another file.');
    };

    img.src = objectUrl;

    return () => {
      cancelled = true;
      URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  const drawPreview = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || !imageReady) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetPx = Math.round(VIEWPORT_SIZE * dpr);
    if (canvas.width !== targetPx || canvas.height !== targetPx) {
      canvas.width = targetPx;
      canvas.height = targetPx;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Dark neutral canvas background
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, VIEWPORT_SIZE, VIEWPORT_SIZE);

    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    const { rotW, rotH } = getRotatedDimensions(natW, natH, rotation);
    const baseScale = Math.max(CROP_SIZE / rotW, CROP_SIZE / rotH);
    const scale = baseScale * zoom;

    ctx.save();
    ctx.translate(VIEWPORT_SIZE / 2 + pan.x, VIEWPORT_SIZE / 2 + pan.y);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(scale, scale);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, -natW / 2, -natH / 2, natW, natH);
    ctx.restore();

    // Dimmed overlay outside the circular avatar crop boundary
    const center = VIEWPORT_SIZE / 2;
    const radius = CROP_SIZE / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, VIEWPORT_SIZE, VIEWPORT_SIZE);
    ctx.arc(center, center, radius, 0, Math.PI * 2, true);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.58)';
    ctx.fill('evenodd');
    ctx.restore();

    // Subtle rule-of-thirds crop grid while dragging
    if (isDragging) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(center, center, radius, 0, Math.PI * 2);
      ctx.clip();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = 1;
      const offset = (VIEWPORT_SIZE - CROP_SIZE) / 2;
      for (const frac of [1 / 3, 2 / 3]) {
        const pos = offset + CROP_SIZE * frac;
        ctx.beginPath();
        ctx.moveTo(pos, offset);
        ctx.lineTo(pos, offset + CROP_SIZE);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(offset, pos);
        ctx.lineTo(offset + CROP_SIZE, pos);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Crisp circular crop ring
    ctx.beginPath();
    ctx.arc(center, center, radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.restore();
  }, [imageReady, zoom, rotation, pan, isDragging]);

  useEffect(() => {
    drawPreview();
  }, [drawPreview]);

  const updateZoom = (nextZoomRaw: number) => {
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(nextZoomRaw.toFixed(2))));
    setZoom(nextZoom);
    const img = imgRef.current;
    if (img) {
      setPan((prev) =>
        clampPanOffset(
          prev.x,
          prev.y,
          img.naturalWidth || img.width,
          img.naturalHeight || img.height,
          nextZoom,
          rotation
        )
      );
    }
  };

  const rotateBy = (deltaDeg: number) => {
    const nextRot = ((rotation + deltaDeg) % 360 + 360) % 360;
    setRotation(nextRot);
    const img = imgRef.current;
    if (img) {
      setPan((prev) =>
        clampPanOffset(
          prev.x,
          prev.y,
          img.naturalWidth || img.width,
          img.naturalHeight || img.height,
          zoom,
          nextRot
        )
      );
    }
  };

  const handleReset = () => {
    setZoom(1);
    setRotation(0);
    setPan({ x: 0, y: 0 });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!imageReady || saving) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originPanX: pan.x,
      originPanY: pan.y,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    const img = imgRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !img) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const clamped = clampPanOffset(
      drag.originPanX + dx,
      drag.originPanY + dy,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      zoom,
      rotation
    );
    setPan(clamped);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragStateRef.current?.pointerId === e.pointerId) {
      dragStateRef.current = null;
      setIsDragging(false);
    }
  };

  const handleSave = async () => {
    const img = imgRef.current;
    if (!img || !imageReady || saving) return;
    setSaving(true);
    setLoadError(null);
    try {
      const outCanvas = document.createElement('canvas');
      outCanvas.width = OUTPUT_SIZE;
      outCanvas.height = OUTPUT_SIZE;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) throw new Error('Canvas is unavailable in this browser.');

      const natW = img.naturalWidth || img.width;
      const natH = img.naturalHeight || img.height;
      const { rotW, rotH } = getRotatedDimensions(natW, natH, rotation);
      const baseScale = Math.max(CROP_SIZE / rotW, CROP_SIZE / rotH);
      const scale = baseScale * zoom;
      const outRatio = OUTPUT_SIZE / CROP_SIZE;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE);

      ctx.save();
      ctx.translate(OUTPUT_SIZE / 2 + pan.x * outRatio, OUTPUT_SIZE / 2 + pan.y * outRatio);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.scale(scale * outRatio, scale * outRatio);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, -natW / 2, -natH / 2, natW, natH);
      ctx.restore();

      const qualities = [0.86, 0.78, 0.7, 0.6, 0.5];
      let dataUrl = outCanvas.toDataURL('image/jpeg', 0.86);
      for (const q of qualities) {
        dataUrl = outCanvas.toDataURL('image/jpeg', q);
        if (dataUrl.length <= MAX_DATA_URL_LENGTH) break;
      }

      await onSave(dataUrl);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to save edited photo.');
    } finally {
      setSaving(false);
    }
  };

  if (!file) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Edit Photo"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Edit Photo
          </h3>
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            aria-label="Close photo editor"
            className="min-h-[36px] min-w-[36px] rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {loadError ? (
            <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 text-center">
              {loadError}
            </div>
          ) : (
            <>
              <div className="flex flex-col items-center gap-2.5">
                <div className="relative w-[280px] h-[280px] rounded-2xl overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-inner">
                  {!imageReady && (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <Loader2 className="w-6 h-6 text-emerald-400 animate-spin" />
                    </div>
                  )}
                  <canvas
                    ref={canvasRef}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    className="w-[280px] h-[280px] block touch-none select-none cursor-grab active:cursor-grabbing"
                  />
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Drag to reposition · Pinch or slide to zoom
                </span>
              </div>

              {/* Zoom Slider */}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={!imageReady || zoom <= MIN_ZOOM || saving}
                  onClick={() => updateZoom(zoom - 0.2)}
                  aria-label="Zoom out"
                  className="min-h-[36px] min-w-[36px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer shrink-0"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <input
                  type="range"
                  aria-label="Crop zoom"
                  min={MIN_ZOOM}
                  max={MAX_ZOOM}
                  step={0.02}
                  value={zoom}
                  disabled={!imageReady || saving}
                  onChange={(e) => updateZoom(Number(e.target.value))}
                  className="flex-1 accent-emerald-700 dark:accent-emerald-400 cursor-pointer"
                />
                <button
                  type="button"
                  disabled={!imageReady || zoom >= MAX_ZOOM || saving}
                  onClick={() => updateZoom(zoom + 0.2)}
                  aria-label="Zoom in"
                  className="min-h-[36px] min-w-[36px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer shrink-0"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
              </div>

              {/* Rotation & Reset Controls */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={!imageReady || saving}
                  onClick={() => rotateBy(-90)}
                  className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Rotate Left</span>
                </button>
                <button
                  type="button"
                  disabled={!imageReady || saving}
                  onClick={() => rotateBy(90)}
                  className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Rotate Right</span>
                </button>
                <button
                  type="button"
                  disabled={!imageReady || saving || (zoom === 1 && rotation === 0 && pan.x === 0 && pan.y === 0)}
                  onClick={handleReset}
                  className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            </>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5 bg-slate-50/70 dark:bg-slate-950/60">
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!imageReady || Boolean(loadError) || saving}
            onClick={handleSave}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 disabled:opacity-50 text-white dark:text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
            <span>{saving ? 'Saving...' : 'Save Photo'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
