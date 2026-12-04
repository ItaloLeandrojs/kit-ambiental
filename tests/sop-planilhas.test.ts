import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { abrirXlsx, lerCelulas } from '../src/nucleo/xlsx.ts';
import { quadroDistribuicao, relacaoDosPostes } from '../src/nucleo/sop-planilhas.ts';
import type { OcupacaoSop, PosteSop } from '../src/nucleo/sop.ts';

// tudo inventado
const modeloRelacao = new Uint8Array(readFileSync('public/modelos/sop-relacao-postes.xlsx'));
const modeloQuadro = new Uint8Array(readFileSync('public/modelos/sop-quadro.xlsx'));

const ocupacao = (extra: Partial<OcupacaoSop> = {}): OcupacaoSop => ({
  rodovia: 'CE-999', lado: 'esquerdo', kmIni: 10.263, kmFim: 10.324, tipo: 'paralelismo', tensao: 'BT',
  metros: 61.2312, area: 183.69, largura: 20, fonteLargura: 'malha', angulo: null, eixo: [], limites: [[], []],
  vaos: [], avisos: [], trecho: { kmIni: 10, kmFim: 12, situacao: 'SIMPLES', pavimento: 'PAV' }, medida: 'malha SOP', pista: null, ...extra,
});
const poste = (nome: string, x: number, y: number, novo: boolean, distBordo: number | null, lado: 'direito' | 'esquerdo' = 'direito'): PosteSop => ({
  poste: { id: nome, ponto: [x, y], numero: nome, novo, coordEscrita: null, etiqueta: null }, nome,
  situacao: novo ? 'A IMPLANTAR' : 'EXISTENTE', lado, distBordo, estado: novo ? 'A IMPLANTAR' : 'EXISTENTE', fora: false,
});
const postes = [
  poste('P0', 500107.4, 9100090.2, false, 11.75),
  poste('P1', 500110, 9100080, false, 3.6),
  poste('P2', 500083, 9100070, true, 3.27),
  poste('P3', 500055, 9100056, false, 3.41),
];

const ler = (bytes: Uint8Array) => { const p = abrirXlsx(bytes); return lerCelulas(p, p.abas[0].nome); };

describe('relacaoDosPostes', () => {
  const c = ler(relacaoDosPostes(modeloRelacao, ocupacao(), postes));
  it('um poste por linha a partir da linha 3', () => {
    expect(c.get('A3')).toBe('P0');
    expect(c.get('B3')).toBe('EXISTENTE');
    expect(c.get('C3')).toBe('DIREITO');
    expect(c.get('D3')).toBe('500107');
    expect(c.get('E3')).toBe('9100090');
    expect(c.get('F5')).toBe('3.27');
    expect(c.get('B5')).toBe('A IMPLANTAR');
  });
  it('mantém o cabeçalho do modelo', () => {
    expect(c.get('A2')).toBe('DESCRIÇÃO');
    expect(c.get('F2')).toContain('BORDO DA PISTA');
  });
  it('linhas depois dos postes', () => {
    const n = postes.length;
    expect(c.get(`A${n + 3}`)).toBe('*DISTÂNCIA MÍNIMA DE 3,00 METROS DO POSTE PARA O BORDO DA PISTA (NT 01.1 SOP): TODOS OS POSTES ATENDEM');
    expect(c.get(`A${n + 4}`)).toBe('RODOVIA: CE-999, DO KM 10.263 AO KM 10.324 (PARALELISMO). SIRGAS 2000, UTM FUSO 24S');
    expect(c.get(`A${n + 5}`)).toBe('TOTAL DE CABOS BT (m):');
    expect(c.get(`B${n + 5}`)).toBe('61.23');
    expect(c.get(`B${n + 6}`)).toBe('3');
    expect(c.get(`B${n + 7}`)).toBe('1');
  });
  it('poste a menos de 3 m: a linha lista quem não atende; sem plataforma a distância fica vazia', () => {
    const ruim = [...postes.slice(0, 3), poste('P3', 1, 2, false, 2.5), poste('P4', 3, 4, false, null)];
    const r = ler(relacaoDosPostes(modeloRelacao, ocupacao({ tipo: 'travessia', tensao: 'MT' }), ruim));
    expect(r.get('A8')).toBe('*DISTÂNCIA MÍNIMA DE 3,00 METROS DO POSTE PARA O BORDO DA PISTA (NT 01.1 SOP): O POSTE P3 NÃO ATENDE');
    expect(r.get('F7')).toBe(''); // vazia, mas gravada para levar a borda
    // T13 (d): travessia com um km só, sem o tipo entre parênteses, como na relação enviada
    expect(r.get('A9')).toBe('RODOVIA: CE-999, KM 10.263. SIRGAS 2000, UTM FUSO 24S');
    expect(r.get('A10')).toBe('TOTAL DE CABOS MT (m):');
  });
  it('todas as linhas de poste com o estilo da linha 3 do modelo (borda, 0,00 na distância) e rodapé com o estilo 6', () => {
    const bytes = relacaoDosPostes(modeloRelacao, ocupacao(), postes);
    const p = abrirXlsx(bytes);
    const xml = new TextDecoder().decode(p.partes.get('xl/worksheets/sheet1.xml')!);
    const s = (ref: string) => new RegExp(`<c r="${ref}"[^>]*?\\ss="(\\d+)"`).exec(xml)?.[1];
    for (let l = 3; l <= 6; l++) {
      expect(['A', 'B', 'C', 'D', 'E'].map((c) => s(`${c}${l}`)), `linha ${l}`).toEqual(['4', '4', '4', '4', '4']);
      expect(s(`F${l}`), `F${l}`).toBe('5');
    }
    for (const ref of ['A7', 'A8', 'A9', 'B9', 'A10', 'B10', 'A11', 'B11']) expect(s(ref), ref).toBe('6');
  });
  it('um poste só abaixo de 3 m: frase no singular', () => {
    const r = ler(relacaoDosPostes(modeloRelacao, ocupacao(), [poste('P2', 1, 2, false, 2.5), poste('P3', 3, 4, false, 4)]));
    expect(r.get('A5')).toBe('*DISTÂNCIA MÍNIMA DE 3,00 METROS DO POSTE PARA O BORDO DA PISTA (NT 01.1 SOP): O POSTE P2 NÃO ATENDE');
  });
  // T13 (b): a troca de poste conta como implantado, pela situação corrigida (não pelo poste novo da leitura da rede)
  it('existentes e implantados pela situação de cada poste: TROCA conta como implantado', () => {
    const troca: PosteSop = { ...poste('P1', 1, 2, false, 6), estado: 'TROCA', situacao: 'A IMPLANTAR 600/12 (substitui 300/9)' };
    const r = ler(relacaoDosPostes(modeloRelacao, ocupacao({ tipo: 'travessia' }), [troca, poste('P2', 3, 4, false, 4)]));
    expect(r.get('B3')).toBe('A IMPLANTAR 600/12 (substitui 300/9)');
    expect(r.get('A8')).toBe('TOTAL DE POSTES EXISTENTES:');
    expect(r.get('B8')).toBe('1');
    expect(r.get('B9')).toBe('1');
  });
  it('lado esquerdo e ocupação transversal', () => {
    const r = ler(relacaoDosPostes(modeloRelacao, ocupacao({ tipo: 'transversal' }), [poste('P0', 1, 2, false, 5, 'esquerdo')]));
    expect(r.get('C3')).toBe('ESQUERDO');
    expect(r.get('A5')).toContain('(OCUPAÇÃO TRANSVERSAL)');
  });
});

