import * as THREE from 'three';
import { MapKit } from './MapKit';
import { stdMat, glowMat } from '../render/Materials';
import type { LightingConfig } from '../render/Renderer';

/** Small courtyard used to demonstrate the rendering features (stage 1 test area). */
export function buildShowcase(): { visual: THREE.Group; collision: THREE.BufferGeometry; lighting: LightingConfig; spawn: THREE.Vector3 } {
  const k = new MapKit();
  const floor = stdMat({ tex: 'cobble', repeat: 4, color: 0xc8c0b4, roughness: 1 });
  const concrete = stdMat({ tex: 'concrete', repeat: 4, color: 0xc9c4bc });
  const brick = stdMat({ tex: 'brick', repeat: 3 });
  const metal = stdMat({ tex: 'metalPanel', repeat: 2, color: 0x8a96a8, metalness: 0.8, roughness: 1 });
  const wood = stdMat({ tex: 'wood', repeat: 1.5 });
  const sand = stdMat({ tex: 'sandstone', repeat: 3 });
  const container = stdMat({ tex: 'corrugated', repeat: 2.5, color: 0xb2452e, metalness: 0.5, roughness: 1 });
  const scifi = stdMat({ tex: 'scifi', repeat: 4, color: 0x9aa6b8, metalness: 0.6, roughness: 1, emissive: 0x33ccff, emissiveIntensity: 2.5, useEmissiveMap: true });
  const marble = stdMat({ tex: 'marble', repeat: 2, roughness: 1 });
  const neonA = glowMat(0x22e6ff, 4);
  const neonB = glowMat(0xff3d8b, 4);

  // ground
  k.box(floor, 'concrete', 0, -0.25, 0, 60, 0.5, 60);
  // perimeter walls
  k.box(brick, 'concrete', 0, 3, -30, 60, 6, 1);
  k.box(concrete, 'concrete', 0, 3, 30, 60, 6, 1);
  k.box(sand, 'sand', -30, 3, 0, 1, 6, 60);
  k.box(scifi, 'metal', 30, 3, 0, 1, 6, 60);
  // trims
  k.box(metal, 'metal', 0, 6.1, -29.4, 60, 0.3, 0.4);
  k.box(metal, 'metal', 0, 0.15, -29.4, 60, 0.3, 0.3);
  // thin penetrable wall
  k.box(wood, 'wood', -8, 1.6, -8, 6, 3.2, 0.15);
  k.box(metal, 'metal', -8, 0.05, -8, 6.2, 0.1, 0.3);
  // crates
  for (const [x, z, s] of [[4, -6, 1.2], [5.3, -6, 1.2], [4.6, -6, 1.2], [-12, 6, 1.5], [-12, 7.6, 1.5]] as const) {
    k.box(wood, 'wood', x, s / 2, z, s, s, s);
  }
  k.box(wood, 'wood', 4.6, 1.2 + 0.6, -6, 1.2, 1.2, 1.2);
  // shipping container
  k.box(container, 'metal', 12, 1.3, 10, 6, 2.6, 2.4);
  k.box(container, 'metal', 12, 3.9, 10, 6, 2.6, 2.4, { ry: 0.1 });
  // pillars
  for (let i = 0; i < 4; i++) k.cylinder(marble, 'concrete', -16 + i * 6, 2.5, -20, 0.5, 5, 20);
  k.box(marble, 'concrete', -7, 5.25, -20, 22, 0.5, 2);
  // raised platform + ramp
  k.box(concrete, 'concrete', 18, 1, -18, 10, 2, 10);
  k.ramp(concrete, 'concrete', 18, -10.5, 5, 3, 0, 2, 3, true);
  // neon strips
  k.decoBox(neonA, 29.4, 4.5, 0, 0.1, 0.1, 50);
  k.decoBox(neonB, -29.4, 4.5, 0, 0.1, 0.1, 50);
  k.decoBox(neonA, 12, 2.65, 11.25, 6, 0.06, 0.06);
  // metal cover
  k.box(metal, 'metal', -2, 0.6, 8, 3, 1.2, 0.8);
  k.box(metal, 'metal', 6, 0.9, 16, 0.8, 1.8, 4);

  const built = k.build();
  const lighting: LightingConfig = {
    sky: {
      top: 0x2a6fd6, horizon: 0xbfd8ef, bottom: 0x8a8a8a, sunDir: new THREE.Vector3(0.6, 0.45, 0.3), sunColor: 0xffe2b8, sunSize: 1.2,
      stars: 0, clouds: 0.5, cloudColor: 0xffffff,
    },
    sunIntensity: 3.4, hemiSky: 0xa9c4ef, hemiGround: 0x5b4d3c, hemiIntensity: 0.45, envIntensity: 0.55,
    fogColor: 0xbfd8ef, fogDensity: 0.006, exposure: 0.92,
    grade: { contrast: 1.06, saturation: 1.1, bloom: 0.5, bloomThreshold: 0.85 },
  };
  return { ...built, lighting, spawn: new THREE.Vector3(0, 0.1, 18) };
}
