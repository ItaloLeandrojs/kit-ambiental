// T13: os documentos que o site gera para as 3 obras reais, comparados com os do processo enviado (relação dos postes,
// Planilha Rev.08, shapefile e KML lidos dos arquivos enviados em casos-privados/sop/<obra>). Nada da obra real fica
// aqui. O que o site dá diferente de propósito tem teste próprio que PRENDE o valor do site (no fim), com o porquê aqui e
// em prova.json ("documentos.diferencas"); os outros itens são comparados com o enviado.
import { beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRIVADOS } from './caminhos.ts';
import { carregarObra, lerProva, MALHA_SOP, OBRAS, type ItemDocumento, type Obra } from './sop-obras.ts';
import { lerMalha, type Malha } from '../../src/nucleo/faixa.ts';
import { metrosDaOcupacao, ocupacoesSop, postesNaFaixa, rotulosDosPostes, type OcupacaoSop, type PosteSop } from '../../src/nucleo/sop.ts';
import { relacaoDosPostes } from '../../src/nucleo/sop-planilhas.ts';
import { caboDaOcupacao, kmlOcupacao, shpOcupacao } from '../../src/nucleo/sop-kml.ts';
import { gravarShp, lerShp } from '../../src/nucleo/shp.ts';
import { abrirXlsx, lerCelulas } from '../../src/nucleo/xlsx.ts';

const SOP = join(PRIVADOS, 'sop');
const pronto = existsSync(MALHA_SOP) && OBRAS.every((c) => existsSync(join(SOP, c, 'prova.json')));
const arquivo = (c: Obra, teste: (n: string) => boolean): Uint8Array => {
  const n = readdirSync(join(SOP, c)).find(teste);
  if (!n) throw new Error(`${c}: arquivo enviado não achado`);
  return new Uint8Array(readFileSync(join(SOP, c, n)));
};
const celulas = (bytes: Uint8Array) => { const p = abrirXlsx(bytes); return lerCelulas(p, p.abas[0].nome); };
const semAcento = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '');
// relação: postes (A e B da linha 3 até a frase dos 3 m), a linha da rodovia e os totais
function lerRelacao(bytes: Uint8Array) {
  const c = celulas(bytes);
  const postes: { nome: string; situacao: string }[] = [];
  let l = 3;
  for (; !(c.get(`A${l}`) ?? '').startsWith('*'); l++) postes.push({ nome: c.get(`A${l}`) ?? '', situacao: c.get(`B${l}`) ?? '' });
  return { postes, rodovia: c.get(`A${l + 1}`) ?? '', existentes: Number(c.get(`B${l + 3}`)), implantados: Number(c.get(`B${l + 4}`)) };
}
// nomes das Placemark/Folder do KML com os números trocados por #
const formas = (kml: string): Set<string> => new Set([...kml.matchAll(/<name>([^<]*)<\/name>/g)].map((m) => m[1].replace(/\d[\d.,]*/g, '#')));

