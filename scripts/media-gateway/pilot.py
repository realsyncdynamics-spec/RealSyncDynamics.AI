#!/usr/bin/env python3
"""Offline-Inhouse-Pilot: lokale MP4-Vorschau + SRT, keine Provider/DB/HTTP."""
import argparse
import fcntl
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import time

FORMATS = {"9x16": (720, 1280), "16x9": (1280, 720), "1x1": (720, 720)}
MAX_INPUT = 256 * 1024 * 1024
MAX_SRT = 256 * 1024
MAX_OUTPUT = 128 * 1024 * 1024
MAX_DURATION = 120
MIN_FREE = 512 * 1024 * 1024
TIMESTAMP = re.compile(r"^(\d{2}):(\d{2}):(\d{2}),(\d{3}) --> (\d{2}):(\d{2}):(\d{2}),(\d{3})$")


class PilotError(Exception):
    pass


def local_file(path, suffix, maximum):
    path = Path(path)
    if path.is_symlink() or path.suffix.lower() != suffix:
        raise PilotError("Nur lokale reguläre Dateien im vorgegebenen Format erlaubt.")
    if not stat.S_ISREG(path.stat().st_mode) or not 0 < path.stat().st_size <= maximum:
        raise PilotError("Eingabedatei fehlt, ist leer oder überschreitet das Limit.")
    return path.resolve(strict=True)


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def run(args, timeout):
    # Keine Shell, keine Netzwerkprotokolle, keine Fremd-URLs, keine Eingabe via stdin.
    try:
        result = subprocess.run(args, stdin=subprocess.DEVNULL, capture_output=True,
                                timeout=timeout, check=False)
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise PilotError("Lokales Medienwerkzeug fehlt oder hat das Zeitlimit erreicht.") from exc
    if result.returncode:
        # Keine Eingabepfade oder Anbieterantworten in den Prüfpfad übernehmen.
        raise PilotError(f"Lokales Medienwerkzeug fehlgeschlagen (Exit {result.returncode}).")
    return result.stdout


def probe(path):
    raw = run(["ffprobe", "-v", "error", "-protocol_whitelist", "file",
               "-f", "mov", "-show_entries",
               "stream=codec_type,codec_name,width,height:format=duration,size",
               "-of", "json", str(path)], 15)
    try:
        result = json.loads(raw)
        duration = float(result["format"]["duration"])
        videos = [s for s in result["streams"] if s["codec_type"] == "video"]
        if len(videos) != 1 or not math.isfinite(duration) or not 0 < duration <= MAX_DURATION:
            raise ValueError()
        width, height = videos[0]["width"], videos[0]["height"]
        if not (1 <= width <= 4096 and 1 <= height <= 4096):
            raise ValueError()
        return {"duration_seconds": duration, "width": width, "height": height,
                "video_codec": videos[0]["codec_name"],
                "audio_tracks": sum(s["codec_type"] == "audio" for s in result["streams"]),
                "subtitle_tracks": sum(s["codec_type"] == "subtitle" for s in result["streams"]),
                "bytes": path.stat().st_size, "sha256": sha256(path)}
    except (KeyError, ValueError, TypeError) as exc:
        raise PilotError("Ungültige oder nicht unterstützte Videodaten.") from exc


def timestamp_ms(parts):
    h, m, s, ms = map(int, parts)
    if m > 59 or s > 59:
        raise PilotError("Ungültiger SRT-Zeitcode.")
    return ((h * 60 + m) * 60 + s) * 1000 + ms


def validate_srt(path, duration):
    try:
        raw = path.read_text(encoding="utf-8-sig")
    except UnicodeError as exc:
        raise PilotError("SRT muss UTF-8 sein.") from exc
    blocks = re.split(r"\n[ \t]*\n", raw.strip())
    previous_end = 0
    cues = []
    for i, block in enumerate(blocks, 1):
        lines = block.splitlines()
        match = TIMESTAMP.fullmatch(lines[1]) if len(lines) >= 3 else None
        if not match or lines[0].strip() != str(i) or not any(s.strip() for s in lines[2:]):
            raise PilotError("Ungültiger SRT-Block oder nicht fortlaufende Nummerierung.")
        start = timestamp_ms(match.groups()[:4])
        end = timestamp_ms(match.groups()[4:])
        if not previous_end <= start < end <= round(duration * 1000):
            raise PilotError("SRT-Zeitfenster überlappen sich oder liegen außerhalb des Videos.")
        cues.append({"start_ms": start, "end_ms": end})
        previous_end = end
    if not 1 <= len(cues) <= 500:
        raise PilotError("Ungültige Anzahl Untertitel.")
    return cues


