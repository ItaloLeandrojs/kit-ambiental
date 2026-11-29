import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { gravarGeoJson } from '../src/nucleo/geojson.ts';
import { avisosCamadas, camadasDaPlanta, caixaMiniMapa } from '../src/nucleo/planta-camadas.ts';
import { montarCamadas } from '../src/nucleo/camadas.ts';
import { nomeDaImagem } from '../src/nucleo/planta-dxf.ts';
import { montarPlanta, type EntradaPlanta } from '../src/nucleo/planta-textos.ts';
import { type AreaConfirmada, type Caso, type Intervencao, type Trecho } from '../src/nucleo/caso.ts';
import { dadosVazios, type DadosObra, type Empresa, type Imagem, type Responsavel } from '../src/nucleo/obra.ts';
import type { AreaProtegida, BaseAreas, Orgao } from '../src/nucleo/areas.ts';
import type { Arvore } from '../src/nucleo/arvores.ts';
import type { Poste, Pt, Rede, TipoRede, Vao } from '../src/nucleo/tipos.ts';

// tudo inventado, em metros, perto de (500000, 9500000)
const X = 500000;
const Y = 9500000;
const pt = (x: number, y: number): Pt => [X + x, Y + y];
const retangulo = (x0: number, y0: number, x1: number, y1: number): Pt[] => [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1), pt(x0, y0)];
let seq = 0;
const area = (nome: string, pasta: string[], x0: number, y0: number, x1: number, y1: number): AreaProtegida =>
  ({ id: ++seq, nome, pasta, atributos: {}, poligonos: [[retangulo(x0, y0, x1, y1)]], linhas: [], caixa: [X + x0, Y + y0, X + x1, Y + y1] });
const base = (areas: AreaProtegida[] = [], municipio = 'Eusébio'): BaseAreas =>
  ({ revisao: 'teste', data: '', areas, municipios: [area(municipio, ['Municípios_CE'], -5000, -5000, 5000, 5000)] });
const vao = (id: string, pts: Pt[], tipo: TipoRede | null = 'MT'): Vao => ({ id, pts, camada: 'C', tipo, situacao: 'novo', motivo: '' });
const poste = (id: string, ponto: Pt, numero: string | null, novo = true): Poste => ({ id, ponto, numero, novo, coordEscrita: null, etiqueta: null });
const redeDe = (vaos: Vao[], postes: Poste[] = []): Rede => ({ origem: 'dxf', vaos, postes });

const comp = (p: Pt[]): number => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);
const trecho = (pts: Pt[], tipo: TipoRede = 'MT'): Trecho => ({ tipo, metros: comp(pts), pts, de: null, ate: null });
const iv = (a: AreaProtegida | AreaConfirmada, trechos: Trecho[], postesSemRede: Intervencao['postesSemRede'] = [], hectares = 0): Intervencao => ({
  area: a, orgao: null, trechos, metros: { MT: 0, BT: 0, CONJ: 0 }, postesSemRede, hectares,
});
const casoDe = (ivs: Intervencao[], proximas: Caso['proximas'] = [], municipio: string | null = null): Caso =>
  ({ municipio, litoral: false, intervencoes: ivs, proximas, avisos: [] });
const APP = (nome = 'APP DO AÇUDE EXEMPLO', x0 = 0, x1 = 400, aguaId?: number): AreaConfirmada =>
  ({ nome, tipo: 'APP', poligonos: [[retangulo(x0, -20, x1, 20)]], largura: 100, ...(aguaId === undefined ? {} : { aguaId }) });

const empresa: Empresa = { nome: 'Empresa Exemplo Ltda', cnpj: '00.000.000/0001-00', endereco: 'Rua Exemplo, 1', municipio: 'Cidade Exemplo', telefone: '(00) 0000-0000', email: 'contato@exemplo.com', logo: null };
const png: Imagem = { bytes: new Uint8Array([1, 2, 3]), tipo: 'png', largura: 40, altura: 20 };
const rt = (assinatura: Imagem | null = png): Responsavel => ({ nome: 'Fulano de Tal', registro: '000000', rnp: '0000000000', email: 'rt@exemplo.com', assinatura });

