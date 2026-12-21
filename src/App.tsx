import React, { useEffect, useState } from 'react';
import { Moon, ScanSearch, Sun } from 'lucide-react';
import { AlarmLibrary } from './components/AlarmLibrary.tsx';
import { DiagnosisPanel } from './components/DiagnosisPanel.tsx';
import { HarnessVoicePanel } from './components/HarnessVoicePanel.tsx';
import { InspectionHistory } from './components/InspectionHistory.tsx';
import { MaskViewport } from './components/MaskViewport.tsx';
import { MediaCaptureModal } from './components/MediaCaptureModal.tsx';
import { SwitchMonitorPanel } from './components/SwitchMonitorPanel.tsx';
import { VucVerifier } from './components/VucVerifier.tsx';
import { GXT5_MANUAL_REFERENCE_MASKS, LIEBERT_FAMILIES } from './data/liebertCatalog.ts';
import type {
  InspectionRecord,
  PresetMediaId,
  PresetMediaItem,
  UpsDiagnosisResult,
  VucCertificate,
} from './types/ups.ts';
import { formatBytes, loadHistory, saveHistory } from './utils/helpers.ts';

type ActiveTab = 'detect' | 'alarms' | 'switches' | 'harness' | 'proofs';
type ProofsSubTab = 'history' | 'verify';

interface ActiveMedia {
  url: string;
  previewUrl?: string;
  posterUrl?: string;
  title: string;
  filename: string;
  mimeType: string;
  kind: 'image' | 'video';
  presetId?: PresetMediaId;
  dataBase64?: string;
  sha256?: string;
  bytes?: number;
  metadataNote?: string;
}