def write_manifest(folder, manifest):
    tmp = folder / ".manifest.tmp"
    tmp.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, folder / "manifest.json")


def export_one(video, srt, output, width, height):
    vf = (f"scale={width}:{height}:force_original_aspect_ratio=decrease:"
          "force_divisible_by=2,pad="
          f"{width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1")
    run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-n",
         "-protocol_whitelist", "file", "-threads", "1", "-f", "mov", "-i", str(video),
         "-protocol_whitelist", "file", "-f", "srt", "-i", str(srt),
         "-map", "0:v:0", "-map", "0:a:0?", "-map", "1:s:0", "-map_metadata", "-1",
         "-map_chapters", "-1", "-filter_threads", "1", "-vf", vf,
         "-c:v", "libx264", "-threads", "1", "-r", "24", "-preset", "veryfast",
         "-crf", "23", "-maxrate", "5M", "-bufsize", "10M", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-b:a", "128k", "-c:s", "mov_text", "-metadata:s:s:0", "language=deu",
         "-movflags", "+faststart", "-fs", str(MAX_OUTPUT), "-t", str(MAX_DURATION),
         str(output)], 180)
    return probe(output)


def execute(video_path, subtitle_path, output_path):
    started = time.monotonic()
    video = local_file(video_path, ".mp4", MAX_INPUT)
    srt = local_file(subtitle_path, ".srt", MAX_SRT)
    output = Path(output_path).absolute()
    parent = output.parent.resolve(strict=True)
    # Der Ausgabe-Elternordner ist ein privater, durch den Betreiber kontrollierter Ort.
    if not parent.is_dir() or output.exists() or output.is_symlink():
        raise PilotError("Ausgabeordner muss neu sein; existierende Ausgaben werden nie überschrieben.")
    if shutil.disk_usage(parent).free < MIN_FREE:
        raise PilotError("Zu wenig freier Speicher für den Pilot.")
    lock_path = parent / ".realsync-media-pilot.lock"
    fd = os.open(lock_path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as exc:
            raise PilotError("Ein Pilotauftrag läuft bereits in diesem Arbeitsverzeichnis.") from exc
        # Feste lokale Eingaben prüfen, bevor ein Auftrag geschrieben wird.
        source = probe(video)
        cues = validate_srt(srt, source["duration_seconds"])
        output = parent / output.name
        output.mkdir(mode=0o700, exist_ok=False)
        manifest = {"schema": 1, "mode": "offline_inhouse", "status": "processing",
                    "provider_calls": 0, "external_provider_cost_usd": 0,
                    "total_cost_usd": None, "publish_allowed": False,
                    "source": source, "subtitles_sha256": sha256(srt),
                    "subtitle_cues": cues, "exports": []}
        write_manifest(output, manifest)
        try:
            for label, (width, height) in FORMATS.items():
                target = output / f"preview-{label}.mp4"
                info = export_one(video, srt, target, width, height)
                if (info["width"], info["height"]) != (width, height) or (
                    abs(info["duration_seconds"] - source["duration_seconds"]) > 0.15
                    or info["subtitle_tracks"] != 1
                    or info["audio_tracks"] != min(source["audio_tracks"], 1)
                    or not 0 < info["bytes"] < MAX_OUTPUT
                ):
                    raise PilotError("Ausgabeprüfung fehlgeschlagen.")
                manifest["exports"].append({"format": label, "file": target.name, **info})
            if sha256(video) != source["sha256"] or sha256(srt) != manifest["subtitles_sha256"]:
                raise PilotError("Eingabe wurde während der Bearbeitung geändert.")
            manifest["status"] = "review_required"
        except BaseException:
            for target in output.glob("preview-*.mp4"):
                target.unlink(missing_ok=True)
            manifest["exports"] = []
            manifest["status"] = "failed"
            raise
        finally:
            manifest["elapsed_seconds"] = round(time.monotonic() - started, 2)
            write_manifest(output, manifest)
        return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--video", required=True, help="Freigegebene lokale MP4")
    parser.add_argument("--subtitles", required=True, help="Lokale deutsche SRT")
    parser.add_argument("--output-dir", required=True, help="Neuer Ordner unter privatem Arbeitsverzeichnis")
    args = parser.parse_args()
    try:
        manifest = execute(args.video, args.subtitles, args.output_dir)
    except (PilotError, OSError) as exc:
        print(str(exc) if isinstance(exc, PilotError) else "Lokaler Dateizugriff fehlgeschlagen.", file=sys.stderr)
        return 1
    print(json.dumps({k: manifest[k] for k in ("status", "provider_calls", "elapsed_seconds")}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
