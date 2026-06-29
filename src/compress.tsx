import {
  Action,
  ActionPanel,
  Clipboard,
  Detail,
  Form,
  Icon,
  List,
  showToast,
  Toast,
  open,
} from "@raycast/api";
import { useState } from "react";
import path from "path";
import { checkFfmpegAvailable, installFfmpeg } from "./ffmpeg";
import { cleanupOldOutputs, compressFile, kindOf } from "./compressor";

interface FileStatus {
  inputPath: string;
  outputPath?: string;
  state: "pending" | "running" | "done" | "error" | "skipped";
  message: string;
}

export default function Command() {
  const [statuses, setStatuses] = useState<FileStatus[] | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [ffmpegMissing, setFfmpegMissing] = useState(false);
  const [installing, setInstalling] = useState(false);

  async function handleSubmit(values: {
    files: string[];
    targetMB: string;
    muteAudio: boolean;
  }) {
    cleanupOldOutputs();

    if (!checkFfmpegAvailable()) {
      setFfmpegMissing(true);
      return;
    }

    const targetMB = parseFloat(values.targetMB);
    if (!values.files?.length) {
      await showToast({
        style: Toast.Style.Failure,
        title: "Pick at least one file",
      });
      return;
    }
    if (isNaN(targetMB) || targetMB <= 0) {
      await showToast({
        style: Toast.Style.Failure,
        title: "Target size must be a positive number",
      });
      return;
    }

    const initial: FileStatus[] = values.files.map((f) => ({
      inputPath: f,
      state: "pending",
      message: "",
    }));
    setStatuses(initial);
    setIsRunning(true);

    for (let i = 0; i < values.files.length; i++) {
      const filePath = values.files[i];
      const kind = kindOf(filePath);

      if (kind === "unsupported") {
        setStatuses((prev) =>
          prev!.map((s, idx) =>
            idx === i
              ? { ...s, state: "skipped", message: "Unsupported file type" }
              : s,
          ),
        );
        continue;
      }

      setStatuses((prev) =>
        prev!.map((s, idx) =>
          idx === i ? { ...s, state: "running", message: "Compressing..." } : s,
        ),
      );

      try {
        const result = await compressFile(
          filePath,
          targetMB,
          values.muteAudio,
          (msg) => {
            setStatuses((prev) =>
              prev
                ? prev.map((s, idx) => (idx === i ? { ...s, message: msg } : s))
                : prev,
            );
          },
        );

        // Single file: copy straight to the clipboard so it can be pasted into
        // Discord directly. Multiple files: leave a per-item action instead,
        // since the clipboard can only hold one of them at a time.
        let copiedNote = "";
        if (values.files.length === 1) {
          await Clipboard.copy({ file: result.outputPath });
          copiedNote = " — copied to clipboard, Ctrl+V to paste";
        }

        setStatuses((prev) =>
          prev!.map((s, idx) =>
            idx === i
              ? {
                  ...s,
                  outputPath: result.outputPath,
                  state: "done",
                  message: `${path.basename(result.outputPath)} — ${result.finalSizeMB.toFixed(2)} MB${copiedNote}`,
                }
              : s,
          ),
        );
      } catch (e) {
        const err = e instanceof Error ? e.message : String(e);
        setStatuses((prev) =>
          prev
            ? prev.map((s, idx) =>
                idx === i ? { ...s, state: "error", message: err } : s,
              )
            : prev,
        );
      }
    }

    setIsRunning(false);
    await showToast({
      style: Toast.Style.Success,
      title: "Compression finished",
    });
  }

  async function handleInstallFfmpeg() {
    setInstalling(true);
    const toast = await showToast({
      style: Toast.Style.Animated,
      title: "Installing ffmpeg via winget...",
      message: "This can take a minute, grab a coffee.",
    });
    try {
      await installFfmpeg();
      toast.style = Toast.Style.Success;
      toast.title = "ffmpeg installed";
      toast.message = "You can compress files now.";
      setFfmpegMissing(false);
    } catch (e) {
      toast.style = Toast.Style.Failure;
      toast.title = "Install failed";
      toast.message = e instanceof Error ? e.message : String(e);
    } finally {
      setInstalling(false);
    }
  }

  if (ffmpegMissing) {
    return (
      <Detail
        markdown={[
          "# ffmpeg is required",
          "",
          "This extension uses ffmpeg to compress videos and images — it does **not** bundle it, so it needs to be installed once on your machine.",
          "",
          "Click **Install ffmpeg** below to install it automatically via winget (Windows' built-in package manager — no extra trust beyond what winget itself requires).",
          "",
          "Prefer to do it yourself? Run this in a terminal:",
          "",
          "```",
          "winget install --id Gyan.FFmpeg -e",
          "```",
          "",
          "Then come back and run this command again.",
        ].join("\n")}
        actions={
          <ActionPanel>
            <Action
              title="Install Ffmpeg"
              icon={Icon.Download}
              onAction={handleInstallFfmpeg}
              autoFocus
            />
            {installing && <Action title="Installing…" onAction={() => {}} />}
          </ActionPanel>
        }
      />
    );
  }

  if (statuses) {
    return (
      <List isLoading={isRunning} navigationTitle="Compressing for Discord">
        {statuses.map((s) => (
          <List.Item
            key={s.inputPath}
            icon={iconFor(s.state)}
            title={path.basename(s.inputPath)}
            subtitle={s.message}
            actions={
              s.state === "done" && s.outputPath ? (
                <ActionPanel>
                  <Action.CopyToClipboard
                    title="Copy to Clipboard"
                    content={{ file: s.outputPath }}
                  />
                  <Action
                    title="Open Containing Folder"
                    icon={Icon.Folder}
                    onAction={() => open(path.dirname(s.outputPath!))}
                  />
                </ActionPanel>
              ) : undefined
            }
          />
        ))}
      </List>
    );
  }

  return (
    <Form
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Compress" onSubmit={handleSubmit} />
        </ActionPanel>
      }
    >
      <Form.FilePicker
        id="files"
        title="Files"
        allowMultipleSelection
        canChooseDirectories={false}
        info="Pick the videos or images you want to shrink for Discord."
      />
      <Form.TextField
        id="targetMB"
        title="Target size (MB)"
        defaultValue="10"
      />
      <Form.Checkbox
        id="muteAudio"
        label="Mute audio in output video"
        defaultValue={false}
        info="Strips the audio track entirely, freeing up bitrate for video quality. Images are unaffected."
      />
      <Form.Description text="Compressed files are written to a temp folder (auto-deleted after 24h) and copied to your clipboard for pasting. Originals are never modified." />
    </Form>
  );
}

function iconFor(state: FileStatus["state"]): Icon {
  switch (state) {
    case "pending":
      return Icon.Circle;
    case "running":
      return Icon.CircleProgress;
    case "done":
      return Icon.CheckCircle;
    case "error":
      return Icon.XMarkCircle;
    case "skipped":
      return Icon.MinusCircle;
  }
}
