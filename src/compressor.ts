import { mkdirSync, readdirSync, statSync, unlinkSync } from "fs";
import os from "os";
import path from "path";
import { getDurationSeconds, runFfmpeg } from "./ffmpeg";

// Outputs live in the OS temp dir, not next to the originals, so they don't
// pile up on disk — same idea as /tmp on Linux. cleanupOldOutputs() sweeps
// anything older than MAX_AGE_MS each time the command runs.
const TMP_DIR = path.join(os.tmpdir(), "discord-compressor");
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function cleanupOldOutputs(): void {
  mkdirSync(TMP_DIR, { recursive: true });
  const now = Date.now();
  for (const name of readdirSync(TMP_DIR)) {
    const filePath = path.join(TMP_DIR, name);
    try {
      if (now - statSync(filePath).mtimeMs > MAX_AGE_MS) {
        unlinkSync(filePath);
      }
    } catch {
      // best effort cleanup
    }
  }
}

const VIDEO_EXTS = new Set([".mp4", ".mov", ".mkv", ".avi", ".webm", ".m4v"]);
const IMAGE_EXTS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".bmp",
  ".tiff",
  ".heic",
]);

export type FileKind = "video" | "image" | "unsupported";

export function kindOf(filePath: string): FileKind {
  const ext = path.extname(filePath).toLowerCase();
  if (VIDEO_EXTS.has(ext)) return "video";
  if (IMAGE_EXTS.has(ext)) return "image";
  return "unsupported";
}

function sizeMB(filePath: string): number {
  return statSync(filePath).size / 1024 / 1024;
}

async function compressVideo(
  inputPath: string,
  targetMB: number,
  outputPath: string,
  muteAudio: boolean,
  log: (msg: string) => void,
): Promise<void> {
  const duration = await getDurationSeconds(inputPath);
  const targetBits = targetMB * 8 * 1024 * 1024;
  const audioKbps = muteAudio ? 0 : 96;
  const videoKbps = Math.max(
    Math.round((targetBits * 0.94) / duration / 1000 - audioKbps),
    100,
  );

  log(
    muteAudio
      ? `Duration: ${duration.toFixed(1)}s — targeting ~${videoKbps}kbps video, audio muted`
      : `Duration: ${duration.toFixed(1)}s — targeting ~${videoKbps}kbps video / ${audioKbps}kbps audio`,
  );

  const passlog = path.join(
    path.dirname(outputPath),
    `ffmpeg2pass-${Date.now()}`,
  );

  await runFfmpeg([
    "-y",
    "-i",
    inputPath,
    "-c:v",
    "libx264",
    "-b:v",
    `${videoKbps}k`,
    "-pass",
    "1",
    "-passlogfile",
    passlog,
    "-an",
    "-f",
    "mp4",
    "NUL",
  ]);

  const audioArgs = muteAudio
    ? ["-an"]
    : ["-c:a", "aac", "-b:a", `${audioKbps}k`];

  await runFfmpeg([
    "-y",
    "-i",
    inputPath,
    "-c:v",
    "libx264",
    "-b:v",
    `${videoKbps}k`,
    "-pass",
    "2",
    "-passlogfile",
    passlog,
    ...audioArgs,
    outputPath,
  ]);

  for (const suffix of [".log", "-0.log", ".log.mbtree", "-0.log.mbtree"]) {
    try {
      unlinkSync(passlog + suffix);
    } catch {
      // best effort cleanup
    }
  }
}

async function compressImage(
  inputPath: string,
  targetMB: number,
  outputPath: string,
  log: (msg: string) => void,
): Promise<void> {
  const targetBytes = targetMB * 1024 * 1024;
  let quality = 90;
  let scale = 1.0;

  for (let attempt = 1; attempt <= 8; attempt++) {
    const vf = `scale=iw*${scale.toFixed(3)}:ih*${scale.toFixed(3)}`;
    const qScale = Math.max(2, Math.round((100 - quality) / 4));
    await runFfmpeg([
      "-y",
      "-i",
      inputPath,
      "-vf",
      vf,
      "-q:v",
      String(qScale),
      outputPath,
    ]);

    const size = sizeMB(outputPath);
    log(
      `Attempt ${attempt}: quality=${quality} scale=${scale.toFixed(2)} -> ${size.toFixed(2)} MB`,
    );
    if (size <= targetBytes / 1024 / 1024) return;

    quality = Math.max(20, quality - 15);
    scale = Math.max(0.3, scale * 0.85);
  }

  log("Warning: could not get below target size, kept best attempt.");
}

export interface CompressResult {
  outputPath: string;
  finalSizeMB: number;
}

export async function compressFile(
  inputPath: string,
  targetMB: number,
  muteAudio: boolean,
  log: (msg: string) => void,
): Promise<CompressResult> {
  const kind = kindOf(inputPath);
  if (kind === "unsupported") {
    throw new Error("Unsupported file type");
  }

  mkdirSync(TMP_DIR, { recursive: true });
  const base = path.basename(inputPath, path.extname(inputPath));
  const outputPath =
    kind === "video"
      ? path.join(TMP_DIR, `${base}_discord_${Date.now()}.mp4`)
      : path.join(TMP_DIR, `${base}_discord_${Date.now()}.jpg`);

  if (kind === "video") {
    await compressVideo(inputPath, targetMB, outputPath, muteAudio, log);
  } else {
    await compressImage(inputPath, targetMB, outputPath, log);
  }

  return { outputPath, finalSizeMB: sizeMB(outputPath) };
}
