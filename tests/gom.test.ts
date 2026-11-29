import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { aplicarGom, cabosDoGom, lerOrcamentoGom, postesDoGom, postesRetirarDoGom, qtdTexto, type ItemGom, type OrcamentoGom } from '../src/nucleo/gom.ts';
import { dadosVazios } from '../src/nucleo/obra.ts';
import { lerXls, type Grade } from '../src/nucleo/xls.ts';
import { TEXTOS_GOM } from '../src/regras/textos-memorial.ts';

// Grade igual à do arquivo fictício (scripts/gom-ficticio.ps1), com os títulos no formato do relatório real.
const fict = (): Grade => [
  ['Relatório de Gestão da Obra'],
  ['Orçamento :', '0000000001 RUA FICTICIA 0 CIDADE'],
  [],
  ['::Apartados'],
  ['Apartado', 'Descrição'],
  ['1', 'IMPLANTAR FICTICIO'],
  ['3', 'RETIRAR FICTICIO'],
  ['4', 'OUTRO FICTICIO'],
  [],
  ['::Unidade '],
  ['Apartado', 'Seq.', 'Unidades ', null, 'Qtde.', 'Enc.', 'Preço', 'Total'],
  ['1', '1 ', 'MB1CAA1/0S_S', 'TANG 2F FICTICIA', 3, 1, 1, 3],
  [3, '2', 'S2N_E', 'ESTRUTURA FICTICIA', '2,00', 1, 1, 2],
  [],
  ['::Materiais'],
  ['Apartado', 'Seq.', 'Materiais', null, 'Qtde.', 'Und. Med.', 'Preço', 'Total'],
  ['1', '1', 231233, 'POSTE,CONC,DT, 600/12M,GSS002', 6, 'UN', 1, 6],
  ['1', '2', '310605', 'CABO,AL NU,CAA, 1/0AWG,GSC003', '217,27', 'KG', 1, 1],
  ['3', '3', '231605', 'POSTE,SUCATA,CONC, 300/ 9B', 2, 'UN', 1, 2],
  ['4', '4', '999999', 'MATERIAL FICTICIO', 1, 'UN', 1, 1],
  [],
  ['::Mão de Obra'],
  ['Apartado', 'Seq.', 'Mão de obra', null, 'Qtde.'],
  ['1', '1', 'MO0001', 'SERVICO FICTICIO', 1],
];

