// Ocupação na faixa de domínio da SOP: rodovia, lado, km, tipo, metros e área de cada rodovia que a rede nova ocupa.
// Coordenadas em UTM (metros). km pela malha SOP 2025: KM_INI do trecho + distância ao longo do eixo desenhado (P9).
import type { Aviso, Poste, Pt, Rede, TipoRede, Vao } from './tipos.ts';
import type { Malha, TrechoSop } from './faixa.ts';
import type { DxfGeo, TextoDxf } from './dxf.ts';
import { malhaSopSemKm } from './faixa.ts';
import { G, type Geo } from './geom.ts';
import { fatorDoVao, redeNova } from './rede.ts';
import { FAIXA, MIN_DENTRO } from '../regras/faixas.ts';
import { DIST_MIN_PLATAFORMA, DIVERGENCIA_KM, LARGURA_CE085, LARGURA_SOP } from '../regras/sop.ts';

export type TipoOcupacao = 'paralelismo' | 'travessia' | 'transversal';
/**
 * O que o projetista corrigiu numa rodovia: a largura que a SOP informou (com a fonte), o km da tabela antiga e, por id
 * do poste, o nome e a situação dele (T13). postes não muda a ocupação: só a relação, o quadro, o KML e o shapefile.
 */
export interface Correcao { largura?: { valor: number; fonte: string }; kmTabela?: number; postes?: Record<string, EdicaoPoste> }
/** Situação do poste nas relações enviadas: EXISTENTE, A IMPLANTAR ou TROCA (escrita "A IMPLANTAR ... (substitui ...)"). */
export type EstadoPoste = 'EXISTENTE' | 'A IMPLANTAR' | 'TROCA';
export const ESTADOS_POSTE: readonly EstadoPoste[] = ['EXISTENTE', 'A IMPLANTAR', 'TROCA'];
export interface EdicaoPoste { nome?: string; estado?: EstadoPoste }
/**
 * lado: em relação a quem anda no sentido do km crescente. kmIni/kmFim: menor e maior km das pontas da rede dentro da faixa.
 * largura e fonteLargura: metros de cada lado do eixo no lado da rede ("malha" ou a fonte da correção).
 * angulo: só na travessia (menor ângulo entre o vão e o eixo, 0 a 90). eixo e limites: o pedaço da rodovia perto
 * da rede, no sentido do km; limites[0] = limite esquerdo, limites[1] = direito. trecho: o da malha mais perto da rede.
 */
export interface OcupacaoSop {
  rodovia: string; lado: 'direito' | 'esquerdo'; kmIni: number; kmFim: number; tipo: TipoOcupacao; tensao: 'BT' | 'MT';
  metros: number; area: number; largura: number; fonteLargura: string; angulo: number | null; eixo: Pt[]; limites: [Pt[], Pt[]];
  vaos: Vao[]; avisos: Aviso[]; trecho: TrechoSop;
  /** de onde vêm a distância dos postes ao bordo e os metros: a pista desenhada no CAD ou a malha SOP (R12) */
  medida: 'pista do CAD' | 'malha SOP';
  /** pista do CAD (só quando medida = 'pista do CAD'): os dois bordos (linhas do DXF), o eixo entre eles e a largura */
  pista: PistaCad | null;
  /** travessia: ponto onde a rede cruza o eixo da malha (o km da travessia é o dele); null nos outros tipos */
  cruza?: Pt | null;
  /** pontos onde a rede sai da faixa (ponta de pedaço dentro da faixa que não é ponta de vão), com o km de cada um */
  saidas?: { ponto: Pt; km: number }[];
  /**
   * Só na transversal (decisão do Italo, 04/12): metros da derivação inteira, a rede nova do mesmo tipo (MT ou BT) ligada
   * aos vãos da ocupação, desde onde sai da rede existente até a ponta, pela etiqueta de metros de cada vão (o mesmo que
   * o processo enviado mede, bem mais que o pedaço dentro da faixa). Vai para a Rev.08, o EXT_M do
   * shapefile, o total da linha no KML e o total de cabos da relação; o quadro de distribuição e a área seguem metros.
   */
  derivacao?: number;
}
export interface PistaCad { bordos: [Pt[][], Pt[][]]; eixo: Pt[]; largura: number }

/** Metros que vão nos documentos da SOP: na transversal, a derivação inteira (D4, 04/12); nos outros, os da ocupação. */
export const metrosDosDocumentos = (o: OcupacaoSop): number => (o.tipo === 'transversal' ? o.derivacao ?? o.metros : o.metros);

/**
 * Metros por tipo de rede para as colunas de extensão da Rev.08 da SOP (T13): F = BT, G = MT. A rede conjugada (CONJ)
 * vai na G, com a MT (decisão do Italo, 04/12): a ocupação só tem BT ou MT.
 */
export function metrosDaOcupacao(o: OcupacaoSop): Record<TipoRede, number> {
  const m: Record<TipoRede, number> = { BT: 0, MT: 0, CONJ: 0 };
  m[o.tensao] = metrosDosDocumentos(o);
  return m;
}

/** km com 3 casas e ponto: 31.415 (P9). */
export const kmTexto = (km: number): string => km.toFixed(3);

const FOLGA_EIXO = 100; // m: o eixo e os limites desenhados vão até isso além da rede dentro da faixa
const SEGMENTOS = 16; // por quadrante no buffer da faixa: erro < 5 cm nas curvas com 35 m

/** Amarelo quando a malha SOP guardada é de antes da leitura do km (P9): sem km não há ocupação. */
export function avisoMalhaSemKm(malha: Malha): Aviso | null {
  if (!malhaSopSemKm(malha)) return null;
  return {
    nivel: 'amarelo',
    codigo: 'SOP_MALHA_SEM_KM',
    texto: 'A malha da SOP guardada neste computador não tem o km dos trechos: foi aberta antes de o site ler o km',
    comoCorrigir: 'No passo 1, abra o arquivo da malha da SOP de novo. O site lê o km, a situação e o pavimento de cada trecho.',
  };
}

const comprimento = (pts: Pt[]): number => pts.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]), 0);
const distP = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

// m: pontas de trechos (ou de partes do mesmo trecho) a menos disso se tocam. A malha SOP 2025 deixa espaço entre
// trechos seguidos (mediana 20 m, 90% até 71 m); com 50 m nenhum vizinho discorda (R5b, conferido na malha real em 03/12)
const TOL_PONTA = 50;
const TOL_KM = 0.002; // km: KM_FINAL de um trecho igual ao KM_INI do vizinho

/**
 * Sentido do km de um trecho da malha, com as partes dele (R5, R6). As partes de um mesmo Placemark são um trecho só,
 * emendadas na ordem do arquivo (offset = distância desde o início da 1ª parte). kmInicio = km na ponta onde o desenho
 * começa; sentido = +1 quando o km cresce no sentido do desenho. pelo: 'vizinho' quando um trecho vizinho decidiu,
 * 'desenho' quando ficou o sentido do desenho. duvida: por que o sentido está a confirmar (null = confirmado).
 */
export interface SentidoTrecho {
  rodovia: string; trecho: TrechoSop; partes: { linha: number; offset: number }[]; inicio: Pt; fim: Pt;
  kmInicio: number; sentido: 1 | -1; pelo: 'vizinho' | 'desenho'; duvida: string | null;
}

const mesmoTrecho = (a: TrechoSop, b: TrechoSop): boolean =>
  a === b || (a.kmIni === b.kmIni && a.kmFim === b.kmFim && a.situacao === b.situacao && a.pavimento === b.pavimento);

const cacheSentido = new WeakMap<Malha, Map<number, SentidoTrecho>>();

