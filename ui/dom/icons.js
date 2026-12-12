// Original inline SVG icons (AC-45, AC-56; CREDITS.md). Drawn for this project from simple geometry, on a 24×24
// grid, in currentColor so they follow the theme. Built with createElementNS: no innerHTML, no image requests
// (the production CSP allows none from other origins). Decorative: aria-hidden, the button label carries meaning.
import { svgEl } from './dom.js';

const F = { fill: 'currentColor', stroke: 'none' };

/** name → shapes [tag, attributes]. Strokes by default; F marks a filled shape. */
const SHAPES = Object.freeze({
  logo: [ // a square spiral path: a maze in one stroke
    ['path', { d: 'M4 20V4h16v16H8V8h8v8h-4v-4' }],
  ],
  dashboard: [['rect', { x: 3.5, y: 3.5, width: 7, height: 9, rx: 1 }], ['rect', { x: 13.5, y: 3.5, width: 7, height: 5, rx: 1 }],
    ['rect', { x: 13.5, y: 11.5, width: 7, height: 9, rx: 1 }], ['rect', { x: 3.5, y: 15.5, width: 7, height: 5, rx: 1 }]],
  play: [['path', { d: 'M8 5.5v13l10.5-6.5z', ...F }]],
  pause: [['rect', { x: 6.5, y: 5, width: 4, height: 14, rx: 1, ...F }], ['rect', { x: 13.5, y: 5, width: 4, height: 14, rx: 1, ...F }]],
  step: [['path', { d: 'M6 5.5v13l9-6.5z', ...F }], ['rect', { x: 16, y: 5, width: 3, height: 14, rx: 1, ...F }]],
  stop: [['rect', { x: 6, y: 6, width: 12, height: 12, rx: 2, ...F }]],
  restart: [['path', { d: 'M19 12a7 7 0 1 1-2.05-4.95' }], ['path', { d: 'M19 4v4h-4' }]],
  settings: [ // three sliders
    ['path', { d: 'M4 7h16M4 12h16M4 17h16' }],
    ['circle', { cx: 9, cy: 7, r: 2, ...F }], ['circle', { cx: 15, cy: 12, r: 2, ...F }], ['circle', { cx: 7, cy: 17, r: 2, ...F }],
  ],
  teleport: [ // a dashed hop onto a target
    ['path', { d: 'M3 17c3-9 9-11 13-8', 'stroke-dasharray': '2 3' }],
    ['circle', { cx: 18, cy: 16, r: 3 }], ['circle', { cx: 18, cy: 16, r: 0.8, ...F }],
  ],
  freeze: [ // a six-armed crystal
    ['path', { d: 'M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9' }],
    ['path', { d: 'M10 4.5l2 2 2-2M10 19.5l2-2 2 2' }],
  ],
  manual: [ // a direction pad
    ['path', { d: 'M9.5 3.5h5v6h6v5h-6v6h-5v-6h-6v-5h6z' }],
    ['circle', { cx: 12, cy: 12, r: 1, ...F }],
  ],
  keyboard: [
    ['rect', { x: 2.5, y: 6, width: 19, height: 12, rx: 2 }],
    ['path', { d: 'M6 10h1M9.5 10h1M13 10h1M16.5 10h1M7 14h10' }],
  ],
  newMap: [['path', { d: 'M6 3h8l4 4v14H6z' }], ['path', { d: 'M12 10v7M8.5 13.5h7' }]],
  save: [['path', { d: 'M5 4h11l3 3v13H5z' }], ['path', { d: 'M8 4v5h7V4M8 20v-6h8v6' }]],
  saveAs: [['path', { d: 'M5 4h9l3 3v4M5 4v16h7' }], ['path', { d: 'M8 4v4h6V4' }], ['path', { d: 'M14 20l1-3 5-5 2 2-5 5z' }]],
  importMap: [['path', { d: 'M4 14v6h16v-6' }], ['path', { d: 'M12 3v11M7.5 9.5L12 14l4.5-4.5' }]],
  exportMap: [['path', { d: 'M4 14v6h16v-6' }], ['path', { d: 'M12 15V4M7.5 8.5L12 4l4.5 4.5' }]],
  download: [['path', { d: 'M5 20h14' }], ['path', { d: 'M12 4v11M7.5 10.5L12 15l4.5-4.5' }]],
  undo: [['path', { d: 'M9 14L4 9l5-5' }], ['path', { d: 'M4 9h10a5.5 5.5 0 0 1 0 11h-3' }]],
  inspect: [['path', { d: 'M5 3l13 8-6 1.5L9 19z' }]],
  wall: [['rect', { x: 3.5, y: 4.5, width: 17, height: 15, rx: 1 }], ['path', { d: 'M3.5 9.5h17M3.5 14.5h17M9 4.5v5M15 9.5v5M9 14.5v5' }]],
  path: [['rect', { x: 4, y: 4, width: 16, height: 16, rx: 2, 'stroke-dasharray': '3 3' }]],
  food: [['circle', { cx: 12, cy: 12, r: 3, ...F }]],
  power: [['circle', { cx: 12, cy: 12, r: 6.5 }], ['circle', { cx: 12, cy: 12, r: 3, ...F }]],
  runner: [ // a rounded diamond with a forward chevron
    ['path', { d: 'M12 3l8 9-8 9-8-9z', ...F }],
    ['path', { d: 'M10 9l3 3-3 3', stroke: '#0f1115' }],
  ],
  virus: [ // a core with eight knobbed spikes
    ['circle', { cx: 12, cy: 12, r: 5, ...F }],
    ['path', { d: 'M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1' }],
  ],
  runnerSpawn: [['path', { d: 'M12 3l6 7-6 7-6-7z', ...F }], ['path', { d: 'M5 21h14' }]],
  virusSpawn: [['circle', { cx: 12, cy: 10, r: 4, ...F }], ['path', { d: 'M12 3v2M12 15v2M5 10h2M17 10h2M5 21h14' }]],
  draw: [['path', { d: 'M4 20l1-4L16 5l3 3L8 19z' }], ['path', { d: 'M14 7l3 3' }]],
  erase: [['path', { d: 'M4 16l8-8 6 6-5 5H8z' }], ['path', { d: 'M13 19h7' }]],
  fill: [['path', { d: 'M5 11l6-6 7 7-6 6z' }], ['path', { d: 'M19 15c1 1.5 1.5 2.5 1.5 3.2a1.5 1.5 0 0 1-3 0c0-.7.5-1.7 1.5-3.2z', ...F }]],
  load: [['path', { d: 'M3 7h6l2 2h10v10H3z' }], ['path', { d: 'M12 17v-5M9.5 14.5L12 17l2.5-2.5' }]],
  duplicate: [['rect', { x: 8, y: 8, width: 12, height: 12, rx: 2 }], ['path', { d: 'M16 8V4H4v12h4' }]],
  trash: [['path', { d: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13' }]],
  docs: [['path', { d: 'M3 5h6a3 3 0 0 1 3 3v12a3 3 0 0 0-3-3H3zM21 5h-6a3 3 0 0 0-3 3v12a3 3 0 0 1 3-3h6z' }]],
  repo: [['circle', { cx: 6, cy: 6, r: 2 }], ['circle', { cx: 6, cy: 18, r: 2 }], ['circle', { cx: 18, cy: 8, r: 2 }], ['path', { d: 'M6 8v8M18 10c0 4-6 3-11 6' }]],
  warning: [['path', { d: 'M12 3l10 18H2z' }], ['path', { d: 'M12 10v5M12 18v.5' }]],
  chevron: [['path', { d: 'M9 6l6 6-6 6' }]],
});

/** The names of every icon (for tests and the credits). */
export const ICON_NAMES = Object.freeze(Object.keys(SHAPES));

/**
 * @param {keyof typeof SHAPES} name
 * @param {{ className?: string, label?: string }} [options]  a label makes the icon meaningful (role="img")
 * @returns {SVGSVGElement}
 */
export function icon(name, { className = 'icon', label } = {}) {
  const shapes = SHAPES[name] ?? SHAPES.chevron;
  const attrs = {
    class: className, viewBox: '0 0 24 24', width: 18, height: 18, fill: 'none', stroke: 'currentColor',
    'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', focusable: 'false',
  };
  if (label === undefined) attrs['aria-hidden'] = 'true';
  else {
    attrs.role = 'img';
    attrs['aria-label'] = label;
  }
  return svgEl('svg', attrs, shapes.map(([tag, shapeAttrs]) => svgEl(tag, shapeAttrs)));
}
