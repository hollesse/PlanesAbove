// Entwurf (design-system-pyheh): scene layer with two EQUAL-sized slots, so that only the silhouette carries the size
// difference between Typklassen. Own slot classes (pa-slot-eq-*), the existing pa-slot-one/-two stay untouched.
import { renderBadge } from '../atoms/badge';
import { h } from '../dom';
import { renderPaintedPlane, type PaintedPlaneProps } from '../molecules/painted-plane';
import type { PlaneSlot } from './scene-layer';
import { badgeAnchor, planeBox } from '../domain/plane-size';

/** Layout proposals: planes side by side at the same height, or the second one slightly lower (staggered). */
export type EqualLayout = 'nebeneinander' | 'versetzt';
export const EQUAL_LAYOUTS: readonly EqualLayout[] = ['nebeneinander', 'versetzt'];

/** Classes for the stage (or layer) that hosts equal slots; they define the vertical position variables. */
export const equalLayoutClass = (layout: EqualLayout): string => (layout === 'versetzt' ? 'pa-eq pa-eq-staggered' : 'pa-eq');

/** The slot is equally wide for every Typklasse; the Groessenfaktor of the class only scales the silhouette inside it (design-system-q7mxe). */
export const renderEqualPlaneSlot = (slot: PlaneSlot, plane: PaintedPlaneProps): HTMLElement => {
  const { width, marginLeft } = planeBox(plane.type);
  return h('div', { class: `pa-slot pa-slot-eq-${slot}`, data: { slot }, style: `--pa-eq-w:${(width * 100).toFixed(2)}%;--pa-eq-ml:${(marginLeft * 100).toFixed(2)}%` }, renderPaintedPlane(plane));
};

/** Badge slot; with the plane it carries its cockpit anchor (--pa-eq-bx/-by), which the staggered layout uses to sit the badge above the cockpit. */
export const renderEqualBadgeSlot = (n: 1 | 2, plane?: PaintedPlaneProps): HTMLElement => {
  const a = plane ? badgeAnchor(plane.type) : undefined;
  const style = a ? `--pa-eq-bx:${a.x.toFixed(4)};--pa-eq-by:${a.y.toFixed(4)}` : undefined;
  return h('div', { class: `pa-badge-slot pa-badge-slot-eq-${n === 1 ? 'one' : 'two'}`, data: { badge: String(n) }, style }, renderBadge({ n }));
};

/** Organism: 0, 1 or 2 planes; with two, both slots have the same width and carry a Nummern-Plakette. */
export function renderSceneLayerEqual({ planes, layout = 'nebeneinander' }: { planes: PaintedPlaneProps[]; layout?: EqualLayout }): HTMLElement {
  if (planes.length > 2) throw new Error('A scene shows at most two planes');
  const layer = h('div', { class: `pa-layer ${equalLayoutClass(layout)}`, style: 'pointer-events:none', data: { planes: String(planes.length), layout } });
  if (planes.length === 1) layer.append(renderEqualPlaneSlot('single', planes[0]));
  if (planes.length === 2) layer.append(renderEqualPlaneSlot('one', planes[0]), renderEqualBadgeSlot(1, planes[0]), renderEqualPlaneSlot('two', planes[1]), renderEqualBadgeSlot(2, planes[1]));
  return layer;
}
