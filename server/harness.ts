import { GoogleGenAI } from '@google/genai';
import type {
  HarnessMode,
  HarnessProviderResult,
  HarnessProviderStatus,
  HarnessResponse,
  HarnessStatusResponse,
} from '../src/types/ups.ts';
import { createVucCertificate } from './vuc.ts';

const GEMINI_MODEL = 'gemini-helium';
const LIVE_VOICE_MODEL = 'gemini-4-live';
const DEFAULT_DEEPSEEK_MODEL = 'deepseek-chat';
const DEFAULT_QWEN_MODEL = 'qwen3:0.6b';
const LOCAL_QWEN_CANDIDATES: ReadonlyArray<{ base: string; chatUrl: string; modelsUrl: string; label: string }> = [
  {
    base: 'http://127.0.0.1:11434',
    chatUrl: 'http://127.0.0.1:11434/v1/chat/completions',
    modelsUrl: 'http://127.0.0.1:11434/v1/models',
    label: 'Ollama local (127.0.0.1:11434)',
  },
  {
    base: 'http://127.0.0.1:8080',
    chatUrl: 'http://127.0.0.1:8080/v1/chat/completions',
    modelsUrl: 'http://127.0.0.1:8080/v1/models',
    label: 'llama.cpp local (127.0.0.1:8080)',
  },
];

const HARNESS_SYSTEM_PROMPT = `Você é o engenheiro sênior do Harness multi-modelo do Liebert Vision (especialista em nobreaks Vertiv/Liebert, Delbras/Kstar, APC, Eaton, Huawei, NHS/SMS, quadros QDC 380V e switches de rede Cisco, Aruba/HPE, Huawei, UniFi, MikroTik).
Responda SEMPRE em português do Brasil (pt-BR), de forma direta, técnica e natural tanto para leitura quanto para síntese de voz (TTS).
Regras obrigatórias:
- Nunca invente medições, códigos de alarme, dimensões ou valores não informados.
- Se não houver medição física (multímetro True-RMS, fasímetro, DDM óptico ou log CLI), diga explicitamente o que precisa ser medido.
- Inclua alertas de segurança NR-10 quando houver risco elétrico (380V, barramento DC, bypass de manutenção, arco voltaico) ou cuidado de janela/loop em switches.`;

let cachedGeminiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim().length === 0) {
    throw new Error('GEMINI_API_KEY não configurada no servidor.');
  }
  if (!cachedGeminiClient) {
    cachedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedGeminiClient;
}

