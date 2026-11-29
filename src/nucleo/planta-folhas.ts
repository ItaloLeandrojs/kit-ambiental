// Folhas da planta: a folha geral (a obra toda) e as folhas de detalhe (trechos pequenos demais para ver na geral).
// Cada folha é um quadro A3 em uma escala; a caixa é o pedaço do terreno que o quadro mostra, em metros UTM.
import type { Aviso, Pt, Rede } from './tipos.ts';
import { caixaDePts as caixaDe, type Caixa, type Caso } from './caso.ts';
import type { SituacaoUc } from './uc.ts';
import type { Arvore } from './arvores.ts';
import { redeNova } from './rede.ts';
import { interferencias } from './planta-interferencias.ts';
import { ESCALAS, INTERVALOS_GRADE, MARGEM_MAPA, MINIMO_PAPEL, QUADRO_MAPA } from '../regras/planta.ts';
import { TEXTOS_PLANTA } from '../regras/textos-planta.ts';


export interface Folha {
  numero: number; escala: number; caixa: Caixa; grade: number; detalhe: boolean;
  interferencias: number[]; continuacao: boolean;
}
export interface EntradaFolhas { caso: Caso; rede: Rede; uc: SituacaoUc | null; arvores: Arvore[]; limpeza: Pt[][] }

const UTIL_LARGURA = QUADRO_MAPA.largura - 2 * MARGEM_MAPA; // mm de mapa útil dentro do quadro
const UTIL_ALTURA = QUADRO_MAPA.altura - 2 * MARGEM_MAPA;
const GRADE_MINIMA = 40; // mm no papel entre duas linhas da grade
const ESCALA_SEM_AVISO = ESCALAS[ESCALAS.length - 1]; // acima de 1:100.000 o texto pede confirmação
const PASSO_ACIMA = 50000; // depois do fim da lista a escala sobe de 50.000 em 50.000
const FOLGA = 1e-9;
const FOLGA_CAIXA = 0.01; // metros: caixa dentro de outra

const vazia = (c: Caixa): boolean => !c.every(Number.isFinite);
const junta = (a: Caixa | null, b: Caixa): Caixa =>
  a === null ? b : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const maiorLado = (c: Caixa): number => Math.max(c[2] - c[0], c[3] - c[1]);

/** A menor escala em que a caixa cabe em 170 x 212 mm; acima de 1:100.000, múltiplo de 50.000. */
export function escalaQueCabe(c: Caixa): number {
  const precisa = Math.max(((c[2] - c[0]) * 1000) / UTIL_LARGURA, ((c[3] - c[1]) * 1000) / UTIL_ALTURA);
  if (!Number.isFinite(precisa)) return ESCALAS[0];
  for (const e of ESCALAS) if (e >= precisa - FOLGA) return e;
  return Math.ceil(precisa / PASSO_ACIMA - FOLGA) * PASSO_ACIMA;
}

const degrauAcima = (e: number): number => {
  const i = ESCALAS.indexOf(e);
  return i >= 0 && i + 1 < ESCALAS.length ? ESCALAS[i + 1] : e + PASSO_ACIMA;
};

/** O primeiro intervalo da grade que dá 40 mm ou mais no papel. */
function intervaloDaGrade(escala: number): number {
  for (let mult = 1; mult <= 1e9; mult *= 10) {
    for (const i of INTERVALOS_GRADE) if ((i * mult * 1000) / escala >= GRADE_MINIMA - FOLGA) return i * mult;
  }
  return INTERVALOS_GRADE[INTERVALOS_GRADE.length - 1];
}

// o quadro tem sempre o tamanho exato da escala, centrado no conteúdo
function caixaDaFolha(c: Caixa, escala: number): Caixa {
  const cx = (c[0] + c[2]) / 2, cy = (c[1] + c[3]) / 2;
  const meiaL = (QUADRO_MAPA.largura * escala) / 2000, meiaA = (QUADRO_MAPA.altura * escala) / 2000;
  return [cx - meiaL, cy - meiaA, cx + meiaL, cy + meiaA];
}

const areaDaCaixa = (c: Caixa): number => (c[2] - c[0]) * (c[3] - c[1]);

// caixa de uma área cruzada: a da base, ou a dos polígonos da APP confirmada
function caixaDaArea(a: Caso['intervencoes'][number]['area']): Caixa {
  if ('caixa' in a) return a.caixa;
  return caixaDe(a.poligonos.flatMap((p) => p[0] ?? []));
}

