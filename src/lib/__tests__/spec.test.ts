import { describe, expect, it } from "vitest";
import { validateReelFile } from "../video/spec";

const ok = { durationSec: 30, width: 1080, height: 1920, videoCodec: "h264", audioCodec: "aac", fps: 30, sizeBytes: 20_000_000 };

describe("validateReelFile", () => {
  it("accepts a compliant file", () => expect(validateReelFile(ok)).toEqual([]));
  it("rejects wrong aspect ratio", () => expect(validateReelFile({ ...ok, width: 1920, height: 1080 }).join()).toMatch(/9:16/));
  it("rejects too short, too long, no audio, huge file", () => {
    expect(validateReelFile({ ...ok, durationSec: 1 })).toHaveLength(1);
    expect(validateReelFile({ ...ok, durationSec: 120 })).toHaveLength(1);
    expect(validateReelFile({ ...ok, audioCodec: null }).join()).toMatch(/AAC/);
    expect(validateReelFile({ ...ok, sizeBytes: 400 * 1048576 }).join()).toMatch(/MB/);
  });
});
