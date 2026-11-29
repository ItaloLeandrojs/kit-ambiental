import type { Celula, Grade } from './xls';
import type { DadosObra, PosteTipo } from './obra';
import { TEXTOS_GOM } from '../regras/textos-memorial';

export interface ItemGom { apartado: 1 | 3; codigo: string; descricao: string; quantidade: number; unidade: string | null }
export interface OrcamentoGom { nome: string; os: string | null; estruturas: ItemGom[]; materiais: ItemGom[] }

export const qtdTexto = (n: number): string => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });

// Texto sem espaço, sem acento e em minúsculas, para comparar títulos.
const norm = (c: Celula): string =>
  c === null ? '' : String(c).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '').toLowerCase();
const texto = (c: Celula): string => (c === null ? '' : String(c).trim());
const vazia = (c: Celula | undefined): boolean => c === undefined || c === null || String(c).trim() === '';

const inteiro = (c: Celula | undefined): number | null => {
  if (typeof c === 'number') return Number.isInteger(c) ? c : null;
  if (typeof c === 'string' && /^\s*\d+\s*$/.test(c)) return parseInt(c, 10);
  return null;
};

const numeroPtBr = (c: Celula | undefined): number | null => {
  if (typeof c === 'number') return Number.isFinite(c) ? c : null;
  if (typeof c !== 'string') return null;
  const t = c.trim().replace(/\./g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return parseFloat(t);
};

const nomeBloco = (linha: Celula[]): string | null => {
  const c = linha.find((x) => typeof x === 'string' && x.trim() !== '');
  if (typeof c !== 'string') return null;
  const t = c.trim();
  return t.startsWith('::') ? norm(t.slice(2)) : null;
};

function lerBloco(g: Grade, inicio: number, comUnidade: boolean): ItemGom[] {
  const titulos = g[inicio + 1] ?? [];
  const col = (...nomes: string[]) => titulos.findIndex((c) => nomes.includes(norm(c)));
  const cAp = col('apartado');
  const cCod = col('unidades', 'materiais');
  const cQtd = col('qtde.');
  const cUnd = comUnidade ? col('und.med.') : -1;
  if (cAp < 0 || cCod < 0 || cQtd < 0) throw new Error(TEXTOS_GOM.naoEhGom);
  const itens: ItemGom[] = [];
  for (let i = inicio + 2; i < g.length; i++) {
    const l = g[i];
    if (nomeBloco(l) !== null) break;
    const ap = inteiro(l[cAp]);
    if (ap !== 1 && ap !== 3) continue;
    const quantidade = numeroPtBr(l[cQtd]);
    if (quantidade === null) continue;
    let descricao = '';
    for (let c = cCod + 1; c < cQtd; c++) if (!vazia(l[c])) { descricao = texto(l[c]); break; }
    itens.push({
      apartado: ap,
      codigo: texto(l[cCod]),
      descricao,
      quantidade,
      unidade: comUnidade && cUnd >= 0 && !vazia(l[cUnd]) ? texto(l[cUnd]) : null,
    });
  }
  return itens;
}

function lerOs(g: Grade): string | null {
  for (const l of g) {
    const i = l.findIndex((c) => norm(c) === 'orcamento:');
    if (i < 0) continue;
    for (let j = i + 1; j < l.length; j++) {
      if (vazia(l[j])) continue;
      return /^(\d{10})\b/.exec(texto(l[j]))?.[1] ?? null;
    }
  }
  return null;
}

export function lerOrcamentoGom(g: Grade, nome: string): OrcamentoGom {
  const iUn = g.findIndex((l) => nomeBloco(l)?.startsWith('unidade'));
  const iMat = g.findIndex((l) => nomeBloco(l) === 'materiais');
  if (iUn < 0 || iMat < 0) throw new Error(TEXTOS_GOM.naoEhGom);
  return { nome, os: lerOs(g), estruturas: lerBloco(g, iUn, false), materiais: lerBloco(g, iMat, true) };
}

export function postesDoGom(o: OrcamentoGom): PosteTipo[] {
  const r: PosteTipo[] = [];
  for (const m of o.materiais) {
    if (m.apartado !== 1 || !/^POSTE/i.test(m.descricao) || /SUCATA/i.test(m.descricao)) continue;
    const x = /(\d+)\s*\/\s*([\d.]+)/.exec(m.descricao);
    if (!x) continue;
    const daN = parseInt(x[1], 10);
    const altura = parseFloat(x[2]);
    const ja = r.find((p) => p.altura === altura && p.daN === daN);
    if (ja) ja.quantidade += m.quantidade;
    else r.push({ altura, daN, quantidade: m.quantidade });
  }
  return r;
}

export function postesRetirarDoGom(o: OrcamentoGom): number {
  return o.materiais.filter((m) => m.apartado === 3 && /^POSTE/i.test(m.descricao)).reduce((s, m) => s + m.quantidade, 0);
}

// Nomes dos cabos (confirmados pelo Italo em 28/11/2026).
function nomeCabo(desc: string): { nome: string; bt: boolean } {
  const bt = /P-REU|,BT,/i.test(desc);
  const mult = /(\d)\s*X\s*(\d+)\s*[-+]\s*(\d+(?:\.\d+)?)/i.exec(desc);
  if (bt && mult) return { nome: `multiplexado ${mult[1]}x${mult[2]}+${mult[3].replace('.', ',')} mm²`, bt };
  const awg = /\b(CAA|CA),\s*(\d+(?:\/\d+)?)\s*AWG/i.exec(desc);
  if (awg) return { nome: `${awg[1].toUpperCase()} ${awg[2]} AWG`, bt };
  const mcm = /\b(CAA|CA),\s*(\d+)\b(?!\s*[/\d])/i.exec(desc);
  if (mcm) return { nome: `${mcm[1].toUpperCase()} ${mcm[2]} MCM`, bt };
  const partes = desc.split(',');
  const ultimo = partes[partes.length - 1].trim();
  const nome = partes.length > 1 && /[A-Za-z]/.test(ultimo) && /\d/.test(ultimo) ? partes.slice(0, -1).join(',').trim() : desc.trim();
  return { nome, bt };
}

const juntar = (nomes: string[]): string =>
  nomes.length <= 1 ? nomes.join('') : `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}`;

export function cabosDoGom(o: OrcamentoGom): { mt: string; bt: string } {
  const mt = new Map<string, number>();
  const bt = new Map<string, number>();
  for (const m of o.materiais) {
    if (m.apartado !== 1 || !/^(CABO|CB),/i.test(m.descricao) || /CONCEN/i.test(m.descricao)) continue;
    const { nome, bt: ehBt } = nomeCabo(m.descricao);
    const mapa = ehBt ? bt : mt;
    mapa.set(nome, (mapa.get(nome) ?? 0) + m.quantidade);
  }
  const ordenar = (mapa: Map<string, number>) => juntar([...mapa.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n));
  return { mt: ordenar(mt), bt: ordenar(bt) };
}

/** Passa o orçamento para os dados: guarda o relatório e troca postes, cabos e postes a retirar. Nada mais muda. */
export function aplicarGom(d: DadosObra, o: OrcamentoGom): void {
  d.gom = o;
  d.rede.postes = postesDoGom(o);
  const c = cabosDoGom(o);
  d.rede.caboMT = c.mt;
  d.rede.caboBT = c.bt;
  const n = postesRetirarDoGom(o);
  d.retirada.postes = n;
  if (n > 0) d.retirada.nenhuma = false;
}
