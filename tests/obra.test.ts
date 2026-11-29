import { describe, expect, it } from 'vitest';
import type { Rede, Vao } from '../src/nucleo/tipos.ts';
import { dadosVazios, finalidadePadrao, metrosDaRede, postesNovos, validarDados } from '../src/nucleo/obra.ts';
import { regionalSugerida } from '../src/regras/regionais.ts';

const vao = (id: string, comp: number, tipo: Vao['tipo'], situacao: Vao['situacao']): Vao => ({
  id, pts: [[0, 0], [comp, 0]], camada: 'X', tipo, situacao, motivo: '',
});
const redeTeste = (vaos: Vao[]): Rede => ({ origem: 'dxf', vaos, postes: [] });

describe('metrosDaRede', () => {
  it('soma só vãos novos com tipo, sem arredondar', () => {
    const r = redeTeste([vao('a', 100.4, 'MT', 'novo'), vao('b', 20, 'BT', 'existente'), vao('c', 50, null, 'novo')]);
    const m = metrosDaRede(r);
    expect(m.MT).toBeCloseTo(100.4, 9);
    expect(m.BT).toBe(0);
    expect(m.CONJ).toBe(0);
  });

  it('vão com extensão escrita na etiqueta usa o número da etiqueta, não o desenho', () => {
    const r = redeTeste([{ ...vao('a', 38.8, 'MT', 'novo'), vaoEtiqueta: 40 }, vao('b', 80.1, 'MT', 'novo')]);
    expect(metrosDaRede(r).MT).toBeCloseTo(120.1, 9);
  });
});

describe('postesNovos', () => {
  it('conta só os postes novos', () => {
    const r = redeTeste([]);
    r.postes = [
      { id: '1', ponto: [0, 0], numero: null, novo: true, coordEscrita: null, etiqueta: null },
      { id: '2', ponto: [1, 0], numero: null, novo: false, coordEscrita: null, etiqueta: null },
    ];
    expect(postesNovos(r)).toBe(1);
  });
});

describe('validarDados', () => {
  it('CEP vazio dá amarelo que cita o CEP da sede do município', () => {
    const d = dadosVazios();
    d.rede.postes = [{ altura: 12, daN: 600, quantidade: 4 }];
    const a = validarDados(d, { postesNovos: 4, municipioKmz: null, os: null });
    const av = a.find((x) => x.codigo === 'CEP_VAZIO');
    expect(av?.nivel).toBe('amarelo');
    expect(av?.comoCorrigir).toContain('CEP da sede do município');
  });

  it('postes por tipo que não somam o total dão vermelho', () => {
    const d = dadosVazios();
    d.interessado.cep = '60000-000';
    d.rede.postes = [{ altura: 12, daN: 600, quantidade: 2 }, { altura: 11, daN: 300, quantidade: 1 }];
    const a = validarDados(d, { postesNovos: 4, municipioKmz: null, os: null });
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({
      nivel: 'vermelho',
      codigo: 'POSTES_NAO_BATEM',
      texto: 'Os postes por tipo somam 3, mas a rede nova tem 4 postes novos.',
    });
  });

  it('ligação B sem fases dá amarelo FASES_VAZIAS; com fases, não', () => {
    const d = dadosVazios();
    d.interessado.cep = '1';
    d.finalidade = { tipo: 'ligacao-b', fases: null, texto: '' };
    expect(validarDados(d, { postesNovos: 0, municipioKmz: null, os: null })).toContainEqual(expect.objectContaining({ nivel: 'amarelo', codigo: 'FASES_VAZIAS' }));
    d.finalidade.fases = 'mono';
    expect(validarDados(d, { postesNovos: 0, municipioKmz: null, os: null })).toEqual([]);
    d.finalidade = { tipo: 'extensao', fases: null, texto: '' };
    expect(validarDados(d, { postesNovos: 0, municipioKmz: null, os: null })).toEqual([]);
  });

  it('município diferente do KMZ dá amarelo; igual sem acento e minúsculo não', () => {
    const d = dadosVazios();
    d.interessado.cep = '1';
    d.obra.municipio = 'Aquiraz';
    const a = validarDados(d, { postesNovos: 0, municipioKmz: 'Eusébio', os: null });
    expect(a).toContainEqual(expect.objectContaining({ nivel: 'amarelo', codigo: 'MUNICIPIO_EDITADO' }));
    d.obra.municipio = 'eusebio';
    expect(validarDados(d, { postesNovos: 0, municipioKmz: 'Eusébio', os: null })).toEqual([]);
  });
});

