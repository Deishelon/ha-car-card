const TEMPLATE_KEYS = ["text", "subtext", "color", "visibility"];

class CarCard extends HTMLElement {
  static getStubConfig() {
    return {
      name: "Car",
      hero: {
        main: "sensor.car_battery",
        extra: [
          { item: "sensor.car_charge_time", label: "Time left" },
        ],
      },
      pill: {
        items: [
          { entity: "sensor.car_charging" },
        ],
      },
      cells: [
        { entity: "sensor.car_charge_current", label: "Current" },
        { entity: "number.car_charge_limit", label: "Limit" },
      ],
    };
  }

  setConfig(config) {
    if (!config || typeof config !== "object" || Array.isArray(config)) {
      throw new Error("Car card needs a configuration object");
    }
    this._config = {
      name: config.name ?? "",
      columns: clampColumns(config.columns),
      hero: config.hero || null,
      pill: config.pill || null,
      cells: Array.isArray(config.cells) ? config.cells : [],
    };
    this._results = new Map();
    this._render();
    this._listen();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._connection !== hass?.connection) {
      this._connection = hass?.connection || null;
      this._listen();
    }
    this._render();
  }

  getCardSize() {
    const cells = this._config?.cells?.length || 0;
    return 2 + Math.ceil(cells / (this._config?.columns || 2));
  }

  connectedCallback() {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    if (!this._clickBound) {
      this._clickBound = (event) => {
        const hit = event.target.closest("[data-entity]");
        const entityId = hit?.dataset.entity;
        if (!entityId || hit.dataset.tap === "none") return;
        this.dispatchEvent(new CustomEvent("hass-more-info", {
          bubbles: true,
          composed: true,
          detail: { entityId },
        }));
      };
      this.shadowRoot.addEventListener("click", this._clickBound);
    }
    this._render();
  }

  disconnectedCallback() {
    this._dropListeners();
  }

  _listen() {
    this._dropListeners();
    const hass = this._hass;
    const config = this._config;
    if (!hass?.connection || !config) return;
    const generation = ++this._generation || 1;
    this._generation = generation;
    const slots = templateSlots(config);
    this._unsubs = [];
    for (const slot of slots) {
      hass.connection.subscribeMessage(
        (message) => {
          if (generation !== this._generation) return;
          this._results.set(slot.id, message?.result);
          this._render();
        },
        { type: "render_template", template: slot.template },
      ).then((unsub) => {
        if (generation !== this._generation) {
          unsub();
          return;
        }
        this._unsubs.push(unsub);
      }).catch(() => {
        if (generation !== this._generation) return;
        this._results.set(slot.id, "");
        this._render();
      });
    }
  }

  _dropListeners() {
    this._generation = (this._generation || 0) + 1;
    for (const unsub of this._unsubs || []) {
      try { unsub(); } catch { /* already closed */ }
    }
    this._unsubs = [];
  }

  _render() {
    if (!this.shadowRoot || !this._config) return;
    if (!this.shadowRoot.querySelector("style")) {
      const style = document.createElement("style");
      style.textContent = STYLES;
      this.shadowRoot.appendChild(style);
    }
    let mount = this.shadowRoot.querySelector(".mount");
    if (!mount) {
      mount = document.createElement("div");
      mount.className = "mount";
      this.shadowRoot.appendChild(mount);
    }
    mount.innerHTML = renderCard(this._config, this._hass, this._results);
  }
}

function clampColumns(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 2;
  return Math.min(4, Math.max(1, Math.round(n)));
}

function isTemplate(value) {
  return typeof value === "string" && value.includes("{{");
}

function templateSlots(config) {
  const slots = [];
  const add = (path, cell) => {
    if (!cell || typeof cell !== "object") return;
    for (const key of TEMPLATE_KEYS) {
      if (isTemplate(cell[key])) {
        slots.push({ id: `${path}:${key}`, template: cell[key] });
      }
    }
  };
  add("hero", mainCell(config.hero));
  heroExtras(config.hero).forEach((cell, index) => add(`hero.extra.${index}`, extraCell(cell)));
  pillItems(config.pill).forEach((cell, index) => add(`pill.${index}`, cell));
  config.cells.forEach((cell, index) => add(`cells.${index}`, cell));
  return slots;
}

