export type Kind = 'star' | 'planet' | 'moon' | 'station' | 'neutron_star' | 'black_hole' | 'nebula' | 'galaxy' | 'wormhole';
export type Triple = [number, number, number];

/** Loose on purpose: each renderer reads the fields its kind defines in backend/catalog. */
export interface Appearance {
  [key: string]: unknown;
}

export interface SystemRecord {
  id: string;
  name: string;
  distance_ly: number;
  position_ly: Triple;
}

export interface BodyRecord {
  id: string;
  name: string;
  kind: Kind;
  system: string;
  parent: string | null;
  radius_km: number;
  position_km: Triple;
  pole: Triple;
  day_hours: number;
  appearance: Appearance;
  description: string;
  facts: Record<string, string>;
}

export interface CatalogRecord {
  epoch: string;
  systems: SystemRecord[];
  bodies: BodyRecord[];
}

export const KIND_LABEL: Record<Kind, string> = {
  star: 'Star',
  planet: 'Planet',
  moon: 'Moon',
  station: 'Station',
  neutron_star: 'Neutron star',
  black_hole: 'Black hole',
  nebula: 'Nebula',
  galaxy: 'Galaxy',
  wormhole: 'Wormhole',
};