function dados(mudar: (d: DadosObra) => void = () => {}): DadosObra {
  const d = dadosVazios();
  d.interessado = { nome: 'Fulano de Tal', endereco: 'Sítio Exemplo, s/n', bairro: 'Zona rural', cep: '00000-000' };
  d.obra = { endereco: 'Estrada Exemplo', municipio: 'Eusébio', sed: 'SED Exemplo', alimentador: 'EXE01', csi: 'X0001', dataSob: '2026-11-03', zona: 'RURAL' };
  d.finalidade = { tipo: 'extensao', fases: null, texto: '' };
  d.rede = { caboMT: 'CAA 1/0 AWG', caboBT: 'multiplexado 35 mm²', postes: [] };
  d.retirada = { nenhuma: true, metros: {}, postes: 0 };
  mudar(d);
  return d;
}

function entrada(rede: Rede, caso: Caso, mais: Partial<EntradaPlanta> = {}): EntradaPlanta {
  return {
    caso, rede, uc: null, arvores: [], limpeza: [], os: '0000000001', base: base(), dados: dados(), empresa, rt: rt(),
    assinar: true, logoEnel: png, data: new Date(2026, 10, 19), ...mais,
  };
}

// o caso do rascunho aprovado: MT de 610 m, BT de 930 m (ligada à MT), APP no MT (70 m) e assentamento no BT (270 m)
const ASSENTAMENTO = area('ASSENTAMENTO EXEMPLO', ['Teste'], 700, 10, 970, 50);
const REDE_RASCUNHO = redeDe(
  [vao('a', [pt(0, 0), pt(610, 0)], 'MT'), vao('b', [pt(610, 0), pt(610, 30), pt(1510, 30)], 'BT')],
  [poste('p1', pt(0, 0), '1'), poste('p2', pt(610, 0), '2'), poste('p3', pt(1510, 30), '3')],
);
const CASO_RASCUNHO = casoDe([
  iv(APP('APP DO AÇUDE EXEMPLO', 100, 170), [trecho([pt(100, 0), pt(170, 0)], 'MT')]),
  iv(ASSENTAMENTO, [trecho([pt(700, 30), pt(970, 30)], 'BT')]),
]);
const LIMPEZA_90: Pt[][] = [[pt(300, -5), pt(309, -5), pt(309, 5), pt(300, 5)]]; // 9 x 10 = 90 m²
const UC_PT = pt(615, 20);

// ---------- o que os testes usam ----------

const ESTADOS = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { sigla: 'CE', codarea: '23' }, geometry: { type: 'Polygon', coordinates: [[[-40, -5], [-38, -5], [-38, -3], [-40, -3], [-40, -5]]] } },
    { type: 'Feature', properties: { sigla: 'PI', codarea: '22' }, geometry: { type: 'MultiPolygon', coordinates: [[[[-43, -8], [-41, -8], [-41, -6], [-43, -6], [-43, -8]]], [[[-44, -9], [-43.5, -9], [-43.5, -8.5], [-44, -9]]]] } },
  ],
};
interface GeoLido { type: string; crs: { properties: { name: string } }; features: { type: string; geometry: { type: string; coordinates: unknown } | null; properties: Record<string, unknown> }[] }
const lerGeo = (t: string): GeoLido => JSON.parse(t) as GeoLido;
const orgao = (categoria: string): Orgao => ({ categoria, esfera: 'municipal', licencia: 'X', gestor: 'Y' });
const ivComOrgao = (a: AreaProtegida, categoria: string, trechos: Trecho[] = []): Intervencao => ({ ...iv(a, trechos), orgao: orgao(categoria) });

function casoBasico(): EntradaPlanta {
  const agua = area('Açude Exemplo', ['Hidrografia'], 100, -20, 170, 20);
  const b = base([agua]);
  const rede = redeDe([vao('a', [pt(0, 0), pt(400, 0)], 'MT')], [poste('p1', pt(0, 0), '1'), poste('p2', pt(400, 0), '2')]);
  const caso = casoDe([iv(APP('APP DO AÇUDE EXEMPLO', 100, 170, agua.id), [trecho([pt(100, 0), pt(170, 0)])])]);
  return entrada(rede, caso, { base: b });
}
const camadasDe = (e: EntradaPlanta) => camadasDaPlanta(e, montarPlanta(e), ESTADOS);

