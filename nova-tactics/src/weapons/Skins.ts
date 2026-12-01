import * as THREE from 'three';
import { canvasTexture } from '../render/Textures';
import { registerMaterial } from '../render/Materials';

export interface SkinDef {
  id: string;
  name: string;
  desc: string;
  body: string;
  body2: string;
  metal: string;
  grip: string;
  accent: string;
  accentIntensity: number;
  pattern: 'none' | 'aurora' | 'obsidian' | 'circuit' | 'tidal';
  metalness: number;
  roughness: number;
}

/** Default + three original themes, applicable to every weapon. */
export const SKINS: SkinDef[] = [
  {
    id: 'standard', name: 'Standart', desc: 'Fabrika çıkışı mat polimer ve çelik.',
    body: '#3a3f47', body2: '#2a2e35', metal: '#1c1e22', grip: '#15171a', accent: '#57d6ff', accentIntensity: 0.6, pattern: 'none', metalness: 0.2, roughness: 0.55,
  },
  {
    id: 'aurora', name: 'Kutup Işığı', desc: 'Turkuazdan mora akan dalgalı degrade, parlayan çekirdek çizgileri.',
    body: '#1aa3a0', body2: '#5b2bb5', metal: '#20242c', grip: '#1a1530', accent: '#7cfff0', accentIntensity: 2.4, pattern: 'aurora', metalness: 0.35, roughness: 0.35,
  },
  {
    id: 'obsidian', name: 'Obsidyen Taç', desc: 'Volkanik siyah gövde, el işi altın kakmalar.',
    body: '#101012', body2: '#1b1a1d', metal: '#c9a14a', grip: '#0b0b0c', accent: '#ffcc66', accentIntensity: 1.6, pattern: 'obsidian', metalness: 0.6, roughness: 0.28,
  },
  {
    id: 'tidal', name: 'Gelgit Devresi', desc: 'Derin okyanus mavisi üzerinde turuncu devre yolları.',
    body: '#0f2d4a', body2: '#163e66', metal: '#2b2f36', grip: '#0d1a29', accent: '#ff8a3d', accentIntensity: 2.0, pattern: 'circuit', metalness: 0.3, roughness: 0.42,
  },
];

const patternCache = new Map<string, THREE.Texture>();

function patternTexture(skin: SkinDef): THREE.Texture | null {
  if (skin.pattern === 'none') return null;
  const c = patternCache.get(skin.id);
  if (c) return c;
  const t = canvasTexture(256, 256, (ctx, w, h) => {
    if (skin.pattern === 'aurora') {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, skin.body);
      g.addColorStop(0.5, skin.body2);
      g.addColorStop(1, skin.body);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 0.35;
      for (let i = 0; i < 9; i++) {
        ctx.strokeStyle = i % 2 ? '#a0fff5' : '#c08bff';
        ctx.lineWidth = 3 + i;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 8) {
          const y = h * (i / 9) + Math.sin((x / w) * Math.PI * 2 + i) * 18;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } else if (skin.pattern === 'obsidian') {
      ctx.fillStyle = skin.body;
      ctx.fillRect(0, 0, w, h);
      // volcanic glass facets
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = `rgba(${40 + Math.random() * 30},${40 + Math.random() * 30},${48 + Math.random() * 30},0.5)`;
        ctx.beginPath();
        const x = Math.random() * w, y = Math.random() * h;
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.random() * 60 - 30, y + Math.random() * 60 - 30);
        ctx.lineTo(x + Math.random() * 60 - 30, y + Math.random() * 60 - 30);
        ctx.fill();
      }
      ctx.strokeStyle = '#d9b25a';
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        let x = Math.random() * w, y = Math.random() * h;
        ctx.moveTo(x, y);
        for (let k = 0; k < 6; k++) {
          x += Math.random() * 50 - 25;
          y += Math.random() * 50 - 25;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } else if (skin.pattern === 'circuit') {
      ctx.fillStyle = skin.body;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = skin.accent;
      ctx.lineWidth = 2;
      for (let i = 0; i < 28; i++) {
        let x = Math.floor(Math.random() * 16) * 16, y = Math.floor(Math.random() * 16) * 16;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let k = 0; k < 4; k++) {
          if (Math.random() < 0.5) x += (Math.random() < 0.5 ? -1 : 1) * 32;
          else y += (Math.random() < 0.5 ? -1 : 1) * 32;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.fillStyle = skin.accent;
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
    } else if (skin.pattern === 'tidal') {
      ctx.fillStyle = skin.body;
      ctx.fillRect(0, 0, w, h);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  patternCache.set(skin.id, t);
  return t;
}

export interface WeaponMaterials {
  body: THREE.MeshStandardMaterial;
  body2: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  grip: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
  lens: THREE.MeshStandardMaterial;
}

const matCache = new Map<string, WeaponMaterials>();

export function weaponMaterials(skinIndex: number, world: boolean): WeaponMaterials {
  const skin = SKINS[skinIndex] ?? SKINS[0];
  const key = skin.id + (world ? ':w' : ':v');
  const c = matCache.get(key);
  if (c) return c;
  const pat = patternTexture(skin);
  const mk = (p: THREE.MeshStandardMaterialParameters) => {
    const m = new THREE.MeshStandardMaterial(p);
    return world ? registerMaterial(m) : m;
  };
  const mats: WeaponMaterials = {
    body: mk({ color: pat ? '#ffffff' : skin.body, map: pat, roughness: skin.roughness, metalness: skin.metalness }),
    body2: mk({ color: skin.body2, roughness: skin.roughness + 0.1, metalness: skin.metalness * 0.8 }),
    metal: mk({ color: skin.metal, roughness: 0.32, metalness: 0.92 }),
    grip: mk({ color: skin.grip, roughness: 0.85, metalness: 0.05 }),
    accent: mk({ color: skin.accent, emissive: skin.accent, emissiveIntensity: skin.accentIntensity, roughness: 0.3, metalness: 0.1 }),
    lens: mk({ color: '#112233', emissive: '#ff3355', emissiveIntensity: 0.0, roughness: 0.05, metalness: 0.9 }),
  };
  matCache.set(key, mats);
  return mats;
}
