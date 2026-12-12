/** A right-click menu styled like a macOS context menu. */
export type MenuItem = { label: string; action: () => void; disabled?: boolean } | "-";

let open: HTMLElement | null = null;

export function closeMenu(): void {
  open?.remove();
  open = null;
}

export function showMenu(x: number, y: number, items: MenuItem[]): void {
  closeMenu();
  const menu = document.createElement("div");
  menu.className = "context-menu";
  menu.setAttribute("role", "menu");
  for (const item of items) {
    if (item === "-") {
      const sep = document.createElement("div");
      sep.className = "menu-sep";
      menu.append(sep);
      continue;
    }
    const b = document.createElement("button");
    b.type = "button";
    b.className = "menu-item";
    b.setAttribute("role", "menuitem");
    b.textContent = item.label;
    b.disabled = !!item.disabled;
    b.addEventListener("click", () => {
      closeMenu();
      item.action();
    });
    menu.append(b);
  }
  document.body.append(menu);
  // Keep it on screen.
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(x, window.innerWidth - r.width - 6)}px`;
  menu.style.top = `${Math.min(y, window.innerHeight - r.height - 6)}px`;
  open = menu;
  menu.querySelector<HTMLButtonElement>(".menu-item:not(:disabled)")?.focus();
}

/**
 * A small info card under a button (a remote pane's "Get Info"): label and
 * value rows. Closes like a menu.
 */
export function showInfo(anchor: HTMLElement, title: string, rows: [string, string][]): void {
  closeMenu();
  const card = document.createElement("div");
  card.className = "context-menu info-card";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", title);
  const h = document.createElement("div");
  h.className = "info-title";
  h.textContent = title;
  const dl = document.createElement("dl");
  for (const [k, v] of rows) {
    const dt = document.createElement("dt");
    dt.textContent = k;
    const dd = document.createElement("dd");
    dd.textContent = v;
    dl.append(dt, dd);
  }
  card.append(h, dl);
  document.body.append(card);
  const a = anchor.getBoundingClientRect();
  const r = card.getBoundingClientRect();
  card.style.left = `${Math.max(6, Math.min(a.right - r.width, window.innerWidth - r.width - 6))}px`;
  card.style.top = `${Math.min(a.bottom + 4, window.innerHeight - r.height - 6)}px`;
  open = card;
}

window.addEventListener("mousedown", (e) => {
  if (open && !open.contains(e.target as Node)) closeMenu();
}, true);
window.addEventListener("keydown", (e) => {
  if (!open) return;
  if (e.key === "Escape") {
    e.preventDefault();
    closeMenu();
  } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    const items = [...open.querySelectorAll<HTMLButtonElement>(".menu-item:not(:disabled)")];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "ArrowDown" ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
    items[next]?.focus();
  }
}, true);
window.addEventListener("blur", closeMenu);
