// A fake Tauri backend for driving the UI in a plain browser (Playwright).
// It stands in for window.__TAURI_INTERNALS__ and answers the app's commands
// with a toy shell that prints OSC 133 markers like the real zsh integration.
// Only for tests: see tests/e2e/run.cjs.
(() => {
  const callbacks = new Map();
  let nextCb = 1;
  const sessions = new Map();
  let nextPty = 1;
  const log = (window.__mock = { calls: [], notifications: [], awake: null, hosts: null, sessions });

  const state = {
    hosts: [
      { id: "h1", name: "R630", host: "192.168.8.30", port: 22, user: "root", shellIntegration: true, layout: null },
      { id: "h2", name: "pve-01", host: "10.0.0.21", port: 22, user: "", shellIntegration: true, layout: null },
    ],
  };
  log.hosts = state.hosts;

  function send(ch, message) {
    const cb = callbacks.get(ch.id);
    if (!cb) return;
    cb({ index: ch.__i = (ch.__i ?? -1) + 1, message });
  }
  const enc = new TextEncoder();
  function out(s, text) {
    if (!s.alive) return;
    send(s.onOutput, Array.from(enc.encode(text)));
  }
  function prompt(s) {
    s.running = false;
    out(s, `\x1b]7;file://studio${encodeURI(s.cwd)}\x07\x1b]133;A\x07${s.host ? s.host : "dillan@studio"} $ `);
  }
  function finish(s, code) {
    out(s, `\x1b]133;D;${code}\x07`);
    prompt(s);
  }
  function run(s, line) {
    const cmd = line.trim();
    if (!cmd) return prompt(s);
    s.running = true;
    out(s, `\r\n\x1b]133;C;cmdline=${cmd}\x07`);
    const [prog, ...args] = cmd.split(/\s+/);
    if (prog === "sleep") {
      s.timer = setTimeout(() => finish(s, 0), Number(args[0]) * 1000);
    } else if (prog === "echo") {
      out(s, args.join(" ") + "\r\n");
      finish(s, 0);
    } else if (prog === "seq") {
      let t = "";
      for (let i = 1; i <= Number(args[0]); i++) t += `line ${i}\r\n`;
      out(s, t);
      finish(s, 0);
    } else if (prog === "cd") {
      s.cwd = args[0] ?? "/Users/dillan";
      finish(s, 0);
    } else if (prog === "pwd") {
      out(s, s.cwd + "\r\n");
      finish(s, 0);
    } else if (prog === "false") {
      finish(s, 1);
    } else if (prog === "sudo") {
      out(s, "[sudo] password for dillan: ");
      s.password = true;
    } else if (prog === "exit") {
      s.alive = false;
      sessions.delete(s.id);
      send(s.onExit, 0);
    } else {
      out(s, `zsh: command not found: ${prog}\r\n`);
      finish(s, 127);
    }
  }

  const handlers = {
    pty_kill_all() {
      for (const s of sessions.values()) clearTimeout(s.timer);
      sessions.clear();
    },
    pty_spawn({ target, onOutput, onExit, command, cwd }) {
      const id = nextPty++;
      const s = { id, target, command, onOutput, onExit, alive: true, line: "", running: false, host: target?.host, cwd: (!target && cwd) || "/Users/dillan" };
      sessions.set(id, s);
      setTimeout(() => {
        if (target) out(s, `Welcome to ${target.host}\r\n`);
        prompt(s);
        if (command) {
          out(s, command);
          run(s, command);
        }
      }, 20);
      return id;
    },
    pty_write({ id, data }) {
      const s = sessions.get(id);
      if (!s) throw "session not running";
      for (const ch of data) {
        if (s.password) {
          if (ch === "\r") {
            s.password = false;
            out(s, "\r\n");
            finish(s, 0);
          }
          continue;
        }
        if (s.running) {
          if (ch === "\x03") {
            clearTimeout(s.timer);
            out(s, "^C");
            finish(s, 130);
          }
          continue;
        }
        if (ch === "\r") {
          const line = s.line;
          s.line = "";
          run(s, line);
        } else if (ch === "\x7f") {
          if (s.line) {
            s.line = s.line.slice(0, -1);
            out(s, "\b \b");
          }
        } else {
          s.line += ch;
          out(s, ch);
        }
      }
    },
    pty_resize() {},
    pty_input_mode({ id }) {
      const s = sessions.get(id);
      if (!s) return null;
      if (s.password && !s.target) return "password";
      return s.running ? "line" : "raw";
    },
    pty_kill({ id }) {
      const s = sessions.get(id);
      if (!s) return;
      clearTimeout(s.timer);
      s.alive = false;
      sessions.delete(id);
      send(s.onExit, null);
    },
    hosts_list: () => structuredClone(state.hosts),
    hosts_save({ hosts }) {
      state.hosts = hosts;
      log.hosts = hosts;
    },
    host_probe({ host }) {
      if (host.startsWith("10.0.0.99")) return { up: false, ms: null, error: "timed out", ssh: false, banner: null };
      if (host === "10.0.0.80") return { up: true, ms: 3, error: null, ssh: false, banner: "HTTP/1.1 400 Bad Request" };
      if (host === "10.0.0.21") return { up: true, ms: 4, error: null, ssh: true, banner: "SSH-2.0-OpenSSH_9.2p1 Debian-2+deb12u3" };
      return { up: true, ms: 2, error: null, ssh: true, banner: "SSH-2.0-OpenSSH_9.6p1 Ubuntu-3ubuntu13.5" };
    },
    ssh_config_hosts: () => [
      { alias: "nas", hostName: "10.0.0.40", user: "admin", port: 22 },
      { alias: "jump-fw", hostName: "fw.example.net", user: "", port: 2222 },
      { alias: "R630", hostName: "192.168.8.30", user: "root", port: 22 },
    ],
    shell_name: () => "zsh",
    open_issue_page() {
      log.openedIssues = (log.openedIssues ?? 0) + 1;
    },
    "plugin:app|version": () => "0.1.0",
    reveal_folder({ path }) {
      log.revealed = path;
    },
    folder_info({ path }) {
      log.infoFor = path;
    },
    open_settings({ section }) {
      // The app opens a native window; here a popup stands in (and is reused).
      if (log.settingsWindow && !log.settingsWindow.closed) return log.settingsWindow.focus();
      log.settingsWindow = window.open(`/settings.html${section ? `#${section}` : ""}`, "racktty-settings", "popup,width=780,height=560");
    },
    "plugin:window|set_focus"() {
      log.focused = (log.focused ?? 0) + 1;
    },
    "plugin:window|close"() {
      window.close();
    },
    // Windows talk over a BroadcastChannel in tests; Tauri events are no-ops.
    "plugin:event|listen": () => nextCb++,
    "plugin:event|emit"() {},
    "plugin:event|unlisten"() {},
    "plugin:window|set_theme"({ value }) {
      log.windowTheme = value;
    },
    keep_awake({ on }) {
      log.awake = on;
    },
    "plugin:notification|is_permission_granted": () => true,
    "plugin:notification|request_permission": () => "granted",
    "plugin:notification|notify"({ options }) {
      log.notifications.push(options);
    },
  };

  window.__TAURI_INTERNALS__ = {
    transformCallback(cb, once) {
      const id = nextCb++;
      callbacks.set(id, (m) => {
        if (once) callbacks.delete(id);
        cb(m);
      });
      return id;
    },
    unregisterCallback(id) {
      callbacks.delete(id);
    },
    async invoke(cmd, args = {}) {
      log.calls.push(cmd);
      const h = handlers[cmd];
      if (!h) throw `mock: no handler for ${cmd}`;
      return h(args);
    },
    convertFileSrc: (p) => p,
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
})();
