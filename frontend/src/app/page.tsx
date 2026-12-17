"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  Captions,
  CheckCircle2,
  Download,
  Hand,
  MessageSquare,
  Mic,
  MicOff,
  MonitorPlay,
  Play,
  Plus,
  Send,
  Sparkles,
  Video,
  VideoOff,
  X,
} from "lucide-react";
import { api, WS_BASE } from "@/lib/api";
import { AudioSpeechQueue, encodeWav16kBase64 } from "@/lib/audio";
import type { Agent, FlowRecord, MeetingMessage, MeetingSession, StagePayload } from "@/lib/types";

interface ActiveStageState {
  speakerName: string;
  stage: StagePayload;
}

export default function MeetingRoomPage() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [flows, setFlows] = useState<FlowRecord[]>([]);
  const [meetings, setMeetings] = useState<MeetingSession[]>([]);
  const [selectedFlowId, setSelectedFlowId] = useState<string>("");
  const [session, setSession] = useState<MeetingSession | null>(null);
  const [messages, setMessages] = useState<MeetingMessage[]>([]);

  const [thinkingAgentId, setThinkingAgentId] = useState<string | null>(null);
  const [speechState, setSpeechState] = useState<{
    speakerId: string | null;
    speakerName: string | null;
    caption: string;
    level: number;
  }>({ speakerId: null, speakerName: null, caption: "", level: 0 });
  const [activeStage, setActiveStage] = useState<ActiveStageState | null>(null);
  const [roundRunning, setRoundRunning] = useState(false);

  const [showCaptions, setShowCaptions] = useState(true);
  const [showTranscript, setShowTranscript] = useState(true);
  const [cameraOn, setCameraOn] = useState(false);
  const [micRecording, setMicRecording] = useState(false);
  const [textInput, setTextInput] = useState("");
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const speechQueueRef = useRef<AudioSpeechQueue | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const initStartedRef = useRef(false);

  // Mic capture refs
  const micStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micChunksRef = useRef<Float32Array[]>([]);
  const micSampleRateRef = useRef<number>(48000);

  // Initialize speech playback queue once
  useEffect(() => {
    const q = new AudioSpeechQueue();
    q.onStateChange = (st) => setSpeechState(st);
    speechQueueRef.current = q;
    return () => {
      q.stopAll();
    };
  }, []);

  const loadWorkspaceData = useCallback(async (): Promise<void> => {
    for (let attempt = 0; attempt <= 5; attempt++) {
      try {
        const [aList, fList, mList] = await Promise.all([
          api.listAgents(),
          api.listFlows(),
          api.listMeetings(),
        ]);
        setAgents(aList);
        setFlows(fList);
        setErrorBanner(null);

        const defaultFlow = fList[0]?.id || "";
        if (mList.length > 0) {
          setMeetings(mList);
          // Prefer the most recent session that has messages, or the latest session overall.
          const preferred = mList.find((m) => m.messages.length > 0) || mList[0];
          setSession(preferred);
          setMessages(preferred.messages);
          setSelectedFlowId(preferred.flow_id || defaultFlow);
        } else {
          const created = await api.createMeeting("AI Team Meeting", defaultFlow || null);
          setMeetings([created]);
          setSession(created);
          setMessages([]);
          setSelectedFlowId(defaultFlow);
        }
        return;
      } catch (err) {
        if (attempt < 5) {
          setErrorBanner("Backend (:8000) is still starting up, retrying...");
          await new Promise((resolve) => setTimeout(resolve, 1500));
          continue;
        }
        setErrorBanner(
          err instanceof Error
            ? `${err.message} — make sure the Backend (:8000) window is running.`
            : "Failed to connect to Backend (:8000)."
        );
      }
    }
  }, []);

  // Load initial agents, flows, and meeting session
  useEffect(() => {
    if (initStartedRef.current) return;
    initStartedRef.current = true;
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  // Connect WebSocket when session changes
  useEffect(() => {
    if (!session?.id) return;
    const ws = new WebSocket(`${WS_BASE}/ws/meeting/${session.id}`);
    wsRef.current = ws;

    ws.onopen = () => {
      setWsConnected(true);
      setErrorBanner(null);
    };
    ws.onclose = () => setWsConnected(false);
    ws.onerror = () => setErrorBanner("Meeting WebSocket disconnected.");

    ws.onmessage = (ev) => {
      const data = JSON.parse(ev.data);
      switch (data.type) {
        case "human_transcript": {
          setMessages((prev) => [
            ...prev,
            {
              id: `h-${Date.now()}`,
              speaker_type: "human",
              speaker_id: "human",
              speaker_name: "You (Host)",
              content: data.text,
              created_at: new Date().toISOString(),
            },
          ]);
          break;
        }
        case "agent_turn_start": {
          setThinkingAgentId(null);
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}-${Math.random()}`,
              speaker_type: "agent",
              speaker_id: data.speaker_id,
              speaker_name: data.speaker_name,
              content: data.text,
              stage: data.stage || null,
              created_at: new Date().toISOString(),
            },
          ]);
          break;
        }
        case "agent_audio_chunk": {
          speechQueueRef.current?.enqueue({
            speakerId: data.speaker_id,
            speakerName: data.speaker_name,
            caption: data.caption,
            audioWavBase64: data.audio_wav_base64 || "",
            durationSec: data.duration_sec || 1.5,
          });
          break;
        }
        case "stage_share": {
          setActiveStage({
            speakerName: data.speaker_name,
            stage: data.stage,
          });
          break;
        }
        case "round_complete": {
          setRoundRunning(false);
          setThinkingAgentId(null);
          break;
        }
        case "interrupted": {
          setRoundRunning(false);
          setThinkingAgentId(null);
          speechQueueRef.current?.stopAll();
          break;
        }
        case "stt_empty": {
          setErrorBanner("No clear English speech detected in your mic recording.");
          break;
        }
        case "error": {
          setRoundRunning(false);
          setThinkingAgentId(null);
          setErrorBanner(data.message || "Meeting error");
          break;
        }
      }
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [session?.id]);

  // Camera toggle
  const toggleCamera = useCallback(async () => {
    if (cameraOn) {
      camStreamRef.current?.getTracks().forEach((t) => t.stop());
      camStreamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
      setCameraOn(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      camStreamRef.current = stream;
      setCameraOn(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch {
      setErrorBanner("Could not access webcam (permission denied or unavailable).");
    }
  }, [cameraOn]);

  useEffect(() => {
    return () => {
      camStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  function handleInterrupt() {
    speechQueueRef.current?.stopAll();
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "interrupt" }));
    }
    setRoundRunning(false);
  }

  function handleStartRound() {
    if (!selectedFlowId) {
      setErrorBanner("Create and select a Flow in the Flow Builder first.");
      return;
    }
    if (wsRef.current?.readyState !== WebSocket.OPEN) {
      setErrorBanner("WebSocket not connected to backend (:8000).");
      return;
    }
    setErrorBanner(null);
    setRoundRunning(true);
    wsRef.current.send(JSON.stringify({ type: "start_meeting", flow_id: selectedFlowId }));
  }

  function handleSendText(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed) return;
    if (!selectedFlowId) {
      setErrorBanner("Select a Flow before starting a conversation.");
      return;
    }
    if (wsRef.current?.readyState !== WebSocket.OPEN) return;

    speechQueueRef.current?.stopAll();
    setErrorBanner(null);
    setMessages((prev) => [
      ...prev,
      {
        id: `h-${Date.now()}`,
        speaker_type: "human",
        speaker_id: "human",
        speaker_name: "You (Host)",
        content: trimmed,
        created_at: new Date().toISOString(),
      },
    ]);
    setRoundRunning(true);
    wsRef.current.send(
      JSON.stringify({ type: "human_text", text: trimmed, flow_id: selectedFlowId })
    );
    setTextInput("");
  }

  async function toggleMicRecording() {
    if (micRecording) {
      // Stop and send WAV to faster-whisper STT
      setMicRecording(false);
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
      await micCtxRef.current?.close();
      micCtxRef.current = null;

      const chunks = micChunksRef.current;
      micChunksRef.current = [];
      if (chunks.length === 0) return;

      const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
      const merged = new Float32Array(totalLen);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.length;
      }

      const wavB64 = encodeWav16kBase64(merged, micSampleRateRef.current);
      if (wsRef.current?.readyState === WebSocket.OPEN && selectedFlowId) {
        setRoundRunning(true);
        wsRef.current.send(
          JSON.stringify({
            type: "human_audio_wav",
            audio_wav_base64: wavB64,
            flow_id: selectedFlowId,
          })
        );
      }
      return;
    }

    // Barge-in if agents are speaking
    handleInterrupt();
    setErrorBanner(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      const ctx = new AudioContext();
      micCtxRef.current = ctx;
      micSampleRateRef.current = ctx.sampleRate;
      micChunksRef.current = [];

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      processor.onaudioprocess = (ev) => {
        const input = ev.inputBuffer.getChannelData(0);
        micChunksRef.current.push(new Float32Array(input));
      };
      source.connect(processor);
      processor.connect(ctx.destination);
      setMicRecording(true);
    } catch {
      setErrorBanner("Microphone permission denied or unavailable.");
    }
  }

  async function createNewMeeting() {
    handleInterrupt();
    const created = await api.createMeeting(
      `Team Meeting ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
      selectedFlowId || null
    );
    setMeetings((prev) => [created, ...prev]);
    setSession(created);
    setMessages([]);
    setActiveStage(null);
  }

  function switchMeeting(meetingId: string) {
    const found = meetings.find((m) => m.id === meetingId);
    if (!found) return;
    handleInterrupt();
    setSession(found);
    setMessages(found.messages);
    setActiveStage(null);
    if (found.flow_id) setSelectedFlowId(found.flow_id);
  }

  function exportMarkdown() {
    const lines = [
      `# ${session?.title || "AI Team Meeting"}`,
      "",
      ...messages.map((m) => {
        const stageBlock = m.stage
          ? `\n> **Screen Share — ${m.stage.title || "Notes"}**\n${(m.stage.items || []).map((i) => `> - ${i}`).join("\n")}\n`
          : "";
        return `**${m.speaker_name}:** ${m.content}${stageBlock}`;
      }),
    ];
    const blob = new Blob([lines.join("\n\n")], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `meeting-transcript.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Agents participating in the active flow (or all defined agents)
  const callAgents = useMemo(() => {
    const flow = flows.find((f) => f.id === selectedFlowId);
    if (!flow) return agents;
    const ids = new Set<string>();
    flow.nodes.forEach((n) => {
      const aid = n.data?.agentId;
      if (typeof aid === "string" && aid) ids.add(aid);
    });
    const matched = agents.filter((a) => ids.has(a.id));
    return matched.length > 0 ? matched : agents;
  }, [agents, flows, selectedFlowId]);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-slate-950">
      {/* Call Sub-header */}
      <div className="border-b border-slate-800/80 bg-slate-900/50 px-4 py-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                wsConnected ? "bg-emerald-400 animate-pulse" : "bg-slate-600"
              }`}
            />
            <select
              value={session?.id || ""}
              onChange={(e) => switchMeeting(e.target.value)}
              className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1 text-xs font-semibold text-white max-w-[230px]"
              title="Switch between saved meeting calls"
            >
              {meetings.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title} ({m.messages.length} msgs)
                </option>
              ))}
            </select>
          </div>

          <select
            value={selectedFlowId}
            onChange={(e) => setSelectedFlowId(e.target.value)}
            className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1 text-xs text-slate-200"
          >
            <option value="">-- Select Orchestration Flow --</option>
            {flows.map((f) => (
              <option key={f.id} value={f.id}>
                Flow: {f.name}
              </option>
            ))}
          </select>

          <button
            onClick={handleStartRound}
            disabled={roundRunning || !selectedFlowId}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-semibold cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            {roundRunning ? "Team Speaking..." : "Start Team Round"}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={createNewMeeting}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> New Call
          </button>
          <button
            onClick={exportMarkdown}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export
          </button>
        </div>
      </div>

      {/* Onboarding hint when user has not created agents or flows yet */}
      {(agents.length === 0 || flows.length === 0) && (
        <div className="bg-sky-950/50 border-b border-sky-800/60 px-4 py-2.5 text-xs text-sky-200 flex flex-wrap items-center justify-between gap-2">
          <span>
            Setup needed: Add your agents &amp; BYO LLM models in{" "}
            <Link href="/agents" className="underline font-semibold text-white">
              Agent Studio
            </Link>{" "}
            and wire their speaking order in{" "}
            <Link href="/flows" className="underline font-semibold text-white">
              Flow Builder
            </Link>
            .
          </span>
          <div className="flex gap-2">
            <Link
              href="/agents"
              className="px-2.5 py-1 rounded bg-sky-500 text-slate-950 font-semibold"
            >
              1. Configure Agents
            </Link>
            <Link
              href="/flows"
              className="px-2.5 py-1 rounded bg-slate-800 border border-slate-700 text-white"
            >
              2. Build Flow
            </Link>
          </div>
        </div>
      )}

      {errorBanner && (
        <div className="bg-rose-500/15 border-b border-rose-500/40 px-4 py-2 text-xs text-rose-200 flex items-center justify-between gap-3">
          <span>{errorBanner}</span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => void loadWorkspaceData()}
              className="px-2 py-0.5 rounded bg-rose-500/30 hover:bg-rose-500/40 text-white text-[11px] font-medium cursor-pointer"
            >
              Retry
            </button>
            <button onClick={() => setErrorBanner(null)} className="cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Call Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Video / Stage Area */}
        <div className="flex-1 flex flex-col min-w-0 p-4 gap-4 overflow-y-auto">
          {/* Active Screen Share Stage (like the TikTok Meet view) */}
          {activeStage && (
            <div className="rounded-2xl border border-slate-700 bg-gradient-to-br from-slate-900 to-slate-950 p-5 shadow-2xl">
              <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-3 mb-4">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[10px] font-bold uppercase tracking-wider">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-ping" />
                    LIVE
                  </span>
                  <span className="text-xs text-slate-300 font-medium flex items-center gap-1.5">
                    <MonitorPlay className="w-4 h-4 text-emerald-400" />
                    {activeStage.speakerName} is sharing their screen
                  </span>
                </div>
                <button
                  onClick={() => setActiveStage(null)}
                  className="text-xs text-slate-400 hover:text-white px-2 py-1 rounded bg-slate-800 cursor-pointer"
                >
                  Minimize Stage
                </button>
              </div>

              <h3 className="text-xl font-bold text-emerald-400 mb-4">
                {activeStage.stage.title || "Shared Team Presentation"}
              </h3>
              <div className="space-y-2.5">
                {(activeStage.stage.items || []).map((item, idx) => (
                  <div
                    key={idx}
                    className="flex items-center gap-3 p-3 rounded-xl bg-slate-900/90 border border-slate-800"
                  >
                    <span className="w-6 h-6 rounded-full bg-emerald-500 text-slate-950 font-bold text-xs flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <span className="text-sm text-slate-100 flex-1">{item}</span>
                    <CheckCircle2 className="w-4 h-4 text-emerald-400/80 shrink-0" />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Participant Grid */}
          <div
            className={`grid gap-3 ${
              activeStage
                ? "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5"
                : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 flex-1 auto-rows-fr"
            }`}
          >
            {/* Human Host Tile */}
            <div
              className={`relative rounded-2xl border overflow-hidden bg-slate-900 flex flex-col items-center justify-center min-h-[150px] transition ${
                micRecording
                  ? "border-emerald-400 ring-2 ring-emerald-400/50"
                  : "border-slate-800"
              }`}
            >
              {cameraOn ? (
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover min-h-[160px]"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 p-4">
                  <div className="w-14 h-14 rounded-full bg-emerald-500/20 border border-emerald-500/50 flex items-center justify-center text-emerald-300 font-bold text-lg">
                    YOU
                  </div>
                  <div className="text-xs text-slate-400">
                    {micRecording ? "Listening to your mic..." : "Camera Off"}
                  </div>
                </div>
              )}

              <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between">
                <span className="px-2 py-0.5 rounded-md bg-slate-950/80 text-[11px] font-medium text-white backdrop-blur">
                  You (Host)
                </span>
                <span
                  className={`p-1 rounded-full ${
                    micRecording ? "bg-emerald-500 text-slate-950" : "bg-slate-950/80 text-slate-400"
                  }`}
                >
                  {micRecording ? <Mic className="w-3 h-3" /> : <MicOff className="w-3 h-3" />}
                </span>
              </div>
            </div>

            {/* AI Agent Tiles */}
            {callAgents.map((agent) => {
              const isSpeaking = speechState.speakerId === agent.id;
              const isThinking = thinkingAgentId === agent.id;
              const ringScale = isSpeaking ? 1 + speechState.level * 0.14 : 1;

              return (
                <div
                  key={agent.id}
                  className={`relative rounded-2xl border bg-slate-900/90 flex flex-col items-center justify-center p-4 min-h-[150px] transition-all ${
                    isSpeaking
                      ? "border-emerald-400 shadow-[0_0_24px_rgba(16,185,129,0.25)]"
                      : "border-slate-800"
                  }`}
                >
                  <div
                    className="w-16 h-16 rounded-full flex items-center justify-center transition-transform duration-75 shadow-lg"
                    style={{
                      backgroundColor: `${agent.avatar_color}22`,
                      border: `2px solid ${agent.avatar_color}`,
                      transform: `scale(${ringScale})`,
                    }}
                  >
                    <Sparkles className="w-7 h-7" style={{ color: agent.avatar_color }} />
                  </div>

                  <div className="mt-2.5 text-center">
                    <div className="text-xs font-semibold text-white">{agent.name}</div>
                    <div className="text-[11px] text-slate-400 truncate max-w-[180px]">
                      {agent.role_title || agent.llm_model || "Unconfigured Model"}
                    </div>
                  </div>

                  <div className="absolute top-2.5 right-2.5 flex items-center gap-1">
                    <span className="px-1.5 py-0.5 rounded bg-slate-950/80 border border-slate-800 text-[10px] text-slate-400">
                      {agent.voice_id}
                    </span>
                  </div>

                  <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between">
                    <span className="px-2 py-0.5 rounded-md bg-slate-950/80 text-[10px] text-slate-300">
                      {agent.llm_model || "No model"}
                    </span>
                    {isSpeaking && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500 text-slate-950 text-[10px] font-bold">
                        Speaking
                      </span>
                    )}
                    {!isSpeaking && isThinking && (
                      <span className="px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 text-[10px]">
                        Thinking...
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Live Captions (CC) */}
          {showCaptions && speechState.caption && (
            <div className="mx-auto max-w-2xl w-full rounded-xl bg-slate-900/95 border border-slate-700 px-4 py-2.5 text-center shadow-lg">
              <span className="text-xs font-semibold text-emerald-400 mr-2">
                {speechState.speakerName}:
              </span>
              <span className="text-sm text-slate-100">{speechState.caption}</span>
            </div>
          )}

          {/* Google Meet Control Bar + Quick Text Prompt */}
          <div className="border-t border-slate-800 pt-3 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                onClick={toggleMicRecording}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-semibold transition cursor-pointer ${
                  micRecording
                    ? "bg-rose-500 hover:bg-rose-400 text-white animate-pulse"
                    : "bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700"
                }`}
                title="Click to speak in English (faster-whisper local STT), click again to send"
              >
                {micRecording ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                {micRecording ? "Stop & Send Voice" : "Speak (Mic)"}
              </button>

              <button
                onClick={toggleCamera}
                className={`p-2.5 rounded-full border transition cursor-pointer ${
                  cameraOn
                    ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300"
                    : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                }`}
                title="Toggle Webcam"
              >
                {cameraOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
              </button>

              <button
                onClick={() => setShowCaptions((v) => !v)}
                className={`p-2.5 rounded-full border transition cursor-pointer ${
                  showCaptions
                    ? "bg-sky-500/20 border-sky-500/50 text-sky-300"
                    : "bg-slate-800 border-slate-700 text-slate-400"
                }`}
                title="Toggle Live Captions"
              >
                <Captions className="w-4 h-4" />
              </button>

              <button
                onClick={handleInterrupt}
                disabled={!roundRunning && !speechState.speakerId}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-full bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-medium disabled:opacity-40 cursor-pointer"
                title="Stop agents immediately and take the floor"
              >
                <Hand className="w-4 h-4" />
                Interrupt
              </button>

              <button
                onClick={() => setShowTranscript((v) => !v)}
                className={`p-2.5 rounded-full border transition cursor-pointer ${
                  showTranscript
                    ? "bg-slate-700 border-slate-500 text-white"
                    : "bg-slate-800 border-slate-700 text-slate-400"
                }`}
                title="Toggle Transcript Drawer"
              >
                <MessageSquare className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSendText} className="flex-1 w-full sm:max-w-md flex gap-2">
              <input
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="Type a message to the AI team..."
                className="flex-1 rounded-full bg-slate-900 border border-slate-700 px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                className="p-2.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer"
                title="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>

        {/* Right Transcript Drawer */}
        {showTranscript && (
          <aside className="w-80 lg:w-96 border-l border-slate-800 bg-slate-900/50 flex flex-col min-h-0">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Bot className="w-3.5 h-3.5 text-emerald-400" />
                Meeting Transcript
              </span>
              <span className="text-[11px] text-slate-500">{messages.length} turns</span>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {messages.length === 0 ? (
                <p className="text-xs text-slate-500 text-center mt-8 px-4">
                  Start a team round, speak into your microphone, or type a prompt below to begin the call.
                </p>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-xl p-3 border text-xs ${
                      m.speaker_type === "human"
                        ? "bg-emerald-950/30 border-emerald-500/30"
                        : "bg-slate-950/70 border-slate-800"
                    }`}
                  >
                    <div className="font-semibold text-slate-200 mb-1 flex items-center justify-between">
                      <span>{m.speaker_name}</span>
                      <span className="text-[10px] text-slate-500">
                        {new Date(m.created_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    <p className="text-slate-300 leading-relaxed whitespace-pre-wrap">{m.content}</p>
                    {m.stage && (
                      <button
                        onClick={() =>
                          setActiveStage({ speakerName: m.speaker_name, stage: m.stage! })
                        }
                        className="mt-2 inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25 cursor-pointer"
                      >
                        <MonitorPlay className="w-3 h-3" />
                        Show Screen: {m.stage.title || "Card"}
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
