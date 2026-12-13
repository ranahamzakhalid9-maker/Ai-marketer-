import "server-only";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { ffmpeg, probe } from "./ffmpeg";
import type { ProbeResult } from "./spec";

/**
 * Assembles generated scene clips + voiceover into a finished, Instagram-compatible Reel:
 * 1080x1920, 30 fps, H.264 + AAC, burned-in subtitles, brand colour on-screen text, logo watermark,
 * optional licensed music ducked under the voice, and a branded end card with the authorised contact lines.
 */

export interface SceneInput {
  clipPath: string;
  voicePath?: string;
  plannedSec: number;
  voiceSec?: number;
  subtitle: string;
  onScreenText: string;
}

export interface AssembleInput {
  workdir: string;
  scenes: SceneInput[];
  brand: { primary: string; accent?: string };
  logoPath?: string;
  musicPath?: string;
  endCardLines: string[];
  coverText: string;
  fontsDir: string;
  fontName?: string;
}

const W = 1080;
const H = 1920;

const hexToAss = (hex: string, alpha = 0) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const [r, g, b] = m ? [m[1]!.slice(0, 2), m[1]!.slice(2, 4), m[1]!.slice(4, 6)] : ["22", "55", "33"];
  return `&H${alpha.toString(16).padStart(2, "0").toUpperCase()}${b}${g}${r}`.toUpperCase();
};

export function wrap(text: string, max = 22): string {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if (cur && (cur + " " + w).length > max) {
      lines.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) lines.push(cur);
  return lines.join("\\N");
}

const esc = (s: string) => s.replace(/[{}]/g, "").replace(/\n/g, "\\N");
const ts = (sec: number) => {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${h}:${String(m).padStart(2, "0")}:${s.toFixed(2).padStart(5, "0")}`;
};

function assHeader(font: string, primary: string) {
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 2

[V4+ Styles]
Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding
Style: Cap,${font},62,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,6,1,2,70,70,430,1
Style: Top,${font},52,&H00FFFFFF,&H000000FF,${hexToAss(primary, 0x30)},${hexToAss(primary, 0x30)},-1,0,0,0,100,100,0,0,3,18,0,8,70,70,230,1
Style: End,${font},64,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,5,90,90,0,1
Style: Cover,${font},96,&H00FFFFFF,&H000000FF,${hexToAss(primary, 0x20)},${hexToAss(primary, 0x20)},-1,0,0,0,100,100,0,0,3,28,0,5,80,80,0,1

[Events]
Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
`;
}

async function writeAss(file: string, font: string, primary: string, events: { start: number; end: number; style: string; text: string }[]) {
  const body = events.map((e) => `Dialogue: 0,${ts(e.start)},${ts(e.end)},${e.style},,0,0,0,,${e.text}`).join("\n");
  await writeFile(file, assHeader(font, primary) + body + "\n", "utf8");
}

