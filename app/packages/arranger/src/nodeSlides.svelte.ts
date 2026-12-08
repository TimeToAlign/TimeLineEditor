import { untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { Slides } from "./entries.svelte.ts";
import { SOURCE_ATTRIBUTE } from "./gesture.ts";
import { slide } from "./motion.ts";

/** What a block node's slides read of it. */
export interface SlidesHost {
  /** The entries below the raised cards: each new array is a redraw. */
  readonly drawn: () => unknown;
  readonly reducedMotion: () => boolean;
  /** Whether the drawn element `element` may slide: never the block's own rectangle nor a hidden element. */
  readonly slides: (element: Element) => boolean;
}

/**
 * The slide of a reorder in a block node (`Slides`): the elements below the
 * raised cards are measured before a redraw only while the elements slide,
 * and after it each that moved slides to its new place; a hidden element
 * (the dragged card, which its copy stands for) never slides, so it always
 * lies where it drops and its copy settles there. Any other redraw measures
 * nothing. Made while the node is initialised, whose effects it adds.
 */
export class NodeSlides {
  /**
   * Whether the elements slide to their new places when the block is drawn
   * again: only while a reorder (of cards or of bands) previews an order, and
   * through the redraw of its drop or its abort, never under reduced motion.
   * Any other redraw (a resize's preview, an item drag, an edit, an undo)
   * moves them at once, so a preview is always exactly where the pointer put
   * it. Read when a redraw is about to be rendered, so it is no state.
   */
  sliding = false;

  /** The node's `<svg>`, whose elements a sliding redraw measures; read when a redraw is rendered, no state. */
  #svg: SVGSVGElement | undefined;

  readonly #slides = new Slides();

  /** Keep the node's `<svg>` while it is mounted. */
  readonly keepSvg: Attachment<SVGSVGElement> = (element) => {
    this.#svg = element;
    return () => {
      this.#svg = undefined;
    };
  };

  constructor(host: SlidesHost) {
    $effect.pre(() => {
      void host.drawn();
      untrack(() => {
        const svg = this.#svg;
        if (!this.sliding || host.reducedMotion() || svg === undefined) return;
        this.#slides.measure(
          Array.from(svg.children).filter((element) => element.hasAttribute(SOURCE_ATTRIBUTE)),
        );
      });
    });

    $effect(() => {
      void host.drawn();
      untrack(() =>
        this.#slides.play((element, rects) => {
          if (!host.slides(element)) return null;
          return this.sliding && !host.reducedMotion() ? slide(element, rects) : null;
        }),
      );
    });

    $effect(() => () => this.#slides.stop());
  }
}
