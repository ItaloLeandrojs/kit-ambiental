// As camadas da planta em GeoJSON, uma por bloco do modelo do QGIS (id da camada no modelo: kit_<bloco>).
// As geometrias vêm das mesmas funções do kit (camadas.ts e arvores.ts); nada aqui mede ou desenha de outro jeito.
import type { Aviso, Geometria, Pt } from './tipos.ts';
import type { AreaProtegida } from './areas.ts';
import { caixaDePts, type Caixa } from './caso.ts';
import { aguaDaApp, nomeDeArquivo, poligonosDaFaixa, poligonosDe } from './camadas.ts';
import { camadasArvores } from './arvores.ts';
import { gravarGeoJson, type Propriedades } from './geojson.ts';
import { ehApp } from './figuras.ts';
import { nomeDaImagem } from './planta-dxf.ts';
import { areasPorCategoria, municipioDaObra, type EntradaPlanta, type Planta } from './planta-textos.ts';
import type { Folha } from './planta-folhas.ts';
import { redeNova } from './rede.ts';
import { ROTULOS_PLANTA as R, TEXTOS_PLANTA } from '../regras/textos-planta.ts';

export interface CamadaPlanta { bloco: string; arquivo: string; texto: string; nomeLegenda: string | null }

type Feicao = { g: Geometria | null; p: Propriedades };

const MARGEM_MUNICIPIO = 0.3; // do maior lado do município, de cada lado
const MARGEM_SEM_MUNICIPIO = 20000; // metros de cada lado da rede nova

const cruza = (a: Caixa, b: Caixa): boolean => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

/** O mapinha de cima: o município da obra com 30% do maior lado de folga; sem ele no KMZ, a rede nova com 20 km. */
export function caixaMiniMapa(e: EntradaPlanta): Caixa {
  const m = municipioDaObra(e);
  if (m) {
    const folga = Math.max(m.caixa[2] - m.caixa[0], m.caixa[3] - m.caixa[1]) * MARGEM_MUNICIPIO;
    return [m.caixa[0] - folga, m.caixa[1] - folga, m.caixa[2] + folga, m.caixa[3] + folga];
  }
  const pts: Pt[] = [...redeNova(e.rede).flatMap((v) => v.pts), ...e.rede.postes.filter((p) => p.novo).map((p) => p.ponto)];
  const c = caixaDePts(pts);
  if (!c.every(Number.isFinite)) return [-MARGEM_SEM_MUNICIPIO, -MARGEM_SEM_MUNICIPIO, MARGEM_SEM_MUNICIPIO, MARGEM_SEM_MUNICIPIO];
  return [c[0] - MARGEM_SEM_MUNICIPIO, c[1] - MARGEM_SEM_MUNICIPIO, c[2] + MARGEM_SEM_MUNICIPIO, c[3] + MARGEM_SEM_MUNICIPIO];
}

/** Avisos que só as camadas sabem: o município da obra não está no KMZ. */
export function avisosCamadas(e: EntradaPlanta): Aviso[] {
  if (municipioDaObra(e)) return [];
  return [{ nivel: 'amarelo', codigo: 'PLANTA_SEM_MUNICIPIO', texto: TEXTOS_PLANTA.semMunicipioTexto, comoCorrigir: TEXTOS_PLANTA.semMunicipioComo }];
}

// ---------- geometrias de cada bloco ----------

const nome = (n: string): Propriedades => ({ nome: n });
const poligonos = (ps: Pt[][][], p: Propriedades): Feicao[] => poligonosDe(ps).map((g) => ({ g, p }));
// área da base: polígonos; a água que só tem linhas sai em linhas
const area = (a: AreaProtegida): Feicao[] => (a.poligonos.length
  ? poligonos(a.poligonos, nome(a.nome))
  : a.linhas.map((pts): Feicao => ({ g: { t: 'linha', pts }, p: nome(a.nome) })));

// a malha do IBGE: Polygon e MultiPolygon viram um polígono por parte, com a sigla; coordenadas [lon, lat] como estão
function estadosEmFeicoes(estados: unknown): Feicao[] {
  const j = estados as { features?: { properties?: { sigla?: string }; geometry?: { type: string; coordinates: unknown } | null }[] } | null;
  if (!j || !Array.isArray(j.features)) throw new Error('A malha de estados não é um GeoJSON de feições.');
  const saida: Feicao[] = [];
  for (const f of j.features) {
    const g = f.geometry;
    if (!g) continue;
    const partes = g.type === 'Polygon' ? [g.coordinates as number[][][]] : g.type === 'MultiPolygon' ? (g.coordinates as number[][][][]) : [];
    for (const aneis of partes) {
      saida.push({ g: { t: 'poligono', aneis: aneis.map((a) => a.map((c): Pt => [c[0], c[1]])) }, p: { sigla: f.properties?.sigla ?? '' } });
    }
  }
  return saida;
}

const caixaEmAnel = (c: Caixa): Pt[] => [[c[0], c[1]], [c[2], c[1]], [c[2], c[3]], [c[0], c[3]], [c[0], c[1]]];

