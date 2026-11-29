import { TEXTOS_GOM } from '../regras/textos-memorial';

export type Celula = string | number | null;
export type Grade = Celula[][]; // [linha][coluna], base 0

// ---------- Contêiner OLE2 (CFB) ----------

const ASSINATURA_OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const FIM_CADEIA = 0xfffffffe;

const dv = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

// Segue uma cadeia de setores numa tabela (FAT ou mini-FAT) e junta os pedaços.
function seguirCadeia(inicio: number, tabela: number[], pedaco: (n: number) => Uint8Array): Uint8Array {
  const partes: Uint8Array[] = [];
  const vistos = new Set<number>();
  for (let s = inicio; s < FIM_CADEIA && !vistos.has(s) && s < tabela.length; s = tabela[s]) {
    vistos.add(s);
    partes.push(pedaco(s));
  }
  const total = partes.reduce((a, p) => a + p.length, 0);
  const saida = new Uint8Array(total);
  let pos = 0;
  for (const p of partes) { saida.set(p, pos); pos += p.length; }
  return saida;
}

// Junta a FAT a partir da lista DIFAT. Setor repetido entra uma vez só e a FAT nunca passa do que o
// arquivo comporta (uma entrada por setor), para um arquivo estranho não fazer a lista crescer sem fim.
export function juntarFat(difat: number[], tamSetor: number, bytes: Uint8Array): number[] {
  const fat: number[] = [];
  const vistos = new Set<number>();
  const limite = bytes.length / 4;
  for (const s of difat) {
    if (s >= FIM_CADEIA || vistos.has(s) || 512 + (s + 1) * tamSetor > bytes.length) continue;
    vistos.add(s);
    const d = new DataView(bytes.buffer, bytes.byteOffset + 512 + s * tamSetor, tamSetor);
    for (let i = 0; i < tamSetor / 4; i++) fat.push(d.getUint32(i * 4, true));
    if (fat.length > limite) break;
  }
  return fat;
}

// Devolve o fluxo "Workbook" (ou "Book") do arquivo OLE2, ou null se não for OLE2 com esse fluxo.
function fluxoWorkbook(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 512 || ASSINATURA_OLE.some((v, i) => bytes[i] !== v)) return null;
  const h = dv(bytes);
  const tamSetor = 1 << h.getUint16(0x1e, true);
  const tamMini = 1 << h.getUint16(0x20, true);
  const corte = h.getUint32(0x38, true);
  if (tamSetor < 128 || tamSetor > 65536) return null;
  const setor = (n: number) => bytes.subarray(512 + n * tamSetor, 512 + (n + 1) * tamSetor);
  const cabe = (n: number) => 512 + (n + 1) * tamSetor <= bytes.length;

  // DIFAT: 109 entradas no cabeçalho e depois uma cadeia de setores.
  const difat: number[] = [];
  for (let i = 0; i < 109; i++) difat.push(h.getUint32(0x4c + i * 4, true));
  let proxDifat = h.getUint32(0x44, true);
  const vistosDifat = new Set<number>();
  while (proxDifat < FIM_CADEIA && !vistosDifat.has(proxDifat) && cabe(proxDifat)) {
    vistosDifat.add(proxDifat);
    const d = dv(setor(proxDifat));
    const n = tamSetor / 4 - 1;
    for (let i = 0; i < n; i++) difat.push(d.getUint32(i * 4, true));
    proxDifat = d.getUint32(n * 4, true);
  }

  const fat = juntarFat(difat, tamSetor, bytes);
  const setorSeguro = (n: number) => (cabe(n) ? setor(n) : new Uint8Array(0));

  const diretorio = seguirCadeia(h.getUint32(0x30, true), fat, setorSeguro);
  const dd = dv(diretorio);
  let raizInicio = FIM_CADEIA;
  let alvo: { inicio: number; tam: number } | null = null;
  for (let i = 0; i + 128 <= diretorio.length; i += 128) {
    const tipo = diretorio[i + 0x42];
    const tamNome = dd.getUint16(i + 0x40, true);
    let nome = '';
    for (let k = 0; k + 2 <= Math.min(tamNome, 64) - 2; k += 2) nome += String.fromCharCode(dd.getUint16(i + k, true));
    const inicio = dd.getUint32(i + 0x74, true);
    const tam = dd.getUint32(i + 0x78, true);
    if (tipo === 5) raizInicio = inicio;
    else if (tipo === 2 && (nome.toLowerCase() === 'workbook' || nome.toLowerCase() === 'book') && !alvo) alvo = { inicio, tam };
  }
  if (!alvo) return null;

  if (alvo.tam >= corte) return seguirCadeia(alvo.inicio, fat, setorSeguro).subarray(0, alvo.tam);

  // Fluxo pequeno: vive no mini-stream (guardado na cadeia da entrada raiz) e usa a mini-FAT.
  const miniStream = seguirCadeia(raizInicio, fat, setorSeguro);
  const miniFatBytes = seguirCadeia(h.getUint32(0x3c, true), fat, setorSeguro);
  const mf = dv(miniFatBytes);
  const miniFat: number[] = [];
  for (let i = 0; i + 4 <= miniFatBytes.length; i += 4) miniFat.push(mf.getUint32(i, true));
  const mini = (n: number) => miniStream.subarray(n * tamMini, (n + 1) * tamMini);
  return seguirCadeia(alvo.inicio, miniFat, mini).subarray(0, alvo.tam);
}

