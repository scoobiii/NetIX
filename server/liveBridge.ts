import type { Server as HttpServer } from 'node:http';
import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';

const LIVE_MODEL = 'gemini-4-live';

// Dedicated module-scope client configured with v1beta as required by Gemini Live API
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const LIVE_SYSTEM_INSTRUCTION = `Você é o engenheiro de campo por voz em tempo real (full duplex) do Liebert Vision.
Domínio: nobreaks de qualquer fabricante (Vertiv/Liebert, Delbras YDC9320H, APC, Eaton, Huawei, NHS/SMS), quadros elétricos QDC 380V e switches de rede (Cisco, Aruba/HPE, Huawei, vmPing).
Responda SEMPRE em português do Brasil (pt-BR), em frases curtas, diretas e claras para quem está em campo usando EPI.
Se não tiver uma medição real, diga que precisa medir com multímetro True-RMS, fasímetro ou CLI/DDM.
Quando houver risco elétrico, reforce brevemente o cuidado NR-10.`;

export function attachLiveVoiceBridge(server: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    try {
      const reqUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
      if (reqUrl.pathname !== '/api/live-voice') {
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws: WebSocket) => {
        wss.emit('connection', ws, request);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', async (clientWs: WebSocket) => {
    if (!process.env.GEMINI_API_KEY?.trim()) {
      clientWs.send(
        JSON.stringify({
          type: 'error',
          message: 'GEMINI_API_KEY não configurada no servidor para voz full duplex ao vivo.',
        }),
      );
      clientWs.close();
      return;
    }

    let closed = false;
    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;

    const sendSafe = (payload: Record<string, unknown>) => {
      try {
        if (clientWs.readyState === 1 /* OPEN */) {
          clientWs.send(JSON.stringify(payload));
        }
      } catch {
        // Ignore send errors on closing sockets
      }
    };

    try {
      session = await liveAi.live.connect({
        model: LIVE_MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: LIVE_SYSTEM_INSTRUCTION,
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              sendSafe({ type: 'input_transcript', text: content.inputTranscription.text });
            }
            if (content?.outputTranscription?.text) {
              sendSafe({ type: 'output_transcript', text: content.outputTranscription.text });
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendSafe({ type: 'audio', data: part.inlineData.data });
              }
            }
            if (content?.interrupted) {
              sendSafe({ type: 'interrupted' });
            }
            if (content?.turnComplete) {
              sendSafe({ type: 'turn_complete' });
            }
          },
          onerror: () => {
            sendSafe({ type: 'error', message: 'Erro na conexão de voz ao vivo com Gemini Live.' });
          },
          onclose: () => {
            if (!closed) {
              sendSafe({ type: 'closed' });
            }
          },
        },
      });

      sendSafe({ type: 'ready', model: LIVE_MODEL });
    } catch (err) {
      sendSafe({
        type: 'error',
        message: err instanceof Error ? err.message : 'Falha ao iniciar sessão Gemini Live.',
      });
      clientWs.close();
      return;
    }

    clientWs.on('message', (raw: RawData) => {
      if (!session || closed) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          audio?: string;
          text?: string;
        };
        if (msg.audio && typeof msg.audio === 'string' && msg.audio.length <= 200_000) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.text && typeof msg.text === 'string' && msg.text.trim().length > 0) {
          session.sendRealtimeInput({
            text: msg.text.trim().slice(0, 2000),
          });
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    clientWs.on('close', () => {
      closed = true;
      try {
        session?.close();
      } catch {
        // Ignore close errors
      }
    });

    clientWs.on('error', () => {
      closed = true;
      try {
        session?.close();
      } catch {
        // Ignore close errors
      }
    });
  });
}
