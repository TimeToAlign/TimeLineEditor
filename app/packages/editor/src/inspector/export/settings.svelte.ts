/**
 * The choices of the export section, kept by its host so that they
 * survive the section leaving the page (another tab shown).
 */

import type { ExportChoices, ExportFormat } from "./output.ts";
import type { Background } from "./raster.ts";

/** The export section's choices, as Svelte state. */
export class ExportSettings implements ExportChoices {
  format: ExportFormat = $state("svg");
  /** The file's stem as typed; `null` for the one derived from the selection. */
  stem: string | null = $state(null);
  scale = $state(2);
  background: Background = $state("transparent");
  embedFonts = $state(false);
  standalone = $state(true);
  includeFonts = $state(true);
  fontDirectory = $state(".");
}