describe('gravarGeoJson', () => {
  it('polígono com furo e texto com aspas, acento e quebra de linha voltam iguais pelo JSON.parse', () => {
    const texto = 'Poste "P1" - açude\nsegunda linha';
    const aneis: Pt[][] = [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[2, 2], [2, 4], [4, 4], [4, 2], [2, 2]]];
    const g = lerGeo(gravarGeoJson([{ g: { t: 'poligono', aneis }, p: { texto, n: 1.5, ok: true, nada: null } }]));
    expect(g.type).toBe('FeatureCollection');
    expect(g.crs.properties.name).toBe('urn:ogc:def:crs:EPSG::31984');
    expect(g.features[0].geometry).toEqual({ type: 'Polygon', coordinates: aneis });
    expect(g.features[0].properties).toEqual({ texto, n: 1.5, ok: true, nada: null });
  });

  it('feição sem geometria sai com geometry: null; ponto e linha têm o tipo certo; epsg 4674', () => {
    const g = lerGeo(gravarGeoJson([
      { g: null, p: { a: 1 } }, { g: { t: 'ponto', p: [1, 2] }, p: {} }, { g: { t: 'linha', pts: [[0, 0], [1, 1]] }, p: {} },
    ], 4674));
    expect(g.crs.properties.name).toBe('urn:ogc:def:crs:EPSG::4674');
    expect(g.features.map((f) => f.geometry?.type ?? null)).toEqual([null, 'Point', 'LineString']);
    expect(g.features[0].geometry).toBeNull();
  });

  it('NaN ou infinito, nas coordenadas ou nos atributos, lança erro', () => {
    expect(() => gravarGeoJson([{ g: { t: 'ponto', p: [NaN, 1] }, p: {} }])).toThrow();
    expect(() => gravarGeoJson([{ g: { t: 'linha', pts: [[0, 0], [Infinity, 1]] }, p: {} }])).toThrow();
    expect(() => gravarGeoJson([{ g: null, p: { n: NaN } }])).toThrow();
    expect(() => gravarGeoJson([{ g: null, p: { n: -Infinity } }])).toThrow();
  });
});

describe('malha de estados', () => {
  it('public/base/estados.json: só os 6 estados, com sigla, em EPSG:4674 e abaixo de 150 KB', () => {
    const bruto = readFileSync('public/base/estados.json');
    expect(bruto.length).toBeLessThan(150 * 1024);
    const j = JSON.parse(bruto.toString('utf8')) as { crs: { properties: { name: string } }; features: { properties: { sigla: string } }[] };
    expect(j.crs.properties.name).toBe('urn:ogc:def:crs:EPSG::4674');
    expect(j.features.map((f) => f.properties.sigla).sort()).toEqual(['CE', 'MA', 'PB', 'PE', 'PI', 'RN']);
  });
});

