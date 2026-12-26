import * as THREE from 'three';
import { LiveryId, LiverySpec } from './types';
import { ProceduralTexturePack } from './textures';

export const LIVERIES: Record<LiveryId, LiverySpec> = {
  rosso: {
    id: 'rosso',
    name: 'Rosso Corsa',
    code: 'SC-01',
    primaryHex: 0xd91c2b,
    secondaryHex: 0xf8fafc,
    caliperHex: 0xfacc15,
    cssSwatch: '#d91c2b',
    accentCss: '#facc15',
  },
  gulf: {
    id: 'gulf',
    name: 'Heritage Blue',
    code: 'GF-09',
    primaryHex: 0x38bdf8,
    secondaryHex: 0xf97316,
    caliperHex: 0xf97316,
    cssSwatch: '#38bdf8',
    accentCss: '#f97316',
  },
  british: {
    id: 'british',
    name: 'Emerald GT',
    code: 'BR-07',
    primaryHex: 0x065f46,
    secondaryHex: 0xfbbf24,
    caliperHex: 0xfbbf24,
    cssSwatch: '#065f46',
    accentCss: '#fbbf24',
  },
  papaya: {
    id: 'papaya',
    name: 'Papaya Aero',
    code: 'MC-04',
    primaryHex: 0xf97316,
    secondaryHex: 0x0f172a,
    caliperHex: 0x38bdf8,
    cssSwatch: '#f97316',
    accentCss: '#38bdf8',
  },
  cobalt: {
    id: 'cobalt',
    name: 'Cobalt Velocity',
    code: 'VR-12',
    primaryHex: 0x1d4ed8,
    secondaryHex: 0x38bdf8,
    caliperHex: 0xef4444,
    cssSwatch: '#1d4ed8',
    accentCss: '#ef4444',
  },
  stealth: {
    id: 'stealth',
    name: 'Titanium Noir',
    code: 'TN-99',
    primaryHex: 0x334155,
    secondaryHex: 0xe11d48,
    caliperHex: 0xe11d48,
    cssSwatch: '#334155',
    accentCss: '#e11d48',
  },
};

export interface SharedCarMaterials {
  carbon: THREE.MeshStandardMaterial;
  matteTire: THREE.MeshStandardMaterial;
  alloyRim: THREE.MeshPhysicalMaterial;
  brakeRotor: THREE.MeshStandardMaterial;
  glassCanopy: THREE.MeshPhysicalMaterial;
  headlightEmissive: THREE.MeshStandardMaterial;
  cockpitDark: THREE.MeshStandardMaterial;
  titaniumExhaust: THREE.MeshStandardMaterial;
  contactShadow: THREE.MeshBasicMaterial;
  dispose: () => void;
}

export function createSharedCarMaterials(
  textures: ProceduralTexturePack,
  isSoftwareGl: boolean,
): SharedCarMaterials {
  const carbon = new THREE.MeshStandardMaterial({
    map: textures.carbonMap,
    color: 0x22262e,
    roughness: 0.42,
    metalness: 0.32,
  });

  const matteTire = new THREE.MeshStandardMaterial({
    color: 0x181a1f,
    roughness: 0.88,
    metalness: 0.05,
  });

  const alloyRim = new THREE.MeshPhysicalMaterial({
    color: 0xd9dee6,
    metalness: 0.94,
    roughness: 0.18,
    anisotropy: 0.75,
    clearcoat: 0.4,
  });

  const brakeRotor = new THREE.MeshStandardMaterial({
    map: textures.brakeRotorMap,
    color: 0xbac2ce,
    metalness: 0.86,
    roughness: 0.34,
  });

  // Optical canopy glass with software WebGL fallback
  const glassCanopy = new THREE.MeshPhysicalMaterial({
    color: 0x111827,
    metalness: 0.08,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transmission: isSoftwareGl ? 0 : 0.72,
    transparent: true,
    opacity: isSoftwareGl ? 0.55 : 0.92,
    ior: 1.52,
    thickness: 0.35,
    attenuationColor: new THREE.Color(0x0f172a),
    depthWrite: false,
  });

  const headlightEmissive = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xe0f2fe,
    emissiveIntensity: 2.2,
    roughness: 0.1,
    metalness: 0.1,
  });

  const cockpitDark = new THREE.MeshStandardMaterial({
    color: 0x0d1015,
    roughness: 0.9,
    metalness: 0.1,
  });

  const titaniumExhaust = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    metalness: 0.92,
    roughness: 0.24,
  });

  const contactShadow = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });

  return {
    carbon,
    matteTire,
    alloyRim,
    brakeRotor,
    glassCanopy,
    headlightEmissive,
    cockpitDark,
    titaniumExhaust,
    contactShadow,
    dispose: () => {
      carbon.dispose();
      matteTire.dispose();
      alloyRim.dispose();
      brakeRotor.dispose();
      glassCanopy.dispose();
      headlightEmissive.dispose();
      cockpitDark.dispose();
      titaniumExhaust.dispose();
      contactShadow.dispose();
    },
  };
}

export function createCarPaintMaterial(hex: number): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: hex,
    metalness: 0.68,
    roughness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.35,
  });
}
