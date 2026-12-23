// Habix Shortcuts Panel v0.1.2
// Pannello per tutti gli utenti: ognuno crea i propri shortcut
// (azioni, condizioni, attese in ordine), li condivide con chi vuole
// e li esegue. Conferma identità da widget per le
// azioni sensibili (disarmo, apertura basculante, serratura, script):
// la regola è applicata dal server, qui è solo mostrata.
// Design system suite: base neutra #101112/#1B1C1E, gradiente sobrio
// solo logo, pulsante primario e anello conferma.
const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
  .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const TAP_SVG =
  '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" ' +
  'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" ' +
  'aria-hidden="true"><circle cx="12" cy="13" r="4.2"/>' +
  '<path d="M12 2.8v3M5.2 5.5l2.1 2.1M18.8 5.5l-2.1 2.1"/>' +
  '<path d="M12 17.2v3.6"/></svg>';
const PRINT_SVG =
  '<svg width="46" height="46" viewBox="0 0 24 24" fill="none" ' +
  'stroke="#CFE6EE" stroke-width="1.5" stroke-linecap="round" ' +
  'aria-hidden="true"><path d="M12 11a3 3 0 0 1 3 3c0 2.2-.4 4.4-1.2 6.4"/>' +
  '<path d="M9.2 13.6c.1 2.9-.5 5.6-1.7 8"/>' +
  '<path d="M12 8a6 6 0 0 1 6 6c0 1.5-.1 3-.4 4.4"/>' +
  '<path d="M6.3 10.2A6 6 0 0 1 12 8"/>' +
  '<path d="M12 5a9 9 0 0 1 9 9c0 .8 0 1.6-.1 2.4"/>' +
  '<path d="M3.2 12.6A9 9 0 0 1 8.6 5.7"/></svg>';

const DOMAIN_LABELS = {
  light: "Luci", switch: "Interruttori", input_boolean: "Interruttori",
  fan: "Ventilatori", cover: "Basculanti e tapparelle", lock: "Serrature",
  alarm_control_panel: "Allarme", script: "Script", scene: "Scene",
};
const ACTION_LABELS = {
  turn_on: "Accendi", turn_off: "Spegni", toggle: "Inverti",
  open_cover: "Apri", close_cover: "Chiudi", stop_cover: "Ferma",
  lock: "Chiudi a chiave", unlock: "Apri la serratura",
  alarm_arm_away: "Inserisci l'allarme",
  alarm_disarm: "Disarma l'allarme",
};
const SENSITIVE = new Set([
  "alarm_control_panel:alarm_disarm", "cover:open_cover",
  "lock:unlock", "script:turn_on",
]);
const RUN_LABELS = {
  awaiting_fingerprint: "In attesa della conferma identità",
  running: "In esecuzione…", completed: "Fatto",
  completed_with_errors: "Terminato con errori", failed: "Non riuscito",
  denied: "Annullato", expired: "Conferma scaduta",
};
const STEP_ICONS = {
  pending: "○", running: "◐", done: "✓", skipped: "⤼", failed: "✕",
};

class HabixShortcutsPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._data = null;
    this._view = "loading";
    this._error = "";
    this._toast = "";
    this._draft = null;
    this._search = "";
    this._run = null;
    this._runTimer = null;
    this._confirmDelete = null;
    this._busy = false;
  }
  connectedCallback() { this._render(); }
  disconnectedCallback() { clearInterval(this._runTimer); }
  set hass(hass) {
    this._hass = hass;
    this._syncMenu();
    if (!this._data && !this._loading) this._load();
  }
  set panel(panel) { this._panel = panel; }
  set narrow(narrow) { this._narrow = narrow; this._syncMenu(); }
  _isNarrow() {
    if (this._narrow !== undefined && this._narrow !== null)
      return Boolean(this._narrow);
    return window.matchMedia("(max-width: 870px)").matches;
  }
  _syncMenu() {
    const btn = this.shadowRoot?.querySelector("ha-menu-button");
    if (btn) { btn.hass = this._hass; btn.narrow = this._isNarrow(); }
  }
  async _ws(type, data = {}) {
    return this._hass.callWS({ type: `habix_shortcuts/${type}`, ...data });
  }
  async _load() {
    this._loading = true;
    try {
      this._data = await this._ws("list");
      this._error = "";
      if (this._view === "loading" || this._view === "error")
        this._view = "list";
    } catch (e) {
      this._error = e?.message || "Errore di caricamento";
      this._view = "error";
    }
    this._loading = false;
    this._render();
  }
  _say(text) {
    this._toast = text;
    this._render();
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this._toast = ""; this._render();
    }, 3400);
  }
  _entities() { return this._data?.entities || []; }
  _entity(id) { return this._entities().find((e) => e.entity_id === id); }
  _userName(id) {
    return (this._data?.users || []).find((u) => u.id === id)?.name || "";
  }
  _isSensitive(steps) {
    return (steps || []).some((s) => s.type === "action" &&
      SENSITIVE.has(`${(s.entity_id || "").split(".")[0]}:${s.action}`));
  }
  _stepLabel(step) {
    const name = this._entity(step.entity_id)?.friendly_name ||
      step.entity_id || "";
    if (step.type === "action") {
      const domain = (step.entity_id || "").split(".")[0];
      if (domain === "script" || domain === "scene") return `Esegui ${name}`;
      return `${ACTION_LABELS[step.action] || step.action} ${name}`;
    }
    if (step.type === "condition")
      return `Solo se ${name} ${step.operator === "is" ? "è" : "non è"} ${step.state}`;
    if (step.type === "wait") return `Attendi ${step.seconds} s`;
    if (step.type === "wait_state")
      return `Attendi che ${name} sia ${step.state}`;
    return "Passo";
  }

  // ---------------------------------------------------------- editor
  _newDraft() {
    const first = this._entities()[0];
    return {
      id: null, name: "", icon: "mdi:gesture-tap-button",
      user_ids: [], enabled: true, require_fingerprint: false,
      stop_on_failure: true, notify_on_finish: false,
      steps: [first ? { type: "action", entity_id: first.entity_id,
        action: (first.actions || ["turn_on"])[0] } : { type: "wait", seconds: 5 }],
    };
  }
  _collect() {
    // Legge il form nella bozza: così ridisegni ed errori di
    // validazione non cancellano mai quanto scritto.
    if (!this._draft) return;
    const root = this.shadowRoot;
    const val = (id) => root.querySelector(`#${id}`)?.value;
    const checked = (id) => Boolean(root.querySelector(`#${id}`)?.checked);
    if (root.querySelector("#f-name")) {
      this._draft.name = val("f-name");
      this._draft.enabled = checked("f-enabled");
      this._draft.require_fingerprint = checked("f-fingerprint") ||
        this._isSensitive(this._draft.steps);
      this._draft.stop_on_failure = checked("f-stop");
      this._draft.notify_on_finish = checked("f-notify");
      this._draft.user_ids = [...root.querySelectorAll("[data-user]:checked")]
        .map((el) => el.dataset.user);
    }
    this._draft.steps = this._draft.steps.map((step, i) => {
      const get = (field) =>
        root.querySelector(`[data-key="s${i}-${field}"]`)?.value;
      if (get("type") === undefined) return step;
      const type = get("type");
      if (type === "action")
        return { type, entity_id: get("entity"), action: get("action") };
      if (type === "condition")
        return { type, entity_id: get("entity"),
          operator: get("operator"), state: get("state") };
      if (type === "wait")
        return { type, seconds: Number(get("seconds")) || 0 };
      return { type, entity_id: get("entity"), state: get("state"),
        timeout_seconds: Number(get("timeout")) || 60 };
    });
  }

  async _save() {
    this._collect();
    const draft = { ...this._draft };
    if (!draft.id) delete draft.id;
    const { shortcut } = await this._ws("save", { shortcut: draft });
    await this._load();
    this._view = "list";
    this._draft = null;
    this._say(`«${shortcut.name}» salvato`);
  }

  async _runShortcut(shortcut) {
    const run = await this._ws("run", { shortcut_id: shortcut.id });
    this._run = { ...run, name: shortcut.name };
    this._render();
    if (run.state === "awaiting_fingerprint" && run.challenge_id &&
        /Android/i.test(navigator.userAgent || "")) {
      window.location.href =
        `intent://challenge/${run.challenge_id}` +
        "#Intent;scheme=habixconfirm;package=it.habix.confirm;end";
    }
    clearInterval(this._runTimer);
    const deadline = Date.now() + 10 * 60 * 1000;
    this._runTimer = setInterval(async () => {
      try {
        const status = await this._ws("run_status",
          { run_id: this._run.run_id });
        this._run = { ...status };
        this._render();
        if (!["awaiting_fingerprint", "running"].includes(status.state) ||
            Date.now() > deadline) {
          clearInterval(this._runTimer);
          this._load();
        }
      } catch (_) { /* riprova al prossimo giro */ }
    }, 1200);
  }

  async _action(el) {
    const act = el.dataset.act;
    if (this._busy) return;
    this._busy = true;
    try {
      this._error = "";
      const shortcuts = this._data?.shortcuts || [];
      const byId = (id) => shortcuts.find((s) => s.id === id);
      if (act === "retry") { this._view = "loading"; this._render();
        await this._load(); }
      else if (act === "new") {
        this._draft = this._newDraft(); this._view = "editor";
        this._render();
      } else if (act === "edit") {
        this._draft = JSON.parse(JSON.stringify(byId(el.dataset.id)));
        this._view = "editor"; this._render();
      } else if (act === "detail") {
        this._draft = JSON.parse(JSON.stringify(byId(el.dataset.id)));
        this._view = "detail"; this._render();
      } else if (act === "back") {
        this._view = "list"; this._draft = null; this._render();
      } else if (act === "save") await this._save();
      else if (act === "run") await this._runShortcut(byId(el.dataset.id));
      else if (act === "run-close") {
        clearInterval(this._runTimer); this._run = null; this._render();
      } else if (act === "delete-ask") {
        this._confirmDelete = byId(el.dataset.id); this._render();
      } else if (act === "delete-cancel") {
        this._confirmDelete = null; this._render();
      } else if (act === "delete-confirm") {
        await this._ws("delete",
          { shortcut_id: this._confirmDelete.id });
        this._confirmDelete = null;
        this._view = "list"; this._draft = null;
        await this._load();
        this._say("Shortcut eliminato");
      } else if (act === "pick-icon") {
        this._collect(); this._draft.icon = el.dataset.icon; this._render();
      } else if (act.startsWith("add-")) {
        this._collect();
        const first = this._entities()[0];
        const kind = act.slice(4);
        if (kind === "action" && first)
          this._draft.steps.push({ type: "action",
            entity_id: first.entity_id,
            action: (first.actions || ["turn_on"])[0] });
        else if (kind === "condition" && first)
          this._draft.steps.push({ type: "condition",
            entity_id: first.entity_id, operator: "is",
            state: first.state || "on" });
        else if (kind === "wait")
          this._draft.steps.push({ type: "wait", seconds: 5 });
        else if (kind === "wait_state" && first)
          this._draft.steps.push({ type: "wait_state",
            entity_id: first.entity_id, state: first.state || "on",
            timeout_seconds: 60 });
        this._render();
      } else if (act === "step-up" || act === "step-down" ||
                 act === "step-del") {
        this._collect();
        const i = Number(el.dataset.i);
        const steps = this._draft.steps;
        if (act === "step-del") steps.splice(i, 1);
        else {
          const j = act === "step-up" ? i - 1 : i + 1;
          if (j >= 0 && j < steps.length)
            [steps[i], steps[j]] = [steps[j], steps[i]];
        }
        this._render();
      }
    } catch (e) {
      // Errore in pagina, form intatto: la bozza resta com'era.
      this._error = e?.message || String(e);
      this._render();
    } finally {
      this._busy = false;
    }
  }

  // ---------------------------------------------------------- viste
  _badges(s) {
    const out = [];
    if (!s.enabled) out.push('<span class="pill pill-grey">Disattivato</span>');
    if (s.requires_fingerprint)
      out.push('<span class="pill pill-amber">Conferma identità da widget</span>');
    if (s.sensitive)
      out.push('<span class="pill pill-red">Azioni sensibili</span>');
    if ((s.user_ids || []).length)
      out.push(`<span class="pill pill-grey">Condiviso con ${
        s.user_ids.map((u) => esc(this._userName(u))).join(", ")}</span>`);
    return out.join("");
  }
  _listHtml() {
    const all = this._data?.shortcuts || [];
    const q = this._search.trim().toLowerCase();
    const shown = q ? all.filter((s) =>
      s.name.toLowerCase().includes(q)) : all;
    const runs = this._data?.runs || [];
    return `
      <div class="row-between">
        <p class="muted grow">Sequenze di azioni in ordine, eseguite in
        Home Assistant. Se un passo fallisce, si ferma e ti dice perché.</p>
        <button class="btn grad auto" data-act="new">+ Nuovo shortcut</button>
      </div>
      <input id="search" class="search" type="search"
        placeholder="Cerca uno shortcut…" value="${esc(this._search)}">
      ${shown.length ? shown.map((s) => `
        <div class="card sc">
          <div class="sc-ico"><ha-icon icon="${esc(s.icon)}"></ha-icon></div>
          <div class="grow">
            <h3>${esc(s.name)}</h3>
            <p class="muted small">${s.steps.length} passi${
              s.owner_id !== this._data.user_id
                ? ` · di ${esc(this._userName(s.owner_id))}` : ""}</p>
            <div class="badges">${this._badges(s)}</div>
          </div>
          <div class="sc-btns">
            <button class="btn grad" data-act="run" data-id="${s.id}"
              ${s.enabled ? "" : "disabled"}>Esegui</button>
            <button class="btn ghost" data-act="${s.can_edit ? "edit" : "detail"}"
              data-id="${s.id}">${s.can_edit ? "Modifica" : "Dettagli"}</button>
          </div>
        </div>`).join("")
      : `<div class="card center"><p class="muted">${
          q ? "Nessuno shortcut con questo nome."
            : "Nessuno shortcut ancora: creane uno con «Nuovo shortcut»."}
        </p></div>`}
      ${runs.length ? `<h2 class="section">Ultime esecuzioni</h2>
        <div class="card">${runs.slice(0, 8).map((r) => `
          <div class="kv"><span>${esc(r.name)}</span>
            <span class="muted small">${esc(RUN_LABELS[r.state] || r.state)}${
              r.auth_method === "device_credential"
                ? " · PIN telefono"
                : r.auth_method === "biometric" ? " · impronta" : ""}${
              r.finished_at ? ` · ${new Date(r.finished_at * 1000)
                .toLocaleString("it-IT", { day: "2-digit", month: "2-digit",
                  hour: "2-digit", minute: "2-digit" })}` : ""}</span></div>
        `).join("")}</div>` : ""}`;
  }

  _entityOptions(selected) {
    const groups = {};
    this._entities().forEach((e) => {
      (groups[e.domain] = groups[e.domain] || []).push(e);
    });
    return Object.entries(groups).map(([domain, list]) => `
      <optgroup label="${esc(DOMAIN_LABELS[domain] || domain)}">
        ${list.map((e) => `<option value="${esc(e.entity_id)}"
          ${e.entity_id === selected ? "selected" : ""}>${
          esc(e.friendly_name)} (${esc(e.state)})</option>`).join("")}
      </optgroup>`).join("");
  }
  _stepHtml(step, i, total) {
    const domain = (step.entity_id || "").split(".")[0];
    const actions = this._data?.actions?.[domain] || [];
    const sensitive = step.type === "action" &&
      SENSITIVE.has(`${domain}:${step.action}`);
    let fields = "";
    if (step.type === "action") {
      fields = `
        <select data-key="s${i}-entity">${this._entityOptions(step.entity_id)}</select>
        <select data-key="s${i}-action">${actions.map((a) => `
          <option value="${a}" ${a === step.action ? "selected" : ""}>${
          esc(ACTION_LABELS[a] || a)}</option>`).join("")}</select>
        ${sensitive ? '<span class="pill pill-amber">Conferma identità da widget obbligatoria</span>' : ""}`;
    } else if (step.type === "condition") {
      fields = `
        <select data-key="s${i}-entity">${this._entityOptions(step.entity_id)}</select>
        <select data-key="s${i}-operator">
          <option value="is" ${step.operator === "is" ? "selected" : ""}>è</option>
          <option value="is_not" ${step.operator === "is_not" ? "selected" : ""}>non è</option>
        </select>
        <input data-key="s${i}-state" value="${esc(step.state)}"
          placeholder="stato, es. on">
        <span class="muted small">Se non è vera, salta solo la prossima azione.</span>`;
    } else if (step.type === "wait") {
      fields = `<label class="inline">Secondi
        <input data-key="s${i}-seconds" type="number" min="1" max="3600"
          value="${esc(step.seconds)}"></label>`;
    } else {
      fields = `
        <select data-key="s${i}-entity">${this._entityOptions(step.entity_id)}</select>
        <input data-key="s${i}-state" value="${esc(step.state)}"
          placeholder="stato atteso, es. closed">
        <label class="inline">Entro (s)
          <input data-key="s${i}-timeout" type="number" min="1" max="600"
            value="${esc(step.timeout_seconds || 60)}"></label>`;
    }
    return `
    <div class="step">
      <div class="step-head">
        <span class="step-n">${i + 1}</span>
        <select data-key="s${i}-type">
          ${[["action", "Azione"], ["condition", "Condizione"],
             ["wait", "Attesa"], ["wait_state", "Attendi stato"]]
            .map(([v, label]) => `<option value="${v}"
              ${step.type === v ? "selected" : ""}>${label}</option>`).join("")}
        </select>
        <span class="grow"></span>
        <button class="icon-btn" data-act="step-up" data-i="${i}"
          ${i === 0 ? "disabled" : ""} aria-label="Sposta su">↑</button>
        <button class="icon-btn" data-act="step-down" data-i="${i}"
          ${i === total - 1 ? "disabled" : ""} aria-label="Sposta giù">↓</button>
        <button class="icon-btn" data-act="step-del" data-i="${i}"
          aria-label="Elimina passo">✕</button>
      </div>
      <div class="step-fields">${fields}</div>
    </div>`;
  }

  _editorHtml() {
    const d = this._draft;
    const sensitive = this._isSensitive(d.steps);
    const others = (this._data?.users || [])
      .filter((u) => u.id !== (d.owner_id || this._data.user_id));
    return `
      <div class="row-between">
        <h2 class="section grow">${d.id ? "Modifica shortcut" : "Nuovo shortcut"}</h2>
        <button class="btn ghost auto" data-act="back">Indietro</button>
      </div>
      <div class="card">
        <label class="field">Nome
          <input id="f-name" value="${esc(d.name)}"
            placeholder="Es. Arrivo a casa" maxlength="60"></label>
        <span class="field">Icona</span>
        <div class="icons">${(this._data?.icons || []).map((icon) => `
          <button class="icon-pick ${icon === d.icon ? "sel" : ""}"
            data-act="pick-icon" data-icon="${esc(icon)}"
            aria-label="${esc(icon)}"><ha-icon icon="${esc(icon)}"></ha-icon>
          </button>`).join("")}</div>
        <label class="check"><input type="checkbox" id="f-enabled"
          ${d.enabled ? "checked" : ""}> Attivo</label>
      </div>
      <h2 class="section">Passi, in ordine</h2>
      <div class="card">
        ${d.steps.map((s, i) => this._stepHtml(s, i, d.steps.length)).join("")}
        <div class="add-row">
          <button class="btn ghost" data-act="add-action">+ Azione</button>
          <button class="btn ghost" data-act="add-condition">+ Condizione</button>
          <button class="btn ghost" data-act="add-wait">+ Attesa</button>
          <button class="btn ghost" data-act="add-wait_state">+ Attendi stato</button>
        </div>
      </div>
      <div class="card">
        <h3>Chi può usarlo</h3>
        ${others.length ? others.map((u) => `
          <label class="check"><input type="checkbox" data-user="${u.id}"
            ${(d.user_ids || []).includes(u.id) ? "checked" : ""}>
            ${esc(u.name)}</label>`).join("")
        : '<p class="muted">Nessun altro utente in Home Assistant.</p>'}
        <h3 class="mt">Sicurezza</h3>
        <label class="check"><input type="checkbox" id="f-fingerprint"
          ${d.require_fingerprint || sensitive ? "checked" : ""}
          ${sensitive ? "disabled" : ""}>
          Chiedi conferma identità dal widget (impronta o PIN del telefono)${sensitive
            ? " — sempre attiva dal widget: contiene azioni sensibili (allarme, basculante, serratura o script). Da questo pannello, già autenticato, non viene chiesta."
            : " — solo dal widget/app Habix, mai da questo pannello già autenticato"}</label>
        <label class="check"><input type="checkbox" id="f-stop"
          ${d.stop_on_failure ? "checked" : ""}>
          Fermati se un passo fallisce</label>
        <label class="check"><input type="checkbox" id="f-notify"
          ${d.notify_on_finish ? "checked" : ""}>
          Avvisami a fine esecuzione</label>
      </div>
      <button class="btn grad" data-act="save">Salva shortcut</button>
      ${d.id ? `<button class="btn red" data-act="delete-ask"
        data-id="${d.id}">Elimina shortcut</button>` : ""}`;
  }

  _detailHtml() {
    const d = this._draft;
    return `
      <div class="row-between">
        <h2 class="section grow">${esc(d.name)}</h2>
        <button class="btn ghost auto" data-act="back">Indietro</button>
      </div>
      <div class="card">
        <p class="muted">Di ${esc(this._userName(d.owner_id))} ·
          ${d.steps.length} passi</p>
        <div class="badges">${this._badges(d)}</div>
        ${d.steps.map((s, i) => `<div class="kv">
          <span>${i + 1}. ${esc(this._stepLabel(s))}</span></div>`).join("")}
      </div>
      <button class="btn grad" data-act="run" data-id="${d.id}"
        ${d.enabled ? "" : "disabled"}>Esegui</button>`;
  }

  _runHtml() {
    if (!this._run) return "";
    const r = this._run;
    const active = ["awaiting_fingerprint", "running"].includes(r.state);
    return `
    <div class="overlay">
      <div class="sheet">
        <div class="grab"></div>
        ${r.state === "awaiting_fingerprint"
          ? `<div class="print-ring">${PRINT_SVG}</div>` : ""}
        <h2>${esc(r.name)}</h2>
        <p class="muted">${esc(RUN_LABELS[r.state] || r.state)}${
          r.message ? ` · ${esc(r.message)}` : ""}</p>
        ${(r.steps || []).map((s) => `
          <div class="kv"><span class="step-state ${s.state}">${
            STEP_ICONS[s.state] || "○"}</span>
            <span class="grow">${esc(s.label)}${
              s.message ? `<br><small class="muted">${esc(s.message)}</small>` : ""}
            </span></div>`).join("")}
        ${active ? "" : `<button class="btn grad" data-act="run-close">
          Chiudi</button>`}
      </div>
    </div>`;
  }

  _deleteHtml() {
    if (!this._confirmDelete) return "";
    return `
    <div class="overlay">
      <div class="sheet">
        <div class="grab"></div>
        <h2>Eliminare «${esc(this._confirmDelete.name)}»?</h2>
        <p class="muted">Sparirà anche dai telefoni di chi lo usa.</p>
        <button class="btn red-solid" data-act="delete-confirm">
          Sì, elimina</button>
        <button class="btn ghost" data-act="delete-cancel">Annulla</button>
      </div>
    </div>`;
  }

  _render() {
    const root = this.shadowRoot;
    // Snapshot di ogni campo prima del ridisegno, ripristino dopo:
    // un errore di validazione non cancella mai quanto scritto.
    const snapshot = new Map();
    root.querySelectorAll("input, select, textarea").forEach((field) => {
      const key = field.id || field.dataset.key ||
        (field.dataset.user ? `user:${field.dataset.user}` : null);
      if (key) snapshot.set(key, field.type === "checkbox"
        ? field.checked : field.value);
    });
    let body = "";
    if (this._view === "loading")
      body = `<div class="center"><div class="logo big">${TAP_SVG}</div>
        <p class="muted">Caricamento…</p></div>`;
    else if (this._view === "error")
      body = `<div class="card"><h3>Qualcosa non va</h3>
        <p class="muted">${esc(this._error)}</p>
        <button class="btn grad" data-act="retry">Riprova</button></div>`;
    else if (this._view === "editor") body = this._editorHtml();
    else if (this._view === "detail") body = this._detailHtml();
    else body = this._listHtml();
    root.innerHTML = `<style>${HabixShortcutsPanel._css()}</style>
      <div class="wrap">
        <header>
          <ha-menu-button></ha-menu-button>
          <div class="logo">${TAP_SVG}</div>
          <div class="brand"><b>Habix Shortcuts</b>
            <small>Azioni in sequenza, con un tocco</small></div>
        </header>
        ${this._error && this._view !== "error"
          ? `<div class="error">${esc(this._error)}</div>` : ""}
        <main>${body}</main>
        ${this._runHtml()}
        ${this._deleteHtml()}
        ${this._toast ? `<div class="toast">${esc(this._toast)}</div>` : ""}
      </div>`;
    snapshot.forEach((value, key) => {
      const field = key.startsWith("user:")
        ? root.querySelector(`[data-user="${key.slice(5)}"]`)
        : root.querySelector(`#${CSS.escape(key)}`) ||
          root.querySelector(`[data-key="${key}"]`);
      if (!field) return;
      if (field.type === "checkbox") field.checked = value;
      else if (field.id !== "search" &&
               (field.tagName !== "SELECT" ||
                [...field.options].some((o) => o.value === value)))
        field.value = value;
    });
    this._syncMenu();
    root.querySelectorAll("[data-act]").forEach((el) =>
      el.addEventListener("click", () => this._action(el)));
    const search = root.querySelector("#search");
    if (search) search.addEventListener("input", () => {
      this._search = search.value;
      const pos = search.selectionStart;
      this._render();
      const again = this.shadowRoot.querySelector("#search");
      if (again) { again.focus(); again.setSelectionRange(pos, pos); }
    });
    // Cambio tipo passo o entità: aggiorna i campi dipendenti
    // conservando tutto il resto del form (bozza + snapshot).
    root.querySelectorAll("select[data-key]").forEach((sel) =>
      sel.addEventListener("change", () => {
        if (!this._draft) return;
        this._collect();
        const match = sel.dataset.key.match(/^s(\d+)-(type|entity)$/);
        if (match) {
          const step = this._draft.steps[Number(match[1])];
          if (match[2] === "type") {
            const first = this._entities()[0];
            const fresh = { type: step.type };
            if (step.type === "action" && first) {
              fresh.entity_id = step.entity_id || first.entity_id;
              const domain = fresh.entity_id.split(".")[0];
              fresh.action = (this._data.actions[domain] || ["turn_on"])[0];
            } else if (step.type === "condition" && first) {
              fresh.entity_id = step.entity_id || first.entity_id;
              fresh.operator = "is"; fresh.state = "on";
            } else if (step.type === "wait") fresh.seconds = 5;
            else if (first) {
              fresh.entity_id = step.entity_id || first.entity_id;
              fresh.state = "on"; fresh.timeout_seconds = 60;
            }
            this._draft.steps[Number(match[1])] = fresh;
          } else if (step.type === "action") {
            const domain = (step.entity_id || "").split(".")[0];
            const actions = this._data.actions[domain] || [];
            if (!actions.includes(step.action)) step.action = actions[0];
          }
        }
        this._render();
      }));
  }

  static _css() {
    return `
    *{box-sizing:border-box}
    :host{display:block;min-height:100%;color-scheme:dark;
      background:#101112;color:#F5F5F5;
      font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,
        var(--paper-font-body1_-_font-family,sans-serif)}
    .wrap{max-width:980px;margin:auto;padding:16px 16px 44px;
      position:relative}
    header{display:flex;align-items:center;gap:10px;margin-bottom:12px}
    ha-menu-button{color:#fff;flex:none}
    .logo{width:44px;height:44px;flex:none;border-radius:13px;color:#fff;
      background:linear-gradient(120deg,#1F4E5F,#2F4F74 55%,#4B3F6E);
      display:grid;place-items:center}
    .logo.big{width:76px;height:76px;border-radius:22px;margin:24px auto 10px}
    .brand{min-width:0;flex:1}
    .brand b{font-size:21px;display:block}
    .brand small{color:#A8ADB3;font-size:12.5px;display:block}
    main{display:flex;flex-direction:column;gap:12px}
    .card{background:#1B1C1E;border:1px solid rgba(255,255,255,.09);
      border-radius:18px;padding:16px}
    .card h3{margin:0 0 4px;font-size:17px}
    .muted{color:#A8ADB3;font-size:14.5px;line-height:1.5;margin:4px 0}
    .small{font-size:13px}
    .grow{flex:1;min-width:0}
    .section{font-size:18px;margin:8px 2px 0}
    .row-between{display:flex;align-items:center;gap:12px}
    .btn{display:flex;align-items:center;justify-content:center;gap:8px;
      width:100%;border:0;border-radius:14px;padding:13px 16px;
      font:inherit;font-size:15px;font-weight:700;color:#fff;
      cursor:pointer;text-align:center}
    .btn.auto{width:auto;flex:none}
    .btn:disabled{opacity:.45;cursor:default}
    .btn:active{transform:scale(.985)}
    .btn.grad{background:linear-gradient(120deg,#1F4E5F,#2F4F74 55%,#4B3F6E)}
    .btn.ghost{background:#232527;border:1px solid rgba(255,255,255,.09);
      color:#F5F5F5;font-weight:500}
    .btn.red{background:rgba(248,113,113,.12);
      border:1px solid rgba(248,113,113,.35);color:#FCA5A5}
    .btn.red-solid{background:rgba(248,113,113,.14);color:#FCA5A5;
      border:1px solid rgba(248,113,113,.55);margin-bottom:10px}
    .search{width:100%;background:#1B1C1E;color:#F5F5F5;font:inherit;
      border:1px solid rgba(255,255,255,.09);border-radius:14px;
      padding:12px 14px}
    .sc{display:flex;gap:14px;align-items:center}
    .sc-ico{flex:none;width:52px;height:52px;border-radius:15px;
      background:#232527;border:1px solid rgba(255,255,255,.09);
      display:grid;place-items:center;color:#9FC6D4;--mdc-icon-size:28px}
    .sc-btns{display:flex;flex-direction:column;gap:8px;flex:none}
    .sc-btns .btn{width:auto;padding:10px 18px}
    .badges{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
    .pill{display:inline-flex;align-items:center;border-radius:999px;
      padding:4px 10px;font-size:12.5px;font-weight:700}
    .pill-grey{background:#232527;color:#A8ADB3;
      border:1px solid rgba(255,255,255,.09)}
    .pill-amber{background:rgba(251,191,36,.14);color:#FCD34D;
      border:1px solid rgba(251,191,36,.35)}
    .pill-red{background:rgba(248,113,113,.14);color:#FCA5A5;
      border:1px solid rgba(248,113,113,.35)}
    .kv{display:flex;align-items:center;gap:10px;padding:10px 0;
      border-top:1px solid rgba(255,255,255,.09);font-size:14.5px}
    .kv:first-of-type{border-top:0}
    .field{display:block;font-size:12px;letter-spacing:.06em;
      text-transform:uppercase;color:#7D838A;font-weight:800;margin:6px 0}
    .field input{width:100%;background:#141516;margin-top:6px;
      border:1px solid rgba(255,255,255,.09);color:#F5F5F5;
      border-radius:12px;padding:11px 12px;font:inherit;font-size:15px;
      text-transform:none;letter-spacing:normal;font-weight:400}
    .icons{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 12px}
    .icon-pick{width:46px;height:46px;border-radius:13px;cursor:pointer;
      background:#232527;color:#A8ADB3;
      border:1px solid rgba(255,255,255,.09);display:grid;place-items:center;
      --mdc-icon-size:24px}
    .icon-pick.sel{color:#fff;border-color:#6FA8BB;
      background:linear-gradient(120deg,rgba(31,78,95,.55),
        rgba(75,63,110,.55))}
    .check{display:flex;gap:10px;align-items:flex-start;padding:8px 0;
      font-size:15px;line-height:1.45;cursor:pointer}
    .check input{width:20px;height:20px;flex:none;accent-color:#2F4F74}
    .mt{margin-top:16px}
    .step{border-top:1px solid rgba(255,255,255,.09);padding:12px 0}
    .step:first-child{border-top:0;padding-top:2px}
    .step-head{display:flex;align-items:center;gap:8px}
    .step-n{flex:none;width:26px;height:26px;border-radius:50%;
      display:flex;align-items:center;justify-content:center;
      font-weight:900;font-size:13px;color:#111;background:#F5F5F5}
    .step-fields{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;
      align-items:center}
    select,input[data-key]{background:#141516;color:#F5F5F5;font:inherit;
      font-size:14.5px;border:1px solid rgba(255,255,255,.12);
      border-radius:11px;padding:10px;max-width:100%}
    select[data-key$="-entity"]{flex:1 1 220px}
    .inline{display:flex;align-items:center;gap:8px;color:#A8ADB3;
      font-size:14px}
    .inline input{width:84px}
    .icon-btn{flex:none;width:34px;height:34px;border-radius:10px;
      background:#232527;color:#F5F5F5;cursor:pointer;font-size:15px;
      border:1px solid rgba(255,255,255,.09)}
    .icon-btn:disabled{opacity:.35;cursor:default}
    .add-row{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
    .add-row .btn{width:auto;flex:1 1 140px;padding:11px}
    .center{text-align:center;padding:26px 16px}
    .error{background:rgba(248,113,113,.14);
      border:1px solid rgba(248,113,113,.35);color:#FCA5A5;
      border-radius:14px;padding:12px 14px;margin-bottom:12px}
    .overlay{position:fixed;inset:0;background:rgba(0,0,0,.55);
      display:flex;align-items:flex-end;z-index:30}
    .sheet{width:100%;max-width:640px;margin:0 auto;background:#1B1C1E;
      border-top:1px solid rgba(255,255,255,.09);
      border-radius:18px 18px 0 0;padding:12px 20px 24px;
      box-shadow:0 -24px 60px rgba(0,0,0,.55);max-height:88vh;overflow:auto}
    .sheet h2{margin:0 0 4px;font-size:20px}
    .sheet .btn{margin-top:14px}
    .grab{width:44px;height:5px;border-radius:99px;
      background:rgba(255,255,255,.28);margin:2px auto 16px}
    .print-ring{width:96px;height:96px;margin:4px auto 14px;
      border-radius:50%;display:flex;align-items:center;justify-content:center;
      background:linear-gradient(145deg,rgba(31,78,95,.5),
        rgba(75,63,110,.45));
      border:2px solid rgba(111,168,187,.65);
      animation:pulse 1.4s ease-in-out infinite}
    @keyframes pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.04)}}
    .step-state{flex:none;width:24px;text-align:center;font-weight:900}
    .step-state.done{color:#6EE7B7}
    .step-state.failed{color:#FCA5A5}
    .step-state.running{color:#FCD34D}
    .step-state.skipped,.step-state.pending{color:#7D838A}
    .toast{position:fixed;left:50%;bottom:24px;
      transform:translateX(-50%);background:#F5F5F5;color:#111;
      padding:13px 18px;border-radius:999px;font-weight:700;z-index:40;
      max-width:92vw;text-align:center;
      box-shadow:0 18px 44px rgba(0,0,0,.55)}
    @media(max-width:560px){
      .wrap{padding:12px 12px 40px}
      .brand b{font-size:19px}
      .sc{flex-wrap:wrap}
      .sc-btns{flex-direction:row;width:100%}
      .sc-btns .btn{flex:1}
      .row-between{flex-wrap:wrap}
    }`;
  }
}
const PANEL_TAG = "habix-shortcuts-panel-0-1-2";
if (!customElements.get(PANEL_TAG))
  customElements.define(PANEL_TAG, HabixShortcutsPanel);
