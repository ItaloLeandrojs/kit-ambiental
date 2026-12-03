import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRIVADOS } from './caminhos.ts';
import { lerDxfGeometria } from '../../src/nucleo/dxf.ts';
import { G } from '../../src/nucleo/geom.ts';
import { metrosDoVao, proporRedeDxf, redeNova } from '../../src/nucleo/rede.ts';

const PASTA = join(PRIVADOS, 'dxf');
const ler = (nome: string) => lerDxfGeometria(new Uint8Array(readFileSync(join(PASTA, `${nome}.dxf`))));
const metros = (r: ReturnType<typeof redeNova>) => r.reduce((s, v) => s + G.comprimento(G.linha(v.pts)), 0);

describe.skipIf(!existsSync(PASTA))('proposta da rede nos DXFs reais', () => {
  it('mt-trafo: a soma dos vãos MT novos fica entre 2.178 e 2.185 m', () => {
    const r = proporRedeDxf(ler('mt-trafo'));
    const mt = metros(redeNova(r).filter((v) => v.tipo === 'MT'));
    expect(mt).toBeGreaterThanOrEqual(2178);
    expect(mt).toBeLessThanOrEqual(2185);
  });

  it('bt-8-postes: vãos BT novos = textos que começam com (1)AM035', () => {
    const d = ler('bt-8-postes');
    const textos = d.textos.filter((t) => (t.linhas[0] ?? '').startsWith('(1)AM035')).length;
    const bt = redeNova(proporRedeDxf(d)).filter((v) => v.tipo === 'BT').length;
    expect(bt).toBe(textos);
  });

  it('bt-1-poste: um só poste novo', () => {
    const r = proporRedeDxf(ler('bt-1-poste'));
    expect(r.postes.filter((p) => p.novo)).toHaveLength(1);
  });
});

// números aprovados pelo Italo em 02/12/2026 (RELATORIO-LEITURA-REDE, fora do repo)
const somaM = (vs: { pts: unknown }[]) => Math.round((vs as Parameters<typeof metrosDoVao>[0][]).reduce((s, v) => s + metrosDoVao(v), 0) * 10) / 10;

describe.skipIf(!existsSync(join(PASTA, 'fora-padrao-a.dxf')))('leitura da rede nas obras com rede fora do padrão (02/12/2026)', () => {
  it('fora-padrao-a: rede da CABOMT entra poste a poste, 6 vãos MT existentes, 322,6 m, sem rede nova nela', () => {
    const r = proporRedeDxf(ler('fora-padrao-a'));
    const cabo = r.vaos.filter((v) => v.camada === 'CABOMT');
    expect(cabo).toHaveLength(6);
    expect(cabo.every((v) => v.tipo === 'MT' && v.situacao === 'existente' && v.foraDoPadrao)).toBe(true);
    expect(somaM(cabo)).toBe(322.6);
  }, 30_000); // DXF de 125 MB

  it('fora-padrao-b: travessia de 205 m nova, diagonal de 249 m retirada, 14 trocas e a rua da camada POSTE', () => {
    const r = proporRedeDxf(ler('fora-padrao-b'));
    const ms = (v: Parameters<typeof metrosDoVao>[0]) => Math.round(metrosDoVao(v) * 10) / 10;
    expect(r.vaos.filter((v) => v.camada === 'CABOMT' && v.situacao === 'novo' && v.tipo === 'MT').map(ms)).toContain(205);
    expect(r.vaos.filter((v) => v.situacao === 'retirado' && v.tipo === 'MT').map(ms)).toContain(249);
    const trocas = r.vaos.filter((v) => v.situacao === 'troca');
    expect(trocas).toHaveLength(14);
    expect(trocas.filter((v) => v.tipo === 'BT')).toHaveLength(9);
    expect(r.vaos.filter((v) => v.camada === 'POSTE' && v.foraDoPadrao)).toHaveLength(19);
    const nova = redeNova(r);
    expect(nova).toHaveLength(10);
    expect(somaM(nova)).toBe(442.4);
  }, 30_000);
});
