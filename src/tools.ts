import { THIS_COMPUTER } from "./platform";
import { toolKeyLabel } from "./shortcuts";

/**
 * Tool floats (RKTTY-47): named commands you open in a floating terminal over
 * the current session with a hotkey (⌘⌥1 to ⌘⌥9). A tool runs on this Mac or
 * on the host you're looking at. Hiding the float leaves it running, so htop
 * or a log tail is warm the next time you press the key.
 */
export interface Tool {
  id: string;
  name: string;
  command: string;
  /** Run on the current host (over its own connection) instead of this Mac. */
  onHost: boolean;
  /** 1 to 9 for ⌘⌥1 to ⌘⌥9, or 0 for no hotkey. */
  key: number;
}

const STORE = "racktty.tools";

/** A starting set, until the user saves their own. */
const DEFAULTS: Tool[] = [
  { id: "top", name: "top", command: "top", onHost: true, key: 1 },
  { id: "disk", name: "Disk usage", command: "df -h", onHost: true, key: 2 },
];

export function loadTools(): Tool[] {
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) return (JSON.parse(raw) as Tool[]).filter((t) => t && t.id && t.command);
  } catch {
    /* fall through to the defaults */
  }
  return DEFAULTS.map((t) => ({ ...t }));
}

export function saveTools(tools: Tool[]): void {
  localStorage.setItem(STORE, JSON.stringify(tools));
}

/** The tool for a hotkey, if any. */
export function toolForKey(tools: Tool[], key: number): Tool | undefined {
  return key ? tools.find((t) => t.key === key) : undefined;
}

/** The Tools dialog: list, edit, add, remove, and open a tool. */
export class ToolsDialog {
  private dialog = document.getElementById("tools-dialog") as HTMLDialogElement;
  private form = document.getElementById("tools-form") as HTMLFormElement;
  private list = document.getElementById("tools-list") as HTMLUListElement;

  constructor(
    private getTools: () => Tool[],
    private onSave: (tools: Tool[]) => void,
    private onOpen: (tool: Tool) => void,
  ) {
    document.getElementById("tools-btn")!.addEventListener("click", () => this.open());
    document.getElementById("tools-cancel")!.addEventListener("click", () => this.dialog.close());
    document.getElementById("tools-add")!.addEventListener("click", () => {
      const used = new Set(this.read().map((t) => t.key));
      const key = [1, 2, 3, 4, 5, 6, 7, 8, 9].find((k) => !used.has(k)) ?? 0;
      this.list.append(this.row({ id: crypto.randomUUID(), name: "", command: "", onHost: true, key }));
      this.list.querySelector<HTMLInputElement>("li:last-child input[name=name]")?.focus();
    });
    this.form.addEventListener("submit", (e) => {
      e.preventDefault();
      this.onSave(this.read().filter((t) => t.command.trim()));
      this.dialog.close();
    });
  }

  open(): void {
    this.list.replaceChildren(...this.getTools().map((t) => this.row(t)));
    this.dialog.showModal();
  }

  private row(t: Tool): HTMLLIElement {
    const li = document.createElement("li");
    li.className = "tool-row";
    li.dataset.id = t.id;
    li.innerHTML = `
      <input name="name" placeholder="Name" autocomplete="off" />
      <input name="command" placeholder="Command, e.g. htop" autocomplete="off" autocapitalize="off" spellcheck="false" />
      <select name="onHost" title="Where it runs">
        <option value="host">This host</option>
        <option value="local">${THIS_COMPUTER[0].toUpperCase() + THIS_COMPUTER.slice(1)}</option>
      </select>
      <select name="key" title="Hotkey">
        <option value="0">No key</option>
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((k) => `<option value="${k}">${toolKeyLabel(k)}</option>`).join("")}
      </select>
      <button type="button" class="tool-open" title="Open now">▶</button>
      <button type="button" class="tool-remove" title="Remove">×</button>`;
    const q = <T extends HTMLElement>(name: string) => li.querySelector<T>(`[name=${name}]`)!;
    q<HTMLInputElement>("name").value = t.name;
    q<HTMLInputElement>("command").value = t.command;
    q<HTMLSelectElement>("onHost").value = t.onHost ? "host" : "local";
    q<HTMLSelectElement>("key").value = String(t.key);
    li.querySelector(".tool-remove")!.addEventListener("click", () => li.remove());
    li.querySelector(".tool-open")!.addEventListener("click", () => {
      const tool = this.readRow(li);
      if (!tool.command.trim()) return;
      this.dialog.close();
      this.onOpen(tool);
    });
    return li;
  }

  private readRow(li: HTMLLIElement): Tool {
    const v = (name: string) => li.querySelector<HTMLInputElement | HTMLSelectElement>(`[name=${name}]`)!.value;
    const command = v("command").trim();
    return {
      id: li.dataset.id!,
      name: v("name").trim() || command.split(/\s+/)[0] || "Tool",
      command,
      onHost: v("onHost") === "host",
      key: Number(v("key")),
    };
  }

  private read(): Tool[] {
    const tools = [...this.list.querySelectorAll<HTMLLIElement>("li.tool-row")].map((li) => this.readRow(li));
    // One tool per hotkey: a later duplicate loses its key.
    const seen = new Set<number>();
    for (const t of tools) {
      if (t.key && seen.has(t.key)) t.key = 0;
      seen.add(t.key);
    }
    return tools;
  }
}
