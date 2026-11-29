// Grava na pasta dada o DXF de 2 folhas e os 2 PNG de prova (dados inventados), para abrir no CAD.
// Uso: node scripts/prova-dxf.ts <pasta>   (o Node 24 roda o TypeScript direto, por isso as importações levam .ts)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { gravarDxfPlanta, nomeDaImagem } from '../src/nucleo/planta-dxf.ts';
import { PIXELS } from '../src/regras/planta.ts';

const OS = '0000000001';
const PX_POR_METRO_300DPI = 11811;

function crc32(b: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < b.length; i++) {
    let c = (crc ^ b[i]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function pedaco(tipo: string, dados: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + dados.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, dados.length);
  for (let i = 0; i < 4; i++) out[4 + i] = tipo.charCodeAt(i);
  out.set(dados, 8);
  dv.setUint32(8 + dados.length, crc32(out.subarray(4, 8 + dados.length)));
  return out;
}

type Rgb = [number, number, number];

/** Tela RGB com desenho em blocos de pontos (fonte 5x7), para o erro de espelho/giro aparecer. */
class Tela {
  dados: Uint8Array;
  l: number;
  a: number;
  constructor(l: number, a: number, fundo: Rgb) {
    this.l = l;
    this.a = a;
    this.dados = new Uint8Array(l * a * 3);
    for (let i = 0; i < l * a; i++) this.dados.set(fundo, i * 3);
  }
  ret(x0: number, y0: number, x1: number, y1: number, cor: Rgb): void {
    for (let y = Math.max(0, y0); y < Math.min(this.a, y1); y++)
      for (let x = Math.max(0, x0); x < Math.min(this.l, x1); x++) this.dados.set(cor, (y * this.l + x) * 3);
  }
  /** Triângulo cheio apontando para cima: base em y1, ponta em y0 (y cresce para baixo). */
  seta(cx: number, y0: number, y1: number, meia: number, cor: Rgb): void {
    for (let y = y0; y < y1; y++) {
      const m = Math.round((meia * (y - y0)) / (y1 - y0));
      this.ret(cx - m, y, cx + m + 1, y + 1, cor);
    }
  }
  texto(t: string, x: number, y: number, ponto: number, cor: Rgb): void {
    let cx = x;
    for (const ch of t) {
      const g = FONTE[ch];
      if (g) for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (g[r][c] === '#') this.ret(cx + c * ponto, y + r * ponto, cx + (c + 1) * ponto, y + (r + 1) * ponto, cor);
      cx += 6 * ponto;
    }
  }
  larguraTexto(t: string, ponto: number): number {
    return t.length * 6 * ponto - ponto;
  }
  png(): Uint8Array {
    const linha = this.l * 3 + 1;
    const cru = new Uint8Array(linha * this.a);
    for (let y = 0; y < this.a; y++) cru.set(this.dados.subarray(y * this.l * 3, (y + 1) * this.l * 3), y * linha + 1);
    const ihdr = new Uint8Array(13);
    const dv = new DataView(ihdr.buffer);
    dv.setUint32(0, this.l);
    dv.setUint32(4, this.a);
    ihdr[8] = 8;
    ihdr[9] = 2;
    const phys = new Uint8Array(9);
    const dp = new DataView(phys.buffer);
    dp.setUint32(0, PX_POR_METRO_300DPI);
    dp.setUint32(4, PX_POR_METRO_300DPI);
    phys[8] = 1; // unidade: metro
    const partes = [
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      pedaco('IHDR', ihdr),
      pedaco('pHYs', phys),
      pedaco('IDAT', deflateSync(cru, { level: 6 })),
      pedaco('IEND', new Uint8Array(0)),
    ];
    const out = new Uint8Array(partes.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of partes) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }
}

const FONTE: Record<string, string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
};

function folha(n: number, fundo: Rgb): Uint8Array {
  const { largura: L, altura: A } = PIXELS;
  const preto: Rgb = [20, 20, 20];
  const t = new Tela(L, A, fundo);
  // moldura encostada nas bordas da folha
  const e = 24;
  t.ret(0, 0, L, e, preto);
  t.ret(0, A - e, L, A, preto);
  t.ret(0, 0, e, A, preto);
  t.ret(L - e, 0, L, A, preto);
  // seta para cima e CIMA no topo
  const cx = Math.floor(L / 2);
  t.seta(cx, 500, 1270, 330, preto);
  t.ret(cx - 90, 1270, cx + 91, 1870, preto);
  const pCima = 40;
  t.texto('CIMA', cx - Math.floor(t.larguraTexto('CIMA', pCima) / 2), 150, pCima, preto);
  // FOLHA n, grande, no meio
  const rotulo = `FOLHA ${n}`;
  const pFolha = 70;
  t.texto(rotulo, cx - Math.floor(t.larguraTexto(rotulo, pFolha) / 2), Math.floor(A / 2) - 250, pFolha, [190, 30, 30]);
  // ESQ no lado esquerdo e DIR no direito (assimetria)
  const pLado = 36;
  t.texto('ESQ', 120, Math.floor(A / 2) + 400, pLado, [30, 60, 190]);
  t.texto('DIR', L - 120 - t.larguraTexto('DIR', pLado), Math.floor(A / 2) + 400, pLado, [30, 130, 60]);
  // cantos marcados: quadrado cheio no canto inferior esquerdo, vazado no superior direito
  t.ret(120, A - 420, 420, A - 120, [30, 60, 190]);
  t.ret(L - 420, 120, L - 120, 420, [30, 130, 60]);
  t.ret(L - 380, 160, L - 160, 380, fundo);
  return t.png();
}

const pasta = process.argv[2];
if (!pasta) {
  console.error('Uso: node prova-dxf.mjs <pasta>');
  process.exit(1);
}
mkdirSync(pasta, { recursive: true });
const fundos: Rgb[] = [[246, 244, 232], [232, 241, 248]];
fundos.forEach((f, i) => writeFileSync(join(pasta, nomeDaImagem(OS, i + 1)), folha(i + 1, f)));
writeFileSync(join(pasta, `${OS} PLANTA GEORREFERENCIADA.dxf`), gravarDxfPlanta(OS, 2));
console.log(`Gravado em ${pasta}`);
