/**
 * The drawing's two fonts and their licences, as the schema package ships
 * them, for an export to carry: embedded in an SVG as base64, or beside a
 * TikZ document in a ZIP. Each file is an asset of the build, fetched the
 * first time an export needs it and kept.
 */

import type { EmbeddedFonts } from "@timetoalign/tilie-writers";
import textFontUrl from "@timetoalign/timetoshare/fonts/DejaVuSans.ttf?url";
import textLicenceUrl from "@timetoalign/timetoshare/fonts/DejaVuSans-LICENSE?url";
import musicLicenceUrl from "@timetoalign/timetoshare/fonts/NotoMusic-LICENSE?url";
import musicFontUrl from "@timetoalign/timetoshare/fonts/NotoMusic-Regular.ttf?url";

/** A file an export carries: its name and its bytes. */
export interface BundledFile {
  readonly name: string;
  readonly bytes: Uint8Array;
}

/** Where an export finds the fonts: as base64 for an SVG, as files for a ZIP. */
export interface FontSource {
  embedded(): Promise<EmbeddedFonts>;
  /** The text font, the music font, then their licences, in this order. */
  files(): Promise<readonly BundledFile[]>;
}

/** The four files, by name, in the order a ZIP lists them. */
const FILES: readonly (readonly [string, string])[] = [
  ["DejaVuSans.ttf", textFontUrl],
  ["NotoMusic-Regular.ttf", musicFontUrl],
  ["DejaVuSans-LICENSE", textLicenceUrl],
  ["NotoMusic-LICENSE", musicLicenceUrl],
];

/** The bytes the encoder turns into one string at a time, a multiple of 3 below the argument limit. */
const CHUNK = 0x8000 - (0x8000 % 3);

/** `bytes` as standard padded base64 without line breaks. */
export function base64Of(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let start = 0; start < bytes.length; start += CHUNK) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(start, start + CHUNK))));
  }
  return parts.join("");
}

async function fetched(name: string, url: string): Promise<BundledFile> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`the font file ${name} could not be loaded (HTTP ${response.status}).`);
  }
  return { name, bytes: new Uint8Array(await response.arrayBuffer()) };
}

/** The fonts of the build: each file fetched once, a failed fetch tried again next time. */
export function bundledFonts(): FontSource {
  let files: Promise<readonly BundledFile[]> | null = null;
  const load = (): Promise<readonly BundledFile[]> => {
    if (files === null) {
      files = Promise.all(FILES.map(([name, url]) => fetched(name, url)));
      files.catch(() => {
        files = null;
      });
    }
    return files;
  };
  let encoded: Promise<EmbeddedFonts> | null = null;
  const encode = async (): Promise<EmbeddedFonts> => {
    const [text, music] = await load();
    if (text === undefined || music === undefined) throw new Error("the font files are missing.");
    return { text: base64Of(text.bytes), music: base64Of(music.bytes) };
  };
  return {
    files: load,
    embedded() {
      if (encoded === null) {
        encoded = encode();
        encoded.catch(() => {
          encoded = null;
        });
      }
      return encoded;
    },
  };
}

/** The fonts of this build, shared by every export section. */
export const BUNDLED_FONTS: FontSource = bundledFonts();
