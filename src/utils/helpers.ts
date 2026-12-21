import type { InspectionRecord, SeverityLevel } from '../types/ups.ts';

const HISTORY_KEY = 'liebert_vision_history_v1';

export function severityLabel(severity: SeverityLevel): string {
  switch (severity) {
    case 'critico':
      return 'Crítico';
    case 'atencao':
      return 'Atenção';
    case 'nominal':
      return 'Nominal';
    case 'info':
    default:
      return 'Informativo';
  }
}

export function severityGlyph(severity: SeverityLevel): string {
  switch (severity) {
    case 'critico':
      return '✖';
    case 'atencao':
      return '▲';
    case 'nominal':
      return '●';
    case 'info':
    default:
      return '○';
  }
}

export function severityTextClass(severity: SeverityLevel): string {
  switch (severity) {
    case 'critico':
      return 'text-red-700 dark:text-red-400';
    case 'atencao':
      return 'text-amber-700 dark:text-amber-400';
    case 'nominal':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'info':
    default:
      return 'text-blue-700 dark:text-blue-400';
  }
}

export function severityStrokeColor(severity: SeverityLevel): string {
  switch (severity) {
    case 'critico':
      return '#DC2626';
    case 'atencao':
      return '#D97706';
    case 'nominal':
      return '#059669';
    case 'info':
    default:
      return '#2563EB';
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDateTimeBr(iso: string): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function loadHistory(): InspectionRecord[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as InspectionRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveHistory(records: InspectionRecord[]): void {
  try {
    // Store at most 40 entries and avoid persisting giant data URLs
    const sanitized = records.slice(0, 40).map((item) => ({
      ...item,
      mediaUrl: item.mediaUrl && item.mediaUrl.startsWith('data:') ? undefined : item.mediaUrl,
    }));
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors
  }
}

export function speakPtBr(text: string, onEnd?: () => void): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'pt-BR';
  utterance.rate = 1.02;
  if (onEnd) {
    utterance.onend = onEnd;
    utterance.onerror = onEnd;
  }
  window.speechSynthesis.speak(utterance);
  return true;
}

export function stopSpeaking(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportHistoryCsv(records: InspectionRecord[]): string {
  const escape = (val: string) => `"${val.replaceAll('"', '""').replace(/\r?\n/g, ' ')}"`;
  const header = [
    'ID',
    'Data',
    'Origem',
    'Família',
    'Modelo',
    'Código Alarme',
    'Severidade',
    'Título',
    'Causa Raiz',
    'VUC ID',
    'SHA-256 Entrada',
  ].join(',');
  const rows = records.map((r) =>
    [
      escape(r.id),
      escape(formatDateTimeBr(r.createdAt)),
      escape(r.title),
      escape(r.diagnosis.detectedFamily),
      escape(r.diagnosis.detectedModel),
      escape(r.diagnosis.activeAlarmCode),
      escape(severityLabel(r.diagnosis.severity)),
      escape(r.diagnosis.activeAlarmTitle),
      escape(r.diagnosis.rootCause),
      escape(r.diagnosis.vuc.vuc_id),
      escape(r.diagnosis.vuc.hash_input),
    ].join(','),
  );
  return [header, ...rows].join('\n');
}
