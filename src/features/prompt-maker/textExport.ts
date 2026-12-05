/**
 * Prompt Maker — Kopieren und TXT-Download.
 */
import type { PromptFormat } from './types';

/** UTF-8 mit BOM, damit ältere Windows-Editoren Umlaute korrekt anzeigen. */
export function makeTxtBlob(text: string): Blob {
  return new Blob(['﻿', text], { type: 'text/plain;charset=utf-8' });
}

const FILE_PREFIX: Record<PromptFormat, string> = {
  video: 'video',
  image: 'bild',
  landing: 'landingpage',
  website: 'webseite',
};

export function promptFileName(format: PromptFormat, date: Date = new Date()): string {
  const day = date.toISOString().slice(0, 10);
  return `prompt-${FILE_PREFIX[format]}-${day}.txt`;
}

/** Dateiname der maschinenlesbaren Projektspezifikation (AP-10). */
export function specFileName(format: PromptFormat, date: Date = new Date()): string {
  const day = date.toISOString().slice(0, 10);
  return `projektspezifikation-${FILE_PREFIX[format]}-${day}.json`;
}

export function makeJsonBlob(json: string): Blob {
  return new Blob([json], { type: 'application/json;charset=utf-8' });
}

export function downloadTxt(fileName: string, text: string): boolean {
  return downloadBlob(fileName, makeTxtBlob(text));
}

export function downloadJson(fileName: string, json: string): boolean {
  return downloadBlob(fileName, makeJsonBlob(json));
}

function downloadBlob(fileName: string, blob: Blob): boolean {
  try {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Kopiert über die Clipboard-API; ohne Berechtigung oder in unsicheren
 * Kontexten über ein verstecktes Textfeld. `false` heißt: nicht kopiert.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* Rückfall unten */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
    area.remove();
    return Boolean(ok);
  } catch {
    return false;
  }
}