/** Sentido do km de todos os trechos da malha SOP, por índice da linha (calculado uma vez por malha). */
export function sentidoDosTrechos(malha: Malha): Map<number, SentidoTrecho> {
  const pronto = cacheSentido.get(malha);
  if (pronto) return pronto;
  // R6: partes do mesmo trecho = mesmo objeto (lerMalha) ou linhas seguidas da mesma rodovia com os mesmos atributos
  const grupos: { rodovia: string; trecho: TrechoSop; linhas: number[] }[] = [];
  const porObjeto = new Map<TrechoSop, (typeof grupos)[number]>();
  let anterior: (typeof grupos)[number] | null = null;
  malha.linhas.forEach((l, i) => {
    if (!l.trecho || l.pts.length < 2) { anterior = null; return; }
    let g = porObjeto.get(l.trecho) ?? null;
    if (!g && anterior && anterior.rodovia === l.nome && mesmoTrecho(anterior.trecho, l.trecho)) g = anterior;
    if (!g) { g = { rodovia: l.nome, trecho: l.trecho, linhas: [] }; grupos.push(g); porObjeto.set(l.trecho, g); }
    g.linhas.push(i);
    anterior = g;
  });

  const cadeias: SentidoTrecho[] = grupos.map((g) => {
    const partes: SentidoTrecho['partes'] = [];
    let offset = 0;
    let separadas = false;
    g.linhas.forEach((i, k) => {
      const pts = malha.linhas[i].pts;
      if (k > 0) {
        const ant = malha.linhas[g.linhas[k - 1]].pts;
        if (distP(ant[ant.length - 1], pts[0]) > TOL_PONTA) separadas = true;
      }
      partes.push({ linha: i, offset });
      offset += comprimento(pts);
    });
    const primeira = malha.linhas[g.linhas[0]].pts, ultima = malha.linhas[g.linhas[g.linhas.length - 1]].pts;
    return {
      rodovia: g.rodovia, trecho: g.trecho, partes, inicio: primeira[0], fim: ultima[ultima.length - 1],
      kmInicio: g.trecho.kmIni, sentido: 1, pelo: 'desenho', duvida: separadas ? 'as partes do trecho não se emendam' : null,
    };
  });

  // R5: o vizinho que termina no KM_INI deste trecho marca a ponta do KM_INI; o que começa no KM_FINAL, a do KM_FINAL
  const porRodovia = new Map<string, SentidoTrecho[]>();
  for (const c of cadeias) {
    const lista = porRodovia.get(c.rodovia) ?? [];
    lista.push(c);
    porRodovia.set(c.rodovia, lista);
  }
  for (const lista of porRodovia.values()) {
    for (const t of lista) {
      const votos = new Set<boolean>(); // true = o KM_INI fica na ponta onde o desenho começa
      for (const n of lista) {
        if (n === t) continue;
        for (const [ponta, eInicio] of [[t.inicio, true], [t.fim, false]] as const) {
          if (distP(n.inicio, ponta) > TOL_PONTA && distP(n.fim, ponta) > TOL_PONTA) continue;
          if (Math.abs(n.trecho.kmFim - t.trecho.kmIni) <= TOL_KM) votos.add(eInicio); // esta ponta é o KM_INI
          if (Math.abs(n.trecho.kmIni - t.trecho.kmFim) <= TOL_KM) votos.add(!eInicio); // esta ponta é o KM_FINAL
        }
      }
      let iniNoInicio = true;
      if (votos.size === 1) { iniNoInicio = [...votos][0]; t.pelo = 'vizinho'; }
      else t.duvida ??= votos.size === 0 ? 'nenhum trecho vizinho confirma o sentido' : 'os trechos vizinhos não concordam';
      const { kmIni, kmFim } = t.trecho;
      t.kmInicio = iniNoInicio ? kmIni : kmFim;
      const kmNoFim = iniNoInicio ? kmFim : kmIni;
      t.sentido = kmNoFim >= t.kmInicio ? 1 : -1;
    }
  }

  const r = new Map<number, SentidoTrecho>();
  for (const c of cadeias) for (const p of c.partes) r.set(p.linha, c);
  cacheSentido.set(malha, r);
  return r;
}

// segmento do eixo, com o trecho de onde veio e a distância do início do trecho (1ª parte) até o início dele
interface Seg { a: Pt; b: Pt; s0: number; linha: number; trecho: TrechoSop; cad: SentidoTrecho }

const ehCe085 = (rodovia: string): boolean => /^CE\W*0*85$/i.test(rodovia.trim());

// ponto do eixo mais perto de p
interface Proj { seg: Seg; d: number; s: number; cruz: number; q: Pt }
function projetar(segs: Seg[], p: Pt): Proj {
  let melhor: Proj | null = null;
  for (const seg of segs) {
    const { a, b } = seg;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const c = dx * dx + dy * dy;
    const t = c === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / c));
    const q: Pt = [a[0] + t * dx, a[1] + t * dy];
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (!melhor || d < melhor.d) {
      melhor = { seg, d, s: seg.s0 + t * Math.sqrt(c), cruz: dx * (p[1] - a[1]) - dy * (p[0] - a[0]), q };
    }
  }
  return melhor!;
}

// km do ponto pelo trecho mais perto (R5): km da ponta onde o desenho começa ± distância ao longo do desenho
const kmDaProj = ({ seg, s }: Proj): number => seg.cad.kmInicio + (seg.cad.sentido * s) / 1000;
// > 0: à esquerda de quem anda no sentido do km crescente
const ladoDaProj = ({ seg, cruz }: Proj): number => seg.cad.sentido * cruz;

// lado norte: o lado esquerdo do desenho quando o segmento anda para leste (lado sul, quando anda para oeste)
function norteDaProj({ seg, cruz }: Proj): boolean {
  return seg.b[0] - seg.a[0] >= 0 ? cruz > 0 : cruz < 0;
}

// menor ângulo entre duas direções, 0 a 90 graus
function angulo(u: Pt, v: Pt): number {
  const nu = Math.hypot(u[0], u[1]), nv = Math.hypot(v[0], v[1]);
  if (nu === 0 || nv === 0) return 0;
  const c = Math.abs(u[0] * v[0] + u[1] * v[1]) / (nu * nv);
  return (Math.acos(Math.min(1, c)) * 180) / Math.PI;
}

const TOL_NO_EIXO = 1e-6; // m: vértice da rede a menos disso do eixo está em cima dele
// distância com sinal de c até a reta a-b (> 0 à esquerda), 0 dentro da tolerância
function ladoDaReta(a: Pt, b: Pt, c: Pt): number {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (l === 0) return 0;
  const d = ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / l;
  return Math.abs(d) <= TOL_NO_EIXO ? 0 : d;
}
const naReta = (a: Pt, b: Pt, c: Pt): boolean => {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const c2 = dx * dx + dy * dy;
  const t = c2 === 0 ? 0 : Math.max(0, Math.min(1, ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy) / c2));
  return Math.hypot(c[0] - (a[0] + t * dx), c[1] - (a[1] + t * dy)) <= TOL_NO_EIXO;
};

/**
 * Menor ângulo (0 a 90) entre a rede nova e o eixo onde ela cruza o eixo, ou null se não cruza. Cruza: um segmento passa
 * de um lado ao outro, ou a rede encosta um vértice no eixo e segue para o outro lado (no mesmo vão ou no vão seguinte).
 * Encostar e voltar para o mesmo lado não é cruzar.
 */
function anguloDaTravessia(vaos: Vao[], segs: Seg[]): number | null {
  let menor: number | null = null;
  const guarda = (ang: number) => { menor = menor === null ? ang : Math.min(menor, ang); };
  // vértices em cima do eixo: os lados para onde a rede sai dali
  const toques = new Map<string, { eixo: Seg; lados: Set<number>; angs: number[] }>();
  for (const v of vaos) {
    for (let k = 0; k + 1 < v.pts.length; k++) {
      const p = v.pts[k], q = v.pts[k + 1];
      const dir: Pt = [q[0] - p[0], q[1] - p[1]];
      for (const s of segs) {
        const lp = ladoDaReta(s.a, s.b, p), lq = ladoDaReta(s.a, s.b, q);
        const ang = angulo(dir, [s.b[0] - s.a[0], s.b[1] - s.a[1]]);
        if (lp * lq < 0 && ladoDaReta(p, q, s.a) * ladoDaReta(p, q, s.b) < 0) { guarda(ang); continue; }
        for (const [ponta, outra, lo] of [[p, q, lq], [q, p, lp]] as const) {
          if (lo === 0 || !naReta(s.a, s.b, ponta)) continue;
          const chave = `${ponta[0]},${ponta[1]}`;
          let t = toques.get(chave);
          if (!t) toques.set(chave, (t = { eixo: s, lados: new Set(), angs: [] }));
          t.lados.add(Math.sign(ladoDaReta(t.eixo.a, t.eixo.b, outra)));
          t.angs.push(ang);
        }
      }
    }
  }
  for (const t of toques.values()) if (t.lados.has(1) && t.lados.has(-1)) guarda(Math.min(...t.angs));
  return menor;
}

// corridas de segmentos seguidos da mesma linha (para o buffer)
function corridas(segs: Seg[]): Pt[][] {
  const r: Pt[][] = [];
  let atual: Pt[] = [];
  segs.forEach((s, i) => {
    const anterior = segs[i - 1];
    const emenda = anterior && anterior.linha === s.linha && anterior.b === s.a;
    if (!emenda) { if (atual.length >= 2) r.push(atual); atual = [s.a]; }
    atual.push(s.b);
  });
  if (atual.length >= 2) r.push(atual);
  return r;
}

