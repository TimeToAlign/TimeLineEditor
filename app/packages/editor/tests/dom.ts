import { readFileSync } from "node:fs";
import path from "node:path";
import { IDBFactory } from "fake-indexeddb";
import { parse } from "svelte/compiler";
import { vi } from "vitest";

/**
 * Stub what jsdom lacks and the canvas needs: `matchMedia` (Svelte Flow
 * follows the preferred colour scheme; no query matches) and
 * `ResizeObserver` (Svelte Flow watches its pane's size; jsdom lays nothing
 * out, so it never reports). Undone by `vi.unstubAllGlobals()`.
 */
export function stubLayout(): void {
  vi.stubGlobal("matchMedia", (media: string): MediaQueryList => {
    const list = {
      matches: false,
      media,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    };
    return list as MediaQueryList;
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
}

/**
 * Stub what the editor needs besides the layout: a fresh IndexedDB (the
 * autosave's), a modal `<dialog>`, which jsdom lacks: `showModal` sets
 * `open`, `close` removes it and fires `close`, and `getAnimations`, which
 * the canvas's animated elements call when they leave the drawing (jsdom
 * has no Web Animations; none run, so none are listed). The prototype
 * methods are installed once; the IndexedDB is undone by
 * `vi.unstubAllGlobals()`.
 */
export function stubEditor(): void {
  stubLayout();
  vi.stubGlobal("indexedDB", new IDBFactory());
  const dialog = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
  dialog.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  dialog.close ??= function (this: HTMLDialogElement) {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
  Element.prototype.getAnimations ??= () => [];
}

/** The source of the component `file`'s stylesheet, unscoped (a path under the package's `src/`). */
function stylesOf(file: string): string {
  const source = readFileSync(path.join(import.meta.dirname, "..", "src", file), "utf8");
  return parse(source, { modern: true }).css?.content.styles ?? "";
}

/** The editor's tokens, `--tilie-*` to its value, as its root declares them. */
const TOKENS: ReadonlyMap<string, string> = new Map(
  [...stylesOf("Editor.svelte").matchAll(/(--tilie-[\w-]+)\s*:\s*([^;]+);/g)].map(
    ([, name, value]) => [name as string, (value as string).trim()],
  ),
);

/**
 * `css` with every `var(--tilie-*)` that names an editor token replaced by
 * the token's value, inside out: jsdom resolves no custom property, so a
 * test reading a colour reads the value the editor's root gives it.
 */
function withTokens(css: string): string {
  let at = css;
  for (;;) {
    const next = at.replace(
      /var\((--tilie-[\w-]+)(?:,[^()]*(?:\([^()]*\))?[^()]*)?\)/g,
      (all, name) => TOKENS.get(name as string) ?? all,
    );
    if (next === at) return at;
    at = next;
  }
}

/**
 * Add the stylesheet of the component `file` (a path under the package's
 * `src/`) to the document as its
 * source writes it, unscoped, its editor tokens replaced by their values,
 * and return the `<style>` element for the
 * test to remove: Vitest leaves components' styles out of jsdom, so a test
 * reading what a component's own rules give an element
 * (`getComputedStyle`) adds them itself. The rules match the classes the
 * component's elements carry; jsdom resolves the cascade, not layout, and
 * no custom property, so the tokens are put in by `withTokens`.
 */
export function addStylesOf(file: string): HTMLStyleElement {
  const element = document.createElement("style");
  element.textContent = withTokens(stylesOf(file));
  document.head.append(element);
  return element;
}

/**
 * Each computed `opacity` below 1 of `element` and of its ancestors,
 * innermost first: the fading that applies to its text, none when empty.
 */
export function fadingsOf(element: Element): string[] {
  const found: string[] = [];
  for (let at: Element | null = element; at !== null; at = at.parentElement) {
    const opacity = getComputedStyle(at).opacity;
    if (opacity !== "" && Number(opacity) < 1) found.push(opacity);
  }
  return found;
}
