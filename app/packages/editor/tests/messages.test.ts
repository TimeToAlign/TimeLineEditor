/** The message system; the expected values are stated in `README.md` ("The message bar"). */

import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import PropertiesPanel from "../src/inspector/PropertiesPanel.svelte";
import { PropertyDrafts } from "../src/inspector/propertyDrafts.svelte.ts";
import MessageBar from "../src/MessageBar.svelte";
import { HOW_TO_START_A_SERVER } from "../src/matchClaims.svelte.ts";
import {
  INFO_DURATION_MS,
  INFO_MS_PER_WORD,
  infoDurationOf,
  Messages,
} from "../src/messages.svelte.ts";
import { storeOf } from "./support.ts";

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

/** The messages shown as [level, text]. */
const shown = (messages: Messages) => messages.shown.map(({ level, text }) => [level, text]);

/** Dismiss every message shown, one by one, by its id. */
function dismissAll(messages: Messages): void {
  for (const { id } of messages.shown) messages.dismiss(id);
}

describe("the messages", () => {
  it("list the three levels in the order posted, and only information leaves, after 3000 ms", () => {
    vi.useFakeTimers();
    const messages = new Messages();
    messages.post("warning", "Refused.");
    messages.post("info", "Copied 2.0.");
    messages.post("error", "Not saved.");
    expect(INFO_DURATION_MS).toBe(3000);
    const all = [
      ["warning", "Refused."],
      ["info", "Copied 2.0."],
      ["error", "Not saved."],
    ];
    expect(shown(messages)).toEqual(all);
    vi.advanceTimersByTime(2999);
    expect(shown(messages)).toEqual(all);
    vi.advanceTimersByTime(1);
    const staying = [
      ["warning", "Refused."],
      ["error", "Not saved."],
    ];
    expect(shown(messages)).toEqual(staying);
    vi.advanceTimersByTime(60_000);
    expect(shown(messages)).toEqual(staying);
    dismissAll(messages);
    expect(shown(messages)).toEqual([]);
  });

  it("keep information for 300 ms a word, never less than 3000 ms", () => {
    const words = (count: number) => Array.from({ length: count }, () => "word").join(" ");
    expect(INFO_MS_PER_WORD).toBe(300);
    expect([
      infoDurationOf(words(10)),
      infoDurationOf(words(11)),
      infoDurationOf(""),
      infoDurationOf("  \n "),
      infoDurationOf(`  ${words(5)}  \n  ${words(6)}  `),
    ]).toEqual([3000, 3300, 3000, 3000, 3300]);
    expect(infoDurationOf(HOW_TO_START_A_SERVER)).toBe(36 * INFO_MS_PER_WORD);
  });

  it("show the information on starting a server until its reading time is up", () => {
    vi.useFakeTimers();
    const messages = new Messages();
    messages.post("info", HOW_TO_START_A_SERVER);
    vi.advanceTimersByTime(infoDurationOf(HOW_TO_START_A_SERVER) - 1);
    expect(shown(messages)).toEqual([["info", HOW_TO_START_A_SERVER]]);
    vi.advanceTimersByTime(1);
    expect(shown(messages)).toEqual([]);
  });

  it("show information of one text once, timed from its last posting; warnings and errors as often as posted", () => {
    vi.useFakeTimers();
    const messages = new Messages();
    messages.post("info", "Again.");
    vi.advanceTimersByTime(1000);
    messages.post("warning", "Again.");
    vi.advanceTimersByTime(1000);
    messages.post("info", "Again.");
    expect([shown(messages), vi.getTimerCount()]).toEqual([
      [
        ["warning", "Again."],
        ["info", "Again."],
      ],
      1,
    ]);
    vi.advanceTimersByTime(2999);
    expect(shown(messages)).toEqual([
      ["warning", "Again."],
      ["info", "Again."],
    ]);
    vi.advanceTimersByTime(1);
    expect(shown(messages)).toEqual([["warning", "Again."]]);
    messages.post("warning", "Again.");
    messages.post("error", "Twice.");
    messages.post("error", "Twice.");
    expect(shown(messages)).toEqual([
      ["warning", "Again."],
      ["warning", "Again."],
      ["error", "Twice."],
      ["error", "Twice."],
    ]);
  });

  it("clear the timer of information dismissed early or disposed", () => {
    vi.useFakeTimers();
    const messages = new Messages();
    messages.post("info", "First.");
    dismissAll(messages);
    expect([shown(messages), vi.getTimerCount()]).toEqual([[], 0]);
    messages.post("info", "Second.");
    messages.post("info", "Third.");
    expect(vi.getTimerCount()).toBe(2);
    messages.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});

/** The lines of the bar's announcer `testid`, each its level word and text. */
const announced = (testid: string) =>
  [...(document.querySelector(`[data-testid="${testid}"]`)?.querySelectorAll("p") ?? [])].map(
    (line) => line.textContent,
  );

describe("the bar", () => {
  it("holds both announcers before the first message, and each takes the lines of its levels", () => {
    const messages = new Messages();
    const bar = mount(MessageBar, {
      target: document.body,
      props: {
        get messages() {
          return messages.shown;
        },
        ondismiss: (id: number) => messages.dismiss(id),
      },
    });
    flushSync();
    const roles = () =>
      [...document.querySelectorAll("[role=status], [role=alert]")].map((region) => [
        region.getAttribute("role"),
        region.getAttribute("data-testid"),
      ]);
    const both = [
      ["status", "messages-status"],
      ["alert", "messages-alert"],
    ];
    expect([roles(), announced("messages-status"), announced("messages-alert")]).toEqual([
      both,
      [],
      [],
    ]);
    messages.post("warning", "Refused.");
    messages.post("info", "Copied.");
    messages.post("error", "Not saved.");
    flushSync();
    expect([roles(), announced("messages-status"), announced("messages-alert")]).toEqual([
      both,
      ["Info: Copied."],
      ["Warning: Refused.", "Error: Not saved."],
    ]);
    const info = messages.shown.find((message) => message.level === "info");
    if (info === undefined) throw new Error("no information shown");
    messages.dismiss(info.id);
    flushSync();
    expect([announced("messages-status"), announced("messages-alert")]).toEqual([
      [],
      ["Warning: Refused.", "Error: Not saved."],
    ]);
    unmount(bar);
    messages.dispose();
  });

  it("shows each message in its own card, with its level's word and no live role, and dismisses one on its button", () => {
    const messages = new Messages();
    const focused = document.createElement("button");
    document.body.append(focused);
    focused.focus();
    messages.post("warning", "Refused.");
    messages.post("info", "Copied.");
    messages.post("error", "Not saved.");
    const bar = mount(MessageBar, {
      target: document.body,
      props: {
        get messages() {
          return messages.shown;
        },
        ondismiss: (id: number) => messages.dismiss(id),
      },
    });
    flushSync();
    const cards = () =>
      [...document.querySelectorAll('[data-testid="message"]')].map((card) => [
        card.getAttribute("data-level"),
        card.getAttribute("role"),
        card.querySelector(".level")?.textContent,
        card.querySelector("p")?.textContent,
      ]);
    expect(cards()).toEqual([
      ["warning", null, "Warning", "Refused."],
      ["info", null, "Info", "Copied."],
      ["error", null, "Error", "Not saved."],
    ]);
    const parents = new Set(
      [...document.querySelectorAll('[data-testid="message"]')].map((card) => card.parentElement),
    );
    expect(parents.size).toBe(1);
    expect(document.activeElement).toBe(focused);
    document.querySelectorAll<HTMLButtonElement>('[data-testid="message"] button')[1]?.click();
    flushSync();
    expect(cards()).toEqual([
      ["warning", null, "Warning", "Refused."],
      ["error", null, "Error", "Not saved."],
    ]);
    unmount(bar);
    messages.dispose();
  });

  it("lists a message's details, folded under their count", () => {
    const messages = new Messages();
    const lines = ["a.tts.yaml, in the folder h", "y.tts.yaml, in the folder h"];
    messages.post("error", "2 files could not be read from their folders.", [], lines);
    messages.post("warning", "Refused.");
    expect(messages.shown.map(({ details }) => details)).toEqual([lines, []]);
    const bar = mount(MessageBar, {
      target: document.body,
      props: {
        get messages() {
          return messages.shown;
        },
        ondismiss: (id: number) => messages.dismiss(id),
      },
    });
    flushSync();
    const [card, plain] = document.querySelectorAll('[data-testid="message"]');
    const folded = card?.querySelector("details");
    expect([
      folded?.open,
      folded?.querySelector("summary")?.textContent,
      [...(folded?.querySelectorAll("li") ?? [])].map((item) => item.textContent),
      [...(card?.querySelectorAll("p") ?? [])].map((paragraph) => paragraph.textContent),
      plain?.querySelector("details"),
    ]).toEqual([
      false,
      "Show all 2",
      lines,
      ["2 files could not be read from their folders."],
      null,
    ]);
    unmount(bar);
    messages.dispose();
  });

  it("is required by a component posting a message", () => {
    expect(() =>
      mount(PropertiesPanel, {
        target: document.body,
        props: {
          view: storeOf().view,
          store: storeOf(),
          block: null,
          subjects: [],
          editing: null,
          placement: null,
          drafts: new PropertyDrafts(),
        },
      }),
    ).toThrow("no component above this one provides post");
  });
});
