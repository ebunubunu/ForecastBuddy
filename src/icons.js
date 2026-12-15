// Animated inline SVG weather symbols (own artwork, no external assets).

const SUN = `
  <g class="wx-sun">
    <g class="wx-rays">
      ${Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4;
        const x1 = 32 + 13 * Math.cos(a), y1 = 32 + 13 * Math.sin(a);
        const x2 = 32 + 17.5 * Math.cos(a), y2 = 32 + 17.5 * Math.sin(a);
        return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
      }).join('')}
    </g>
    <circle cx="32" cy="32" r="10.5"/>
  </g>`;

const MOON = `<path class="wx-moon" d="M42 12a19 19 0 1 0 10 30A21 21 0 0 1 42 12z"/>`;

const CLOUD = (x = 0, y = 0, s = 1, cls = 'wx-cloud') =>
  `<path class="${cls}" transform="translate(${x} ${y}) scale(${s})"
     d="M18 47h29a9.5 9.5 0 0 0 .8-18.9A14 14 0 0 0 21.5 24 11.5 11.5 0 0 0 18 47z"/>`;

const RAIN = (n = 3) =>
  `<g class="wx-rain">${Array.from({ length: n }, (_, i) =>
    `<line class="wx-drop d${i + 1}" x1="${24 + i * 9}" y1="50" x2="${21.5 + i * 9}" y2="57"/>`).join('')}</g>`;

const SNOW = `<g class="wx-snow">${[24, 33, 42].map((x, i) =>
  `<circle class="wx-flake d${i + 1}" cx="${x}" cy="54" r="2.1"/>`).join('')}</g>`;

const BOLT = `<path class="wx-bolt" d="M35 44 27 58h6l-3 8 10-15h-6.5l4-7z"/>`;

const FOG = `<g class="wx-fog"><line x1="18" y1="52" x2="46" y2="52"/><line x1="22" y1="58" x2="42" y2="58"/></g>`;

export function weatherIcon(code, isDay = true) {
  let body;
  if (code === 0) body = isDay ? SUN : MOON;
  else if (code === 1) body = (isDay ? SUN : MOON) + CLOUD(14, 16, 0.72);
  else if (code === 2) body = (isDay
      ? `<g transform="translate(-12 -13) scale(0.82)">${SUN}</g>`
      : `<g transform="translate(-10 -12) scale(0.8)">${MOON}</g>`) + CLOUD(8, 13, 0.88);
  else if (code === 3) body = CLOUD(-6, -4, 0.95, 'wx-cloud wx-cloud-back') + CLOUD(7, 7, 0.95);
  else if (code === 45 || code === 48) body = CLOUD(2, -3, 0.95) + FOG;
  else if ([51, 53, 55, 56, 57].includes(code)) body = CLOUD(2, -6, 0.95) + RAIN(2);
  else if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) body = CLOUD(2, -6, 0.95) + RAIN(3);
  else if ([71, 73, 75, 77, 85, 86].includes(code)) body = CLOUD(2, -6, 0.95) + SNOW;
  else if ([95, 96, 99].includes(code)) body = CLOUD(2, -7, 0.95, 'wx-cloud wx-cloud-dark') + BOLT;
  else body = CLOUD(2, 2, 0.95);
  return `<svg class="wx-icon" viewBox="0 0 64 64" aria-hidden="true">${body}</svg>`;
}

export const CONDITION = {
  0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast',
  45: 'Fog', 48: 'Rime fog',
  51: 'Light drizzle', 53: 'Drizzle', 55: 'Dense drizzle',
  56: 'Freezing drizzle', 57: 'Freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain',
  66: 'Freezing rain', 67: 'Freezing rain',
  71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
  80: 'Light showers', 81: 'Showers', 82: 'Violent showers',
  85: 'Snow showers', 86: 'Snow showers',
  95: 'Thunderstorm', 96: 'Thunderstorm, hail', 99: 'Thunderstorm, hail',
};

export const conditionText = (code) => CONDITION[code] ?? '—';
