// The channel's running example — ONE fictional product every episode can reuse, so viewers
// meet the same app, people and IDs across videos (a recurring world makes abstract
// mechanisms concrete; docs/research/2026-12-22-cloudxberry-deep-audit.md §0 item 1).
// It is OURS: never the reference channel's store/persona/IDs (audit §10 guardrails) —
// check-spec.mjs rejects those names. Rename/extend the world here; write-spec.mjs
// injects UNIVERSE_PROMPT into the spec-writer prompt.

export const UNIVERSE = {
  app: 'Byteburger',
  pitch: 'a burger-delivery app: customers order from restaurants, riders deliver',
  // .test is reserved by RFC 2606 — can never be a real site
  domain: 'byteburger.test',
  api: 'api.byteburger.test',
  cast: {
    customer: 'Noor (user id 42, orders from her phone)',
    rider: 'Sam (rider_19, delivers on a bike)',
    engineer: 'Priya (on-call backend engineer)',
  },
  data: {
    restaurant: 'Bun Stack (restaurant r_7)',
    order: 'order #4096 — the next ones are #4097, #4098 …',
    payment: 'pay_8f3a',
    peak: '12,000 orders per minute on Friday nights',
    tables: 'users, restaurants, menu_items, orders, payments, riders',
  },
};

export const UNIVERSE_PROMPT = `
RUNNING EXAMPLE (the channel's recurring world — use it, never invent another product):
- ${UNIVERSE.app}: ${UNIVERSE.pitch}. Site ${UNIVERSE.domain}, API ${UNIVERSE.api}.
- People: ${Object.values(UNIVERSE.cast).join('; ')}.
- Data: ${Object.values(UNIVERSE.data).join('; ')}.
- Use it whenever the mechanism needs a concrete example: requests (POST ${UNIVERSE.api}/orders),
  rows (orders #4096), users (Noor, id 42), load (Friday-night peak), failures (Sam's phone loses signal).
  Introduce it once early ("Take ${UNIVERSE.app}, a burger-delivery app."), then just use it: in the hook
  text, panel subs, statuses ("ORDER #4096 PAID"), window lines. The MECHANISM stays the star — the app
  is the stage. Skip it only for topics where a product example would be forced.
- Never borrow another channel's example store, personas or order numbers (the validator rejects them).`;

// names from the reference channel's own world (audit §10) — a spec must never contain them
// (narrow on purpose: "Autodesk Maya" is real software, and 8812 alone is just a number)
export const BANNED_EXAMPLE_TERMS = [/\bcxb\b/i, /cxb ?cart/i, /cxbcart/i, /(?<!autodesk )\bmaya\b(?! ?3d)/i, /order ?#? ?8812\b/i];
