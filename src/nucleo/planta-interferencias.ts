// Interferências da planta: uma por trecho do caso e uma por poste sem rede, numeradas a partir do início da rede
// (I, II, III...). A distância é pela rede nova, não em linha reta; o desenho do arquivo (de trás para a frente
// ou não) não muda a ordem.
import type { Poste, Pt, Rede } from './tipos.ts';
import { caixaDePts as caixaDe, type Caixa, type Caso, type Intervencao, type Trecho } from './caso.ts';
import { redeNova } from './rede.ts';
import { inicioFimDaRede } from './obra.ts';
import { haDoTrecho } from './memorial.ts';
import { ehApp } from './figuras.ts';

// a regra do início e do fim mora em obra.ts (o memorial também usa); reexportada aqui para quem só monta a planta
export { inicioFimDaRede } from './obra.ts';

export interface Interferencia {
  numero: number; romano: string; iv: Intervencao;
  trecho: Trecho | null; poste: { poste: Poste; m2: number } | null;
  ponto: Pt; ha: number;
}

const TOL_NO = 0.01; // metros: pontas que se tocam são o mesmo ponto da rede
const TOL_SOBRE = 0.01; // metros: dois trechos na mesma linha
const MIN_COMUM = 0.5; // metros: o que o APP e a área têm de linha em comum para valerem o mesmo trecho
const RAIO_POSTE = 5; // metros: poste sem rede a menos disso da rede entra pela distância na rede
const TOL_TRECHO = 0.5; // metros: o trecho está em cima da rede; a folga só absorve o ruído do corte

const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

const ROMANOS: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
export function romano(n: number): string {
  let s = '';
  for (const [v, r] of ROMANOS) while (n >= v) { s += r; n -= v; }
  return s;
}

// ---------- a rede nova como grafo ----------

interface Aresta { a: number; b: number; len: number }
interface Grafo { nos: Pt[]; arestas: Aresta[]; vizinhos: { para: number; w: number }[][] }

function montarGrafo(rede: Rede): Grafo {
  const nos: Pt[] = [];
  const celulas = new Map<string, number[]>();
  const celula = (p: Pt): [number, number] => [Math.floor(p[0] / TOL_NO), Math.floor(p[1] / TOL_NO)];
  function noDe(p: Pt): number {
    const [cx, cy] = celula(p);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const n of celulas.get(`${cx + i},${cy + j}`) ?? []) if (dist(nos[n], p) <= TOL_NO) return n;
      }
    }
    nos.push(p);
    const k = `${cx},${cy}`;
    celulas.set(k, [...(celulas.get(k) ?? []), nos.length - 1]);
    return nos.length - 1;
  }
  const arestas: Aresta[] = [];
  const nosDoVao: number[][] = []; // vértices de cada vão novo
  for (const v of redeNova(rede)) {
    const meus: number[] = v.pts.map(noDe);
    nosDoVao.push(meus);
    for (let i = 0; i + 1 < v.pts.length; i++) {
      if (meus[i] !== meus[i + 1]) arestas.push({ a: meus[i], b: meus[i + 1], len: dist(v.pts[i], v.pts[i + 1]) });
    }
  }
  const vizinhos: Grafo['vizinhos'] = nos.map(() => []);
  for (const e of arestas) {
    vizinhos[e.a].push({ para: e.b, w: e.len });
    vizinhos[e.b].push({ para: e.a, w: e.len });
  }
  // o desenho deixa folga no símbolo do poste: a ponta de um vão chega aos vértices de outros vãos a até RAIO_POSTE.
  // Essas pontes só servem para medir a distância e a ordem; não são rede (nenhum ponto se projeta nelas).
  nosDoVao.forEach((meus, i) => {
    if (meus.length === 0) return;
    for (const ponta of new Set([meus[0], meus[meus.length - 1]])) {
      nosDoVao.forEach((outros, j) => {
        if (j === i) return;
        for (const n of outros) {
          const w = dist(nos[ponta], nos[n]);
          if (n !== ponta && w <= RAIO_POSTE) {
            vizinhos[ponta].push({ para: n, w });
            vizinhos[n].push({ para: ponta, w });
          }
        }
      });
    }
  });
  return { nos, arestas, vizinhos };
}