describe('camadasDaPlanta: quais camadas saem', () => {
  it('caso com MT, APP e água: MT, FAIXA, APP, AGUA, e não BT; sempre os fixos', () => {
    const cs = camadasDe(casoBasico());
    const blocos = cs.map((c) => c.bloco);
    expect(blocos).toEqual(['MT', 'POSTES', 'FAIXA', 'APP', 'AGUA', 'MUNICIPIO', 'MUNICIPIOS', 'ESTADOS', 'FOLHAS', 'ETIQUETAS', 'QUADRO']);
    expect(blocos).not.toContain('BT');
    expect(cs.find((c) => c.bloco === 'MT')!.arquivo).toBe('MT.geojson');
    expect(cs.find((c) => c.bloco === 'ETIQUETAS')!.arquivo).toBe('ETIQUETAS.geojson');
  });

  it('nomeLegenda vem da legenda; sem item na legenda é null', () => {
    const e = casoBasico();
    const cs = camadasDe(e);
    const leg = Object.fromEntries(montarPlanta(e).legenda.map((i) => [i.bloco, i.nome]));
    expect(cs.find((c) => c.bloco === 'MT')!.nomeLegenda).toBe(leg.MT);
    expect(cs.find((c) => c.bloco === 'APP')!.nomeLegenda).toBe('ÁREA DE PRESERVAÇÃO PERMANENTE (APP)');
    expect(cs.find((c) => c.bloco === 'POSTES')!.nomeLegenda).toBeNull(); // com vão novo o poste não entra na legenda
    expect(cs.find((c) => c.bloco === 'QUADRO')!.nomeLegenda).toBeNull();
    expect(cs.find((c) => c.bloco === 'MUNICIPIO')!.nomeLegenda).toBe('MUNICÍPIO DE EUSÉBIO');
  });

  it('a faixa do GeoJSON tem os mesmos vértices da camada REDE EM ... - POLÍGONO de montarCamadas', () => {
    const e = casoBasico();
    const kit = montarCamadas(e.os, e.caso, e.rede, [], e.base).find((c) => c.nome.includes('POLÍGONO'))!;
    const esperado = kit.feicoes.flatMap((f) => f.geometria.map((g) => (g.t === 'poligono' ? g.aneis : null)));
    const faixa = camadasDe(e).find((c) => c.bloco === 'FAIXA')!;
    const obtido = lerGeo(faixa.texto).features.map((f) => f.geometry!.coordinates);
    expect(esperado.length).toBeGreaterThan(0);
    expect(obtido).toEqual(esperado);
  });

  it('a água da APP sai com o nome da base', () => {
    const agua = lerGeo(camadasDe(casoBasico()).find((c) => c.bloco === 'AGUA')!.texto);
    expect(agua.features[0].properties.nome).toBe('Açude Exemplo');
  });

  it('LIMPEZA, PODA, SUPRESSAO e UC saem quando existem', () => {
    const arv = (intervencao: 'poda' | 'supressao', ponto: Pt | null): Arvore => ({ intervencao, ponto, especie: 'Exemplo' } as unknown as Arvore);
    const e = { ...casoBasico(), limpeza: LIMPEZA_90, arvores: [arv('poda', pt(50, 5)), arv('supressao', pt(60, 5)), arv('poda', null)], uc: { ponto: UC_PT, dentro: [], emApp: false } };
    const cs = camadasDe(e);
    const por = (b: string) => lerGeo(cs.find((c) => c.bloco === b)!.texto);
    expect(por('LIMPEZA').features).toHaveLength(1);
    expect(por('LIMPEZA').features[0].geometry).toEqual({ type: 'Polygon', coordinates: [[...LIMPEZA_90[0], LIMPEZA_90[0][0]]] });
    expect(por('PODA').features).toHaveLength(1); // a árvore sem ponto não sai
    expect(por('SUPRESSAO').features).toHaveLength(1);
    expect(por('UC').features[0].geometry).toEqual({ type: 'Point', coordinates: UC_PT });
  });
});

describe('camadasDaPlanta: áreas por categoria', () => {
  it('categoria com / no nome não vira pasta', () => {
    const a = area('PARQUE EXEMPLO', ['Teste'], 10, -10, 50, 10);
    const e = entrada(redeDe([vao('a', [pt(0, 0), pt(100, 0)])]), casoDe([ivComOrgao(a, 'UC/APA', [trecho([pt(10, 0), pt(50, 0)])])]));
    const c = camadasDe(e).find((x) => x.bloco === 'AREA_1')!;
    expect(c.arquivo).toBe('AREA UC APA.geojson');
    expect(c.arquivo).not.toContain('/');
    expect(c.nomeLegenda).toBe('UC/APA');
  });

  it('duas áreas da mesma categoria vão para o mesmo arquivo; outra categoria vai para outro', () => {
    const a1 = area('ÁREA UM', ['Teste'], 10, -10, 50, 10);
    const a2 = area('ÁREA DOIS', ['Teste'], 60, -10, 90, 10);
    const a3 = area('ÁREA TRÊS', ['Teste'], 100, -10, 130, 10);
    const ivs = [
      ivComOrgao(a1, 'APA', [trecho([pt(10, 0), pt(50, 0)])]), ivComOrgao(a2, 'APA', [trecho([pt(60, 0), pt(90, 0)])]),
      ivComOrgao(a3, 'RESERVA', [trecho([pt(100, 0), pt(130, 0)])]),
    ];
    const cs = camadasDe(entrada(redeDe([vao('a', [pt(0, 0), pt(200, 0)])]), casoDe(ivs))).filter((c) => c.bloco.startsWith('AREA_'));
    expect(cs.map((c) => [c.bloco, c.arquivo])).toEqual([['AREA_1', 'AREA APA.geojson'], ['AREA_2', 'AREA RESERVA.geojson']]);
    expect(lerGeo(cs[0].texto).features.map((f) => f.properties.nome)).toEqual(['ÁREA UM', 'ÁREA DOIS']);
  });
});