function getSafeConfiguredQwenUrl(): string | null {
  const raw = process.env.QWEN_ENDPOINT_URL?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

async function probeLocalQwenEndpoint(): Promise<{ chatUrl: string; model: string; sourceLabel: string } | null> {
  const configuredModel = process.env.QWEN_MODEL?.trim();
  for (const candidate of LOCAL_QWEN_CANDIDATES) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 350);
    try {
      const resp = await fetch(candidate.modelsUrl, { signal: controller.signal });
      if (!resp.ok) continue;
      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.toLowerCase().includes('application/json')) continue;
      const payload = (await resp.json().catch(() => null)) as {
        data?: Array<{ id?: string }>;
      } | null;
      if (!payload || !Array.isArray(payload.data)) continue;
      const ids = payload.data.map((m) => m?.id?.trim()).filter((id): id is string => Boolean(id));
      if (ids.length === 0) continue;
      const matchedQwen =
        ids.find((id) => /qwen.*0[.,_]?6b/i.test(id)) ??
        ids.find((id) => /qwen/i.test(id)) ??
        ids[0];
      return {
        chatUrl: candidate.chatUrl,
        model: configuredModel || matchedQwen || DEFAULT_QWEN_MODEL,
        sourceLabel: candidate.label,
      };
    } catch {
      // Nothing valid listening on this loopback port
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

export function getHarnessStatus(): HarnessStatusResponse {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const deepseekConfigured = Boolean(process.env.DEEPSEEK_API_KEY?.trim());
  const qwenUrl = getSafeConfiguredQwenUrl();
  const deepseekModel = process.env.DEEPSEEK_MODEL?.trim() || DEFAULT_DEEPSEEK_MODEL;
  const qwenModel = process.env.QWEN_MODEL?.trim() || DEFAULT_QWEN_MODEL;

  const providers: HarnessProviderStatus[] = [
    {
      id: 'gemini',
      label: 'Gemini',
      model: GEMINI_MODEL,
      configured: geminiConfigured,
      detail: geminiConfigured
        ? 'Pronto via API no servidor'
        : 'Defina GEMINI_API_KEY em Settings > Secrets',
    },
    {
      id: 'deepseek',
      label: 'DeepSeek',
      model: deepseekModel,
      configured: deepseekConfigured,
      detail: deepseekConfigured
        ? 'Pronto via api.deepseek.com'
        : 'Defina DEEPSEEK_API_KEY no servidor para habilitar',
    },
    {
      id: 'qwen06b',
      label: 'Qwen 0.6B',
      model: qwenModel,
      configured: Boolean(qwenUrl),
      detail: qwenUrl
        ? 'Endpoint OpenAI-compatível configurado'
        : 'Defina QWEN_ENDPOINT_URL ou inicie Ollama/llama.cpp local',
    },
  ];

  return {
    providers,
    liveVoiceConfigured: geminiConfigured,
    liveVoiceModel: LIVE_VOICE_MODEL,
  };
}

export async function getHarnessStatusAsync(): Promise<HarnessStatusResponse> {
  const base = getHarnessStatus();
  if (getSafeConfiguredQwenUrl()) return base;

  const detected = await probeLocalQwenEndpoint();
  if (!detected) return base;

  return {
    ...base,
    providers: base.providers.map((p) =>
      p.id === 'qwen06b'
        ? {
            ...p,
            model: detected.model,
            configured: true,
            detail: `Detectado automaticamente em ${detected.sourceLabel}`,
          }
        : p,
    ),
  };
}

interface SimpleTurn {
  role: 'user' | 'assistant';
  text: string;
}

function formatUserMessage(prompt: string, context?: string, history?: SimpleTurn[]): string {
  const parts: string[] = [];
  if (context && context.trim().length > 0) {
    parts.push(`[Contexto ativo da inspeção]\n${context.trim()}`);
  }
  if (Array.isArray(history) && history.length > 0) {
    const recent = history.slice(-6);
    const lines = recent.map((t) => `${t.role === 'user' ? 'Técnico' : 'Assistente'}: ${t.text.slice(0, 600)}`);
    parts.push(`[Histórico recente]\n${lines.join('\n')}`);
  }
  parts.push(`[Pergunta atual]\n${prompt.trim()}`);
  return parts.join('\n\n');
}

async function runGeminiProvider(
  prompt: string,
  context?: string,
  history?: SimpleTurn[],
): Promise<HarnessProviderResult> {
  const started = Date.now();
  if (!process.env.GEMINI_API_KEY?.trim()) {
    return {
      provider: 'gemini',
      label: 'Gemini',
      model: GEMINI_MODEL,
      ok: false,
      configured: false,
      text: '',
      error: 'GEMINI_API_KEY não configurada no servidor.',
      latencyMs: 0,
    };
  }
  try {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      system_instruction: HARNESS_SYSTEM_PROMPT,
      input: formatUserMessage(prompt, context, history),
      store: false,
    });
    const text = interaction.output_text?.trim() || '';
    if (!text) {
      throw new Error('Resposta vazia retornada pelo Gemini.');
    }
    return {
      provider: 'gemini',
      label: 'Gemini',
      model: GEMINI_MODEL,
      ok: true,
      configured: true,
      text,
      latencyMs: Date.now() - started,
    };
  } catch (err) {
    return {
      provider: 'gemini',
      label: 'Gemini',
      model: GEMINI_MODEL,
      ok: false,
      configured: true,
      text: '',
      error: err instanceof Error ? err.message : 'Erro ao consultar Gemini.',
      latencyMs: Date.now() - started,
    };
  }
}

