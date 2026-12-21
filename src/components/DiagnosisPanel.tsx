import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import type { DetectedMask, UpsDiagnosisResult } from '../types/ups.ts';
import {
  formatDateTimeBr,
  severityGlyph,
  severityLabel,
  severityTextClass,
  speakPtBr,
  stopSpeaking,
} from '../utils/helpers.ts';

interface DiagnosisPanelProps {
  diagnosis: UpsDiagnosisResult | null;
  referenceMasks: DetectedMask[];
  selectedMaskId: string | null;
  onSelectMask: (id: string | null) => void;
  onOpenVucTab: () => void;
  isAnalyzing: boolean;
  errorMessage: string | null;
}

export function DiagnosisPanel({
  diagnosis,
  referenceMasks,
  selectedMaskId,
  onSelectMask,
  onOpenVucTab,
  isAnalyzing,
  errorMessage,
}: DiagnosisPanelProps) {
  const [speaking, setSpeaking] = useState(false);

  const handleToggleSpeech = () => {
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    if (!diagnosis) return;
    const text =
      diagnosis.ttsSummary ||
      `${diagnosis.activeAlarmTitle}. Causa provável: ${diagnosis.rootCause}.`;
    const started = speakPtBr(text, () => setSpeaking(false));
    setSpeaking(started);
  };

  if (isAnalyzing) {
    return (
      <aside className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded-lg p-6 space-y-4">
        <div className="h-5 w-2/3 bg-slate-200 dark:bg-slate-800 rounded" />
        <div className="h-4 w-full bg-slate-100 dark:bg-slate-800/70 rounded" />
        <div className="h-4 w-5/6 bg-slate-100 dark:bg-slate-800/70 rounded" />
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="h-3.5 w-1/2 bg-slate-200 dark:bg-slate-800 rounded" />
          <div className="h-3.5 w-full bg-slate-100 dark:bg-slate-800/70 rounded" />
          <div className="h-3.5 w-4/5 bg-slate-100 dark:bg-slate-800/70 rounded" />
        </div>
      </aside>
    );
  }

  const allSelectableMasks = [
    ...(diagnosis?.masks ?? []),
    ...referenceMasks,
  ];
  const activeMask = allSelectableMasks.find((m) => m.id === selectedMaskId) ?? null;

  return (
    <aside className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded-lg flex flex-col max-h-[820px] overflow-y-auto">
      {errorMessage && (
        <div className="m-4 p-3.5 border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 rounded-md text-xs text-red-800 dark:text-red-300 space-y-1">
          <p className="font-semibold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Falha na execução da análise
          </p>
          <p className="leading-relaxed">{errorMessage}</p>
        </div>
      )}

      {/* Selected mask detail focus */}
      {activeMask && (
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1320]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Máscara {activeMask.id} · {activeMask.source === 'ia' ? 'Detecção IA' : 'Referência Manual GXT5'}
                {activeMask.alarmCode ? ` · ${activeMask.alarmCode}` : ''}
              </p>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {activeMask.label}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onSelectMask(null)}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 whitespace-nowrap"
            >
              Fechar
            </button>
          </div>
          <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed mt-2">
            {activeMask.context}
          </p>
          {activeMask.recommendation && (
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5">
              <strong className="font-medium text-slate-800 dark:text-slate-200">Ação:</strong>{' '}
              {activeMask.recommendation}
            </p>
          )}
          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-500 mt-2 tabular-nums">
            Coordenadas [ymin, xmin, ymax, xmax]: [{activeMask.box_2d.join(', ')}]
            {typeof activeMask.confidence === 'number'
              ? ` · Confiança: ${(activeMask.confidence * 100).toFixed(0)}%`
              : ''}
          </p>
        </div>
      )}

      {!diagnosis ? (
        <div className="p-6 space-y-5">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Aguardando análise de mídia
            </p>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mt-1 text-balance">
              Pronto para inspecionar o equipamento
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed mt-2">
              Clique em <strong className="text-slate-800 dark:text-slate-200">Analisar mídia com IA</strong> na barra abaixo para
              detectar máscaras de objeto, ler o contexto elétrico e identificar possíveis alarmes, causa e correção.
            </p>
          </div>

          {referenceMasks.length > 0 && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                Referência documentada do painel traseiro GXT5 (17 pontos)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                Transcrito diretamente do Quick Installation Guide anexado (GXT5-8000/10KIRT5UXL). Clique em um ponto para destacar no diagrama.
              </p>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[340px] overflow-y-auto pr-1">
                {referenceMasks.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectMask(selectedMaskId === m.id ? null : m.id)}
                    className={`w-full text-left py-2 px-2 rounded transition-colors flex items-baseline justify-between gap-2 ${
                      selectedMaskId === m.id
                        ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-900 dark:text-blue-200'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <span className="text-xs truncate">
                      <span className="font-mono text-slate-500 dark:text-slate-400 mr-2">{m.id}</span>
                      {m.label}
                    </span>
                    <span className={`text-[11px] font-medium shrink-0 ${severityTextClass(m.severity)}`}>
                      {severityGlyph(m.severity)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {/* Header summary */}
          <div className="p-5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className={`font-semibold ${severityTextClass(diagnosis.severity)}`}>
                {severityGlyph(diagnosis.severity)} {severityLabel(diagnosis.severity)}
              </span>
              <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                {formatDateTimeBr(diagnosis.analyzedAt)}
              </span>
            </div>

            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {diagnosis.detectedVendor && diagnosis.detectedVendor !== 'Não identificado'
                  ? `${diagnosis.detectedVendor} · `
                  : ''}
                {diagnosis.detectedFamily} · {diagnosis.detectedModel}
                {diagnosis.serialNumber ? ` · S/N ${diagnosis.serialNumber}` : ''}
              </p>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mt-0.5 leading-snug">
                {diagnosis.activeAlarmCode} — {diagnosis.activeAlarmTitle}
              </h2>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {diagnosis.environmentContext}
            </p>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleToggleSpeech}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                {speaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                {speaking ? 'Parar leitura' : 'Ouvir resumo (TTS)'}
              </button>
              <button
                type="button"
                onClick={onOpenVucTab}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap font-mono"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                {diagnosis.vuc.vuc_id}
              </button>
            </div>
          </div>

          {/* Root cause & corrective steps */}
          <div className="p-5 space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1">
                Causa provável
              </h3>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {diagnosis.rootCause}
              </p>
            </div>

            {diagnosis.immediateChecks.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
                  Verificações imediatas
                </h3>
                <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {diagnosis.immediateChecks.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 text-slate-400 shrink-0" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {diagnosis.correctiveSteps.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1.5 flex items-center gap-1.5">
                  <Wrench className="w-3.5 h-3.5 text-slate-500" />
                  Correção passo a passo
                </h3>
                <ol className="space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {diagnosis.correctiveSteps.map((step, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5 w-4 shrink-0 tabular-nums">
                        {idx + 1}.
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>

          {/* Observations */}
          <div className="p-5 space-y-3">
            {diagnosis.visualObservations.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1">
                  Observações visuais
                </h3>
                <ul className="list-disc pl-4 space-y-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {diagnosis.visualObservations.map((obs, i) => (
                    <li key={i}>{obs}</li>
                  ))}
                </ul>
              </div>
            )}

            {diagnosis.audioObservations.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1">
                  Observações de áudio
                </h3>
                <ul className="list-disc pl-4 space-y-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {diagnosis.audioObservations.map((obs, i) => (
                    <li key={i}>{obs}</li>
                  ))}
                </ul>
              </div>
            )}

            {diagnosis.safetyPrecautions.length > 0 && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80">
                <h3 className="text-xs font-semibold text-amber-700 dark:text-amber-400 mb-1 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  Segurança elétrica (NR-10)
                </h3>
                <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {diagnosis.safetyPrecautions.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
            )}

            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed pt-2 border-t border-slate-100 dark:border-slate-800/80">
              <strong className="font-medium text-slate-700 dark:text-slate-300">Limite de medição:</strong>{' '}
              {diagnosis.measurementLimits}
            </p>
          </div>

          {/* Detected masks list */}
          {diagnosis.masks.length > 0 && (
            <div className="p-5">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                Regiões detectadas ({diagnosis.masks.length})
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {diagnosis.masks.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectMask(selectedMaskId === m.id ? null : m.id)}
                    className={`w-full text-left py-2 px-2 rounded transition-colors ${
                      selectedMaskId === m.id
                        ? 'bg-amber-50 dark:bg-amber-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                        <span className="font-mono text-slate-500 dark:text-slate-400 mr-2">{m.id}</span>
                        {m.label}
                      </span>
                      <span className={`text-[11px] font-medium shrink-0 ${severityTextClass(m.severity)}`}>
                        {severityGlyph(m.severity)} {severityLabel(m.severity)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {m.context}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