describe('validarDados: relatório do GOM', () => {
  const comGom = (os: string | null, estruturas = 1) => {
    const d = dadosVazios();
    d.interessado.cep = '1';
    const item = { apartado: 1 as const, codigo: 'X', descricao: 'Y', quantidade: 1, unidade: null };
    d.gom = { nome: 'r.xls', os, estruturas: estruturas ? [item] : [], materiais: [] };
    return d;
  };
  it('OS diferente dá vermelho com as duas OS', () => {
    const a = validarDados(comGom('0000000001'), { postesNovos: 0, municipioKmz: null, os: '0000000002' });
    const x = a.find((v) => v.codigo === 'GOM_OUTRA_OS');
    expect(x?.nivel).toBe('vermelho');
    expect(x?.texto).toContain('0000000001');
    expect(x?.texto).toContain('0000000002');
  });
  it('sem OS no relatório, ou OS igual, ou sem OS do projeto: nenhum aviso', () => {
    expect(validarDados(comGom(null), { postesNovos: 0, municipioKmz: null, os: '0000000002' })).toEqual([]);
    expect(validarDados(comGom('0000000002'), { postesNovos: 0, municipioKmz: null, os: '0000000002' })).toEqual([]);
    expect(validarDados(comGom('0000000001'), { postesNovos: 0, municipioKmz: null, os: null })).toEqual([]);
  });
  it('relatório sem estrutura nem material dá amarelo', () => {
    const a = validarDados(comGom('0000000001', 0), { postesNovos: 0, municipioKmz: null, os: '0000000001' });
    expect(a).toEqual([expect.objectContaining({ nivel: 'amarelo', codigo: 'GOM_VAZIO' })]);
  });
});

describe('finalidadePadrao', () => {
  it('ligação B monofásica fala em 220 V; trifásica em 380 V', () => {
    const d = dadosVazios();
    d.finalidade = { tipo: 'ligacao-b', fases: 'mono', texto: '' };
    d.obra.endereco = 'Sítio Exemplo';
    d.obra.municipio = 'Eusébio';
    const mono = finalidadePadrao(d);
    expect(mono).toContain('monofásica');
    expect(mono).toContain('220 V');
    expect(mono).toContain('Sítio Exemplo');
    d.finalidade.fases = 'tri';
    const tri = finalidadePadrao(d);
    expect(tri).toContain('trifásica');
    expect(tri).toContain('380 V');
  });

  it('ligação B sem fases não chuta: leva o PREENCHER e não diz 220 V nem 380 V', () => {
    const d = dadosVazios();
    d.finalidade = { tipo: 'ligacao-b', fases: null, texto: '' };
    const t = finalidadePadrao(d);
    expect(t).toContain('[PREENCHER: monofásico ou trifásico]');
    expect(t).not.toContain('220 V');
    expect(t).not.toContain('380 V');
  });

  it('texto digitado vale como está', () => {
    const d = dadosVazios();
    d.finalidade = { tipo: 'ligacao-b', fases: 'mono', texto: 'Meu texto.' };
    expect(finalidadePadrao(d)).toBe('Meu texto.');
  });
});

describe('regionalSugerida', () => {
  it('Fortaleza é FORTALEZA; desconhecido dá null', () => {
    expect(regionalSugerida('Fortaleza')).toBe('FORTALEZA');
    expect(regionalSugerida('Lugar Inventado')).toBeNull();
  });
});