function field(cell, key, results, path) {
  if (!cell || cell[key] == null || cell[key] === "") return null;
  if (isTemplate(cell[key])) {
    if (!results.has(`${path}:${key}`)) return undefined;
    const value = results.get(`${path}:${key}`);
    return value == null ? "" : String(value);
  }
  return String(cell[key]);
}

function visible(cell, results, path) {
  if (!cell) return false;
  if (typeof cell.visibility === "boolean") return cell.visibility;
  const value = field(cell, "visibility", results, path);
  if (value == null) return true;
  if (value === undefined) return true;
  return !["false", "no", "0", "off", "none", "hidden", ""].includes(value.trim().toLowerCase());
}

function entityState(hass, entityId) {
  if (!entityId || !hass?.states) return null;
  return hass.states[entityId] || null;
}

function resolveCell(cell, hass, results, path) {
  if (!visible(cell, results, path)) return null;
  const state = entityState(hass, cell.entity);
  const missing = cell.entity && hass && !state;
  const textField = field(cell, "text", results, path);
  const subField = field(cell, "subtext", results, path);
  const color = sanitizeColor(field(cell, "color", results, path));
  let text;
  let unit = "";
  if (textField === undefined) {
    text = "";
  } else if (textField != null) {
    text = textField;
    unit = cell.unit ? String(cell.unit) : "";
  } else if (!cell.entity) {
    text = "";
  } else if (!hass) {
    text = "";
  } else if (missing) {
    text = "unknown";
  } else if (cell.unit != null) {
    text = state.state;
    unit = String(cell.unit);
  } else if (typeof hass.formatEntityState === "function") {
    text = hass.formatEntityState(state);
  } else {
    text = state.state;
    unit = state.attributes?.unit_of_measurement || "";
  }
  let subtext;
  if (subField === undefined) subtext = "";
  else if (subField != null) subtext = subField;
  else if (cell.label != null) subtext = String(cell.label);
  else if (state?.attributes?.friendly_name) subtext = state.attributes.friendly_name;
  else subtext = cell.entity || "";
  const unavailable = ["unknown", "unavailable", "none"].includes(String(text).trim().toLowerCase());
  return {
    entity: cell.entity || "",
    tap: cell.tap_action === "none" ? "none" : "",
    text: String(text),
    unit,
    subtext: String(subtext),
    color,
    unavailable,
    numeric: parseNumber(textField == null && state ? state.state : text),
  };
}

function parseNumber(text) {
  const match = String(text).trim().match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const value = Number(match[0]);
  return Number.isFinite(value) ? value : null;
}

