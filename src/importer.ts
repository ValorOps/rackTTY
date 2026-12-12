import { settings } from "./settings";
import { Host, SshConfigHost, sshConfigHosts } from "./hosts";

/**
 * "Import from ~/.ssh/config" (RKTTY-44). Lists the config's aliases (no
 * wildcards), with ones already in the sidebar greyed out, and adds the ones
 * you tick. An imported host connects by its alias, so ssh applies the rest of
 * its config (ProxyJump, IdentityFile...). The status check goes to HostName,
 * since an alias usually doesn't resolve by itself.
 */
export class ImportDialog {
  private dialog = document.getElementById("import-dialog") as HTMLDialogElement;
  private form = document.getElementById("import-form") as HTMLFormElement;
  private list = document.getElementById("import-list") as HTMLUListElement;
  private ok = document.getElementById("import-ok") as HTMLButtonElement;
  private found: SshConfigHost[] = [];

  constructor(
    private getHosts: () => Host[],
    private onImport: (hosts: Host[]) => Promise<boolean>,
  ) {
    document.getElementById("import-hosts")!.addEventListener("click", () => void this.open());
    document.getElementById("import-cancel")!.addEventListener("click", () => this.dialog.close());
    document.getElementById("import-all")!.addEventListener("click", () => {
      for (const box of this.boxes()) if (!box.disabled) box.checked = true;
      this.update();
    });
    this.list.addEventListener("change", () => this.update());
    this.form.addEventListener("submit", (e) => {
      e.preventDefault();
      void this.submit();
    });
  }

  async open(): Promise<void> {
    this.list.replaceChildren(message("Reading ~/.ssh/config…"));
    this.ok.disabled = true;
    this.dialog.showModal();
    try {
      this.found = await sshConfigHosts();
    } catch (err) {
      this.list.replaceChildren(message(`Could not read ~/.ssh/config: ${err}`, true));
      return;
    }
    if (this.found.length === 0) {
      this.list.replaceChildren(message("No hosts found in ~/.ssh/config (wildcard entries are skipped)."));
      return;
    }
    const saved = new Set(this.getHosts().flatMap((h) => [h.host.toLowerCase(), h.name.toLowerCase()]));
    this.list.replaceChildren(
      ...this.found.map((c, i) => {
        const li = document.createElement("li");
        const label = document.createElement("label");
        label.className = "check";
        const box = document.createElement("input");
        box.type = "checkbox";
        box.value = String(i);
        const already = saved.has(c.alias.toLowerCase());
        box.disabled = already;
        const text = document.createElement("span");
        text.textContent = c.alias;
        const small = document.createElement("small");
        small.textContent = already ? "already in the sidebar" : describe(c);
        text.append(small);
        label.append(box, text);
        li.append(label);
        return li;
      }),
    );
    this.update();
  }

  private boxes(): HTMLInputElement[] {
    return [...this.list.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
  }

  private update(): void {
    const n = this.boxes().filter((b) => b.checked).length;
    this.ok.disabled = n === 0;
    this.ok.textContent = n ? `Import ${n}` : "Import";
  }

  private async submit(): Promise<void> {
    const picked = this.boxes()
      .filter((b) => b.checked)
      .map((b) => this.found[Number(b.value)]);
    if (picked.length && (await this.onImport(picked.map(toHost)))) this.dialog.close();
  }
}

/** A sidebar host for a config alias. User stays empty so ssh's config decides. */
export function toHost(c: SshConfigHost): Host {
  return {
    id: crypto.randomUUID(),
    name: c.alias,
    host: c.alias,
    port: c.port,
    user: "",
    shellIntegration: settings.trackCommands,
    checkHost: c.hostName && c.hostName !== c.alias ? c.hostName : "",
    layout: null,
  };
}

function describe(c: SshConfigHost): string {
  const user = c.user ? `${c.user}@` : "";
  const port = c.port !== 22 ? `:${c.port}` : "";
  return `${user}${c.hostName || c.alias}${port}`;
}

function message(text: string, error = false): HTMLLIElement {
  const li = document.createElement("li");
  li.className = error ? "import-msg error" : "import-msg";
  li.textContent = text;
  return li;
}
