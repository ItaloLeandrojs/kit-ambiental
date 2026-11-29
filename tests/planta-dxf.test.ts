import { describe, expect, it } from 'vitest';
import { gravarDxfPlanta, nomeDaImagem } from '../src/nucleo/planta-dxf.ts';
import { ESPACO_FOLHAS, FOLHA_MM, PIXELS } from '../src/regras/planta.ts';

const OS = '0000000001';

type Par = [number, string];
interface Obj {
  tipo: string;
  pares: Par[];
}

function texto(b: Uint8Array): string {
  return new TextDecoder('latin1').decode(b);
}
function pares(b: Uint8Array): Par[] {
  const l = texto(b).split('\r\n');
  const r: Par[] = [];
  for (let i = 0; i + 1 < l.length; i += 2) r.push([Number(l[i].trim()), l[i + 1]]);
  return r;
}
/** Objetos de uma seção: cada grupo 0 abre um objeto novo. */
function secao(b: Uint8Array, nome: string): Obj[] {
  const p = pares(b);
  const ini = p.findIndex((x, i) => x[0] === 0 && x[1] === 'SECTION' && p[i + 1][1] === nome);
  const fim = p.findIndex((x, i) => i > ini && x[0] === 0 && x[1] === 'ENDSEC');
  const out: Obj[] = [];
  for (const par of p.slice(ini + 2, fim)) {
    if (par[0] === 0) out.push({ tipo: par[1], pares: [] });
    else out[out.length - 1].pares.push(par);
  }
  return out;
}
const todos = (o: Obj, c: number) => o.pares.filter((x) => x[0] === c).map((x) => x[1]);
const um = (o: Obj, c: number) => todos(o, c)[0];
const num = (o: Obj, c: number, k = 0) => Number(todos(o, c)[k]);
const handle = (o: Obj) => um(o, 5);

describe('nomeDaImagem', () => {
  it('monta o nome só com o arquivo', () => {
    expect(nomeDaImagem(OS, 2)).toBe(`${OS} PLANTA GEORREFERENCIADA FOLHA 2.png`);
  });
});

