import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Network,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CD1965_SWITCH_SNAPSHOT } from '../data/liebertCatalog.ts';
import type { SwitchMonitorEntry, UpsDiagnosisResult } from '../types/ups.ts';
import { speakPtBr, stopSpeaking } from '../utils/helpers.ts';

interface SwitchMonitorPanelProps {
  onRunAiDiagnosis: (result: UpsDiagnosisResult) => void;
  onOpenPreset: (presetId: 'vmping-switches' | 'inventory-cd1965') => void;
}

function parseCustomPingInput(raw: string): SwitchMonitorEntry[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const parsed: SwitchMonitorEntry[] = [];

  for (const line of lines) {
    // Accepts "IP;Sent;Received;Lost;LatencyMs;Hostname;Location" or comma-separated or vmPing snippets
    const ipMatch = line.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/);
    if (!ipMatch) continue;
    const ip = ipMatch[1];

    const sentMatch = line.match(/Sent[:=\s]+(\d+)/i);
    const recvMatch = line.match(/Received[:=\s]+(\d+)/i);
    const lostMatch = line.match(/Lost[:=\s]+(\d+)/i);
    const msMatch = line.match(/(\d+)\s*ms/i);

    if (sentMatch && recvMatch) {
      const sent = Number(sentMatch[1]);
      const received = Number(recvMatch[1]);
      const lost = lostMatch ? Number(lostMatch[1]) : Math.max(0, sent - received);
      parsed.push({
        ip,
        hostname: 'Importado',
        location: 'Verificar inventário',
        sent,
        received,
        lost,
        latencyMs: msMatch ? Number(msMatch[1]) : 0,
        timestamp: 'Importado',
        inInventory: true,
      });
      continue;
    }

    const parts = line.split(/[;,|\t]+/).map((p) => p.trim());
    if (parts.length >= 4 && !Number.isNaN(Number(parts[1]))) {
      const sent = Number(parts[1]) || 0;
      const received = Number(parts[2]) || 0;
      const lost = Number(parts[3]) || Math.max(0, sent - received);
      const latencyMs = Number(parts[4]) || 0;
      parsed.push({
        ip,
        hostname: parts[5] || 'Importado',
        location: parts[6] || 'Verificar inventário',
        sent,
        received,
        lost,
        latencyMs,
        timestamp: 'Importado',
        inInventory: Boolean(parts[5]),
      });
    }
  }
  return parsed;
}

