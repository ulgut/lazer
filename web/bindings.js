const STORAGE_KEY = 'lazer.keybinds.v1';
const SENSITIVITY_KEY = 'lazer.mouseSensitivity.v1';
const DEFAULT_SENSITIVITY = 100;
const ACTIONS = [
  { id: 'forward', label: 'Move forward', bit: 1, default: 'KeyW' },
  { id: 'backward', label: 'Move backward', bit: 2, default: 'KeyS' },
  { id: 'left', label: 'Strafe left', bit: 4, default: 'KeyA' },
  { id: 'right', label: 'Strafe right', bit: 8, default: 'KeyD' },
  { id: 'jump', label: 'Jump', bit: 16, default: 'Space' },
  { id: 'shoot', label: 'Shoot', bit: 32, default: 'Mouse0' },
  { id: 'sprint', label: 'Sprint', bit: 64, default: 'Shift' },
  { id: 'scope', label: 'Scope', bit: 128, default: 'Mouse2' },
];
const defaults = () => Object.fromEntries(ACTIONS.map(({ id, default: input }) => [id, input]));
const supported = /^(?:Key[A-Z]|Digit[0-9]|Numpad[0-9]|Arrow(?:Up|Down|Left|Right)|Space|Shift|Mouse[0-2])$/;
const canonical = input => input === 'ShiftLeft' || input === 'ShiftRight' ? 'Shift' : input;
export const mouseInput = button => `Mouse${button}`;
export function inputLabel(input) {
  if (input.startsWith('Mouse')) return ['Left mouse', 'Middle mouse', 'Right mouse'][Number(input.slice(5))];
  if (input.startsWith('Numpad')) return `Numpad ${input.slice(6)}`;
  if (input.startsWith('Arrow')) return `${input.slice(5)} arrow`;
  return input.replace(/^(?:Key|Digit)/, '');
}

export function createBindings() {
  let values = defaults(), sensitivity = DEFAULT_SENSITIVITY;
  try {
    const storedSensitivity = Number(localStorage.getItem(SENSITIVITY_KEY));
    if (Number.isInteger(storedSensitivity) && storedSensitivity >= 25 && storedSensitivity <= 250 && storedSensitivity % 5 === 0) {
      sensitivity = storedSensitivity;
    }
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && ACTIONS.every(({ id }) => typeof saved[id] === 'string' && supported.test(saved[id]))
        && new Set(ACTIONS.map(({ id }) => saved[id])).size === ACTIONS.length) {
      values = Object.fromEntries(ACTIONS.map(({ id }) => [id, saved[id]]));
    }
  } catch { /* A restricted browser can still use in-memory settings. */ }
  let byInput;
  const index = () => { byInput = new Map(ACTIONS.map(({ id, bit }) => [values[id], bit])); };
  const save = () => {
    index();
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(values)); } catch { /* Storage is optional. */ }
  };
  function setSensitivity(value) {
    if (!Number.isFinite(value)) return;
    sensitivity = Math.max(25, Math.min(250, Math.round(value / 5) * 5));
    try { localStorage.setItem(SENSITIVITY_KEY, String(sensitivity)); } catch { /* Storage is optional. */ }
  }
  index();
  return {
    sensitivity: () => sensitivity,
    setSensitivity,
    label: id => inputLabel(values[id]),
    flag: input => byInput.get(canonical(input)) ?? 0,
    assign(id, physicalInput) {
      const input = canonical(physicalInput);
      if (!Object.hasOwn(values, id) || !supported.test(input)) return null;
      const conflict = ACTIONS.find(action => action.id !== id && values[action.id] === input);
      if (conflict) values[conflict.id] = values[id];
      values[id] = input;
      save();
      return { swapped: conflict?.label };
    },
    reset() { values = defaults(); save(); setSensitivity(DEFAULT_SENSITIVITY); },
  };
}

export function setupControls(bindings, onChange) {
  const byId = id => document.getElementById(id);
  const menu = byId('menu'), panel = byId('controlsPanel'), status = byId('controlsStatus');
  const rows = byId('bindingRows'), open = byId('controls');
  const slider = byId('mouseSensitivity'), sliderValue = byId('sensitivityValue');
  const buttons = new Map();
  let pending = null, blockContextMenu = false;
  function drawSensitivity() {
    slider.value = bindings.sensitivity();
    sliderValue.value = `${bindings.sensitivity()}%`;
  }
  slider.addEventListener('input', () => { bindings.setSensitivity(slider.valueAsNumber); drawSensitivity(); });
  function draw() {
    drawSensitivity();
    for (const [id, button] of buttons) {
      button.textContent = pending === id ? 'Waiting for input…' : bindings.label(id);
      button.setAttribute('aria-pressed', String(pending === id));
    }
  }
  function capture(id) {
    pending = id;
    status.textContent = id ? 'Press a key or click outside the buttons. Esc cancels.' : '';
    draw();
  }
  for (const action of ACTIONS) {
    const label = document.createElement('span'), button = document.createElement('button');
    label.textContent = action.label;
    button.type = 'button';
    button.setAttribute('aria-label', `Rebind ${action.label}`);
    button.onclick = () => capture(pending === action.id ? null : action.id);
    buttons.set(action.id, button);
    rows.append(label, button);
  }
  open.onclick = () => { menu.hidden = true; panel.hidden = false; capture(null); buttons.get('forward').focus(); };
  byId('closeControls').onclick = () => { capture(null); panel.hidden = true; menu.hidden = false; open.focus(); };
  byId('resetBindings').onclick = () => {
    bindings.reset(); capture(null); onChange(); status.textContent = 'Default controls restored.';
  };
  function assign(input) {
    const id = pending, result = bindings.assign(id, input);
    if (!result) { status.textContent = 'Choose a letter, number, arrow, Space, Shift, or mouse button.'; return; }
    capture(null); onChange();
    status.textContent = result.swapped ? `Saved. Swapped with ${result.swapped}.` : 'Saved.';
    buttons.get(id).focus();
  }
  window.addEventListener('keydown', event => {
    if (!pending || event.isComposing) return;
    if (event.key === 'Tab') { capture(null); return; }
    event.preventDefault(); event.stopImmediatePropagation();
    if (event.key === 'Escape') { capture(null); return; }
    if (!event.repeat && event.key !== '/') assign(event.code);
  }, true);
  window.addEventListener('pointerdown', event => {
    if (!pending || (event.button === 0 && event.target.closest?.('button, input, label[for="mouseSensitivity"]'))) return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (event.button === 2) {
      blockContextMenu = true;
      setTimeout(() => { blockContextMenu = false; }, 750);
    }
    assign(mouseInput(event.button));
  }, true);
  window.addEventListener('contextmenu', event => {
    if (pending || blockContextMenu) event.preventDefault();
  }, true);
  draw();
  onChange();
}