// linha deslocada d metros para a esquerda (d < 0: direita), quina em meia-esquadria
function deslocada(pts: Pt[], d: number): Pt[] {
  const normal = (a: Pt, b: Pt): Pt => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
  };
  return pts.map((p, i) => {
    const n1 = i > 0 ? normal(pts[i - 1], p) : null;
    const n2 = i + 1 < pts.length ? normal(p, pts[i + 1]) : null;
    if (!n1 || !n2) { const n = (n1 ?? n2)!; return [p[0] + n[0] * d, p[1] + n[1] * d]; }
    const m: Pt = [n1[0] + n2[0], n1[1] + n2[1]];
    const lm = Math.hypot(m[0], m[1]);
    if (lm < 1e-9) return [p[0] + n1[0] * d, p[1] + n1[1] * d];
    const cos = (m[0] * n1[0] + m[1] * n1[1]) / lm;
    const k = d / Math.max(cos, 0.25);
    return [p[0] + (m[0] / lm) * k, p[1] + (m[1] / lm) * k];
  });
}

type Caixa = [number, number, number, number];
const caixaDe = (pts: Pt[]): Caixa => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return [x0, y0, x1, y1];
};
const tocam = (a: Caixa, b: Caixa, folga: number): boolean =>
  a[2] + folga >= b[0] && a[0] - folga <= b[2] && a[3] + folga >= b[1] && a[1] - folga <= b[3];

// R12: a pista desenhada no CAD fica numa camada com RODOV, PISTA ou ESTRADA no nome (sem acento e sem caixa).
// Nas obras enviadas a camada é "Rodoviária"; as camadas ESTRADA/ESTRADA_EIXO delas são o mapa de localização (longe
// da obra), por isso só contam as linhas dentro da faixa e quase paralelas ao eixo da malha (pistaDoCad).
const CAMADA_PISTA = /RODOV|PISTA|ESTRADA/;
const semAcento = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();
const cachePista = new WeakMap<DxfGeo, Pt[][]>();

/** Linhas do DXF nas camadas que podem ser a pista (RODOV, PISTA ou ESTRADA no nome). */
export function linhasDaPista(d: DxfGeo): Pt[][] {
  const pronto = cachePista.get(d);
  if (pronto) return pronto;
  const r = d.linhas.filter((l) => l.pts.length >= 2 && CAMADA_PISTA.test(semAcento(l.camada))).map((l) => l.pts);
  cachePista.set(d, r);
  return r;
}

const PEDACO_PISTA = 10; // m: as linhas da pista são olhadas em pedaços deste tamanho
const ANG_PISTA = 20; // graus: pedaço mais torto que isso em relação ao eixo da malha não é bordo (rua que chega, cota)
// m: linhas da pista cujas pontas se tocam, ou que seguem na mesma reta (bordo com falha numa entrada de rua), são o
// mesmo bordo (bordo em várias LINE)
const TOL_EMENDA_PISTA = 1;
const ANG_EMENDA_PISTA = 5; // graus: linhas na mesma reta (bordo com falha) não podem ser mais tortas que isso
// m: duas linhas mais perto que isso não são os dois bordos de uma pista (ex.: um bordo e a linha do eixo, 3 m). As 3
// obras enviadas têm 5,94 e 6,00 m; pista de rodovia estadual com menos de 5 m entre bordos é a confirmar
const MIN_LARGURA_PISTA = 5;
const TOL_LARGURA_PISTA = 1; // m: ponto do bordo cuja distância ao outro bordo foge disso da mediana não dá eixo
// m: poste além da ponta do bordo desenhado mede pela reta do bordo estendida até isso; mais longe, pela malha
const ALCANCE_BORDO = 50;

// ponto mais perto de p nas linhas
function maisPerto(linhas: Pt[][], p: Pt): { d: number; q: Pt } {
  let melhor = { d: Infinity, q: p };
  for (const pts of linhas) {
    for (let k = 0; k + 1 < pts.length; k++) {
      const a = pts[k], b = pts[k + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const c = dx * dx + dy * dy;
      const t = c === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / c));
      const q: Pt = [a[0] + t * dx, a[1] + t * dy];
      const d = distP(p, q);
      if (d < melhor.d) melhor = { d, q };
    }
  }
  return melhor;
}

/**
 * Segmento das linhas mais perto de p e a posição de p em relação à reta dele (estendida): s = distância com sinal
 * (> 0 à esquerda do segmento como desenhado), alem = metros além da ponta do segmento (0 se p cai em cima dele),
 * dir = direção do segmento.
 */
