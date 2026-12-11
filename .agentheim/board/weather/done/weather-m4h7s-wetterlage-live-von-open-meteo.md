---
id: weather-m4h7s
title: Wetterlage live von Open-Meteo - der Himmel wechselt nicht nur mit der Tageszeit, sondern auch mit dem Wetter
status: done
type: feature
context: weather
created: 2026-12-11
completed: 2026-12-11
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
- [x] Himmel in Bewegung: Wolken, Stratus und Nebel ziehen, Regen und Schnee fallen, Sterne funkeln, Gewitter blitzt (`atoms/sky-motion.ts`, `styles/sky-motion.css`, Story `Atoms/Himmel in Bewegung`). Phase aus der Uhr, damit der Voll-Render je Poll nichts springen lässt; `prefers-reduced-motion` schaltet ab.
- [x] Himmelswechsel (Wetter oder Tageszeit) blendet in 5 s über: alter Himmel und alte Kopfzeilen-Tinte blenden aus (`crossfadeSky`), unter der Übergang-Sperre; fällt er mit einem Flugzeugwechsel zusammen, läuft er in dessen Übergang mit.
- [x] Rückmeldung 2026-12-11 umgesetzt („Übergänge komisch, Regen muss von oben aufhören, Wolken springen hin und her“): Himmelswechsel Teil für Teil statt Bild über Bild (`mergeSkyChange`); Regen fällt Tropfen für Tropfen und hört von oben her auf / setzt von oben ein, bei Regen → Gewitter ohne Pause; Ursache des Springens behoben: hin- und herpendelnde Animationen bekamen beim Neu-Aufbau (alle 10 s) nur die halbe Phase, jede zweite Hälfte sprang an die gespiegelte Stelle.
- [x] Abnahme durch den Betreiber am 2026-12-11 auf dem iPad (`?himmel=rundgang`): „super, abgenommen“.

## Notes
- Attribution steht wie bei adsb.fi im README; eine Info-/About-Ansicht auf dem Display gibt es noch nicht (ADR 0006 nennt sie als Ort).
- Geprüft mit Unit-Tests, Chromium-E2E (42 grün, neu `tests/e2e/sky-change.spec.ts`) und Screenshots von Storybook und echter App. WebKit-E2E (Pflicht-Engine laut ADR 0003) lief in der Agenten-Umgebung nicht.