// fila de prioridade simples (heap binário) para o Dijkstra
function dijkstra(g: Grafo, inicio: number): number[] {
  const d: number[] = g.nos.map(() => Infinity);
  d[inicio] = 0;
  const heap: [number, number][] = [[0, inicio]];
  const sobe = (i: number) => {
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const desce = (i: number) => {
    for (;;) {
      const l = 2 * i + 1, r = l + 1;
      let m = i;
      if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
      if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
      if (m === i) break;
      [heap[m], heap[i]] = [heap[i], heap[m]];
      i = m;
    }
  };
  while (heap.length) {
    const [dn, n] = heap[0];
    const ultimo = heap.pop()!;
    if (heap.length) { heap[0] = ultimo; desce(0); }
    if (dn > d[n]) continue;
    for (const { para, w } of g.vizinhos[n]) {
      if (dn + w < d[para]) {
        d[para] = dn + w;
        heap.push([d[para], para]);
        sobe(heap.length - 1);
      }
    }
  }
  return d;
}

/**
 * Distância de um ponto até o início da rede, medida pela rede nova.
 * O início é o vértice mais perto do primeiro poste numerado; sem poste numerado, o primeiro ponto do primeiro vão;
 * sem vão, o primeiro poste novo. `ligado` diz se o ponto está a até `tolerancia` metros (padrão 5) de um pedaço de rede
 * ligado ao início; quando não está, `d` é a linha reta desde o início (e vem depois de tudo que é ligado).
 */
export function distanciaDoInicio(rede: Rede): (p: Pt, tolerancia?: number) => { ligado: boolean; d: number } {
  const g = montarGrafo(rede);
  const novos = redeNova(rede);
  const ref: Pt | null = inicioFimDaRede(rede)?.ini.ponto ?? novos[0]?.pts[0] ?? rede.postes.find((p) => p.novo)?.ponto ?? null;
  let d: number[] = [];
  if (ref && g.nos.length) {
    let inicio = 0;
    for (let i = 1; i < g.nos.length; i++) if (dist(g.nos[i], ref) < dist(g.nos[inicio], ref)) inicio = i;
    d = dijkstra(g, inicio);
  }
  const alcancadas = d.length ? g.arestas.filter((e) => Number.isFinite(d[e.a])) : [];
  return (p, tolerancia = RAIO_POSTE) => {
    let melhor: { lat: number; d: number } | null = null;
    for (const e of alcancadas) {
      const a = g.nos[e.a], b = g.nos[e.b];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const t = e.len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (e.len * e.len)));
      const lat = Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
      const dr = Math.min(d[e.a] + t * e.len, d[e.b] + (1 - t) * e.len);
      if (!melhor || lat < melhor.lat - 1e-9 || (Math.abs(lat - melhor.lat) <= 1e-9 && dr < melhor.d)) melhor = { lat, d: dr };
    }
    if (melhor && melhor.lat <= tolerancia) return { ligado: true, d: melhor.d };
    return { ligado: false, d: ref ? dist(ref, p) : 0 };
  };
}

// ---------- trechos em cima uns dos outros ----------

// metros de linha que dois segmentos têm em comum (na mesma reta, com folga de TOL_SOBRE)
function comumDoisSegmentos(p1: Pt, p2: Pt, q1: Pt, q2: Pt): number {
  const L = dist(p1, p2);
  if (L < 1e-9) return 0;
  const ux = (p2[0] - p1[0]) / L, uy = (p2[1] - p1[1]) / L;
  const lateral = (q: Pt): number => Math.abs(ux * (q[1] - p1[1]) - uy * (q[0] - p1[0]));
  if (lateral(q1) > TOL_SOBRE || lateral(q2) > TOL_SOBRE) return 0;
  const t1 = ux * (q1[0] - p1[0]) + uy * (q1[1] - p1[1]);
  const t2 = ux * (q2[0] - p1[0]) + uy * (q2[1] - p1[1]);
  return Math.max(0, Math.min(L, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2)));
}

function linhaEmComum(a: Pt[], b: Pt[]): number {
  let soma = 0;
  for (let i = 0; i + 1 < a.length; i++) {
    for (let j = 0; j + 1 < b.length; j++) soma += comumDoisSegmentos(a[i], a[i + 1], b[j], b[j + 1]);
  }
  return soma;
}

