import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Crosshair,
  Eye,
  EyeOff,
  Layers,
  Maximize2,
  Scan,
  SquareDashedMousePointer,
  Trash2,
} from 'lucide-react';
import type { DetectedMask } from '../types/ups.ts';
import { severityStrokeColor } from '../utils/helpers.ts';

interface MaskViewportProps {
  mediaUrl: string;
  fallbackUrl?: string;
  posterUrl?: string;
  mediaKind: 'image' | 'video';
  mediaTitle: string;
  masks: DetectedMask[];
  manualGxt5Masks: DetectedMask[];
  showManualGxt5Toggle: boolean;
  selectedMaskId: string | null;
  onSelectMask: (id: string | null) => void;
  onAnalyzeCrop: (cropBase64: string, cropRegion: [number, number, number, number]) => void;
  onCaptureVideoFrame: (frameBase64: string, timestampSec: number) => void;
  isAnalyzing: boolean;
}

interface DrawBox {
  startX: number;
  startY: number;
  currX: number;
  currY: number;
}

export function MaskViewport({
  mediaUrl,
  fallbackUrl,
  posterUrl,
  mediaKind,
  mediaTitle,
  masks,
  manualGxt5Masks,
  showManualGxt5Toggle,
  selectedMaskId,
  onSelectMask,
  onAnalyzeCrop,
  onCaptureVideoFrame,
  isAnalyzing,
}: MaskViewportProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [showAiMasks, setShowAiMasks] = useState(true);
  const [showGxt5Ref, setShowGxt5Ref] = useState(showManualGxt5Toggle);
  const [opacity, setOpacity] = useState(0.24);
  const [drawMode, setDrawMode] = useState(false);
  const [drawBox, setDrawBox] = useState<DrawBox | null>(null);
  const [customRegion, setCustomRegion] = useState<[number, number, number, number] | null>(null);
  const [pointerCoord, setPointerCoord] = useState<{ x: number; y: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [mediaLoadError, setMediaLoadError] = useState(false);
  const [videoTime, setVideoTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [videoPlayerMounted, setVideoPlayerMounted] = useState(false);
  const [useFallbackImg, setUseFallbackImg] = useState(false);

  useEffect(() => {
    setShowGxt5Ref(showManualGxt5Toggle);
    setCustomRegion(null);
    setDrawBox(null);
    setZoom(1);
    setMediaLoadError(false);
    setNaturalSize(null);
    setVideoPlayerMounted(false);
    setUseFallbackImg(false);
  }, [mediaUrl, showManualGxt5Toggle]);

  const visibleMasks: DetectedMask[] = [
    ...(showAiMasks ? masks : []),
    ...(showManualGxt5Toggle && showGxt5Ref ? manualGxt5Masks : []),
  ];

  const getNormalizedCoords = useCallback((clientX: number, clientY: number) => {
    const el = stageRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.max(0, Math.min(1000, Math.round(((clientX - rect.left) / rect.width) * 1000)));
    const y = Math.max(0, Math.min(1000, Math.round(((clientY - rect.top) / rect.height) * 1000)));
    return { x, y };
  }, []);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = getNormalizedCoords(e.clientX, e.clientY);
    if (!pt) return;
    setPointerCoord(pt);
    if (drawMode && drawBox) {
      setDrawBox((prev) => (prev ? { ...prev, currX: pt.x, currY: pt.y } : null));
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawMode) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getNormalizedCoords(e.clientX, e.clientY);
    if (!pt) return;
    setDrawBox({ startX: pt.x, startY: pt.y, currX: pt.x, currY: pt.y });
    setCustomRegion(null);
  };

  const handlePointerUp = () => {
    if (!drawMode || !drawBox) return;
    const xmin = Math.min(drawBox.startX, drawBox.currX);
    const xmax = Math.max(drawBox.startX, drawBox.currX);
    const ymin = Math.min(drawBox.startY, drawBox.currY);
    const ymax = Math.max(drawBox.startY, drawBox.currY);
    setDrawBox(null);
    if (xmax - xmin >= 25 && ymax - ymin >= 25) {
      setCustomRegion([ymin, xmin, ymax, xmax]);
    }
  };

  const extractCanvasBase64 = (region?: [number, number, number, number]): string | null => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    let srcEl: HTMLImageElement | HTMLVideoElement | null = null;
    let sw = 0;
    let sh = 0;

    if ((mediaKind === 'image' || (mediaKind === 'video' && !videoPlayerMounted)) && imgRef.current && imgRef.current.complete) {
      srcEl = imgRef.current;
      sw = imgRef.current.naturalWidth;
      sh = imgRef.current.naturalHeight;
    } else if (mediaKind === 'video' && videoPlayerMounted && videoRef.current && videoRef.current.readyState >= 2) {
      srcEl = videoRef.current;
      sw = videoRef.current.videoWidth;
      sh = videoRef.current.videoHeight;
    }

    if (!srcEl || sw <= 0 || sh <= 0) return null;

    if (region) {
      const [ymin, xmin, ymax, xmax] = region;
      const sx = Math.round((xmin / 1000) * sw);
      const sy = Math.round((ymin / 1000) * sh);
      const cw = Math.max(16, Math.round(((xmax - xmin) / 1000) * sw));
      const ch = Math.max(16, Math.round(((ymax - ymin) / 1000) * sh));
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(cw, ch));
      canvas.width = Math.max(16, Math.round(cw * scale));
      canvas.height = Math.max(16, Math.round(ch * scale));
      ctx.drawImage(srcEl, sx, sy, cw, ch, 0, 0, canvas.width, canvas.height);
    } else {
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(sw, sh));
      canvas.width = Math.round(sw * scale);
      canvas.height = Math.round(sh * scale);
      ctx.drawImage(srcEl, 0, 0, sw, sh, 0, 0, canvas.width, canvas.height);
    }

    return canvas.toDataURL('image/jpeg', 0.9);
  };

  const handleAnalyzeCustomRegion = () => {
    if (!customRegion) return;
    const dataUrl = extractCanvasBase64(customRegion);
    if (!dataUrl) return;
    onAnalyzeCrop(dataUrl, customRegion);
    setDrawMode(false);
  };

  const handleCaptureFrameClick = () => {
    const dataUrl = extractCanvasBase64();
    if (!dataUrl) return;
    onCaptureVideoFrame(dataUrl, videoTime);
  };

  const activeDraftBox = drawBox
    ? {
        ymin: Math.min(drawBox.startY, drawBox.currY),
        xmin: Math.min(drawBox.startX, drawBox.currX),
        ymax: Math.max(drawBox.startY, drawBox.currY),
        xmax: Math.max(drawBox.startX, drawBox.currX),
      }
    : null;

  return (
    <section className="flex flex-col border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded-lg overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0D1320]">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
            {mediaTitle}
          </span>
          {naturalSize && (
            <span className="hidden sm:inline font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap shrink-0">
              {naturalSize.w}×{naturalSize.h} px
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowAiMasks((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              showAiMasks
                ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700'
            }`}
          >
            {showAiMasks ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            Máscaras IA ({masks.length})
          </button>

          {showManualGxt5Toggle && (
            <button
              type="button"
              onClick={() => setShowGxt5Ref((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                showGxt5Ref
                  ? 'bg-blue-700 text-white border-blue-700 dark:bg-blue-600 dark:border-blue-600'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Mapa GXT5 (17)
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setDrawMode((v) => !v);
              setDrawBox(null);
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              drawMode
                ? 'bg-amber-600 text-white border-amber-600'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700'
            }`}
          >
            <SquareDashedMousePointer className="w-3.5 h-3.5" />
            {drawMode ? 'Modo recorte ativo' : 'Desenhar máscara'}
          </button>

          {mediaKind === 'video' && (
            <button
              type="button"
              disabled={isAnalyzing}
              onClick={handleCaptureFrameClick}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Camera className="w-3.5 h-3.5" />
              Analisar frame
            </button>
          )}

          {zoom !== 1 && (
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              title="Restaurar zoom"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              100%
            </button>
          )}
        </div>
      </div>

      {/* Main Optical Stage */}
      <div className="relative bg-[#0B101A] flex items-center justify-center min-h-[380px] lg:min-h-[540px] max-h-[70vh] overflow-auto p-3 sm:p-5">
        {mediaLoadError ? (
          <div className="text-center text-slate-300 max-w-sm py-12">
            <Scan className="w-8 h-8 mx-auto mb-3 text-slate-500" />
            <p className="text-sm font-medium">Não foi possível renderizar esta mídia.</p>
            <p className="text-xs text-slate-400 mt-1">Verifique o arquivo selecionado ou envie outra imagem ou vídeo compatível.</p>
          </div>
        ) : (
          <div
            className="relative inline-block max-w-full origin-center"
            style={zoom !== 1 ? { transform: `scale(${zoom})` } : undefined}
          >
            <div
              ref={stageRef}
              onPointerMove={handlePointerMove}
              onPointerLeave={() => setPointerCoord(null)}
              onPointerDown={handlePointerDown}
              onPointerUp={handlePointerUp}
              className={`relative select-none ${drawMode ? 'cursor-crosshair touch-none' : 'cursor-default'}`}
            >
              {mediaKind === 'image' ? (
                <img
                  ref={imgRef}
                  src={useFallbackImg && fallbackUrl ? fallbackUrl : mediaUrl}
                  alt={mediaTitle}
                  referrerPolicy="no-referrer"
                  decoding="async"
                  draggable={false}
                  onError={() => {
                    if (!useFallbackImg && fallbackUrl && fallbackUrl !== mediaUrl) {
                      setUseFallbackImg(true);
                    } else {
                      setMediaLoadError(true);
                    }
                  }}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
                  }}
                  className="block max-h-[62vh] w-auto max-w-full object-contain rounded-sm"
                />
              ) : !videoPlayerMounted && posterUrl ? (
                <div className="relative">
                  <img
                    ref={imgRef}
                    src={posterUrl}
                    alt={mediaTitle}
                    referrerPolicy="no-referrer"
                    decoding="async"
                    draggable={false}
                    onError={() => setMediaLoadError(true)}
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
                    }}
                    className="block max-h-[62vh] w-auto max-w-full object-contain rounded-sm"
                  />
                  {!drawMode && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setVideoPlayerMounted(true);
                      }}
                      className="absolute inset-x-0 bottom-4 mx-auto w-fit px-4 py-2 bg-slate-950/85 hover:bg-slate-900 text-white text-xs font-medium rounded-md border border-white/25 transition-colors cursor-pointer"
                    >
                      Reproduzir vídeo completo
                    </button>
                  )}
                </div>
              ) : (
                <video
                  ref={videoRef}
                  src={mediaUrl}
                  poster={posterUrl}
                  controls={!drawMode}
                  autoPlay={videoPlayerMounted}
                  playsInline
                  preload="metadata"
                  onError={() => setMediaLoadError(true)}
                  onLoadedMetadata={(e) => {
                    const v = e.currentTarget;
                    setNaturalSize({ w: v.videoWidth, h: v.videoHeight });
                    setVideoDuration(v.duration || 0);
                  }}
                  onTimeUpdate={(e) => setVideoTime(e.currentTarget.currentTime)}
                  className="block max-h-[62vh] w-auto max-w-full object-contain rounded-sm bg-black"
                />
              )}

              {/* SVG Object Mask Layer */}
              <svg
                viewBox="0 0 1000 1000"
                preserveAspectRatio="none"
                className="absolute inset-0 w-full h-full pointer-events-none"
                aria-label="Camada de máscaras de detecção"
              >
                {visibleMasks.map((mask) => {
                  const [ymin, xmin, ymax, xmax] = mask.box_2d;
                  const width = Math.max(8, xmax - xmin);
                  const height = Math.max(8, ymax - ymin);
                  const color =
                    mask.source === 'manual_gxt5' && mask.severity === 'info'
                      ? '#38BDF8'
                      : severityStrokeColor(mask.severity);
                  const isSelected = selectedMaskId === mask.id;
                  const strokeWidth = isSelected ? 4.5 : 2.5;
                  const cornerLen = Math.min(18, width * 0.25, height * 0.25);

                  return (
                    <g key={mask.id}>
                      <rect
                        x={xmin}
                        y={ymin}
                        width={width}
                        height={height}
                        fill={color}
                        fillOpacity={isSelected ? Math.min(0.45, opacity + 0.16) : opacity}
                        stroke={color}
                        strokeWidth={strokeWidth}
                        strokeDasharray={mask.source === 'manual_gxt5' ? '7 4' : undefined}
                      />
                      {/* Corner calibration brackets */}
                      <path
                        d={`M ${xmin} ${ymin + cornerLen} L ${xmin} ${ymin} L ${xmin + cornerLen} ${ymin}
                            M ${xmax - cornerLen} ${ymin} L ${xmax} ${ymin} L ${xmax} ${ymin + cornerLen}
                            M ${xmin} ${ymax - cornerLen} L ${xmin} ${ymax} L ${xmin + cornerLen} ${ymax}
                            M ${xmax - cornerLen} ${ymax} L ${xmax} ${ymax} L ${xmax} ${ymax - cornerLen}`}
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth={isSelected ? 3.5 : 2}
                        strokeOpacity={isSelected ? 0.95 : 0.7}
                      />
                    </g>
                  );
                })}

                {/* Live drag draft box */}
                {activeDraftBox && (
                  <rect
                    x={activeDraftBox.xmin}
                    y={activeDraftBox.ymin}
                    width={activeDraftBox.xmax - activeDraftBox.xmin}
                    height={activeDraftBox.ymax - activeDraftBox.ymin}
                    fill="#F59E0B"
                    fillOpacity={0.22}
                    stroke="#FBBF24"
                    strokeWidth={3}
                    strokeDasharray="6 4"
                  />
                )}

                {/* Locked custom crop box */}
                {customRegion && (
                  <rect
                    x={customRegion[1]}
                    y={customRegion[0]}
                    width={customRegion[3] - customRegion[1]}
                    height={customRegion[2] - customRegion[0]}
                    fill="#F59E0B"
                    fillOpacity={0.2}
                    stroke="#F59E0B"
                    strokeWidth={3.5}
                  />
                )}
              </svg>

              {/* Interactive Mask Hit Targets & Scrim Tags */}
              {!drawMode &&
                visibleMasks.map((mask) => {
                  const [ymin, xmin, ymax, xmax] = mask.box_2d;
                  const isSelected = selectedMaskId === mask.id;
                  const color =
                    mask.source === 'manual_gxt5' && mask.severity === 'info'
                      ? '#0284C7'
                      : severityStrokeColor(mask.severity);
                  const placeAbove = ymin > 55;

                  return (
                    <button
                      key={`hit-${mask.id}`}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectMask(isSelected ? null : mask.id);
                      }}
                      title={`${mask.id}: ${mask.label}`}
                      style={{
                        top: `${ymin / 10}%`,
                        left: `${xmin / 10}%`,
                        width: `${Math.max(1.8, (xmax - xmin) / 10)}%`,
                        height: `${Math.max(1.8, (ymax - ymin) / 10)}%`,
                      }}
                      className="absolute focus:outline-none focus-visible:ring-2 focus-visible:ring-white group"
                    >
                      <span
                        style={{ backgroundColor: color }}
                        className={`absolute left-0 ${
                          placeAbove ? 'bottom-full mb-0.5' : 'top-0'
                        } px-1.5 py-0.5 text-[10px] font-mono font-semibold text-white leading-none whitespace-nowrap rounded-xs transition-opacity ${
                          isSelected || masks.length <= 10 || mask.source === 'ia'
                            ? 'opacity-100'
                            : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {mask.id}
                        {isSelected ? ` · ${mask.label}` : ''}
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>
        )}

        {/* Analyzing overlay */}
        {isAnalyzing && (
          <div className="absolute inset-0 bg-slate-950/65 flex flex-col items-center justify-center gap-3 text-white pointer-events-none">
            <div className="w-8 h-8 border-2 border-white/30 border-t-amber-400 rounded-full animate-spin" />
            <p className="text-sm font-medium">Executando detecção de máscaras e diagnóstico...</p>
            <p className="text-xs text-slate-300 font-mono">Assinando certificado VUC SHA-256 + Ed25519</p>
          </div>
        )}
      </div>

      {/* Bottom Viewport Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D1320] text-xs">
        <div className="flex flex-wrap items-center gap-4 text-slate-600 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <span className="whitespace-nowrap">Opacidade</span>
            <input
              type="range"
              min={0.05}
              max={0.55}
              step={0.05}
              value={opacity}
              onChange={(e) => setOpacity(Number(e.target.value))}
              className="w-20 accent-slate-800 dark:accent-amber-500"
              aria-label="Opacidade das máscaras"
            />
            <span className="font-mono tabular-nums w-8">{Math.round(opacity * 100)}%</span>
          </div>

          <div className="hidden sm:flex items-center gap-2">
            <span className="whitespace-nowrap">Zoom</span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
              className="px-1.5 py-0.5 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-200 dark:hover:bg-slate-800 font-mono"
            >
              -
            </button>
            <span className="font-mono tabular-nums w-10 text-center">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
              className="px-1.5 py-0.5 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-200 dark:hover:bg-slate-800 font-mono"
            >
              +
            </button>
          </div>

          {mediaKind === 'video' && videoDuration > 0 && (
            <span className="font-mono tabular-nums text-[11px]">
              Frame {videoTime.toFixed(2)}s / {videoDuration.toFixed(2)}s
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          {customRegion ? (
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] text-amber-700 dark:text-amber-400 tabular-nums">
                Recorte [{customRegion.join(', ')}]
              </span>
              <button
                type="button"
                disabled={isAnalyzing}
                onClick={handleAnalyzeCustomRegion}
                className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-medium rounded-md transition-colors whitespace-nowrap disabled:opacity-50"
              >
                Analisar recorte
              </button>
              <button
                type="button"
                onClick={() => setCustomRegion(null)}
                className="p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                title="Limpar recorte"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              <Crosshair className="w-3.5 h-3.5" />
              {pointerCoord ? `x:${pointerCoord.x} y:${pointerCoord.y}` : '0..1000 norm'}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
