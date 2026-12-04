// As 3 obras reais da SOP (casos-privados/sop/<obra>): DXF original da obra, rede proposta pelo site e os passos que o
// projetista faz na tela. Tudo o que é da obra real (rodovia, km, coordenadas dos postes, medidas do processo enviado)
// fica em prova.json, fora do repositório; este arquivo e os testes só leem.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRIVADOS } from './caminhos.ts';
import { lerDxfGeometria, type TextoDxf } from '../../src/nucleo/dxf.ts';
import { marcarVao, proporRedeDxf } from '../../src/nucleo/rede.ts';
import { linhasDaPista, type Correcao } from '../../src/nucleo/sop.ts';
import type { Pt, Rede, TipoRede } from '../../src/nucleo/tipos.ts';

export const OBRAS = ['obra-travessia', 'obra-paralelismo', 'obra-transversal'] as const;
export type Obra = (typeof OBRAS)[number];
export const MALHA_SOP = join(PRIVADOS, 'malhas', 'SOP.kmz');

/** Medida esperada: valor e tolerância. falha: por que o site ainda não alcança (o teste fica como it.fails). */
export interface Medida { valor: number; tol: number; falha?: string }
/** O que o processo enviado (e a malha) dizem da obra. postes: [x, y, lado] na ordem da relação enviada. */
export interface Esperado {
  rodovia: string; tipo: string; tensao: string; lado?: string; marcados: number;
  kmIni: number; kmFim?: number; tolKm: number; kmDiverge: boolean;
  medida: string; metrosEnviado: Medida; metrosSite?: number; metrosMalha?: number;
  postes: [number, number, string][]; novos?: boolean[]; foraDaFaixa?: number[];
  /** [índice do poste, distância ao bordo enviada, tolerância] */
  distBordo?: [number, number, number][];
  /** outro DXF da mesma obra e a distância ao bordo de um poste nele */
  original?: { dxf: string; poste: number; distBordo: number; tol: number };
}
// dxf: o DXF da prova quando não é o _CAD.dxf (ex.: o CAD do processo enviado, editado depois do original)
// correcao: o que o projetista corrigiu na tela (km da tabela antiga usado no processo enviado)
export interface Prova {
  marcar: { ponto: Pt; tipo: TipoRede }[]; plataforma: number | null; dxf?: string;
  correcao?: Record<string, Correcao>; esperado: Esperado; documentos?: Documentos;
}
/**
 * T13: comparação dos documentos do site com os do processo enviado (lidos dos arquivos enviados). diferencas: por item,
 * por que o site dá outro valor de propósito (o teste prende o valor do site). shpCamposFora / kmlFora: campos do .dbf e
 * nomes do KML enviado (números trocados por #) que o site não gera de propósito, com o motivo em nota.
 */
export type ItemDocumento = 'nomes' | 'situacoes' | 'totais' | 'rodovia' | 'rev08' | 'extM';
export interface Documentos {
  diferencas?: Partial<Record<ItemDocumento, string>>;
  shpCamposFora?: string[]; kmlFora?: string[]; nota?: string; notaMetros?: string;
}
// pista: linhas das camadas que podem ser a pista no DXF (linhasDaPista), como a tela passa para ocupacoesSop
// textos: os textos do DXF (os rótulos dos postes saem deles, rotulosDosPostes)
export interface ObraCarregada { rede: Rede; prova: Prova; marcados: string[]; correcao: Record<string, Correcao>; pista: Pt[][]; textos: TextoDxf[] }

const distSeg = (p: Pt, a: Pt, b: Pt): number => {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const c = dx * dx + dy * dy;
  const t = c === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / c));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
const distVao = (p: Pt, pts: Pt[]): number => Math.min(...pts.slice(1).map((q, i) => distSeg(p, pts[i], q)));

const cache = new Map<string, ObraCarregada>();

/** prova.json da obra. */
export function lerProva(obra: Obra): Prova {
  return JSON.parse(readFileSync(join(PRIVADOS, 'sop', obra, 'prova.json'), 'utf-8'));
}

/**
 * Lê o DXF da obra (o de prova.json, o pedido em `dxf` ou o que termina em _CAD.dxf) e aplica os vãos que o projetista
 * marca na tela.
 */
export function carregarObra(obra: Obra, outroDxf?: string): ObraCarregada {
  const chave = `${obra}|${outroDxf ?? ''}`;
  const pronto = cache.get(chave);
  if (pronto) return pronto;
  const pasta = join(PRIVADOS, 'sop', obra);
  const prova = lerProva(obra);
  const dxf = outroDxf ?? prova.dxf ?? readdirSync(pasta).find((n) => n.endsWith('_CAD.dxf'));
  if (!dxf) throw new Error(`${obra}: sem DXF`);
  const geo = lerDxfGeometria(new Uint8Array(readFileSync(join(pasta, dxf))));
  let rede = proporRedeDxf(geo);
  const marcados: string[] = [];
  for (const m of prova.marcar) {
    const v = rede.vaos.reduce((b, v) => (distVao(m.ponto, v.pts) < distVao(m.ponto, b.pts) ? v : b));
    if (distVao(m.ponto, v.pts) > 2) throw new Error(`${obra}: nenhum vão perto do ponto a marcar`);
    rede = marcarVao(rede, v.id, { tipo: m.tipo, situacao: 'novo' });
    marcados.push(v.id);
  }
  const r = { rede, prova, marcados, correcao: prova.correcao ?? {}, pista: linhasDaPista(geo), textos: geo.textos };
  cache.set(chave, r);
  return r;
}
