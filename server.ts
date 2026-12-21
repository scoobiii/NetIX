import 'dotenv/config';
import express from 'express';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { analyzeUpsMedia, diagnoseUpsAlarm } from './server/gemini.ts';
import { getHarnessStatusAsync, runHarnessQuery } from './server/harness.ts';
import { attachLiveVoiceBridge } from './server/liveBridge.ts';
import {
  createVucCertificate,
  getLatestCertificate,
  sha256Hex,
  verifyVucCertificate,
} from './server/vuc.ts';
import type {
  HarnessMode,
  PresetMediaId,
  PresetMediaItem,
  UpsDiagnosisResult,
} from './src/types/ups.ts';

const ALLOWED_HARNESS_MODES = new Set<HarnessMode>(['gemini', 'deepseek', 'qwen06b', 'consensus']);

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PUBLIC_ASSETS_DIR = path.resolve(__dirname, 'public', 'assets', 'aistudio');

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_VIDEO_MIMES = new Set(['video/mp4', 'video/webm']);
const MAX_UPLOAD_BASE64_BYTES = 14 * 1024 * 1024; // ~10.5 MB binary
const MAX_INLINE_VIDEO_BYTES = 11 * 1024 * 1024;

interface PresetDefinition {
  id: PresetMediaId;
  category: 'ups' | 'switch';
  title: string;
  shortLabel: string;
  description: string;
  filename: string;
  url: string;
  previewUrl?: string;
  posterUrl?: string;
  mimeType: string;
  kind: 'image' | 'video';
  metadataNote: string;
  defaultModelHint: string;
}

const PRESET_DEFINITIONS: PresetDefinition[] = [
  {
    id: 'delbras-plate',
    category: 'ups',
    title: 'Placa de Identificação — Delbras YDC9320H',
    shortLabel: 'Placa Delbras',
    description:
      'Etiqueta física do nobreak Delbras YDC9320H · 20 kVA · Entrada 380V · Saída 220V · 60 Hz · Série 1805780.',
    filename: 'IMG_20261220_162231_ed800844.jpg',
    url: '/assets/aistudio/IMG_20261220_162231_ed800844.jpg',
    previewUrl: '/assets/previews/delbras-plate-preview.jpg',
    mimeType: 'image/jpeg',
    kind: 'image',
    metadataNote: 'JPEG · Plaqueta metálica/adesiva + grade de ventilação',
    defaultModelHint: 'Delbras YDC9320H 20 kVA (Série 1805780)',
  },
  {
    id: 'delbras-video',
    category: 'ups',
    title: 'GPA CD1 — Delbras YDC9320H + QDC 380V (Vídeo)',
    shortLabel: 'Delbras CD1 (Vídeo)',
    description:
      'Vistoria completa com áudio: LCD exibindo NOA cod 3, 229 VAC / 66,8 Hz, bateria ±126/127 VDC (0,0 A), saída 0 VAC e quadro QDC 380V.',
    filename: 'VID_20261220_163959_d1e233dc.mp4',
    url: '/assets/aistudio/VID_20261220_163959_d1e233dc.mp4',
    posterUrl: '/assets/previews/delbras-video-poster.jpg',
    mimeType: 'video/mp4',
    kind: 'video',
    metadataNote: 'MP4 · 720×480 · 76,3 s · H.264/AAC (narrado)',
    defaultModelHint: 'Delbras YDC9320H 20 kVA (Entrada 380V / Saída 220V 60Hz)',
  },
  {
    id: 'vmping-switches',
    category: 'switch',
    title: 'vmPing — Perda nos Switches 10.131.101.16–25',
    shortLabel: 'vmPing Switches',
    description:
      'Monitoramento de 10 switches simultaneamente apresentando perda crítica de pacotes (~89,5% a 96,4%) com latência baixa (12–29 ms).',
    filename: 'IMG-20261220-WA0061_a08fe8a8.jpg',
    url: '/assets/aistudio/IMG-20261220-WA0061_a08fe8a8.jpg',
    mimeType: 'image/jpeg',
    kind: 'image',
    metadataNote: 'JPEG · Captura vmPing (18:33:34–18:33:36)',
    defaultModelHint: 'Switches CD1965 (10.131.101.16 a 10.131.101.25)',
  },
  {
    id: 'inventory-cd1965',
    category: 'switch',
    title: 'Inventário Telecom CD1965 — Mercearia Seca',
    shortLabel: 'Inventário CD1965',
    description:
      'Mapeamento IP × Rua × Hostname (SWA-CD01-Rxx-xxx) informado para atendimento em campo.',
    filename: 'Screenshot_20261220-171705_d351463d.png',
    url: '/assets/aistudio/Screenshot_20261220-171705_d351463d.png',
    mimeType: 'image/png',
    kind: 'image',
    metadataNote: 'PNG · Lista de switches CD1965',
    defaultModelHint: 'Inventário SWA-CD01 (Mercearia Seca / Rua 72/73)',
  },
  {
    id: 'gxt5-manual',
    category: 'ups',
    title: 'Manual Liebert GXT5 (8–10 kVA)',
    shortLabel: 'Manual GXT5',
    description:
      'Quick Installation Guide oficial — GXT5-8000/10KIRT5UXL com diagrama traseiro (#1 a #17), disjuntores, bypass de manutenção e bornes.',
    filename: 'IMG_20261220_155436_547fbb36.jpg',
    url: '/assets/aistudio/IMG_20261220_155436_547fbb36.jpg',
    previewUrl: '/assets/previews/gxt5-manual-preview.jpg',
    mimeType: 'image/jpeg',
    kind: 'image',
    metadataNote: 'JPEG · Documento físico fotografado em campo',
    defaultModelHint: 'Liebert GXT5-8000/10KIRT5UXL',
  },
  {
    id: 'field-video',
    category: 'ups',
    title: 'Instalação Sala Elétrica (Vídeo Curto)',
    shortLabel: 'Sala Elétrica (Vídeo)',
    description:
      'Gravação real em sala elétrica com gabinete UPS preto, unidade de bateria auxiliar e aviso de arco voltaico (NR-10) no quadro superior.',
    filename: 'VID-20261220-WA0028_14d56f72.mp4',
    url: '/assets/aistudio/VID-20261220-WA0028_14d56f72.mp4',
    posterUrl: '/assets/previews/field-video-poster.jpg',
    mimeType: 'video/mp4',
    kind: 'video',
    metadataNote: 'MP4 · 576×1024 · 5,74 s · H.264/AAC (pico -14,0 dB)',
    defaultModelHint: 'UPS em sala elétrica (verificar placa/display)',
  },
];