function meioDoTrecho(pts: Pt[]): Pt {
  let total = 0;
  for (let i = 0; i + 1 < pts.length; i++) total += dist(pts[i], pts[i + 1]);
  let falta = total / 2;
  for (let i = 0; i + 1 < pts.length; i++) {
    const c = dist(pts[i], pts[i + 1]);
    if (falta <= c && c > 0) {
      const f = falta / c;
      return [pts[i][0] + f * (pts[i + 1][0] - pts[i][0]), pts[i][1] + f * (pts[i + 1][1] - pts[i][1])];
    }
    falta -= c;
  }
  return pts[pts.length - 1];
}

// ---------- a numeração ----------

interface Item {
  iv: Intervencao; trecho: Trecho | null; poste: { poste: Poste; m2: number } | null;
  ponto: Pt; ha: number; app: boolean;
  grupo: number; d: number; // 0 = ligado à rede do início; d em centímetros
  chaveGrupo: number; chaveD: number; // a posição do trecho de área protegida em cima do qual a APP vem
  pts: Pt[];
}

const antes = (g1: number, d1: number, g2: number, d2: number): boolean => g1 < g2 || (g1 === g2 && d1 < d2);

export function interferencias(caso: Caso, rede: Rede): Interferencia[] {
  const noInicio = distanciaDoInicio(rede);
  const itens: Item[] = [];
  for (const iv of caso.intervencoes) {
    const app = ehApp(iv);
    for (const t of iv.trechos) {
      let melhor: number | null = null; // menor distância na rede entre os pontos do trecho
      let reta = Infinity; // menor distância em linha reta, para o trecho de pedaço solto
      for (const p of t.pts) {
        const r = noInicio(p, TOL_TRECHO);
        if (r.ligado) melhor = melhor === null ? r.d : Math.min(melhor, r.d);
        else reta = Math.min(reta, r.d);
      }
      const grupo = melhor === null ? 1 : 0;
      const d = Math.round((melhor ?? (Number.isFinite(reta) ? reta : 0)) * 100);
      itens.push({ iv, trecho: t, poste: null, ponto: meioDoTrecho(t.pts), ha: haDoTrecho(t), app, grupo, d, chaveGrupo: grupo, chaveD: d, pts: t.pts });
    }
    for (const x of iv.postesSemRede) {
      const r = noInicio(x.poste.ponto, RAIO_POSTE);
      const grupo = r.ligado ? 0 : 1;
      const d = Math.round(r.d * 100);
      itens.push({ iv, trecho: null, poste: x, ponto: x.poste.ponto, ha: x.m2 / 10000, app, grupo, d, chaveGrupo: grupo, chaveD: d, pts: [] });
    }
  }

  // o trecho de APP que está em cima de um trecho de área protegida vem logo antes dele
  const caixas = new Map<Item, Caixa>();
  const caixaDoItem = (i: Item) => { let c = caixas.get(i); if (!c) { c = caixaDe(i.pts); caixas.set(i, c); } return c; };
  const protegidos = itens.filter((i) => i.trecho && !i.app);
  for (const a of itens) {
    if (!a.trecho || !a.app) continue;
    const ca = caixaDoItem(a);
    for (const p of protegidos) {
      const cp = caixaDoItem(p);
      if (ca[0] > cp[2] + TOL_SOBRE || ca[2] < cp[0] - TOL_SOBRE || ca[1] > cp[3] + TOL_SOBRE || ca[3] < cp[1] - TOL_SOBRE) continue;
      if (linhaEmComum(a.pts, p.pts) <= MIN_COMUM) continue;
      if (antes(p.grupo, p.d, a.chaveGrupo, a.chaveD)) { a.chaveGrupo = p.grupo; a.chaveD = p.d; }
    }
  }

  const ordem = itens.map((item, i) => ({ item, i })).sort((x, y) => {
    const a = x.item, b = y.item;
    return a.chaveGrupo - b.chaveGrupo || a.chaveD - b.chaveD
      || Number(!a.app) - Number(!b.app)
      || a.grupo - b.grupo || a.d - b.d
      || x.i - y.i;
  });
  return ordem.map(({ item }, k) => ({
    numero: k + 1, romano: romano(k + 1), iv: item.iv, trecho: item.trecho, poste: item.poste, ponto: item.ponto, ha: item.ha,
  }));
}
