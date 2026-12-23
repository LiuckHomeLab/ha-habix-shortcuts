// Habix Shortcuts Panel v0.1.4
// Pannello per tutti gli utenti: ognuno crea i propri shortcut
// (azioni, condizioni, attese in ordine), li condivide con chi vuole
// e li esegue. Conferma identità da widget per le
// azioni sensibili (disarmo, apertura basculante, serratura, script):
// la regola è applicata dal server, qui è solo mostrata.
// Design system suite: base neutra #101112/#1B1C1E, gradiente sobrio
// solo logo, pulsante primario e anello conferma.
const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
  .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Logo dell'integrazione (stessi tracciati di brand/icon.png):
// arco e anello gradiente, nodi ambra, piccolo anello finale.
// Id gradiente univoco: header e caricamento possono coesistere.
let habixShortcutsLogoSeq = 0;
const LOGO_SVG = () => {
  const gid = `habix-shortcuts-grad-${++habixShortcutsLogoSeq}`;
  return `<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">` +
    `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="#0091c9"/>` +
    `<stop offset="1" stop-color="#673ab7"/></linearGradient></defs>` +
    `<path d="M15 38 A38 38 0 0 1 72 22" fill="none" ` +
    `stroke="url(#${gid})" stroke-width="9.5" stroke-linecap="round"/>` +
    `<path d="M43 32 a23 23 0 1 0 .1 0" fill="none" ` +
    `stroke="url(#${gid})" stroke-width="9.5"/>` +
    `<path d="M48 60 L68 76 H84" fill="none" stroke="url(#${gid})" ` +
    `stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<circle cx="43" cy="55" r="9.5" fill="#f5b301"/>` +
    `<circle cx="68" cy="76" r="8.5" fill="#f5b301"/>` +
    `<path d="M86 69 a7 7 0 1 0 .1 0" fill="none" ` +
    `stroke="url(#${gid})" stroke-width="7"/></svg>`;
};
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
// Prima il tipo di azione, poi solo le entità pertinenti: è il
// flusso approvato nel render, niente menu nativo con tutto dentro.
const ACTION_TYPES = [
  { key: "alarm_disarm", action: "alarm_disarm",
    domains: ["alarm_control_panel"], label: "Disarma allarme",
    subtitle: "Solo allarmi comandabili", icon: "mdi:shield-off-outline",
    group: "Sicurezza" },
  { key: "alarm_arm_away", action: "alarm_arm_away",
    domains: ["alarm_control_panel"], label: "Inserisci allarme",
    subtitle: "Solo allarmi comandabili", icon: "mdi:shield-home",
    group: "Sicurezza" },
  { key: "open_cover", action: "open_cover", domains: ["cover"],
    label: "Apri", subtitle: "Basculanti, tapparelle e cancelli",
    icon: "mdi:garage-open-variant", group: "Sicurezza" },
  { key: "unlock", action: "unlock", domains: ["lock"],
    label: "Apri la serratura", subtitle: "Solo serrature",
    icon: "mdi:lock-open-variant-outline", group: "Sicurezza" },
  { key: "lock", action: "lock", domains: ["lock"],
    label: "Chiudi a chiave", subtitle: "Solo serrature",
    icon: "mdi:lock-outline", group: "Sicurezza" },
  { key: "turn_on", action: "turn_on",
    domains: ["light", "switch", "input_boolean", "fan"],
    label: "Accendi", subtitle: "Luci, interruttori e ventilatori",
    icon: "mdi:lightbulb-on-outline", group: "Casa" },
  { key: "turn_off", action: "turn_off",
    domains: ["light", "switch", "input_boolean", "fan"],
    label: "Spegni", subtitle: "Luci, interruttori e ventilatori",
    icon: "mdi:lightbulb-outline", group: "Casa" },
  { key: "toggle", action: "toggle",
    domains: ["light", "switch", "input_boolean", "fan"],
    label: "Inverti", subtitle: "Accende se è spento e viceversa",
    icon: "mdi:swap-horizontal", group: "Casa" },
  { key: "close_cover", action: "close_cover", domains: ["cover"],
    label: "Chiudi", subtitle: "Basculanti, tapparelle e cancelli",
    icon: "mdi:garage-variant", group: "Casa" },
  { key: "stop_cover", action: "stop_cover", domains: ["cover"],
    label: "Ferma", subtitle: "Basculanti, tapparelle e cancelli",
    icon: "mdi:stop-circle-outline", group: "Casa" },
  { key: "script", action: "turn_on", domains: ["script"],
    label: "Esegui script", subtitle: "Solo script",
    icon: "mdi:script-text-outline", group: "Casa" },
  { key: "scene", action: "turn_on", domains: ["scene"],
    label: "Esegui scena", subtitle: "Solo scene",
    icon: "mdi:palette-outline", group: "Casa" },
];
const CURATED_DOMAINS = ["light", "switch", "input_boolean", "fan",
  "cover", "lock", "alarm_control_panel", "script", "scene"];
