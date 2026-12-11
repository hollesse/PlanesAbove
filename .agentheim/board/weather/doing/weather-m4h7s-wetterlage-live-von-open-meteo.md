---
id: weather-m4h7s
title: Wetterlage live von Open-Meteo - der Himmel wechselt nicht nur mit der Tageszeit, sondern auch mit dem Wetter
status: doing
type: feature
context: weather
created: 2026-12-11
completed:
depends_on: [weather-yttgx]
blocks: []
tags: [weather, sky, data-source]
related_adrs: [0001, 0006]
related_research: [free-flight-weather-tts-apis-2026-10-26]
prior_art: [weather-yttgx]
---

## Why
Die 28 Himmel (Tageszeit x Wetterlage) gibt es schon, die Tageszeit folgt dem Sonnenstand. Die Wetterlage war bisher fest (`sky.weather: clear`), der Hintergrund passte also nie zum echten Wetter.

## What
ADR 0006 umsetzen: `WeatherSource`-Port mit Open-Meteo-Adapter, reine Zuordnung WMO-Code / Bedeckungsgrad / Sicht auf eine der 7 Wetterlagen, `WeatherService` mit Polling, letztem guten Wert und Klar vor dem ersten Erfolg. `sky.weather: auto` als neuer Default, feste Wetterlage bleibt möglich.

## Acceptance criteria
- [x] `sky.weather: auto` (Default) holt die Wetterlage von Open-Meteo beim Start und alle `sky.weatherSource.pollMinutes` (Default 15).
- [x] Zuordnung tabellengetestet je WMO-Code inkl. Vorrang Gewitter > Schnee > Regen > Nebel > Wolken, gefrierender Regen = Regen, unbekannte Codes nie ein Fehler.
- [x] Ausfall: letzte Wetterlage bleibt, vor dem ersten Erfolg Klar; Fehler in `/healthz` unter `weather` sichtbar.
- [x] Feste Wetterlage fragt Open-Meteo nie; Mock-Modus ohne Netz (auto = Klar).
- [x] Contract-Test gegen echte Open-Meteo-Antwort (Fixture vom 2026-12-11).
- [x] README nennt Quelle, Zuordnung, Konfiguration und Attribution (CC BY 4.0).
- [ ] Abnahme durch den Betreiber auf dem iPad (Wetterwechsel sichtbar).

## Notes
- Attribution steht wie bei adsb.fi im README; eine Info-/About-Ansicht auf dem Display gibt es noch nicht (ADR 0006 nennt sie als Ort).
- Wetterwechsel wird wie bisher jede reine Himmel-Änderung als harter Voll-Render gezeigt, keine eigene Übergangsanimation.
