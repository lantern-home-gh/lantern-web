# Open-Meteo

Open-Meteo provides the place search behind the household location (SET-1) and the weather forecast (CAL-3). Place search is called only when an admin presses Search in the setup wizard or in Settings → Household; nothing is sent while typing, and nothing at all when the location step is skipped (`docs/decisions/64-place-search.md`). The forecast is fetched by the worker only while an admin has turned on **Show the weather** in Settings → Household (`docs/decisions/187-weather.md`).

Verified on 2026-10-16 against `open-meteo.com/en/docs/geocoding-api` and `open-meteo.com/en/terms`, and on 2026-10-19 against `open-meteo.com/en/docs` (the forecast endpoint) and two recorded answers.

## Terms

- **Non-commercial use is free and needs no key.** It covers private or non-profit sites and apps with no subscriptions or advertising, personal home automation, and education. A Lantern installation is a household's own; an operator who charges for it would need Open-Meteo's commercial plan and the `apikey` parameter, which Lantern doesn't offer.
- **Fair use:** under 10,000 calls a day, 5,000 an hour, and 600 a minute per installation. One search is one call, and a household makes a handful in its lifetime. The forecast is one call every 30 minutes while weather is on: 48 a day.
- **Attribution:** CC BY 4.0. Place data is based on GeoNames. The settings screen's hint names Open-Meteo, and Settings → Integrations credits the weather data ("Weather data by Open-Meteo.com").
- Open-Meteo may block applications that misuse the service without notice. Its web server logs are kept 90 days. No terms cover caching or storing results. For place search, Lantern stores only the place the admin picked (label and coordinates), not the responses. For the forecast, it keeps the latest forecast for the household's place, which SPEC Section 9 asks for ("Cache responses").

## Geocoding endpoint

```http
GET https://geocoding-api.open-meteo.com/v1/search?name=Bristol&count=8&language=en&format=json
```

|Parameter|Required|Lantern sends|Notes|
|---|---|---|---|
|`name`|yes|what the admin typed, trimmed|Two characters match a name exactly; three or more match a prefix; one or none returns nothing. Case- and diacritic-insensitive. `, <country or region>` after a comma narrows the search, and that part must match exactly|
|`count`|no (10)|8|1 to 100|
|`language`|no (`en`)|the household's language, lower-cased two letters; `en` before setup|Translated names where Open-Meteo has them|
|`format`|no (`json`)|`json`|`protobuf` exists; not used|
|`countryCode`|no|nothing|ISO 3166-1 alpha-2 filter; not used|
|`apikey`|no|nothing|Commercial plans only, with the `customer-` host prefix|

**Response:** `{ "results": [ ... ], "generationtime_ms": 1.2 }`. With no match the `results` key is absent. Fields Open-Meteo has no value for are left out, not sent as null. Each result:

|Field|Type|Lantern reads|
|---|---|---|
|`id`|integer|yes (as a string)|
|`name`|string|yes|
|`latitude`, `longitude`|float|yes|
|`elevation`|float|no|
|`feature_code`|string|no|
|`country_code`|string (alpha-2)|yes|
|`country_id`, `country`|integer, string|`country`|
|`admin1` to `admin4`, `admin1_id` to `admin4_id`|string, integer|`admin1`|
|`timezone`|string (IANA)|yes|
|`population`|integer|no|
|`postcodes`|string array|no|

A result's label is `name, admin1, country`, with a part equal to the name left out.

**Errors:** HTTP 400 with `{ "error": true, "reason": "..." }` for a bad parameter. Lantern treats any non-2xx status, a timeout (8 s), a network failure, or an unreadable body as `UnavailableError` (502 `upstream_unavailable`), and the screen offers typing the coordinates instead.

## Forecast endpoint

```http
GET https://api.open-meteo.com/v1/forecast?latitude=51.4545&longitude=-2.5879&current=temperature_2m,apparent_temperature,weather_code,is_day&hourly=temperature_2m,precipitation_probability,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&timezone=Europe/London&timeformat=unixtime&forecast_days=7
```

