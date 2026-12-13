import { describe, expect, it } from "vitest";
import { copyFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ffmpeg, probe } from "../video/ffmpeg";
import { assembleReel, wrap } from "../video/assemble";
import { validateReelFile } from "../video/spec";

describe("wrap", () => {
  it("wraps long text on word boundaries", () => expect(wrap("one two three four five six", 10)).toBe("one two\\Nthree four\\Nfive six"));
});

// Real end-to-end render with the real ffmpeg binary on synthetic clips (no network, no providers).
describe("assembleReel (real ffmpeg)", () => {
  it("produces a valid Instagram-compatible Reel with captions, music, logo and end card", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "reel-"));
    const clip = (n: string, color: string, size: string) => ffmpeg(["-f", "lavfi", "-i", `testsrc2=s=${size}:r=24:d=3`, "-f", "lavfi", "-i", `color=c=${color}:s=${size}:d=3`, "-filter_complex", "[0:v][1:v]blend=all_mode=average", "-t", "3", "-pix_fmt", "yuv420p", path.join(dir, n)]);
    await clip("a.mp4", "red", "720x1280");
    await clip("b.mp4", "blue", "1280x720"); // landscape source must be cropped to 9:16
    await ffmpeg(["-f", "lavfi", "-i", "sine=f=440:d=2", path.join(dir, "v.mp3")]);
    await ffmpeg(["-f", "lavfi", "-i", "sine=f=220:d=5", path.join(dir, "m.mp3")]);
    await ffmpeg(["-f", "lavfi", "-i", "color=c=white:s=200x80:d=1", "-frames:v", "1", path.join(dir, "logo.png")]);

    const res = await assembleReel({
      workdir: path.join(dir, "out"),
      scenes: [
        { clipPath: path.join(dir, "a.mp4"), voicePath: path.join(dir, "v.mp3"), plannedSec: 3, voiceSec: 2, subtitle: "Pure ghee made the slow way", onScreenText: "Real ghee" },
        { clipPath: path.join(dir, "b.mp4"), plannedSec: 4, subtitle: "No shortcuts, ever", onScreenText: "" },
      ],
      brand: { primary: "#1f5130" },
      logoPath: path.join(dir, "logo.png"),
      musicPath: path.join(dir, "m.mp3"),
      endCardLines: ["Order on WhatsApp", "+92 300 1234567"],
      coverText: "Real ghee",
      fontsDir: path.resolve(__dirname, "../../../assets/fonts"),
    });
    if (process.env.KEEP_REEL) {
      await copyFile(res.videoPath, `${process.env.KEEP_REEL}/final.mp4`);
      await copyFile(res.coverPath, `${process.env.KEEP_REEL}/cover.jpg`);
    }
    expect(validateReelFile(res.probe)).toEqual([]);
    expect(res.probe.width).toBe(1080);
    expect(res.probe.height).toBe(1920);
    expect(res.durationSec).toBeGreaterThan(9.5); // 3 + 4 + 3 end card
    expect((await probe(res.coverPath)).width).toBe(1080);
  });
});