/**
 * Todas as camadas da planta que existem no caso, com o arquivo `<BLOCO>.geojson` (as áreas, `AREA <CATEGORIA>.geojson`).
 * `nomeLegenda` é o nome do bloco na legenda da planta; `null` quando o bloco não tem item nela.
 * `estados` é a malha de `public/base/estados.json` já lida com `JSON.parse`.
 */
export function camadasDaPlanta(e: EntradaPlanta, p: Planta, estados: unknown): CamadaPlanta[] {
  const saida: CamadaPlanta[] = [];
  const legenda = new Map(p.legenda.map((i) => [i.bloco, i.nome]));
  const poe = (bloco: string, feicoes: Feicao[], epsg: 31984 | 4674 = 31984, arquivo = `${bloco}.geojson`): void => {
    saida.push({ bloco, arquivo: nomeDeArquivo(arquivo), texto: gravarGeoJson(feicoes, epsg), nomeLegenda: legenda.get(bloco) ?? null });
  };
  const poeSeTem = (bloco: string, feicoes: Feicao[]): void => { if (feicoes.length) poe(bloco, feicoes); };

  // rede nova, por tipo, e postes novos
  const vaos = redeNova(e.rede);
  for (const tipo of ['MT', 'BT', 'CONJ'] as const) {
    poeSeTem(tipo, vaos.filter((v) => v.tipo === tipo).map((v): Feicao => ({ g: { t: 'linha', pts: v.pts }, p: nome(v.id) })));
  }
  poeSeTem('POSTES', e.rede.postes.filter((x) => x.novo).map((x): Feicao => ({ g: { t: 'ponto', p: x.ponto }, p: nome(x.numero ?? x.id) })));

  // faixa, APP, água e áreas por categoria
  poeSeTem('FAIXA', e.caso.intervencoes.flatMap((iv) => poligonosDaFaixa(iv).map((g): Feicao => ({ g, p: nome(`REDE EM ${iv.area.nome}`) }))));
  const apps = e.caso.intervencoes.filter(ehApp);
  poeSeTem('APP', apps.flatMap((iv) => poligonos(iv.area.poligonos, nome(iv.area.nome))));
  const aguas: AreaProtegida[] = [];
  for (const iv of apps) {
    const agua = aguaDaApp(iv.area, e.base);
    if (agua && !aguas.includes(agua)) aguas.push(agua);
  }
  poeSeTem('AGUA', aguas.flatMap(area));
  areasPorCategoria(e).forEach((c, k) => {
    const feicoes = c.areas.flatMap((a) => ('largura' in a ? poligonos(a.poligonos, nome(a.nome)) : area(a)));
    poe(`AREA_${k + 1}`, feicoes, 31984, `AREA ${c.nome}.geojson`);
  });

  // limpeza e árvores: as mesmas camadas do kit (a limpeza já sai fechada); UC
  const arvores = camadasArvores(e.os, e.arvores, e.limpeza);
  for (const [bloco, sufixo] of [['LIMPEZA', 'LIMPEZA DE FAIXA'], ['PODA', 'PODA'], ['SUPRESSAO', 'SUPRESSAO']] as const) {
    const c = arvores.find((x) => x.nome === `${e.os} ${sufixo}`);
    if (c) poe(bloco, c.feicoes.flatMap((f) => f.geometria.map((g): Feicao => ({ g, p: nome(f.name) }))));
  }
  if (e.uc) poe('UC', [{ g: { t: 'ponto', p: e.uc.ponto }, p: nome(R.uc) }]);

  // município da obra, os que tocam o mapinha e os estados
  const m = municipioDaObra(e);
  if (m) poe('MUNICIPIO', area(m));
  const mini = caixaMiniMapa(e);
  poe('MUNICIPIOS', e.base.municipios.filter((x) => cruza(x.caixa, mini)).flatMap(area));
  poe('ESTADOS', estadosEmFeicoes(estados), 4674);

  // folhas, etiquetas e quadro
  const titulo = (f: Folha): string => {
    const t = `OS ${e.os} - PLANTA GEORREFERENCIADA`;
    if (p.folhas.length <= 1) return t;
    if (!f.continuacao) return `${t} - ${R.trecho} ${f.numero}`;
    // a continuação repete o mapa de uma folha: o n é o dela
    const origem = p.folhas.find((x) => !x.continuacao && x.caixa.every((v, i) => v === f.caixa[i])) ?? f;
    return `${t} - ${R.trecho} ${origem.numero} - CONTINUAÇÃO DO QUADRO`;
  };
  poe('FOLHAS', p.folhas.map((f): Feicao => ({
    g: { t: 'poligono', aneis: [caixaEmAnel(f.caixa)] },
    p: { folha: f.numero, titulo: titulo(f), escala: f.escala, grade: f.grade, arquivo: nomeDaImagem(e.os, f.numero).replace(/\.png$/, ''), detalhe: f.detalhe },
  })));
  poe('ETIQUETAS', p.etiquetas.map((x): Feicao => ({ g: { t: 'ponto', p: x.ponto }, p: { id: x.id, folha: x.folha, tipo: x.tipo, texto: x.linhas.join('\n') } })));
  poe('QUADRO', p.quadro.map((l): Feicao => ({ g: null, p: { folha: l.folha, ordem: l.ordem, texto: l.texto, medida: `${l.medida}\n${l.ha}` } })));
  return saida;
}
