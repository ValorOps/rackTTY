import type { ISearchOptions } from "@xterm/addon-search";
import { Session } from "./session";

/** Highlight colors (must be #RRGGBB). */
const SEARCH: ISearchOptions = {
  decorations: {
    matchBackground: "#5a4a12",
    matchOverviewRuler: "#c9a227",
    activeMatchBackground: "#c9a227",
    activeMatchColorOverviewRuler: "#ffd75e",
  },
};

/**
 * Find in scrollback (RKTTY-41): ⌘F opens a bar over the focused terminal.
 * Typing searches as you go; Enter goes to the next older match, Shift+Enter
 * to the next newer one, Esc closes and returns to the terminal. Matches stay
 * highlighted while the bar is open.
 */
export class FindBar {
  private bar = document.getElementById("find-bar")!;
  private input = document.getElementById("find-input") as HTMLInputElement;
  private count = document.getElementById("find-count")!;
  private target: Session | null = null;
  private sub: { dispose(): void } | null = null;

  constructor() {
    this.input.addEventListener("input", () => this.find("older", true));
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        this.find(e.shiftKey ? "newer" : "older");
      } else if (e.key === "Escape") {
        e.preventDefault();
        this.close();
      }
    });
    document.getElementById("find-prev")!.addEventListener("click", () => this.find("older"));
    document.getElementById("find-next")!.addEventListener("click", () => this.find("newer"));
    document.getElementById("find-close")!.addEventListener("click", () => this.close());
  }

  get isOpen(): boolean {
    return !this.bar.hidden;
  }

  /** Open the bar for a session (or move it to another one). */
  open(s: Session): void {
    if (this.target !== s) {
      this.detach();
      this.target = s;
      this.sub = s.search.onDidChangeResults(({ resultIndex, resultCount }) => this.showCount(resultIndex, resultCount));
    }
    this.bar.hidden = false;
    // Start from the selection, like most Mac apps.
    const selected = s.term.getSelection();
    if (selected && !selected.includes("\n")) this.input.value = selected;
    this.input.select();
    this.input.focus();
    if (this.input.value) this.find("older", true);
  }

  close(): void {
    if (!this.isOpen) return;
    this.bar.hidden = true;
    const s = this.target;
    this.detach();
    s?.focus();
  }

  /** The session went away (closed or hidden). */
  forget(s: Session): void {
    if (this.target === s) {
      this.bar.hidden = true;
      this.detach();
    }
  }

  private detach(): void {
    this.sub?.dispose();
    this.sub = null;
    this.target?.search.clearDecorations();
    this.target = null;
    this.count.textContent = "";
  }

  /**
   * Older = further up the scrollback. xterm.js's "previous" searches upward.
   * `incremental` keeps the current match when it still fits while typing.
   */
  private find(direction: "older" | "newer", incremental = false): void {
    const s = this.target;
    if (!s) return;
    const term = this.input.value;
    if (!term) {
      s.search.clearDecorations();
      this.count.textContent = "";
      this.bar.classList.remove("none");
      return;
    }
    const opts = { ...SEARCH, incremental };
    const found = direction === "older" ? s.search.findPrevious(term, opts) : s.search.findNext(term, opts);
    this.bar.classList.toggle("none", !found);
    if (!found) this.count.textContent = "No matches";
  }

  private showCount(index: number, total: number): void {
    if (total === 0) this.count.textContent = this.input.value ? "No matches" : "";
    else if (index < 0) this.count.textContent = `${total}+ matches`;
    else this.count.textContent = `${index + 1} of ${total}`;
    this.bar.classList.toggle("none", total === 0 && !!this.input.value);
  }
}
