# date-holidays

Lantern's holiday calendars (CAL-9) come from the `date-holidays` npm package (SPEC Section 4, "Holidays"), which computes public holidays, bank holidays, and observances for about 200 countries and their regions from rules it ships with. It makes no network calls, so a holiday calendar involves no outside service (SPEC Section 9).

Checked on 2026-10-17 against the package's README and type definitions (version 3.37.0).

- **Licence:** the code is ISC; the holiday data is CC BY 3.0, which asks for credit. The Add holidays form says where the dates come from, and this page and `docs/decisions/165-holidays.md` record it.
- **Use:** `new Holidays(country, region?, { languages, types })` and `getHolidays(year)`, which answers each holiday's local `date` text (`"2032-12-24 14:00:00"` for a half day), its `start` and `end` as `Date`s in the country's zone, `name`, and `type` (`public`, `bank`, `school`, `optional`, or `observance`). `getCountries(language)` and `getStates(country, language)` name the places for the picker.
- **Quirks:**
  - an unknown region silently gives the whole country's holidays, so Lantern checks the code before saving (`unknown_region`);
  - `getStates` answers `undefined`, not an empty object, for a country without regions, despite its types;
  - names fall back to the country's own language when the household's isn't available.
- **Size:** about 11 MB unpacked, mostly rules. `packages/core/src/calendar/holidays.ts` loads it with a dynamic `import()` the first time a holiday calendar is read, so a household without one never has it in memory.
- **Updates:** governments change holidays; a newer `date-holidays` brings their changes, through the usual dependency updates.
