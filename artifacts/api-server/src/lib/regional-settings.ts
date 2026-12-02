import type { RegionalSettings } from "@workspace/api-zod";
import { DEFAULT_CLOCK } from "@workspace/club-regional";
import type { State } from "./operation-types";
import { assert } from "./operation-store";

/** Old snapshots get the pilot's clock without changing any stored records. */
export function regionalSettings(state: Pick<State, "regional">): RegionalSettings {
  return state.regional ?? {
    ...DEFAULT_CLOCK, address: "", city: "", provinceState: "", country: "",
    currency: "CAD", language: "en", seasonOpens: "", seasonCloses: "",
    operatingHours: Array.from({ length: 7 }, (_, day) => ({ day, closed: false, opens: "", closes: "" })),
  };
}
export const clubZone = (state: Pick<State, "regional">) => regionalSettings(state).timeZone;

export function validateRegional(input: RegionalSettings): RegionalSettings {
  assert(!/^[+-]/.test(input.timeZone), "Choose an IANA time zone, not a fixed UTC offset.");
  try { new Intl.DateTimeFormat("en", { timeZone: input.timeZone }).format(); }
  catch { assert(false, "Choose a valid IANA time zone."); }
  const currencies = (Intl as typeof Intl & { supportedValuesOf(key: string): string[] }).supportedValuesOf("currency");
  assert(currencies.includes(input.currency), "Choose a supported currency.");
  assert(input.language === "en", "English is the only supported language.");
  assert(input.operatingHours.length === 7 && new Set(input.operatingHours.map(d => d.day)).size === 7,
    "Provide operating hours for each day exactly once.");
  for (const d of input.operatingHours) {
    assert(d.closed || !!d.opens === !!d.closes, "Set both opening and closing times, or leave both blank.");
    assert(d.closed || !d.opens || d.opens !== d.closes, "Opening and closing times must differ.");
  }
  for (const date of [input.seasonOpens, input.seasonCloses]) {
    assert(!date || /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(`${date}T12:00:00Z`)) &&
      new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) === date, "Choose valid seasonal dates.");
  }
  assert(!input.seasonOpens || !input.seasonCloses || input.seasonOpens <= input.seasonCloses,
    "Season closing date must be on or after its opening date.");
  return { ...input, address: input.address.trim(), city: input.city.trim(),
    provinceState: input.provinceState.trim(), country: input.country.trim(),
    operatingHours: [...input.operatingHours].sort((a, b) => a.day - b.day) };
}