describe('lerOrcamentoGom', () => {
  it('lê os dois blocos e só os apartados 1 e 3', () => {
    const o = lerOrcamentoGom(fict(), 'rel.xls');
    expect(o.nome).toBe('rel.xls');
    expect(o.os).toBe('0000000001');
    expect(o.estruturas.filter((i) => i.apartado === 1)).toHaveLength(1);
    expect(o.estruturas.filter((i) => i.apartado === 3)).toHaveLength(1);
    expect(o.materiais.filter((i) => i.apartado === 1)).toHaveLength(2);
    expect(o.materiais.filter((i) => i.apartado === 3)).toHaveLength(1);
    expect([...o.estruturas, ...o.materiais].some((i) => (i.apartado as number) === 4)).toBe(false);
    expect(o.estruturas[0]).toEqual({ apartado: 1, codigo: 'MB1CAA1/0S_S', descricao: 'TANG 2F FICTICIA', quantidade: 3, unidade: null });
    expect(o.estruturas[1].quantidade).toBe(2);
    expect(o.materiais[0].codigo).toBe('231233');
    expect(o.materiais[1]).toEqual({ apartado: 1, codigo: '310605', descricao: 'CABO,AL NU,CAA, 1/0AWG,GSC003', quantidade: 217.27, unidade: 'KG' });
  });

  it('colunas fora do lugar', () => {
    // uma coluna vazia a mais antes de Qtde. (e depois da descrição), em títulos e itens
    const g = fict().map((l, i) => {
      const bloco = (i >= 10 && i <= 12) || (i >= 15 && i <= 19);
      if (!bloco) return l;
      return [...l.slice(0, 4), null, ...l.slice(4)];
    });
    expect(lerOrcamentoGom(g, 'x.xls')).toEqual(lerOrcamentoGom(fict(), 'x.xls'));
  });

  it('grade sem os blocos', () => {
    expect(() => lerOrcamentoGom([['Relatório'], ['a', 'b']], 'x.xls')).toThrow(TEXTOS_GOM.naoEhGom);
    expect(() => lerOrcamentoGom([['::Unidade'], ['Apartado', 'Unidades', 'Qtde.']], 'x.xls')).toThrow(TEXTOS_GOM.naoEhGom);
  });

  it('título de coluna não reconhecido num bloco é erro, não "Não há."', () => {
    const g = fict();
    g[10] = ['Apartado', 'Seq.', 'Unidades ', null, 'Quantidade', 'Enc.', 'Preço', 'Total'];
    expect(() => lerOrcamentoGom(g, 'x.xls')).toThrow(TEXTOS_GOM.naoEhGom);
  });

  it('bloco reconhecido sem nenhuma linha de item devolve lista vazia', () => {
    const g = fict();
    g.splice(11, 2);
    expect(lerOrcamentoGom(g, 'x.xls').estruturas).toEqual([]);
  });

  it('OS só vale com exatamente 10 dígitos no começo', () => {
    const g = fict();
    g[1] = ['Orçamento :', '12345 RUA X'];
    expect(lerOrcamentoGom(g, 'x.xls').os).toBeNull();
    g[1] = ['Orçamento :', '12345678901 RUA X'];
    expect(lerOrcamentoGom(g, 'x.xls').os).toBeNull();
    g[1] = ['Orçamento :', '0000000002 RUA X'];
    expect(lerOrcamentoGom(g, 'x.xls').os).toBe('0000000002');
  });

  it('OS ausente vira null', () => {
    const g = fict();
    g[1] = ['Orçamento :'];
    expect(lerOrcamentoGom(g, 'x.xls').os).toBeNull();
  });

  it('lê o arquivo fictício de ponta a ponta', () => {
    const b = new Uint8Array(readFileSync(join(import.meta.dirname, 'dados', 'gom-ficticio.xls')));
    const o = lerOrcamentoGom(lerXls(b), 'gom-ficticio.xls');
    expect(o.os).toBe('0000000001');
    expect(o.estruturas).toHaveLength(2);
    expect(o.materiais).toHaveLength(3);
    expect(postesDoGom(o)).toEqual([{ altura: 12, daN: 600, quantidade: 6 }]);
    expect(postesRetirarDoGom(o)).toBe(2);
  });
});

const mat = (apartado: 1 | 3, descricao: string, quantidade: number, unidade = 'UN'): ItemGom => ({ apartado, codigo: '1', descricao, quantidade, unidade });
const orc = (materiais: ItemGom[]): OrcamentoGom => ({ nome: 'x', os: null, estruturas: [], materiais });

describe('postesDoGom', () => {
  it('600/12M x6', () => {
    expect(postesDoGom(orc([mat(1, 'POSTE,CONC,DT, 600/12M,GSS002', 6)]))).toEqual([{ altura: 12, daN: 600, quantidade: 6 }]);
  });
  it('altura quebrada', () => {
    expect(postesDoGom(orc([mat(1, 'POSTE,CONC,DT, 600/10.5B', 1)]))[0].altura).toBe(10.5);
  });
  it('sucata e apartado 3 ficam fora', () => {
    expect(postesDoGom(orc([mat(1, 'POSTE,SUCATA,CONC, 300/ 9B', 2), mat(3, 'POSTE,CONC,DT, 600/12M,GSS002', 2)]))).toEqual([]);
  });
  it('dois itens iguais somam, na ordem em que aparecem', () => {
    const r = postesDoGom(orc([mat(1, 'POSTE,CONC,DT, 300/ 9M,GSS002', 2), mat(1, 'POSTE,CONC,DT, 600/12M,GSS002', 1), mat(1, 'POSTE,CONC,DT, 300/ 9M,GSS002', 3)]));
    expect(r).toEqual([{ altura: 9, daN: 300, quantidade: 5 }, { altura: 12, daN: 600, quantidade: 1 }]);
  });
});

describe('postesRetirarDoGom', () => {
  it('sucata 1 + 2 = 3', () => {
    expect(postesRetirarDoGom(orc([
      mat(3, 'POSTE,SUCATA,CONC, 300/ 9B', 1),
      mat(3, 'POSTE,SUCATA,CONC, 300/12B', 2),
      mat(3, 'CABO,SUCATA,AL NU,CA,1/0AWG', 9, 'KG'),
      mat(1, 'POSTE,CONC,DT, 600/12M', 4),
    ]))).toBe(3);
  });
});