describe.skipIf(!pronto)('SOP: documentos das 3 obras como os enviados (T13)', () => {
  let malha: Malha;
  const dados = new Map<Obra, { o: OcupacaoSop; postes: PosteSop[] }>();
  beforeAll(() => {
    malha = lerMalha(new Uint8Array(readFileSync(MALHA_SOP)), 'SOP.kmz');
    for (const c of OBRAS) {
      const ob = carregarObra(c);
      const o = ocupacoesSop(ob.rede, malha, ob.correcao, ob.pista)[0];
      const { postes } = postesNaFaixa(ob.rede, o, ob.prova.plataforma, { rotulos: rotulosDosPostes(ob.textos, ob.rede.postes) });
      dados.set(c, { o, postes });
    }
  }, 300_000);
  const modelo = new Uint8Array(readFileSync('public/modelos/sop-relacao-postes.xlsx'));

  for (const c of pronto ? OBRAS : []) {
    const doc = lerProva(c).documentos ?? {};
    const dif = doc.diferencas ?? {};
    // item com diferença de propósito: comparado no teste próprio (abaixo), não com o enviado
    const caso = (k: ItemDocumento) => (dif[k] ? it.skip : it);
    const enviada = () => lerRelacao(arquivo(c, (n) => n.endsWith('RELAÇÃO DOS POSTES.xlsx')));
    const doSite = () => { const { o, postes } = dados.get(c)!; return lerRelacao(relacaoDosPostes(modelo, o, postes)); };

    caso('nomes')(`${c}: (a) nomes dos postes como na relação enviada`, () => {
      const e = enviada().postes.map((p) => p.nome);
      expect(doSite().postes.map((p) => p.nome)).toEqual(e.slice(0, doSite().postes.length));
    });
    caso('situacoes')(`${c}: (b) situação de cada poste: o texto do site é o começo do enviado (o resto é escrito à mão)`, () => {
      const e = enviada().postes;
      doSite().postes.forEach((p, i) => expect(e[i].situacao.toUpperCase().startsWith(p.situacao.toUpperCase()), `${p.situacao} x ${e[i].situacao}`).toBe(true));
    });
    caso('totais')(`${c}: (b) total de postes existentes e implantados como na relação enviada`, () => {
      const e = enviada(), s = doSite();
      expect([s.existentes, s.implantados]).toEqual([e.existentes, e.implantados]);
    });
    caso('rodovia')(`${c}: (d) linha da rodovia na relação no mesmo formato da enviada (km trocado por #)`, () => {
      const km = (t: string) => t.replace(/\d+\.\d{3}/g, '#');
      expect(km(doSite().rodovia)).toBe(km(enviada().rodovia));
    });
    if (c === 'obra-travessia') {
      it(`${c}: (d) travessia com um km só`, () => {
        const { o } = dados.get(c)!;
        expect(o.kmFim).toBe(o.kmIni);
        expect(doSite().rodovia).not.toContain(' AO KM ');
      });
    }
    // D4/D5 (04/12): travessia de centro a centro dos postes, transversal com a derivação inteira; as 3 batem com o enviado
    caso('rev08')(`${c}: (c) Rev.08 colunas F, G e H com os metros da ocupação, como a enviada`, () => {
      const e = celulas(arquivo(c, (n) => n.endsWith('Rev.08.xlsm')));
      const m = metrosDaOcupacao(dados.get(c)!.o);
      const tol = lerProva(c).esperado.metrosEnviado.tol;
      for (const [col, t] of [['F', 'BT'], ['G', 'MT'], ['H', 'CONJ']] as const) {
        expect(Math.abs(m[t] - Number(e.get(`${col}5`))), `${col}5`).toBeLessThanOrEqual(tol);
      }
    });
    it(`${c}: (e) shapefile: os campos do .dbf enviado (menos os de shpCamposFora) e os valores de texto iguais`, () => {
      const { o, postes } = dados.get(c)!;
      const ob = carregarObra(c);
      const g = gravarShp(shpOcupacao(c, o, postes, caboDaOcupacao(ob.rede, o)));
      const site = lerShp(g.shp, g.dbf, g.cpg).feicoes[0].atributos;
      const base = readdirSync(join(SOP, c, 'SHAPEFILE')).find((n) => n.endsWith('.shp'))!.replace(/\.shp$/, '');
      const ler = (ext: string) => new Uint8Array(readFileSync(join(SOP, c, 'SHAPEFILE', `${base}.${ext}`)));
      const env = lerShp(ler('shp'), ler('dbf'), 'UTF-8').feicoes[0].atributos;
      const fora = new Set(doc.shpCamposFora ?? []);
      for (const k of Object.keys(env)) if (!fora.has(k)) expect(Object.keys(site), k).toContain(k);
      for (const k of ['RODOVIA', 'CABO', 'OCUPACAO']) expect(site[k], k).toBe(env[k]);
      expect(site.TIPO).toBe(semAcento(env.TIPO ?? env.REDE).toUpperCase());
      expect(g.prj).toContain('GEOGCS["SIRGAS 2000"');
    });
    caso('extM')(`${c}: (e) EXT_M do shapefile como o enviado`, () => {
      const { o, postes } = dados.get(c)!;
      const g = gravarShp(shpOcupacao(c, o, postes, ''));
      const base = readdirSync(join(SOP, c, 'SHAPEFILE')).find((n) => n.endsWith('.shp'))!.replace(/\.shp$/, '');
      const ler = (ext: string) => new Uint8Array(readFileSync(join(SOP, c, 'SHAPEFILE', `${base}.${ext}`)));
      const env = lerShp(ler('shp'), ler('dbf'), 'UTF-8').feicoes[0].atributos;
      expect(Math.abs(Number(lerShp(g.shp, g.dbf, g.cpg).feicoes[0].atributos.EXT_M) - Number(env.EXT_M))).toBeLessThanOrEqual(1);
    });
    it(`${c}: (f) KML: todo nome do KML enviado (números trocados por #) existe no do site, menos os de kmlFora`, () => {
      const { o, postes } = dados.get(c)!;
      const site = formas(kmlOcupacao('0000000001', o, postes, { cabo: caboDaOcupacao(carregarObra(c).rede, o) }));
      const env = formas(new TextDecoder().decode(arquivo(c, (n) => n.endsWith('.kml'))));
      const fora = new Set(doc.kmlFora ?? []);
      const faltam = [...env].filter((n) => !fora.has(n) && !site.has(n));
      expect(faltam, [...site].join(' ; ')).toEqual([]);
    });
  }

  // Diferenças de propósito: o teste prende o valor que o site dá hoje (o enviado e o porquê no comentário)
  const relacaoDoSite = (c: Obra) => { const { o, postes } = dados.get(c)!; return lerRelacao(relacaoDosPostes(modelo, o, postes)); };
  const relacaoEnviada = (c: Obra) => lerRelacao(arquivo(c, (n) => n.endsWith('RELAÇÃO DOS POSTES.xlsx')));
  it.skipIf(!pronto)('obra-paralelismo: (a) nomes P1 a P4 (D6: nome automático P1, P2...; o enviado usa P0, PO1, PO2, PO3 escritos à mão)', () => {
    expect(relacaoDoSite('obra-paralelismo').postes.map((p) => p.nome)).toEqual(['P1', 'P2', 'P3', 'P4']);
    expect(relacaoEnviada('obra-paralelismo').postes.map((p) => p.nome)).toEqual(['P0', 'PO1', 'PO2', 'PO3']);
  });
  it.skipIf(!pronto)('obra-transversal: (b) totais 1 existente e 1 implantado (D1: só P1 e P2; o enviado lista também o P3 fora da faixa, 1 e 2)', () => {
    const s = relacaoDoSite('obra-transversal'), e = relacaoEnviada('obra-transversal');
    expect([s.existentes, s.implantados]).toEqual([1, 1]);
    expect([e.existentes, e.implantados]).toEqual([1, 2]);
  });
  it.skipIf(!pronto)('obra-transversal: (d) linha da rodovia com "(OCUPAÇÃO TRANSVERSAL)"; o enviado escreveu à mão "(DERIVAÇÃO MT DENTRO DA FAIXA: ...)"', () => {
    const km = (t: string) => t.replace(/\d+\.\d{3}/g, '#');
    const e = km(relacaoEnviada('obra-transversal').rodovia);
    expect(e).toMatch(/\(DERIVAÇÃO MT DENTRO DA FAIXA: [^)]*\)/);
    expect(km(relacaoDoSite('obra-transversal').rodovia)).toBe(e.replace(/\(DERIVAÇÃO MT DENTRO DA FAIXA: [^)]*\)/, '(OCUPAÇÃO TRANSVERSAL)'));
  });
});