function retaMaisPerta(linhas: Pt[][], p: Pt): { s: number; alem: number; dir: Pt } {
  let melhor = { d: Infinity, s: 0, alem: 0, dir: [1, 0] as Pt };
  for (const pts of linhas) {
    for (let k = 0; k + 1 < pts.length; k++) {
      const a = pts[k], b = pts[k + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const l = Math.hypot(dx, dy);
      if (l === 0) continue;
      const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (l * l);
      const tc = Math.max(0, Math.min(1, t));
      const d = Math.hypot(p[0] - (a[0] + tc * dx), p[1] - (a[1] + tc * dy));
      if (d < melhor.d) {
        melhor = { d, s: (dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / l, alem: Math.abs(t - tc) * l, dir: [dx / l, dy / l] };
      }
    }
  }
  return melhor;
}

/**
 * Os dois bordos da pista desenhada no CAD perto do eixo da malha (R12). Conta só o pedaço de linha a até a largura da
 * faixa do eixo e quase paralelo a ele; linhas emendadas pela ponta são um bordo só; ficam os dois bordos mais de fora.
 * Eixo do CAD = meio entre os dois bordos, no sentido do km, esticado FOLGA_EIXO nas pontas. null: não há dois bordos.
 */
function pistaDoCad(linhas: Pt[][], segs: Seg[], largura: number): PistaCad | 'ambigua' | null {
  // pedaços dentro da faixa e quase paralelos ao eixo da malha, com o deslocamento (> 0 à esquerda do km)
  const pedacos: { linha: number; pts: Pt[]; off: number; l: number }[] = [];
  const perto = caixaDe(segs.flatMap((s) => [s.a, s.b])); // o mapa de localização pode ter milhares de linhas
  linhas.forEach((pts, i) => {
    for (let k = 0; k + 1 < pts.length; k++) {
      const a = pts[k], b = pts[k + 1];
      const l = distP(a, b);
      if (l === 0 || !tocam(caixaDe([a, b]), perto, largura)) continue;
      const n = Math.ceil(l / PEDACO_PISTA);
      for (let m = 0; m < n; m++) {
        const p: Pt = [a[0] + ((b[0] - a[0]) * m) / n, a[1] + ((b[1] - a[1]) * m) / n];
        const q: Pt = [a[0] + ((b[0] - a[0]) * (m + 1)) / n, a[1] + ((b[1] - a[1]) * (m + 1)) / n];
        const pr = projetar(segs, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
        if (pr.d > largura) continue;
        if (angulo([b[0] - a[0], b[1] - a[1]], [pr.seg.b[0] - pr.seg.a[0], pr.seg.b[1] - pr.seg.a[1]]) > ANG_PISTA) continue;
        pedacos.push({ linha: i, pts: [p, q], off: Math.sign(ladoDaProj(pr)) * pr.d, l: l / n });
      }
    }
  });
  if (pedacos.length === 0) return null;

  // bordos: linhas com pedaço aceito, juntas quando as pontas se tocam ou quando seguem na mesma reta
  const usadas = [...new Set(pedacos.map((p) => p.linha))];
  const grupo = new Map<number, number>(usadas.map((i) => [i, i]));
  const raiz = (i: number): number => { while (grupo.get(i) !== i) i = grupo.get(i)!; return i; };
  const pontas = (i: number): Pt[] => [linhas[i][0], linhas[i][linhas[i].length - 1]];
  // as pontas de j ficam na reta (estendida) do segmento mais perto de i, e as duas linhas quase na mesma direção
  const naReta = (i: number, j: number): boolean => {
    const [a, b] = pontas(i), [c, d] = pontas(j);
    if (angulo([b[0] - a[0], b[1] - a[1]], [d[0] - c[0], d[1] - c[1]]) > ANG_EMENDA_PISTA) return false;
    return [c, d].every((p) => Math.abs(retaMaisPerta([linhas[i]], p).s) <= TOL_EMENDA_PISTA);
  };
  for (const i of usadas) {
    for (const j of usadas) {
      if (j <= i) continue;
      const toca = pontas(i).some((a) => pontas(j).some((b) => distP(a, b) <= TOL_EMENDA_PISTA));
      if (toca || naReta(i, j) || naReta(j, i)) grupo.set(raiz(j), raiz(i));
    }
  }
  const bordos = new Map<number, { linhas: number[]; pedacos: Pt[][]; soma: number; l: number }>();
  for (const i of usadas) {
    const r = raiz(i);
    if (!bordos.has(r)) bordos.set(r, { linhas: [], pedacos: [], soma: 0, l: 0 });
    bordos.get(r)!.linhas.push(i);
  }
  for (const p of pedacos) {
    const b = bordos.get(raiz(p.linha))!;
    b.pedacos.push(p.pts); b.soma += p.off * p.l; b.l += p.l;
  }
  if (bordos.size < 2) return null;
  // D2 (Italo, 03/12): mais de 2 bordos = mais de uma pista desenhada (pista dupla, marginal): não confia no CAD
  if (bordos.size > 2) return 'ambigua';
  // os dois mais de fora (deslocamento médio do bordo em relação ao eixo da malha)
  const ordem = [...bordos.values()].sort((a, b) => a.soma / a.l - b.soma / b.l);
  const b1 = ordem[0], b2 = ordem[ordem.length - 1];
  const l1 = b1.linhas.map((i) => linhas[i]), l2 = b2.linhas.map((i) => linhas[i]);

  // largura da pista (mediana) e eixo = meio entre os bordos, dos dois lados para cobrir o bordo mais comprido
  const pares: { m: Pt; w: number }[] = [];
  for (const [de, para] of [[b1.pedacos, l2], [b2.pedacos, l1]] as const) {
    for (const ped of de) {
      for (const p of [ped[0], [(ped[0][0] + ped[1][0]) / 2, (ped[0][1] + ped[1][1]) / 2] as Pt, ped[1]]) {
        const { d, q } = maisPerto(para, p);
        pares.push({ m: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], w: d });
      }
    }
  }
  const ws = pares.map((p) => p.w).sort((a, b) => a - b);
  const w = ws[Math.floor(ws.length / 2)];
  if (!(w >= MIN_LARGURA_PISTA) || w > 2 * largura) return null;
  const meios = pares.filter((p) => Math.abs(p.w - w) <= TOL_LARGURA_PISTA)
    .map((p) => ({ m: p.m, km: kmDaProj(projetar(segs, p.m)) }))
    .sort((a, b) => a.km - b.km);
  const eixo: Pt[] = [];
  for (const { m } of meios) if (eixo.length === 0 || distP(eixo[eixo.length - 1], m) >= 0.5) eixo.push(m);
  if (eixo.length < 2) return null;
  // esticado nas pontas, na direção de um ponto a pelo menos 10 m (ou do mais longe)
  const estica = (ponta: Pt, resto: Pt[]): Pt => {
    const ref = resto.find((q) => distP(q, ponta) >= 10) ?? resto[resto.length - 1];
    const l = distP(ponta, ref) || 1;
    return [ponta[0] + ((ponta[0] - ref[0]) / l) * FOLGA_EIXO, ponta[1] + ((ponta[1] - ref[1]) / l) * FOLGA_EIXO];
  };
  const ini = estica(eixo[0], eixo.slice(1)), fim = estica(eixo[eixo.length - 1], [...eixo].reverse().slice(1));
  return { bordos: [l1, l2], eixo: [ini, ...eixo, fim], largura: w };
}

/**
 * Distância do ponto ao bordo da pista do CAD do lado dele, pela reta do bordo (estendida além da ponta desenhada até
 * ALCANCE_BORDO); negativa só quando o ponto fica entre os dois bordos. null: o ponto fica além do alcance.
 */
function distanciaAoBordoCad(p: PistaCad, q: Pt): number | null {
  const r1 = retaMaisPerta(p.bordos[0], q), r2 = retaMaisPerta(p.bordos[1], q);
  if (r1.alem > ALCANCE_BORDO || r2.alem > ALCANCE_BORDO) return null;
  // os dois segmentos no mesmo sentido: entre os bordos = de um lado de um e do outro lado do outro
  const s2 = r1.dir[0] * r2.dir[0] + r1.dir[1] * r2.dir[1] >= 0 ? r2.s : -r2.s;
  const d = Math.min(Math.abs(r1.s), Math.abs(r2.s));
  return r1.s * s2 < 0 ? -d : d;
}

// folga de arredondamento nas pontas (fração do segmento): o vão que termina em cima do eixo, ou passa num vértice dele,
// dá t ou u como 1,00000000002 em ponto flutuante
const FOLGA_CRUZA = 1e-9;

/** Primeiro ponto onde um segmento dos vãos corta um segmento de uma das linhas do eixo (null se nenhum corta). */
export function cruzamento(vaos: Pt[][], eixos: Pt[][]): Pt | null {
  for (const pts of vaos) for (let i = 0; i + 1 < pts.length; i++) for (const eixo of eixos) for (let k = 0; k + 1 < eixo.length; k++) {
    const [a, b, c, d] = [pts[i], pts[i + 1], eixo[k], eixo[k + 1]];
    const r = [b[0] - a[0], b[1] - a[1]], q = [d[0] - c[0], d[1] - c[1]];
    const den = r[0] * q[1] - r[1] * q[0];
    if (den === 0) continue;
    const t = ((c[0] - a[0]) * q[1] - (c[1] - a[1]) * q[0]) / den;
    const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
    const e = FOLGA_CRUZA;
    if (t >= -e && t <= 1 + e && u >= -e && u <= 1 + e) return [a[0] + t * r[0], a[1] + t * r[1]];
  }
  return null;
}

/**
 * Uma ocupação por rodovia da malha SOP cuja faixa a rede nova ocupa. Malha que não é da SOP, ou SOP sem km
 * (ver avisoMalhaSemKm), não dá ocupação. Linha da malha sem km fica de fora (o aviso FAIXA_DOMINIO continua valendo).
 * correcao: por nome da rodovia, a largura que a SOP informou e o km da tabela antiga.
 * pista: linhas do DXF que podem ser a pista (linhasDaPista). Com os dois bordos perto do eixo, os metros dentro da
 * faixa contam do eixo do CAD e a distância dos postes vai até o bordo do CAD (R12); sem eles, tudo pela malha com o
 * amarelo SOP_PISTA_PELA_MALHA. km, rodovia, lado e tipo continuam pela malha.
 */
export function ocupacoesSop(rede: Rede, malha: Malha, correcao: Record<string, Correcao> = {}, pista: Pt[][] | null = null): OcupacaoSop[] {
  if (malha.tipo !== 'SOP' || malhaSopSemKm(malha)) return [];
  const novos = redeNova(rede).filter((v) => v.pts.length >= 2);
  if (novos.length === 0) return [];
  const caixas = novos.map((v) => caixaDe(v.pts));

  const rodovias = new Map<string, number[]>();
  malha.linhas.forEach((l, i) => {
    if (!l.trecho || l.pts.length < 2) return;
    const lista = rodovias.get(l.nome) ?? [];
    lista.push(i);
    rodovias.set(l.nome, lista);
  });

  const sentidos = sentidoDosTrechos(malha);
  const saida: OcupacaoSop[] = [];
  for (const [rodovia, indices] of rodovias) {
    const cor = correcao[rodovia];
    const maior = Math.max(LARGURA_SOP.dupla, LARGURA_CE085.norte, cor?.largura?.valor ?? 0);
    // só os segmentos do eixo perto de algum vão novo: a malha inteira é grande e o buffer dela é lento
    const segs: Seg[] = [];
    for (const i of indices) {
      const l = malha.linhas[i];
      if (!caixas.some((c) => tocam(caixaDe(l.pts), c, maior + 1))) continue;
      const cad = sentidos.get(i)!;
      let s0 = cad.partes.find((p) => p.linha === i)!.offset;
      for (let k = 0; k + 1 < l.pts.length; k++) {
        const a = l.pts[k], b = l.pts[k + 1];
        const cs = caixaDe([a, b]);
        if (caixas.some((c) => tocam(cs, c, maior + 1))) segs.push({ a, b, s0, linha: i, trecho: l.trecho!, cad });
        s0 += Math.hypot(b[0] - a[0], b[1] - a[1]);
      }
    }
    if (segs.length === 0) continue;

    // trecho mais perto da rede: dá a situação (largura) e vai para o e-mail
    const redeGeo = G.uniao(novos.map((v) => G.linha(v.pts)));
    let trecho = segs[0].trecho, menor = Infinity;
    for (const s of segs) {
      const d = G.distancia(G.linha([s.a, s.b]), redeGeo);
      if (d < menor) { menor = d; trecho = s.trecho; }
    }
    if (menor > maior) continue;

    // largura de cada lado (P10): a correção do projetista vence a malha.
    // Pista dupla: cada pista é uma linha da malha (DUPD/DUPE) e a faixa vale 30 m de cada uma; o lado sai da pista
    // mais perto. A confirmar com a SOP (R7): se os 30 m contam do eixo do canteiro, a faixa real é outra.
    const ce085 = !cor?.largura && ehCe085(rodovia);
    const base = cor?.largura?.valor ?? (/^DUP/i.test(trecho.situacao.trim()) ? LARGURA_SOP.dupla : LARGURA_SOP.simples);
    const fonteLargura = cor?.largura?.fonte ?? 'malha';
    // R12: com a pista do CAD a faixa conta do eixo do CAD, com a mesma largura
    const achada = pista && pista.length ? pistaDoCad(pista, segs, ce085 ? LARGURA_CE085.norte : base) : null;
    const cad = achada === 'ambigua' ? null : achada;
    const eixos = cad ? [cad.eixo] : corridas(segs);
    let faixa: Geo;
    if (ce085) {
      // 25 m dos dois lados + o lado norte até 35 m (norte = esquerda do desenho quando ele anda para leste)
      faixa = G.uniao([
        G.engrossa(G.uniao(eixos.map((e) => G.linha(e))), LARGURA_CE085.sul, SEGMENTOS),
        ...eixos.map((e) => G.engrossaLado(G.linha(e), e[e.length - 1][0] - e[0][0] >= 0 ? LARGURA_CE085.norte : -LARGURA_CE085.norte, SEGMENTOS)),
      ]);
    } else {
      faixa = G.engrossa(G.uniao(eixos.map((e) => G.linha(e))), base, SEGMENTOS);
    }

    // pedaços de cada vão novo dentro da faixa
    const pedacos: { vao: Vao; pts: Pt[] }[] = [];
    const vaos: Vao[] = [];
    let metros = 0, fora = 0;
    for (const v of novos) {
      const total = comprimento(v.pts);
      if (G.distancia(G.linha(v.pts), faixa) > 0) { fora += total; continue; }
      const ps = G.dentro(v.pts, faixa);
      const dentro = ps.reduce((s, p) => s + comprimento(p), 0);
      fora += Math.max(0, total - dentro);
      if (dentro <= 0) continue;
      vaos.push(v);
      for (const p of ps) pedacos.push({ vao: v, pts: p });
      metros += dentro * fatorDoVao(v);
    }
    if (pedacos.length === 0 || metros < MIN_DENTRO) continue;

    // trechos usados no km e no lado: os de sentido a confirmar viram aviso
    const usados = new Set<SentidoTrecho>();
    const proj = (p: Pt): Proj => { const r = projetar(segs, p); usados.add(r.seg.cad); return r; };

    // km das pontas da rede dentro da faixa (R5)
    const kms = pedacos.flatMap((p) => [kmDaProj(proj(p.pts[0])), kmDaProj(proj(p.pts[p.pts.length - 1]))]);
    let kmIni = Math.min(...kms), kmFim = Math.max(...kms);

    // lado, lado norte (CE-085) e ângulo médio com o eixo, pesados pelo comprimento (a cada metro, no máximo)
    let pesoLado = 0, pesoNorte = 0, somaAng = 0, somaComp = 0;
    for (const { pts } of pedacos) {
      for (let k = 0; k + 1 < pts.length; k++) {
        const a = pts[k], b = pts[k + 1];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l === 0) continue;
        const n = Math.max(1, Math.ceil(l));
        for (let m = 0; m < n; m++) {
          const f = (m + 0.5) / n;
          const p: Pt = [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])];
          const pr = proj(p);
          pesoLado += Math.sign(ladoDaProj(pr)) * (l / n);
          pesoNorte += (norteDaProj(pr) ? 1 : -1) * (l / n);
        }
        const { seg } = projetar(segs, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
        somaAng += angulo([b[0] - a[0], b[1] - a[1]], [seg.b[0] - seg.a[0], seg.b[1] - seg.a[1]]) * l;
        somaComp += l;
      }
    }
    const lado: OcupacaoSop['lado'] = pesoLado >= 0 ? 'esquerdo' : 'direito';
    const largura = ce085 ? (pesoNorte >= 0 ? LARGURA_CE085.norte : LARGURA_CE085.sul) : base;

    // tipo (R4): cruza o eixo = travessia; senão sai da faixa e é mais perpendicular que paralelo = transversal
    const menorAng = anguloDaTravessia(vaos, segs);
    const tipo: TipoOcupacao = menorAng !== null ? 'travessia'
      : fora >= MIN_DENTRO && somaComp > 0 && somaAng / somaComp > 45 ? 'transversal' : 'paralelismo';
    // rede conjugada conta como MT (vai na coluna G da Rev.08, decisão do Italo, 04/12)
    const tensao: OcupacaoSop['tensao'] = vaos.some((v) => v.tipo !== 'BT') ? 'MT' : 'BT';

    // D5 (04/12): a travessia mede o vão de centro a centro dos postes, como o processo enviado (o DXF desenha o vão de
    // borda a borda do símbolo, até 1,25 m mais curto em cada ponta). Só a ponta do vão dentro da faixa e só vão sem a etiqueta de metros (ela já é o
    // vão inteiro). A leitura da rede do kit ambiental não muda; o paralelismo continua de borda a borda (o enviado bate)
    if (tipo === 'travessia') {
      for (const p of pedacos) {
        if (p.vao.vaoEtiqueta !== undefined) continue;
        for (const q of [p.pts[0], p.pts[p.pts.length - 1]]) {
          if (!pontaDoVaoEm(q, p.vao)) continue;
          const c = centroDoPoste(rede, q);
          if (c) metros += distP(q, c);
        }
      }
    }
    const derivacao = tipo === 'transversal' ? derivacaoDe(novos, vaos, rede) : undefined;

    // T13 (d): a travessia tem um km só, o do ponto onde a rede cruza o eixo (como no processo enviado)
    let cruza: Pt | null = null;
    if (tipo === 'travessia') {
      cruza = cruzamento(vaos.map((v) => v.pts), corridas(segs));
      if (cruza) kmIni = kmFim = kmDaProj(proj(cruza));
    }
    // pontos onde a rede sai da faixa: ponta de pedaço que não é ponta do vão (o corte do vão no limite da faixa)
    const saidas = pedacos.flatMap((p) => [p.pts[0], p.pts[p.pts.length - 1]].filter((q) => !pontaDoVaoEm(q, p.vao)))
      .map((ponto) => ({ ponto, km: kmDaProj(proj(ponto)) }));

    // eixo e limites: o pedaço da rodovia perto da rede, no sentido do km
    const [x0, y0, x1, y1] = caixaDe(pedacos.flatMap((p) => p.pts));
    const caixa = G.caixa(x0 - FOLGA_EIXO, y0 - FOLGA_EIXO, x1 + FOLGA_EIXO, y1 + FOLGA_EIXO);
    const perto = indices.map((i) => malha.linhas[i].pts).filter((pts) => tocam(caixaDe(pts), [x0, y0, x1, y1], FOLGA_EIXO));
    const cortes = G.linhas(G.costura(G.intersecao(G.uniao(perto.map((p) => G.linha(p))), caixa)));
    let eixo = cortes.reduce<Pt[]>((m, c) => (comprimento(c) > comprimento(m) ? c : m), []);
    if (eixo.length >= 2 && kmDaProj(projetar(segs, eixo[0])) > kmDaProj(projetar(segs, eixo[eixo.length - 1]))) eixo = [...eixo].reverse();
    let esq = base, dir = base;
    if (ce085 && eixo.length >= 2) {
      const esqNorte = eixo[eixo.length - 1][0] - eixo[0][0] >= 0;
      esq = esqNorte ? LARGURA_CE085.norte : LARGURA_CE085.sul;
      dir = esqNorte ? LARGURA_CE085.sul : LARGURA_CE085.norte;
    }
    const limites: [Pt[], Pt[]] = eixo.length >= 2 ? [deslocada(eixo, esq), deslocada(eixo, -dir)] : [[], []];

    const avisos: Aviso[] = [];
    for (const c of usados) {
      if (!c.duvida) continue;
      avisos.push({
        nivel: 'amarelo',
        codigo: 'SOP_SENTIDO_KM',
        texto: `${rodovia}, trecho do km ${kmTexto(c.trecho.kmIni)} ao ${kmTexto(c.trecho.kmFim)}: sentido do km a confirmar (${c.duvida})`,
        comoCorrigir: 'Confira no Google Earth para que lado o km cresce neste trecho (placa de km ou trecho vizinho). O km e o lado da ocupação dependem disso.',
      });
    }
    if (cor?.kmTabela !== undefined) {
      const t = cor.kmTabela;
      const dif = (t < kmIni ? kmIni - t : t > kmFim ? t - kmFim : 0) * 1000;
      if (dif > DIVERGENCIA_KM) {
        const malhaTxt = kmTexto(kmIni) === kmTexto(kmFim) ? kmTexto(kmIni) : `${kmTexto(kmIni)} a ${kmTexto(kmFim)}`;
        avisos.push({
          nivel: 'amarelo',
          codigo: 'SOP_KM_DIVERGE',
          texto: `${rodovia}: o km pela malha da SOP 2025 é ${malhaTxt} e o da tabela é ${kmTexto(t)}, diferença de ${Math.round(dif)} m`,
          comoCorrigir: 'Escolha o km que vai no processo. Vale a malha da SOP 2025; se a SOP já respondeu outro km, use o dela.',
        });
      }
    }

    if (!cad && pista === null) {
      // rede de KML (ou sem DXF aberto): não há CAD para olhar
      avisos.push({
        nivel: 'amarelo',
        codigo: 'SOP_PISTA_PELA_MALHA',
        texto: 'A rede não veio de um CAD com a pista desenhada: a distância e os metros foram medidos pela malha SOP e podem diferir alguns metros',
        comoCorrigir: 'Confira a largura da plataforma digitada. Para medir pela pista, abra o DXF do projeto com os dois bordos da pista desenhados.',
      });
    } else if (achada === 'ambigua') {
      avisos.push({
        nivel: 'amarelo',
        codigo: 'SOP_PISTA_CAD_AMBIGUA',
        texto: 'O CAD tem mais de uma pista desenhada na camada Rodoviária: a distância e os metros foram medidos pela malha SOP; confira no desenho',
        comoCorrigir: 'Confira no DXF qual é a pista da rodovia (pista dupla com canteiro ou marginal paralela). Deixe na camada Rodoviária só os dois bordos dela e abra o projeto de novo, ou confira a largura da plataforma digitada.',
      });
    } else if (!cad) {
      avisos.push({
        nivel: 'amarelo',
        codigo: 'SOP_PISTA_PELA_MALHA',
        texto: 'A pista não está desenhada no CAD (camada RODOVIÁRIA): a distância e os metros foram medidos pela malha SOP e podem diferir alguns metros',
        comoCorrigir: 'Desenhe os dois bordos da pista no DXF, numa camada com RODOVIÁRIA, PISTA ou ESTRADA no nome, e abra o projeto de novo. Sem isso, confira a largura da plataforma digitada.',
      });
    }

    saida.push({
      rodovia, lado, kmIni, kmFim, tipo, tensao, metros, area: metros * FAIXA[tensao], largura, fonteLargura,
      angulo: menorAng, eixo, limites, vaos, avisos, trecho, medida: cad ? 'pista do CAD' : 'malha SOP', pista: cad, cruza, saidas,
      ...(derivacao !== undefined ? { derivacao } : {}),
    });
  }
  return saida;
}

