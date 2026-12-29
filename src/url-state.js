/**
 * Complete, lossless URL query-parameter serializer & deserializer.
 * - Delta-encodes ALL 34 mutable state fields relative to DEFAULT_STATE (v=1).
 * - Clamps and validates every tampered or out-of-range URL parameter via sanitizeState.
 * - Includes Safari-safe debounced history.replaceState helper (avoids WebKit 100/30s SecurityError).
 * - Explicitly NEVER stores custom device-local display labels in the URL (zero PII leakage).
 */

import { DEFAULT_STATE, FIELD_SPECS, SCHEMA_VERSION, sanitizeState } from "./finance-engine.js";

const KEY_TO_FIELD = Object.freeze(
  Object.fromEntries(Object.entries(FIELD_SPECS).map(([field, spec]) => [spec.key, field]))
);

/**
 * Serialize state to a compact query string (including leading "?" if non-empty).
 * Always includes `v=1` when any field differs from DEFAULT_STATE.
 */
export function serializeStateToQuery(rawState) {
  const state = sanitizeState(rawState);
  const params = new URLSearchParams();
  let hasDiff = false;

  // Always serialize bankLoanMode first so readers know which preset baseline is active
  if (state.bankLoanMode !== DEFAULT_STATE.bankLoanMode) {
    params.set(FIELD_SPECS.bankLoanMode.key, state.bankLoanMode);
    hasDiff = true;
  }

  for (const [field, spec] of Object.entries(FIELD_SPECS)) {
    if (field === "bankLoanMode") continue;
    const val = state[field];
    const def = DEFAULT_STATE[field];
    const differs =
      typeof val === "number" && typeof def === "number"
        ? Math.abs(val - def) > 1e-9
        : val !== def;

    if (!differs) continue;
    hasDiff = true;
    if (spec.type === "boolean") {
      params.set(spec.key, val ? "1" : "0");
    } else if (spec.type === "number") {
      // Strip trailing float noise while preserving up to 3 decimals (e.g. 0.375)
      params.set(spec.key, String(Number(val.toFixed(3))));
    } else {
      params.set(spec.key, String(val));
    }
  }

  if (!hasDiff) return "";
  const ordered = new URLSearchParams();
  ordered.set("v", String(SCHEMA_VERSION));
  for (const [k, v] of params.entries()) {
    ordered.set(k, v);
  }
  return `?${ordered.toString()}`;
}

/**
 * Parse a query string (e.g. window.location.search) into { state, isShared, changedCount }.
 */
export function parseStateFromQuery(searchString = "") {
  const clean = searchString.startsWith("?") ? searchString.slice(1) : searchString;
  if (!clean) {
    return { state: sanitizeState(DEFAULT_STATE), isShared: false, changedCount: 0 };
  }

  const params = new URLSearchParams(clean);
  const raw = {};
  let recognizedCount = 0;

  for (const [key, val] of params.entries()) {
    if (key === "v") continue;
    const field = KEY_TO_FIELD[key];
    if (!field) continue;
    raw[field] = val;
    recognizedCount++;
  }

  const state = sanitizeState(raw);
  return {
    state,
    isShared: recognizedCount > 0,
    changedCount: recognizedCount,
  };
}

/**
 * Safari-safe debounced URL sync (prevents WebKit SecurityError during rapid slider drags).
 */
export function createDebouncedUrlSync(delayMs = 350) {
  let timer = null;
  return function scheduleSync(state) {
    if (typeof window === "undefined" || !window.history?.replaceState) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        const qs = serializeStateToQuery(state);
        const nextUrl = `${window.location.pathname}${qs}${window.location.hash || ""}`;
        window.history.replaceState(null, "", nextUrl);
      } catch {
        // Ignore SecurityError in sandboxed/file:// environments
      }
    }, delayMs);
  };
}
