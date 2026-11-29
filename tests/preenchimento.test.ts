import { describe, it, expect } from 'vitest';
import {
  gravarPreenchimento, lerPreenchimento, listaPreenchimentos, apagarPreenchimento,
  MAX_PREENCHIMENTOS, type Preenchimento, type ArmazemPreenchimento,
} from '../src/tela/preenchimento';
import type { CasoSalvo } from '../src/nucleo/caso-salvo';

function armazemEmMemoria(): ArmazemPreenchimento & { dados: Map<string, unknown> } {
  const dados = new Map<string, unknown>();
  return {
    dados,
    guardar: async (k, v) => { dados.set(k, v); },
    ler: async (k) => dados.get(k),
    apagar: async (k) => { dados.delete(k); },
  };
}

function preenchimento(os: string, guardadoEm = 1): Preenchimento {
  return {
    versao: 1, os, guardadoEm,
    caso: { versao: 1, os } as unknown as CasoSalvo,
    projeto: { nome: 'obra.dxf', bytes: new Uint8Array([1, 2, 3]) },
    imagens: [{ nome: 'Figura 1.jpg', bytes: new Uint8Array([4, 5]) }],
    escolhas: [[1, 'a.jpg']],
    soltos: [{ nome: 'x.pdf', bytes: new Uint8Array([6]), papel: null }],
  };
}

const oss = (l: { os: string }[]) => l.map((i) => i.os);

describe('preenchimento por OS', () => {
  it('grava e lê de volta igual', async () => {
    const a = armazemEmMemoria();
    const p = preenchimento('0000000001');
    await gravarPreenchimento(a, p);
    expect(await lerPreenchimento(a, '0000000001')).toEqual(p);
  });

  it('lista mais nova primeiro, sem repetir OS', async () => {
    const a = armazemEmMemoria();
    await gravarPreenchimento(a, preenchimento('1'));
    await gravarPreenchimento(a, preenchimento('2'));
    const l = await gravarPreenchimento(a, preenchimento('1'));
    expect(oss(l)).toEqual(['1', '2']);
    expect(oss(await listaPreenchimentos(a))).toEqual(['1', '2']);
  });

  it('passou de 5, sai a mais antiga', async () => {
    const a = armazemEmMemoria();
    let l: { os: string }[] = [];
    for (let i = 1; i <= 6; i++) l = await gravarPreenchimento(a, preenchimento(String(i)));
    expect(MAX_PREENCHIMENTOS).toBe(5);
    expect(oss(l)).toEqual(['6', '5', '4', '3', '2']);
    expect(await lerPreenchimento(a, '1')).toBeNull();
    expect(a.dados.has('preenchimento:1')).toBe(false);
  });

  it('apagar tira da lista e do armazém', async () => {
    const a = armazemEmMemoria();
    await gravarPreenchimento(a, preenchimento('1'));
    await gravarPreenchimento(a, preenchimento('2'));
    const l = await apagarPreenchimento(a, '1');
    expect(oss(l)).toEqual(['2']);
    expect(a.dados.has('preenchimento:1')).toBe(false);
    expect(await lerPreenchimento(a, '1')).toBeNull();
  });

  it('guardado estragado vira null', async () => {
    const a = armazemEmMemoria();
    a.dados.set('preenchimento:9', { ...preenchimento('9'), versao: 2 });
    a.dados.set('preenchimento:8', { versao: 1, projeto: { nome: 'x', bytes: 'texto' } });
    expect(await lerPreenchimento(a, '9')).toBeNull();
    expect(await lerPreenchimento(a, '8')).toBeNull();
    expect(a.dados.has('preenchimento:9')).toBe(true);
    expect(a.dados.has('preenchimento:8')).toBe(true);
  });

  it('lista estragada vira vazia', async () => {
    const a = armazemEmMemoria();
    a.dados.set('preenchimentos', 'lixo');
    expect(await listaPreenchimentos(a)).toEqual([]);
  });

  it('armazém que falha: gravarPreenchimento rejeita', async () => {
    const a = armazemEmMemoria();
    a.guardar = async () => { throw new Error('cheio'); };
    await expect(gravarPreenchimento(a, preenchimento('1'))).rejects.toThrow('cheio');
  });
});