// ponto q é a ponta do vão v (e não o corte do vão no limite da faixa)
const pontaDoVaoEm = (q: Pt, v: Vao): boolean => distP(q, v.pts[0]) <= 0.01 || distP(q, v.pts[v.pts.length - 1]) <= 0.01;

// centro do poste mais perto da ponta do vão, até TOL_PONTA_VAO
function centroDoPoste(rede: Rede, q: Pt): Pt | null {
  let melhor: Pt | null = null, dm = TOL_PONTA_VAO;
  for (const p of rede.postes) { const d = distP(p.ponto, q); if (d <= dm) { melhor = p.ponto; dm = d; } }
  return melhor;
}

/**
 * Derivação da transversal (D4): os vãos novos do mesmo tipo (MT/CONJ juntos, ou BT) ligados aos vãos da ocupação, um
 * ao outro pela ponta (o mesmo poste, até TOL_PONTA_VAO de cada ponta, ou as pontas a menos de 0,5 m). Para na rede
 * existente porque só entra vão novo. Soma pela etiqueta de metros (fatorDoVao), como o enviado.
 */
function derivacaoDe(novos: Vao[], daOcupacao: Vao[], rede: Rede): number {
  const mt = (v: Vao): boolean => v.tipo !== 'BT';
  const classe = daOcupacao.some(mt);
  const candidatos = novos.filter((v) => mt(v) === classe);
  const pontas = (v: Vao): Pt[] => [v.pts[0], v.pts[v.pts.length - 1]];
  const ligados = (a: Vao, b: Vao): boolean => pontas(a).some((p) => pontas(b).some((q) => {
    if (distP(p, q) <= 0.5) return true;
    const c = centroDoPoste(rede, p);
    return c !== null && c === centroDoPoste(rede, q);
  }));
  const dentro = new Set<Vao>(daOcupacao);
  const fila = [...daOcupacao];
  while (fila.length) {
    const v = fila.pop()!;
    for (const w of candidatos) if (!dentro.has(w) && ligados(v, w)) { dentro.add(w); fila.push(w); }
  }
  return [...dentro].reduce((s, v) => s + comprimento(v.pts) * fatorDoVao(v), 0);
}

