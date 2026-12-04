// O que o projetista guarda UMA vez neste navegador para o processo da SOP: ART, Word modelo do requerimento,
// Planilha Rev.08 modelo, os dados dele e o validador de cada regional. Só no IndexedDB, nunca no repositório.
import { apagar, gravar, ler } from './armazem.ts';
import type { Projetista } from '../nucleo/requerimento.ts';
import type { Regional } from '../nucleo/obra.ts';

export interface ArquivoGuardado { nome: string; bytes: Uint8Array }

export interface GuardadosSop {
  art: ArquivoGuardado | null; // PDF
  requerimento: ArquivoGuardado | null; // DOCX modelo
  planilhaRev08: ArquivoGuardado | null; // XLSM modelo
  projetista: Projetista | null;
  validadores: Partial<Record<Regional, string>>;
}

export const CHAVES_SOP: Record<keyof GuardadosSop, string> = {
  art: 'sop-art',
  requerimento: 'sop-requerimento',
  planilhaRev08: 'sop-planilha-rev08',
  projetista: 'sop-projetista',
  validadores: 'sop-validadores',
};

export const guardadosVazios = (): GuardadosSop => ({ art: null, requerimento: null, planilhaRev08: null, projetista: null, validadores: {} });

export interface ArmazemSop {
  ler(chave: string): Promise<unknown>;
  gravar(chave: string, valor: unknown): Promise<void>;
  apagar(chave: string): Promise<void>;
}
const ARMAZEM: ArmazemSop = { ler, gravar, apagar };

const ehObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const ehTexto = (x: unknown): x is string => typeof x === 'string';
const arquivo = (x: unknown): ArquivoGuardado | null =>
  ehObjeto(x) && ehTexto(x.nome) && x.bytes instanceof Uint8Array ? { nome: x.nome, bytes: x.bytes } : null;
const projetista = (x: unknown): Projetista | null =>
  ehObjeto(x) && ehTexto(x.nome) && ehTexto(x.telefone) && ehTexto(x.email) ? { nome: x.nome, telefone: x.telefone, email: x.email } : null;
const validadores = (x: unknown): Partial<Record<Regional, string>> => {
  if (!ehObjeto(x)) return {};
  const v: Partial<Record<Regional, string>> = {};
  for (const [k, t] of Object.entries(x)) if (ehTexto(t)) v[k as Regional] = t;
  return v;
};

/** Lê tudo o que está guardado; o que falta ou veio com outra forma vira vazio. */
export async function lerGuardadosSop(a: ArmazemSop = ARMAZEM): Promise<GuardadosSop> {
  const [art, req, pla, pro, val] = await Promise.all([
    a.ler(CHAVES_SOP.art), a.ler(CHAVES_SOP.requerimento), a.ler(CHAVES_SOP.planilhaRev08), a.ler(CHAVES_SOP.projetista), a.ler(CHAVES_SOP.validadores),
  ]);
  return { art: arquivo(art), requerimento: arquivo(req), planilhaRev08: arquivo(pla), projetista: projetista(pro), validadores: validadores(val) };
}

/** Guarda um item (null apaga). Rejeita se o navegador não gravou, para a tela avisar. */
export async function guardarSop<K extends keyof GuardadosSop>(k: K, v: GuardadosSop[K], a: ArmazemSop = ARMAZEM): Promise<void> {
  if (v === null) await a.apagar(CHAVES_SOP[k]);
  else await a.gravar(CHAVES_SOP[k], v);
}
