import * as THREE from 'three';
import { getTexture } from './Textures';

/**
 * Central material registry. Every lit material used in the world scene is
 * registered so the renderer can (re)attach cascaded-shadow shader code when
 * shadow quality changes.
 */
type ShaderHook = (shader: THREE.WebGLProgramParametersWithUniforms) => void;

const registry = new Set<THREE.Material>();
let onRegister: ((m: THREE.Material) => void) | null = null;

export function setMaterialRegisterHook(fn: ((m: THREE.Material) => void) | null) {
  onRegister = fn;
}

export function registerMaterial<T extends THREE.Material>(m: T): T {
  if (!registry.has(m)) {
    registry.add(m);
    onRegister?.(m);
  }
  return m;
}

export function unregisterMaterial(m: THREE.Material) {
  registry.delete(m);
}

export function allMaterials(): Iterable<THREE.Material> {
  return registry;
}

/** Attach an additional shader hook that survives CSM re-setup. */
export function addShaderHook(m: THREE.Material, key: string, hook: ShaderHook) {
  const hooks: Array<{ key: string; hook: ShaderHook }> = (m.userData.hooks ??= []);
  hooks.push({ key, hook });
  m.userData.cacheKey = hooks.map((h) => h.key).join('|');
  applyHooks(m, (m.userData.baseCompile as ShaderHook | undefined) ?? null);
}

/** Combine a base onBeforeCompile (e.g. from CSM) with registered hooks. */
export function applyHooks(m: THREE.Material, base: ShaderHook | null) {
  m.userData.baseCompile = base;
  m.customProgramCacheKey = () => (m.userData.cacheKey ?? '') + '|sg' + (m.userData.shadowGen ?? 0);
  const hooks: Array<{ key: string; hook: ShaderHook }> = m.userData.hooks ?? [];
  m.onBeforeCompile = (shader) => {
    base?.call(m, shader);
    for (const h of hooks) h.hook(shader);
  };
  m.needsUpdate = true;
}

export interface StdOpts {
  tex?: string;
  color?: THREE.ColorRepresentation;
  roughness?: number;
  metalness?: number;
  repeat?: number; // texture repeat in world meters per tile
  normalScale?: number;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  useEmissiveMap?: boolean;
  transparent?: boolean;
  opacity?: number;
  side?: THREE.Side;
  envMapIntensity?: number;
  name?: string;
  flatShading?: boolean;
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();

/** PBR standard material using procedural textures. UVs are expected in world meters. */
export function stdMat(o: StdOpts): THREE.MeshStandardMaterial {
  const key = JSON.stringify(o);
  const cached = matCache.get(key);
  if (cached) return cached;
  const m = new THREE.MeshStandardMaterial({
    color: o.color ?? 0xffffff,
    roughness: o.roughness ?? 1,
    metalness: o.metalness ?? 0,
    transparent: o.transparent ?? false,
    opacity: o.opacity ?? 1,
    side: o.side ?? THREE.FrontSide,
    flatShading: o.flatShading ?? false,
  });
  if (o.tex) {
    const set = getTexture(o.tex);
    const rep = 1 / (o.repeat ?? 4);
    const cloneTex = (t: THREE.Texture) => {
      const c = t.clone();
      c.repeat.set(rep, rep);
      c.needsUpdate = true;
      return c;
    };
    // share image data, separate repeat
    m.map = cloneTex(set.map);
    m.normalMap = cloneTex(set.normalMap);
    m.roughnessMap = cloneTex(set.roughnessMap);
    m.normalScale.set(o.normalScale ?? 1, o.normalScale ?? 1);
    if (o.useEmissiveMap && set.emissiveMap) m.emissiveMap = cloneTex(set.emissiveMap);
  }
  if (o.emissive !== undefined) {
    m.emissive.set(o.emissive);
    m.emissiveIntensity = o.emissiveIntensity ?? 1;
  }
  if (o.envMapIntensity !== undefined) m.envMapIntensity = o.envMapIntensity;
  m.name = o.name ?? o.tex ?? 'std';
  matCache.set(key, m);
  return registerMaterial(m);
}

/** Simple untextured material (props, characters). Not cached. */
export function plainMat(color: THREE.ColorRepresentation, roughness = 0.6, metalness = 0, extra: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  return registerMaterial(new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra }));
}

export function glowMat(color: THREE.ColorRepresentation, intensity = 3, opts: Partial<THREE.MeshBasicMaterialParameters> = {}): THREE.MeshBasicMaterial {
  const c = new THREE.Color(color).multiplyScalar(intensity);
  return new THREE.MeshBasicMaterial({ color: c, toneMapped: true, ...opts });
}

export function clearMaterialCache() {
  matCache.clear();
}
