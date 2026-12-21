import { GoogleGenAI } from '@google/genai';
import type { DetectedMask, MaskObjectKind, SeverityLevel } from '../src/types/ups.ts';

const MODEL_NAME = 'gemini-helium';

let cachedClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim().length === 0) {
    throw new Error(
      'GEMINI_API_KEY não configurada no servidor. Configure a chave no painel Settings > Secrets para executar análises reais.',
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

const VALID_KINDS = new Set<MaskObjectKind>([
  'painel_lcd',
  'led_alarme',
  'disjuntor',
  'bateria_externa',
  'etiqueta_seguranca',
  'borne_comunicacao',
  'conector_saida',
  'ventilacao',
  'manual_tecnico',
  'cabo_energia',
  'placa_identificacao',
  'gabinete_ups',
  'quadro_eletrico',
  'switch_chassis',
  'porta_sfp',
  'porta_rj45',
  'patch_panel',
  'monitor_rede',
  'tabela_inventario',
  'outro',
]);

const VALID_SEVERITIES = new Set<SeverityLevel>(['critico', 'atencao', 'nominal', 'info']);
const VALID_EQUIP_TYPES = new Set(['ups', 'switch', 'quadro', 'rede', 'misto'] as const);

function clampBox(raw: unknown): [number, number, number, number] {
  if (!Array.isArray(raw) || raw.length !== 4) {
    return [100, 100, 400, 400];
  }
  const nums = raw.map((v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(1000, Math.round(n)));
  });
  const ymin = Math.min(nums[0], nums[2]);
  const ymax = Math.max(nums[0], nums[2]);
  const xmin = Math.min(nums[1], nums[3]);
  const xmax = Math.max(nums[1], nums[3]);
  return [ymin, xmin, Math.max(ymin + 12, ymax), Math.max(xmin + 12, xmax)];
}

export interface RawGeminiAnalysis {
  equipmentType: 'ups' | 'switch' | 'quadro' | 'rede' | 'misto';
  detectedVendor: string;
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
  ttsSummary: string;
  masks: DetectedMask[];
  modelUsed: string;
}

const ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    equipmentType: { type: 'string', enum: ['ups', 'switch', 'quadro', 'rede', 'misto'] },
    detectedVendor: { type: 'string' },
    detectedFamily: { type: 'string' },
    detectedModel: { type: 'string' },
    serialNumber: { type: 'string' },
    environmentContext: { type: 'string' },
    visualObservations: { type: 'array', items: { type: 'string' } },
    audioObservations: { type: 'array', items: { type: 'string' } },
    activeAlarmCode: { type: 'string' },
    activeAlarmTitle: { type: 'string' },
    severity: { type: 'string', enum: ['critico', 'atencao', 'nominal', 'info'] },
    rootCause: { type: 'string' },
    immediateChecks: { type: 'array', items: { type: 'string' } },
    correctiveSteps: { type: 'array', items: { type: 'string' } },
    subsystemsInvolved: { type: 'array', items: { type: 'string' } },
    safetyPrecautions: { type: 'array', items: { type: 'string' } },
    measurementLimits: { type: 'string' },
    ttsSummary: { type: 'string' },
    masks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          kind: {
            type: 'string',
            enum: [
              'painel_lcd',
              'led_alarme',
              'disjuntor',
              'bateria_externa',
              'etiqueta_seguranca',
              'borne_comunicacao',
              'conector_saida',
              'ventilacao',
              'manual_tecnico',
              'cabo_energia',
              'placa_identificacao',
              'gabinete_ups',
              'quadro_eletrico',
              'switch_chassis',
              'porta_sfp',
              'porta_rj45',
              'patch_panel',
              'monitor_rede',
              'tabela_inventario',
              'outro',
            ],
          },
          severity: { type: 'string', enum: ['critico', 'atencao', 'nominal', 'info'] },
          box_2d: {
            type: 'array',
            items: { type: 'integer' },
            description: '[ymin, xmin, ymax, xmax] normalizado de 0 a 1000',
          },
          context: { type: 'string' },
          alarmCode: { type: 'string' },
          recommendation: { type: 'string' },
          confidence: { type: 'number' },
        },
        required: ['label', 'kind', 'severity', 'box_2d', 'context'],
      },
    },
  },
  required: [
    'equipmentType',
    'detectedVendor',
    'detectedFamily',
    'detectedModel',
    'environmentContext',
    'visualObservations',
    'audioObservations',
    'activeAlarmCode',
    'activeAlarmTitle',
    'severity',
    'rootCause',
    'immediateChecks',
    'correctiveSteps',
    'subsystemsInvolved',
    'safetyPrecautions',
    'measurementLimits',
    'ttsSummary',
    'masks',
  ],
};