/**
 * Poste na faixa da SOP: distBordo = distância ao eixo − metade da plataforma (P11); null sem a largura da plataforma.
 * estado: EXISTENTE, A IMPLANTAR ou TROCA (conta como implantado); situacao: o texto da relação ("A IMPLANTAR 600/12
 * (substitui 300/9)", "EXISTENTE 600/12 N1 (FORA DA FAIXA)"). fora: o poste fica fora da faixa.
 */
export interface PosteSop {
  poste: Poste; nome: string; situacao: string; lado: 'direito' | 'esquerdo'; distBordo: number | null;
  estado: EstadoPoste; fora: boolean;
}

/**
 * O que o rótulo do poste no DXF diz dele (T13). Nas 3 obras enviadas o rótulo (camada DESCRICAOPROJETADA) fica longe do
 * poste (13 a 55 m), mas traz a coordenada escrita dele ("500123,9100456"), a mesma da relação enviada: é ela que liga o
 * rótulo ao poste. Linhas: o tipo do poste ("600/12 N1"; com (1) é novo, com (3) é retirado: (3) e (1) juntos = troca),
 * o transformador (TR75, 75KVA) e, às vezes, o nome na última linha ("P2").
 */
export interface RotuloPoste { nome?: string; estado?: EstadoPoste; tipo?: string; substitui?: string; transformador?: boolean }

// m: coordenada escrita no rótulo até o centro do poste (as escritas são arredondadas ao metro; nas obras enviadas, até 1,4 m)
const TOL_COORD_ROTULO = 3;
// m: até aqui o rótulo ainda liga, mas só sem dúvida: um poste só a essa distância e a coordenada escrita em um rótulo só
// (04/12, decisão do Italo: numa obra de teste a coordenada escrita ficou a 4,9 e 5,2 m do poste desenhado)
const TOL_COORD_ROTULO_LONGE = 10;
// m: pedaço solto (tipo do poste, nome) até a coordenada do rótulo, quando cada um é um texto no CAD. Na obra de teste o
// tipo fica 3,3 m acima da coordenada e o nome 6,4 m; nos rótulos de poste existente, até 14,8 m
const PERTO_PEDACO = 15;
// (a coordenada do poste em UTM: o x pode vir com o 0 na frente, "0412345"; só números inteiros, sem casa decimal)
const RE_COORD_ROTULO = /^\(?\s*(\d{1,7})\s*[,;]\s*(\d{1,7})\s*\)?$/;
// tipo do poste: (prefixo) altura/esforço e o engaste de uma ou duas letras e número ("600/12 N1", "1000/12 M2",
// "600/10,5 N1", "600/12 MB3")
const RE_TIPO_POSTE = /^(?:\((\d)\))?\s*(\d{3,4}\/\d{1,2}(?:[,.]\d)?)(?:\s+([A-Z]{1,2}\d)(?![A-Z0-9]))?/i;
const RE_NOME_POSTE = /^P[O0]?\d{1,3}$/i;
const RE_TRAFO = /^TR\d|KVA/i;

function lerRotulo(linhas: string[]): RotuloPoste {
  const r: RotuloPoste = {};
  const novos: string[] = [], retirados: string[] = [], existentes: string[] = [];
  for (const l0 of linhas) {
    const l = l0.trim();
    const m = RE_TIPO_POSTE.exec(l);
    if (m) {
      const tipo = m[3] ? `${m[2]} ${m[3].toUpperCase()}` : m[2];
      // (2) realocado: entra como a implantar na posição nova (a confirmar: nenhuma das 3 obras enviadas tem)
      (m[1] === '1' || m[1] === '2' ? novos : m[1] === '3' ? retirados : existentes).push(tipo);
    }
    if (RE_TRAFO.test(l)) r.transformador = true;
    if (RE_NOME_POSTE.test(l)) r.nome = l.toUpperCase().replace(/^P0/, 'PO');
  }
  if (novos.length && retirados.length) { r.estado = 'TROCA'; r.tipo = novos[0]; r.substitui = retirados[0]; }
  else if (novos.length) { r.estado = 'A IMPLANTAR'; r.tipo = novos[0]; }
  else if (existentes.length) { r.estado = 'EXISTENTE'; r.tipo = existentes[0]; }
  return r;
}

/** Um rótulo do DXF: a coordenada escrita (q), as linhas dele (com os pedaços soltos juntados) e o poste mais perto de q. */
interface RotuloLido { q: Pt; chave: string; rot: RotuloPoste; poste: Poste | null; d: number; perto: number }