describe('cabosDoGom', () => {
  it('MT por quantidade', () => {
    const o = orc([
      mat(1, 'CABO,AL NU,CAA,  4AWG,GSC003', 1, 'KG'),
      mat(1, 'CABO,AL NU,CAA,266,CL.A,GSC003', 6749, 'KG'),
      mat(1, 'CABO,AL NU,CAA, 1/0AWG,GSC003', 23, 'KG'),
      mat(1, 'CABO,CONCEN,AL,2X 6MM2,EBT003', 400, 'M'),
    ]);
    expect(cabosDoGom(o)).toEqual({ mt: 'CAA 266 MCM, CAA 1/0 AWG e CAA 4 AWG', bt: '' });
  });
  it('BT multiplexado', () => {
    const o = orc([
      mat(1, 'CB,P-REU,BT,AL3X 50-54.6,GSCC9', 614, 'M'),
      mat(1, 'CB,P-REU,BT,AL3X 95+54.6,GSCC9', 32, 'M'),
      mat(3, 'CABO,SUCATA,P-RE,BT,A3X 50-50', 172, 'M'),
    ]);
    expect(cabosDoGom(o)).toEqual({ mt: '', bt: 'multiplexado 3x50+54,6 mm² e multiplexado 3x95+54,6 mm²' });
  });
  it('CA 4 AWG, nome repetido uma vez só e dois nomes com "e"', () => {
    const o = orc([mat(1, 'CABO,NU CA, 4AWG,7F', 2, 'KG'), mat(1, 'CABO,AL NU,CA, 4AWG,X', 5, 'KG'), mat(1, 'CABO,AL NU,CAA, 1/0AWG,GSC003', 1, 'KG')]);
    expect(cabosDoGom(o).mt).toBe('CA 4 AWG e CAA 1/0 AWG');
  });
  it('outro cabo: descrição sem o código do fim', () => {
    expect(cabosDoGom(orc([mat(1, 'CABO,COBRE NU 16MM2,GSC999', 3, 'M')])).mt).toBe('CABO,COBRE NU 16MM2');
  });
  it('sem cabo', () => {
    expect(cabosDoGom(orc([mat(1, 'POSTE,CONC,DT, 600/12M', 1)]))).toEqual({ mt: '', bt: '' });
  });
});

describe('qtdTexto', () => {
  it('formata pt-BR', () => {
    expect(qtdTexto(217.27)).toBe('217,27');
    expect(qtdTexto(6)).toBe('6');
    expect(qtdTexto(1.2)).toBe('1,2');
    expect(qtdTexto(6749)).toBe('6.749');
  });
});

describe('aplicarGom', () => {
  it('substitui os 4 campos e guarda o orçamento', () => {
    const o = lerOrcamentoGom(fict(), 'rel.xls');
    const d = dadosVazios();
    d.rede.caboMT = 'X';
    d.rede.postes = [{ altura: 9, daN: 300, quantidade: 1 }];
    d.retirada = { nenhuma: true, metros: {}, postes: 0 };
    d.interessado.nome = 'Fulano';
    aplicarGom(d, o);
    expect(d.gom).toBe(o);
    expect(d.rede.caboMT).toBe('CAA 1/0 AWG');
    expect(d.rede.caboBT).toBe('');
    expect(d.rede.postes).toEqual(postesDoGom(o));
    expect(d.retirada).toEqual({ nenhuma: false, metros: {}, postes: 2 });
    expect(d.interessado.nome).toBe('Fulano');
    d.rede.caboMT = 'editado';
    aplicarGom(d, o);
    expect(d.rede.caboMT).toBe('CAA 1/0 AWG');
  });

  it('retirada 0 deixa o nenhuma como estava', () => {
    const o = lerOrcamentoGom(fict(), 'rel.xls');
    o.materiais = o.materiais.filter((i) => i.apartado !== 3);
    const d = dadosVazios();
    d.retirada = { nenhuma: true, metros: {}, postes: 5 };
    aplicarGom(d, o);
    expect(d.retirada).toEqual({ nenhuma: true, metros: {}, postes: 0 });
  });
});