function sanitizeColor(value) {
  if (value == null || value === "") return "";
  const color = String(value).trim();
  if (/[;{}]|url\s*\(|expression\s*\(/i.test(color)) return "";
  if (!/^[#a-zA-Z0-9(),.%\s_-]+$/.test(color) && !/^var\(--[a-zA-Z0-9_-]+\)$/.test(color)) return "";
  return color;
}

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function mainCell(hero) {
  if (!hero || typeof hero !== "object") return null;
  if (typeof hero.main === "string") {
    return {
      entity: hero.main,
      text: hero.text,
      unit: hero.unit,
      label: hero.label,
      color: hero.color,
      visibility: hero.visibility,
      tap_action: hero.tap_action,
    };
  }
  if (hero.main && typeof hero.main === "object") {
    const main = hero.main;
    return {
      ...main,
      entity: main.entity || main.item || "",
    };
  }
  if (hero.entity || hero.text) return hero;
  return null;
}

function heroExtras(hero) {
  if (!hero || !Array.isArray(hero.extra)) return [];
  return hero.extra.filter((item) => item && typeof item === "object");
}

function extraCell(raw) {
  const item = raw.item;
  const entity = typeof item === "string" ? item : (item?.entity || raw.entity || "");
  return {
    entity,
    label: raw.label,
    color: raw.color,
    visibility: raw.is_visible,
    tap_action: raw.tap_action,
  };
}

function pillItems(pill) {
  if (!pill || typeof pill !== "object") return [];
  if (Array.isArray(pill.items)) return pill.items.filter((item) => item && typeof item === "object");
  if (pill.entity || pill.text) return [pill];
  return [];
}

function pillModel(cell, hass, results, index) {
  const resolved = resolveCell(cell, hass, results, `pill.${index}`);
  if (!resolved) return null;
  const label = resolved.unit ? `${resolved.text} ${resolved.unit}` : resolved.text;
  return { ...resolved, label };
}

function valueHtml(model) {
  const style = model.color ? ` style="color:${esc(model.color)}"` : "";
  const cls = model.unavailable ? " v bad" : " v";
  const unit = model.unit ? `<span class="u">${esc(model.unit)}</span>` : "";
  return `<span class="${cls.trim()}"${style}>${esc(model.text)}${unit}</span>`;
}

function openTag(model, tag, className) {
  const entity = model.entity ? ` data-entity="${esc(model.entity)}"` : "";
  const tap = model.tap ? ` data-tap="${esc(model.tap)}"` : "";
  const role = model.entity && model.tap !== "none" ? ` role="button" tabindex="0"` : "";
  const type = tag === "button" ? ` type="button"` : "";
  return `<${tag} class="${className}"${type}${entity}${tap}${role}>`;
}

function renderCard(config, hass, results) {
  const hero = mainCell(config.hero) ? resolveCell(mainCell(config.hero), hass, results, "hero") : null;
  const extras = heroExtras(config.hero)
    .map((cell, index) => resolveCell(extraCell(cell), hass, results, `hero.extra.${index}`))
    .filter(Boolean);
  const pills = pillItems(config.pill)
    .map((cell, index) => pillModel(cell, hass, results, index))
    .filter(Boolean);
  const cells = config.cells
    .map((cell, index) => resolveCell(cell, hass, results, `cells.${index}`))
    .filter(Boolean);
  const name = config.name ? `<div class="name">${esc(config.name)}</div>` : "<div></div>";
  const head = (config.name || pills.length) ? `<div class="head">${name}${pills.length ? `<div class="pills">${pills.map(pillHtml).join("")}</div>` : ""}</div>` : "";
  const split = (hero || extras.length) ? `<div class="split${hero && extras.length ? "" : " single"}">${hero ? heroHtml(hero, config.hero) : ""}${extras.length ? `<div class="extras">${extras.map(sideHtml).join("")}</div>` : ""}</div>` : "";
  const grid = cells.length ? tilesHtml(cells, config.columns) : "";
  if (!head && !split && !grid) {
    return `<ha-card><div class="empty">Add a hero, pill, or cells</div></ha-card>`;
  }
  return `<ha-card>${head}${split}${grid}</ha-card>`;
}

function pillHtml(pill) {
  const style = pill.color ? ` style="color:${esc(pill.color)}"` : "";
  return `${openTag(pill, "button", "pill")}<span class="dot"${style}></span><span${style}>${esc(pill.label)}</span></button>`;
}

function barHeight(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 6;
  return Math.min(24, Math.max(1, Math.round(n)));
}

function heroHtml(hero, raw) {
  const main = raw?.main && typeof raw.main === "object" ? raw.main : {};
  const max = Number(main.max != null ? main.max : raw?.max);
  const scale = Number.isFinite(max) && max > 0 ? max : 100;
  const pct = hero.numeric == null ? 0 : Math.min(100, Math.max(0, (hero.numeric / scale) * 100));
  const barFlag = main.bar != null ? main.bar : raw?.bar;
  const showBar = barFlag !== false && hero.numeric != null;
  const barPaint = hero.color ? `background:${esc(hero.color)}` : "";
  const height = barHeight(main.bar_height != null ? main.bar_height : raw?.bar_height);
  const bar = showBar ? `<div class="track" style="height:${height}px"><i style="width:${pct}%;${barPaint}"></i></div>` : "";
  const labelText = main.label != null ? main.label : raw?.label;
  const label = labelText != null && labelText !== "" ? `<span class="k">${esc(labelText)}</span>` : "";
  return `${openTag(hero, "button", "hero")}${label}<div class="num">${valueHtml(hero)}</div>${bar}</button>`;
}

function sideHtml(side) {
  return `${openTag(side, "button", "side")}<span class="k">${esc(side.subtext)}</span>${valueHtml(side)}</button>`;
}

function tilesHtml(cells, columns) {
  const span = columns === 2 && cells.length % 2 === 1;
  const style = columns === 2 ? "" : ` style="grid-template-columns:repeat(${columns}, minmax(0, 1fr))"`;
  const buttons = cells.map((cell, index) => {
    const wide = span && index === cells.length - 1 ? " tile span" : " tile";
    return `${openTag(cell, "button", wide.trim())}<span class="k">${esc(cell.subtext)}</span>${valueHtml(cell)}</button>`;
  }).join("");
  return `<div class="tiles"${style}>${buttons}</div>`;
}

const STYLES = `
  :host { display: block; }
  ha-card {
    display: block;
    background: var(--ha-card-background, var(--card-background-color, #fff));
    color: var(--primary-text-color, #1c1f26);
    border-radius: var(--ha-card-border-radius, 12px);
    box-shadow: var(--ha-card-box-shadow, none);
    overflow: hidden;
    font-family: var(--ha-font-family, var(--paper-font-body, system-ui, sans-serif));
    --muted: var(--secondary-text-color, #5c6570);
    --line: var(--divider-color, rgba(0, 0, 0, 0.08));
    --accent: var(--primary-color, #0288d1);
    --good: var(--success-color, #1b7a3a);
    --warn: var(--warning-color, #a15c00);
    --hover: color-mix(in srgb, var(--primary-text-color, #000) 6%, transparent);
  }
  .empty { padding: 16px; color: var(--muted); }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 16px 0;
  }
  .pills {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    align-items: center;
    gap: 10px 14px;
  }
  .name { font-weight: 700; font-size: 1.02rem; }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border: 0;
    background: transparent;
    color: var(--muted);
    font: inherit;
    font-size: 0.75rem;
    font-weight: 650;
    cursor: pointer;
    padding: 4px 0;
  }
  .pill .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: currentColor;
  }

  .split {
    display: grid;
    grid-template-columns: 1.2fr 1fr;
    align-items: end;
  }
  .extras {
    display: flex;
    flex-direction: row;
    justify-content: flex-end;
    align-items: flex-end;
  }
  .extras .side { flex: 1; min-width: 0; }
  .split.single { grid-template-columns: 1fr; }
  .hero, .side, .tile, .pill {
    font: inherit;
    color: inherit;
  }
  .hero, .side, .tile { border: 0; background: transparent; cursor: pointer; text-align: left; }
  .hero[data-entity]:hover, .side[data-entity]:hover, .tile[data-entity]:hover,
  .hero[data-entity]:focus-visible, .side[data-entity]:focus-visible, .tile[data-entity]:focus-visible,
  .pill[data-entity]:hover, .pill[data-entity]:focus-visible {
    background: var(--hover);
    outline: none;
  }
  button:not([data-entity]) { cursor: default; }
  .hero { padding: 6px 16px 14px; }
  .hero .k { display: block; color: var(--muted); font-size: 0.75rem; margin-bottom: 4px; }
  .hero .num { font-size: 2.4rem; font-weight: 700; letter-spacing: -0.03em; line-height: 1; }
  .hero .v { font-variant-numeric: tabular-nums; }
  .hero .u { font-size: 1rem; font-weight: 600; margin-left: 2px; color: var(--muted); }
  .track {
    margin-top: 10px;
    height: 6px;
    border-radius: 99px;
    background: var(--line);
    overflow: hidden;
  }
  .track i {
    display: block;
    height: 100%;
    width: 0;
    background: var(--accent);
    border-radius: 99px;
  }
  .side { text-align: right; padding: 8px 16px 16px 8px; }
  .side .k, .tile .k { display: block; color: var(--muted); font-size: 0.75rem; }
  .side .v { display: block; margin-top: 2px; font-size: 1.15rem; font-weight: 700; font-variant-numeric: tabular-nums; }
  .side .u, .tile .u { font-size: 0.75rem; font-weight: 550; color: var(--muted); margin-left: 2px; }
  .tiles {
    display: grid;
    grid-template-columns: 1fr 1fr;
    box-shadow: inset 0 1px 0 var(--line);
  }
  .tile {
    padding: 14px 16px 12px;
    min-height: 72px;
    box-shadow: inset -1px -1px 0 var(--line);
  }
  .tile .k { margin-bottom: 4px; }
  .tile .v { font-size: 1.25rem; font-weight: 700; font-variant-numeric: tabular-nums; }
  .tile.span { grid-column: 1 / -1; box-shadow: inset 0 -1px 0 var(--line); }
  .bad { color: var(--warn); }
`;

customElements.define("car-card", CarCard);

window.customCards = window.customCards || [];
window.customCards.push({
  type: "car-card",
  name: "Car card",
  description: "Battery, charging state, and a grid of car facts",
});
