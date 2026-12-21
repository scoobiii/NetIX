import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Mic,
  MicOff,
  Radio,
  RefreshCw,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  HarnessMode,
  HarnessResponse,
  HarnessStatusResponse,
  HarnessTurnMessage,
  VucCertificate,
} from '../types/ups.ts';
import { formatDateTimeBr, speakPtBr, stopSpeaking } from '../utils/helpers.ts';

interface SpeechRecognitionResultItem {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionResultItem;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function downsampleTo16k(input: Float32Array, inputSampleRate: number): Int16Array {
  const targetRate = 16000;
  if (inputSampleRate === targetRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputSampleRate / targetRate;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Int16Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count++;
    }
    const sample = count > 0 ? sum / count : input[Math.min(start, input.length - 1)] ?? 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  return out;
}

function int16ToBase64(pcm16: Int16Array): string {
  const bytes = new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(new ArrayBuffer(len));
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const samples = Math.floor(bytes.byteLength / 2);
  const out = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

function makeMsgId(): string {
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

const MODE_OPTIONS: ReadonlyArray<{ id: HarnessMode; label: string; shortNote: string }> = [
  { id: 'gemini', label: 'Gemini', shortNote: 'Nuvem · Live Full Duplex' },
  { id: 'deepseek', label: 'DeepSeek', shortNote: 'API compatível OpenAI' },
  { id: 'qwen06b', label: 'Qwen 0.6B', shortNote: 'Endpoint local / Ollama' },
  { id: 'consensus', label: 'Consenso', shortNote: 'Paralelo + síntese' },
];

const QUICK_PROMPTS = [
  'Explique o alarme NOA cod 3 no Delbras YDC9320H com entrada 229 VAC, 66,8 Hz e saída 0 VAC.',
  'O vmPing mostra 90% a 96% de perda simultânea nos 10 switches do CD1965 com RTT de 12 a 29 ms. O que checar primeiro?',
  'Qual a sequência segura NR-10 para transferir um Liebert GXT5 10 kVA para bypass de manutenção?',
  'Quais medições físicas devo fazer no QDC 380V antes de religar o retificador?',
];

const VIA_LABELS: Record<HarnessTurnMessage['via'], string> = {
  texto: 'Texto',
  voz_normal: 'Voz normal',
  full_duplex_live: 'Full Duplex Live',
  full_duplex_stt: 'Full Duplex STT/TTS',
};

interface HarnessVoicePanelProps {
  activeContextSummary: string;
  onVucIssued: (vuc: VucCertificate) => void;
  onOpenVerify: () => void;
}

type VoiceState = 'idle' | 'ptt_listening' | 'duplex_live_connecting' | 'duplex_live_active' | 'duplex_stt_active';

export function HarnessVoicePanel({
  activeContextSummary,
  onVucIssued,
  onOpenVerify,
}: HarnessVoicePanelProps) {
  const [status, setStatus] = useState<HarnessStatusResponse | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [mode, setMode] = useState<HarnessMode>('gemini');
  const [includeContext, setIncludeContext] = useState(true);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [messages, setMessages] = useState<HarnessTurnMessage[]>([]);

  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [liveAssistantDraft, setLiveAssistantDraft] = useState('');
  const [micLevelPct, setMicLevelPct] = useState(0);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);

  // Refs used inside audio/WebSocket/speech callbacks to avoid stale closures
  const modeRef = useRef<HarnessMode>(mode);
  const includeContextRef = useRef<boolean>(includeContext);
  const activeContextRef = useRef<string>(activeContextSummary);
  const autoSpeakRef = useRef<boolean>(autoSpeak);
  const messagesRef = useRef<HarnessTurnMessage[]>(messages);
  const isSendingRef = useRef<boolean>(isSending);

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inAudioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const outAudioCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const liveUserBufRef = useRef<string>('');
  const liveAssistantBufRef = useRef<string>('');
  const liveActiveRef = useRef<boolean>(false);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const duplexSttActiveRef = useRef<boolean>(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const sendQueryRef = useRef<(text: string, via: HarnessTurnMessage['via'], speakAnswer: boolean) => Promise<void>>(
    async () => undefined,
  );

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    includeContextRef.current = includeContext;
  }, [includeContext]);
  useEffect(() => {
    activeContextRef.current = activeContextSummary;
  }, [activeContextSummary]);
  useEffect(() => {
    autoSpeakRef.current = autoSpeak;
  }, [autoSpeak]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  useEffect(() => {
    isSendingRef.current = isSending;
  }, [isSending]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
  }, [messages, interimTranscript, liveAssistantDraft]);

  const [isRefreshingStatus, setIsRefreshingStatus] = useState(false);

  const refreshStatus = useCallback(() => {
    setIsRefreshingStatus(true);
    fetch('/api/harness/status')
      .then(async (r) => {
        if (!r.ok) {
          throw new Error(`HTTP ${r.status}`);
        }
        return (await r.json()) as HarnessStatusResponse;
      })
      .then((data) => {
        setStatus(data);
        setStatusError(null);
      })
      .catch(() => {
        setStatusError(
          'Não foi possível consultar /api/harness/status. Se o servidor foi atualizado agora, recarregue o ambiente.',
        );
      })
      .finally(() => {
        setIsRefreshingStatus(false);
      });
  }, []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  const stopScheduledPlayback = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    activeSourcesRef.current = [];
    if (outAudioCtxRef.current) {
      nextStartTimeRef.current = outAudioCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  }, []);

  const flushLiveBuffersToHistory = useCallback(() => {
    const userTxt = liveUserBufRef.current.trim();
    const assistantTxt = liveAssistantBufRef.current.trim();
    const now = new Date().toISOString();
    const toAppend: HarnessTurnMessage[] = [];
    if (userTxt) {
      toAppend.push({
        id: makeMsgId(),
        role: 'user',
        text: userTxt,
        mode: 'gemini',
        timestamp: now,
        via: 'full_duplex_live',
      });
    }
    if (assistantTxt) {
      toAppend.push({
        id: makeMsgId(),
        role: 'assistant',
        text: assistantTxt,
        mode: 'gemini',
        timestamp: now,
        via: 'full_duplex_live',
      });
    }
    if (toAppend.length > 0) {
      setMessages((prev) => [...prev, ...toAppend]);
    }
    liveUserBufRef.current = '';
    liveAssistantBufRef.current = '';
    setInterimTranscript('');
    setLiveAssistantDraft('');
  }, []);

  const stopAllVoice = useCallback(() => {
    liveActiveRef.current = false;
    duplexSttActiveRef.current = false;

    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.abort();
      } catch {
        // Ignore abort errors
      }
      recognitionRef.current = null;
    }

    flushLiveBuffersToHistory();

    if (processorRef.current) {
      try {
        processorRef.current.onaudioprocess = null;
        processorRef.current.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      processorRef.current = null;
    }

    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      sourceNodeRef.current = null;
    }

    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore stop errors
        }
      }
      micStreamRef.current = null;
    }

    if (inAudioCtxRef.current) {
      try {
        void inAudioCtxRef.current.close();
      } catch {
        // Ignore close errors
      }
      inAudioCtxRef.current = null;
    }

    stopScheduledPlayback();

    if (outAudioCtxRef.current) {
      try {
        void outAudioCtxRef.current.close();
      } catch {
        // Ignore close errors
      }
      outAudioCtxRef.current = null;
    }

    if (wsRef.current) {
      try {
        wsRef.current.onclose = null;
        wsRef.current.onmessage = null;
        wsRef.current.onerror = null;
        wsRef.current.close();
      } catch {
        // Ignore close errors
      }
      wsRef.current = null;
    }

    stopSpeaking();
    setSpeakingMsgId(null);
    setMicLevelPct(0);
    setInterimTranscript('');
    setLiveAssistantDraft('');
    setVoiceState('idle');
  }, [flushLiveBuffersToHistory, stopScheduledPlayback]);

  useEffect(() => {
    return () => {
      stopAllVoice();
    };
  }, [stopAllVoice]);

  const sendQuery = useCallback(
    async (text: string, via: HarnessTurnMessage['via'], speakAnswer: boolean) => {
      const cleaned = text.trim();
      if (!cleaned || isSendingRef.current) return;

      setErrorMessage(null);
      const currentMode = modeRef.current;
      const userMsg: HarnessTurnMessage = {
        id: makeMsgId(),
        role: 'user',
        text: cleaned,
        mode: currentMode,
        timestamp: new Date().toISOString(),
        via,
      };
      const priorHistory = messagesRef.current.slice(-6).map((m) => ({
        role: m.role,
        text: m.text,
      }));

      setMessages((prev) => [...prev, userMsg]);
      setIsSending(true);
      isSendingRef.current = true;

      try {
        const resp = await fetch('/api/harness/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: currentMode,
            prompt: cleaned,
            context:
              includeContextRef.current && activeContextRef.current.trim().length > 0
                ? activeContextRef.current.trim()
                : undefined,
            history: priorHistory,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as HarnessResponse & { error?: string };
        if (!resp.ok) {
          throw new Error(data.error || `HTTP ${resp.status} ao consultar o harness.`);
        }

        const assistantMsg: HarnessTurnMessage = {
          id: makeMsgId(),
          role: 'assistant',
          text: data.finalAnswer,
          mode: data.mode,
          timestamp: data.createdAt,
          via,
          providers: data.providers,
          consensusNote: data.consensusNote,
          vucId: data.vuc?.vuc_id,
        };
        setMessages((prev) => [...prev, assistantMsg]);
        if (data.vuc) {
          onVucIssued(data.vuc);
        }

        if (speakAnswer && data.ttsSummary) {
          setSpeakingMsgId(assistantMsg.id);
          const started = speakPtBr(data.ttsSummary, () => {
            setSpeakingMsgId((curr) => (curr === assistantMsg.id ? null : curr));
          });
          if (!started) {
            setSpeakingMsgId(null);
          }
        }
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Erro inesperado ao consultar o harness.');
      } finally {
        setIsSending(false);
        isSendingRef.current = false;
      }
    },
    [onVucIssued],
  );

  useEffect(() => {
    sendQueryRef.current = sendQuery;
  }, [sendQuery]);

  const handleModeChange = (nextMode: HarnessMode) => {
    if (nextMode === mode) return;
    if (voiceState !== 'idle') {
      stopAllVoice();
    }
    setMode(nextMode);
    setErrorMessage(null);
  };

  const handleTextSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = inputText.trim();
    if (!text || isSending) return;
    setInputText('');
    void sendQuery(text, 'texto', autoSpeak);
  };

  // Turn-based push-to-talk (Voz normal)
  const startNormalVoice = () => {
    setErrorMessage(null);
    if (voiceState === 'ptt_listening') {
      recognitionRef.current?.stop();
      return;
    }
    if (voiceState !== 'idle') {
      stopAllVoice();
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setErrorMessage(
        'Reconhecimento de voz não suportado neste navegador. Use Chrome/Edge no Android ou desktop, ou digite no campo abaixo.',
      );
      return;
    }
    stopSpeaking();
    setSpeakingMsgId(null);
    setInterimTranscript('');

    const rec = new Ctor();
    rec.lang = 'pt-BR';
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let finalCaptured = '';

    rec.onstart = () => setVoiceState('ptt_listening');
    rec.onresult = (ev) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const chunk = ev.results[i][0]?.transcript ?? '';
        if (ev.results[i].isFinal) {
          finalCaptured += `${chunk} `;
        } else {
          interim += chunk;
        }
      }
      setInterimTranscript((finalCaptured + interim).trim());
    };
    rec.onerror = (ev) => {
      if (ev.error && ev.error !== 'no-speech' && ev.error !== 'aborted') {
        setErrorMessage(`Erro no microfone (${ev.error}). Verifique a permissão de áudio no navegador.`);
      }
      setVoiceState('idle');
    };
    rec.onend = () => {
      recognitionRef.current = null;
      setVoiceState('idle');
      const phrase = finalCaptured.trim();
      setInterimTranscript('');
      if (phrase) {
        void sendQueryRef.current(phrase, 'voz_normal', true);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      recognitionRef.current = null;
      setVoiceState('idle');
      setErrorMessage('Não foi possível iniciar o microfone neste navegador.');
    }
  };

  // Continuous hands-free STT/TTS with barge-in (used for DeepSeek, Qwen 0.6B, Consenso, or Gemini fallback)
  const startDuplexSttFallback = () => {
    setErrorMessage(null);
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setErrorMessage(
        'Full Duplex STT/TTS indisponível neste navegador porque SpeechRecognition não está presente.',
      );
      return;
    }

    duplexSttActiveRef.current = true;
    setVoiceState('duplex_stt_active');
    setInterimTranscript('');

    const launchCycle = () => {
      if (!duplexSttActiveRef.current) return;
      const rec = new Ctor();
      rec.lang = 'pt-BR';
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onspeechstart = () => {
        // Real barge-in: interrupt active TTS when the technician begins speaking
        stopSpeaking();
        setSpeakingMsgId(null);
      };

      rec.onresult = (ev) => {
        let interim = '';
        let finalChunk = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const t = ev.results[i][0]?.transcript ?? '';
          if (ev.results[i].isFinal) {
            finalChunk += `${t} `;
          } else {
            interim += t;
          }
        }
        if (interim.trim().length >= 2) {
          stopSpeaking();
          setSpeakingMsgId(null);
        }
        setInterimTranscript(interim.trim());
        const finalized = finalChunk.trim();
        if (finalized) {
          setInterimTranscript('');
          void sendQueryRef.current(finalized, 'full_duplex_stt', true);
        }
      };

      rec.onerror = (ev) => {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          setErrorMessage('Permissão de microfone negada. Habilite o microfone nas configurações do navegador.');
          duplexSttActiveRef.current = false;
          setVoiceState('idle');
        }
      };

      rec.onend = () => {
        if (!duplexSttActiveRef.current) {
          recognitionRef.current = null;
          setVoiceState('idle');
          return;
        }
        setTimeout(() => {
          if (duplexSttActiveRef.current) {
            launchCycle();
          }
        }, 250);
      };

      recognitionRef.current = rec;
      try {
        rec.start();
      } catch {
        duplexSttActiveRef.current = false;
        setVoiceState('idle');
        setErrorMessage('Não foi possível manter o microfone contínuo ativo.');
      }
    };

    launchCycle();
  };

  // Real Gemini Live bidirectional WebSocket PCM 16kHz -> 24kHz full duplex
  const startGeminiLiveDuplex = async () => {
    setErrorMessage(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMessage('Captura de áudio não suportada neste contexto. Use HTTPS ou localhost.');
      return;
    }

    stopSpeaking();
    setSpeakingMsgId(null);
    setVoiceState('duplex_live_connecting');
    liveActiveRef.current = true;
    liveUserBufRef.current = '';
    liveAssistantBufRef.current = '';

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });

      if (!liveActiveRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      micStreamRef.current = stream;

      const outCtx = new AudioContext({ sampleRate: 24000 });
      if (outCtx.state === 'suspended') {
        await outCtx.resume();
      }
      outAudioCtxRef.current = outCtx;
      nextStartTimeRef.current = outCtx.currentTime;

      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${wsProto}//${window.location.host}/api/live-voice`);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        if (!liveActiveRef.current) return;
        try {
          const msg = JSON.parse(String(event.data)) as {
            type?: string;
            data?: string;
            text?: string;
            message?: string;
          };

          if (msg.type === 'ready') {
            setVoiceState('duplex_live_active');
            // Push active inspection context once when the live session connects
            if (includeContextRef.current && activeContextRef.current.trim().length > 0) {
              ws.send(
                JSON.stringify({
                  text: `Contexto ativo da inspeção (responda apenas quando eu perguntar algo, ou confirme brevemente): ${activeContextRef.current.trim().slice(0, 1200)}`,
                }),
              );
            }
          } else if (msg.type === 'input_transcript' && msg.text) {
            liveUserBufRef.current += msg.text;
            setInterimTranscript(liveUserBufRef.current.trim());
          } else if (msg.type === 'output_transcript' && msg.text) {
            liveAssistantBufRef.current += msg.text;
            setLiveAssistantDraft(liveAssistantBufRef.current.trim());
          } else if (msg.type === 'audio' && msg.data && outAudioCtxRef.current) {
            const floatSamples = base64Pcm16ToFloat32(msg.data);
            if (floatSamples.length > 0) {
              const ctx = outAudioCtxRef.current;
              const buf = ctx.createBuffer(1, floatSamples.length, 24000);
              buf.copyToChannel(floatSamples, 0);
              const src = ctx.createBufferSource();
              src.buffer = buf;
              src.connect(ctx.destination);
              const startAt = Math.max(ctx.currentTime, nextStartTimeRef.current);
              src.start(startAt);
              nextStartTimeRef.current = startAt + buf.duration;
              activeSourcesRef.current.push(src);
              src.onended = () => {
                activeSourcesRef.current = activeSourcesRef.current.filter((item) => item !== src);
              };
            }
          } else if (msg.type === 'interrupted') {
            stopScheduledPlayback();
            if (liveAssistantBufRef.current.trim()) {
              liveAssistantBufRef.current += ' [interrompido]';
              setLiveAssistantDraft(liveAssistantBufRef.current.trim());
            }
          } else if (msg.type === 'turn_complete') {
            flushLiveBuffersToHistory();
          } else if (msg.type === 'error') {
            setErrorMessage(msg.message || 'Erro na sessão full duplex Gemini Live.');
            stopAllVoice();
          } else if (msg.type === 'closed') {
            stopAllVoice();
          }
        } catch {
          // Ignore malformed WS frames
        }
      };

      ws.onerror = () => {
        if (liveActiveRef.current) {
          setErrorMessage(
            'Não foi possível abrir o WebSocket /api/live-voice. Verifique se GEMINI_API_KEY está configurada e se o servidor foi reiniciado após o build.',
          );
          stopAllVoice();
        }
      };

      ws.onclose = () => {
        if (liveActiveRef.current) {
          stopAllVoice();
        }
      };

      const inCtx = new AudioContext({ sampleRate: 16000 });
      if (inCtx.state === 'suspended') {
        await inCtx.resume();
      }
      inAudioCtxRef.current = inCtx;

      const sourceNode = inCtx.createMediaStreamSource(stream);
      sourceNodeRef.current = sourceNode;
      const processor = inCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      processor.onaudioprocess = (ev) => {
        if (!liveActiveRef.current) return;
        const channel = ev.inputBuffer.getChannelData(0);
        let sumSq = 0;
        for (let i = 0; i < channel.length; i++) {
          sumSq += channel[i] * channel[i];
        }
        const rms = Math.sqrt(sumSq / channel.length);
        setMicLevelPct(Math.min(100, Math.round(rms * 360)));

        const sock = wsRef.current;
        if (sock && sock.readyState === WebSocket.OPEN) {
          const pcm16 = downsampleTo16k(channel, inCtx.sampleRate);
          sock.send(JSON.stringify({ audio: int16ToBase64(pcm16) }));
        }
      };

      sourceNode.connect(processor);
      processor.connect(inCtx.destination);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? `Falha ao iniciar microfone full duplex: ${err.message}`
          : 'Falha ao iniciar áudio full duplex.',
      );
      stopAllVoice();
    }
  };

  const toggleFullDuplex = () => {
    if (
      voiceState === 'duplex_live_active' ||
      voiceState === 'duplex_live_connecting' ||
      voiceState === 'duplex_stt_active'
    ) {
      stopAllVoice();
      return;
    }
    if (voiceState !== 'idle') {
      stopAllVoice();
    }

    if (mode === 'gemini' && status?.liveVoiceConfigured !== false) {
      void startGeminiLiveDuplex();
    } else {
      startDuplexSttFallback();
    }
  };

  const usesLiveWs = mode === 'gemini' && status?.liveVoiceConfigured !== false;
  const isDuplexActive =
    voiceState === 'duplex_live_active' ||
    voiceState === 'duplex_live_connecting' ||
    voiceState === 'duplex_stt_active';

  const replayMessage = (msg: HarnessTurnMessage) => {
    if (speakingMsgId === msg.id) {
      stopSpeaking();
      setSpeakingMsgId(null);
      return;
    }
    setSpeakingMsgId(msg.id);
    const ok = speakPtBr(msg.text.slice(0, 600), () => {
      setSpeakingMsgId((curr) => (curr === msg.id ? null : curr));
    });
    if (!ok) {
      setSpeakingMsgId(null);
      setErrorMessage('Síntese de voz (Web Speech API) indisponível neste navegador.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Section Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
            Harness Multi-Modelo e Voz
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Interação técnica via texto, voz normal (turno a turno) ou full duplex com Gemini, DeepSeek, Qwen 0.6B e modo Consenso com prova VUC.
          </p>
        </div>

        {/* Engine segmented selector */}
        <div
          role="radiogroup"
          aria-label="Selecionar motor do Harness"
          className="inline-flex items-center p-1 bg-slate-200/80 dark:bg-slate-800 rounded-md shrink-0 overflow-x-auto"
        >
          {MODE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={mode === opt.id}
              onClick={() => handleModeChange(opt.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === opt.id
                  ? 'bg-white dark:bg-[#0E1420] text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Unboxed provider availability row (no pills, no API key inputs) */}
      <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded-lg px-4 py-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
            {status ? (
              status.providers.map((p) => (
                <div key={p.id} className="flex items-center gap-1.5" title={p.detail}>
                  <span
                    className={
                      p.configured
                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                        : 'text-slate-400 dark:text-slate-500'
                    }
                    aria-hidden="true"
                  >
                    {p.configured ? '●' : '○'}
                  </span>
                  <span className="font-medium text-slate-800 dark:text-slate-200">{p.label}</span>
                  <span className="font-mono text-slate-500 dark:text-slate-400">{p.model}</span>
                  <span className="text-slate-500 dark:text-slate-400">
                    ({p.configured ? 'ativo' : 'não configurado'})
                  </span>
                </div>
              ))
            ) : (
              <span className="text-slate-500 dark:text-slate-400">
                {statusError ?? 'Consultando disponibilidade dos provedores...'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={refreshStatus}
              disabled={isRefreshingStatus}
              className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-50 cursor-pointer"
              title="Reverificar disponibilidade de Gemini, DeepSeek e Qwen local"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingStatus ? 'animate-spin' : ''}`} />
              Reverificar
            </button>
            <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeContext}
                onChange={(e) => setIncludeContext(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-600 accent-blue-700"
              />
              Incluir contexto ativo
            </label>
            <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoSpeak}
                onChange={(e) => setAutoSpeak(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-600 accent-blue-700"
              />
              Ler respostas (TTS)
            </label>
          </div>
        </div>

        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>
            Modo atual:{' '}
            <strong className="font-medium text-slate-700 dark:text-slate-300">
              {MODE_OPTIONS.find((m) => m.id === mode)?.label}
            </strong>{' '}
            ·{' '}
            {usesLiveWs
              ? `Full Duplex bidirecional em áudio (${status?.liveVoiceModel ?? 'gemini-4-live'}, PCM 16 kHz / 24 kHz)`
              : 'Full Duplex contínuo via STT/TTS com interrupção imediata (barge-in)'}
          </span>
          {status && !status.providers.find((p) => p.id === 'deepseek')?.configured && mode === 'deepseek' && (
            <span>· Configure DEEPSEEK_API_KEY em Settings &gt; Secrets no servidor.</span>
          )}
          {status && !status.providers.find((p) => p.id === 'qwen06b')?.configured && mode === 'qwen06b' && (
            <span>
              · Autodetecção em 127.0.0.1:11434 (Ollama) e :8080 (llama.cpp). Rode{' '}
              <code className="font-mono text-slate-700 dark:text-slate-200">ollama run qwen3:0.6b</code>{' '}
              e clique em Reverificar, ou defina QWEN_ENDPOINT_URL.
            </span>
          )}
        </div>
      </div>

      {/* Main conversation surface */}
      <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded-lg flex flex-col min-h-[460px] max-h-[68vh]">
        {/* Header bar inside transcript */}
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="truncate">
            {includeContext && activeContextSummary
              ? `Contexto anexado: ${activeContextSummary.slice(0, 96)}${activeContextSummary.length > 96 ? '…' : ''}`
              : 'Sem contexto automático anexado'}
          </span>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                stopAllVoice();
                setMessages([]);
                setErrorMessage(null);
              }}
              className="inline-flex items-center gap-1 text-slate-500 hover:text-red-600 dark:hover:text-red-400 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Limpar conversa
            </button>
          )}
        </div>

        {/* Messages list */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {messages.length === 0 && !interimTranscript && !liveAssistantDraft && (
            <div className="py-6 space-y-5">
              <div className="max-w-xl">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Pronto para consulta técnica por texto ou voz
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  Escolha um dos motores acima, use Voz normal para falar um comando por vez ou ative Full Duplex para conversa contínua com interrupção por fala.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={isSending}
                    onClick={() => void sendQuery(q, 'texto', autoSpeak)}
                    className="text-left p-3 text-xs text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-blue-600 dark:hover:border-blue-500 rounded-md bg-slate-50/70 dark:bg-[#0B0F17] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`border-b border-slate-100 dark:border-slate-800/80 pb-4 last:border-b-0 ${
                msg.role === 'user' ? 'pl-4 sm:pl-12' : 'pr-2 sm:pr-8'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 mb-1.5">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {msg.role === 'user' ? 'Técnico' : `Harness · ${MODE_OPTIONS.find((m) => m.id === msg.mode)?.label ?? msg.mode}`}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{VIA_LABELS[msg.via]}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatDateTimeBr(msg.timestamp)}</span>
                </div>

                {msg.role === 'assistant' && (
                  <div className="flex items-center gap-3">
                    {msg.vucId && (
                      <button
                        type="button"
                        onClick={onOpenVerify}
                        className="inline-flex items-center gap-1 font-mono text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                        title="Abrir verificação VUC"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {msg.vucId}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => replayMessage(msg)}
                      className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                      aria-label={speakingMsgId === msg.id ? 'Parar leitura em voz alta' : 'Ouvir resposta em voz alta'}
                    >
                      {speakingMsgId === msg.id ? (
                        <>
                          <VolumeX className="w-3.5 h-3.5" />
                          Parar áudio
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3.5 h-3.5" />
                          Ouvir
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>

              <div
                className={`text-sm whitespace-pre-wrap leading-relaxed ${
                  msg.role === 'user'
                    ? 'text-slate-900 dark:text-slate-100 font-medium'
                    : 'text-slate-800 dark:text-slate-200'
                }`}
              >
                {msg.text}
              </div>

              {msg.consensusNote && (
                <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                  {msg.consensusNote}
                </p>
              )}

              {msg.providers && msg.providers.length > 0 && (
                <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Desempenho real por provedor
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                    {msg.providers.map((p) => (
                      <div
                        key={p.provider}
                        className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            <span
                              className={
                                p.ok
                                  ? 'text-emerald-600 dark:text-emerald-400 mr-1'
                                  : 'text-red-600 dark:text-red-400 mr-1'
                              }
                            >
                              {p.ok ? '●' : '✖'}
                            </span>
                            {p.label}
                          </span>
                          <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                            {p.latencyMs > 0 ? `${p.latencyMs} ms` : '—'}
                          </span>
                        </div>
                        <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {p.model}
                        </div>
                        {p.ok ? (
                          msg.providers && msg.providers.length > 1 ? (
                            <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-4">
                              {p.text}
                            </p>
                          ) : null
                        ) : (
                          <p className="text-[11px] text-red-700 dark:text-red-400">{p.error}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}

          {/* Live interim transcripts */}
          {interimTranscript && (
            <div className="pl-4 sm:pl-12 pb-2 text-sm text-blue-700 dark:text-blue-400 italic">
              <span className="text-[11px] not-italic font-medium block mb-0.5">Ouvindo você…</span>
              {interimTranscript}
            </div>
          )}

          {liveAssistantDraft && (
            <div className="pr-2 sm:pr-8 pb-2 text-sm text-slate-700 dark:text-slate-300">
              <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 block mb-0.5">
                Gemini Live respondendo em áudio…
              </span>
              {liveAssistantDraft}
            </div>
          )}

          {isSending && (
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Consultando {MODE_OPTIONS.find((m) => m.id === mode)?.label} no servidor…
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Error banner */}
        {errorMessage && (
          <div className="mx-4 mb-3 px-3 py-2 text-xs rounded border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300">
            {errorMessage}
          </div>
        )}

        {/* Voice activity meter when live full duplex is running */}
        {(voiceState === 'duplex_live_active' || voiceState === 'duplex_live_connecting') && (
          <div className="mx-4 mb-2 flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
            <Radio className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="whitespace-nowrap">
              {voiceState === 'duplex_live_connecting'
                ? 'Conectando canal bidirecional Gemini Live…'
                : 'Full Duplex ao vivo ativo — fale naturalmente ou interrompa a qualquer momento'}
            </span>
            <div className="flex-1 h-1.5 bg-slate-200 dark:bg-slate-800 rounded overflow-hidden min-w-[60px]">
              <div
                className="h-full bg-emerald-600 dark:bg-emerald-400 transition-all duration-75"
                style={{ width: `${micLevelPct}%` }}
              />
            </div>
            <span className="font-mono tabular-nums text-[11px] w-9 text-right">{micLevelPct}%</span>
          </div>
        )}

        {voiceState === 'duplex_stt_active' && (
          <div className="mx-4 mb-2 flex items-center gap-2 text-xs text-amber-700 dark:text-amber-400">
            <AudioLines className="w-4 h-4 shrink-0" />
            <span>
              Full Duplex contínuo (STT/TTS com barge-in) ativo para{' '}
              {MODE_OPTIONS.find((m) => m.id === mode)?.label}. Fale para interromper a leitura e enviar nova pergunta.
            </span>
          </div>
        )}

        {/* Composer footer: Text + Voz normal + Full Duplex */}
        <form
          onSubmit={handleTextSubmit}
          className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E1420] rounded-b-lg space-y-2.5"
        >
          <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
            <textarea
              rows={2}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleTextSubmit();
                }
              }}
              placeholder="Pergunte sobre alarmes, medições, bypass NR-10 ou switches (Enter envia, Shift+Enter quebra linha)..."
              className="flex-1 px-3 py-2 text-sm bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none"
            />
            <button
              type="submit"
              disabled={isSending || !inputText.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white rounded-md transition-colors disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              <Send className="w-4 h-4" />
              Enviar
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={startNormalVoice}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                  voiceState === 'ptt_listening'
                    ? 'bg-red-700 text-white border-red-700 hover:bg-red-800'
                    : 'bg-white dark:bg-[#111827] text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {voiceState === 'ptt_listening' ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                {voiceState === 'ptt_listening' ? 'Encerrar fala' : 'Voz normal (PTT)'}
              </button>

              <button
                type="button"
                onClick={toggleFullDuplex}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                  isDuplexActive
                    ? 'bg-emerald-700 text-white border-emerald-700 hover:bg-emerald-800'
                    : 'bg-white dark:bg-[#111827] text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {isDuplexActive ? <Square className="w-3.5 h-3.5" /> : <AudioLines className="w-3.5 h-3.5" />}
                {isDuplexActive
                  ? 'Parar Full Duplex'
                  : usesLiveWs
                    ? 'Full Duplex (Live áudio)'
                    : 'Full Duplex (STT/TTS)'}
              </button>

              {speakingMsgId && (
                <button
                  type="button"
                  onClick={() => {
                    stopSpeaking();
                    setSpeakingMsgId(null);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <VolumeX className="w-3.5 h-3.5" />
                  Silenciar TTS
                </button>
              )}
            </div>

            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Microfone só é ativado quando você clicar em Voz normal ou Full Duplex
            </span>
          </div>
        </form>
      </div>
    </div>
  );
}
