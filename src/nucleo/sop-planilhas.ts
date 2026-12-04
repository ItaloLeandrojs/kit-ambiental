// Planilhas que a SOP pede junto do processo: relação dos postes e quadro de distribuição de rede.
// Os modelos (public/modelos) são formulários vazios; aqui só se escrevem os valores, sem mexer no estilo.
import { abrirXlsx, gravarCelulas, gravarXlsx, type Valor } from './xlsx.ts';
import type { OcupacaoSop, PosteSop } from './sop.ts';
import { kmTexto, metrosDosDocumentos } from './sop.ts';
import { DIST_MIN_PLATAFORMA, QUADRO_TIPO } from '../regras/sop.ts';

const t = (v: string): Valor => ({ t: 'texto', v });
const n = (v: number): Valor => ({ t: 'numero', v });
const arredonda2 = (v: number): number => Math.round(v * 100) / 100;

const TIPO_RELACAO = { paralelismo: 'PARALELISMO', transversal: 'OCUPAÇÃO TRANSVERSAL' } as const;
// estilos (s) do modelo public/modelos/sop-relacao-postes.xlsx: 4 = célula com borda; 5 = com borda e 0,00; 6 = rodapé
const ESTILO_POSTE = '4', ESTILO_DIST = '5', ESTILO_RODAPE = '6';
const REDE_QUADRO ={ BT: 'BAIXA TENSÃO', MT: 'MÉDIA TENSÃO' } as const;

/**
 * Relação dos postes (como a obra de paralelismo foi enviada): linha 2 = cabeçalho do modelo, um poste por linha a
 * partir da linha 3, depois a conferência dos 3,00 m (NT 01.1 SOP), a rodovia com os km e os totais.
 * Poste sem distância (plataforma não digitada) fica com a coluna F vazia e não entra na conferência.
 */
export function relacaoDosPostes(modelo: Uint8Array, o: OcupacaoSop, postes: PosteSop[]): Uint8Array {
  let p = abrirXlsx(modelo);
  const aba = p.abas[0].nome;
  const c: Record<string, Valor> = {};
  // o modelo só tem a linha 3 formatada: cada poste copia o estilo dela, coluna a coluna; o rodapé usa o 6
  const estilos: Record<string, string> = {};
  postes.forEach((q, i) => {
    const l = i + 3;
    for (const col of ['A', 'B', 'C', 'D', 'E']) estilos[`${col}${l}`] = ESTILO_POSTE;
    estilos[`F${l}`] = ESTILO_DIST;
    c[`A${l}`] = t(q.nome);
    c[`B${l}`] = t(q.situacao);
    c[`C${l}`] = t(q.lado.toUpperCase());
    c[`D${l}`] = n(Math.round(q.poste.ponto[0]));
    c[`E${l}`] = n(Math.round(q.poste.ponto[1]));
    // sem distância a célula F fica vazia, mas gravada, para levar a borda do estilo
    c[`F${l}`] = q.distBordo !== null ? n(arredonda2(q.distBordo)) : t('');
  });
  const ruins = postes.filter((q) => q.distBordo !== null && q.distBordo < DIST_MIN_PLATAFORMA).map((q) => q.nome);
  const l0 = postes.length + 3;
  const regra = '*DISTÂNCIA MÍNIMA DE 3,00 METROS DO POSTE PARA O BORDO DA PISTA (NT 01.1 SOP): ';
  const quem = ruins.length === 1 ? `O POSTE ${ruins[0]} NÃO ATENDE` : `OS POSTES ${ruins.join(', ')} NÃO ATENDEM`;
  c[`A${l0}`] = t(regra + (ruins.length ? quem : 'TODOS OS POSTES ATENDEM'));
  // T13 (d): a travessia tem um km só (o do cruzamento com o eixo), escrito como na relação enviada
  c[`A${l0 + 1}`] = t(o.tipo === 'travessia'
    ? `RODOVIA: ${o.rodovia}, KM ${kmTexto(o.kmIni)}. SIRGAS 2000, UTM FUSO 24S`
    : `RODOVIA: ${o.rodovia}, DO KM ${kmTexto(o.kmIni)} AO KM ${kmTexto(o.kmFim)} (${TIPO_RELACAO[o.tipo]}). SIRGAS 2000, UTM FUSO 24S`);
  c[`A${l0 + 2}`] = t(`TOTAL DE CABOS ${o.tensao} (m):`);
  // D4 (04/12): na transversal, a derivação inteira (como a relação enviada); o quadro fica com os metros da faixa
  c[`B${l0 + 2}`] = n(arredonda2(metrosDosDocumentos(o)));
  c[`A${l0 + 3}`] = t('TOTAL DE POSTES EXISTENTES:');
  // T13 (b): pela situação de cada poste (a troca conta como implantado, como na relação enviada da travessia)
  c[`B${l0 + 3}`] = n(postes.filter((q) => q.estado === 'EXISTENTE').length);
  c[`A${l0 + 4}`] = t('TOTAL DE POSTES IMPLANTADOS:');
  c[`B${l0 + 4}`] = n(postes.filter((q) => q.estado !== 'EXISTENTE').length);
  for (const ref of Object.keys(c)) if (Number(ref.slice(1)) >= l0) estilos[ref] = ESTILO_RODAPE;
  p = gravarCelulas(p, aba, c, estilos);
  return gravarXlsx(p);
}

/** Quadro de distribuição de rede: uma linha (6) com a rodovia, do primeiro ao último poste, metros, tensão e tipo. */
export function quadroDistribuicao(modelo: Uint8Array, o: OcupacaoSop, postes: PosteSop[]): Uint8Array {
  if (postes.length === 0) throw new Error('Sem postes na faixa para montar o quadro de distribuição');
  let p = abrirXlsx(modelo);
  const a = postes[0], b = postes[postes.length - 1];
  p = gravarCelulas(p, p.abas[0].nome, {
    A6: t(o.rodovia),
    B6: t(a.nome), C6: n(Math.round(a.poste.ponto[0])), D6: n(Math.round(a.poste.ponto[1])),
    E6: t(b.nome), F6: n(Math.round(b.poste.ponto[0])), G6: n(Math.round(b.poste.ponto[1])),
    H6: n(arredonda2(o.metros)),
    I6: t(REDE_QUADRO[o.tensao]),
    J6: t(QUADRO_TIPO[o.tipo]),
  });
  return gravarXlsx(p);
}
