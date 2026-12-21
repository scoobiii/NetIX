import React, { useEffect, useRef, useState } from 'react';
import { Camera, Upload, X } from 'lucide-react';

interface MediaCaptureModalProps {
  open: boolean;
  onClose: () => void;
  onSelectMedia: (payload: {
    url: string;
    dataBase64: string;
    mimeType: string;
    kind: 'image' | 'video';
    filename: string;
  }) => void;
}

export function MediaCaptureModal({ open, onClose, onSelectMedia }: MediaCaptureModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
      setCameraError(null);
      setFileError(null);
    }
    return () => stopCamera();
  }, [open]);

  if (!open) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileError(null);

    const maxBytes = 10 * 1024 * 1024;
    if (file.size > maxBytes) {
      setFileError('Arquivo maior que 10 MB. Envie uma foto ou vídeo mais curto.');
      return;
    }

    const isImg = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);
    const isVid = ['video/mp4', 'video/webm'].includes(file.type);
    if (!isImg && !isVid) {
      setFileError('Formato não suportado. Envie JPEG, PNG, WebP, MP4 ou WebM.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      onSelectMedia({
        url: dataUrl,
        dataBase64: dataUrl,
        mimeType: file.type,
        kind: isVid ? 'video' : 'image',
        filename: file.name,
      });
      onClose();
    };
    reader.readAsDataURL(file);
  };

  const handleStartCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Câmera não disponível neste navegador.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);
    } catch {
      setCameraError('Permissão de câmera negada ou dispositivo indisponível.');
    }
  };

  const handleCapturePhoto = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth <= 0) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    stopCamera();
    onSelectMedia({
      url: dataUrl,
      dataBase64: dataUrl,
      mimeType: 'image/jpeg',
      kind: 'image',
      filename: `camera-ups-${Date.now()}.jpg`,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Adicionar mídia para análise"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Nova mídia de inspeção
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
            aria-label="Fechar janela"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {!cameraActive ? (
            <>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-8 px-4 border border-dashed border-slate-300 dark:border-slate-700 rounded-md hover:border-slate-500 dark:hover:border-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors flex flex-col items-center gap-2 text-center"
              >
                <Upload className="w-6 h-6 text-slate-500" />
                <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Enviar foto ou vídeo do nobreak
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  JPEG, PNG, WebP, MP4 ou WebM · Máximo 10 MB
                </span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                onChange={handleFileChange}
                className="hidden"
              />
              {fileError && <p className="text-xs text-red-700 dark:text-red-400">{fileError}</p>}

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Ou fotografe diretamente o painel LCD / etiqueta
                </span>
                <button
                  type="button"
                  onClick={() => void handleStartCamera()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Abrir câmera
                </button>
              </div>
              {cameraError && <p className="text-xs text-red-700 dark:text-red-400">{cameraError}</p>}
            </>
          ) : (
            <div className="space-y-3">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full rounded-md bg-black max-h-[360px] object-cover"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={stopCamera}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-300"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleCapturePhoto}
                  className="px-4 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md"
                >
                  Capturar foto
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
