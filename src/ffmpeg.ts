import { execFile, execFileSync, spawn } from "child_process";
import { existsSync, readdirSync } from "fs";
import { promisify } from "util";
import os from "os";
import path from "path";

const execFileAsync = promisify(execFile);

// Common install locations on Windows, checked if the binary isn't already on PATH.
const FALLBACK_DIRS = ["C:\\Program Files\\ffmpeg\\bin", "C:\\ffmpeg\\bin"];

// Raycast's extension process doesn't always inherit a freshly-updated PATH or
// every env var the regular shell has, so we derive the winget packages dir
// from both LOCALAPPDATA (if present) and the home directory as a fallback.
function wingetPackagesDirs(): string[] {
  const dirs = new Set<string>();
  if (process.env.LOCALAPPDATA) {
    dirs.add(
      path.join(process.env.LOCALAPPDATA, "Microsoft", "WinGet", "Packages"),
    );
  }
  dirs.add(
    path.join(
      os.homedir(),
      "AppData",
      "Local",
      "Microsoft",
      "WinGet",
      "Packages",
    ),
  );
  return [...dirs];
}

function findWingetFfmpegDir(): string | null {
  for (const base of wingetPackagesDirs()) {
    if (!existsSync(base)) continue;
    try {
      const entries = readdirSync(base);
      const ffmpegPkg = entries.find((e) =>
        e.toLowerCase().startsWith("gyan.ffmpeg"),
      );
      if (!ffmpegPkg) continue;
      const pkgDir = path.join(base, ffmpegPkg);
      const buildDirs = readdirSync(pkgDir).filter((e) =>
        e.toLowerCase().startsWith("ffmpeg-"),
      );
      if (buildDirs.length === 0) continue;
      return path.join(pkgDir, buildDirs[0], "bin");
    } catch {
      continue;
    }
  }
  return null;
}

let resolvedBinDir: string | null | undefined;

function resolveBinDir(): string | null {
  if (resolvedBinDir !== undefined) return resolvedBinDir;
  for (const dir of FALLBACK_DIRS) {
    if (existsSync(path.join(dir, "ffmpeg.exe"))) {
      resolvedBinDir = dir;
      return resolvedBinDir;
    }
  }
  const winget = findWingetFfmpegDir();
  if (winget && existsSync(path.join(winget, "ffmpeg.exe"))) {
    resolvedBinDir = winget;
    return resolvedBinDir;
  }
  resolvedBinDir = null;
  return null;
}

function resolveBinary(name: "ffmpeg" | "ffprobe"): string {
  const dir = resolveBinDir();
  return dir ? path.join(dir, `${name}.exe`) : name;
}

export function checkFfmpegAvailable(): boolean {
  if (resolveBinDir()) return true;
  // last resort: maybe it really is reachable via this process's PATH
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

// Installs ffmpeg via winget (Windows' built-in package manager, no admin
// rights or extra trust needed beyond what winget itself requires). Throws
// if winget itself is unavailable or the install fails.
export async function installFfmpeg(
  onOutput?: (chunk: string) => void,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      "winget",
      [
        "install",
        "--id",
        "Gyan.FFmpeg",
        "-e",
        "--accept-source-agreements",
        "--accept-package-agreements",
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    child.stdout?.on("data", (d) => onOutput?.(d.toString()));
    child.stderr?.on("data", (d) => onOutput?.(d.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`winget exited with code ${code}`));
    });
  });
  // force re-detection now that ffmpeg may have just been installed
  resolvedBinDir = undefined;
}

export async function getDurationSeconds(filePath: string): Promise<number> {
  const { stdout } = await execFileAsync(resolveBinary("ffprobe"), [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    filePath,
  ]);
  return parseFloat(stdout.trim());
}

export async function runFfmpeg(args: string[]): Promise<void> {
  await execFileAsync(resolveBinary("ffmpeg"), args, {
    maxBuffer: 1024 * 1024 * 50,
  });
}