describe('quadroDistribuicao', () => {
  it('linha 6: rodovia, ponto inicial e final, metros, tensão e tipo', () => {
    const c = ler(quadroDistribuicao(modeloQuadro, ocupacao(), postes));
    expect(['A6', 'B6', 'C6', 'D6', 'E6', 'F6', 'G6', 'H6', 'I6', 'J6'].map((k) => c.get(k))).toEqual(
      ['CE-999', 'P0', '500107', '9100090', 'P3', '500055', '9100056', '61.23', 'BAIXA TENSÃO', 'LONGITUDINAL']);
    expect(c.get('A4')).toBe('RODOVIA ');
  });
  it('MT e travessia', () => {
    const c = ler(quadroDistribuicao(modeloQuadro, ocupacao({ tensao: 'MT', tipo: 'travessia' }), postes));
    expect(c.get('I6')).toBe('MÉDIA TENSÃO');
    // os quadros enviados das 3 obras: TRAVESSIA, LONGITUDINAL e TRANSVERSAL (SEM TRAVESSIA); o shapefile diz TRANSVERSAL
    expect(c.get('J6')).toBe('TRAVESSIA');
    expect(ler(quadroDistribuicao(modeloQuadro, ocupacao({ tipo: 'transversal' }), postes)).get('J6')).toBe('TRANSVERSAL (SEM TRAVESSIA)');
  });
});

// D4 (04/12): a relação enviada da transversal traz no total de cabos a derivação inteira; o quadro, os metros dentro da faixa
describe('transversal: derivação inteira na relação, metros da faixa no quadro (D4)', () => {
  const o = ocupacao({ tipo: 'transversal', tensao: 'MT', metros: 8.1234, derivacao: 77.5 });
  it('relação: TOTAL DE CABOS = derivação', () => {
    const c = ler(relacaoDosPostes(modeloRelacao, o, postes));
    expect(c.get('A9')).toBe('TOTAL DE CABOS MT (m):');
    expect(c.get('B9')).toBe('77.5');
  });
  it('quadro: H6 = metros dentro da faixa', () => {
    expect(ler(quadroDistribuicao(modeloQuadro, o, postes)).get('H6')).toBe('8.12');
  });
});
