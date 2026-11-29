// Preenchimento de uma OS guardado no navegador: o formulário inteiro (caso + arquivos) por OS,
// até 5 OS, a mais nova primeiro. Funciona sobre qualquer armazém com guardar/ler/apagar.
import type { CasoSalvo } from '../nucleo/caso-salvo';
import type { ImagemSolta } from '../nucleo/figuras';
import type { ArquivoSolto } from '../nucleo/kit';
import type { Armazem } from './estado';

export interface Preenchimento {
  versao: 1;
  os: string;
  guardadoEm: number;
  caso: CasoSalvo;
  projeto: { nome: string; bytes: Uint8Array };
  imagens: ImagemSolta[];
  escolhas: [number, string][];
  soltos: ArquivoSolto[];
}

export interface ItemLista { os: string; guardadoEm: number }

export type ArmazemPreenchimento = Armazem & { apagar(chave: string): Promise<void> };

export const MAX_PREENCHIMENTOS = 5;

const CHAVE_LISTA = 'preenchimentos';
const chaveDe = (os: string): string => `preenchimento:${os}`;

export async function listaPreenchimentos(a: ArmazemPreenchimento): Promise<ItemLista[]> {
  const v = await a.ler(CHAVE_LISTA);
  if (!Array.isArray(v)) return [];
  return v.filter(
    (i): i is ItemLista => !!i && typeof i === 'object' && typeof (i as ItemLista).os === 'string' && typeof (i as ItemLista).guardadoEm === 'number',
  );
}

/** Grava o preenchimento, põe a OS no topo da lista e apaga as que passarem de 5. Rejeita se o armazém rejeitar. */
export async function gravarPreenchimento(a: ArmazemPreenchimento, p: Preenchimento): Promise<ItemLista[]> {
  await a.guardar(chaveDe(p.os), p);
  const antiga = await listaPreenchimentos(a);
  const todas = [{ os: p.os, guardadoEm: p.guardadoEm }, ...antiga.filter((i) => i.os !== p.os)];
  const lista = todas.slice(0, MAX_PREENCHIMENTOS);
  await a.guardar(CHAVE_LISTA, lista);
  for (const fora of todas.slice(MAX_PREENCHIMENTOS)) await a.apagar(chaveDe(fora.os));
  return lista;
}

const ehLista = (v: unknown): v is unknown[] => Array.isArray(v);

/** `null` se não existe ou a forma não confere. */
export async function lerPreenchimento(a: ArmazemPreenchimento, os: string): Promise<Preenchimento | null> {
  const v = (await a.ler(chaveDe(os))) as Partial<Preenchimento> | null | undefined;
  if (!v || typeof v !== 'object') return null;
  if (v.versao !== 1) return null;
  if (typeof v.os !== 'string' || typeof v.guardadoEm !== 'number') return null;
  if (!v.caso || typeof v.caso !== 'object' || typeof v.caso.os !== 'string') return null;
  if (!v.projeto || typeof v.projeto.nome !== 'string' || !(v.projeto.bytes instanceof Uint8Array)) return null;
  if (!ehLista(v.imagens) || !ehLista(v.escolhas) || !ehLista(v.soltos)) return null;
  return v as Preenchimento;
}

export async function apagarPreenchimento(a: ArmazemPreenchimento, os: string): Promise<ItemLista[]> {
  await a.apagar(chaveDe(os));
  const lista = (await listaPreenchimentos(a)).filter((i) => i.os !== os);
  await a.guardar(CHAVE_LISTA, lista);
  return lista;
}