function resolveSafePresetPath(filename: string): string {
  const resolved = path.resolve(PUBLIC_ASSETS_DIR, filename);
  if (!resolved.startsWith(PUBLIC_ASSETS_DIR + path.sep)) {
    throw new Error('Acesso a caminho de arquivo fora do diretório permitido.');
  }
  return resolved;
}

function getPresetById(id: string): PresetDefinition | null {
  return PRESET_DEFINITIONS.find((item) => item.id === id) ?? null;
}

let cachedPresetMetadata: PresetMediaItem[] | null = null;

function loadPresetMetadata(): PresetMediaItem[] {
  if (cachedPresetMetadata) return cachedPresetMetadata;
  const items: PresetMediaItem[] = [];
  for (const def of PRESET_DEFINITIONS) {
    try {
      const fullPath = resolveSafePresetPath(def.filename);
      if (!fs.existsSync(fullPath)) continue;
      const buf = fs.readFileSync(fullPath);
      items.push({
        id: def.id,
        category: def.category,
        title: def.title,
        shortLabel: def.shortLabel,
        description: def.description,
        url: def.url,
        previewUrl: def.previewUrl,
        posterUrl: def.posterUrl,
        filename: def.filename,
        mimeType: def.mimeType,
        kind: def.kind,
        bytes: buf.byteLength,
        sha256: sha256Hex(buf),
        metadataNote: def.metadataNote,
        defaultModelHint: def.defaultModelHint,
      });
    } catch {
      // Skip unreadable presets
    }
  }
  cachedPresetMetadata = items;
  return items;
}

/**
 * Compresses oversized local preset video files (> 11 MB) to a compact MP4 preserving audio
 * so inline multimodal Gemini analysis works reliably without exceeding payload caps.
 */
async function compressVideoForInlineAnalysis(sourcePath: string): Promise<Buffer> {
  const tmpOut = path.join(os.tmpdir(), `lv-comp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.mp4`);
  try {
    await execFileAsync('ffmpeg', [
      '-y',
      '-i',
      sourcePath,
      '-vf',
      'scale=480:-2,fps=4',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '32',
      '-c:a',
      'aac',
      '-ac',
      '1',
      '-b:a',
      '32k',
      '-movflags',
      '+faststart',
      tmpOut,
    ]);
    return fs.readFileSync(tmpOut);
  } finally {
    try {
      if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
    } catch {
      // Ignore cleanup errors
    }
  }
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16mb' }));

// Security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Serve static assets (including byte-range streaming for MP4 on mobile) directly from public/assets
app.use(
  '/assets',
  express.static(path.resolve(__dirname, 'public', 'assets'), {
    maxAge: '1h',
    etag: true,
    acceptRanges: true,
  }),
);

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    node: process.version,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0),
  });
});

