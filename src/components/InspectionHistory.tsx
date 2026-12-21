import React, { useMemo, useState } from 'react';
import { Download, Printer, Search, Trash2 } from 'lucide-react';
import type { InspectionRecord } from '../types/ups.ts';
import {
  downloadTextFile,
  exportHistoryCsv,
  formatDateTimeBr,
  severityGlyph,
  severityLabel,
  severityTextClass,
} from '../utils/helpers.ts';

interface InspectionHistoryProps {
  records: InspectionRecord[];
  onOpenRecord: (record: InspectionRecord) => void;
  onDeleteRecord: (id: string) => void;
  onClearAll: () => void;
}

export function InspectionHistory({
  records,
  onOpenRecord,
  onDeleteRecord,
  onClearAll,
}: InspectionHistoryProps) {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return records;
    return records.filter((r) => {
      const hay = [
        r.title,
        r.diagnosis.detectedFamily,
        r.diagnosis.detectedModel,
        r.diagnosis.activeAlarmCode,
        r.diagnosis.activeAlarmTitle,
        r.diagnosis.vuc.vuc_id,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [records, search]);

  const handleExportCsv = () => {
    const csv = exportHistoryCsv(filtered);
    downloadTextFile(`liebert-vision-historico-${Date.now()}.csv`, csv, 'text/csv;charset=utf-8');
  };

  const handleExportJson = () => {
    downloadTextFile(
      `liebert-vision-historico-${Date.now()}.json`,
      JSON.stringify(filtered, null, 2),
      'application/json',
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100 tracking-tight">
            Histórico de inspeções
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Registros locais salvos no navegador com identificador e hash SHA-256 de cada prova VUC executada.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print">
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar CSV
          </button>
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar JSON
          </button>
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimir
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-80 no-print">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar por modelo, alarme ou VUC..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        {records.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="text-xs text-red-700 dark:text-red-400 hover:underline no-print whitespace-nowrap"
          >
            Limpar histórico local
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded-lg p-12 text-center space-y-2">
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
            {records.length === 0
              ? 'Nenhuma inspeção registrada ainda.'
              : 'Nenhum registro corresponde à busca atual.'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Execute uma análise de imagem, vídeo ou código de alarme para gravar o diagnóstico com certificado VUC.
          </p>
        </div>
      ) : (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded-lg overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1320] text-slate-600 dark:text-slate-400">
                <th className="py-2.5 px-4 font-medium">Data</th>
                <th className="py-2.5 px-4 font-medium">Origem</th>
                <th className="py-2.5 px-4 font-medium">Família / Modelo</th>
                <th className="py-2.5 px-4 font-medium">Alarme</th>
                <th className="py-2.5 px-4 font-medium">Severidade</th>
                <th className="py-2.5 px-4 font-medium">Certificado VUC</th>
                <th className="py-2.5 px-4 font-medium text-right no-print">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filtered.map((rec) => (
                <tr key={rec.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {formatDateTimeBr(rec.createdAt)}
                  </td>
                  <td className="py-3 px-4 text-slate-800 dark:text-slate-200 max-w-[190px] truncate">
                    {rec.title}
                  </td>
                  <td className="py-3 px-4 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {rec.diagnosis.detectedFamily}
                  </td>
                  <td className="py-3 px-4 text-slate-800 dark:text-slate-200 max-w-[240px] truncate">
                    <span className="font-mono font-medium mr-1.5">{rec.diagnosis.activeAlarmCode}</span>
                    <span className="text-slate-500 dark:text-slate-400">{rec.diagnosis.activeAlarmTitle}</span>
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span className={`font-medium ${severityTextClass(rec.diagnosis.severity)}`}>
                      {severityGlyph(rec.diagnosis.severity)} {severityLabel(rec.diagnosis.severity)}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {rec.diagnosis.vuc.vuc_id}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap no-print">
                    <div className="inline-flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onOpenRecord(rec)}
                        className="text-blue-700 dark:text-blue-400 font-medium hover:underline"
                      >
                        Abrir
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteRecord(rec.id)}
                        className="text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                        title="Excluir registro"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
