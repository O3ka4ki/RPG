/**
 * radar.js - オフライン完全対応の高精細SVGレーダーチャート（Apple Dark風）
 */
import { CATEGORIES } from './default-data.js';

export function renderRadarSvg(containerEl, averages) {
  if (!containerEl) return;

  const keys = Object.keys(CATEGORIES);
  const count = keys.length;
  const size = 280;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 94;
  const levels = [25, 50, 75, 100];

  const angleFor = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / count;
  const pointAt = (i, pct) => {
    const a = angleFor(i);
    const r = (radius * pct) / 100;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  };

  // Concentric pentagons
  const gridPolygons = levels
    .map((lv) => {
      const pts = keys.map((_, i) => pointAt(i, lv).map((v) => v.toFixed(1)).join(',')).join(' ');
      return `<polygon points="${pts}" fill="none" stroke="rgba(255,255,255,0.1)" stroke-width="1"/>`;
    })
    .join('');

  // Spokes
  const spokes = keys
    .map((_, i) => {
      const [x, y] = pointAt(i, 100);
      return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.1)" stroke-width="1"/>`;
    })
    .join('');

  // Data polygon
  const dataPts = keys
    .map((k, i) => {
      const val = Math.max(4, Math.min(100, Number(averages[k] || 0)));
      return pointAt(i, val).map((v) => v.toFixed(1)).join(',');
    })
    .join(' ');

  // Dots & Labels
  const dots = keys
    .map((k, i) => {
      const val = Math.max(4, Math.min(100, Number(averages[k] || 0)));
      const [x, y] = pointAt(i, val);
      const color = CATEGORIES[k].color;
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="${color}" stroke="#000" stroke-width="1.5"/>`;
    })
    .join('');

  const labels = keys
    .map((k, i) => {
      const [x, y] = pointAt(i, 124);
      const info = CATEGORIES[k];
      const val = Math.round(averages[k] || 0);
      return `
        <text x="${x.toFixed(1)}" y="${(y - 3).toFixed(1)}" text-anchor="middle" fill="#F5F5F7" font-size="11" font-weight="700">${info.icon} ${info.shortName}</text>
        <text x="${x.toFixed(1)}" y="${(y + 11).toFixed(1)}" text-anchor="middle" fill="${info.color}" font-size="10" font-weight="700">${val}%</text>
      `;
    })
    .join('');

  containerEl.innerHTML = `
    <svg viewBox="0 0 ${size} ${size}" class="radar-svg" role="img" aria-label="5カテゴリ達成レーダーチャート">
      <defs>
        <linearGradient id="radarGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#FA114F" stop-opacity="0.45"/>
          <stop offset="50%" stop-color="#00D7FF" stop-opacity="0.35"/>
          <stop offset="100%" stop-color="#92E82A" stop-opacity="0.45"/>
        </linearGradient>
      </defs>
      ${gridPolygons}
      ${spokes}
      <polygon points="${dataPts}" fill="url(#radarGrad)" stroke="#00D7FF" stroke-width="2.2" stroke-linejoin="round"/>
      ${dots}
      ${labels}
    </svg>
  `;
}