const temConteudo = (r: RotuloPoste): boolean => Object.keys(r).length > 0;
const ehPedaco = (t: TextoDxf): boolean =>
  !t.linhas.some((l) => RE_COORD_ROTULO.test(l.trim())) && t.linhas.some((l) => RE_TIPO_POSTE.test(l.trim()) || RE_NOME_POSTE.test(l.trim()));

/**
 * Os rótulos do DXF. Rótulo = texto com a coordenada escrita. Quando o texto é só a coordenada, os pedaços soltos (texto
 * com o tipo do poste ou o nome, sem coordenada) a até PERTO_PEDACO entram nele; cada pedaço vai para a coordenada mais perto.
 */
function lerRotulos(textos: TextoDxf[], postes: Poste[]): RotuloLido[] {
  const coords: { t: TextoDxf; q: Pt; linhas: string[]; so: boolean }[] = [];
  for (const t of textos) {
    const l = t.linhas.find((x) => RE_COORD_ROTULO.test(x.trim()));
    if (!l) continue;
    const m = RE_COORD_ROTULO.exec(l.trim())!;
    coords.push({ t, q: [Number(m[1]), Number(m[2])], linhas: [...t.linhas], so: t.linhas.length === 1 });
  }
  const sos = coords.filter((c) => c.so);
  if (sos.length) {
    for (const t of textos) {
      if (!ehPedaco(t)) continue;
      let dono: (typeof coords)[number] | null = null, dm = PERTO_PEDACO;
      for (const c of sos) { const d = distP(c.t.ponto, t.ponto); if (d <= dm) { dono = c; dm = d; } }
      if (dono) dono.linhas.push(...t.linhas);
    }
  }
  return coords.map((c) => {
    let poste: Poste | null = null, d = Infinity, perto = 0;
    for (const p of postes) {
      const e = distP(p.ponto, c.q);
      if (e <= TOL_COORD_ROTULO_LONGE) perto++;
      if (e < d) { poste = p; d = e; }
    }
    return { q: c.q, chave: `${c.q[0]},${c.q[1]}`, rot: lerRotulo(c.linhas), poste, d, perto };
  });
}

/**
 * Rótulos do DXF ligados aos postes pela coordenada escrita neles, por id do poste. Até 3 m do poste liga ao mais perto;
 * de 3 a 10 m só sem dúvida (um poste só até 10 m, a coordenada escrita em um rótulo só, poste ainda sem rótulo).
 * Rótulo sem nada além da coordenada (ex.: LOCAL DA OBRA) não toma o lugar de um rótulo com o tipo ou o nome.
 */
export function rotulosDosPostes(textos: TextoDxf[], postes: Poste[]): Map<string, RotuloPoste> {
  const r = new Map<string, RotuloPoste>();
  const lidos = lerRotulos(textos, postes);
  for (const l of lidos) {
    if (!l.poste || l.d > TOL_COORD_ROTULO) continue;
    const ja = r.get(l.poste.id);
    if (!ja || (!temConteudo(ja) && temConteudo(l.rot))) r.set(l.poste.id, l.rot);
  }
  const vezes = new Map<string, number>();
  for (const l of lidos) if (temConteudo(l.rot)) vezes.set(l.chave, (vezes.get(l.chave) ?? 0) + 1);
  for (const l of lidos) {
    if (!l.poste || l.d <= TOL_COORD_ROTULO || l.d > TOL_COORD_ROTULO_LONGE || !temConteudo(l.rot)) continue;
    if (l.perto !== 1 || (vezes.get(l.chave) ?? 0) > 1 || r.has(l.poste.id)) continue;
    r.set(l.poste.id, l.rot);
  }
  return r;
}

const distTexto = (d: number): string => (d >= 1000 ? `${numBr(d / 1000)} km` : `${numBr(d)} m`);

/**
 * Amarelo: rótulos do DXF (com o tipo ou o nome do poste) cuja coordenada escrita fica a mais de 3 m do poste desenhado.
 * A relação usa a posição do desenho, mas o CAD que vai para a SOP mostra a coordenada escrita.
 */
export function avisoCoordenadasDosRotulos(textos: TextoDxf[], postes: Poste[]): Aviso | null {
  if (!postes.length) return null;
  const lidos = lerRotulos(textos, postes).filter((l) => temConteudo(l.rot));
  const longe = lidos.filter((l) => l.d > TOL_COORD_ROTULO);
  // a mesma coordenada escrita em rótulos de nomes diferentes: um deles está errado (a cópia do mesmo rótulo não conta)
  const nomesPor = new Map<string, string[]>();
  for (const l of lidos) {
    if (!l.rot.nome) continue;
    const n = nomesPor.get(l.chave) ?? [];
    if (!n.includes(l.rot.nome)) nomesPor.set(l.chave, [...n, l.rot.nome]);
  }
  const repetidas = [...nomesPor].filter(([, n]) => n.length > 1);
  if (!longe.length && !repetidas.length) return null;
  const partes: string[] = [];
  if (longe.length) {
    const lista = longe.map((l) => `${l.rot.nome ?? `(${l.chave})`} (${distTexto(l.d)})`);
    partes.push(`${longe.length > 1 ? `${longe.length} rótulos de poste no CAD têm` : 'Um rótulo de poste no CAD tem'} a coordenada escrita longe do poste desenhado: ${lista.join(', ')}`);
  }
  if (repetidas.length) {
    const lista = repetidas.map(([chave, n]) => `${n.slice(0, -1).join(', ')} e ${n[n.length - 1]} com a mesma coordenada (${chave})`);
    partes.push(`${longe.length ? 'r' : 'R'}ótulos com a coordenada repetida: ${lista.join('; ')}`);
  }
  return {
    nivel: 'amarelo',
    codigo: 'SOP_COORD_ROTULO',
    texto: partes.join('; '),
    comoCorrigir: `Confira a coordenada escrita nesses rótulos no CAD. Até ${TOL_COORD_ROTULO_LONGE} m, sem outro poste perto, o site ligou o rótulo ao poste mais perto; os outros ficaram com o nome automático: digite o nome na tabela dos postes.`,
  };
}

/** Texto da situação na relação, como nas relações enviadas. */
export function textoSituacao(estado: EstadoPoste, tipo = '', substitui = '', transformador = false, fora = false): string {
  const base = estado === 'TROCA' ? 'A IMPLANTAR' : estado;
  return [base, tipo, estado === 'TROCA' ? `(substitui ${substitui || 'o existente'})` : '', transformador ? '(TRANSFORMADOR)' : '', fora ? '(FORA DA FAIXA)' : '']
    .filter((x) => x !== '').join(' ');
}

// m: ponta do vão até o centro do poste. O vão nasce na borda do símbolo (nas obras enviadas, até 1,25 m do centro);
// o mesmo valor da leitura da rede (TOL_TOCA_POSTE de rede.ts)
const TOL_PONTA_VAO = 2;
const arredonda2 = (n: number): number => Math.round(n * 100) / 100;
const numBr = (n: number): string => n.toFixed(2).replace('.', ',');

// distância ao eixo (polilinha), lado e posição ao longo dele: cruz > 0 = esquerda de quem anda no sentido do km
// (o eixo da ocupação já vem nele); s = metros desde o início do eixo, cresce com o km
function distanciaAoEixo(eixo: Pt[], p: Pt): { d: number; cruz: number; s: number } {
  let melhor = { d: Infinity, cruz: 0, s: 0 };
  let s0 = 0;
  for (let k = 0; k + 1 < eixo.length; k++) {
    const a = eixo[k], b = eixo[k + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const c = dx * dx + dy * dy;
    const t = c === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / c));
    const d = Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
    if (d < melhor.d) melhor = { d, cruz: dx * (p[1] - a[1]) - dy * (p[0] - a[0]), s: s0 + t * Math.sqrt(c) };
    s0 += Math.sqrt(c);
  }
  return melhor;
}

/**
 * Postes da ocupação (R11): os das pontas dos vãos da rede nova que entram na faixa, um por ponta (o mais perto, até
 * 2 m), na ordem ao longo da rede. Começa pela ponta de menor km; na transversal, pela ponta mais perto do eixo (de
 * dentro da faixa para fora); na travessia, pelo lado esquerdo (como nas relações enviadas). Poste da rede existente
 * que só fica perto não entra. Na transversal entram só os postes dos vãos que entram na faixa (o de dentro e o 1º de
 * fora), não a derivação inteira (decisão do Italo, 03/12).
 */
