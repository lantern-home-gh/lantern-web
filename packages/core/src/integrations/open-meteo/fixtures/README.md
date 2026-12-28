# Open-Meteo fixtures

Recorded answers from Open-Meteo's forecast endpoint, which the weather tests serve in place of the network. Both were fetched on 2026-10-19 with the request `fetchForecast` makes (`../forecast.ts`): the current conditions, the hourly and daily variables, `timeformat=unixtime`, and 7 days.

|File|Place|Zone and units|Why|
|---|---|---|---|
|`forecast-bristol.json`|Bristol, UK (51.4545, −2.5879)|`Europe/London`, °C|The UK's clocks go back on 25 October 2026, within its week: the hours run 00:00 BST, 01:00 BST, 01:00 GMT, 02:00 GMT, one hour apart. The 168 hours end at 22:00 GMT that day, since the day has 25|
|`forecast-new-york-fahrenheit.json`|New York (40.7128, −74.006)|`America/New_York`, °F (`temperature_unit=fahrenheit`)|Imperial units|

Re-recording one changes its dates and values, so the tests that read it need their expectations updated with it.
