// The tiny DOM helper (ADR-002). Panels build their nodes once in mount() and afterwards only patch text and
// attributes through these functions, which write only when the value changes. So controls are never rebuilt and
// keyboard focus is kept (AC-31, AC-46, AC-71).
//
// CSP (ADR-004, `style-src 'self'`): nothing here writes a `style` attribute or uses innerHTML. Dynamic sizes go
// through CSS custom properties (element.style.setProperty), which the CSSOM allows.

const SVG_NS = 'http://www.w3.org/2000/svg';
let nextId = 0;

/** A document-unique id with a readable prefix. */
export function uid(prefix = 'mm') {
  nextId += 1;
  return `${prefix}-${nextId}`;
}

/**
 * Creates an element.
 * @param {string} tag
 * @param {{ class?: string, id?: string, text?: string, attrs?: Record<string, string | boolean | number | null>,
 *           on?: Record<string, EventListener>, hidden?: boolean }} [props]
 * @param {Array<Node | string | null | undefined | false>} [children]
 */
export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  if (props.class !== undefined) node.className = props.class;
  if (props.id !== undefined) node.id = props.id;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.hidden === true) node.hidden = true;
  for (const [name, value] of Object.entries(props.attrs ?? {})) setAttr(node, name, value);
  for (const [type, listener] of Object.entries(props.on ?? {})) node.addEventListener(type, listener);
  append(node, children);
  return node;
}

/** Appends children, skipping empty ones; strings become text nodes. */
export function append(node, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

/** Creates an SVG element with attributes (presentation attributes, never `style`). */
export function svgEl(tag, attrs = {}, children = []) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  for (const child of children) node.append(child);
  return node;
}

/** Sets textContent only when it changed. */
export function setText(node, text) {
  const value = text === null || text === undefined ? '' : String(text);
  if (node.textContent !== value) node.textContent = value;
}

/** Sets an attribute only when it changed. null/false removes it; true sets it empty. */
export function setAttr(node, name, value) {
  if (value === null || value === undefined || value === false) {
    if (node.hasAttribute(name)) node.removeAttribute(name);
    return;
  }
  const text = value === true ? '' : String(value);
  if (node.getAttribute(name) !== text) node.setAttribute(name, text);
}

/** Shows or hides a node with the `hidden` attribute (SVG elements have no `hidden` property, so use the attribute). */
export function setHidden(node, hidden) {
  if (node.hasAttribute('hidden') !== hidden) node.toggleAttribute('hidden', hidden);
}

/** Adds or removes one class. */
export function setClass(node, name, on) {
  if (node.classList.contains(name) !== on) node.classList.toggle(name, on);
}

/** Sets a CSS custom property through the CSSOM (allowed by `style-src 'self'`). */
export function setCssVar(node, name, value) {
  if (node.style.getPropertyValue(name) !== value) node.style.setProperty(name, value);
}

/** True when a control is marked unavailable (aria-disabled), so its click must do nothing. */
export function isUnavailable(node) {
  return node.getAttribute('aria-disabled') === 'true';
}

/**
 * A button that stays focusable when unavailable: `aria-disabled` plus a visible reason (AC-49). The reason is
 * also its accessible description, through a hidden node referenced by aria-describedby.
 * @param {{ label: string, icon?: SVGElement | null, className?: string, onClick: () => void, title?: string }} options
 */
export function controlButton({ label, icon = null, className = 'btn', onClick, title }) {
  const description = el('span', { id: uid('reason'), hidden: true });
  const labelNode = el('span', { class: 'btn-label', text: label });
  const button = el('button', {
    class: className,
    attrs: { type: 'button', 'aria-describedby': description.id, title: title ?? null },
    on: {
      click: (event) => {
        if (isUnavailable(button)) {
          event.preventDefault();
          return;
        }
        onClick(event);
      },
    },
  }, [icon, labelNode, description]);
  const state = { enabled: true, reason: null, label };
  return {
    el: button,
    get state() {
      return state;
    },
    /**
     * @param {{ enabled: boolean, reason?: string | null, label?: string, pressed?: boolean | null }} next
     */
    update(next) {
      state.enabled = next.enabled;
      state.reason = next.enabled ? null : (next.reason ?? null);
      if (next.label !== undefined) {
        state.label = next.label;
        setText(labelNode, next.label);
      }
      setAttr(button, 'aria-disabled', next.enabled ? null : 'true');
      setText(description, state.reason ?? '');
      if (next.pressed !== undefined) setAttr(button, 'aria-pressed', next.pressed === null ? null : String(next.pressed));
    },
  };
}

/**
 * One visible line per control group listing why its controls are unavailable, grouped by reason:
 * "Pause, Step: Start a game first". It is aria-hidden because each button already carries its own reason.
 */
export function reasonLine() {
  const node = el('p', { class: 'reason-line', attrs: { 'aria-hidden': 'true' } });
  const tracked = [];
  return {
    el: node,
    /** @param {{ state: { enabled: boolean, reason: string | null, label: string } }} control @param {string} [name] */
    track(control, name) {
      tracked.push({ control, name });
    },
    refresh() {
      const byReason = new Map();
      for (const { control, name } of tracked) {
        const { enabled, reason, label } = control.state;
        if (enabled || reason === null) continue;
        const names = byReason.get(reason) ?? [];
        const shown = name ?? label;
        if (!names.includes(shown)) names.push(shown);
        byReason.set(reason, names);
      }
      const text = [...byReason].map(([reason, names]) => `${names.join(', ')}: ${reason}`).join(' · ');
      setText(node, text);
      setHidden(node, text === '');
    },
  };
}

/**
 * A polite status region (AC-35: one message per rejection). Panels place it right under the controls that
 * trigger it. A non-empty message is also scrolled into view inside its scrolling column ({block: 'nearest'}
 * moves nothing when it is already visible), so a sighted user always sees the reaction. Focus never moves.
 */
export function statusRegion(className = 'status-line') {
  const node = el('p', { class: className, attrs: { role: 'status', 'aria-live': 'polite' } });
  return {
    el: node,
    show(text) {
      setText(node, text ?? '');
      if (node.textContent !== '' && typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    },
    clear() {
      setText(node, '');
    },
  };
}

/** A panel: a titled section with a body. Returns the parts. */
export function panelFrame(container, { title, titleId = uid('panel-title'), extra = [] }) {
  const heading = el('h2', { class: 'panel-title-text', id: titleId, text: title });
  const titleBar = el('div', { class: 'panel-title' }, [heading, ...extra]);
  const body = el('div', { class: 'panel-body' });
  container.classList.add('panel');
  container.setAttribute('aria-labelledby', titleId);
  container.replaceChildren(titleBar, body);
  return { titleBar, heading, body };
}

/** True when the focused element takes text or choice input (keyboard shortcuts must leave it alone). */
export function isFormField(node) {
  if (node === null || node === undefined || node.nodeType !== 1) return false;
  if (node.isContentEditable) return true;
  const tag = node.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag !== 'INPUT') return false;
  const type = (node.getAttribute('type') ?? 'text').toLowerCase();
  return !['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image', 'range', 'color'].includes(type);
}
