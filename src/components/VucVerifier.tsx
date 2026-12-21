import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { VucCertificate, VucVerificationResult } from '../types/ups.ts';
import { downloadTextFile, formatDateTimeBr } from '../utils/helpers.ts';

interface VucVerifierProps {
  latestFromClient: VucCertificate | null;
}

export function VucVerifier({ latestFromClient }: VucVerifierProps) {
  const [certJson, setCertJson] = useState('');
  const [verifyResult, setVerifyResult] = useState<VucVerificationResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadLatestFromServer = async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/vuc/latest-proof');
      if (!resp.ok) {
        if (latestFromClient) {
          setCertJson(JSON.stringify(latestFromClient, null, 2));
          return;
        }
        const data = await resp.json().catch(() => ({}));
        setError(data.error || 'Nenhum certificado emitido nesta sessão.');
        return;
      }
      const data = (await resp.json()) as VucCertificate;
      setCertJson(JSON.stringify(data, null, 2));
    } catch {
      if (latestFromClient) {
        setCertJson(JSON.stringify(latestFromClient, null, 2));
      } else {
        setError('Não foi possível consultar /api/vuc/latest-proof.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (latestFromClient) {
      setCertJson(JSON.stringify(latestFromClient, null, 2));
    } else {
      void loadLatestFromServer();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latestFromClient?.vuc_id]);

  const runVerification = async (rawText: string) => {
    setError(null);
    setVerifyResult(null);
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      setError('O conteúdo informado não é um JSON válido.');
      return;
    }

    setLoading(true);
    try {
      const resp = await fetch('/api/vuc/formal-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed),
      });
      const result = (await resp.json()) as VucVerificationResult;
      setVerifyResult(result);
    } catch {
      setError('Falha de rede ao chamar POST /api/vuc/formal-verify.');
    } finally {
      setLoading(false);
    }
  };

  const handleTamperTest = () => {
    try {
      const parsed = JSON.parse(certJson) as VucCertificate;
      const flipped = parsed.hash_output.startsWith('a') ? 'b' : 'a';
      const tampered: VucCertificate = {
        ...parsed,
        hash_output: `${flipped}${parsed.hash_output.slice(1)}`,
      };
      const nextJson = JSON.stringify(tampered, null, 2);
      setCertJson(nextJson);
      void runVerification(nextJson);
    } catch {
      setError('Carregue um certificado válido antes de executar o teste de adulteração.');
    }
  };

  let parsedPreview: VucCertificate | null = null;
  try {
    const tmp = JSON.parse(certJson);
    if (tmp && typeof tmp === 'object' && typeof tmp.vuc_id === 'string') {
      parsedPreview = tmp as VucCertificate;
    }
  } catch {
    parsedPreview = null;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100 tracking-tight">
            Verificação formal VUC (SHA-256 + Ed25519)
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Validação criptográfica real da assinatura Ed25519 sobre <code className="font-mono text-xs">hash_input:hash_output:hash_processo</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadLatestFromServer()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Carregar última prova
          </button>
          <button
            type="button"
            disabled={!parsedPreview}
            onClick={() =>
              parsedPreview &&
              downloadTextFile(`vuc-${parsedPreview.vuc_id}.json`, JSON.stringify(parsedPreview, null, 2), 'application/json')
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Baixar JSON
          </button>
        </div>
      </div>

      {/* Metadata strip when parsed */}
      {parsedPreview && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
          <div className="p-4">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Identificador</p>
            <p className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {parsedPreview.vuc_id}
            </p>
          </div>
          <div className="p-4">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Domínio / Runner</p>
            <p className="text-xs font-medium text-slate-900 dark:text-slate-100 mt-1 truncate">
              {parsedPreview.domain}
            </p>
          </div>
          <div className="p-4">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Duração / Node</p>
            <p className="font-mono text-sm tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {parsedPreview.duracao_ms} ms · {parsedPreview.node_version}
            </p>
          </div>
          <div className="p-4">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Timestamp</p>
            <p className="font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {formatDateTimeBr(parsedPreview.timestamp)}
            </p>
          </div>
        </div>
      )}

      {/* Result Banner */}
      {verifyResult && (
        <div
          className={`p-4 border rounded-lg flex items-start gap-3 ${
            verifyResult.valid
              ? 'border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
              : 'border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200'
          }`}
        >
          {verifyResult.valid ? (
            <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
          )}
          <div className="space-y-1 text-sm">
            <p className="font-semibold">
              {verifyResult.valid ? 'ASSINATURA VÁLIDA' : 'ASSINATURA INVÁLIDA'} · {verifyResult.algorithm}
            </p>
            <p className="text-xs opacity-90">{verifyResult.message}</p>
            <p className="font-mono text-[11px] opacity-80 tabular-nums">
              Hashes válidos: {verifyResult.hashes_well_formed ? 'Sim' : 'Não'} · Assinatura Ed25519:{' '}
              {verifyResult.signature_valid ? 'Confirmada' : 'Rejeitada'} · Verificado em{' '}
              {formatDateTimeBr(verifyResult.checked_at)}
            </p>
          </div>
        </div>
      )}

      {error && (
        <p className="text-xs text-red-700 dark:text-red-400">{error}</p>
      )}

      {/* Editor & Actions */}
      <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="vuc-json-input" className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Payload do certificado VUC (JSON)
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!parsedPreview || loading}
              onClick={handleTamperTest}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 disabled:opacity-40 whitespace-nowrap"
            >
              Simular adulteração
            </button>
            <button
              type="button"
              disabled={!certJson.trim() || loading}
              onClick={() => void runVerification(certJson)}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-40 whitespace-nowrap"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {loading ? 'Verificando...' : 'Verificar Ed25519'}
            </button>
          </div>
        </div>

        <textarea
          id="vuc-json-input"
          value={certJson}
          onChange={(e) => setCertJson(e.target.value)}
          rows={14}
          spellCheck={false}
          placeholder="Execute uma análise para emitir um certificado ou cole aqui o JSON de uma prova VUC..."
          className="w-full p-3 font-mono text-xs bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-md text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
      </div>
    </div>
  );
}