const SYSTEM_PROMPT = `Você é um engenheiro sênior especialista em:
1. NOBREAKS (UPS) DE QUALQUER FABRICANTE: Vertiv/Liebert (GXT5, GXT4, GXT3, PSI5, PSA5, ITA2, EXS, APM/APM2, eXM, GXE, EXL S1, Trinergy Cube, NXC/NXL), Delbras/Kstar (YDC9320H, YDC9300, YDC9100, HPM), APC by Schneider Electric (Smart-UPS, Symmetra, Galaxy), Eaton (9PX, 9SX, 93PM, 93E), Huawei (UPS2000/UPS5000), NHS, SMS, Engetron, Ragtech, Intelbras, Riello, Delta, Socomec.
2. QUADROS ELÉTRICOS E INFRAESTRUTURA (QDC, disjuntores, DPS, barramentos, etiquetas NR-10 / arco voltaico).
3. SWITCHES DE REDE E TELECOM: Cisco (Catalyst/Nexus), Aruba/HPE, Huawei (S57xx/CloudEngine), Juniper, Ubiquiti UniFi, MikroTik, Intelbras, TP-Link, Dell, incluindo diagnóstico de telas de monitoramento (vmPing, Zabbix, PRTG, Wireshark, CLI) e listas de inventário (IP / hostname / rua).

Responda SEMPRE em português do Brasil (pt-BR), técnico, direto e adequado tanto para leitura quanto para síntese de voz (TTS).

REGRAS CRÍTICAS DE HONESTIDADE TÉCNICA:
1. NUNCA invente código de alarme, tensão, frequência, corrente, IP, perda de pacotes, modelo ou número de série que NÃO esteja visível/audível na mídia ou informado pelo técnico.
2. Leia com EXATIDÃO placas de identificação (fabricante, modelo, kVA, tensão entrada/saída, Hz, número de série), telas LCD de nobreak (código, °C, VAC, VDC, Hz, kVA) e telas de monitoramento de rede (IP, Sent, Received, Lost, latência ms).
3. Em telas de ping/vmPing com perda sincronizada alta (> 50%) em múltiplos switches simultaneamente com latência baixa nas respostas que chegam, destaque a hipótese de falha comum a montante (uplink, SFP/fibra, loop L2/broadcast storm, STP ou energia compartilhada do agregador), em vez de sugerir que 10 switches queimaram juntos.
4. Em vídeos com áudio, ouça atentamente a narração do técnico, bipes de alarme e ruído de ventilação e relate em audioObservations.
5. Se a mídia for documentação/manual ou inventário textual, classifique corretamente e diga em measurementLimits o que exige medição real em campo.
6. Detecte entre 3 e 12 máscaras de objeto (box_2d em [ymin, xmin, ymax, xmax] de 0 a 1000) com alta precisão espacial.
7. Inclua sempre precauções de segurança elétrica NR-10 / arco voltaico para UPS e quadros, ou cuidados de mudança controlada / janela de manutenção / evitar loop físico para switches.
8. Retorne JSON estrito conforme o esquema solicitado.`;