describe('camadasDaPlanta: município e mapinha', () => {
  it('MUNICIPIOS só traz os que tocam o mapinha de cima (município da obra mais 30% de cada lado)', () => {
    const b = base();
    // o da obra vai de -5000 a 5000 (10 km): o mapinha vai de -8000 a 8000
    b.municipios.push(
      area('Vizinho Perto', ['Municípios_CE'], 7000, -1000, 12000, 1000),
      area('Vizinho Longe', ['Municípios_CE'], 9000, -1000, 14000, 1000),
      area('Muito Longe', ['Municípios_CE'], 80000, 0, 90000, 10000),
    );
    const e = entrada(redeDe([vao('a', [pt(0, 0), pt(100, 0)])]), casoDe([]), { base: b });
    expect(caixaMiniMapa(e)).toEqual([X - 8000, Y - 8000, X + 8000, Y + 8000]);
    const nomes = lerGeo(camadasDe(e).find((c) => c.bloco === 'MUNICIPIOS')!.texto).features.map((f) => f.properties.nome);
    expect([...new Set(nomes)].sort()).toEqual(['Eusébio', 'Vizinho Perto']);
  });

  it('município da obra fora do KMZ: sem a camada MUNICIPIO, aviso amarelo, mapinha pela rede mais 20 km', () => {
    const e = entrada(redeDe([vao('a', [pt(0, 0), pt(100, 50)])], [poste('p1', pt(0, 0), '1')]), casoDe([]), { dados: dados((d) => { d.obra.municipio = 'Lugar Que Não Existe'; }) });
    expect(camadasDe(e).map((c) => c.bloco)).not.toContain('MUNICIPIO');
    expect(avisosCamadas(e).map((a) => [a.nivel, a.codigo])).toEqual([['amarelo', 'PLANTA_SEM_MUNICIPIO']]);
    expect(caixaMiniMapa(e)).toEqual([X - 20000, Y - 20000, X + 100 + 20000, Y + 50 + 20000]);
    expect(avisosCamadas(casoBasico())).toEqual([]);
  });

  it('o município da obra acha o do KMZ sem acento nem maiúsculas', () => {
    const e = entrada(redeDe([vao('a', [pt(0, 0), pt(100, 0)])]), casoDe([]), { dados: dados((d) => { d.obra.municipio = ' EUSEBIO '; }) });
    expect(camadasDe(e).map((c) => c.bloco)).toContain('MUNICIPIO');
  });
});