function postesDaOcupacao(rede: Rede, o: OcupacaoSop): Poste[] {
  const doPonto = (q: Pt): Poste | null => {
    let melhor: Poste | null = null, dm = TOL_PONTA_VAO;
    for (const p of rede.postes) { const d = distP(p.ponto, q); if (d <= dm) { melhor = p; dm = d; } }
    return melhor;
  };
  const vizinhos = new Map<Poste, Poste[]>();
  const ligar = (a: Poste, b: Poste | null) => {
    const l = vizinhos.get(a) ?? [];
    if (b && b !== a && !l.includes(b)) l.push(b);
    vizinhos.set(a, l);
  };
  for (const v of o.vaos) {
    if (v.pts.length < 2) continue;
    const a = doPonto(v.pts[0]), b = doPonto(v.pts[v.pts.length - 1]);
    if (a) ligar(a, b);
    if (b) ligar(b, a);
  }
  const pos = new Map([...vizinhos.keys()].map((p) => [p, distanciaAoEixo(o.eixo, p.ponto)]));
  // travessia: do lado esquerdo para o direito, como a travessia enviada (P1 esquerdo, P2 direito; a confirmar com
  // mais processos: o km das duas pontas é quase o mesmo e não serve para ordenar)
  const chave = (p: Poste): number => {
    const { d, s, cruz } = pos.get(p)!;
    return o.tipo === 'transversal' ? d : o.tipo === 'travessia' ? (cruz >= 0 ? 0 : 1e9) + s : s;
  };
  // pontas da rede primeiro (um vizinho só), depois o resto (rede em anel), cada grupo pela chave
  const inicios = [...vizinhos.keys()].sort((a, b) =>
    Number(vizinhos.get(a)!.length > 1) - Number(vizinhos.get(b)!.length > 1) || chave(a) - chave(b));
  const ordem: Poste[] = [];
  const visto = new Set<Poste>();
  for (const ini of inicios) {
    if (visto.has(ini)) continue;
    const pilha = [ini];
    while (pilha.length) {
      const p = pilha.pop()!;
      if (visto.has(p)) continue;
      visto.add(p);
      ordem.push(p);
      // o vizinho de menor chave sai primeiro da pilha
      pilha.push(...vizinhos.get(p)!.filter((q) => !visto.has(q)).sort((a, b) => chave(b) - chave(a)));
    }
  }
  return ordem;
}

/**
 * Nome de cada poste da ocupação (T13): o corrigido pelo projetista, senão o do rótulo do DXF ("P2"), senão o número do
 * poste novo lido pela rede ("12" vira P12), senão P1, P2... pela posição na ordem da rede, pulando nome já usado. As
 * relações enviadas usam P1, P2... (a paralelismo usa P0, PO1, PO2, PO3: o projetista corrige na tela; a confirmar).
 */
function nomesDosPostes(ordem: Poste[], rotulos?: Map<string, RotuloPoste>, edicoes?: Record<string, EdicaoPoste>): Map<Poste, string> {
  const r = new Map<Poste, string>();
  const usados = new Set<string>();
  for (const p of ordem) {
    const n = edicoes?.[p.id]?.nome?.trim() || rotulos?.get(p.id)?.nome || (p.numero?.trim() ? (/^\d+$/.test(p.numero.trim()) ? `P${p.numero.trim()}` : p.numero.trim()) : '');
    if (n) { r.set(p, n); usados.add(n.toUpperCase()); }
  }
  ordem.forEach((p, i) => {
    if (r.has(p)) return;
    let k = i + 1;
    while (usados.has(`P${k}`)) k++;
    r.set(p, `P${k}`);
    usados.add(`P${k}`);
  });
  return r;
}

/**
 * Postes da ocupação (ver postesDaOcupacao) com a distância de cada um ao bordo da pista: o bordo desenhado no CAD
 * quando a ocupação tem a pista do CAD (R12); senão eixo da malha menos metade da plataforma (P11).
 * plataforma: largura da pista digitada pelo projetista, em m (null = ainda não digitada). Poste a menos de 3,00 m do
 * bordo é vermelho (NT 01.1 item 6.1). Pista dupla: a distância vai até o eixo desenhado (a confirmar).
 * Poste fora da faixa (ponta de vão que sai dela) entra com "(FORA DA FAIXA)" na situação, como na relação enviada.
 */
export function postesNaFaixa(
  rede: Rede, o: OcupacaoSop, plataforma: number | null,
  extra: { rotulos?: Map<string, RotuloPoste>; edicoes?: Record<string, EdicaoPoste> } = {},
): { postes: PosteSop[]; avisos: Aviso[] } {
  const postes: PosteSop[] = [];
  const avisos: Aviso[] = [];
  const meia = plataforma === null ? null : plataforma / 2;
  if (o.eixo.length < 2) return { postes, avisos };
  const alemDaPista: string[] = []; // postes longe demais da pista desenhada: medidos pela malha
  let pelaMalha = !o.pista;
  const ordem = postesDaOcupacao(rede, o);
  const nomes = nomesDosPostes(ordem, extra.rotulos, extra.edicoes);
  for (const poste of ordem) {
    const { d, cruz } = distanciaAoEixo(o.eixo, poste.ponto);
    // R12: com a pista do CAD, até o bordo desenhado do lado do poste (a plataforma digitada não entra)
    const doCad = o.pista ? distanciaAoBordoCad(o.pista, poste.ponto) : null;
    const nome = nomes.get(poste)!;
    if (o.pista && doCad === null) { alemDaPista.push(nome); pelaMalha = true; }
    const distBordo = doCad !== null ? arredonda2(doCad) : meia === null ? null : arredonda2(d - meia);
    const dFaixa = o.pista ? distanciaAoEixo(o.pista.eixo, poste.ponto).d : d;
    // situação: a correção do projetista vence o rótulo do DXF, que vence o poste novo/existente da leitura da rede
    const rot = extra.rotulos?.get(poste.id) ?? {};
    const ed = extra.edicoes?.[poste.id] ?? {};
    const estado: EstadoPoste = ed.estado ?? rot.estado ?? (poste.novo ? 'A IMPLANTAR' : 'EXISTENTE');
    const fora = dFaixa > o.largura;
    // o tipo do rótulo só vale se a correção não mudou de existente para novo (ou ao contrário)
    const mesmoLado = (a: EstadoPoste | undefined) => a === undefined || (a === 'EXISTENTE') === (estado === 'EXISTENTE');
    const tipo = mesmoLado(rot.estado) ? rot.tipo ?? '' : '';
    const situacao = textoSituacao(estado, tipo, rot.estado === 'TROCA' ? rot.substitui : '', !!rot.transformador && estado === 'EXISTENTE', fora);
    postes.push({ poste, nome, situacao, lado: cruz >= 0 ? 'esquerdo' : 'direito', distBordo, estado, fora });
    if (distBordo !== null && distBordo < DIST_MIN_PLATAFORMA) {
      avisos.push({
        nivel: 'vermelho',
        codigo: 'SOP_POSTE_PERTO',
        texto: `${o.rodovia}: o poste ${nome} fica a ${numBr(distBordo)} m do bordo da pista, menos de ${numBr(DIST_MIN_PLATAFORMA)} m`,
        comoCorrigir: 'Afaste o poste para pelo menos 3,00 m do bordo da pista (NT 01.1 item 6.1) ou confira a largura da pista digitada.',
      });
    }
  }
  // M3: nome repetido (digitado ou do rótulo) sai na relação e no KML sem dizer qual poste é qual: amarelo
  const porNome = new Map<string, string[]>();
  for (const p of postes) porNome.set(p.nome.toUpperCase(), [...(porNome.get(p.nome.toUpperCase()) ?? []), p.nome]);
  for (const [nome, lista] of porNome) {
    if (lista.length < 2) continue;
    avisos.push({
      nivel: 'amarelo',
      codigo: 'SOP_NOME_REPETIDO',
      texto: `${o.rodovia}: o nome ${nome} está em mais de um poste (${lista.join(', ')})`,
      comoCorrigir: 'Na tabela dos postes, dê um nome diferente a cada poste: a relação e o KML usam o nome para dizer qual é qual.',
    });
  }
  if (alemDaPista.length) {
    avisos.push({
      nivel: 'amarelo',
      codigo: 'SOP_PISTA_PELA_MALHA',
      texto: `${o.rodovia}: ${alemDaPista.length > 1 ? `os postes ${alemDaPista.join(', ')} ficam` : `o poste ${alemDaPista[0]} fica`} mais de ${ALCANCE_BORDO} m além da pista desenhada no CAD: a distância ao bordo foi medida pela malha SOP e pode diferir alguns metros`,
      comoCorrigir: 'Desenhe os bordos da pista no DXF até a altura desses postes e abra o projeto de novo, ou confira a largura da plataforma digitada.',
    });
  }
  if (plataforma === null && pelaMalha && postes.length > 0) {
    avisos.push({
      nivel: 'amarelo',
      codigo: 'SOP_SEM_PLATAFORMA',
      texto: `${o.rodovia}: sem a largura da plataforma da pista, o site não calcula a distância dos postes ao bordo`,
      comoCorrigir: 'Digite a largura da plataforma (pista mais acostamentos) desta rodovia, em metros.',
    });
  }
  return { postes, avisos };
}
