import "server-only";
import { spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import ffmpegPath from "ffmpeg-static";
import ffprobe from "ffprobe-static";
import type { ProbeResult } from "./spec";

const FFMPEG = process.env.FFMPEG_PATH || (ffmpegPath as string | null);
const FFPROBE = process.env.FFPROBE_PATH || ffprobe.path;

function run(bin: string, args: string[], timeoutMs = 10 * 60_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      p.kill("SIGKILL");
      reject(new Error(`${bin} timed out after ${timeoutMs / 1000}s`));
    }, timeoutMs);
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err = (err + d).slice(-4000)));
    p.on("error", (e) => {
      clearTimeout(timer);
      reject(new Error(`Could not start ${bin}: ${e.message}`));
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      code === 0 ? resolve(out) : reject(new Error(`ffmpeg failed (exit ${code}): ${err.split("\n").slice(-6).join("\n")}`));
    });
  });
}

export function ffmpeg(args: string[]) {
  if (!FFMPEG) throw new Error("ffmpeg binary not found. Install ffmpeg-static or set FFMPEG_PATH.");
  return run(FFMPEG, ["-y", "-hide_banner", "-loglevel", "error", ...args]);
}

export async function probe(file: string): Promise<ProbeResult> {
  const out = await run(FFPROBE, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file]);
  const j = JSON.parse(out) as {
    streams: { codec_type: string; codec_name: string; width?: number; height?: number; r_frame_rate?: string }[];
    format: { duration?: string };
  };
  const v = j.streams.find((s) => s.codec_type === "video");
  const a = j.streams.find((s) => s.codec_type === "audio");
  if (!v) throw new Error("The file has no video stream");
  const [n, d] = (v.r_frame_rate ?? "0/1").split("/").map(Number) as [number, number];
  return {
    durationSec: Number(j.format.duration ?? 0),
    width: v.width ?? 0,
    height: v.height ?? 0,
    videoCodec: v.codec_name,
    audioCodec: a?.codec_name ?? null,
    fps: d ? n / d : 0,
    sizeBytes: (await stat(file)).size,
  };
}