const STATE_OPTIONS = {
  light: ["on", "off"], switch: ["on", "off"],
  input_boolean: ["on", "off"], fan: ["on", "off"],
  cover: ["open", "closed", "opening", "closing", "stopped"],
  lock: ["locked", "unlocked", "locking", "unlocking", "jammed"],
  alarm_control_panel: ["disarmed", "armed_home", "armed_away",
    "armed_night", "armed_vacation", "armed_custom_bypass", "arming",
    "disarming", "pending", "triggered"],
  script: ["on", "off"], scene: ["on", "off"],
};
const PICKER_PAGE = 8;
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
    this._picker = null;
    this._pickerScroll = 0;
    this._viewportHeight = null;
    this._keyboardOpen = false;
    this._onViewport = () => this._syncViewport();
    this._onKeydown = (event) => {
      if (event.key === "Escape" && this._picker) this._closePicker();
    };
  }
  connectedCallback() {
    this._render();
    window.addEventListener("keydown", this._onKeydown);
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", this._onViewport);
      window.visualViewport.addEventListener("scroll", this._onViewport);
    }
  }
  disconnectedCallback() {
    clearInterval(this._runTimer);
    window.removeEventListener("keydown", this._onKeydown);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener("resize", this._onViewport);
      window.visualViewport.removeEventListener("scroll", this._onViewport);
    }
  }
  _syncViewport() {
    // La sheet segue l'altezza visibile: con la tastiera aperta si
    // accorcia invece di finire sotto, ricerca e Conferma a vista.
    const height = window.visualViewport?.height || window.innerHeight;
    this._viewportHeight = height;
    this._keyboardOpen = window.innerHeight - height > 120;
    const sheet = this.shadowRoot?.querySelector(".picker-sheet");
    if (sheet) {
      sheet.style.maxHeight = `${height}px`;
      sheet.classList.toggle("kb", this._keyboardOpen);
    }
  }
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
  _category(entity) {
    if (entity.helper) return "Helper tecnici";
    if (entity.domain === "cover") {
      return { garage: "Basculanti", shutter: "Tapparelle",
        blind: "Tapparelle", curtain: "Tende", awning: "Tende",
        gate: "Cancelli", door: "Porte", window: "Finestre" }
        [entity.device_class] || "Basculanti e tapparelle";
    }
    return DOMAIN_LABELS[entity.domain] || entity.domain;
  }
  _stateLabel(entityOrDomain, state) {
    const entity = typeof entityOrDomain === "object"
      ? entityOrDomain : this._entity(entityOrDomain);
    const domain = entity?.domain ||
      String(entityOrDomain || "").split(".")[0];
    const name = (entity?.friendly_name || "").toLowerCase();
    const feminineCover = ["garage", "shutter", "blind", "curtain",
      "awning"].includes(entity?.device_class) ||
      /basculante|tapparella|tenda|serranda/.test(name);
    const labels = {
      unavailable: "Non disponibile", unknown: "Sconosciuto",
      opening: "In apertura", closing: "In chiusura",
      stopped: "Ferma", locking: "Si sta chiudendo",
      unlocking: "Si sta aprendo", jammed: "Bloccata",
      arming: "Si sta inserendo", disarming: "Si sta disarmando",
      pending: "In attesa", triggered: "In allarme",
      armed_home: "Inserito in casa", armed_away: "Inserito fuori casa",
      armed_night: "Inserito di notte",
      armed_vacation: "Inserito in vacanza",
      armed_custom_bypass: "Inserito personalizzato",
    };
    if (state === "on")
      return domain === "light" ? "Accesa"
        : domain === "script" ? "In esecuzione"
        : domain === "scene" ? "Attivata" : "Acceso";
    if (state === "off")
      return domain === "light" ? "Spenta"
        : domain === "script" ? "Fermo"
        : domain === "scene" ? "Pronta" : "Spento";
    if (state === "open") return feminineCover ? "Aperta" : "Aperto";
    if (state === "closed") return feminineCover ? "Chiusa" : "Chiuso";
    if (state === "locked") return "Chiusa a chiave";
    if (state === "unlocked") return "Aperta";
    if (state === "disarmed")
      return name.includes("partizione") ? "Disarmata" : "Disarmato";
    if (String(state).startsWith("armed_") && name.includes("partizione"))
      return (labels[state] || "Inserita").replace("Inserito", "Inserita");
    return labels[state] || String(state || "").replaceAll("_", " ");
  }
  _stateTone(entity) {
    if (["unavailable", "unknown"].includes(entity.state)) return "grey";
    if (entity.state === "triggered" || entity.state === "jammed")
      return "red";
    if (["on", "open", "unlocked"].includes(entity.state) ||
        String(entity.state).startsWith("armed_")) return "amber";
    if (["off", "closed", "locked", "disarmed"].includes(entity.state))
      return "green";
    return "grey";
  }
  _recentCounts() {
    const counts = new Map();
    const add = (steps) => (steps || []).forEach((step) => {
      if (step.entity_id)
        counts.set(step.entity_id, (counts.get(step.entity_id) || 0) + 1);
    });
    (this._data?.shortcuts || []).forEach((s) => add(s.steps));
    add(this._draft?.steps);
    return counts;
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
      return `Solo se ${name} ${step.operator === "is" ? "è" : "non è"} ${
        this._stateLabel(step.entity_id, step.state)}`;
    if (step.type === "wait") return `Attendi ${step.seconds} s`;
    if (step.type === "wait_state")
      return `Attendi che ${name} sia ${
        this._stateLabel(step.entity_id, step.state)}`;
    return "Passo";
  }

  // ---------------------------------------------------------- editor
  _newDraft() {
    return {
      id: null, name: "", icon: "mdi:gesture-tap-button",
      user_ids: [], enabled: true, require_fingerprint: false,
      stop_on_failure: true, notify_on_finish: false, steps: [],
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
    // Tipo/entità/azione/stato vivono nella bozza (chip e selettore,
    // nessun select nativo): dal DOM restano solo i numeri digitati.
    this._draft.steps = this._draft.steps.map((step, i) => {
      const get = (field) =>
        root.querySelector(`[data-key="s${i}-${field}"]`)?.value;
      if (step.type === "wait" && get("seconds") !== undefined)
        return { ...step, seconds: Number(get("seconds")) || 0 };
      if (step.type === "wait_state" && get("timeout") !== undefined)
        return { ...step,
          timeout_seconds: Number(get("timeout")) || 60 };
      return step;
    });
  }

  // ------------------------------------------------------- selettore
  _normalize(text) {
    return String(text || "").toLowerCase().normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }
  _pickerEligible(picker = this._picker) {
    if (!picker || picker.stage !== "entity") return [];
    return this._entities().filter((entity) => {
      if (!picker.domains.includes(entity.domain)) return false;
      if (picker.action && !(entity.actions || []).includes(picker.action))
        return false;
      const technical = entity.helper || entity.hidden;
      return !technical || picker.includeHelpers ||
        entity.entity_id === picker.selectedId;
    });
  }
  _pickerSearched(picker = this._picker) {
    const query = this._normalize(picker?.query).trim();
    const eligible = this._pickerEligible(picker);
    if (!query) return eligible;
    return eligible.filter((entity) => this._normalize([
      entity.friendly_name, entity.area, this._category(entity),
      entity.entity_id,
    ].join(" ")).includes(query));
  }
  _pickerResults() {
    const picker = this._picker;
    const recent = this._recentCounts();
    const draftIds = new Set((this._draft?.steps || [])
      .map((step) => step.entity_id));
    const query = this._normalize(picker.query).trim();
    return this._pickerSearched()
      .filter((entity) => picker.category === "Tutte" ||
        this._category(entity) === picker.category)
      .filter((entity) => picker.area === "Tutte" ||
        (entity.area || "Senza area") === picker.area)
      .map((entity) => {
        let score = (recent.get(entity.entity_id) || 0) * 100;
        if (entity.entity_id === picker.selectedId) score += 10000;
        if (draftIds.has(entity.entity_id)) score += 50;
        if (entity.helper || entity.hidden) score -= 20;
        const name = this._normalize(entity.friendly_name);
        if (query && name.startsWith(query)) score += 40;
        else if (query && name.includes(query)) score += 20;
        return { entity, score };
      })
      .sort((a, b) => b.score - a.score ||
        a.entity.friendly_name.localeCompare(b.entity.friendly_name, "it"))
      .map((item) => item.entity);
  }
  _openActionPicker() {
    this._collect();
    this._picker = { stage: "type", mode: "add-action" };
    this._pickerScroll = 0;
    this._render();
  }
  _openEntityPicker(config) {
    this._collect();
    const selected = this._entity(config.selectedId);
    this._picker = {
      stage: "entity", query: "", category: "Tutte", area: "Tutte",
      includeHelpers: Boolean(selected?.helper || selected?.hidden),
      shown: PICKER_PAGE, ...config,
    };
    this._pickerScroll = 0;
    this._render();
    if (!this._isNarrow())
      this.shadowRoot.querySelector("#picker-search")?.focus();
  }
  _closePicker() {
    // Annulla: la bozza non è mai stata toccata dal selettore.
    this._picker = null;
    this._render();
  }
  _confirmPicker() {
    const picker = this._picker;
    const entity = this._entity(picker?.selectedId);
    if (!picker || !entity) return;
    if (picker.mode === "add-action") {
      this._draft.steps.push({ type: "action",
        entity_id: entity.entity_id, action: picker.action });
    } else if (picker.mode === "add-condition") {
      this._draft.steps.push({ type: "condition",
        entity_id: entity.entity_id, operator: "is",
        state: entity.state || "on" });
    } else if (picker.mode === "add-wait-state") {
      this._draft.steps.push({ type: "wait_state",
        entity_id: entity.entity_id, state: entity.state || "on",
        timeout_seconds: 60 });
    } else if (picker.mode === "replace-step-type") {
      const type = picker.stepType;
      this._draft.steps[picker.stepIndex] = type === "action"
        ? { type, entity_id: entity.entity_id, action: picker.action }
        : type === "condition"
          ? { type, entity_id: entity.entity_id, operator: "is",
              state: entity.state || "on" }
          : { type, entity_id: entity.entity_id,
              state: entity.state || "on", timeout_seconds: 60 };
    } else if (picker.mode === "change-entity") {
      const step = this._draft.steps[picker.stepIndex];
      if (step) {
        step.entity_id = entity.entity_id;
        if ((step.type === "condition" || step.type === "wait_state") &&
            !(STATE_OPTIONS[entity.domain] || []).includes(step.state))
          step.state = entity.state || "on";
      }
    }
    this._picker = null;
    this._render();
  }
  _actionTypeForStep(step) {
    return ACTION_TYPES.find((type) => type.action === step.action &&
      type.domains.includes((step.entity_id || "").split(".")[0])) ||
      ACTION_TYPES.find((type) => type.action === step.action);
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
      } else if (act === "add-action") {
        this._openActionPicker();
      } else if (act === "add-condition") {
        this._openEntityPicker({ mode: "add-condition",
          title: "Scegli l'entità della condizione",
          subtitle: "Solo entità comandabili; helper tecnici nascosti",
          domains: CURATED_DOMAINS, action: null, selectedId: null });
      } else if (act === "add-wait") {
        this._collect();
        this._draft.steps.push({ type: "wait", seconds: 5 });
        this._render();
      } else if (act === "add-wait_state") {
        this._openEntityPicker({ mode: "add-wait-state",
          title: "Attendi lo stato di…",
          subtitle: "Solo entità comandabili; helper tecnici nascosti",
          domains: CURATED_DOMAINS, action: null, selectedId: null });
      } else if (act === "picker-type") {
        const type = ACTION_TYPES.find((item) =>
          item.key === el.dataset.type);
        if (type) this._openEntityPicker({ mode: "add-action",
          actionType: type.key, action: type.action,
          domains: type.domains, title: type.label,
          subtitle: type.subtitle, selectedId: null, canBack: true });
      } else if (act === "picker-back") {
        this._picker = { stage: "type", mode: "add-action" };
        this._pickerScroll = 0; this._render();
      } else if (act === "picker-cancel") {
        this._closePicker();
      } else if (act === "picker-confirm") {
        this._confirmPicker();
      } else if (act === "picker-entity") {
        this._picker.selectedId = el.dataset.id; this._render();
      } else if (act === "picker-cat") {
        this._picker.category = el.dataset.value;
        this._picker.shown = PICKER_PAGE; this._pickerScroll = 0;
        this._render();
      } else if (act === "picker-area") {
        this._picker.area = el.dataset.value;
        this._picker.shown = PICKER_PAGE; this._pickerScroll = 0;
        this._render();
      } else if (act === "picker-more") {
        this._picker.shown += PICKER_PAGE; this._render();
      } else if (act === "picker-helpers") {
        this._picker.includeHelpers = !this._picker.includeHelpers;
        this._picker.shown = PICKER_PAGE; this._pickerScroll = 0;
        const selected = this._entity(this._picker.selectedId);
        if (!this._picker.includeHelpers &&
            (selected?.helper || selected?.hidden) &&
            this._picker.mode !== "change-entity")
          this._picker.selectedId = null;
        this._render();
      } else if (act === "picker-clear") {
        this._picker.query = ""; this._picker.shown = PICKER_PAGE;
        this._pickerScroll = 0; this._render();
        this.shadowRoot.querySelector("#picker-search")?.focus();
      } else if (act === "change-entity") {
        const i = Number(el.dataset.i);
        const step = this._draft.steps[i];
        const type = step.type === "action"
          ? this._actionTypeForStep(step) : null;
        this._openEntityPicker({ mode: "change-entity", stepIndex: i,
          action: step.type === "action" ? step.action : null,
          domains: type ? type.domains : CURATED_DOMAINS,
          title: type ? type.label : "Cambia entità",
          subtitle: type ? type.subtitle
            : "Solo entità comandabili; helper tecnici nascosti",
          selectedId: step.entity_id });
      } else if (act === "step-type") {
        this._collect();
        const i = Number(el.dataset.i);
        const old = this._draft.steps[i];
        const type = el.dataset.type;
        if (type !== old.type) {
          const entity = this._entity(old.entity_id);
          if (type === "wait") this._draft.steps[i] =
            { type, seconds: 5 };
          else if (!entity) {
            // Senza entità si passa dal selettore, non dal primo
            // elemento del catalogo.
            this._openEntityPicker({
              mode: "replace-step-type", stepIndex: i, stepType: type,
              action: type === "action" ? "turn_on" : null,
              domains: type === "action"
                ? ["light", "switch", "input_boolean", "fan"]
                : CURATED_DOMAINS,
              title: type === "action" ? "Accendi" : "Scegli entità",
              subtitle: "Solo entità comandabili",
              selectedId: null });
            return;
          } else if (type === "action") this._draft.steps[i] = {
            type, entity_id: old.entity_id,
            action: (entity.actions || ["turn_on"])[0] };
          else if (type === "condition") this._draft.steps[i] = {
            type, entity_id: old.entity_id, operator: "is",
            state: entity.state || "on" };
          else this._draft.steps[i] = { type,
            entity_id: old.entity_id, state: entity.state || "on",
            timeout_seconds: 60 };
        }
        this._render();
      } else if (act === "step-action") {
        this._collect();
        this._draft.steps[Number(el.dataset.i)].action = el.dataset.value;
        this._render();
      } else if (act === "step-operator") {
        this._collect();
        this._draft.steps[Number(el.dataset.i)].operator = el.dataset.value;
        this._render();
      } else if (act === "step-state") {
        this._collect();
        this._draft.steps[Number(el.dataset.i)].state = el.dataset.value;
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
      : `<div class="card center">${q ? "" :
          `<div class="logo big">${LOGO_SVG()}</div>`}
        <p class="muted">${q ? "Nessuno shortcut con questo nome."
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

  _chip(act, value, label, selected, i = null) {
    return `<button type="button" class="choice-chip ${
      selected ? "sel" : ""}" data-act="${act}" data-value="${esc(value)}"
      ${i === null ? "" : `data-i="${i}"`}
      aria-pressed="${Boolean(selected)}">${esc(label)}</button>`;
  }
  _entityButton(step, i) {
    const entity = this._entity(step.entity_id);
    if (!entity) return `<button type="button" class="entity-pick missing"
      data-act="change-entity" data-i="${i}">
      <span class="entity-ico"><ha-icon icon="mdi:help-circle-outline">
      </ha-icon></span><span class="grow"><b>${
        esc(step.entity_id || "Scegli entità")}</b>
      <small>Non trovata · tocca per cambiarla</small></span>
      <span aria-hidden="true">›</span></button>`;
    return `<button type="button" class="entity-pick"
      data-act="change-entity" data-i="${i}"
      aria-label="Cambia entità: ${esc(entity.friendly_name)}">
      <span class="entity-ico"><ha-icon icon="${esc(entity.icon)}">
      </ha-icon></span>
      <span class="grow"><b>${esc(entity.friendly_name)}</b>
      <small>${esc(entity.area || this._category(entity))} · ${
        esc(this._stateLabel(entity, entity.state))}</small></span>
      <span class="change-label">Cambia</span></button>`;
  }
  _stateChips(step, i) {
    const entity = this._entity(step.entity_id);
    const options = [...(STATE_OPTIONS[entity?.domain] || [])];
    if (step.state && !options.includes(step.state))
      options.push(step.state);
    return `<div class="choice-row" role="group" aria-label="Stato">
      ${options.map((state) => this._chip("step-state", state,
        this._stateLabel(entity, state), step.state === state, i)).join("")}
    </div>`;
  }
  _stepHtml(step, i, total) {
    const domain = (step.entity_id || "").split(".")[0];
    const actions = this._data?.actions?.[domain] || [];
    const sensitive = step.type === "action" &&
      SENSITIVE.has(`${domain}:${step.action}`);
    let fields = "";
    if (step.type === "action") {
      fields = `${this._entityButton(step, i)}
        <div class="choice-row" role="group" aria-label="Azione">
          ${actions.map((action) => this._chip("step-action", action,
            ACTION_LABELS[action] || action,
            step.action === action, i)).join("")}
        </div>
        ${sensitive ? '<span class="pill pill-amber">Conferma identità da widget obbligatoria</span>' : ""}`;
    } else if (step.type === "condition") {
      fields = `${this._entityButton(step, i)}
        <div class="choice-row" role="group" aria-label="Confronto">
          ${this._chip("step-operator", "is", "è",
            step.operator === "is", i)}
          ${this._chip("step-operator", "is_not", "non è",
            step.operator === "is_not", i)}
        </div>
        ${this._stateChips(step, i)}
        <span class="muted small">Se non è vera, salta solo la prossima azione.</span>`;
    } else if (step.type === "wait") {
      fields = `<label class="inline">Secondi
        <input data-key="s${i}-seconds" type="number" min="1" max="3600"
          value="${esc(step.seconds)}"></label>`;
    } else {
      fields = `${this._entityButton(step, i)}
        ${this._stateChips(step, i)}
        <label class="inline">Entro (secondi)
          <input data-key="s${i}-timeout" type="number" min="1" max="600"
            value="${esc(step.timeout_seconds || 60)}"></label>`;
    }
    return `
    <div class="step">
      <div class="step-head">
        <span class="step-n">${i + 1}</span>
        <div class="choice-row compact" role="group" aria-label="Tipo passo">
          ${[["action", "Azione"], ["condition", "Condizione"],
             ["wait", "Attesa"], ["wait_state", "Attendi stato"]]
            .map(([value, label]) => `<button type="button"
              class="choice-chip ${step.type === value ? "sel" : ""}"
              data-act="step-type" data-type="${value}" data-i="${i}"
              aria-pressed="${step.type === value}">${label}</button>`)
            .join("")}
        </div>
        <button class="icon-btn" data-act="step-up" data-i="${i}"
          ${i === 0 ? "disabled" : ""} aria-label="Sposta su">↑</button>
        <button class="icon-btn" data-act="step-down" data-i="${i}"
          ${i === total - 1 ? "disabled" : ""} aria-label="Sposta giù">↓</button>
        <button class="icon-btn" data-act="step-del" data-i="${i}"
          aria-label="Elimina passo">✕</button>
      </div>
      <p class="step-summary">${esc(this._stepLabel(step))}</p>
      <div class="step-fields">${fields}</div>
    </div>`;
  }

  _pickerTypeHtml() {
    const groups = [...new Set(ACTION_TYPES.map((type) => type.group))];
    return groups.map((group) => `
      <h3 class="picker-group">${esc(group)}</h3>
      <div class="type-grid">${ACTION_TYPES
        .filter((type) => type.group === group)
        .map((type) => {
          const count = this._entities().filter((entity) =>
            type.domains.includes(entity.domain) &&
            (entity.actions || []).includes(type.action) &&
            !entity.helper && !entity.hidden).length;
          return `<button type="button" class="type-tile"
            data-act="picker-type" data-type="${type.key}"
            ${count ? "" : "disabled"}>
            <ha-icon icon="${type.icon}"></ha-icon>
            <span><b>${esc(type.label)}</b>
            <small>${esc(type.subtitle)} · ${count}</small></span>
          </button>`;
        }).join("")}</div>`).join("");
  }
  _pickerEntityHtml() {
    const picker = this._picker;
    const searched = this._pickerSearched();
    const categoryCounts = new Map();
    searched.forEach((entity) => {
      const category = this._category(entity);
      categoryCounts.set(category, (categoryCounts.get(category) || 0) + 1);
    });
    const inCategory = searched.filter((entity) =>
      picker.category === "Tutte" ||
      this._category(entity) === picker.category);
    const areaCounts = new Map();
    inCategory.forEach((entity) => {
      const area = entity.area || "Senza area";
      areaCounts.set(area, (areaCounts.get(area) || 0) + 1);
    });
    const results = this._pickerResults();
    const shown = results.slice(0, picker.shown);
    const recent = this._recentCounts();
    const draftIds = new Set((this._draft?.steps || [])
      .map((step) => step.entity_id));
    const helpersAvailable = this._entities().some((entity) =>
      picker.domains.includes(entity.domain) &&
      (!picker.action || (entity.actions || []).includes(picker.action)) &&
      (entity.helper || entity.hidden));
    const chip = (act, value, count, selected) => `
      <button type="button" class="filter-chip ${selected ? "sel" : ""}"
        data-act="${act}" data-value="${esc(value)}"
        aria-pressed="${Boolean(selected)}">${esc(value)}
        <span>${count}</span></button>`;
    return `
      <div class="picker-tools">
        <label class="picker-search">
          <ha-icon icon="mdi:magnify"></ha-icon>
          <input id="picker-search" type="search" inputmode="search"
            enterkeyhint="search" autocomplete="off"
            placeholder="Cerca per nome o area…"
            value="${esc(picker.query)}" aria-label="Cerca entità">
          ${picker.query ? `<button type="button" class="clear-btn"
            data-act="picker-clear" aria-label="Azzera ricerca">✕</button>` : ""}
        </label>
        <div class="filter-row" role="group" aria-label="Categoria">
          ${chip("picker-cat", "Tutte", searched.length,
            picker.category === "Tutte")}
          ${[...categoryCounts.entries()]
            .sort((a, b) => a[0].localeCompare(b[0], "it"))
            .map(([category, count]) => chip("picker-cat", category,
              count, picker.category === category)).join("")}
        </div>
        <div class="filter-row" role="group" aria-label="Area">
          ${chip("picker-area", "Tutte", inCategory.length,
            picker.area === "Tutte")}
          ${[...areaCounts.entries()]
            .sort((a, b) => a[0].localeCompare(b[0], "it"))
            .map(([area, count]) => chip("picker-area", area, count,
              picker.area === area)).join("")}
        </div>
      </div>
      <p class="results-note">${results.length} entità · ${
        picker.includeHelpers ? "helper inclusi" : "helper nascosti"}</p>
      ${shown.length ? `<div class="entity-list">${shown.map((entity) => {
        const selected = entity.entity_id === picker.selectedId;
        const tag = entity.helper || entity.hidden
          ? '<span class="tag helper">Helper</span>'
          : recent.get(entity.entity_id)
            ? '<span class="tag recent">Recente</span>'
            : draftIds.has(entity.entity_id)
              ? '<span class="tag recent">Consigliata</span>' : "";
        return `<button type="button" class="entity-row ${
            selected ? "sel" : ""}" data-act="picker-entity"
            data-id="${esc(entity.entity_id)}"
            aria-pressed="${selected}">
          <span class="entity-ico"><ha-icon icon="${esc(entity.icon)}">
          </ha-icon></span>
          <span class="grow"><span class="entity-name">
            <b>${esc(entity.friendly_name)}</b>${tag}</span>
            <small>${esc(entity.area || "Senza area")} · ${
              esc(this._category(entity))}</small></span>
          <span class="state-pill ${this._stateTone(entity)}">${
            esc(this._stateLabel(entity, entity.state))}</span>
          <span class="radio ${selected ? "sel" : ""}" aria-hidden="true">
          </span></button>`;
      }).join("")}</div>` : `<div class="empty-picker">
        <b>Nessuna entità trovata</b>
        <p>Prova un altro nome o area${
          helpersAvailable && !picker.includeHelpers
            ? ", oppure mostra gli helper tecnici qui sotto" : ""}.</p>
        ${picker.query ? `<button type="button" class="btn ghost auto"
          data-act="picker-clear">Azzera ricerca</button>` : ""}
      </div>`}
      ${results.length > shown.length ? `<button type="button"
        class="btn ghost more-btn" data-act="picker-more">
        Mostra altre ${Math.min(PICKER_PAGE,
          results.length - shown.length)} di ${
          results.length - shown.length}</button>` : ""}
      ${helpersAvailable ? `<div class="advanced-row">
        <span class="grow"><b>Mostra anche helper tecnici</b>
        <small>Interruttori interni e flag delle automazioni. Di default
        restano nascosti.</small></span>
        <button type="button" class="switch ${
          picker.includeHelpers ? "on" : ""}" data-act="picker-helpers"
          role="switch" aria-checked="${picker.includeHelpers}"
          aria-label="Mostra anche helper tecnici"><span></span></button>
      </div>` : ""}`;
  }
  _pickerHtml() {
    const picker = this._picker;
    if (!picker) return "";
    const selected = this._entity(picker.selectedId);
    const isType = picker.stage === "type";
    const summary = selected
      ? `${picker.action ? `${ACTION_LABELS[picker.action] || picker.action} ` : ""}${selected.friendly_name}`
      : "Nessuna entità selezionata";
    const summarySub = selected
      ? `${selected.area || "Senza area"} · ${
          this._stateLabel(selected, selected.state)}`
      : "Tocca un'entità per sceglierla";
    return `<div class="picker-overlay" data-picker-backdrop>
      <section class="picker-sheet ${this._keyboardOpen ? "kb" : ""}"
        role="dialog" aria-modal="true" aria-labelledby="picker-title"
        ${this._viewportHeight
          ? `style="max-height:${this._viewportHeight}px"` : ""}>
        <div class="grab"></div>
        <div class="picker-head">
          ${picker.canBack && !isType ? `<button type="button"
            class="icon-btn" data-act="picker-back"
            aria-label="Indietro">‹</button>` : ""}
          <div class="grow"><h2 id="picker-title">${
            isType ? "Aggiungi azione" : esc(picker.title)}</h2>
            <p>${isType
              ? "Prima scegli cosa deve fare, poi l'entità giusta."
              : esc(picker.subtitle || "")}</p></div>
          <button type="button" class="icon-btn" data-act="picker-cancel"
            aria-label="Chiudi senza modificare">✕</button>
        </div>
        <div class="picker-body">${
          isType ? this._pickerTypeHtml() : this._pickerEntityHtml()}
        </div>
        ${isType ? "" : `<div class="picker-foot">
          <div class="grow picker-summary"><b>${esc(summary)}</b>
            <small>${esc(summarySub)}</small></div>
          <button type="button" class="btn ghost auto"
            data-act="picker-cancel">Annulla</button>
          <button type="button" class="btn grad auto"
            data-act="picker-confirm" ${selected ? "" : "disabled"}>${
            ["change-entity", "replace-step-type"].includes(picker.mode)
              ? "Conferma" : "Aggiungi"}
          </button></div>`}
      </section></div>`;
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
        ${d.steps.length
          ? d.steps.map((s, i) => this._stepHtml(s, i, d.steps.length)).join("")
          : '<p class="muted">Nessun passo ancora: aggiungi la prima azione.</p>'}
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
    const oldPickerBody = root.querySelector(".picker-body");
    if (oldPickerBody && this._picker)
      this._pickerScroll = oldPickerBody.scrollTop;
    root.querySelectorAll("input, textarea").forEach((field) => {
      if (field.id === "picker-search") return;
      const key = field.id || field.dataset.key ||
        (field.dataset.user ? `user:${field.dataset.user}` : null);
      if (key) snapshot.set(key, field.type === "checkbox"
        ? field.checked : field.value);
    });
    let body = "";
    if (this._view === "loading")
      body = `<div class="center"><div class="logo big">${LOGO_SVG()}</div>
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
          <div class="logo">${LOGO_SVG()}</div>
          <div class="brand"><b>Habix Shortcuts</b>
            <small>Azioni in sequenza, con un tocco</small></div>
        </header>
        ${this._error && this._view !== "error"
          ? `<div class="error">${esc(this._error)}</div>` : ""}
        <main>${body}</main>
        ${this._pickerHtml()}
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
      else if (field.id !== "search") field.value = value;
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
    const pickerBody = root.querySelector(".picker-body");
    if (pickerBody) pickerBody.scrollTop = this._pickerScroll || 0;
    const pickerSearch = root.querySelector("#picker-search");
    if (pickerSearch) pickerSearch.addEventListener("input", () => {
      if (!this._picker) return;
      this._picker.query = pickerSearch.value;
      this._picker.shown = PICKER_PAGE;
      this._pickerScroll = 0;
      const pos = pickerSearch.selectionStart;
      this._render();
      const again = this.shadowRoot.querySelector("#picker-search");
      if (again) { again.focus(); again.setSelectionRange(pos, pos); }
    });
    const backdrop = root.querySelector("[data-picker-backdrop]");
    if (backdrop) backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) this._closePicker();
    });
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
    .logo{width:44px;height:44px;flex:none;border-radius:13px;
      background:#f4f6f8;display:grid;place-items:center;
      box-shadow:0 6px 18px rgba(0,0,0,.35)}
    .logo svg{width:40px;height:40px;display:block}
    .logo.big{width:76px;height:76px;border-radius:22px;margin:8px auto 10px}
    .logo.big svg{width:66px;height:66px}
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
    .step-head{flex-wrap:wrap}
    .step-summary{margin:10px 0 0;font-weight:700;font-size:15px}
    .step-fields{display:flex;flex-direction:column;gap:10px;
      margin-top:10px;align-items:stretch}
    input[data-key]{background:#141516;color:#F5F5F5;font:inherit;
      font-size:14.5px;border:1px solid rgba(255,255,255,.12);
      border-radius:11px;padding:10px;max-width:100%}
    .choice-row{display:flex;flex-wrap:wrap;gap:7px}
    .choice-row.compact{flex:1;min-width:0;flex-wrap:nowrap;
      overflow-x:auto;scrollbar-width:none;padding-bottom:2px}
    .choice-row.compact::-webkit-scrollbar{display:none}
    .choice-row.compact .choice-chip{flex:none;padding:7px 10px;
      font-size:12.5px;min-height:34px}
    .choice-chip{border:1px solid rgba(255,255,255,.12);
      background:#232527;color:#A8ADB3;border-radius:999px;
      padding:8px 12px;font:inherit;font-size:13.5px;font-weight:650;
      cursor:pointer;min-height:38px}
    .choice-chip.sel{background:#F5F5F5;color:#111;border-color:#F5F5F5}
    .entity-pick{display:flex;align-items:center;gap:11px;width:100%;
      text-align:left;background:#141516;color:#F5F5F5;font:inherit;
      border:1px solid rgba(255,255,255,.12);border-radius:14px;
      padding:10px 12px;cursor:pointer}
    .entity-pick b{display:block;font-size:15px;white-space:nowrap;
      overflow:hidden;text-overflow:ellipsis}
    .entity-pick small{display:block;color:#A8ADB3;font-size:12.5px;
      margin-top:2px;white-space:nowrap;overflow:hidden;
      text-overflow:ellipsis}
    .entity-pick.missing{border-color:rgba(248,113,113,.45)}
    .entity-ico{flex:none;width:42px;height:42px;border-radius:12px;
      background:#232527;border:1px solid rgba(255,255,255,.09);
      display:grid;place-items:center;color:#9FC6D4;--mdc-icon-size:23px}
    .change-label{flex:none;color:#9FC6D4;font-size:13px;font-weight:750}
    .picker-overlay{position:fixed;inset:0;background:rgba(0,0,0,.62);
      display:flex;align-items:flex-end;justify-content:center;z-index:35}
    .picker-sheet{width:100%;max-width:640px;max-height:92dvh;
      display:flex;flex-direction:column;background:#1B1C1E;
      border-top:1px solid rgba(255,255,255,.12);
      border-radius:20px 20px 0 0;padding:10px 16px 0;
      box-shadow:0 -24px 60px rgba(0,0,0,.55)}
    .picker-sheet .grab{margin-bottom:8px;flex:none}
    .picker-head{display:flex;align-items:flex-start;gap:10px;
      padding:2px 0 10px;flex:none}
    .picker-head h2{margin:0;font-size:19px;line-height:1.25}
    .picker-head p{margin:3px 0 0;color:#A8ADB3;font-size:13px;
      line-height:1.4}
    .picker-sheet.kb .picker-head p,.picker-sheet.kb .filter-row{display:none}
    .picker-body{overflow-y:auto;overscroll-behavior:contain;
      min-height:0;padding:2px 0 16px;-webkit-overflow-scrolling:touch}
    .picker-foot{display:flex;align-items:center;gap:9px;flex:none;
      border-top:1px solid rgba(255,255,255,.09);
      padding:11px 0 calc(11px + env(safe-area-inset-bottom,0px))}
    .picker-foot .btn{padding:11px 15px}
    .picker-summary{min-width:0}
    .picker-summary b,.picker-summary small{display:block;white-space:nowrap;
      overflow:hidden;text-overflow:ellipsis}
    .picker-summary b{font-size:14px}
    .picker-summary small{color:#A8ADB3;font-size:12px;margin-top:2px}
    .picker-group{margin:14px 0 8px;font-size:13px;letter-spacing:.06em;
      text-transform:uppercase;color:#7D838A}
    .picker-group:first-child{margin-top:2px}
    .type-grid{display:grid;grid-template-columns:1fr 1fr;gap:9px}
    .type-tile{display:flex;align-items:center;gap:11px;text-align:left;
      background:#232527;color:#F5F5F5;font:inherit;cursor:pointer;
      border:1px solid rgba(255,255,255,.09);border-radius:15px;
      padding:13px;min-height:72px;--mdc-icon-size:27px}
    .type-tile ha-icon{color:#9FC6D4;flex:none}
    .type-tile b{display:block;font-size:14.5px;line-height:1.25}
    .type-tile small{display:block;color:#A8ADB3;font-size:12px;
      line-height:1.35;margin-top:3px}
    .type-tile:disabled{opacity:.38;cursor:default}
    .picker-tools{position:sticky;top:-2px;z-index:2;background:#1B1C1E;
      padding:2px 0 9px}
    .picker-search{display:flex;align-items:center;gap:9px;
      background:#141516;border:1px solid rgba(255,255,255,.14);
      border-radius:14px;padding:0 8px 0 12px;--mdc-icon-size:22px;
      color:#7D838A}
    .picker-search:focus-within{border-color:#6FA8BB}
    .picker-search input{flex:1;min-width:0;background:transparent;
      border:0;outline:0;color:#F5F5F5;font:inherit;font-size:15px;
      padding:13px 0}
    .clear-btn{flex:none;width:36px;height:36px;border:0;border-radius:10px;
      background:#232527;color:#A8ADB3;cursor:pointer;font-size:15px}
    .filter-row{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px}
    .filter-chip{border:1px solid rgba(255,255,255,.12);
      background:#232527;color:#A8ADB3;border-radius:999px;
      padding:7px 10px;font:inherit;font-size:12.5px;font-weight:650;
      cursor:pointer}
    .filter-chip span{color:#7D838A;font-size:11.5px;margin-left:3px}
    .filter-chip.sel{background:#F5F5F5;color:#111;border-color:#F5F5F5}
    .filter-chip.sel span{color:#555}
    .results-note{color:#7D838A;font-size:12.5px;margin:2px 0 9px}
    .entity-list{display:flex;flex-direction:column;gap:8px}
    .entity-row{display:flex;align-items:center;gap:11px;width:100%;
      text-align:left;background:#232527;color:#F5F5F5;font:inherit;
      border:1px solid rgba(255,255,255,.09);border-radius:15px;
      padding:10px 11px;cursor:pointer}
    .entity-row.sel{border-color:#6FA8BB;
      background:linear-gradient(120deg,rgba(31,78,95,.42),
        rgba(75,63,110,.34))}
    .entity-name{display:flex;align-items:center;gap:7px;min-width:0}
    .entity-name b{white-space:nowrap;overflow:hidden;
      text-overflow:ellipsis;font-size:14.5px}
    .entity-row small{display:block;color:#A8ADB3;font-size:12.5px;
      margin-top:2px;white-space:nowrap;overflow:hidden;
      text-overflow:ellipsis}
    .tag{flex:none;border-radius:999px;padding:2px 7px;font-size:10.5px;
      font-weight:800}
    .tag.recent{background:rgba(111,168,187,.18);color:#BFE0EA;
      border:1px solid rgba(111,168,187,.35)}
    .tag.helper{background:rgba(251,191,36,.13);color:#FCD34D;
      border:1px solid rgba(251,191,36,.32)}
    .state-pill{flex:none;border-radius:999px;padding:5px 9px;
      font-size:12px;font-weight:750;background:#141516;color:#A8ADB3;
      border:1px solid rgba(255,255,255,.1);white-space:nowrap}
    .state-pill.green{color:#6EE7B7;border-color:rgba(110,231,183,.35)}
    .state-pill.amber{color:#FCD34D;border-color:rgba(251,191,36,.35)}
    .state-pill.red{color:#FCA5A5;border-color:rgba(248,113,113,.4)}
    .radio{flex:none;width:21px;height:21px;border-radius:50%;
      border:2px solid rgba(255,255,255,.28);position:relative}
    .radio.sel{border-color:#9FC6D4}
    .radio.sel::after{content:"";position:absolute;inset:4px;
      border-radius:50%;background:#9FC6D4}
    .more-btn{margin-top:10px}
    .advanced-row{display:flex;align-items:center;gap:12px;margin-top:14px;
      border-top:1px solid rgba(255,255,255,.09);padding-top:13px}
    .advanced-row b{display:block;font-size:14px}
    .advanced-row small{display:block;color:#A8ADB3;font-size:12.5px;
      line-height:1.4;margin-top:2px}
    .switch{flex:none;width:52px;height:31px;border-radius:999px;
      border:1px solid rgba(255,255,255,.14);background:#141516;
      cursor:pointer;padding:3px}
    .switch span{display:block;width:23px;height:23px;border-radius:50%;
      background:#7D838A;transition:transform .18s ease,background .18s ease}
    .switch.on{background:#2F5F73}
    .switch.on span{transform:translateX(21px);background:#fff}
    .empty-picker{text-align:center;padding:24px 14px;color:#A8ADB3}
    .empty-picker b{color:#F5F5F5;display:block;font-size:15px}
    .empty-picker .btn{margin:12px auto 0}
    @media(min-width:700px){
      .picker-overlay{align-items:center;padding:24px}
      .picker-sheet{border:1px solid rgba(255,255,255,.12);
        border-radius:20px;max-height:min(88dvh,820px)}
      .picker-sheet .grab{display:none}
    }
    @media(max-width:560px){
      .type-grid{grid-template-columns:1fr}
      .picker-foot .btn{padding:11px 12px}
      .state-pill{max-width:104px;overflow:hidden;text-overflow:ellipsis}
    }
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
const PANEL_TAG = "habix-shortcuts-panel-0-1-4";
if (!customElements.get(PANEL_TAG))
  customElements.define(PANEL_TAG, HabixShortcutsPanel);