export async function assembleReel(input: AssembleInput): Promise<{ videoPath: string; coverPath: string; probe: ProbeResult; durationSec: number }> {
  const { workdir, scenes, brand, fontsDir } = input;
  const font = input.fontName ?? "DejaVu Sans";
  await mkdir(workdir, { recursive: true });
  const segments: string[] = [];
  const sub = (f: string) => `subtitles=${f.replace(/[:\\']/g, "\\$&")}:fontsdir=${fontsDir.replace(/[:\\']/g, "\\$&")}`;

  for (const [i, s] of scenes.entries()) {
    // Scene lasts as long as the speech needs (never cutting the voice), at least the planned length.
    const dur = Math.max(s.plannedSec, (s.voiceSec ?? 0) + 0.4);
    const ass = path.join(workdir, `scene${i}.ass`);
    await writeAss(ass, font, brand.primary, [
      { start: 0, end: dur, style: "Cap", text: esc(wrap(s.subtitle)) },
      ...(s.onScreenText ? [{ start: 0.2, end: Math.max(0.5, dur - 0.1), style: "Top", text: esc(wrap(s.onScreenText.toUpperCase(), 20)) }] : []),
    ]);
    const out = path.join(workdir, `scene${i}.mp4`);
    const audioIn = s.voicePath ? ["-i", s.voicePath] : ["-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo"];
    await ffmpeg([
      "-i", s.clipPath,
      ...audioIn,
      "-filter_complex",
      `[0:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=30,setsar=1,tpad=stop_mode=clone:stop_duration=${dur.toFixed(2)},trim=duration=${dur.toFixed(2)},setpts=PTS-STARTPTS,${sub(ass)}[v];` +
        `[1:a]aresample=44100,aformat=channel_layouts=stereo,apad,atrim=duration=${dur.toFixed(2)},asetpts=PTS-STARTPTS[a]`,
      "-map", "[v]", "-map", "[a]",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-r", "30",
      "-c:a", "aac", "-b:a", "160k", "-ar", "44100", "-ac", "2", "-t", dur.toFixed(2), out,
    ]);
    segments.push(out);
  }

  // Branded end card with only authorised contact lines.
  const endDur = 3;
  const endAss = path.join(workdir, "end.ass");
  await writeAss(endAss, font, brand.primary, [{ start: 0, end: endDur, style: "End", text: input.endCardLines.map((l) => esc(wrap(l, 24))).join("\\N\\N") }]);
  const endOut = path.join(workdir, "end.mp4");
  await ffmpeg([
    "-f", "lavfi", "-i", `color=c=0x${brand.primary.replace("#", "")}:s=${W}x${H}:r=30:d=${endDur}`,
    "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
    "-vf", sub(endAss),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "160k", "-ar", "44100", "-ac", "2", "-t", String(endDur), endOut,
  ]);
  segments.push(endOut);

  const list = path.join(workdir, "list.txt");
  await writeFile(list, segments.map((s) => `file '${s.replace(/'/g, "'\\''")}'`).join("\n"));
  const joined = path.join(workdir, "joined.mp4");
  await ffmpeg(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", joined]);

  // Final pass: logo watermark + music (ducked under voice) + web-optimised container.
  const base = await probe(joined);
  const final = path.join(workdir, "final.mp4");
  const args: string[] = ["-i", joined];
  const vf: string[] = [];
  let vOut = "0:v";
  let aOut = "0:a";
  let idx = 1;
  if (input.logoPath) {
    args.push("-i", input.logoPath);
    vf.push(`[${idx}:v]scale=170:-1[lg]`, `[0:v][lg]overlay=W-w-50:70[vout]`);
    vOut = "[vout]";
    idx++;
  }
  if (input.musicPath) {
    args.push("-stream_loop", "-1", "-i", input.musicPath);
    const T = base.durationSec.toFixed(2);
    vf.push(
      `[${idx}:a]atrim=duration=${T},asetpts=PTS-STARTPTS,volume=0.35,afade=t=in:d=1,afade=t=out:st=${Math.max(0, base.durationSec - 1.5).toFixed(2)}:d=1.5[m]`,
      `[0:a]asplit=2[va][vs]`,
      `[m][vs]sidechaincompress=threshold=0.04:ratio=10:attack=20:release=400[duck]`,
      `[va][duck]amix=inputs=2:duration=first:normalize=0[aout]`,
    );
    aOut = "[aout]";
  }
  await ffmpeg([
    ...args,
    ...(vf.length ? ["-filter_complex", vf.join(";")] : []),
    "-map", vOut, "-map", aOut,
    "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-profile:v", "high", "-pix_fmt", "yuv420p", "-r", "30",
    "-c:a", "aac", "-b:a", "160k", "-ar", "44100", "-ac", "2", "-movflags", "+faststart", "-t", base.durationSec.toFixed(2), final,
  ]);

  // Cover from the strongest early frame (after the hook lands) with the cover text.
  const coverAss = path.join(workdir, "cover.ass");
  await writeAss(coverAss, font, brand.primary, [{ start: 0, end: 5, style: "Cover", text: esc(wrap(input.coverText.toUpperCase(), 14)) }]);
  const cover = path.join(workdir, "cover.jpg");
  await ffmpeg(["-ss", "1.2", "-i", final, "-frames:v", "1", "-vf", sub(coverAss), "-q:v", "2", cover]);

  const p = await probe(final);
  return { videoPath: final, coverPath: cover, probe: p, durationSec: p.durationSec };
}