async function runOpenAiCompatibleProvider(params: {
  provider: 'deepseek' | 'qwen06b';
  label: string;
  endpointUrl: string | null;
  apiKey?: string;
  model: string;
  missingMsg: string;
  prompt: string;
  context?: string;
  history?: SimpleTurn[];
}): Promise<HarnessProviderResult> {
  const started = Date.now();
  if (!params.endpointUrl) {
    return {
      provider: params.provider,
      label: params.label,
      model: params.model,
      ok: false,
      configured: false,
      text: '',
      error: params.missingMsg,
      latencyMs: 0,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (params.apiKey) {
      headers.Authorization = `Bearer ${params.apiKey}`;
    }

    const resp = await fetch(params.endpointUrl, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: params.model,
        messages: [
          { role: 'system', content: HARNESS_SYSTEM_PROMPT },
          { role: 'user', content: formatUserMessage(params.prompt, params.context, params.history) },
        ],
        stream: false,
      }),
    });

    const data = (await resp.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string };
    };
    if (!resp.ok) {
      throw new Error(data?.error?.message || `HTTP ${resp.status} ao consultar ${params.label}.`);
    }
    const content = data?.choices?.[0]?.message?.content?.trim() || '';
    if (!content) {
      throw new Error(`Resposta vazia retornada por ${params.label}.`);
    }
    return {
      provider: params.provider,
      label: params.label,
      model: params.model,
      ok: true,
      configured: true,
      text: content,
      latencyMs: Date.now() - started,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : `Falha ao consultar ${params.label}.`;
    const msg = rawMsg.includes('aborted') ? `Tempo limite excedido ao consultar ${params.label}.` : rawMsg;
    return {
      provider: params.provider,
      label: params.label,
      model: params.model,
      ok: false,
      configured: true,
      text: '',
      error: msg,
      latencyMs: Date.now() - started,
    };
  } finally {
    clearTimeout(timeout);
  }
}

