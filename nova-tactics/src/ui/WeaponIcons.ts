import { WEAPON_MAP } from '../weapons/WeaponDefs';

const cache = new Map<string, string>();

/**
 * Side-view silhouette icon generated from the weapon's procedural model spec
 * (used by the buy menu, kill feed and armory).
 */
export function weaponIconSvg(id: string, color = 'currentColor'): string {
  const key = id + color;
  const c = cache.get(key);
  if (c) return c;
  const def = WEAPON_MAP.get(id);
  let body = '';
  if (!def || def.category === 'melee') {
    body = `<path d="M8 22 L58 18 L92 22 L58 26 Z" /><rect x="0" y="19" width="14" height="6" rx="2"/><rect x="12" y="16" width="3" height="12"/>`;
  } else {
    const m = def.model;
    const S = 100 / Math.max(0.35, m.bodyLen + m.barrelLen + (m.stock !== 'none' ? 0.22 : 0) + (m.muzzle === 'suppressor' ? 0.16 : 0.03));
    const L = m.bodyLen * S, H = Math.max(5, m.bodyH * S * 1.1);
    const stock = m.stock !== 'none' ? 0.22 * S : 0;
    const x0 = stock + 2;
    const y0 = 14;
    const barrel = m.barrelLen * S;
    const muz = m.muzzle === 'suppressor' ? 0.16 * S : m.muzzle === 'brake' ? 0.05 * S : 0;
    const parts: string[] = [];
    // stock
    if (m.stock === 'solid' || m.stock === 'bullpup') parts.push(`<path d="M${x0} ${y0 + 1} L${x0 - stock} ${y0 + 3} L${x0 - stock} ${y0 + H + 6} L${x0} ${y0 + H}Z"/>`);
    else if (m.stock !== 'none') parts.push(`<path d="M${x0} ${y0 + 1} L${x0 - stock} ${y0 + 2} L${x0 - stock} ${y0 + H + 5} L${x0 - stock + 3} ${y0 + H + 5} L${x0 - stock + 3} ${y0 + 5} L${x0} ${y0 + H * 0.7}Z"/>`);
    // receiver
    parts.push(`<rect x="${x0}" y="${y0}" width="${L}" height="${H}" rx="1.5"/>`);
    // barrel
    const by = y0 + H * 0.25;
    parts.push(`<rect x="${x0 + L}" y="${by}" width="${barrel}" height="${Math.max(2, m.barrelR * S * 2.2)}"/>`);
    if (muz) parts.push(`<rect x="${x0 + L + barrel}" y="${by - 1.2}" width="${muz}" height="${Math.max(3.5, m.barrelR * S * 4)}" rx="1"/>`);
    // handguard
    if (m.handguard !== 'none') parts.push(`<rect x="${x0 + L}" y="${y0 + 0.5}" width="${barrel * 0.6}" height="${H * 0.8}" rx="1"/>`);
    // grip
    const gx = x0 + (m.kind === 'pistol' ? L * 0.62 : stock > 0 ? L * 0.35 : L * 0.4);
    parts.push(`<path d="M${gx} ${y0 + H} L${gx + 6} ${y0 + H} L${gx + 3} ${y0 + H + 12} L${gx - 3} ${y0 + H + 12}Z"/>`);
    // magazine
    if (m.mag.type === 'curved' || m.mag.type === 'straight' || m.mag.type === 'box') {
      const mx = gx - 10 - (m.mag.at ?? 0.16) * 12;
      const ml = Math.min(18, m.mag.len * S);
      parts.push(m.mag.type === 'curved' ? `<path d="M${mx} ${y0 + H} L${mx + 6} ${y0 + H} L${mx + 2} ${y0 + H + ml} L${mx - 4} ${y0 + H + ml - 1}Z"/>` : `<rect x="${mx}" y="${y0 + H}" width="${m.mag.type === 'box' ? 9 : 5}" height="${ml}"/>`);
    } else if (m.mag.type === 'drum') parts.push(`<circle cx="${gx - 10}" cy="${y0 + H + 6}" r="7"/>`);
    else if (m.mag.type === 'tube') parts.push(`<rect x="${x0 + L}" y="${by + 4}" width="${barrel * 0.7}" height="3"/>`);
    // optics
    if (m.scope === 'sniper' || m.scope === 'x2') parts.push(`<rect x="${x0 + L * 0.25}" y="${y0 - 6}" width="${m.scope === 'sniper' ? 30 : 18}" height="5" rx="2"/>`);
    else if (m.scope === 'reddot' || m.scope === 'holo') parts.push(`<rect x="${x0 + L * 0.35}" y="${y0 - 4}" width="8" height="4"/>`);
    if (m.extras?.includes('carry')) parts.push(`<rect x="${x0 + L * 0.3}" y="${y0 - 4}" width="${L * 0.4}" height="2"/><rect x="${x0 + L * 0.3}" y="${y0 - 4}" width="2" height="4"/><rect x="${x0 + L * 0.7}" y="${y0 - 4}" width="2" height="4"/>`);
    if (m.extras?.includes('bipod')) parts.push(`<path d="M${x0 + L + barrel * 0.7} ${by + 3} l-4 10 h1.5 l3 -9 l3 9 h1.5 l-4 -10z"/>`);
    body = parts.join('');
  }
  const svg = `<svg viewBox="-2 0 104 44" fill="${color}" preserveAspectRatio="xMidYMid meet">${body}</svg>`;
  cache.set(key, svg);
  return svg;
}
