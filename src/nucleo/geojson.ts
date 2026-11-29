// GeoJSON das camadas da planta. Coordenadas e atributos precisam ser números de verdade:
// NaN ou infinito não existe em JSON, então aqui dá erro em vez de gravar `null` em silêncio.
import type { Geometria, Pt } from './tipos.ts';

export type Propriedades = Record<string, string | number | boolean | null>;

function conferirNumero(n: number, onde: string): void {
  if (!Number.isFinite(n)) throw new Error(`GeoJSON com número inválido (${n}) em ${onde}.`);
}

const par = (p: Pt): number[] => {
  conferirNumero(p[0], 'coordenada');
  conferirNumero(p[1], 'coordenada');
  return [p[0], p[1]];
};

function geometriaGeoJson(g: Geometria | null): unknown {
  if (g === null) return null;
  if (g.t === 'ponto') return { type: 'Point', coordinates: par(g.p) };
  if (g.t === 'linha') return { type: 'LineString', coordinates: g.pts.map(par) };
  return { type: 'Polygon', coordinates: g.aneis.map((anel) => anel.map(par)) }; // os anéis vêm fechados de quem chama
}

/** Feições em GeoJSON com o membro `crs` (31984 = SIRGAS 2000 UTM 24S; 4674 = SIRGAS 2000 em graus). */
export function gravarGeoJson(fs: { g: Geometria | null; p: Propriedades }[], epsg: 31984 | 4674 = 31984): string {
  const features = fs.map((f) => {
    for (const [k, v] of Object.entries(f.p)) if (typeof v === 'number') conferirNumero(v, `o atributo ${k}`);
    return { type: 'Feature', geometry: geometriaGeoJson(f.g), properties: f.p };
  });
  return JSON.stringify({
    type: 'FeatureCollection',
    crs: { type: 'name', properties: { name: `urn:ogc:def:crs:EPSG::${epsg}` } },
    features,
  });
}