function buildTtsSummary(text: string): string {
  const plain = text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/[#*_`>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length <= 420 ? plain : `${plain.slice(0, 417).trim()}...`;
}

export async function runHarnessQuery(params: {
  mode: HarnessMode;
  prompt: string;
  context?: string;
  history?: SimpleTurn[];
}): Promise<HarnessResponse> {
  const startedAt = Date.now();
  const deepseekKey = process.env.DEEPSEEK_API_KEY?.trim() || '';
  const deepseekModel = process.env.DEEPSEEK_MODEL?.trim() || DEFAULT_DEEPSEEK_MODEL;
  const configuredQwenUrl = getSafeConfiguredQwenUrl();
  const detectedLocalQwen =
    !configuredQwenUrl && (params.mode === 'qwen06b' || params.mode === 'consensus')
      ? await probeLocalQwenEndpoint()
      : null;
  const qwenUrl = configuredQwenUrl ?? detectedLocalQwen?.chatUrl ?? null;
  const qwenModel =
    process.env.QWEN_MODEL?.trim() || detectedLocalQwen?.model || DEFAULT_QWEN_MODEL;

  const callDeepSeek = () =>
    runOpenAiCompatibleProvider({
      provider: 'deepseek',
      label: 'DeepSeek',
      endpointUrl: deepseekKey ? 'https://api.deepseek.com/chat/completions' : null,
      apiKey: deepseekKey,
      model: deepseekModel,
      missingMsg: 'DEEPSEEK_API_KEY não configurada no servidor (Settings > Secrets).',
      prompt: params.prompt,
      context: params.context,
      history: params.history,
    });

  const callQwen = () =>
    runOpenAiCompatibleProvider({
      provider: 'qwen06b',
      label: 'Qwen 0.6B',
      endpointUrl: qwenUrl,
      apiKey: process.env.QWEN_API_KEY?.trim() || undefined,
      model: qwenModel,
      missingMsg:
        'Nenhum Qwen local detectado (127.0.0.1:11434 Ollama ou :8080 llama.cpp). Inicie `ollama run qwen3:0.6b` ou defina QWEN_ENDPOINT_URL no servidor.',
      prompt: params.prompt,
      context: params.context,
      history: params.history,
    });

  let providerResults: HarnessProviderResult[] = [];

  if (params.mode === 'gemini') {
    providerResults = [await runGeminiProvider(params.prompt, params.context, params.history)];
  } else if (params.mode === 'deepseek') {
    providerResults = [await callDeepSeek()];
  } else if (params.mode === 'qwen06b') {
    providerResults = [await callQwen()];
  } else {
    // Consensus mode: run all providers in parallel and honestly report each status
    providerResults = await Promise.all([
      runGeminiProvider(params.prompt, params.context, params.history),
      callDeepSeek(),
      callQwen(),
    ]);
  }

  const succeeded = providerResults.filter((r) => r.ok);
  let finalAnswer = '';
  let consensusNote: string | undefined;

  if (succeeded.length === 0) {
    const firstErr = providerResults.map((r) => `${r.label}: ${r.error}`).join(' | ');
    throw new Error(`Nenhum provedor do harness respondeu com sucesso. ${firstErr}`);
  } else if (params.mode === 'consensus' && succeeded.length >= 2 && process.env.GEMINI_API_KEY?.trim()) {
    // Real synthesis comparing actual provider outputs
    const ai = getGeminiClient();
    const synthesisPrompt = [
      'Compare de forma objetiva e técnica as respostas reais abaixo para a mesma pergunta de campo.',
      'Destaque em português claro: (1) pontos em comum confirmados, (2) divergências ou cuidados adicionais, e (3) ação recomendada imediata.',
      `Pergunta: ${params.prompt}`,
      ...succeeded.map((r) => `--- ${r.label} (${r.model}, ${r.latencyMs} ms) ---\n${r.text}`),
    ].join('\n\n');
    try {
      const synth = await ai.interactions.create({
        model: GEMINI_MODEL,
        system_instruction: HARNESS_SYSTEM_PROMPT,
        input: synthesisPrompt,
        store: false,
      });
      finalAnswer = synth.output_text?.trim() || succeeded[0].text;
      consensusNote = `Consenso sintetizado entre ${succeeded.map((s) => s.label).join(' + ')} (${succeeded.length}/${providerResults.length} provedores ativos).`;
    } catch {
      finalAnswer = succeeded[0].text;
      consensusNote = `${succeeded.length}/${providerResults.length} provedores responderam (síntese combinada indisponível; exibindo resposta principal de ${succeeded[0].label}).`;
    }
  } else {
    finalAnswer = succeeded[0].text;
    if (params.mode === 'consensus') {
      const unavailable = providerResults
        .filter((r) => !r.ok)
        .map((r) => `${r.label} (${r.configured ? 'erro' : 'não configurado'})`)
        .join(', ');
      consensusNote = `Apenas ${succeeded[0].label} respondeu. Indisponíveis: ${unavailable}.`;
    }
  }

  const createdAt = new Date().toISOString();
  const vuc = createVucCertificate({
    domain: `infra-vision:harness-${params.mode}`,
    inputPayload: JSON.stringify({
      mode: params.mode,
      prompt: params.prompt,
      context: params.context ?? '',
    }),
    outputPayload: JSON.stringify({
      finalAnswer,
      providers: providerResults.map((p) => ({
        provider: p.provider,
        model: p.model,
        ok: p.ok,
        latencyMs: p.latencyMs,
      })),
    }),
    durationMs: Date.now() - startedAt,
    status: 'VALID',
  });

  return {
    mode: params.mode,
    finalAnswer,
    ttsSummary: buildTtsSummary(finalAnswer),
    providers: providerResults,
    consensusNote,
    createdAt,
    vuc,
  };
}
