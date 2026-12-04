import { describe, expect, it } from 'vitest';
import type { Malha } from '../src/nucleo/faixa.ts';
import { gravarShp, lerShp } from '../src/nucleo/shp.ts';
import { caboDaOcupacao, emailConsulta, kmlOcupacao, shpOcupacao } from '../src/nucleo/sop-kml.ts';
import { ocupacoesSop, postesNaFaixa } from '../src/nucleo/sop.ts';
import type { Rede } from '../src/nucleo/tipos.ts';

// tudo inventado: rodovia reta de leste a oeste (UTM 24S), km 10 a 12
const X0 = 400000, Y0 = 9100000;
const malha: Malha = {
  tipo: 'SOP', nome: 'SOP.kml',
  linhas: [
    { nome: 'CE-999', pts: [[X0, Y0], [X0 + 2000, Y0]], trecho: { kmIni: 10, kmFim: 12, situacao: 'SIMPLES', pavimento: 'PAV' } },
    { nome: 'CE-999', pts: [[X0 + 2000, Y0], [X0 + 3000, Y0]], trecho: { kmIni: 12, kmFim: 13, situacao: 'SIMPLES', pavimento: 'PAV' } },
  ],
};
const rede: Rede = {
  origem: 'dxf',
  vaos: [{ id: 'v1', pts: [[X0 + 263, Y0 + 8], [X0 + 324, Y0 + 8]], camada: 'BT', tipo: 'BT', situacao: 'novo', motivo: '' }],
  postes: [
    { id: 'p1', ponto: [X0 + 263, Y0 + 8], numero: 'P1', novo: true, coordEscrita: null, etiqueta: null },
    { id: 'p2', ponto: [X0 + 324, Y0 + 8], numero: 'P2', novo: false, coordEscrita: null, etiqueta: null },
  ],
};
const [o] = ocupacoesSop(rede, malha);
const { postes } = postesNaFaixa(rede, o, 7);