|Parameter|Lantern sends|Notes|
|---|---|---|
|`latitude`, `longitude`|the household's coordinates|WGS84|
|`current`|`temperature_2m`, `apparent_temperature`, `weather_code`, `is_day`|Current conditions come from 15-minute model data; any hourly variable can be asked for|
|`hourly`|`temperature_2m`, `precipitation_probability`, `weather_code`, `is_day`|`is_day` is 1 in daylight, 0 at night|
|`daily`|`weather_code`, `temperature_2m_max`, `temperature_2m_min`, `precipitation_probability_max`, `sunrise`, `sunset`|With `daily`, `timezone` is required|
|`timezone`|the household's zone|The days are cut at midnight in it. Without `unixtime`, Open-Meteo applies the zone's offset at request time to the whole range and ignores clock changes inside it|
|`timeformat`|`unixtime`|Open-Meteo's own advice for times that are right across a clock change: every time is seconds since the epoch, converted in the household's zone|
|`forecast_days`|7|The default; 0 to 16 are allowed|
|`temperature_unit`|`fahrenheit` for imperial households, nothing for metric|`celsius` is the default. Wind and precipitation units aren't used|
|`apikey`|nothing|Commercial plans only|

**Response** (`timeformat=unixtime`): `utc_offset_seconds`, `timezone`, and, for each block, its values and units:
- **`current`:** `time` and `interval` (900 seconds) beside the requested values.
- **`hourly` and `daily`:** a `time` array and one array per variable, with `null` where a model has no value.

The recorded answers in `packages/core/src/integrations/open-meteo/fixtures/` showed the following:
- Hourly times run in consecutive hours from the household's midnight, through a clock change: 168 of them.
- Each daily `time` is that day's midnight in the zone.
- `sunrise` and `sunset` are instants.
- `current_units` is present, though the documentation doesn't list it.

**Weather codes** (WMO), as Open-Meteo documents them:

|Code|Meaning|
|---|---|
|0|Clear sky|
|1, 2, 3|Mainly clear, partly cloudy, overcast|
|45, 48|Fog, depositing rime fog|
|51, 53, 55|Drizzle: light, moderate, dense|
|56, 57|Freezing drizzle: light, dense|
|61, 63, 65|Rain: slight, moderate, heavy|
|66, 67|Freezing rain: light, heavy|
|71, 73, 75|Snowfall: slight, moderate, heavy|
|77|Snow grains|
|80, 81, 82|Rain showers: slight, moderate, violent|
|85, 86|Snow showers: slight, heavy|
|95|Thunderstorm|
|96, 99|Thunderstorm with slight or heavy hail. Only models with an explicit hail forecast (DWD ICON, UKMO) report these; the others report 95 or 97|

**Updates:** the models behind the forecast update every hour (NOAA, Météo-France, UK Met Office, MET Norway, KNMI) to every 3 to 12 hours (DWD ICON every 3, ECMWF every 6). Fetching more often than every 30 minutes gains nothing.

**Errors:** HTTP 400 with `{ "error": true, "reason": "..." }` for a bad parameter (recorded: `"Latitude must be in range of -90 to 90°. Given: 91.0."`). Lantern turns each failure into an `UnavailableError` with a code:
- no answer within 10 seconds, or a network failure: `weather_unreachable`;
- any non-2xx status: `weather_refused`;
- a body that isn't a forecast: `weather_unreadable`.

The worker keeps the last good forecast and backs off (`docs/decisions/187-weather.md`).

## Implementation

- `packages/core/src/integrations/open-meteo/geocoding.ts`: `searchPlaces(query, { fetch, language, count })`; the fetch is injectable and the tests use recorded responses, never the network.
- `GET /api/v1/places?query=` (`apps/web/src/app/api/v1/places/route.ts`): admins, or the wizard with the setup token in `x-setup-token` while no household exists. The route hands `searchPlaces` the fetch from `apps/web/src/server/geocoding.ts`, which the route's integration test replaces.
- `packages/core/src/integrations/open-meteo/forecast.ts`: `fetchForecast(place, { fetch })`, with the same injectable fetch; its tests serve the recorded answers.
- `packages/core/src/weather/weather.ts`: `refreshDueWeather`, which the worker's `refresh-weather` job runs every minute, and `getCurrentWeather` and `getWeatherForecast`, which `GET /api/v1/weather/current` and `/weather/forecast` serve from the cache.