// ---------- BIFF8 ----------

const R_BOF = 0x0809, R_EOF = 0x000a, R_BOUNDSHEET = 0x0085, R_SST = 0x00fc, R_CONTINUE = 0x003c;
const R_LABELSST = 0x00fd, R_LABEL = 0x0204, R_NUMBER = 0x0203, R_RK = 0x027e, R_MULRK = 0x00bd;
const R_FORMULA = 0x0006, R_STRING = 0x0207, R_CODEPAGE = 0x0042;

const ULTIMA_COLUNA = 255, ULTIMA_LINHA = 65535; // limites de uma aba BIFF8
const TETO_CELULAS = 2_000_000;

interface Registro { id: number; chunks: Uint8Array[]; pos: number }

// Lê os registros do fluxo; cada CONTINUE é colado ao registro anterior como mais um pedaço.
function lerRegistros(fluxo: Uint8Array): Registro[] {
  const saida: Registro[] = [];
  const d = dv(fluxo);
  let pos = 0;
  while (pos + 4 <= fluxo.length) {
    const id = d.getUint16(pos, true);
    const tam = d.getUint16(pos + 2, true);
    const dados = fluxo.subarray(pos + 4, pos + 4 + tam);
    if (id === R_CONTINUE && saida.length) saida[saida.length - 1].chunks.push(dados);
    else saida.push({ id, chunks: [dados], pos });
    pos += 4 + tam;
  }
  return saida;
}

const latin1 = (b: Uint8Array): string => {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return s;
};

// Leitor de texto Unicode do BIFF8, que atravessa os pedaços CONTINUE (cada pedaço novo no meio dos
// caracteres começa com um byte de opção que diz se o resto é de 8 ou de 16 bits).
class Leitor {
  private ci = 0;
  private off = 0;
  private chunks: Uint8Array[];
  private oitoBits: (b: Uint8Array) => string;
  constructor(chunks: Uint8Array[], oitoBits: (b: Uint8Array) => string) {
    this.chunks = chunks;
    this.oitoBits = oitoBits;
  }