export function SwitchMonitorPanel({ onRunAiDiagnosis, onOpenPreset }: SwitchMonitorPanelProps) {
  const [entries, setEntries] = useState<SwitchMonitorEntry[]>(CD1965_SWITCH_SNAPSHOT);
  const [rawPaste, setRawPaste] = useState('');
  const [isCustomData, setIsCustomData] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<UpsDiagnosisResult | null>(null);

  const metrics = useMemo(() => {
    const total = entries.length;
    if (total === 0) {
      return { total: 0, avgLossPct: 0, maxLossPct: 0, minLatency: 0, maxLatency: 0, missingInv: 0, syncPattern: false };
    }
    const losses = entries.map((e) => (e.sent > 0 ? (e.lost / e.sent) * 100 : 0));
    const avgLossPct = losses.reduce((a, b) => a + b, 0) / total;
    const maxLossPct = Math.max(...losses);
    const lats = entries.map((e) => e.latencyMs).filter((l) => l > 0);
    const minLatency = lats.length ? Math.min(...lats) : 0;
    const maxLatency = lats.length ? Math.max(...lats) : 0;
    const missingInv = entries.filter((e) => !e.inInventory).length;
    const highLossCount = losses.filter((l) => l >= 50).length;
    const syncPattern = total >= 3 && highLossCount >= Math.ceil(total * 0.7) && maxLatency > 0 && maxLatency <= 50;
    return { total, avgLossPct, maxLossPct, minLatency, maxLatency, missingInv, syncPattern };
  }, [entries]);

  const handleImport = () => {
    const parsed = parseCustomPingInput(rawPaste);
    if (parsed.length === 0) return;
    setEntries(parsed);
    setIsCustomData(true);
    setAiResult(null);
  };

  const handleResetCd1965 = () => {
    setEntries(CD1965_SWITCH_SNAPSHOT);
    setIsCustomData(false);
    setRawPaste('');
    setAiResult(null);
  };

  const summarySpeech = metrics.syncPattern
    ? `Análise de ${metrics.total} switches concluída. Perda média de ${metrics.avgLossPct.toFixed(1)} por cento, porém com latência baixa entre ${metrics.minLatency} e ${metrics.maxLatency} milissegundos. Esse padrão sincronizado aponta falha comum a montante no uplink, fibra, loop de camada dois ou energia do agregador. ${metrics.missingInv > 0 ? `Há ${metrics.missingInv} endereço ativo fora do inventário.` : ''}`
    : `Análise de ${metrics.total} switches com perda média de ${metrics.avgLossPct.toFixed(1)} por cento.`;

  const handleSpeak = () => {
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    const ok = speakPtBr(summarySpeech, () => setSpeaking(false));
    setSpeaking(ok);
  };

  const handleDiagnoseWithAi = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const symptomsText = entries
        .map((e) => {
          const loss = e.sent > 0 ? ((e.lost / e.sent) * 100).toFixed(1) : '0.0';
          return `${e.ip} (${e.hostname}, ${e.location}): Sent=${e.sent} Received=${e.received} Lost=${e.lost} (${loss}%) latência=${e.latencyMs}ms${e.inInventory ? '' : ' [AUSENTE NO INVENTÁRIO]'}`;
        })
        .join('\n');

      const resp = await fetch('/api/diagnose-alarm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          family: 'Switches de Rede / Agregação / Correlação UPS',
          alarmCode: `LOSS ${metrics.avgLossPct.toFixed(1)}% (${metrics.total} switches)`,
          symptoms: symptomsText,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Erro ao gerar diagnóstico de rede.');
      const res = data as UpsDiagnosisResult;
      setAiResult(res);
      onRunAiDiagnosis(res);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Falha ao consultar servidor.');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100 tracking-tight text-balance">
            Correlação de switches e perda de pacotes
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {isCustomData
              ? 'Dados importados manualmente pelo técnico.'
              : 'Snapshot real transcrito do vmPing (18:33:34–18:33:36) cruzado com o inventário Telecom CD1965 (Mercearia Seca).'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenPreset('vmping-switches')}
            className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            Ver máscara vmPing
          </button>
          <button
            type="button"
            onClick={() => onOpenPreset('inventory-cd1965')}
            className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            Ver inventário CD1965
          </button>
          <button
            type="button"
            onClick={handleSpeak}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {speaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            {speaking ? 'Parar' : 'Ouvir síntese'}
          </button>
        </div>
      </div>

      {/* Measured KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-4">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Switches monitorados</p>
          <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {metrics.total}
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Perda média / máxima</p>
          <p className="font-mono text-2xl font-semibold tabular-nums text-red-700 dark:text-red-400 mt-1">
            {metrics.avgLossPct.toFixed(1)}%
            <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-2">
              máx {metrics.maxLossPct.toFixed(1)}%
            </span>
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Latência das respostas</p>
          <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {metrics.minLatency}–{metrics.maxLatency}
            <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-1">ms</span>
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Fora do inventário</p>
          <p className="font-mono text-2xl font-semibold tabular-nums text-amber-700 dark:text-amber-400 mt-1">
            {metrics.missingInv}
          </p>
        </div>
      </div>

      {/* Forensic Pattern Readout */}
      {metrics.syncPattern && (
        <div className="p-4 border border-amber-300 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/30 rounded-lg flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs sm:text-sm text-slate-800 dark:text-slate-200">
            <p className="font-semibold">
              Padrão detectado: perda sincronizada a montante (uplink / agregador / loop L2)
            </p>
            <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
              Todos os equipamentos perdem cerca de <strong>90% a 96%</strong> dos pacotes ao mesmo tempo, mas os pacotes que
              retornam chegam em <strong>{metrics.minLatency}–{metrics.maxLatency} ms</strong>. Isso aponta para um ponto
              comum de falha antes dos switches de acesso — <strong>fibra/SFP atenuado, mismatch de duplex, tempestade broadcast/STP, rate-limit ICMP ou instabilidade elétrica no rack agregador</strong> — e não 10 defeitos individuais.
            </p>
          </div>
        </div>
      )}

      {/* Full Correlation Table */}
      <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded-lg overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1320] text-slate-600 dark:text-slate-400">
              <th className="py-2.5 px-4 font-medium">IP</th>
              <th className="py-2.5 px-4 font-medium">Hostname</th>
              <th className="py-2.5 px-4 font-medium">Local / Corredor</th>
              <th className="py-2.5 px-4 font-medium text-right">Sent</th>
              <th className="py-2.5 px-4 font-medium text-right">Recv</th>
              <th className="py-2.5 px-4 font-medium text-right">Lost</th>
              <th className="py-2.5 px-4 font-medium text-right">Perda %</th>
              <th className="py-2.5 px-4 font-medium text-right">RTT</th>
              <th className="py-2.5 px-4 font-medium">Inventário</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {entries.map((row) => {
              const lossPct = row.sent > 0 ? (row.lost / row.sent) * 100 : 0;
              return (
                <tr key={row.ip} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                  <td className="py-2.5 px-4 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {row.ip}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {row.hostname}
                  </td>
                  <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {row.location}
                  </td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-700 dark:text-slate-300">
                    {row.sent}
                  </td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-700 dark:text-slate-300">
                    {row.received}
                  </td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-700 dark:text-slate-300">
                    {row.lost}
                  </td>
                  <td
                    className={`py-2.5 px-4 font-mono font-semibold tabular-nums text-right ${
                      lossPct >= 50
                        ? 'text-red-700 dark:text-red-400'
                        : lossPct >= 5
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {lossPct.toFixed(1)}%
                  </td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {row.latencyMs} ms
                  </td>
                  <td className="py-2.5 px-4 whitespace-nowrap">
                    {row.inInventory ? (
                      <span className="text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        OK
                      </span>
                    ) : (
                      <span className="text-amber-700 dark:text-amber-400 font-medium">
                        ▲ Ausente na lista
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Action & Paste Custom Data */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-slate-500" />
              Colar dados de outro incidente (vmPing / CSV)
            </h2>
            {isCustomData && (
              <button
                type="button"
                onClick={handleResetCd1965}
                className="text-xs text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
              >
                Voltar ao CD1965
              </button>
            )}
          </div>
          <textarea
            value={rawPaste}
            onChange={(e) => setRawPaste(e.target.value)}
            rows={4}
            placeholder={'Exemplo:\n10.131.101.16 Sent: 2593 Received: 93 Lost: 2500 [16 ms]\n10.131.101.17;2644;250;2394;16;SWA-CD01-R16-017;Mercearia_Seca 16'}
            className="w-full p-3 font-mono text-xs bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <button
            type="button"
            disabled={!rawPaste.trim()}
            onClick={handleImport}
            className="px-4 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
          >
            Calcular perdas e correlacionar
          </button>
        </div>

        <div className="lg:col-span-5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded-lg p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Network className="w-4 h-4 text-slate-500" />
            Parecer técnico com prova VUC
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Envie a tabela atual para gerar plano de investigação em camadas (elétrica/nobreak, óptica SFP, STP/loop e inventário) com certificado VUC SHA-256 + Ed25519.
          </p>
          <button
            type="button"
            disabled={aiLoading}
            onClick={() => void handleDiagnoseWithAi()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {aiLoading ? 'Diagnosticando...' : 'Gerar plano de ação com IA'}
          </button>

          {aiError && <p className="text-xs text-red-700 dark:text-red-400">{aiError}</p>}

          {aiResult && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                {aiResult.activeAlarmTitle} · <span className="font-mono text-emerald-700 dark:text-emerald-400">{aiResult.vuc.vuc_id}</span>
              </p>
              <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{aiResult.rootCause}</p>
              {aiResult.correctiveSteps.length > 0 && (
                <ol className="list-decimal pl-4 space-y-1 text-slate-600 dark:text-slate-400">
                  {aiResult.correctiveSteps.slice(0, 5).map((s, idx) => (
                    <li key={idx}>{s}</li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
