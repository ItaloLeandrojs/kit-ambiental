import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { juntarFat, lerBiff, lerXls } from '../src/nucleo/xls';
import { TEXTOS_GOM } from '../src/regras/textos-memorial';

// Monta registros BIFF8 à mão.
const u16 = (n: number) => [n & 255, (n >> 8) & 255];
const u32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const reg = (id: number, dados: number[]) => [...u16(id), ...u16(dados.length), ...dados];
const bof = reg(0x0809, [...u16(0x0600), ...u16(0x10), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]);
const eof = reg(0x000a, []);

// Fluxo: BOF global, BOUNDSHEET, [extras do SST], EOF global, BOF da aba, [células], EOF.
function montar(sst: number[], celulas: number[]): Uint8Array {
  const tamBound = 4 + 9; // cabeçalho + posição(4) + estado, tipo, cch, opção, nome "A"
  const antes = bof.length + tamBound + sst.length + eof.length;
  const bound = reg(0x0085, [...u32(antes), 0, 0, 1, 0, 0x41]);
  return Uint8Array.from([...bof, ...bound, ...sst, ...eof, ...bof, ...celulas, ...eof]);
}

describe('lerXls', () => {
  it('lerXls do fictício acha o cabeçalho e as quantidades', () => {
    const grade = lerXls(new Uint8Array(readFileSync('tests/dados/gom-ficticio.xls')));
    const achou = grade.some((linha) => {
      const i = linha.indexOf('Orçamento :');
      if (i < 0) return false;
      const prox = linha.slice(i + 1).find((c) => c !== null && c !== '');
      return typeof prox === 'string' && prox.startsWith('0000000001');
    });
    expect(achou).toBe(true);
    expect(grade.some((l) => l.includes(217.27))).toBe(true);
    expect(grade.some((l) => l.includes('231233'))).toBe(true);
  });

  it('texto partido entre SST e CONTINUE sai inteiro', () => {
    const texto = 'abcdefghij'.repeat(30); // 300 caracteres
    // SST: total 1, únicos 1, string com 300 chars, flag 0 (8 bits), 120 chars no SST e o resto no CONTINUE.
    const sstDados = [...u32(1), ...u32(1), ...u16(300), 0, ...[...texto.slice(0, 120)].map((c) => c.charCodeAt(0))];
    const cont = [0, ...[...texto.slice(120)].map((c) => c.charCodeAt(0))]; // byte de opção + restante
    const sst = [...reg(0x00fc, sstDados), ...reg(0x003c, cont)];
    const celula = reg(0x00fd, [...u16(0), ...u16(0), ...u16(0), ...u32(0)]);
    expect(lerBiff(montar(sst, celula))[0][0]).toBe(texto);
  });

  it('texto partido com troca de 8 para 16 bits no CONTINUE sai inteiro', () => {
    const sstDados = [...u32(1), ...u32(1), ...u16(4), 0, 0x61, 0x62];
    const cont = [1, ...u16(0x00e7), ...u16(0x0063)]; // ç c em 16 bits
    const sst = [...reg(0x00fc, sstDados), ...reg(0x003c, cont)];
    const celula = reg(0x00fd, [...u16(0), ...u16(0), ...u16(0), ...u32(0)]);
    expect(lerBiff(montar(sst, celula))[0][0]).toBe('abçc');
  });

  it('MULRK e RK viram números', () => {
    const rkInt = (n: number) => [...u32((n << 2) | 2)];
    const rkCem = (n: number) => [...u32((n << 2) | 3)]; // inteiro / 100
    const dbl = new DataView(new ArrayBuffer(8));
    dbl.setFloat64(0, 1.5);
    const alto = dbl.getUint32(0) & 0xfffffffc; // 1.5 cabe nos 30 bits altos
    const rkIeee = [...u32(alto)];
    const xf = [0, 0];
    const mulrk = reg(0x00bd, [
      ...u16(2), ...u16(0),
      ...xf, ...rkInt(7),
      ...xf, ...rkCem(12345),
      ...xf, ...rkIeee,
      ...u16(2),
    ]);
    const rk = reg(0x027e, [...u16(3), ...u16(0), ...xf, ...rkInt(-5)]);
    const g = lerBiff(montar([], [...mulrk, ...rk]));
    expect(g[2][0]).toBe(7);
    expect(g[2][1]).toBe(123.45);
    expect(g[2][2]).toBe(1.5);
    expect(g[3][0]).toBe(-5);
    expect(g[0][0]).toBeNull();
  });

  it('FORMULA com resultado texto lê o STRING seguinte', () => {
    const formulaTexto = reg(0x0006, [...u16(0), ...u16(0), ...u16(0), 0, 0, 0, 0, 0, 0, 0xff, 0xff, ...u16(0), ...u16(0), ...u16(0)]);
    const str = reg(0x0207, [...u16(2), 0, 0x68, 0x69]);
    const num = new DataView(new ArrayBuffer(8));
    num.setFloat64(0, 42.5, true);
    const formulaNum = reg(0x0006, [...u16(1), ...u16(0), ...u16(0), ...new Uint8Array(num.buffer), ...u16(0), ...u32(0), ...u16(0)]);
    const g = lerBiff(montar([], [...formulaTexto, ...str, ...formulaNum]));
    expect(g[0][0]).toBe('hi');
    expect(g[1][0]).toBe(42.5);
  });

  it('arquivo que não é OLE dá a mensagem', () => {
    expect(() => lerXls(new TextEncoder().encode('<html>'))).toThrow(TEXTOS_GOM.naoEhXls);
    expect(() => lerXls(Uint8Array.from([0x50, 0x4b, 3, 4, 0, 0, 0, 0]))).toThrow(TEXTOS_GOM.naoEhXls);
  });

  it('arquivo OLE cortado dá a mensagem', () => {
    const inteiro = new Uint8Array(readFileSync('tests/dados/gom-ficticio.xls'));
    expect(() => lerXls(inteiro.subarray(0, 1536))).toThrow(TEXTOS_GOM.naoEhXls);
  });
});