export async function analyzeUpsMedia(params: {
  mediaBase64: string;
  mimeType: string;
  mediaKind: 'image' | 'video';
  filename: string;
  modelHint?: string;
  symptoms?: string;
  isCrop?: boolean;
}): Promise<RawGeminiAnalysis> {
  const ai = getAiClient();

  const textPrompt = [
    `Analise esta mídia de equipamento/rede/documentação (${params.filename}, tipo: ${params.mediaKind}).`,
    params.isCrop
      ? 'ATENÇÃO: Esta imagem é um recorte (zoom) de uma máscara desenhada manualmente pelo técnico. Foque totalmente nos detalhes visíveis dentro desta região (display LCD, placa de série, código de falha, IP, disjuntores, LEDs, portas SFP/RJ45 ou bornes).'
      : 'Detecte todas as regiões relevantes (máscaras de objeto box_2d [ymin, xmin, ymax, xmax] 0..1000), identifique fabricante/modelo/domínio (UPS, Switch, Quadro Elétrico ou Rede) e avalie o contexto operacional e alarmes.',
    params.modelHint ? `Equipamento/modelo informado pelo técnico: ${params.modelHint}` : '',
    params.symptoms ? `Sintomas/alarmes/contexto relatados: ${params.symptoms}` : '',
    params.mediaKind === 'video'
      ? 'Este é um vídeo com áudio: transcreva em audioObservations os pontos técnicos narrados pelo técnico, bipes de alarme e ruídos perceptíveis, correlacionando com as leituras mostradas no LCD/painel.'
      : 'Para imagens estáticas, retorne audioObservations como array vazio [].',
    'Forneça diagnóstico realista, causa provável, verificações imediatas, correção passo a passo, precauções de segurança e resumo objetivo para voz (ttsSummary, 2 a 4 frases claras).',
  ]
    .filter(Boolean)
    .join('\n');

  const inputBlocks = [
    {
      type: params.mediaKind,
      mime_type: params.mimeType,
      data: params.mediaBase64,
    },
    {
      type: 'text',
      text: textPrompt,
    },
  ];

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    system_instruction: SYSTEM_PROMPT,
    input: inputBlocks as Parameters<typeof ai.interactions.create>[0]['input'],
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: ANALYSIS_SCHEMA,
    },
  });

  const outputText = interaction.output_text?.trim();
  if (!outputText) {
    throw new Error('A análise retornou resposta vazia do modelo.');
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(outputText) as Record<string, unknown>;
  } catch {
    throw new Error('A resposta estruturada da análise não pôde ser interpretada como JSON válido.');
  }

  const rawMasks = Array.isArray(parsed.masks) ? parsed.masks : [];
  const normalizedMasks: DetectedMask[] = rawMasks.slice(0, 16).map((item, idx) => {
    const m = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const rawKind = String(m.kind ?? 'outro') as MaskObjectKind;
    const rawSev = String(m.severity ?? 'info') as SeverityLevel;
    const confidenceVal = Number(m.confidence);
    return {
      id: `M${idx + 1}`,
      label: String(m.label ?? `Região ${idx + 1}`).slice(0, 90),
      kind: VALID_KINDS.has(rawKind) ? rawKind : 'outro',
      severity: VALID_SEVERITIES.has(rawSev) ? rawSev : 'info',
      box_2d: clampBox(m.box_2d),
      context: String(m.context ?? '').slice(0, 420),
      alarmCode: m.alarmCode ? String(m.alarmCode).slice(0, 40) : undefined,
      recommendation: m.recommendation ? String(m.recommendation).slice(0, 360) : undefined,
      source: 'ia',
      confidence: Number.isFinite(confidenceVal) ? Math.max(0, Math.min(1, confidenceVal)) : undefined,
    };
  });

  const asStringArray = (val: unknown): string[] =>
    Array.isArray(val) ? val.map((x) => String(x)).filter((s) => s.trim().length > 0) : [];

  const sev = String(parsed.severity ?? 'info') as SeverityLevel;
  const rawType = String(parsed.equipmentType ?? 'ups') as 'ups' | 'switch' | 'quadro' | 'rede' | 'misto';

  return {
    equipmentType: VALID_EQUIP_TYPES.has(rawType) ? rawType : 'ups',
    detectedVendor: String(parsed.detectedVendor ?? 'Não identificado'),
    detectedFamily: String(parsed.detectedFamily ?? 'Não identificado'),
    detectedModel: String(parsed.detectedModel ?? 'Não identificado'),
    serialNumber: parsed.serialNumber ? String(parsed.serialNumber) : undefined,
    environmentContext: String(parsed.environmentContext ?? ''),
    visualObservations: asStringArray(parsed.visualObservations),
    audioObservations: asStringArray(parsed.audioObservations),
    activeAlarmCode: String(parsed.activeAlarmCode ?? 'Nenhum detectado'),
    activeAlarmTitle: String(parsed.activeAlarmTitle ?? 'Sem alarme ativo confirmado'),
    severity: VALID_SEVERITIES.has(sev) ? sev : 'info',
    rootCause: String(parsed.rootCause ?? 'Sem evidência suficiente para confirmar causa raiz.'),
    immediateChecks: asStringArray(parsed.immediateChecks),
    correctiveSteps: asStringArray(parsed.correctiveSteps),
    subsystemsInvolved: asStringArray(parsed.subsystemsInvolved),
    safetyPrecautions: asStringArray(parsed.safetyPrecautions),
    measurementLimits: String(
      parsed.measurementLimits ?? 'Diagnóstico visual/contextual sem medição direta por instrumento ou CLI/SNMP.',
    ),
    ttsSummary: String(parsed.ttsSummary ?? ''),
    masks: normalizedMasks,
    modelUsed: MODEL_NAME,
  };
}