const FALLBACK_PRESETS: PresetMediaItem[] = [
  {
    id: 'delbras-plate',
    category: 'ups',
    title: 'Placa de Identificação — Delbras YDC9320H',
    shortLabel: 'Placa Delbras',
    description: 'Delbras YDC9320H · 20 kVA · 380V/220V · 60 Hz · Série 1805780.',
    url: '/assets/aistudio/IMG_20261220_162231_ed800844.jpg',
    previewUrl: '/assets/previews/delbras-plate-preview.jpg',
    filename: 'IMG_20261220_162231_ed800844.jpg',
    mimeType: 'image/jpeg',
    kind: 'image',
    bytes: 0,
    sha256: '',
    metadataNote: 'JPEG · Plaqueta física',
    defaultModelHint: 'Delbras YDC9320H 20 kVA (Série 1805780)',
  },
  {
    id: 'delbras-video',
    category: 'ups',
    title: 'GPA CD1 — Delbras YDC9320H + QDC 380V (Vídeo)',
    shortLabel: 'Delbras CD1 (Vídeo)',
    description: 'Vistoria narrada com LCD (NOA cod 3, 66,8 Hz, ±126/127 VDC, saída 0 VAC) e QDC 380V.',
    url: '/assets/aistudio/VID_20261220_163959_d1e233dc.mp4',
    posterUrl: '/assets/previews/delbras-video-poster.jpg',
    filename: 'VID_20261220_163959_d1e233dc.mp4',
    mimeType: 'video/mp4',
    kind: 'video',
    bytes: 0,
    sha256: '',
    metadataNote: 'MP4 · 720×480 · 76,3 s',
    defaultModelHint: 'Delbras YDC9320H 20 kVA (Entrada 380V / Saída 220V 60Hz)',
  },
  {
    id: 'vmping-switches',
    category: 'switch',
    title: 'vmPing — Perda nos Switches 10.131.101.16–25',
    shortLabel: 'vmPing Switches',
    description: '10 switches simultâneos com 89,5%–96,4% de perda e latência baixa (12–29 ms).',
    url: '/assets/aistudio/IMG-20261220-WA0061_a08fe8a8.jpg',
    filename: 'IMG-20261220-WA0061_a08fe8a8.jpg',
    mimeType: 'image/jpeg',
    kind: 'image',
    bytes: 0,
    sha256: '',
    metadataNote: 'JPEG · Captura vmPing',
    defaultModelHint: 'Switches CD1965 (10.131.101.16 a 10.131.101.25)',
  },
  {
    id: 'inventory-cd1965',
    category: 'switch',
    title: 'Inventário Telecom CD1965 — Mercearia Seca',
    shortLabel: 'Inventário CD1965',
    description: 'Mapeamento IP × Rua × Hostname (SWA-CD01-Rxx-xxx).',
    url: '/assets/aistudio/Screenshot_20261220-171705_d351463d.png',
    filename: 'Screenshot_20261220-171705_d351463d.png',
    mimeType: 'image/png',
    kind: 'image',
    bytes: 0,
    sha256: '',
    metadataNote: 'PNG · Lista de switches',
    defaultModelHint: 'Inventário SWA-CD01 (Mercearia Seca / Rua 72/73)',
  },
  {
    id: 'gxt5-manual',
    category: 'ups',
    title: 'Manual Liebert GXT5 (8–10 kVA)',
    shortLabel: 'Manual GXT5',
    description: 'Quick Installation Guide GXT5-8000/10KIRT5UXL com diagrama traseiro (#1 a #17).',
    url: '/assets/aistudio/IMG_20261220_155436_547fbb36.jpg',
    previewUrl: '/assets/previews/gxt5-manual-preview.jpg',
    filename: 'IMG_20261220_155436_547fbb36.jpg',
    mimeType: 'image/jpeg',
    kind: 'image',
    bytes: 0,
    sha256: '',
    metadataNote: 'JPEG · Guia rápido oficial',
    defaultModelHint: 'Liebert GXT5-8000/10KIRT5UXL',
  },
  {
    id: 'field-video',
    category: 'ups',
    title: 'Instalação Sala Elétrica (Vídeo Curto)',
    shortLabel: 'Sala Elétrica (Vídeo)',
    description: 'Gravação real em sala elétrica com gabinete UPS, bateria externa e aviso NR-10.',
    url: '/assets/aistudio/VID-20261220-WA0028_14d56f72.mp4',
    posterUrl: '/assets/previews/field-video-poster.jpg',
    filename: 'VID-20261220-WA0028_14d56f72.mp4',
    mimeType: 'video/mp4',
    kind: 'video',
    bytes: 0,
    sha256: '',
    metadataNote: 'MP4 · 576×1024 · 5,74 s',
    defaultModelHint: 'UPS em sala elétrica (verificar placa/display)',
  },
];