  // Pula pedaços esgotados; false se acabou tudo.
  private avanca(): boolean {
    while (this.ci < this.chunks.length && this.off >= this.chunks[this.ci].length) { this.ci++; this.off = 0; }
    return this.ci < this.chunks.length;
  }
  get fim() { return !this.avanca(); }
  u8(): number { return this.avanca() ? this.chunks[this.ci][this.off++] : 0; }
  u16(): number { return this.u8() | (this.u8() << 8); }
  u32(): number { return (this.u16() | (this.u16() << 16)) >>> 0; }
  pula(n: number) {
    while (n > 0 && this.avanca()) {
      const k = Math.min(n, this.chunks[this.ci].length - this.off);
      this.off += k;
      n -= k;
    }
  }

  private caracteres(cch: number, largo: boolean): string {
    let s = '';
    let primeiro = true;
    while (cch > 0) {
      if (!this.avanca()) break;
      // Início de um pedaço de continuação no meio do texto: vem o byte de opção.
      if (!primeiro && this.off === 0) largo = (this.u8() & 1) === 1;
      primeiro = false;
      const pedaco = this.chunks[this.ci];
      const bytesPorCar = largo ? 2 : 1;
      const k = Math.min(cch, Math.floor((pedaco.length - this.off) / bytesPorCar));
      if (k <= 0) { this.off = pedaco.length; continue; }
      const parte = pedaco.subarray(this.off, this.off + k * bytesPorCar);
      if (largo) {
        for (let i = 0; i < k; i++) s += String.fromCharCode(parte[2 * i] | (parte[2 * i + 1] << 8));
      } else s += this.oitoBits(parte);
      this.off += k * bytesPorCar;
      cch -= k;
    }
    return s;
  }

  // String no formato "cch (2 bytes) + opções + caracteres" (SST, LABEL, STRING).
  stringUnicode(): string {
    const cch = this.u16();
    const op = this.u8();
    const nRuns = op & 8 ? this.u16() : 0;
    const tamExt = op & 4 ? this.u32() : 0;
    const texto = this.caracteres(cch, (op & 1) === 1);
    this.pula(nRuns * 4 + tamExt);
    return texto;
  }
}

function decodificadorDe(paginaCodigo: number): (b: Uint8Array) => string {
  if (paginaCodigo === 1252 || paginaCodigo === 0) return latin1;
  try {
    const td = new TextDecoder(`windows-${paginaCodigo}`);
    return (b) => td.decode(b);
  } catch {
    return latin1;
  }
}

function rkParaNumero(rk: number): number {
  let v: number;
  if (rk & 2) v = (rk | 0) >> 2; // inteiro de 30 bits com sinal
  else {
    const b = new DataView(new ArrayBuffer(8));
    b.setUint32(4, (rk & 0xfffffffc) >>> 0, true); // 30 bits altos do double
    v = b.getFloat64(0, true);
  }
  return rk & 1 ? v / 100 : v;
}

