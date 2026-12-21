import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Search,
  Sparkles,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import { ALARM_CATALOG, LIEBERT_FAMILIES } from '../data/liebertCatalog.ts';
import type {
  AlarmCatalogEntry,
  AlarmCategory,
  SeverityLevel,
  UpsDiagnosisResult,
  UpsFamilyId,
} from '../types/ups.ts';
import {
  severityGlyph,
  severityLabel,
  severityTextClass,
  speakPtBr,
  stopSpeaking,
} from '../utils/helpers.ts';

interface AlarmLibraryProps {
  onAiDiagnosed: (result: UpsDiagnosisResult) => void;
}

const CATEGORIES: Array<'Todas' | AlarmCategory> = [
  'Todas',
  'Entrada AC',
  'Retificador',
  'Barramento DC',
  'Inversor',
  'Bateria',
  'Bypass',
  'Térmico / Ventilação',
  'Carga / Saída',
  'Comunicação / EPO',
  'Paralelismo',
  'Segurança / Hardware',
  'Rede / Perda de Pacotes',
  'Uplink / SFP / Fibra',
  'Loop / STP / Broadcast',
  'PoE / Alimentação Switch',
  'Inventário / Monitoramento',
];

export function AlarmLibrary({ onAiDiagnosed }: AlarmLibraryProps) {
  const [query, setQuery] = useState('');
  const [domainFilter, setDomainFilter] = useState<'todos' | 'ups' | 'switch'>('todos');
  const [familyFilter, setFamilyFilter] = useState<'TODAS' | UpsFamilyId>('TODAS');
  const [categoryFilter, setCategoryFilter] = useState<'Todas' | AlarmCategory>('Todas');
  const [severityFilter, setSeverityFilter] = useState<'todas' | SeverityLevel>('todas');
  const [selectedId, setSelectedId] = useState<string>(ALARM_CATALOG[0].id);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  // Custom AI query state
  const [customFamily, setCustomFamily] = useState('Delbras YDC9320H / Kstar');
  const [customCode, setCustomCode] = useState('');
  const [customSymptoms, setCustomSymptoms] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<UpsDiagnosisResult | null>(null);

  const filteredAlarms = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ALARM_CATALOG.filter((item) => {
      if (domainFilter !== 'todos' && item.domain !== domainFilter) return false;
      if (familyFilter !== 'TODAS' && !item.families.includes(familyFilter)) return false;
      if (categoryFilter !== 'Todas' && item.category !== categoryFilter) return false;
      if (severityFilter !== 'todas' && item.severity !== severityFilter) return false;
      if (!q) return true;
      const hay = [
        item.code,
        item.vendor,
        item.title,
        item.symptom,
        item.category,
        ...item.aliases,
        ...item.causes,
        ...item.families,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [query, domainFilter, familyFilter, categoryFilter, severityFilter]);

  const activeAlarm: AlarmCatalogEntry | null =
    filteredAlarms.find((a) => a.id === selectedId) ?? filteredAlarms[0] ?? null;

  const handleSpeak = (alarm: AlarmCatalogEntry) => {
    if (speakingId === alarm.id) {
      stopSpeaking();
      setSpeakingId(null);
      return;
    }
    const ok = speakPtBr(alarm.ttsText, () => setSpeakingId(null));
    setSpeakingId(ok ? alarm.id : null);
  };

  const handleCustomDiagnose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customCode.trim() && !customSymptoms.trim()) {
      setAiError('Informe pelo menos um código de alarme ou sintoma observado.');
      return;
    }
    setAiLoading(true);
    setAiError(null);
    try {
      const resp = await fetch('/api/diagnose-alarm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          family: customFamily,
          alarmCode: customCode.trim(),
          symptoms: customSymptoms.trim(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Erro ao consultar diagnóstico.');
      }
      const result = data as UpsDiagnosisResult;
      setAiResult(result);
      onAiDiagnosed(result);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Falha na comunicação com o servidor.');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100 tracking-tight text-balance">
            Alarme, causa e correção — Nobreaks e Switches
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {LIEBERT_FAMILIES.length} famílias (Vertiv/Liebert, Delbras, APC, Eaton, Huawei, NHS/SMS e switches) · {ALARM_CATALOG.length} falhas catalogadas.
          </p>
        </div>

        <div className="relative w-full lg:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar código, LED, bipe ou causa..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 dark:bg-slate-800/80 rounded-md">
          {(
            [
              ['todos', 'Todos'],
              ['ups', 'Nobreaks'],
              ['switch', 'Switches'],
            ] as const
          ).map(([d, label]) => (
            <button
              key={d}
              type="button"
              onClick={() => {
                setDomainFilter(d);
                setFamilyFilter('TODAS');
              }}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                domainFilter === d
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="family-filter" className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
            Linha
          </label>
          <select
            id="family-filter"
            value={familyFilter}
            onChange={(e) => setFamilyFilter(e.target.value as 'TODAS' | UpsFamilyId)}
            className="text-xs font-medium bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-slate-800 dark:text-slate-200"
          >
            <option value="TODAS">Todas as famílias</option>
            {LIEBERT_FAMILIES.filter((f) => domainFilter === 'todos' || f.domain === domainFilter).map((f) => (
              <option key={f.id} value={f.id}>
                {f.vendor} — {f.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="category-filter" className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
            Subsistema
          </label>
          <select
            id="category-filter"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'Todas' | AlarmCategory)}
            className="text-xs font-medium bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-slate-800 dark:text-slate-200"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 dark:bg-slate-800/80 rounded-md">
          {(['todas', 'critico', 'atencao', 'info'] as const).map((sev) => (
            <button
              key={sev}
              type="button"
              onClick={() => setSeverityFilter(sev)}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                severityFilter === sev
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {sev === 'todas' ? 'Todas' : severityLabel(sev)}
            </button>
          ))}
        </div>

        <span className="ml-auto text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
          {filteredAlarms.length} resultado(s)
        </span>
      </div>

      {/* Master-Detail Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Table List */}
        <div className="lg:col-span-5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded-lg overflow-hidden">
          {filteredAlarms.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Nenhum alarme encontrado com estes filtros. Use a consulta customizada abaixo para pesquisar um código específico.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[620px] overflow-y-auto">
              {filteredAlarms.map((alarm) => {
                const isSelected = activeAlarm?.id === alarm.id;
                return (
                  <button
                    key={alarm.id}
                    type="button"
                    onClick={() => setSelectedId(alarm.id)}
                    className={`w-full text-left px-4 py-3 transition-colors ${
                      isSelected
                        ? 'bg-slate-900 text-white dark:bg-slate-800'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span
                        className={`font-mono text-xs font-semibold ${
                          isSelected ? 'text-amber-300' : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {alarm.code}
                      </span>
                      <span
                        className={`text-[11px] font-medium whitespace-nowrap shrink-0 ${
                          isSelected ? 'text-slate-200' : severityTextClass(alarm.severity)
                        }`}
                      >
                        {severityGlyph(alarm.severity)} {severityLabel(alarm.severity)}
                      </span>
                    </div>
                    <p
                      className={`text-sm font-medium mt-0.5 ${
                        isSelected ? 'text-white' : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {alarm.title}
                    </p>
                    <p
                      className={`text-xs mt-1 truncate ${
                        isSelected ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {alarm.category} · {alarm.families.slice(0, 5).join(', ')}
                      {alarm.families.length > 5 ? ` +${alarm.families.length - 5}` : ''}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Detail Readout */}
        <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded-lg p-6 space-y-5">
          {!activeAlarm ? (
            <p className="text-sm text-slate-500">Selecione um alarme na lista.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                    {activeAlarm.code} · {activeAlarm.category} ·{' '}
                    <span className={severityTextClass(activeAlarm.severity)}>
                      {severityGlyph(activeAlarm.severity)} {severityLabel(activeAlarm.severity)}
                    </span>
                  </p>
                  <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100 mt-1">
                    {activeAlarm.title}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Modelos: {activeAlarm.families.join(' · ')}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleSpeak(activeAlarm)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {speakingId === activeAlarm.id ? (
                    <VolumeX className="w-3.5 h-3.5" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                  {speakingId === activeAlarm.id ? 'Parar' : 'Ouvir'}
                </button>
              </div>

              <div className="space-y-4 text-sm">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1">
                    Sintoma visual e sonoro
                  </h3>
                  <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{activeAlarm.symptom}</p>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
                    Causas prováveis
                  </h3>
                  <ul className="list-disc pl-5 space-y-1 text-slate-700 dark:text-slate-300 leading-relaxed">
                    {activeAlarm.causes.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
                    Verificações técnicas
                  </h3>
                  <ul className="list-disc pl-5 space-y-1 text-slate-700 dark:text-slate-300 leading-relaxed">
                    {activeAlarm.checks.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1.5 flex items-center gap-1.5">
                    <Wrench className="w-3.5 h-3.5 text-slate-500" />
                    Procedimento de correção
                  </h3>
                  <ol className="space-y-2 text-slate-700 dark:text-slate-300 leading-relaxed">
                    {activeAlarm.correctionSteps.map((s, i) => (
                      <li key={i} className="flex items-start gap-2.5">
                        <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums w-4 shrink-0">
                          {i + 1}.
                        </span>
                        <span>{s}</span>
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <p>
                    <strong className="font-semibold">Segurança NR-10:</strong> {activeAlarm.safetyNote}
                  </p>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Custom AI Diagnosis Form */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded-lg p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            Diagnosticar código ou sintoma não listado
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            Envie o modelo, código do LCD ou padrão de bipes/LEDs para gerar uma hipótese estruturada com prova formal VUC.
          </p>
        </div>

        <form onSubmit={handleCustomDiagnose} className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-3">
            <label htmlFor="custom-family" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Família / Modelo
            </label>
            <select
              id="custom-family"
              value={customFamily}
              onChange={(e) => setCustomFamily(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md"
            >
              {LIEBERT_FAMILIES.map((f) => (
                <option key={f.id} value={f.name}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3">
            <label htmlFor="custom-code" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Código LCD / SNMP
            </label>
            <input
              id="custom-code"
              type="text"
              value={customCode}
              onChange={(e) => setCustomCode(e.target.value)}
              placeholder="Ex.: A14, E08, Fault 27"
              className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md"
            />
          </div>
          <div className="md:col-span-4">
            <label htmlFor="custom-symptoms" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Sintomas (LEDs, bipes, cheiro, carga)
            </label>
            <input
              id="custom-symptoms"
              type="text"
              value={customSymptoms}
              onChange={(e) => setCustomSymptoms(e.target.value)}
              placeholder="Ex.: LED vermelho fixo, 2 bipes/s, passou para bypass"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md"
            />
          </div>
          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={aiLoading}
              className="w-full px-4 py-2 text-sm font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md hover:bg-slate-800 dark:hover:bg-white transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              {aiLoading ? 'Consultando...' : 'Diagnosticar'}
            </button>
          </div>
        </form>

        {aiError && (
          <p className="text-xs text-red-700 dark:text-red-400">{aiError}</p>
        )}

        {aiResult && (
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                {aiResult.activeAlarmCode} — {aiResult.activeAlarmTitle}
              </p>
              <span className={`text-xs font-medium ${severityTextClass(aiResult.severity)}`}>
                {severityGlyph(aiResult.severity)} {severityLabel(aiResult.severity)} · VUC {aiResult.vuc.vuc_id}
              </span>
            </div>
            <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{aiResult.rootCause}</p>
            {aiResult.correctiveSteps.length > 0 && (
              <ol className="list-decimal pl-5 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                {aiResult.correctiveSteps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
            )}
          </div>
        )}
      </section>

      {/* Product Family Reference Grid */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Cobertura multi-fabricante (Nobreaks e Switches)
        </h2>
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded-lg overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1320] text-slate-600 dark:text-slate-400">
                <th className="py-2.5 px-4 font-medium">Fabricante</th>
                <th className="py-2.5 px-4 font-medium">Família / Linha</th>
                <th className="py-2.5 px-4 font-medium">Faixa / Portas</th>
                <th className="py-2.5 px-4 font-medium">Topologia</th>
                <th className="py-2.5 px-4 font-medium">Alarmes / Sintomas comuns</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {LIEBERT_FAMILIES.filter((f) => domainFilter === 'todos' || f.domain === domainFilter).map((fam) => (
                <tr key={fam.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                  <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {fam.vendor}
                  </td>
                  <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {fam.name}
                  </td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {fam.range}
                  </td>
                  <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {fam.topology}
                  </td>
                  <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">
                    {fam.commonAlarms}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
