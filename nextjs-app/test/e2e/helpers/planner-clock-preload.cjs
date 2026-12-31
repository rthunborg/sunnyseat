'use strict';

// This preload is owned by the dedicated Playwright dev-server invocation.
// Refuse any accidental attempt to apply the fake calendar to an ordinary or
// production server or one configured with live data/weather credentials.
if (process.env.NODE_ENV !== 'development' ||
    process.env.SUNNYSEAT_E2E !== '1' ||
    process.env.SUNNYSEAT_E2E_PLANNER_CLOCK !== '1' ||
    process.env.SUNNYSEAT_SUN_ENGINE !== 'seed' ||
    process.env.SUNNYSEAT_VENUE_STORE !== 'seed' ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error('Seasonal planner clock is development E2E seed-server only');
}

const NativeDate = globalThis.Date;
const anchorMs = NativeDate.parse('2027-06-15T10:00:00.000Z');
const startedAt = process.hrtime.bigint();
const now = () => anchorMs + Number((process.hrtime.bigint() - startedAt) / 1_000_000n);

// Only the wall-clock epoch changes. Preserve explicit constructor arguments,
// call-as-function semantics, static UTC/parse, Date instances/subclasses, and
// real monotonic elapsed time (timers, performance and hrtime are untouched).
globalThis.Date = new Proxy(NativeDate, {
  apply() {
    return new NativeDate(now()).toString();
  },
  construct(target, args, newTarget) {
    return Reflect.construct(target, args.length === 0 ? [now()] : args, newTarget);
  },
  get(target, property, receiver) {
    return property === 'now' ? now : Reflect.get(target, property, receiver);
  },
});