const NAV_ITEMS: ReadonlyArray<[ActiveTab, string]> = [
  ['detect', 'Detecção'],
  ['alarms', 'Alarmes'],
  ['switches', 'Switches'],
  ['harness', 'Harness'],
  ['proofs', 'Provas'],
];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('detect');
  const [proofsSubTab, setProofsSubTab] = useState<ProofsSubTab>('history');
  const [darkMode, setDarkMode] = useState(false);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [latestHarnessVuc, setLatestHarnessVuc] = useState<VucCertificate | null>(null);

  const [presets, setPresets] = useState<PresetMediaItem[]>(FALLBACK_PRESETS);
  const [activeMedia, setActiveMedia] = useState<ActiveMedia>({
    url: FALLBACK_PRESETS[0].url,
    previewUrl: FALLBACK_PRESETS[0].previewUrl,
    posterUrl: FALLBACK_PRESETS[0].posterUrl,
    title: FALLBACK_PRESETS[0].title,
    filename: FALLBACK_PRESETS[0].filename,
    mimeType: FALLBACK_PRESETS[0].mimeType,
    kind: FALLBACK_PRESETS[0].kind,
    presetId: FALLBACK_PRESETS[0].id,
    metadataNote: FALLBACK_PRESETS[0].metadataNote,
  });

  const [modelHint, setModelHint] = useState(FALLBACK_PRESETS[0].defaultModelHint);
  const [symptomsInput, setSymptomsInput] = useState('');
  const [diagnosis, setDiagnosis] = useState<UpsDiagnosisResult | null>(null);
  const [selectedMaskId, setSelectedMaskId] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [history, setHistory] = useState<InspectionRecord[]>(() => loadHistory());
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  useEffect(() => {
    fetch('/api/media/presets')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.presets) && data.presets.length > 0) {
          const list = data.presets as PresetMediaItem[];
          setPresets(list);
          setActiveMedia((prev) => {
            const match = list.find((p) => p.id === prev.presetId);
            if (!match) return prev;
            return {
              ...prev,
              previewUrl: match.previewUrl ?? prev.previewUrl,
              posterUrl: match.posterUrl ?? prev.posterUrl,
              sha256: match.sha256,
              bytes: match.bytes,
              metadataNote: match.metadataNote,
            };
          });
        }
      })
      .catch(() => {
        // Keep fallback metadata list silently
      });
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3500);
  };

  const pushHistory = (
    res: UpsDiagnosisResult,
    title: string,
    mediaUrl?: string,
    cropRegion?: [number, number, number, number],
  ) => {
    const rec: InspectionRecord = {
      id: res.analysisId,
      createdAt: res.analyzedAt,
      title,
      mediaUrl,
      mediaKind: res.mediaKind,
      cropRegion,
      diagnosis: res,
    };
    setHistory((prev) => {
      const next = [rec, ...prev.filter((i) => i.id !== rec.id)].slice(0, 40);
      saveHistory(next);
      return next;
    });
  };

  const selectPreset = (preset: PresetMediaItem) => {
    const fb = FALLBACK_PRESETS.find((f) => f.id === preset.id);
    setActiveMedia({
      url: preset.url,
      previewUrl: preset.previewUrl ?? fb?.previewUrl,
      posterUrl: preset.posterUrl ?? fb?.posterUrl,
      title: preset.title,
      filename: preset.filename,
      mimeType: preset.mimeType,
      kind: preset.kind,
      presetId: preset.id,
      sha256: preset.sha256,
      bytes: preset.bytes,
      metadataNote: preset.metadataNote,
    });
    setDiagnosis(null);
    setSelectedMaskId(null);
    setErrorMessage(null);
    setModelHint(preset.defaultModelHint);
  };

  const openPresetById = (id: PresetMediaId) => {
    const found = presets.find((p) => p.id === id);
    if (!found) return;
    selectPreset(found);
    setActiveTab('detect');
  };

  const runAnalysis = async (opts?: {
    overrideBase64?: string;
    overrideMime?: string;
    overrideKind?: 'image' | 'video';
    overrideTitle?: string;
    isCrop?: boolean;
    cropRegion?: [number, number, number, number];
  }) => {
    setIsAnalyzing(true);
    setErrorMessage(null);
    setSelectedMaskId(null);
    try {
      const body = opts?.overrideBase64
        ? {
            dataBase64: opts.overrideBase64,
            mimeType: opts.overrideMime ?? 'image/jpeg',
            filename: opts.overrideTitle ?? activeMedia.filename,
            modelHint: modelHint.trim() || undefined,
            symptoms: symptomsInput.trim() || undefined,
            isCrop: Boolean(opts.isCrop),
          }
        : activeMedia.dataBase64
          ? {
              dataBase64: activeMedia.dataBase64,
              mimeType: activeMedia.mimeType,
              filename: activeMedia.filename,
              modelHint: modelHint.trim() || undefined,
              symptoms: symptomsInput.trim() || undefined,
            }
          : {
              presetId: activeMedia.presetId,
              modelHint: modelHint.trim() || undefined,
              symptoms: symptomsInput.trim() || undefined,
            };

      const resp = await fetch('/api/analyze-ups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Falha ao executar análise no servidor.');
      }

      const result = data as UpsDiagnosisResult;
      setDiagnosis(result);
      const label = opts?.isCrop ? `Recorte · ${activeMedia.title}` : activeMedia.title;
      pushHistory(result, label, activeMedia.url, opts?.cropRegion);
      showToast(`Análise concluída · VUC ${result.vuc.vuc_id}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro inesperado ao analisar mídia.';
      setErrorMessage(msg);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleCustomMediaSelected = (payload: {
    url: string;
    dataBase64: string;
    mimeType: string;
    kind: 'image' | 'video';
    filename: string;
  }) => {
    setActiveMedia({
      url: payload.url,
      title: payload.filename,
      filename: payload.filename,
      mimeType: payload.mimeType,
      kind: payload.kind,
      dataBase64: payload.dataBase64,
      metadataNote: `${payload.mimeType} · Envio local`,
    });
    setDiagnosis(null);
    setSelectedMaskId(null);
    setErrorMessage(null);
    setActiveTab('detect');
  };

  const isGxt5Manual = activeMedia.presetId === 'gxt5-manual';

  const openVucVerification = () => {
    setProofsSubTab('verify');
    setActiveTab('proofs');
  };

  const activeContextSummary = diagnosis
    ? `Equipamento: ${diagnosis.detectedVendor ? `${diagnosis.detectedVendor} ` : ''}${diagnosis.detectedModel} (${diagnosis.detectedFamily}) | Alarme: ${diagnosis.activeAlarmCode} — ${diagnosis.activeAlarmTitle} | Severidade: ${diagnosis.severity} | Causa raiz: ${diagnosis.rootCause}`
    : `Mídia selecionada: ${activeMedia.title} | Modelo sugerido: ${modelHint}${symptomsInput.trim() ? ` | Sintomas: ${symptomsInput.trim()}` : ''}`;

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6F9] dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      {/* Top Bar Contract: strictly 1 row, 3 zones, gap-8 */}
      <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8 bg-white dark:bg-[#0E1420] border-b border-slate-200 dark:border-slate-800">
        {/* Zone 1: Single text wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('detect')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
        >
          Liebert Vision
        </button>

        {/* Zone 2: 5 clean single-line text nav links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
          {NAV_ITEMS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === id
                  ? 'border-slate-900 dark:border-amber-400 text-slate-900 dark:text-slate-100'
                  : 'border-transparent hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setUploadModalOpen(true)}
            className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Nova análise
          </button>
        </div>
      </header>

      {/* Mobile navigation strip */}
      <nav className="flex md:hidden items-center justify-around border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1420] px-1 overflow-x-auto">
        {NAV_ITEMS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`py-2.5 px-2 text-xs font-medium border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === id
                ? 'border-slate-900 dark:border-amber-400 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-500 dark:text-slate-400'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {activeTab === 'detect' && (
          <>
            {/* Workspace title & media preset selector */}
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
                  Detecção de máscaras — Nobreaks e Switches
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                  Identificação visual, leitura de LCD/placas e correlação de falhas em nobreaks Vertiv/Liebert, Delbras, APC, Eaton, Huawei, NHS/SMS, quadros QDC e switches de rede.
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <label htmlFor="preset-select" className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  Mídia
                </label>
                <select
                  id="preset-select"
                  value={activeMedia.presetId ?? ''}
                  onChange={(e) => {
                    const found = presets.find((p) => p.id === e.target.value);
                    if (found) selectPreset(found);
                  }}
                  className="text-xs font-medium bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 rounded-md px-3 py-2 text-slate-800 dark:text-slate-100 max-w-[260px]"
                >
                  {!activeMedia.presetId && (
                    <option value="">Arquivo local: {activeMedia.filename}</option>
                  )}
                  <optgroup label="Nobreaks e Quadros Elétricos">
                    {presets
                      .filter((p) => p.category === 'ups')
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.shortLabel}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label="Switches e Monitoramento de Rede">
                    {presets
                      .filter((p) => p.category === 'switch')
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.shortLabel}
                        </option>
                      ))}
                  </optgroup>
                </select>

                <button
                  type="button"
                  onClick={() => setDarkMode((v) => !v)}
                  className="p-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  title={darkMode ? 'Alternar para modo claro' : 'Alternar para modo escuro'}
                  aria-label="Alternar tema claro e escuro"
                >
                  {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Context & Action Bar */}
            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded-lg p-4 grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-4">
                <label htmlFor="model-hint" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Equipamento / Fabricante / Rede
                </label>
                <input
                  id="model-hint"
                  type="text"
                  list="equipment-model-list"
                  value={modelHint}
                  onChange={(e) => setModelHint(e.target.value)}
                  placeholder="Ex.: Delbras YDC9320H, Liebert GXT5, Switch Cisco..."
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <datalist id="equipment-model-list">
                  {LIEBERT_FAMILIES.map((f) => (
                    <option key={f.id} value={`${f.vendor} — ${f.name}`} />
                  ))}
                  <option value="Delbras YDC9320H 20 kVA" />
                  <option value="Switches CD1965 (10.131.101.16 a 10.131.101.25)" />
                </datalist>
              </div>

              <div className="lg:col-span-5">
                <label htmlFor="symptoms-note" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Sintomas observados (opcional)
                </label>
                <input
                  id="symptoms-note"
                  type="text"
                  value={symptomsInput}
                  onChange={(e) => setSymptomsInput(e.target.value)}
                  placeholder="Ex.: NOA cod 3, 66.8 Hz, saída 0V, perda 90% no vmPing..."
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="lg:col-span-3 flex items-center gap-2">
                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => void runAnalysis()}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white rounded-md transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <ScanSearch className="w-4 h-4 shrink-0" />
                  {isAnalyzing ? 'Analisando...' : 'Analisar mídia com IA'}
                </button>
              </div>
            </div>

            {/* Primary Asymmetric Split: Optical Viewport + Diagnosis Panel */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 xl:col-span-8 space-y-3">
                <MaskViewport
                  mediaUrl={activeMedia.kind === 'image' ? (activeMedia.previewUrl ?? activeMedia.url) : activeMedia.url}
                  fallbackUrl={activeMedia.url}
                  posterUrl={activeMedia.posterUrl}
                  mediaKind={activeMedia.kind}
                  mediaTitle={activeMedia.title}
                  masks={diagnosis?.masks ?? []}
                  manualGxt5Masks={GXT5_MANUAL_REFERENCE_MASKS}
                  showManualGxt5Toggle={isGxt5Manual}
                  selectedMaskId={selectedMaskId}
                  onSelectMask={setSelectedMaskId}
                  onAnalyzeCrop={(cropBase64, cropRegion) =>
                    void runAnalysis({
                      overrideBase64: cropBase64,
                      overrideMime: 'image/jpeg',
                      overrideKind: 'image',
                      overrideTitle: `recorte-${activeMedia.filename}`,
                      isCrop: true,
                      cropRegion,
                    })
                  }
                  onCaptureVideoFrame={(frameBase64, ts) =>
                    void runAnalysis({
                      overrideBase64: frameBase64,
                      overrideMime: 'image/jpeg',
                      overrideKind: 'image',
                      overrideTitle: `frame-${ts.toFixed(2)}s-${activeMedia.filename}.jpg`,
                    })
                  }
                  isAnalyzing={isAnalyzing}
                />

                {/* Unboxed real media provenance metadata */}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 px-1">
                  <span>{activeMedia.filename}</span>
                  {activeMedia.metadataNote && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{activeMedia.metadataNote}</span>
                    </>
                  )}
                  {activeMedia.bytes ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{formatBytes(activeMedia.bytes)}</span>
                    </>
                  ) : null}
                  {activeMedia.sha256 ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        SHA-256: {activeMedia.sha256.slice(0, 14)}…
                      </span>
                    </>
                  ) : null}
                </div>
              </div>

              <div className="lg:col-span-5 xl:col-span-4">
                <DiagnosisPanel
                  diagnosis={diagnosis}
                  referenceMasks={isGxt5Manual ? GXT5_MANUAL_REFERENCE_MASKS : []}
                  selectedMaskId={selectedMaskId}
                  onSelectMask={setSelectedMaskId}
                  onOpenVucTab={openVucVerification}
                  isAnalyzing={isAnalyzing}
                  errorMessage={errorMessage}
                />
              </div>
            </div>
          </>
        )}

        {activeTab === 'alarms' && (
          <AlarmLibrary
            onAiDiagnosed={(result) => {
              setDiagnosis(result);
              pushHistory(result, result.sourceMediaName);
              showToast(`Diagnóstico salvo · VUC ${result.vuc.vuc_id}`);
            }}
          />
        )}

        {activeTab === 'switches' && (
          <SwitchMonitorPanel
            onOpenPreset={openPresetById}
            onRunAiDiagnosis={(result) => {
              setDiagnosis(result);
              pushHistory(result, 'Correlação Switches CD1965');
              showToast(`Plano de rede salvo · VUC ${result.vuc.vuc_id}`);
            }}
          />
        )}

        {activeTab === 'harness' && (
          <HarnessVoicePanel
            activeContextSummary={activeContextSummary}
            onVucIssued={(vuc) => {
              setLatestHarnessVuc(vuc);
              showToast(`Harness VUC ${vuc.vuc_id}`);
            }}
            onOpenVerify={openVucVerification}
          />
        )}

        {activeTab === 'proofs' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Seções de histórico e verificação VUC"
                className="inline-flex items-center p-1 bg-slate-200/80 dark:bg-slate-800 rounded-md"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={proofsSubTab === 'history'}
                  onClick={() => setProofsSubTab('history')}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                    proofsSubTab === 'history'
                      ? 'bg-white dark:bg-[#0E1420] text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Histórico ({history.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={proofsSubTab === 'verify'}
                  onClick={() => setProofsSubTab('verify')}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                    proofsSubTab === 'verify'
                      ? 'bg-white dark:bg-[#0E1420] text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Verificação VUC
                </button>
              </div>
            </div>

            {proofsSubTab === 'history' ? (
              <InspectionHistory
                records={history}
                onOpenRecord={(rec) => {
                  setDiagnosis(rec.diagnosis);
                  if (rec.mediaUrl && rec.mediaKind !== 'text') {
                    const matched = presets.find((p) => p.url === rec.mediaUrl);
                    setActiveMedia({
                      url: rec.mediaUrl,
                      title: rec.title,
                      filename: rec.diagnosis.sourceMediaName,
                      mimeType: rec.mediaKind === 'video' ? 'video/mp4' : 'image/jpeg',
                      kind: rec.mediaKind,
                      presetId: matched?.id,
                    });
                  }
                  setActiveTab('detect');
                }}
                onDeleteRecord={(id) => {
                  setHistory((prev) => {
                    const next = prev.filter((item) => item.id !== id);
                    saveHistory(next);
                    return next;
                  });
                }}
                onClearAll={() => {
                  setHistory([]);
                  saveHistory([]);
                  showToast('Histórico local removido.');
                }}
              />
            ) : (
              <VucVerifier
                latestFromClient={
                  latestHarnessVuc ?? diagnosis?.vuc ?? history[0]?.diagnosis.vuc ?? null
                }
              />
            )}
          </div>
        )}
      </main>

      <footer className="mt-8 border-t border-slate-200 dark:border-slate-800 py-4 px-4 sm:px-6 lg:px-8 text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>Liebert Vision · Diagnóstico assistido para nobreaks multi-fabricante e switches de rede</span>
          <span>Conformidade NR-10 obrigatória em intervenções elétricas</span>
        </div>
      </footer>

      <MediaCaptureModal
        open={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        onSelectMedia={handleCustomMediaSelected}
      />

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium rounded-md shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
