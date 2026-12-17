"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Bot, Cpu, GitBranch, Video, Volume2, VolumeX } from "lucide-react";
import { api } from "@/lib/api";
import type { HealthStatus } from "@/lib/types";

const NAV_ITEMS = [
  { href: "/", label: "Meeting Room", icon: Video },
  { href: "/agents", label: "Agent Studio", icon: Bot },
  { href: "/flows", label: "Flow Builder", icon: GitBranch },
];

export function NavShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [backendOffline, setBackendOffline] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .health()
      .then((h) => {
        if (active) {
          setHealth(h);
          setBackendOffline(false);
        }
      })
      .catch(() => {
        if (active) setBackendOffline(true);
      });
    return () => {
      active = false;
    };
  }, [pathname]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      <header className="h-14 border-b border-slate-800/90 bg-slate-900/80 backdrop-blur px-4 lg:px-6 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3">
          <div className="h-8 w-8 rounded-lg bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400 font-bold text-sm">
            AI
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-slate-100 leading-none">
              Team AIs Open Studio
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              English Multi-Agent Voice • Bring Your Own Models
            </div>
          </div>
        </div>

        <nav className="flex items-center gap-1 bg-slate-950/70 p-1 rounded-xl border border-slate-800">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  active
                    ? "bg-emerald-500 text-slate-950 shadow-sm"
                    : "text-slate-300 hover:text-white hover:bg-slate-800/80"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="hidden md:flex items-center gap-2 text-xs">
          {backendOffline ? (
            <span className="px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-500/40 text-rose-300">
              Backend Offline (:8000)
            </span>
          ) : health ? (
            <>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border ${
                  health.tts_ready
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                    : "bg-amber-500/10 border-amber-500/30 text-amber-300"
                }`}
                title={
                  health.tts_ready
                    ? "Kokoro-82M ONNX English voices ready"
                    : "Run python scripts/setup_models.py to enable Kokoro TTS"
                }
              >
                {health.tts_ready ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
                {health.tts_ready ? "Kokoro TTS Ready" : "TTS Weights Missing"}
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-800 border border-slate-700 text-slate-300">
                <Cpu className="w-3.5 h-3.5 text-sky-400" />
                CPU ({health.whisper_model})
              </span>
            </>
          ) : null}
        </div>
      </header>

      <main className="flex-1 flex flex-col min-h-0">{children}</main>
    </div>
  );
}