describe('lerXls não trava com arquivo estranho', () => {
  const rk = (l: number, c: number, n: number) => reg(0x027e, [...u16(l), ...u16(c), 0, 0, ...u32((n << 2) | 2)]);

  it('coluna além da 255 (fora do BIFF8) é ignorada', () => {
    const g = lerBiff(montar([], [...rk(0, 0, 1), ...rk(0, 300, 2)]));
    expect(g[0]).toEqual([1]);
  });

  it('MULRK que passa da coluna 255 não estica a grade', () => {
    const xf = [0, 0];
    const cels: number[] = [];
    for (let k = 0; k < 3; k++) cels.push(...xf, ...u32((9 << 2) | 2));
    const mulrk = reg(0x00bd, [...u16(0), ...u16(254), ...cels, ...u16(256)]);
    const g = lerBiff(montar([], mulrk));
    expect(g[0].length).toBe(256);
    expect(g[0][254]).toBe(9);
    expect(g[0][255]).toBe(9);
  });

  it('grade grande demais (célula perdida lá no fim) dá a mensagem em vez de travar', () => {
    const fluxo = montar([], [...rk(0, 0, 1), ...rk(20000, 200, 2)]); // 4 milhões de células
    expect(() => lerBiff(fluxo)).toThrow(TEXTOS_GOM.naoEhXls);
  });

  it('DIFAT repetindo o mesmo setor não faz a FAT crescer sem fim', () => {
    const tamSetor = 512;
    const bytes = new Uint8Array(512 + tamSetor * 4);
    const difat = new Array<number>(5000).fill(0);
    expect(juntarFat(difat, tamSetor, bytes)).toHaveLength(tamSetor / 4);
  });
});
