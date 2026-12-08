// @vitest-environment jsdom
/**
 * The shared controls: the button, the pair that keeps or drops an edit, and
 * the segmented control (README, "The shared controls").
 */

import { createRawSnippet, flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import Button from "../src/controls/Button.svelte";
import { notAppliedText } from "../src/controls/buttons.ts";
import EditPair from "../src/controls/EditPair.svelte";
import SegmentedControl from "../src/controls/SegmentedControl.svelte";

let mounted: ReturnType<typeof mount> | undefined;

afterEach(() => {
  if (mounted !== undefined) unmount(mounted);
  mounted = undefined;
  document.body.innerHTML = "";
});

const text = (words: string) => createRawSnippet(() => ({ render: () => `<span>${words}</span>` }));

function buttons(): HTMLButtonElement[] {
  return [...document.querySelectorAll("button")];
}

function key(element: Element, name: string): void {
  element.dispatchEvent(
    new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
  );
  flushSync();
}

describe("Button", () => {
  it("declares its variant and size, plain and regular by default", () => {
    const seen: unknown[] = [];
    for (const props of [
      {},
      { variant: "primary" as const },
      { variant: "danger" as const, size: "small" as const },
      { variant: "plain" as const, wide: true },
    ]) {
      mounted = mount(Button, { target: document.body, props: { ...props, children: text("Go") } });
      flushSync();
      const button = buttons()[0];
      seen.push([
        button?.type,
        button?.dataset.variant,
        ["primary", "plain", "danger", "small", "wide"].filter((c) =>
          button?.classList.contains(c),
        ),
      ]);
      unmount(mounted);
      mounted = undefined;
    }
    expect(seen).toEqual([
      ["button", "plain", ["plain"]],
      ["button", "primary", ["primary"]],
      ["button", "danger", ["danger", "small"]],
      ["button", "plain", ["plain", "wide"]],
    ]);
  });

  it("passes its attributes through, and a press calls onclick once unless disabled", () => {
    const onclick = vi.fn();
    const props = $state({
      "aria-label": "Close the panel",
      title: "Close",
      disabled: false,
      onclick,
      children: text("New group"),
    });
    mounted = mount(Button, { target: document.body, props });
    flushSync();
    const button = buttons()[0] as HTMLButtonElement;
    expect([button.getAttribute("aria-label"), button.title, button.textContent]).toEqual([
      "Close the panel",
      "Close",
      "New group",
    ]);
    button.click();
    expect(onclick).toHaveBeenCalledTimes(1);
    props.disabled = true;
    flushSync();
    button.click();
    expect([button.disabled, onclick.mock.calls.length]).toEqual([true, 1]);
  });
});

describe("the words of an edit not applied", () => {
  it("counts where counted, and says nothing while nothing is pending", () => {
    expect([1, 2, "uncounted" as const, 0, null].map(notAppliedText)).toEqual([
      "1 change not applied",
      "2 changes not applied",
      "Changes not applied",
      null,
      null,
    ]);
  });
});

describe("EditPair", () => {
  function pair(changes?: number | "uncounted" | null, more: object = {}) {
    const onkeep = vi.fn();
    const ondrop = vi.fn();
    const props = $state({
      keep: "Done",
      drop: "Cancel",
      onkeep,
      ondrop,
      ...(changes === undefined ? {} : { changes }),
      ...more,
    });
    mounted = mount(EditPair, { target: document.body, props });
    flushSync();
    return { onkeep, ondrop, props };
  }

  const line = () => document.querySelector('[data-testid="not-applied"]')?.textContent ?? null;

  it("shows keep as the primary button and drop as a plain one, neither red nor green", () => {
    pair();
    expect(buttons().map((b) => [b.textContent, b.dataset.variant])).toEqual([
      ["Done", "primary"],
      ["Cancel", "plain"],
    ]);
  });

  it("says how many changes are not applied, or that some are", () => {
    const seen = [1, 2, "uncounted" as const, 0, undefined].map((changes) => {
      pair(changes);
      const said = line();
      if (mounted !== undefined) unmount(mounted);
      mounted = undefined;
      return said;
    });
    expect(seen).toEqual([
      "1 change not applied",
      "2 changes not applied",
      "Changes not applied",
      null,
      null,
    ]);
  });

  it("hands each press to its owner once, and disables each button alone", () => {
    const { onkeep, ondrop, props } = pair(2);
    const [done, cancel] = buttons();
    done?.click();
    expect([onkeep.mock.calls.length, ondrop.mock.calls.length]).toEqual([1, 0]);
    cancel?.click();
    expect([onkeep.mock.calls.length, ondrop.mock.calls.length]).toEqual([1, 1]);
    Object.assign(props, { keepDisabled: true });
    flushSync();
    expect(buttons().map((b) => b.disabled)).toEqual([true, false]);
    Object.assign(props, { keepDisabled: false, dropDisabled: true });
    flushSync();
    expect(buttons().map((b) => b.disabled)).toEqual([false, true]);
  });

  it("binds the drop button for its owner", () => {
    const props = $state({
      keep: "Done",
      drop: "Cancel",
      onkeep: () => {},
      ondrop: () => {},
      dropButton: undefined as HTMLButtonElement | undefined,
    });
    mounted = mount(EditPair, { target: document.body, props });
    flushSync();
    expect(props.dropButton).toBe(buttons()[1]);
  });
});

describe("SegmentedControl", () => {
  type Shown = "editor" | "yaml" | "json" | "toml";
  const OPTIONS = [
    { value: "editor", label: "Editor" },
    { value: "yaml", label: "YAML" },
    { value: "json", label: "JSON" },
    { value: "toml", label: "TOML" },
  ] as const;

  function control(more: object = {}) {
    const onchoose = vi.fn();
    const props = $state({
      options: OPTIONS as readonly { value: Shown; label: string; refused?: string }[],
      value: "yaml" as Shown,
      label: "Format",
      onchoose,
      ...more,
    });
    mounted = mount(SegmentedControl<Shown>, { target: document.body, props });
    flushSync();
    return { onchoose, props };
  }

  const radio = (label: string) =>
    buttons().find((b) => b.textContent === label) as HTMLButtonElement;
  const checked = () =>
    buttons()
      .filter((b) => b.getAttribute("aria-checked") === "true")
      .map((b) => b.textContent);

  it("is one radio group of radios, the chosen one checked and the tab stop", () => {
    control();
    const group = document.querySelector('[role="radiogroup"]');
    expect(group?.getAttribute("aria-label")).toBe("Format");
    expect(
      buttons().map((b) => [
        b.getAttribute("role"),
        b.textContent,
        b.getAttribute("aria-checked"),
        b.tabIndex,
      ]),
    ).toEqual([
      ["radio", "Editor", "false", -1],
      ["radio", "YAML", "true", 0],
      ["radio", "JSON", "false", -1],
      ["radio", "TOML", "false", -1],
    ]);
  });

  it("chooses by a press", () => {
    const { onchoose, props } = control();
    radio("JSON").click();
    flushSync();
    expect([props.value, onchoose.mock.calls, checked()]).toEqual(["json", [["json"]], ["JSON"]]);
  });

  it("moves the choice and the focus with the arrows, Home and End, wrapping around", () => {
    const { props } = control();
    const seen: unknown[] = [];
    for (const [from, name] of [
      ["yaml", "ArrowRight"],
      ["yaml", "ArrowDown"],
      ["editor", "ArrowLeft"],
      ["yaml", "ArrowUp"],
      ["yaml", "Home"],
      ["yaml", "End"],
    ] as const) {
      props.value = from;
      flushSync();
      const start = buttons().find((b) => b.tabIndex === 0) as HTMLButtonElement;
      start.focus();
      key(start, name);
      seen.push([props.value, document.activeElement?.textContent]);
    }
    expect(seen).toEqual([
      ["json", "JSON"],
      ["json", "JSON"],
      ["toml", "TOML"],
      ["editor", "Editor"],
      ["editor", "Editor"],
      ["toml", "TOML"],
    ]);
  });

  it("disables a refused option, says why, and skips it", () => {
    const { props } = control({
      options: OPTIONS.map((o) => (o.value === "json" ? { ...o, refused: "needs a server" } : o)),
    });
    expect([radio("JSON").disabled, radio("JSON").title]).toEqual([true, "JSON: needs a server"]);
    key(radio("YAML"), "ArrowRight");
    expect(props.value).toBe("toml");
  });

  it("while disabled, takes no choice and keeps the chosen one checked", () => {
    const { props, onchoose } = control({ disabled: true });
    expect(buttons().map((b) => b.disabled)).toEqual([true, true, true, true]);
    key(radio("YAML"), "ArrowRight");
    expect([props.value, onchoose.mock.calls.length, checked()]).toEqual(["yaml", 0, ["YAML"]]);
  });
});