app.get('/api/media/presets', (_req, res) => {
  const presets = loadPresetMetadata();
  res.json({ presets });
});

app.post('/api/analyze-ups', async (req, res) => {
  const startedAt = Date.now();
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const presetId = typeof body.presetId === 'string' ? body.presetId.trim() : '';
    const rawDataBase64 = typeof body.dataBase64 === 'string' ? body.dataBase64.trim() : '';
    const requestedMime = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
    const modelHint = typeof body.modelHint === 'string' ? body.modelHint.trim().slice(0, 140) : undefined;
    const symptoms = typeof body.symptoms === 'string' ? body.symptoms.trim().slice(0, 1500) : undefined;
    const isCrop = body.isCrop === true;
    const customFilename = typeof body.filename === 'string' ? body.filename.trim().slice(0, 120) : '';

    let mediaBuffer: Buffer;
    let hashSourceBuffer: Buffer;
    let mimeType: string;
    let mediaKind: 'image' | 'video';
    let filename: string;

    if (presetId && !rawDataBase64) {
      const preset = getPresetById(presetId);
      if (!preset) {
        res.status(400).json({ error: 'Preset de mídia inválido.' });
        return;
      }
      const fullPath = resolveSafePresetPath(preset.filename);
      if (!fs.existsSync(fullPath)) {
        res.status(404).json({ error: 'Arquivo de mídia preset não encontrado no servidor.' });
        return;
      }
      const originalBuf = fs.readFileSync(fullPath);
      hashSourceBuffer = originalBuf;
      if (preset.kind === 'video' && originalBuf.byteLength > MAX_INLINE_VIDEO_BYTES) {
        try {
          mediaBuffer = await compressVideoForInlineAnalysis(fullPath);
        } catch {
          res.status(413).json({
            error:
              'Vídeo maior que 11 MB para envio direto. Pause no frame do LCD, quadro ou falha e clique em "Analisar frame".',
          });
          return;
        }
      } else {
        mediaBuffer = originalBuf;
      }
      mimeType = preset.mimeType;
      mediaKind = preset.kind;
      filename = preset.filename;
    } else if (rawDataBase64) {
      if (rawDataBase64.length > MAX_UPLOAD_BASE64_BYTES) {
        res.status(413).json({ error: 'Arquivo excede o limite máximo permitido (~10 MB). Use "Analisar frame" em vídeos grandes.' });
        return;
      }
      const cleaned = rawDataBase64.replace(/^data:[^;]+;base64,/, '');
      if (ALLOWED_IMAGE_MIMES.has(requestedMime)) {
        mediaKind = 'image';
        mimeType = requestedMime;
      } else if (ALLOWED_VIDEO_MIMES.has(requestedMime)) {
        mediaKind = 'video';
        mimeType = requestedMime;
      } else {
        res.status(400).json({ error: 'Formato de mídia não suportado. Use JPEG, PNG, WebP, MP4 ou WebM.' });
        return;
      }
      mediaBuffer = Buffer.from(cleaned, 'base64');
      hashSourceBuffer = mediaBuffer;
      if (mediaBuffer.byteLength === 0) {
        res.status(400).json({ error: 'Conteúdo base64 vazio ou inválido.' });
        return;
      }
      filename = customFilename || (mediaKind === 'video' ? 'video-captura.mp4' : 'imagem-equipamento.jpg');
    } else {
      res.status(400).json({ error: 'Informe um preset válido ou envie uma imagem/vídeo para análise.' });
      return;
    }

    const analysis = await analyzeUpsMedia({
      mediaBase64: mediaBuffer.toString('base64'),
      mimeType,
      mediaKind,
      filename,
      modelHint,
      symptoms,
      isCrop,
    });

    const analyzedAt = new Date().toISOString();
    const durationMs = Date.now() - startedAt;
    const inputDigestMaterial = Buffer.concat([
      hashSourceBuffer,
      Buffer.from(`|${modelHint ?? ''}|${symptoms ?? ''}|${isCrop ? 'crop' : 'full'}`, 'utf8'),
    ]);
    const outputJson = JSON.stringify(analysis);
    const vuc = createVucCertificate({
      domain: mediaKind === 'video' ? 'infra-vision:video-mask-detect' : 'infra-vision:image-mask-detect',
      inputPayload: inputDigestMaterial,
      outputPayload: outputJson,
      durationMs,
      status: 'VALID',
    });

    const result: UpsDiagnosisResult = {
      analysisId: `diag-${vuc.vuc_id.slice(4)}`,
      ...analysis,
      sourceMediaName: filename,
      mediaKind,
      analyzedAt,
      vuc,
    };

    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro interno ao processar análise visual.';
    const status = message.includes('GEMINI_API_KEY') ? 503 : 500;
    res.status(status).json({ error: message });
  }
});

