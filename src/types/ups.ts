export type SeverityLevel = 'critico' | 'atencao' | 'nominal' | 'info';

export type EquipmentDomain = 'ups' | 'switch' | 'quadro' | 'todos';

export type UpsFamilyId =
  | 'GXT5'
  | 'GXT4'
  | 'GXT3'
  | 'PSI5'
  | 'PSA5'
  | 'ITA2'
  | 'EXS'
  | 'APM'
  | 'EXM'
  | 'EXL_S1'
  | 'TRINERGY'
  | 'NXC'
  | 'GXE'
  | 'DELBRAS_YDC'
  | 'APC_SMART'
  | 'EATON_9PX'
  | 'HUAWEI_UPS'
  | 'NHS_SMS'
  | 'SW_CISCO'
  | 'SW_ARUBA'
  | 'SW_HUAWEI'
  | 'SW_GENERICO';

export type AlarmCategory =
  | 'Entrada AC'
  | 'Retificador'
  | 'Barramento DC'
  | 'Inversor'
  | 'Bateria'
  | 'Bypass'
  | 'Térmico / Ventilação'
  | 'Carga / Saída'
  | 'Comunicação / EPO'
  | 'Paralelismo'
  | 'Segurança / Hardware'
  | 'Rede / Perda de Pacotes'
  | 'Uplink / SFP / Fibra'
  | 'Loop / STP / Broadcast'
  | 'PoE / Alimentação Switch'
  | 'Inventário / Monitoramento';

export type MaskObjectKind =
  | 'painel_lcd'
  | 'led_alarme'
  | 'disjuntor'
  | 'bateria_externa'
  | 'etiqueta_seguranca'
  | 'borne_comunicacao'
  | 'conector_saida'
  | 'ventilacao'
  | 'manual_tecnico'
  | 'cabo_energia'
  | 'placa_identificacao'
  | 'gabinete_ups'
  | 'quadro_eletrico'
  | 'switch_chassis'
  | 'porta_sfp'
  | 'porta_rj45'
  | 'patch_panel'
  | 'monitor_rede'
  | 'tabela_inventario'
  | 'outro';

export type PresetMediaId =
  | 'gxt5-manual'
  | 'field-video'
  | 'delbras-video'
  | 'delbras-plate'
  | 'vmping-switches'
  | 'inventory-cd1965';

export interface DetectedMask {
  id: string;
  label: string;
  kind: MaskObjectKind;
  severity: SeverityLevel;
  /** Normalized coordinates [ymin, xmin, ymax, xmax] in 0..1000 */
  box_2d: [number, number, number, number];
  context: string;
  alarmCode?: string;
  recommendation?: string;
  source: 'ia' | 'manual_usuario' | 'manual_gxt5';
  confidence?: number;
}

export interface VucCertificate {
  vuc_id: string;
  hash_input: string;
  hash_output: string;
  hash_processo: string;
  assinatura_ed25519: string;
  public_key_pem: string;
  commit: string;
  runner: string;
  duracao_ms: number;
  status: 'VALID' | 'ERROR';
  timestamp: string;
  domain: string;
  node_version: string;
}

export interface VucVerificationResult {
  valid: boolean;
  signature_valid: boolean;
  hashes_well_formed: boolean;
  checked_at: string;
  vuc_id: string;
  message: string;
  algorithm: string;
}

export interface UpsDiagnosisResult {
  analysisId: string;
  equipmentType?: 'ups' | 'switch' | 'quadro' | 'rede' | 'misto';
  detectedVendor?: string;
  detectedFamily: string;
  detectedModel: string;
  serialNumber?: string;
  environmentContext: string;
  visualObservations: string[];
  audioObservations: string[];
  activeAlarmCode: string;
  activeAlarmTitle: string;
  severity: SeverityLevel;
  rootCause: string;
  immediateChecks: string[];
  correctiveSteps: string[];
  subsystemsInvolved: string[];
  safetyPrecautions: string[];
  measurementLimits: string;
  masks: DetectedMask[];
  ttsSummary: string;
  sourceMediaName: string;
  mediaKind: 'image' | 'video' | 'text';
  modelUsed: string;
  analyzedAt: string;
  vuc: VucCertificate;
}

export interface PresetMediaItem {
  id: PresetMediaId;
  category: 'ups' | 'switch';
  title: string;
  shortLabel: string;
  description: string;
  url: string;
  previewUrl?: string;
  posterUrl?: string;
  filename: string;
  mimeType: string;
  kind: 'image' | 'video';
  bytes: number;
  sha256: string;
  metadataNote: string;
  defaultModelHint: string;
}

export interface UpsFamilyInfo {
  id: UpsFamilyId;
  domain: 'ups' | 'switch';
  vendor: string;
  name: string;
  range: string;
  topology: string;
  phases: string;
  displayType: string;
  commonAlarms: string;
}

export interface AlarmCatalogEntry {
  id: string;
  domain: 'ups' | 'switch';
  vendor: string;
  code: string;
  aliases: string[];
  title: string;
  families: UpsFamilyId[];
  category: AlarmCategory;
  severity: SeverityLevel;
  symptom: string;
  causes: string[];
  checks: string[];
  correctionSteps: string[];
  safetyNote: string;
  ttsText: string;
}

export interface InspectionRecord {
  id: string;
  createdAt: string;
  title: string;
  mediaUrl?: string;
  mediaKind: 'image' | 'video' | 'text';
  cropRegion?: [number, number, number, number];
  diagnosis: UpsDiagnosisResult;
}

export interface SwitchMonitorEntry {
  ip: string;
  hostname: string;
  location: string;
  sent: number;
  received: number;
  lost: number;
  latencyMs: number;
  timestamp: string;
  inInventory: boolean;
  note?: string;
}

export type HarnessMode = 'gemini' | 'deepseek' | 'qwen06b' | 'consensus';

export type HarnessProviderId = 'gemini' | 'deepseek' | 'qwen06b';

export interface HarnessProviderStatus {
  id: HarnessProviderId;
  label: string;
  model: string;
  configured: boolean;
  detail: string;
}

export interface HarnessStatusResponse {
  providers: HarnessProviderStatus[];
  liveVoiceConfigured: boolean;
  liveVoiceModel: string;
}

export interface HarnessProviderResult {
  provider: HarnessProviderId;
  label: string;
  model: string;
  ok: boolean;
  configured: boolean;
  text: string;
  error?: string;
  latencyMs: number;
}

export interface HarnessResponse {
  mode: HarnessMode;
  finalAnswer: string;
  ttsSummary: string;
  providers: HarnessProviderResult[];
  consensusNote?: string;
  createdAt: string;
  vuc: VucCertificate;
}

export interface HarnessTurnMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  mode: HarnessMode;
  timestamp: string;
  via: 'texto' | 'voz_normal' | 'full_duplex_live' | 'full_duplex_stt';
  providers?: HarnessProviderResult[];
  consensusNote?: string;
  vucId?: string;
}