describe('camadasDaPlanta: folhas, etiquetas, quadro e estados', () => {
  it('FOLHAS: uma folha só tem título sem TRECHO; arquivo é o nome da imagem sem .png', () => {
    const e = casoBasico();
    const p = montarPlanta(e);
    const f = lerGeo(camadasDe(e).find((c) => c.bloco === 'FOLHAS')!.texto).features;
    expect(f).toHaveLength(1);
    expect(f[0].properties).toEqual({
      folha: 1, titulo: 'OS 0000000001 - PLANTA GEORREFERENCIADA', escala: p.folhas[0].escala,
      grade: p.folhas[0].grade, arquivo: nomeDaImagem('0000000001', 1).replace(/\.png$/, ''), detalhe: false,
    });
    const c = p.folhas[0].caixa;
    expect((f[0].geometry as { coordinates: number[][][] }).coordinates[0]).toEqual([[c[0], c[1]], [c[2], c[1]], [c[2], c[3]], [c[0], c[3]], [c[0], c[1]]]);
  });

  it('FOLHAS com detalhe: TRECHO n em todas', () => {
    const rede = redeDe([vao('a', [pt(0, 0), pt(5000, 0)])]);
    const e = entrada(rede, casoDe([iv(APP('APP DO AÇUDE EXEMPLO', 2000, 2070), [trecho([pt(2000, 0), pt(2070, 0)])])]));
    const f = lerGeo(camadasDe(e).find((c) => c.bloco === 'FOLHAS')!.texto).features.map((x) => [x.properties.folha, x.properties.titulo, x.properties.detalhe]);
    expect(f).toEqual([
      [1, 'OS 0000000001 - PLANTA GEORREFERENCIADA - TRECHO 1', false],
      [2, 'OS 0000000001 - PLANTA GEORREFERENCIADA - TRECHO 2', true],
    ]);
  });

  it('FOLHAS com continuação do quadro: título com CONTINUAÇÃO DO QUADRO e o n da folha repetida', () => {
    const n = 30;
    const rede = redeDe([vao('a', [pt(0, 0), pt(n * 13, 0)])]);
    const ivs = Array.from({ length: n }, (_, k) => iv(area(`AREA ${String(k + 1).padStart(2, '0')}`, ['Teste'], k * 13, 0, k * 13 + 10, 0.001), [trecho([pt(k * 13, 0), pt(k * 13 + 10, 0)])]));
    const e = entrada(rede, casoDe(ivs));
    const p = montarPlanta(e);
    const f = lerGeo(camadasDaPlanta(e, p, ESTADOS).find((c) => c.bloco === 'FOLHAS')!.texto).features;
    const cont = f.filter((_, i) => p.folhas[i].continuacao);
    expect(cont.length).toBeGreaterThanOrEqual(2);
    p.folhas.forEach((fo, i) => {
      if (!fo.continuacao) return;
      // o n é o da folha de que ela repete o mapa (a mesma caixa), não o dela
      const origem = p.folhas.find((x) => !x.continuacao && x.caixa.every((v, k) => v === fo.caixa[k]))!;
      expect(origem.numero).toBeLessThan(fo.numero);
      expect(f[i].properties.titulo).toBe(`OS 0000000001 - PLANTA GEORREFERENCIADA - TRECHO ${origem.numero} - CONTINUAÇÃO DO QUADRO`);
    });
    expect(cont[0].properties.arquivo).toBe(nomeDaImagem('0000000001', cont[0].properties.folha as number).replace(/\.png$/, ''));
  });

  it('ETIQUETAS e QUADRO: linhas unidas por quebra de linha; QUADRO sem geometria', () => {
    const e = entrada(REDE_RASCUNHO, CASO_RASCUNHO);
    const p = montarPlanta(e);
    const cs = camadasDaPlanta(e, p, ESTADOS);
    const et = lerGeo(cs.find((c) => c.bloco === 'ETIQUETAS')!.texto).features;
    expect(et).toHaveLength(p.etiquetas.length);
    expect(et[0].properties).toEqual({ id: p.etiquetas[0].id, folha: p.etiquetas[0].folha, tipo: p.etiquetas[0].tipo, texto: p.etiquetas[0].linhas.join('\n') });
    expect(et[0].geometry).toEqual({ type: 'Point', coordinates: p.etiquetas[0].ponto });
    const q = lerGeo(cs.find((c) => c.bloco === 'QUADRO')!.texto).features;
    expect(q).toHaveLength(p.quadro.length);
    expect(q.every((x) => x.geometry === null)).toBe(true);
    const linha = q.find((x) => String(x.properties.texto).includes('APP DO AÇUDE EXEMPLO'))!;
    expect(linha.properties.medida).toBe('70 m\n(0,0420 ha)');
    expect(Object.keys(linha.properties)).toEqual(['folha', 'ordem', 'texto', 'medida']);
  });

  it('ESTADOS: em 4674, um polígono por parte, com a sigla', () => {
    const c = camadasDe(casoBasico()).find((x) => x.bloco === 'ESTADOS')!;
    const g = lerGeo(c.texto);
    expect(g.crs.properties.name).toBe('urn:ogc:def:crs:EPSG::4674');
    expect(g.features.map((f) => f.properties.sigla)).toEqual(['CE', 'PI', 'PI']);
    expect(g.features.every((f) => f.geometry?.type === 'Polygon')).toBe(true);
    expect(c.arquivo).toBe('ESTADOS.geojson');
  });

  it('todas as camadas, menos ESTADOS, saem em 31984', () => {
    for (const c of camadasDe(casoBasico())) {
      expect(lerGeo(c.texto).crs.properties.name).toBe(c.bloco === 'ESTADOS' ? 'urn:ogc:def:crs:EPSG::4674' : 'urn:ogc:def:crs:EPSG::31984');
    }
  });
});