app.post('/api/diagnose-alarm', async (req, res) => {
  const startedAt = Date.now();
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const family = typeof body.family === 'string' ? body.family.trim().slice(0, 100) : '';
    const alarmCode = typeof body.alarmCode === 'string' ? body.alarmCode.trim().slice(0, 100) : '';
    const symptoms = typeof body.symptoms === 'string' ? body.symptoms.trim().slice(0, 1800) : '';

    if (!alarmCode && !symptoms) {
      res.status(400).json({ error: 'Informe um código de alarme, métrica ou descreva os sintomas observados.' });
      return;
    }

    const analysis = await diagnoseUpsAlarm({ family, alarmCode, symptoms });
    const analyzedAt = new Date().toISOString();
    const durationMs = Date.now() - startedAt;

    const vuc = createVucCertificate({
      domain: 'infra-vision:alarm-diagnosis',
      inputPayload: JSON.stringify({ family, alarmCode, symptoms }),
      outputPayload: JSON.stringify(analysis),
      durationMs,
      status: 'VALID',
    });

    const result: UpsDiagnosisResult = {
      analysisId: `alm-${vuc.vuc_id.slice(4)}`,
      ...analysis,
      sourceMediaName: alarmCode ? `Código ${alarmCode}` : 'Consulta por sintoma',
      mediaKind: 'text',
      analyzedAt,
      vuc,
    };

    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro interno ao diagnosticar alarme.';
    const status = message.includes('GEMINI_API_KEY') ? 503 : 500;
    res.status(status).json({ error: message });
  }
});

app.get('/api/harness/status', async (_req, res) => {
  try {
    const status = await getHarnessStatusAsync();
    res.json(status);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao consultar status do harness.';
    res.status(500).json({ error: msg });
  }
});

app.post('/api/harness/chat', async (req, res) => {
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const rawMode = typeof body.mode === 'string' ? body.mode.trim() : 'gemini';
    if (!ALLOWED_HARNESS_MODES.has(rawMode as HarnessMode)) {
      res.status(400).json({ error: 'Modo do harness inválido. Use gemini, deepseek, qwen06b ou consensus.' });
      return;
    }
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 4000) : '';
    if (!prompt) {
      res.status(400).json({ error: 'Informe uma pergunta ou comando técnico para o harness.' });
      return;
    }
    const context = typeof body.context === 'string' ? body.context.trim().slice(0, 6000) : undefined;
    const rawHistory = Array.isArray(body.history) ? body.history : [];
    const history = rawHistory
      .slice(-6)
      .filter(
        (item): item is { role: 'user' | 'assistant'; text: string } =>
          Boolean(item) &&
          typeof item === 'object' &&
          ((item as Record<string, unknown>).role === 'user' ||
            (item as Record<string, unknown>).role === 'assistant') &&
          typeof (item as Record<string, unknown>).text === 'string',
      )
      .map((item) => ({
        role: item.role,
        text: item.text.trim().slice(0, 800),
      }))
      .filter((item) => item.text.length > 0);

    const response = await runHarnessQuery({
      mode: rawMode as HarnessMode,
      prompt,
      context,
      history,
    });

    res.json(response);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Falha ao executar consulta no harness.';
    const status = message.includes('não configurad') || message.includes('Nenhum provedor') ? 503 : 500;
    res.status(status).json({ error: message });
  }
});

app.get('/api/vuc/latest-proof', (_req, res) => {
  const cert = getLatestCertificate();
  if (!cert) {
    res.status(404).json({
      error: 'Nenhum certificado VUC emitido nesta sessão ainda. Execute uma análise para gerar a primeira prova.',
    });
    return;
  }
  res.json(cert);
});

app.post('/api/vuc/formal-verify', (req, res) => {
  const payload = req.body && typeof req.body === 'object' ? req.body : {};
  const verification = verifyVucCertificate(payload);
  res.status(verification.hashes_well_formed ? 200 : 400).json(verification);
});

const port = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const httpServer = http.createServer(app);
  attachLiveVoiceBridge(httpServer);

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Liebert Vision server listening on http://localhost:${port} (${isProd ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exitCode = 1;
});
