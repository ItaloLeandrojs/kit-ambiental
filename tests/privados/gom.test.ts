import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRIVADOS } from './caminhos.ts';
import { cabosDoGom, lerOrcamentoGom, postesDoGom, postesRetirarDoGom } from '../../src/nucleo/gom.ts';
import { lerXls } from '../../src/nucleo/xls.ts';
import { TEXTOS_GOM } from '../../src/regras/textos-memorial.ts';

const PASTA = join(PRIVADOS, 'gom');
const bytes = (nome: string) => new Uint8Array(readFileSync(join(PASTA, nome)));
const ler = (nome: string) => lerOrcamentoGom(lerXls(bytes(nome)), nome);
const total = (o: ReturnType<typeof ler>) => postesDoGom(o).reduce((s, p) => s + p.quantidade, 0);

describe.skipIf(!existsSync(PASTA))('relatórios de gestão da obra reais', () => {
  it('gom-mt-real: contagens, postes, retirada e cabos', () => {
    const o = ler('gom-mt-real.xls');
    expect(o.os).toMatch(/^\d{10}$/);
    expect(o.estruturas.filter((i) => i.apartado === 1)).toHaveLength(11);
    expect(o.estruturas.filter((i) => i.apartado === 3)).toHaveLength(2);
    expect(o.materiais.filter((i) => i.apartado === 1)).toHaveLength(6);
    expect(o.materiais.filter((i) => i.apartado === 3)).toHaveLength(1);
    expect(postesDoGom(o)).toEqual([{ altura: 12, daN: 600, quantidade: 6 }]);
    expect(postesRetirarDoGom(o)).toBe(2);
    expect(cabosDoGom(o)).toEqual({ mt: 'CAA 1/0 AWG', bt: '' });
  });

  it('gom-mt-grande: 105 postes novos, 36 a retirar, três cabos MT', () => {
    const o = ler('gom-mt-grande.xls');
    expect(o.os).toBeNull();
    expect(total(o)).toBe(105);
    expect(postesRetirarDoGom(o)).toBe(36);
    expect(cabosDoGom(o).mt).toBe('CAA 266 MCM, CAA 1/0 AWG e CAA 4 AWG');
  });

  it('gom-bt-2postes', () => {
    const o = ler('gom-bt-2postes.xls');
    expect(o.os).toBeNull();
    expect(postesDoGom(o)).toEqual([{ altura: 9, daN: 300, quantidade: 2 }]);
    expect(postesRetirarDoGom(o)).toBe(0);
    expect(cabosDoGom(o).bt).toBe('multiplexado 3x35+54,6 mm²');
  });

  it('gom-bt-1poste', () => {
    const o = ler('gom-bt-1poste.xls');
    expect(o.os).toMatch(/^\d{10}$/);
    expect(postesDoGom(o)).toEqual([{ altura: 12, daN: 600, quantidade: 1 }]);
    expect(postesRetirarDoGom(o)).toBe(1);
  });

  it('gom-mt-pequena', () => {
    const o = ler('gom-mt-pequena.xls');
    expect(o.os).toBeNull();
    expect(postesDoGom(o)).toEqual([{ altura: 12, daN: 600, quantidade: 1 }]);
    expect(cabosDoGom(o).mt).toBe('CAA 4 AWG');
  });

  it('estudo-tecnico (HTML renomeado) não é XLS', () => {
    expect(() => lerXls(bytes('estudo-tecnico.xls'))).toThrow(TEXTOS_GOM.naoEhXls);
  });

  it('fiscalizacao (outro relatório) lê como XLS mas não é o GOM', () => {
    const g = lerXls(bytes('fiscalizacao.xls'));
    expect(() => lerOrcamentoGom(g, 'fiscalizacao.xls')).toThrow(TEXTOS_GOM.naoEhGom);
  });
});
