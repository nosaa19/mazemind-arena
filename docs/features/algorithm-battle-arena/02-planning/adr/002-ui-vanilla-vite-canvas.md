# ADR-002 — UI stack: vanilla JavaScript on Vite, Canvas 2D maze, no framework

> Phase 2 · Planning · owner `squad-architect`
> Status: accepted (subject to the Planning gate) · Date: 2026-11-21

## Context

The frontend review recommended vanilla JS on Vite, with Preact + signals as the hedge (`review-findings.md` §10, "Framework"; `open-questions.md`, "Still unresolved"). What the PRD requires of the UI:

- **Update discipline:** "Only text and attributes change; controls are never rebuilt, so keyboard focus is kept." Updates are combined into one per animation frame, and metric text refreshes about 4 times a second (AC-31, AC-46).
- **A fixed layout:** header, left column (Game Status, Players, Map Preview), centre maze, right column (GM Controls, Map Editing Tools), bottom Event Log (AC-45). Panels do not come and go.
- **Rendering:** animation frames only paint. The renderer reads immutable per-tick snapshots with jump flags; it tweens over min(100 ms, tick interval) and snaps on jumps. The static tile layer is cached. Cells are whole device pixels, a 31×31 map must fit at 1280×600, and pixel-ratio changes are handled (AC-48). No main-thread task may exceed 50 ms at 4× (AC-74).
- **A testable decision layer:** all UI decisions live in `ui/model`, with no DOM and Vitest-tested in Node (AC-88). No DOM-environment package is allowed (AC-64).
- **Accessibility:** a focusable maze with a grid cursor, polite live regions, `aria-disabled` with visible reasons, contrast rules (AC-71).
- **No requests to other origins;** system fonts and inline SVG icons (AC-58). There is no hosting this run, so bundle size barely matters.

## Options considered

### Option A — Vanilla JS on Vite, Canvas 2D maze, a tiny DOM helper
- **How it works:** each panel module builds its DOM **once** at mount and keeps references to the nodes it updates. A frame loop pulls `session.getView()` when it is dirty, passes it through `ui/model` to get a panel model, and patches only changed text and attributes. The maze is one `<canvas>` drawn by `ui/dom/render/maze-renderer.js`, with an offscreen canvas caching the tile layer. `ui/dom/dom.js` (about 60 lines) provides `el()`, `setText()` (writes only on change), `setAttr()` and `setDisabledReason()`.
- **Pros:** the PRD's update rules *are* this model, so focus preservation is automatic. No runtime dependencies. Contributors need only DOM knowledge. Bundle and CSP are trivial. The renderer has full control over frame timing.
- **Cons:** more imperative code. Developer discipline is needed: build once, patch later.

### Option B — Preact + `@preact/signals` on Vite
- **How it works:** JSX components; signals derived from the session view drive fine-grained updates.
- **Pros:** declarative views; signals avoid most re-rendering; a familiar idiom for many contributors.
- **Cons:** two runtime dependencies (preact 11.2.0 and @preact/signals 2.11.4 on the registry today) and JSX transform configuration. Focus preservation depends on keys and component identity, the very hazard the PRD calls out. Any re-render of a control list still recreates elements. The maze is canvas in either case, so the framework would cover only the panels. The 100,000-row Event Log needs manual windowing either way.

### Option C — Lit / Web Components
- **How it works:** custom elements with reactive properties.
- **Pros:** standards-based encapsulation.
- **Cons:** a dependency. Shadow DOM complicates global theming, focus and live regions, and adds little for a single-page dashboard.

### Rendering sub-options (maze)
- **Canvas 2D (chosen):** one element, a cached tile layer, cheap tweening, exact device-pixel control, sprite shapes drawn procedurally (original art, AC-56). Accessibility comes from a focusable canvas, a grid cursor and live regions (AC-71).
- **DOM grid** (961 elements at 31×31): native per-cell semantics, but tweening sprites over a grid of elements and whole-pixel scaling at any device pixel ratio are harder, and layout cost grows with the map.
- **SVG:** declarative, but 961+ nodes with per-frame transforms is more main-thread work than one canvas blit.

## Decision

Option A: vanilla JavaScript on Vite with a Canvas 2D maze, inline SVG icons, the system font stack, and a tiny DOM helper. There is no UI framework or state library.

**Why:** the PRD's UI rules are about **not** re-rendering. Direct node references plus a dirty-flag frame loop satisfy them with no extra concept, while a VDOM or signal layer would need care to avoid violating them. Every UI *decision* already lives in the framework-free `ui/model`, so a framework would only change how DOM nodes are patched. That small benefit is not worth two dependencies and a JSX toolchain in a public beginner-friendly repo. The tradeoff accepted: more imperative view code, kept manageable because the panel set is fixed.

The new in-house abstraction `ui/dom/dom.js` is justified by the repetition of "write the text only if it changed" and "aria-disabled + visible reason" across about 40 controls. It holds no state and does no templating.

## Consequences

**Now easier:** focus preservation, per-frame coalescing and the 4 Hz metric refresh are explicit and testable through `ui/model`. Zero runtime dependencies. CSP `style-src 'self'` holds in production because the code only sets styles through the CSSOM and classes. The renderer controls its own timing for AC-74.

**Now harder:** view code is longer and needs conventions: build in `mount()`, patch in `update(model)`, never `innerHTML` after mount, and no inline `style` attributes (the production CSP blocks them; use the CSSOM or classes).

**Locked in:** medium. Switching to a framework later rewrites `ui/dom/**` (roughly the panels and dialogs); `ui/model/**` and everything below it stay untouched.

**Revisit when:** the Student Platform run adds a code editor, accounts and multiple views, so the panel set stops being fixed; or view code grows past what contributors can follow.
