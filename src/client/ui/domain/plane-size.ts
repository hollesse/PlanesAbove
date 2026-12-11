// Groessenfaktor je Typklasse (design-system-q7mxe, Betreiber-Entscheidung 2026-11-01, Variante "Deutlich").
// Nachjustiert 2026-11-25 (Chef, nach Test auf dem iPad: Kleinflugzeuge zu gross): helicopter 0.75->0.5, business-jet 0.65->0.5,
// light-aircraft und glider 0.5->0.35.
// Rein ueber Skalierung der fertigen Silhouette im Slot; die Typklassen-SVGs selbst bleiben unveraendert.
//
// Herleitung: Ziel ist die sichtbare Rumpflaenge relativ zur Narrowbody (`length`). Die Narrowbody fuellt NARROWBODY_FILL der
// Slotbreite (65 %, damit der Double-Decker mit 130 % ohne Beschnitt hineinpasst). Weil die SVGs unterschiedlich breit gezeichnet
// sind (`drawn`, gemessen per getBBox in einer viewBox der Breite `vbW`), ergibt sich die Breite des Silhouetten-Elements als
//   Zielbreite / (drawn / vbW)   mit   Zielbreite = NARROWBODY_FILL * length   (Anteile der Slotbreite).
// `x` ist der linke Rand der gezeichneten Flaeche, `vbX` der der viewBox; daraus folgt der Versatz, der die gezeichnete Flaeche mittig im Slot haelt.
// `cockpit` ist der Punkt (viewBox-Koordinaten) mittig ueber dem Cockpit, an dem die Nummern-Plakette haengt (Oberkante Rumpf an
// der Cockpitscheibe; beim Hubschrauber ueber dem Rotorblatt). `vbY`/`vbH` sind die senkrechte viewBox.
import type { PlaneType } from './catalog';

export const NARROWBODY_FILL = 0.65;

export interface PlaneSize { length: number; drawn: number; x: number; vbX: number; vbW: number; vbY: number; vbH: number; cockpit: readonly [number, number] }

/** Slot-Seitenverhaeltnis (Hoehe / Breite), wie aspect-ratio 1000 / 460 der pa-slot-eq-*. */
export const SLOT_RATIO = 0.46;

export const PLANE_SIZE: Record<PlaneType, PlaneSize> = {
  'double-decker': { length: 1.3, drawn: 991, x: 9, vbX: 0, vbW: 1000, vbY: -60, vbH: 460, cockpit: [900, 142] },
  'jumbo-hump': { length: 1.25, drawn: 985, x: 15, vbX: 0, vbW: 1000, vbY: -60, vbH: 460, cockpit: [880, 130] },
  widebody: { length: 1.2, drawn: 973, x: 27, vbX: 0, vbW: 1000, vbY: -60, vbH: 460, cockpit: [880, 167] },
  narrowbody: { length: 1, drawn: 938, x: 62, vbX: 0, vbW: 1000, vbY: -60, vbH: 460, cockpit: [890, 187] },
  'regional-jet': { length: 0.85, drawn: 850, x: 150, vbX: 0, vbW: 1000, vbY: -60, vbH: 460, cockpit: [800, 201] },
  turboprop: { length: 0.8, drawn: 860, x: 140, vbX: 0, vbW: 1000, vbY: -60, vbH: 460, cockpit: [820, 199] },
  helicopter: { length: 0.5, drawn: 914, x: 66, vbX: -310, vbW: 1620, vbY: -300, vbH: 740, cockpit: [820, 60] },
  'business-jet': { length: 0.5, drawn: 564, x: 304, vbX: 0, vbW: 1000, vbY: -60, vbH: 460, cockpit: [760, 209] },
  'light-aircraft': { length: 0.35, drawn: 306, x: 365, vbX: 0, vbW: 1000, vbY: -60, vbH: 460, cockpit: [650, 193] },
  glider: { length: 0.35, drawn: 350, x: 340, vbX: 0, vbW: 1000, vbY: -60, vbH: 460, cockpit: [640, 208] },
};

/** Width of the silhouette element and its left margin, both as a fraction of the slot width (drawn area centred in the slot). */
export function planeBox(type: PlaneType): { width: number; marginLeft: number } {
  const s = PLANE_SIZE[type];
  const visible = s.drawn / s.vbW;
  const width = (NARROWBODY_FILL * s.length) / visible;
  const centre = (s.x + s.drawn / 2 - s.vbX) / s.vbW;
  return { width, marginLeft: 0.5 - centre * width };
}

/** Anchor of the Nummern-Plakette: the point above the cockpit, as fractions of the slot width (x, from the left) and slot height (y, from the top). */
export function badgeAnchor(type: PlaneType): { x: number; y: number } {
  const s = PLANE_SIZE[type];
  const { width, marginLeft } = planeBox(type);
  const heightInSlot = (width * s.vbH) / s.vbW / SLOT_RATIO; // silhouette element height / slot height (element is centred vertically)
  return { x: marginLeft + ((s.cockpit[0] - s.vbX) / s.vbW) * width, y: 0.5 + heightInSlot * ((s.cockpit[1] - s.vbY) / s.vbH - 0.5) };
}
