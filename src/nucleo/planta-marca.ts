// A marca da linha de crédito da planta: diz que a planta saiu do site, com a OS, as escalas das folhas e se foi assinada.
// Formato: `<OS>/<escala1>.<escala2>.../<A ou S>/<4 hex>`; os 4 hex são o fim do FNV-1a de 32 bits do texto antes deles.
// A conferência (Tarefa 7) lê a marca no texto do PDF; verificador errado = planta tratada como feita fora do site.

export interface Marca { os: string; escalas: number[]; assinada: boolean }

import { osNoArquivo } from './planta-dxf.ts';

const enc = new TextEncoder();

/**
 * A OS como vai na marca: a de `osNoArquivo` sem nenhum espaço (sem "/", "\", controle nem espaço), porque a leitura
 * separa os campos por "/" e tira os espaços do texto do PDF. A conferência compara a OS do caso por esta mesma função.
 */
export const osDaMarca = (os: string): string => osNoArquivo(os).replace(/\s+/g, '');

function fnv1a(texto: string): number {
  let h = 0x811c9dc5;
  for (const b of enc.encode(texto)) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

const corpo = (m: Marca): string => `${m.os}/${m.escalas.join('.')}/${m.assinada ? 'A' : 'S'}/`;
const verificador = (c: string): string => fnv1a(c).toString(16).padStart(8, '0').slice(-4).toUpperCase();

/** Grava a marca com a OS limpa por `osDaMarca`: `lerMarca(gravarMarca(m))` devolve `m` com essa OS. */
export function gravarMarca(m: Marca): string {
  const c = corpo({ ...m, os: osDaMarca(m.os) });
  return c + verificador(c);
}

// "Kit Ambiental ·" com qualquer espaço no meio (o pdf.js às vezes parte o texto em pedaços)
const ANTES = new RegExp(`${[...'KitAmbiental'].join('\\s*')}\\s*·`, 'gi');
const MARCA = /^([^/]+)\/(\d+(?:\.\d+)*)?\/([AS])\/([0-9A-Fa-f]{4})/;

/** Procura `Kit Ambiental · <marca>` no texto, aceitando espaços no meio. Sem marca, ou com o verificador errado: null. */
export function lerMarca(texto: string): Marca | null {
  for (const m of texto.matchAll(ANTES)) {
    const resto = texto.slice(m.index + m[0].length, m.index + m[0].length + 400).replace(/\s+/g, '');
    const r = MARCA.exec(resto);
    if (!r) continue;
    const marca: Marca = { os: r[1], escalas: r[2] ? r[2].split('.').map(Number) : [], assinada: r[3] === 'A' };
    return verificador(corpo(marca)) === r[4].toUpperCase() ? marca : null;
  }
  return null;
}