describe('KML da ocupação', () => {
  const kml = kmlOcupacao('0000000999', o, postes);
  it('tem 2 pastas, um pino por poste e os limites em magenta', () => {
    expect(kml.match(/<Folder>/g)).toHaveLength(2);
    expect(kml.match(/<name>[^<]*\(0[^<]*<\/name>/g)).toHaveLength(2);
    expect(kml.match(/ffff00ff/g)).toHaveLength(2);
    expect(kml).toContain('PARALELISMO 01 | CE-999 | KM 10.263 AO KM 10.324');
    expect(kml).toContain('REDE BT | 61 m');
    expect(kml).toContain('LIMITE DA FAIXA DE DOMÍNIO (20 m)');
    expect(kml).toContain('Distância ao bordo da pista: 4,50 m.');
  });
  it('distância não informada não vira número', () => {
    const sem = kmlOcupacao('1', o, postesNaFaixa(rede, o, null).postes);
    expect(sem).toContain('não informada');
  });
});

describe('SHP da ocupação', () => {
  it('uma linha com os vãos, nome <OS>_REDE', () => {
    const c = shpOcupacao('0000000999', o, postes, '');
    expect(c.nome).toBe('0000000999_REDE');
    const g = gravarShp(c);
    const lido = lerShp(g.shp, g.dbf, g.cpg);
    expect(lido.tipo).toBe('linha');
    expect(lido.feicoes).toHaveLength(1);
  });
});

describe('e-mail de consulta', () => {
  it('assunto exato e corpo sem telefone quando o projetista não tem', () => {
    const e = emailConsulta(o, 'Juazeiro do Norte', { nome: 'Fulano de Tal', telefone: '', email: 'fulano@exemplo.com' }, 'EMPRESA EXEMPLO');
    expect(e.para).toBe('faixadedominio@sop.ce.gov.br');
    expect(e.assunto).toBe('Solicitação Prévia Limites Largura Faixa de Domínio CE-999: Trecho 10.000km (inicial) até 12.000km (final)');
    expect(e.corpo).toContain('Sou Fulano de Tal');
    expect(e.corpo).toContain('município de Juazeiro do Norte - CE');
    expect(e.corpo).toContain('fulano@exemplo.com');
    expect(e.corpo).not.toMatch(/\(\d{2}\)|\d{4,5}-\d{4}| \| /);
    expect(e.corpo).not.toContain('—');
    expect(e.corpo).not.toContain('{');
  });
  it('com telefone, a linha traz telefone e e-mail', () => {
    const e = emailConsulta(o, 'Juazeiro do Norte', { nome: 'Fulano', telefone: '(88) 99999-0000', email: 'f@exemplo.com' }, 'EMPRESA EXEMPLO');
    expect(e.corpo).toContain('(88) 99999-0000 | f@exemplo.com');
  });
  it('sem nome do projetista, não gera o e-mail', () => {
    expect(() => emailConsulta(o, 'Juazeiro do Norte', { nome: '  ', telefone: '', email: '' }, 'EMPRESA EXEMPLO')).toThrow('Preencha o nome do projetista');
  });
  it('sem telefone e sem e-mail, a linha de contato some e não sobra chave', () => {
    const e = emailConsulta(o, 'Juazeiro do Norte', { nome: 'Fulano', telefone: '', email: '' }, 'EMPRESA EXEMPLO');
    expect(e.corpo).not.toContain('{');
    expect(e.corpo.endsWith('EMPRESA EXEMPLO')).toBe(true);
  });
  it('a empresa vem dos dados da empresa (a mesma da planilha), não fica fixa no texto', () => {
    const e = emailConsulta(o, 'Juazeiro do Norte', { nome: 'Fulano', telefone: '', email: '' }, ' Empresa Exemplo Ltda ');
    expect(e.corpo).toContain('trabalho na empresa Empresa Exemplo Ltda, prestadora');
    expect(e.corpo.endsWith('Empresa Exemplo Ltda')).toBe(true);
    expect(() => emailConsulta(o, 'Juazeiro do Norte', { nome: 'Fulano', telefone: '', email: '' }, '  ')).toThrow('Preencha o nome da empresa');
  });
  it('travessia: as coordenadas são onde a rede cruza o eixo', () => {
    const r: Rede = { origem: 'dxf', postes: [], vaos: [{ id: 'v1', pts: [[X0 + 500, Y0 - 7], [X0 + 500, Y0 + 7]], camada: 'BT', tipo: 'BT', situacao: 'novo', motivo: '' }] };
    const [t] = ocupacoesSop(r, malha);
    expect(t.tipo).toBe('travessia');
    expect(emailConsulta(t, 'Juazeiro do Norte', { nome: 'Fulano', telefone: '', email: '' }, 'EMPRESA EXEMPLO').corpo).toContain(`Coordenadas em UTM: 0${X0 + 500},${Y0} (`);
  });
  it('travessia: o vão que termina em cima do eixo conta como cruzamento (folga de arredondamento)', () => {
    const r: Rede = { origem: 'dxf', postes: [], vaos: [{ id: 'v1', pts: [[X0 + 500, Y0 - 7], [X0 + 500, Y0 + 7]], camada: 'BT', tipo: 'BT', situacao: 'novo', motivo: '' }] };
    const [t] = ocupacoesSop(r, malha);
    // o ponto no eixo, calculado em ponto flutuante, sai 2e-11 além da ponta do vão
    const c: [number, number] = [X0 + 0.1, Y0 + 0.3], d: [number, number] = [X0 + 1000.7, Y0 + 17.9];
    const p: [number, number] = [c[0] + 0.1 * (d[0] - c[0]), c[1] + 0.1 * (d[1] - c[1])];
    const so = { ...t, eixo: [c, d], vaos: [{ ...t.vaos[0], pts: [[p[0] + 3, p[1] - 9], p] as [number, number][] }] };
    expect(emailConsulta(so, 'Juazeiro do Norte', { nome: 'Fulano', telefone: '', email: '' }, 'EMPRESA EXEMPLO').corpo)
      .toContain(`Coordenadas em UTM: 0${Math.round(p[0])},${Math.round(p[1])} (`);
  });
});

// T13 (e) e (f): KML e shapefile como os enviados (pinos de início/fim, cruzamento, UC, cabo; campos do .dbf)
describe('KML e shapefile como os enviados', () => {
  const vaoCabo = (id: string, pts: [number, number][], tipo: 'BT' | 'MT', motivo: string) => ({ id, pts, camada: tipo, tipo, situacao: 'novo' as const, motivo });
  const ptoP = (id: string, x: number, y: number, novo = false) => ({ id, ponto: [X0 + x, Y0 + y] as [number, number], numero: null, novo, coordEscrita: null, etiqueta: null });
  const travessia: Rede = { origem: 'dxf', vaos: [vaoCabo('v1', [[X0 + 495, Y0 + 7], [X0 + 505, Y0 - 7]], 'BT', 'definido pelo projetista'),
    vaoCabo('v9', [[X0 + 900, Y0 + 300], [X0 + 930, Y0 + 300]], 'BT', 'etiqueta (1)AB035X30')], postes: [ptoP('a', 495, 7, true), ptoP('b', 505, -7)] };
  const [t] = ocupacoesSop(travessia, malha);
  const pt = postesNaFaixa(travessia, t, 6).postes;

  it('cabo da ocupação: pela etiqueta dos vãos dela; sem etiqueta, o cabo mais usado na rede nova do mesmo tipo', () => {
    expect(caboDaOcupacao(rede, o)).toBe('');
    expect(caboDaOcupacao(travessia, t)).toBe('AB035X');
    const mt: Rede = { ...rede, vaos: [{ ...rede.vaos[0], tipo: 'MT', motivo: 'etiqueta (1)P9AN01027' }] };
    expect(caboDaOcupacao(mt, ocupacoesSop(mt, malha)[0])).toBe('P9AN010');
  });
  it('travessia: pasta e pino do cruzamento com um km só; INÍCIO/FIM DA TRAVESSIA; cabo; limites pelo lado de cada poste', () => {
    const k = kmlOcupacao('0000000999', t, pt, { cabo: 'AB035X' });
    expect(k).toContain('<name>TRAVESSIA 01 | CE-999 | KM 10.500</name>');
    expect(k).toContain('<name>TRAVESSIA 01 | KM 10.500</name>');
    expect(k).toContain('Cruzamento da rede BT com o eixo da CE-999.');
    expect(k).toMatch(/<name>P1 \| INÍCIO DA TRAVESSIA \(0400495,9100007\)<\/name>/);
    expect(k).toMatch(/<name>P2 \| FIM DA TRAVESSIA \(0400505,9099993\)<\/name>/);
    expect(k).toContain('<name>REDE BT (AB035X) | ');
    expect(k).toContain('LIMITE DA FAIXA DE DOMÍNIO (20 m) - lado do P1');
    expect(k).toContain('LIMITE DA FAIXA DE DOMÍNIO (20 m) - lado do P2');
    expect(k).not.toMatch(/KM 10\.500 AO KM/);
    expect(k).toContain('Poste A implantar. Distância ao bordo da pista: 4,00 m.');
  });
  it('paralelismo: INÍCIO/FIM DO PARALELISMO com o km, pino da UC, limites "lado da rede" e "outro lado"', () => {
    const k = kmlOcupacao('0000000999', o, postes, { cabo: 'AB035X', uc: [X0 + 330, Y0 + 30] });
    expect(k).toContain('<name>P1 | INÍCIO DO PARALELISMO (KM 10.263) (0400263,9100008)</name>');
    expect(k).toContain('<name>P2 | FIM DO PARALELISMO (KM 10.324) (0400324,9100008)</name>');
    expect(k).toContain('<name>UC | SOLICITANTE (0400330,9100030)</name>');
    expect(k).toContain('Unidade consumidora a ligar.');
    expect(k).toContain('LIMITE DA FAIXA DE DOMÍNIO (20 m) - lado da rede');
    expect(k).toContain('LIMITE DA FAIXA DE DOMÍNIO (20 m) - outro lado');
  });
  it('transversal: pasta OCUPAÇÃO 01, pino do fim no limite da faixa e metros da rede com o que fica dentro', () => {
    const r: Rede = { origem: 'dxf', vaos: [vaoCabo('v1', [[X0 + 500, Y0 + 8], [X0 + 500, Y0 + 40]], 'MT', '')], postes: [ptoP('a', 500, 8), ptoP('b', 500, 40, true)] };
    const [x] = ocupacoesSop(r, malha);
    expect(x.tipo).toBe('transversal');
    const k = kmlOcupacao('0000000999', x, postesNaFaixa(r, x, 6).postes, { cabo: 'P9AN010' });
    expect(k).toContain('<name>OCUPAÇÃO 01 | CE-999 | KM 10.500 AO KM 10.500</name>');
    expect(k).toContain('<name>P1 | INÍCIO DA OCUPAÇÃO (KM 10.500) (0400500,9100008)</name>');
    expect(k).toContain('<name>FIM DA OCUPAÇÃO | LIMITE DA FAIXA (KM 10.500)</name>');
    expect(k).toContain('Ponto onde a MT nova sai da faixa de domínio (20 m do eixo).');
    expect(k).toContain('<name>REDE MT NOVA (P9AN010) | 32 m (12 m dentro da faixa)</name>');
    expect(k).toContain('(fora da faixa)');
  });
  it('shapefile: campos OS, RODOVIA, KM, TIPO, CABO, OCUPACAO, EXT_M; uma linha pelos postes; em graus SIRGAS 2000', () => {
    const c = shpOcupacao('0000000999', t, pt, 'AB035X');
    const g = gravarShp(c);
    expect(g.prj).toContain('GEOGCS["SIRGAS 2000"');
    const dbf = g.dbf;
    const campos: [string, string, number, number][] = [];
    for (let i = 32; dbf[i] !== 0x0d; i += 32) {
      campos.push([new TextDecoder().decode(dbf.slice(i, i + 11)).replace(/\0.*$/, ''), String.fromCharCode(dbf[i + 11]), dbf[i + 16], dbf[i + 17]]);
    }
    expect(campos).toEqual([['OS', 'C', 12, 0], ['RODOVIA', 'C', 10, 0], ['KM', 'C', 20, 0], ['TIPO', 'C', 20, 0], ['CABO', 'C', 12, 0], ['OCUPACAO', 'C', 14, 0], ['EXT_M', 'N', 10, 2]]);
    const reg = new TextDecoder('latin1').decode(dbf.slice(dbf[8] | (dbf[9] << 8)));
    expect(reg).toMatch(/^ 0000000999 +CE-999 +10\.500 +BAIXA TENSAO +AB035X +TRANSVERSAL +\s*\d+\.\d\d/);
    const lido = lerShp(g.shp, null, null);
    expect(lido.feicoes).toHaveLength(1);
    const pts = (lido.feicoes[0].geometrias[0] as { pts: [number, number][] }).pts;
    expect(pts).toHaveLength(2);
    expect(pts[0][0]).toBeGreaterThan(-40); expect(pts[0][0]).toBeLessThan(-38); // longitude em graus
  });
});

// D4 (04/12): na transversal o total da linha no KML e o EXT_M do shapefile são a derivação inteira, não só o pedaço dentro da faixa
describe('transversal: derivação inteira no KML e no shapefile (D4)', () => {
  const vaoMt = (id: string, pts: [number, number][], extra = {}) => ({ id, pts, camada: 'MT', tipo: 'MT' as const, situacao: 'novo' as const, motivo: '', ...extra });
  const pto = (id: string, x: number, y: number) => ({ id, ponto: [X0 + x, Y0 + y] as [number, number], numero: null, novo: false, coordEscrita: null, etiqueta: null });
  const r: Rede = {
    origem: 'dxf',
    vaos: [vaoMt('v1', [[X0 + 500, Y0 + 8], [X0 + 500, Y0 + 40]]), vaoMt('v2', [[X0 + 500, Y0 + 40], [X0 + 500, Y0 + 95]], { vaoEtiqueta: 58 })],
    postes: [pto('a', 500, 8), pto('b', 500, 40), pto('c', 500, 95)],
  };
  const [x] = ocupacoesSop(r, malha);
  const ps = postesNaFaixa(r, x, 6).postes;
  it('KML: REDE MT NOVA | derivação (metros dentro da faixa)', () => {
    expect(x.tipo).toBe('transversal');
    expect(kmlOcupacao('0000000999', x, ps)).toContain('<name>REDE MT NOVA | 90 m (12 m dentro da faixa)</name>');
  });
  it('shapefile: EXT_M = derivação', () => {
    const g = gravarShp(shpOcupacao('0000000999', x, ps, ''));
    expect(Number(lerShp(g.shp, g.dbf, g.cpg).feicoes[0].atributos.EXT_M)).toBeCloseTo(90, 2);
  });
});