describe('gravarDxfPlanta', () => {
  const dxf = gravarDxfPlanta(OS, 3);
  const entidades = secao(dxf, 'ENTITIES');
  const objetos = secao(dxf, 'OBJECTS');

  it('cabeçalho, seções e fim', () => {
    const p = pares(dxf);
    const valor = (v: string) => p.find((x, i) => x[0] === 9 && x[1] === v) && p[p.findIndex((x) => x[1] === v) + 1];
    expect(valor('$ACADVER')).toEqual([1, 'AC1015']);
    expect(valor('$INSUNITS')).toEqual([70, '4']);
    const nomes = p.filter((x, i) => x[0] === 0 && x[1] === 'SECTION').map((x) => p[p.indexOf(x) + 1][1]);
    expect(nomes).toEqual(['HEADER', 'CLASSES', 'TABLES', 'BLOCKS', 'ENTITIES', 'OBJECTS']);
    expect(p[p.length - 1]).toEqual([0, 'EOF']);
  });

  it('linhas em CRLF e texto fora do ASCII como \U+XXXX', () => {
    const t = texto(dxf);
    expect(t.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    expect(t.endsWith('\r\n')).toBe(true);
    expect([...dxf].every((c) => c < 128)).toBe(true);
    const acentuado = texto(gravarDxfPlanta('OS ção', 1));
    expect(acentuado).toContain(String.raw`OS \U+00E7\U+00E3o PLANTA`);
  });

  it('3 contornos fechados de 297 x 420, lado a lado com 20 mm de espaço', () => {
    const c = entidades.filter((e) => e.tipo === 'LWPOLYLINE');
    expect(c).toHaveLength(3);
    c.forEach((e, n) => {
      expect(num(e, 70)).toBe(1);
      expect(num(e, 90)).toBe(4);
      const xs = todos(e, 10).map(Number);
      const ys = todos(e, 20).map(Number);
      const x0 = n * (FOLHA_MM.largura + ESPACO_FOLHAS);
      expect(Math.min(...xs)).toBe(x0);
      expect(Math.max(...xs) - x0).toBe(297);
      expect(Math.min(...ys)).toBe(0);
      expect(Math.max(...ys)).toBe(420);
    });
    expect(num(c[1], 10)).toBe(317);
    expect(num(c[2], 10)).toBe(634);
  });

  it('3 IMAGE no canto do contorno, com U, V e tamanho certos e IMAGEDEF só com o nome', () => {
    const imgs = entidades.filter((e) => e.tipo === 'IMAGE');
    expect(imgs).toHaveLength(3);
    imgs.forEach((e, n) => {
      expect(num(e, 10)).toBe(n * 317);
      expect(num(e, 20)).toBe(0);
      expect(num(e, 11)).toBeCloseTo(297 / 3507, 12);
      expect(num(e, 21)).toBe(0);
      expect(num(e, 12)).toBe(0);
      expect(num(e, 22)).toBeCloseTo(420 / 4960, 12);
      expect(num(e, 13)).toBe(PIXELS.largura);
      expect(num(e, 23)).toBe(PIXELS.altura);
      expect(num(e, 70) & 1).toBe(1);
      const def = objetos.find((o) => o.tipo === 'IMAGEDEF' && handle(o) === um(e, 340))!;
      expect(def).toBeDefined();
      expect(um(def, 1)).toBe(nomeDaImagem(OS, n + 1));
      expect(um(def, 1)).not.toMatch(/[\/]/);
      expect(num(def, 10)).toBe(3507);
      expect(num(def, 20)).toBe(4960);
    });
  });

  it('dicionário de imagens, reatores e handles', () => {
    const raiz = objetos[0];
    expect(raiz.tipo).toBe('DICTIONARY');
    const dicHandle = todos(raiz, 3).indexOf('ACAD_IMAGE_DICT');
    const dic = objetos.find((o) => handle(o) === todos(raiz, 350)[dicHandle])!;
    const defs = objetos.filter((o) => o.tipo === 'IMAGEDEF');
    expect(todos(dic, 350).sort()).toEqual(defs.map(handle).sort());
    expect(todos(dic, 3).sort()).toEqual([1, 2, 3].map((n) => nomeDaImagem(OS, n)).sort());
    for (const d of defs) expect(todos(d, 330)).toContain(handle(dic));

    const imgs = entidades.filter((e) => e.tipo === 'IMAGE');
    for (const e of imgs) {
      const r = objetos.find((o) => o.tipo === 'IMAGEDEF_REACTOR' && handle(o) === um(e, 360))!;
      expect(r).toBeDefined();
      expect(um(r, 330)).toBe(handle(e));
      const def = objetos.find((o) => handle(o) === um(e, 340))!;
      expect(todos(def, 330)).toContain(handle(r));
    }

    const p = pares(dxf);
    const seed = parseInt(p[p.findIndex((x) => x[1] === '$HANDSEED') + 1][1], 16);
    const hs: string[] = [];
    let secaoAtual = '';
    p.forEach((x, i) => {
      if (x[0] === 0 && x[1] === 'SECTION') secaoAtual = p[i + 1][1];
      if (secaoAtual !== 'HEADER' && (x[0] === 5 || (x[0] === 105 && p[i - 1]?.[1] === 'DIMSTYLE'))) hs.push(x[1].toUpperCase());
    });
    expect(new Set(hs).size).toBe(hs.length);
    for (const h of hs) expect(parseInt(h, 16)).toBeLessThan(seed);
    // todo handle referenciado existe
    const existe = new Set(hs);
    existe.add('0');
    p.forEach((x, i) => {
      if ([330, 340, 350, 360].includes(x[0])) expect(existe.has(x[1].toUpperCase())).toBe(true);
    });
  });

  it('comImagens: false só tem os contornos', () => {
    const b = gravarDxfPlanta(OS, 3, false);
    expect(secao(b, 'ENTITIES').map((e) => e.tipo)).toEqual(['LWPOLYLINE', 'LWPOLYLINE', 'LWPOLYLINE']);
    const t = texto(b);
    expect(t).not.toMatch(/IMAGE|RASTERVARIABLES|ACAD_IMAGE/);
    expect(t.endsWith('EOF\r\n')).toBe(true);
  });
});