interface Grupo { caixa: Caixa; numeros: number[]; limite: number } // limite = maior escala em que todos têm 5 mm ou mais

export function calcularFolhas(e: EntradaFolhas): { folhas: Folha[]; avisos: Aviso[] } {
  // o que a folha geral desenha
  const pts: Pt[] = [
    ...redeNova(e.rede).flatMap((v) => v.pts),
    ...e.rede.postes.filter((p) => p.novo).map((p) => p.ponto),
    ...(e.uc ? [e.uc.ponto] : []),
    ...e.arvores.flatMap((a) => (a.ponto ? [a.ponto] : [])),
    ...e.limpeza.flat(),
  ];
  const conteudo = caixaDe(pts);
  if (vazia(conteudo)) return { folhas: [], avisos: [] };

  // as áreas cruzadas entram da menor caixa para a maior, enquanto a escala não passa de um degrau acima da escala sem áreas
  const escalaBase = escalaQueCabe(conteudo);
  const limiteEscala = degrauAcima(escalaBase);
  const caixasAreas = e.caso.intervencoes.map((iv) => caixaDaArea(iv.area)).filter((c) => !vazia(c))
    .sort((a, b) => areaDaCaixa(a) - areaDaCaixa(b));
  let geral = conteudo;
  for (const c of caixasAreas) {
    const nova = junta(geral, c);
    if (escalaQueCabe(nova) <= limiteEscala) geral = nova;
  }
  const escalaGeral = escalaQueCabe(geral);

  const lista = interferencias(e.caso, e.rede);
  const folhas: Folha[] = [{
    numero: 1, escala: escalaGeral, caixa: caixaDaFolha(geral, escalaGeral), grade: intervaloDaGrade(escalaGeral),
    detalhe: false, interferencias: lista.map((i) => i.numero), continuacao: false,
  }];

  // detalhes: o trecho que fica com menos de 5 mm na geral entra no primeiro detalhe em que todos continuam com 5 mm ou mais
  const grupos: Grupo[] = [];
  for (const i of lista) {
    if (!i.trecho) continue;
    const cx = caixaDe(i.trecho.pts);
    if (vazia(cx)) continue;
    const lado = maiorLado(cx);
    if ((lado * 1000) / escalaGeral >= MINIMO_PAPEL) continue;
    const limite = (lado * 1000) / MINIMO_PAPEL;
    // trecho na mesma geometria de um já aberto (APP e área protegida iguais) vai no mesmo detalhe, mesmo sem 5 mm
    const dentro = grupos.find((g) => cx[0] >= g.caixa[0] - FOLGA_CAIXA && cx[1] >= g.caixa[1] - FOLGA_CAIXA && cx[2] <= g.caixa[2] + FOLGA_CAIXA && cx[3] <= g.caixa[3] + FOLGA_CAIXA);
    if (dentro) {
      dentro.numeros.push(i.numero);
      dentro.limite = Math.min(dentro.limite, limite);
      continue;
    }
    const entrou = grupos.find((g) => {
      const esc = escalaQueCabe(junta(g.caixa, cx));
      return esc <= Math.min(g.limite, limite) + FOLGA && esc < escalaGeral;
    });
    if (entrou) {
      entrou.caixa = junta(entrou.caixa, cx);
      entrou.numeros.push(i.numero);
      entrou.limite = Math.min(entrou.limite, limite);
    } else if (escalaQueCabe(cx) < escalaGeral) {
      // sozinho; se nem a menor escala (1:1.000) chega a 5 mm, fica nela do mesmo jeito
      grupos.push({ caixa: cx, numeros: [i.numero], limite });
    }
  }
  for (const g of grupos) {
    const escala = escalaQueCabe(g.caixa);
    folhas.push({
      numero: folhas.length + 1, escala, caixa: caixaDaFolha(g.caixa, escala), grade: intervaloDaGrade(escala),
      detalhe: true, interferencias: g.numeros, continuacao: false,
    });
  }

  const avisos: Aviso[] = [];
  if (escalaGeral > ESCALA_SEM_AVISO) {
    avisos.push({
      nivel: 'amarelo', codigo: 'PLANTA_ESCALA',
      texto: TEXTOS_PLANTA.escalaTexto.replace('{escala}', escalaGeral.toLocaleString('pt-BR')),
      comoCorrigir: TEXTOS_PLANTA.escalaComo,
    });
  }
  return { folhas, avisos };
}