export async function diagnoseUpsAlarm(params: {
  family: string;
  alarmCode: string;
  symptoms: string;
}): Promise<RawGeminiAnalysis> {
  const ai = getAiClient();

  const textPrompt = [
    'Diagnóstico técnico textual para nobreak (qualquer fabricante) ou switch/infraestrutura de rede.',
    `Equipamento / Família / Fabricante: ${params.family || 'Não especificado'}`,
    `Código de alarme, mensagem LCD, log syslog ou métrica: ${params.alarmCode || 'Não informado'}`,
    `Sintomas observados (LEDs, bipes, tensão, Hz, perda de pacotes, comportamento): ${params.symptoms || 'Não informado'}`,
    'Retorne o diagnóstico estruturado completo (sem inventar medições). Para masks, retorne array vazio [].',
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    system_instruction: SYSTEM_PROMPT,
    input: textPrompt,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: ANALYSIS_SCHEMA,
    },
  });

  const outputText = interaction.output_text?.trim();
  if (!outputText) {
    throw new Error('O diagnóstico textual retornou resposta vazia.');
  }

  const parsed = JSON.parse(outputText) as Record<string, unknown>;
  const asStringArray = (val: unknown): string[] =>
    Array.isArray(val) ? val.map((x) => String(x)).filter((s) => s.trim().length > 0) : [];
  const sev = String(parsed.severity ?? 'atencao') as SeverityLevel;
  const rawType = String(parsed.equipmentType ?? 'ups') as 'ups' | 'switch' | 'quadro' | 'rede' | 'misto';

  return {
    equipmentType: VALID_EQUIP_TYPES.has(rawType) ? rawType : 'ups',
    detectedVendor: String(parsed.detectedVendor ?? 'Não identificado'),
    detectedFamily: String(parsed.detectedFamily ?? (params.family || 'Multi-fabricante')),
    detectedModel: String(parsed.detectedModel ?? (params.family || 'Não especificado')),
    serialNumber: parsed.serialNumber ? String(parsed.serialNumber) : undefined,
    environmentContext: String(parsed.environmentContext ?? 'Consulta técnica por código/sintoma'),
    visualObservations: asStringArray(parsed.visualObservations),
    audioObservations: asStringArray(parsed.audioObservations),
    activeAlarmCode: String(parsed.activeAlarmCode ?? params.alarmCode ?? 'Sob análise'),
    activeAlarmTitle: String(parsed.activeAlarmTitle ?? 'Alarme em análise'),
    severity: VALID_SEVERITIES.has(sev) ? sev : 'atencao',
    rootCause: String(parsed.rootCause ?? 'Causa a confirmar em bancada/campo.'),
    immediateChecks: asStringArray(parsed.immediateChecks),
    correctiveSteps: asStringArray(parsed.correctiveSteps),
    subsystemsInvolved: asStringArray(parsed.subsystemsInvolved),
    safetyPrecautions: asStringArray(parsed.safetyPrecautions),
    measurementLimits: String(
      parsed.measurementLimits ??
        'Consulta baseada em código/sintoma relatado. Confirme medições físicas (multímetro True-RMS/fasímetro) ou logs CLI/SNMP no equipamento.',
    ),
    ttsSummary: String(parsed.ttsSummary ?? ''),
    masks: [],
    modelUsed: MODEL_NAME,
  };
}
