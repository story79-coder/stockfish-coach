import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  FlipVertical2,
  ImagePlus,
  Maximize2,
  ScanLine,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { PlayerColor } from '../types/chess';
import {
  autoDetectBoardCrop,
  detectBoardFromGrid,
  type BoardCropRect,
  type DetectedBoardMap,
} from '../utils/boardImageDetector';

type DragMode = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e';

interface CameraBoardScannerModalProps {
  onApplyDetectedBoard: (
    board: DetectedBoardMap,
    turn: PlayerColor,
    bottomColor: PlayerColor,
    referenceDataUrl: string,
    summary: string
  ) => void;
  onClose: () => void;
}

export const CameraBoardScannerModal: React.FC<CameraBoardScannerModalProps> = ({
  onApplyDetectedBoard,
  onClose,
}) => {
  const [sourceMode, setSourceMode] = useState<'choose' | 'camera' | 'align'>('choose');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraStatus, setCameraStatus] = useState<string>('Menghubungkan kamera...');
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [streamVersion, setStreamVersion] = useState(0);
  const [bottomColor, setBottomColor] = useState<PlayerColor>('w');
  const [turn, setTurn] = useState<PlayerColor>('w');

  const [imgSize, setImgSize] = useState({ w: 640, h: 640 });
  const [crop, setCrop] = useState<BoardCropRect>({
    xPx: 40,
    yPx: 40,
    wPx: 560,
    hPx: 560,
  });
  const [previewUrl, setPreviewUrl] = useState<string>('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    mode: DragMode;
    startX: number;
    startY: number;
    orig: BoardCropRect;
  } | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const loadCanvasForAlignment = useCallback((source: HTMLCanvasElement) => {
    workCanvasRef.current = source;
    setImgSize({ w: source.width, h: source.height });
    setPreviewUrl(source.toDataURL('image/jpeg', 0.88));
    const auto = autoDetectBoardCrop(source);
    setCrop(auto);
    setSourceMode('align');
  }, []);

  const startCamera = async (deviceIdOverride?: string) => {
    setCameraError(null);
    setCameraStatus('Menghubungkan kamera...');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Kamera tidak didukung di konteks browser ini. Silakan gunakan Upload Screenshot.'
      );
      return;
    }
    try {
      stopCamera();
      const targetId = deviceIdOverride ?? selectedDeviceId;
      const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
      const videoConstraint: MediaTrackConstraints = targetId
        ? { deviceId: { exact: targetId }, width: { ideal: 1280 }, height: { ideal: 960 } }
        : isMobile
          ? { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } }
          : { width: { ideal: 1280 }, height: { ideal: 960 } };

      const stream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraint,
        audio: false,
      });
      streamRef.current = stream;

      // Enumerate available cameras (now that permission is granted, labels are visible)
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const cams = devices.filter((d) => d.kind === 'videoinput');
        setVideoDevices(cams);
        const activeTrackId = stream.getVideoTracks()[0]?.getSettings()?.deviceId;
        if (activeTrackId) setSelectedDeviceId(activeTrackId);
      } catch {
        // ignore enumerate failure
      }

      setSourceMode('camera');
      setStreamVersion((v) => v + 1);
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? `Tidak dapat mengakses kamera (${err.message}). Gunakan Upload Screenshot / Kamera HP.`
          : 'Akses kamera ditolak. Gunakan Upload Screenshot.'
      );
    }
  };

  // Reliably attach MediaStream to <video> AFTER React commits the camera DOM element
  useEffect(() => {
    if (sourceMode !== 'camera') return;
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream) return;

    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    video.srcObject = stream;

    const updateStatus = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setCameraStatus(`Kamera aktif (${video.videoWidth}×${video.videoHeight})`);
      }
    };

    video.addEventListener('loadedmetadata', updateStatus);
    video.addEventListener('playing', updateStatus);

    video
      .play()
      .then(updateStatus)
      .catch((err) => {
        setCameraError(
          err instanceof Error
            ? `Browser menahan pemutaran kamera (${err.message}). Coba ganti kamera atau gunakan Upload Screenshot.`
            : 'Gagal memutar stream kamera.'
        );
      });

    return () => {
      video.removeEventListener('loadedmetadata', updateStatus);
      video.removeEventListener('playing', updateStatus);
    };
  }, [sourceMode, streamVersion]);

  const handleCaptureFromCamera = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement('canvas');
    const maxSide = 1100;
    const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    stopCamera();
    loadCanvasForAlignment(canvas);
  };

  const handleFileSelected = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxSide = 1200;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        stopCamera();
        loadCanvasForAlignment(canvas);
      };
      if (typeof reader.result === 'string') {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) {
            handleFileSelected(f);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const handleAutoDetect = () => {
    if (!workCanvasRef.current) return;
    setCrop(autoDetectBoardCrop(workCanvasRef.current));
  };

  const handleFitFullSquare = () => {
    const s = Math.min(imgSize.w, imgSize.h);
    setCrop({
      xPx: Math.round((imgSize.w - s) / 2),
      yPx: Math.round((imgSize.h - s) / 2),
      wPx: s,
      hPx: s,
    });
  };

  const handleRunScan = () => {
    if (!workCanvasRef.current) return;
    const result = detectBoardFromGrid(workCanvasRef.current, crop, bottomColor);
    onApplyDetectedBoard(result.board, turn, bottomColor, previewUrl, result.summary);
  };

  const beginDrag = (mode: DragMode, e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragStateRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      orig: { ...crop },
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragStateRef.current;
    const container = overlayRef.current;
    if (!drag || !container) return;

    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dx = ((e.clientX - drag.startX) * imgSize.w) / rect.width;
    const dy = ((e.clientY - drag.startY) * imgSize.h) / rect.height;
    const minSize = 64;
    const o = drag.orig;

    if (drag.mode === 'move') {
      setCrop({
        xPx: Math.max(0, Math.min(imgSize.w - o.wPx, Math.round(o.xPx + dx))),
        yPx: Math.max(0, Math.min(imgSize.h - o.hPx, Math.round(o.yPx + dy))),
        wPx: o.wPx,
        hPx: o.hPx,
      });
      return;
    }

    let left = o.xPx;
    let top = o.yPx;
    let right = o.xPx + o.wPx;
    let bottom = o.yPx + o.hPx;

    if (drag.mode.includes('w')) {
      left = Math.max(0, Math.min(right - minSize, Math.round(o.xPx + dx)));
    }
    if (drag.mode.includes('e')) {
      right = Math.min(imgSize.w, Math.max(left + minSize, Math.round(o.xPx + o.wPx + dx)));
    }
    if (drag.mode.includes('n')) {
      top = Math.max(0, Math.min(bottom - minSize, Math.round(o.yPx + dy)));
    }
    if (drag.mode.includes('s')) {
      bottom = Math.min(imgSize.h, Math.max(top + minSize, Math.round(o.yPx + o.hPx + dy)));
    }

    setCrop({
      xPx: left,
      yPx: top,
      wPx: right - left,
      hPx: bottom - top,
    });
  };

  const endDrag = () => {
    dragStateRef.current = null;
  };

  const isPortrait = imgSize.h > imgSize.w;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl overflow-hidden flex flex-col max-h-[94dvh]">
        {/* Sticky Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-800 bg-slate-950/80">
          <div className="flex items-center gap-2">
            <ScanLine className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-bold text-white">
              Scan Posisi Catur (Kamera / Screenshot)
            </h2>
          </div>
          <button
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Middle Body */}
        <div className="flex-1 min-h-0 p-3 sm:p-4 overflow-y-auto flex flex-col gap-3">
          {cameraError && (
            <div className="rounded-xl bg-amber-500/15 border border-amber-500/40 px-3 py-2 text-xs text-amber-200">
              {cameraError}
            </div>
          )}

          {sourceMode === 'choose' && (
            <div className="flex flex-col gap-3">
              <p className="text-xs text-slate-300 leading-relaxed">
                Arahkan kamera ke papan <strong>Chess.com / Lichess</strong> di layar lain, atau unggah / tempel (<code>Ctrl+V</code>) screenshot permainan. Deteksi berjalan <strong>100% lokal di browser</strong>.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  onClick={() => startCamera()}
                  className="flex flex-col items-center justify-center gap-2 p-5 rounded-2xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 cursor-pointer transition"
                >
                  <Camera className="w-8 h-8 text-emerald-400" />
                  <span className="text-sm font-bold text-white">Buka Kamera Langsung</span>
                  <span className="text-[11px] text-slate-300 text-center">
                    Arahkan kamera HP/laptop ke layar Chess.com lalu foto
                  </span>
                </button>

                <label className="flex flex-col items-center justify-center gap-2 p-5 rounded-2xl bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/40 text-indigo-200 cursor-pointer transition">
                  <Upload className="w-8 h-8 text-indigo-400" />
                  <span className="text-sm font-bold text-white">
                    Upload Screenshot / Kamera HP
                  </span>
                  <span className="text-[11px] text-slate-300 text-center">
                    Pilih gambar PNG/JPG atau foto langsung lewat kamera bawaan HP
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleFileSelected(e.target.files?.[0])}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          )}

          {sourceMode === 'camera' && (
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[11px] font-medium text-emerald-300">
                  {cameraStatus}
                </span>
                {videoDevices.length > 1 && (
                  <select
                    value={selectedDeviceId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSelectedDeviceId(id);
                      startCamera(id);
                    }}
                    className="px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-[11px] text-slate-200 cursor-pointer"
                  >
                    {videoDevices.map((dev, i) => (
                      <option key={dev.deviceId} value={dev.deviceId}>
                        {dev.label || `Kamera ${i + 1}`}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="relative w-full max-h-[55dvh] rounded-xl overflow-hidden bg-slate-950 aspect-[4/3] mx-auto flex items-center justify-center border border-slate-800">
                <video
                  ref={videoRef}
                  autoPlay
                  muted
                  playsInline
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="w-[72%] aspect-square border-2 border-emerald-400/90 grid grid-cols-8 grid-rows-8">
                    {Array.from({ length: 64 }).map((_, i) => (
                      <div key={i} className="border border-emerald-300/35" />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {sourceMode === 'align' && previewUrl && (
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-300 text-[11px]">
                  Seret <strong>titik sudut/tepi hijau</strong> untuk resize agar pas 8×8 petak:
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={handleAutoDetect}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 text-[11px] font-semibold cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    Auto-Deteksi
                  </button>
                  <button
                    onClick={handleFitFullSquare}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 text-[11px] font-semibold cursor-pointer"
                  >
                    <Maximize2 className="w-3 h-3" />
                    Pas Penuh
                  </button>
                  <label className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] cursor-pointer">
                    <ImagePlus className="w-3 h-3" />
                    Ganti Foto
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleFileSelected(e.target.files?.[0])}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* Fit-to-viewport Preview Wrapper */}
              <div className="w-full flex justify-center bg-slate-950/60 rounded-xl p-2 border border-slate-800">
                <div
                  ref={overlayRef}
                  className="relative overflow-hidden select-none touch-none rounded-lg"
                  style={
                    isPortrait
                      ? {
                          height: 'min(42dvh, 360px)',
                          width: 'auto',
                          maxWidth: '100%',
                          aspectRatio: `${imgSize.w} / ${imgSize.h}`,
                        }
                      : {
                          width: '100%',
                          maxWidth: 'min(420px, 42dvh)',
                          maxHeight: '42dvh',
                          aspectRatio: `${imgSize.w} / ${imgSize.h}`,
                        }
                  }
                  onPointerMove={handlePointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                >
                  <img
                    src={previewUrl}
                    alt="Preview scan papan"
                    className="w-full h-full object-fill pointer-events-none block"
                  />

                  {/* Resizable 8x8 Grid Overlay Box */}
                  <div
                    onPointerDown={(e) => beginDrag('move', e)}
                    style={{
                      left: `${(crop.xPx / imgSize.w) * 100}%`,
                      top: `${(crop.yPx / imgSize.h) * 100}%`,
                      width: `${(crop.wPx / imgSize.w) * 100}%`,
                      height: `${(crop.hPx / imgSize.h) * 100}%`,
                    }}
                    className="absolute border-2 border-emerald-400 shadow-[0_0_0_9999px_rgba(2,6,23,0.52)] grid grid-cols-8 grid-rows-8 cursor-move"
                  >
                    {Array.from({ length: 64 }).map((_, i) => (
                      <div key={i} className="border border-emerald-300/35 pointer-events-none" />
                    ))}

                    {/* 4 Corner Resize Handles */}
                    <div
                      onPointerDown={(e) => beginDrag('nw', e)}
                      className="absolute -top-3 -left-3 w-6 h-6 flex items-center justify-center cursor-nwse-resize touch-none z-20"
                      title="Resize sudut kiri atas"
                    >
                      <span className="w-3.5 h-3.5 rounded-full bg-emerald-400 border-2 border-white shadow" />
                    </div>
                    <div
                      onPointerDown={(e) => beginDrag('ne', e)}
                      className="absolute -top-3 -right-3 w-6 h-6 flex items-center justify-center cursor-nesw-resize touch-none z-20"
                      title="Resize sudut kanan atas"
                    >
                      <span className="w-3.5 h-3.5 rounded-full bg-emerald-400 border-2 border-white shadow" />
                    </div>
                    <div
                      onPointerDown={(e) => beginDrag('sw', e)}
                      className="absolute -bottom-3 -left-3 w-6 h-6 flex items-center justify-center cursor-nesw-resize touch-none z-20"
                      title="Resize sudut kiri bawah"
                    >
                      <span className="w-3.5 h-3.5 rounded-full bg-emerald-400 border-2 border-white shadow" />
                    </div>
                    <div
                      onPointerDown={(e) => beginDrag('se', e)}
                      className="absolute -bottom-3 -right-3 w-6 h-6 flex items-center justify-center cursor-nwse-resize touch-none z-20"
                      title="Resize sudut kanan bawah"
                    >
                      <span className="w-3.5 h-3.5 rounded-full bg-emerald-400 border-2 border-white shadow" />
                    </div>

                    {/* 4 Edge Resize Handles */}
                    <div
                      onPointerDown={(e) => beginDrag('n', e)}
                      className="absolute -top-2 left-1/2 -translate-x-1/2 w-8 h-4 flex items-center justify-center cursor-ns-resize touch-none z-20"
                    >
                      <span className="w-6 h-1.5 rounded-full bg-emerald-300 border border-slate-900" />
                    </div>
                    <div
                      onPointerDown={(e) => beginDrag('s', e)}
                      className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-8 h-4 flex items-center justify-center cursor-ns-resize touch-none z-20"
                    >
                      <span className="w-6 h-1.5 rounded-full bg-emerald-300 border border-slate-900" />
                    </div>
                    <div
                      onPointerDown={(e) => beginDrag('w', e)}
                      className="absolute top-1/2 -left-2 -translate-y-1/2 w-4 h-8 flex items-center justify-center cursor-ew-resize touch-none z-20"
                    >
                      <span className="w-1.5 h-6 rounded-full bg-emerald-300 border border-slate-900" />
                    </div>
                    <div
                      onPointerDown={(e) => beginDrag('e', e)}
                      className="absolute top-1/2 -right-2 -translate-y-1/2 w-4 h-8 flex items-center justify-center cursor-ew-resize touch-none z-20"
                    >
                      <span className="w-1.5 h-6 rounded-full bg-emerald-300 border border-slate-900" />
                    </div>
                  </div>
                </div>
              </div>

              {/* Compact Sliders for Lebar & Tinggi */}
              <div className="grid grid-cols-2 gap-2.5 bg-slate-950/70 border border-slate-800 rounded-xl p-2.5">
                <label className="flex flex-col gap-1 text-[11px] text-slate-300">
                  <span>Lebar Kotak ({Math.round((crop.wPx / imgSize.w) * 100)}%)</span>
                  <input
                    type="range"
                    min={64}
                    max={imgSize.w}
                    value={crop.wPx}
                    onChange={(e) => {
                      const nextW = Number(e.target.value);
                      setCrop((c) => ({
                        ...c,
                        xPx: Math.min(c.xPx, imgSize.w - nextW),
                        wPx: nextW,
                      }));
                    }}
                    className="accent-emerald-500 cursor-pointer"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-slate-300">
                  <span>Tinggi Kotak ({Math.round((crop.hPx / imgSize.h) * 100)}%)</span>
                  <input
                    type="range"
                    min={64}
                    max={imgSize.h}
                    value={crop.hPx}
                    onChange={(e) => {
                      const nextH = Number(e.target.value);
                      setCrop((c) => ({
                        ...c,
                        yPx: Math.min(c.yPx, imgSize.h - nextH),
                        hPx: nextH,
                      }));
                    }}
                    className="accent-emerald-500 cursor-pointer"
                  />
                </label>
              </div>

              {/* Orientation & Turn Options */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div className="flex items-center justify-between gap-2 bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2">
                  <span className="text-slate-300 flex items-center gap-1.5 text-[11px]">
                    <FlipVertical2 className="w-3.5 h-3.5 text-slate-400" />
                    Di Foto, Sisi Bawah:
                  </span>
                  <div className="flex rounded-lg bg-slate-900 p-0.5 border border-slate-700">
                    <button
                      onClick={() => setBottomColor('w')}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                        bottomColor === 'w'
                          ? 'bg-slate-100 text-slate-900'
                          : 'text-slate-400'
                      }`}
                    >
                      Putih
                    </button>
                    <button
                      onClick={() => setBottomColor('b')}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                        bottomColor === 'b'
                          ? 'bg-slate-700 text-white'
                          : 'text-slate-400'
                      }`}
                    >
                      Hitam
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2">
                  <span className="text-slate-300 text-[11px]">Yang Jalan Berikutnya:</span>
                  <div className="flex rounded-lg bg-slate-900 p-0.5 border border-slate-700">
                    <button
                      onClick={() => setTurn('w')}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                        turn === 'w'
                          ? 'bg-slate-100 text-slate-900'
                          : 'text-slate-400'
                      }`}
                    >
                      Putih
                    </button>
                    <button
                      onClick={() => setTurn('b')}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                        turn === 'b'
                          ? 'bg-slate-700 text-white'
                          : 'text-slate-400'
                      }`}
                    >
                      Hitam
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer (Always visible on mobile & desktop!) */}
        {sourceMode !== 'choose' && (
          <div className="shrink-0 px-4 py-3 border-t border-slate-800 bg-slate-950/90 flex items-center justify-between gap-2">
            {sourceMode === 'camera' ? (
              <>
                <button
                  onClick={() => {
                    stopCamera();
                    setSourceMode('choose');
                  }}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
                >
                  Kembali
                </button>
                <button
                  onClick={handleCaptureFromCamera}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  Ambil Foto (Capture)
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => setSourceMode('choose')}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
                >
                  Ulangi
                </button>
                <button
                  onClick={handleRunScan}
                  className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  OK — Tiru Posisi ke Editor
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
