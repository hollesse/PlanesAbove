import type { Meta, StoryObj } from '@storybook/html-vite';
import { renderSky } from '../atoms/sky';
import { animateSkies, animateSky } from '../atoms/sky-motion';
import { h } from '../dom';
import { ALL_SKIES, SKY_TIMES, SKY_WEATHERS, skyId, type SkyTime, type SkyWeather } from '../domain/catalog';
import { SAMPLE_CLOCK, SAMPLE_FLIGHTS, SAMPLE_PLACE, SAMPLE_PLANES } from '../domain/samples';
import { renderScreenEqual } from '../templates/screen-equal';
import { crossfadeSky, playTransition } from '../transitions/player';
import { grid, TIME_IDS, WEATHER_IDS } from './helpers';

// Himmel in Bewegung (Wolken ziehen, Regen und Schnee fallen, Sterne funkeln, Blitze) und der Himmelswechsel als Überblendung.
const meta: Meta = { title: 'Atoms/Himmel in Bewegung' };
export default meta;

const moving = (time: SkyTime, weather: SkyWeather): HTMLElement => { const s = renderSky({ time, weather }); animateSky(s); return s; };

export const Bewegt: StoryObj<{ time: SkyTime; weather: SkyWeather }> = {
  name: 'Ein Himmel in Bewegung',
  args: { time: 'day', weather: 'rain' },
  argTypes: { time: { control: 'select', options: TIME_IDS }, weather: { control: 'select', options: WEATHER_IDS } },
  render: (a) => h('div', { style: 'max-width:900px;border:2px solid #1F2A33' }, moving(a.time, a.weather)),
};

export const AlleBewegt: StoryObj = {
  name: 'Alle 28 Himmel in Bewegung',
  render: () => grid(ALL_SKIES.map((k) => ({ caption: `${skyId(k)} · ${SKY_TIMES.find((t) => t.id === k.time)!.label} / ${SKY_WEATHERS.find((w) => w.id === k.weather)!.label}`, el: h('div', { style: 'border:2px solid #1F2A33' }, moving(k.time, k.weather)) })), 300),
};

interface SwitchArgs { fromTime: SkyTime; fromWeather: SkyWeather; toTime: SkyTime; toWeather: SkyWeather }
/** Wie in der App (5 s): Himmelsfarbe, Sonne, Mond und Sterne blenden über, gleiche Wolken färben sich nur um, andere ziehen rechts raus bzw. links rein, Regen hört von oben her auf bzw. setzt Tropfen für Tropfen ein; die Kopfzeile wechselt ihre Tinte mit. */
export const Himmelswechsel: StoryObj<SwitchArgs> = {
  name: 'Himmelswechsel (Überblendung)',
  args: { fromTime: 'day', fromWeather: 'light', toTime: 'day', toWeather: 'rain' },
  argTypes: { fromTime: { control: 'select', options: TIME_IDS }, fromWeather: { control: 'select', options: WEATHER_IDS }, toTime: { control: 'select', options: TIME_IDS }, toWeather: { control: 'select', options: WEATHER_IDS } },
  render: (a) => {
    const host = h('div', { style: 'max-width:900px' });
    const stageHost = h('div', {});
    const build = (): void => {
      const stage = renderScreenEqual({ aspect: '4:3', sky: { time: a.toTime, weather: a.toWeather }, place: SAMPLE_PLACE, clock: SAMPLE_CLOCK, planes: [{ plane: SAMPLE_PLANES.A, flight: SAMPLE_FLIGHTS.A }], layout: 'versetzt' });
      crossfadeSky(stage, { time: a.fromTime, weather: a.fromWeather }, { time: a.toTime, weather: a.toWeather });
      animateSkies(stage);
      stageHost.replaceChildren(stage);
      requestAnimationFrame(() => playTransition(stage));
    };
    const btn = h('button', { class: 'pa-play', text: 'Nochmal ▸', attrs: { type: 'button' } });
    btn.addEventListener('click', build);
    host.append(h('div', { class: 'pa-transition-head' }, h('span', { class: 'pa-eyebrow', text: 'Himmelswechsel · 5 s' }), btn), stageHost);
    build();
    return host;
  },
};