// Lê a primeira aba de um fluxo Workbook BIFF8 já tirado do OLE.
export function lerBiff(fluxo: Uint8Array): Grade {
  const regs = lerRegistros(fluxo);
  const d = (r: Registro) => dv(r.chunks[0]);

  let paginaCodigo = 1252;
  let posAba = -1;
  for (const r of regs) {
    if (r.id === R_CODEPAGE && r.chunks[0].length >= 2) paginaCodigo = d(r).getUint16(0, true);
    else if (r.id === R_BOUNDSHEET && posAba < 0 && r.chunks[0].length >= 4) posAba = d(r).getUint32(0, true);
  }
  const dec8 = decodificadorDe(paginaCodigo);

  const sst: string[] = [];
  const regSst = regs.find((r) => r.id === R_SST);
  if (regSst) {
    const l = new Leitor(regSst.chunks, latin1); // no SST os textos de 8 bits são sempre latin1
    l.u32();
    const unicos = l.u32();
    for (let i = 0; i < unicos && !l.fim; i++) sst.push(l.stringUnicode());
  }

  const celulas = new Map<string, Celula>();
  let maxL = -1, maxC = -1;
  const poe = (l: number, c: number, v: Celula) => {
    if (c > ULTIMA_COLUNA || l > ULTIMA_LINHA) return; // fora do que o BIFF8 permite: lixo
    celulas.set(`${l},${c}`, v);
    if (l > maxL) maxL = l;
    if (c > maxC) maxC = c;
  };

  const ini = regs.findIndex((r) => r.pos === posAba && r.id === R_BOF);
  let formulaPendente: [number, number] | null = null;
  let profundidade = 0;
  for (let i = ini < 0 ? regs.length : ini; i < regs.length; i++) {
    const r = regs[i];
    const dados = r.chunks[0];
    if (r.id === R_BOF) { profundidade++; continue; }
    if (r.id === R_EOF) { if (--profundidade <= 0) break; continue; }
    if (profundidade !== 1) continue;
    const x = d(r);
    switch (r.id) {
      case R_LABELSST:
        if (dados.length >= 10) {
          const s = sst[x.getUint32(6, true)];
          if (s !== undefined) poe(x.getUint16(0, true), x.getUint16(2, true), s);
        }
        break;
      case R_LABEL:
        if (dados.length >= 8) {
          poe(x.getUint16(0, true), x.getUint16(2, true), new Leitor([dados.subarray(6), ...r.chunks.slice(1)], dec8).stringUnicode());
        }
        break;
      case R_NUMBER:
        if (dados.length >= 14) poe(x.getUint16(0, true), x.getUint16(2, true), x.getFloat64(6, true));
        break;
      case R_RK:
        if (dados.length >= 10) poe(x.getUint16(0, true), x.getUint16(2, true), rkParaNumero(x.getUint32(6, true)));
        break;
      case R_MULRK: {
        const linha = x.getUint16(0, true);
        const col0 = x.getUint16(2, true);
        if (dados.length < 6) break;
        const n = Math.floor((dados.length - 6) / 6);
        for (let k = 0; k < n; k++) poe(linha, col0 + k, rkParaNumero(x.getUint32(4 + k * 6 + 2, true)));
        break;
      }
      case R_FORMULA: {
        if (dados.length < 14) break;
        const linha = x.getUint16(0, true), col = x.getUint16(2, true);
        if (dados[12] === 0xff && dados[13] === 0xff) {
          if (dados[6] === 0) formulaPendente = [linha, col]; // texto: vem no registro STRING seguinte
          else if (dados[6] === 1) poe(linha, col, dados[8]); // lógico
        } else poe(linha, col, x.getFloat64(6, true));
        break;
      }
      case R_STRING:
        if (formulaPendente) {
          poe(formulaPendente[0], formulaPendente[1], new Leitor(r.chunks, dec8).stringUnicode());
          formulaPendente = null;
        }
        break;
    }
  }

  // Uma célula perdida lá no fim montaria uma grade enorme e travaria a tela: recusa o arquivo.
  if ((maxL + 1) * (maxC + 1) > TETO_CELULAS) throw new Error(TEXTOS_GOM.naoEhXls);
  const grade: Grade = [];
  for (let l = 0; l <= maxL; l++) {
    const linha: Celula[] = [];
    for (let c = 0; c <= maxC; c++) linha.push(celulas.get(`${l},${c}`) ?? null);
    grade.push(linha);
  }
  return grade;
}

// Lê a primeira aba de um .xls (Excel 97-2003).
export function lerXls(bytes: Uint8Array): Grade {
  try {
    const fluxo = fluxoWorkbook(bytes);
    // BOF no começo e versão BIFF8 (0x0600): os BIFF antigos não têm o formato de texto lido aqui.
    if (!fluxo || fluxo.length < 8 || dv(fluxo).getUint16(0, true) !== R_BOF || dv(fluxo).getUint16(4, true) !== 0x0600) {
      throw new Error(TEXTOS_GOM.naoEhXls);
    }
    return lerBiff(fluxo);
  } catch {
    throw new Error(TEXTOS_GOM.naoEhXls); // arquivo cortado ou corrompido
  }
}
