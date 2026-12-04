// Proposta da rede nova e dos postes, a partir do DXF (ou do KML).
// As medidas são as linhas como estão desenhadas: o site não emenda a folga do símbolo do poste.
// Ids: vão = v<n>, n = ordem do lado no arquivo, contando todas as camadas (o id não muda ao incluir uma camada);
// poste = p<n>, n = ordem do INSERT de poste no arquivo.
import type { BlocoDxf, CotaDxf, DxfGeo, TextoDxf } from './dxf.ts';
import { BLOCOS_POSTE } from '../regras/postes.ts';
import { G } from './geom.ts';
import type { Feicao, Poste, Pt, Rede, Situacao, TipoRede, Vao } from './tipos.ts';

// Três regras decididas pelo Italo em 14/11/2026, depois de ver os DXFs reais:
// (1) azul solto e sem etiqueta é legenda, não rede nova; (2) cota sem pontas casando acha o vão pelo meio e pelo comprimento;
// (3) poste novo nasce do próprio texto (1)xxx/yy quando não há símbolo de poste perto.
const TOL_PONTA_COTA = 2; // m: pontas da cota até o vão
const TOL_TOCA_VAO = 1; // m: ponta de vão azul encostando em outro vão
const TOL_TOCA_POSTE = 2; // m: ponta de vão azul perto de um poste
const TOL_MEIO_COTA = 15; // m: meio da cota até o meio do vão (cota sem pontas casando)
const TOL_MEDIDA_COTA = 0.5; // m: |medida da cota - comprimento do vão|
const RAIO_TEXTO_POSTE = 30; // m: texto (1)xxx/yy até o símbolo do poste, ou até o vão onde nasce o poste

const sem = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '').toUpperCase();
const RE_CAMADA_REDE = /^(LINHA|REDE)?[-_]?(MT|BT)$/;
// cabo: AM035T, 2AN004, CA004 ou o de rede protegida com letra, número e letras (P2AN010, P3AN004), visto numa obra real de MT em 27/11/2026
const RE_ETIQUETA_CABO = /^(\(\d\)|\/\d\/)?\s*(\d?[A-Z]{1,3}|[A-Z]\d[A-Z]{1,3})\d{3}/;
// extensão do vão: o número logo depois do código do cabo, só em etiqueta com (1), (2) ou (3) ("(1)P2AN01040" = 40 m,
// "(1)AM035T22" = 22 m); decisão do Italo em 27/11/2026: vale o número da etiqueta (bate com o orçamento do GOM)
const RE_VAO_ETIQUETA = /^(?:\(\d\)|\/\d\/)\s*(?:\d?[A-Z]{1,3}|[A-Z]\d[A-Z]{1,3})\d{3}[A-Z]?(\d{1,3})$/;
export const vaoDaEtiqueta = (s: string): number | undefined => {
  const m = RE_VAO_ETIQUETA.exec(s.trim());
  const n = m ? Number(m[1]) : 0;
  return n > 0 ? n : undefined;
};
const RE_PREFIXO = /^\s*(?:\((\d)\)|\/(\d)\/)/;
const RE_POSTE_NOVO = /^\(1\)\s*\d{3,4}\/\d{1,2}/;
// coordenada entre parênteses em qualquer lugar da linha, ou sozinha na linha sem parênteses (E com 6-7 dígitos, N com 7),
// como "512345,9600123" na descrição dos postes de uma obra real de MT (27/11/2026)
const RE_COORD = /\(\s*(\d+)\s*,\s*(\d+)\s*\)|^\s*(\d{6,7})\s*,\s*(\d{7})\s*$/;
const SITUACAO: Record<string, Situacao> = { '1': 'novo', '2': 'realocado', '3': 'retirado' };

const tipoDaCamada = (camada: string): TipoRede | null => {
  const m = RE_CAMADA_REDE.exec(sem(camada));
  return m ? (m[2] as TipoRede) : null;
};

// camada fora do padrão: MT ou BT no nome como palavra ou no fim (CABOMT, CABO_MT_EXISTENTE); as duas ou nenhuma = null
// o espaço vira separador ("CABO MT EXISTENTE" = MT), decisão do Italo, 02/12
const tipoNoNome = (camada: string): TipoRede | null => {
  const n = sem(camada.replace(/\s+/g, '_'));
  const tem = (t: string) => new RegExp(`(^|[^A-Z])${t}([^A-Z]|$)|${t}$`).test(n);
  const mt = tem('MT'), bt = tem('BT');
  return mt === bt ? null : mt ? 'MT' : 'BT';
};

const prefixo = (s: string): Situacao | null => {
  const m = RE_PREFIXO.exec(s);
  return m ? (SITUACAO[m[1] ?? m[2]] ?? 'existente') : null;
};

/** Classe do cabo pela etiqueta: sem o prefixo (n) ou /n/, começa com P (primária) = MT; o resto (AM, CM, nu) = BT. */
export function classeDoCabo(etiqueta: string): 'MT' | 'BT' {
  return /^P/.test(etiqueta.replace(RE_PREFIXO, '').trim()) ? 'MT' : 'BT';
}

// classe que o vão aceita: MT e CONJ são MT, BT é BT; sem tipo aceita as duas (null)
const classeDoVao = (t: TipoRede | null): 'MT' | 'BT' | null => (t === 'BT' ? 'BT' : t === null ? null : 'MT');

// cor da linha; "PorCamada" (null) usa a cor da camada na tabela LAYER (o nome vem aparado nos dois lados, como no leitor)
function corEfetiva(l: { camada: string; cor: number | null }, d: DxfGeo): number | null {
  if (l.cor !== null) return l.cor;
  const cs = d.camadas;
  if (!cs) return null;
  if (cs[l.camada] !== undefined) return cs[l.camada];
  // o CAD não diferencia maiúscula de minúscula no nome da camada
  const k = Object.keys(cs).find((n) => n.toUpperCase() === l.camada.toUpperCase());
  return k === undefined ? null : cs[k];
}

interface Lado { id: string; camada: string; cor: number | null; pts: [Pt, Pt] }

// todos os lados de todas as linhas, com id estável
function lados(d: DxfGeo): Lado[] {
  const r: Lado[] = [];
  let n = 0;
  for (const l of d.linhas) {
    for (let i = 0; i + 1 < l.pts.length; i++) r.push({ id: `v${++n}`, camada: l.camada, cor: l.cor, pts: [l.pts[i], l.pts[i + 1]] });
  }
  return r;
}

// distância do ponto ao segmento e se a projeção cai dentro dele
function noSegmento(p: Pt, [a, b]: [Pt, Pt]): { dist: number; dentro: boolean } {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const c = dx * dx + dy * dy;
  const t = c === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / c;
  const u = Math.max(0, Math.min(1, t));
  return { dist: Math.hypot(p[0] - (a[0] + u * dx), p[1] - (a[1] + u * dy)), dentro: t >= 0 && t <= 1 };
}

const distP = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Grades espaciais (desempenho nos kits grandes, revisão da Tarefa 4): só dizem quem PODE estar perto; a conta exata é
// a mesma de antes. Os índices voltam em ordem crescente, para o desempate (o primeiro do arquivo) não mudar.
// pontos: devolve os índices nas 9 células em volta (vale para raio até o tamanho da célula)
class GradePontos {
  private m = new Map<number, Map<number, number[]>>();
  private c: number;
  constructor(c: number) { this.c = c; }
  add(p: Pt, i: number) {
    const cx = Math.floor(p[0] / this.c), cy = Math.floor(p[1] / this.c);
    let col = this.m.get(cx);
    if (!col) this.m.set(cx, (col = new Map()));
    const l = col.get(cy);
    if (l) l.push(i); else col.set(cy, [i]);
  }
  perto(p: Pt): number[] {
    const cx = Math.floor(p[0] / this.c), cy = Math.floor(p[1] / this.c);
    const r: number[] = [];
    for (let x = cx - 1; x <= cx + 1; x++) {
      const col = this.m.get(x);
      if (!col) continue;
      for (let y = cy - 1; y <= cy + 1; y++) { const l = col.get(y); if (l) for (const i of l) r.push(i); }
    }
    r.sort((a, b) => a - b);
    // o mesmo índice pode vir duas vezes (as duas pontas de um lado)
    return r.filter((x, k) => k === 0 || x !== r[k - 1]);
  }
}
// segmentos: cada um entra em todas as células da sua caixa alargada pela folga; muito grande vai para a lista `grandes`
class GradeSegmentos {
  private m = new Map<string, number[]>();
  private grandes: number[] = [];
  private c: number;
  constructor(c: number, segs: [Pt, Pt][], folga: number) {
    this.c = c;
    segs.forEach(([a, b], i) => {
      const x0 = Math.floor((Math.min(a[0], b[0]) - folga) / c), x1 = Math.floor((Math.max(a[0], b[0]) + folga) / c);
      const y0 = Math.floor((Math.min(a[1], b[1]) - folga) / c), y1 = Math.floor((Math.max(a[1], b[1]) + folga) / c);
      if (!Number.isFinite(x0 + x1 + y0 + y1) || (x1 - x0 + 1) * (y1 - y0 + 1) > 10000) { this.grandes.push(i); return; }
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const k = `${x},${y}`;
        const l = this.m.get(k);
        if (l) l.push(i); else this.m.set(k, [i]);
      }
    });
  }
  em(p: Pt): number[] {
    const l = this.m.get(`${Math.floor(p[0] / this.c)},${Math.floor(p[1] / this.c)}`) ?? [];
    return this.grandes.length ? [...new Set([...l, ...this.grandes])].sort((a, b) => a - b) : l;
  }
}

function prefixoDaCota(c: CotaDxf): Situacao | null {
  const m = prefixo(c.modelo);
  if (m) return m;
  const e = /^\s*([123])\./.exec(c.estilo);
  return e ? SITUACAO[e[1]] : null;
}

function marcaCota(r: Map<string, { situacao: Situacao; motivo: string }>, id: string, c: CotaDxf) {
  const s = prefixoDaCota(c);
  r.set(id, s ? { situacao: s, motivo: `cota ${c.modelo}` } : { situacao: 'existente', motivo: 'cota sem prefixo' });
}

interface Marca { situacao: Situacao; motivo: string }

type Recebida = { dist: number; t: TextoDxf };

type Etiquetas = { r: Map<string, Marca>; recebidos: Map<string, Recebida[]> };

// cotas casadas (por id) e as etiquetas de cabo que cada vão recebeu.
// `fora`: lados de camada fora do padrão (ordem de destino da etiqueta, abaixo)
function etiquetar(d: DxfGeo, ls: Lado[], tipoDe: (l: Lado) => TipoRede | null, fora: Set<string> = new Set()): Etiquetas {
  const r = new Map<string, Marca>();
  // cota: primeiro pelas pontas (vão mais perto, até TOL_PONTA_COTA); vence a etiqueta de texto
  const pontas = new GradePontos(8);
  ls.forEach((l, i) => { pontas.add(l.pts[0], i); pontas.add(l.pts[1], i); });
  const semPontas: CotaDxf[] = [];
  for (const c of d.cotas) {
    let alvo: { l: Lado; dist: number } | null = null;
    for (const i of pontas.perto(c.p1)) {
      const l = ls[i];
      const direto = Math.max(distP(c.p1, l.pts[0]), distP(c.p2, l.pts[1]));
      const trocado = Math.max(distP(c.p1, l.pts[1]), distP(c.p2, l.pts[0]));
      const dist = Math.min(direto, trocado);
      if (dist <= TOL_PONTA_COTA && (!alvo || dist < alvo.dist)) alvo = { l, dist };
    }
    if (!alvo) { semPontas.push(c); continue; }
    if (r.has(alvo.l.id)) continue;
    marcaCota(r, alvo.l.id, c);
  }
  // sem pontas casando: o vão livre de meio mais perto do meio da cota, com o mesmo comprimento
  const meioDe = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const meios = new GradePontos(TOL_MEIO_COTA);
  ls.forEach((l, i) => meios.add(meioDe(l.pts[0], l.pts[1]), i));
  for (const c of semPontas) {
    const meio = meioDe(c.p1, c.p2);
    let alvo: { l: Lado; dist: number } | null = null;
    for (const i of meios.perto(meio)) {
      const l = ls[i];
      if (r.has(l.id)) continue;
      const dist = distP(meio, meioDe(l.pts[0], l.pts[1]));
      if (dist <= TOL_MEIO_COTA && Math.abs(c.medida - distP(l.pts[0], l.pts[1])) <= TOL_MEDIDA_COTA && (!alvo || dist < alvo.dist)) alvo = { l, dist };
    }
    if (alvo) marcaCota(r, alvo.l.id, c);
  }
  // texto de cabo (até 8 m, projeção dentro do segmento). Destino, nesta ordem (02/12/2026, Tarefas 3 e 4):
  //   1. o vão padrão mais perto da classe dele (cabo de MT não marca vão de BT);
  //   2. o lado fora do padrão mais perto com a classe declarada no nome da camada igual à dele;
  //   3. o vão padrão mais perto (cabo de BT desenhado na LINHAMT, visto em CADs reais);
  //   4. o lado fora do padrão mais perto (sem tipo no nome não conta como "da classe").
  // Cada vão junta todos os textos que receber.
  const recebidos = new Map<string, Recebida[]>();
  const grade = new GradeSegmentos(50, ls.map((l) => l.pts), 8);
  const soltas: TextoDxf[] = []; // (1) e (3) que não caíram em vão nenhum, para o par longe
  for (const t of d.textos) {
    const primeira = t.linhas[0] ?? '';
    if (!RE_ETIQUETA_CABO.test(primeira)) continue;
    const classe = classeDoCabo(primeira);
    const melhor: ({ l: Lado; dist: number } | null)[] = [null, null, null, null];
    const tenta = (k: number, l: Lado, dist: number) => { if (!melhor[k] || dist < melhor[k]!.dist) melhor[k] = { l, dist }; };
    for (const i of grade.em(t.ponto)) {
      const l = ls[i];
      const { dist, dentro } = noSegmento(t.ponto, l.pts);
      if (!dentro || dist > 8) continue;
      const c = classeDoVao(tipoDe(l));
      if (fora.has(l.id)) {
        if (c === classe) tenta(1, l, dist);
        tenta(3, l, dist);
      } else {
        if (c === null || c === classe) tenta(0, l, dist);
        tenta(2, l, dist);
      }
    }
    const escolhido = melhor[0] ?? melhor[1] ?? melhor[2] ?? melhor[3];
    if (!escolhido) {
      if (prefixo(primeira) === 'novo' || prefixo(primeira) === 'retirado') soltas.push(t);
      continue;
    }
    const lista = recebidos.get(escolhido.l.id) ?? [];
    lista.push({ dist: escolhido.dist, t });
    recebidos.set(escolhido.l.id, lista);
  }
  const usadas = parLonge(ls, tipoDe, fora, soltas, r, recebidos);
  parMisto(ls, tipoDe, fora, soltas.filter((t) => !usadas.has(t)), r, recebidos);
  return { r, recebidos };
}

// Par (1)/(3) longe da linha (decisão do Italo, 02/12/2026, ponto B do RELATORIO-LEITURA-REDE): uma (1) e uma (3) que
// não caíram em vão nenhum (mais de 8 m) e casam nos metros vão juntas para o vão padrão sem cota e sem etiqueta mais
// perto, até TOL_ETIQUETA_PAR, com projeção dentro e a classe da (1). Só o par: etiqueta solta sozinha continua de fora.
const TOL_ETIQUETA_PAR = 12; // m
const casamMetros = (m1: number, m3: number) => Math.abs(m3 - m1) <= Math.max(2, 0.03 * m1);

function parLonge(ls: Lado[], tipoDe: (l: Lado) => TipoRede | null, fora: Set<string>, soltas: TextoDxf[],
  r: Map<string, Marca>, recebidos: Map<string, Recebida[]>): Set<TextoDxf> {
  const usadas = new Set<TextoDxf>();
  const uns = soltas.filter((t) => prefixo(t.linhas[0]) === 'novo' && vaoDaEtiqueta(t.linhas[0]) !== undefined);
  const tres = soltas.filter((t) => prefixo(t.linhas[0]) === 'retirado' && vaoDaEtiqueta(t.linhas[0]) !== undefined);
  if (!uns.length || !tres.length) return usadas;
  const grade = new GradeSegmentos(50, ls.map((l) => l.pts), TOL_ETIQUETA_PAR);
  const livre = (l: Lado) => !fora.has(l.id) && !r.has(l.id) && !recebidos.has(l.id);
  for (const um of uns) {
    const m1 = vaoDaEtiqueta(um.linhas[0])!;
    const classe = classeDoCabo(um.linhas[0]);
    let melhor: { l: Lado; d1: number; tres: TextoDxf; d3: number } | null = null;
    for (const i of grade.em(um.ponto)) {
      const l = ls[i];
      const c = classeDoVao(tipoDe(l));
      if (!livre(l) || (c !== null && c !== classe)) continue;
      const a = noSegmento(um.ponto, l.pts);
      if (!a.dentro || a.dist > TOL_ETIQUETA_PAR) continue;
      for (const t of tres) {
        if (usadas.has(t) || !casamMetros(m1, vaoDaEtiqueta(t.linhas[0])!)) continue;
        const b = noSegmento(t.ponto, l.pts);
        if (!b.dentro || b.dist > TOL_ETIQUETA_PAR) continue;
        if (!melhor || Math.max(a.dist, b.dist) < Math.max(melhor.d1, melhor.d3)) melhor = { l, d1: a.dist, tres: t, d3: b.dist };
      }
    }
    if (!melhor) continue;
    usadas.add(um);
    usadas.add(melhor.tres);
    recebidos.set(melhor.l.id, [{ dist: melhor.d1, t: um }, { dist: melhor.d3, t: melhor.tres }]);
  }
  return usadas;
}

// Par misto (decisão do Italo, 02/12/2026, ponto 1 da revisão): uma etiqueta caiu no vão (até 8 m) e a parceira ficou
// solta entre 8 m e TOL_ETIQUETA_PAR. A solta entra no vão quando os metros casam e o vão ainda não tem a parceira: uma
// (3) solta vai para o vão com uma (1) que casa e sem (3) que case; uma (1) solta, da classe do vão, vai para o vão com
// uma (3) que casa e sem (1). Vão de camada fora do padrão ou com cota fica de fora, como no par longe. A (3) pode ser
// de outra classe (ponto 2 da revisão: v351 da 0009).
function parMisto(ls: Lado[], tipoDe: (l: Lado) => TipoRede | null, fora: Set<string>, soltas: TextoDxf[],
  r: Map<string, Marca>, recebidos: Map<string, Recebida[]>) {
  const comMetros = soltas.filter((t) => vaoDaEtiqueta(t.linhas[0]) !== undefined);
  if (!comMetros.length) return;
  const grade = new GradeSegmentos(50, ls.map((l) => l.pts), TOL_ETIQUETA_PAR);
  const metrosDo = (lista: Recebida[], p: Situacao) =>
    lista.filter((x) => prefixo(x.t.linhas[0]) === p).map((x) => vaoDaEtiqueta(x.t.linhas[0])).filter((m): m is number => m !== undefined);
  for (const t of comMetros) {
    const p = prefixo(t.linhas[0]);
    const m = vaoDaEtiqueta(t.linhas[0])!;
    const classe = classeDoCabo(t.linhas[0]);
    let melhor: { l: Lado; dist: number } | null = null;
    for (const i of grade.em(t.ponto)) {
      const l = ls[i];
      const lista = recebidos.get(l.id);
      if (!lista || fora.has(l.id) || r.has(l.id)) continue;
      const uns = metrosDo(lista, 'novo'), tres = metrosDo(lista, 'retirado');
      if (p === 'retirado') {
        if (!uns.some((m1) => casamMetros(m1, m)) || tres.some((m3) => uns.some((m1) => casamMetros(m1, m3)))) continue;
      } else {
        const c = classeDoVao(tipoDe(l));
        if ((c !== null && c !== classe) || lista.some((x) => prefixo(x.t.linhas[0]) === 'novo')) continue;
        if (!tres.some((m3) => casamMetros(m, m3))) continue;
      }
      const a = noSegmento(t.ponto, l.pts);
      if (!a.dentro || a.dist > TOL_ETIQUETA_PAR) continue;
      if (!melhor || a.dist < melhor.dist) melhor = { l, dist: a.dist };
    }
    if (melhor) recebidos.get(melhor.l.id)!.push({ dist: melhor.dist, t });
  }
}

// situação e metros pelas etiquetas que o vão recebeu (lista não vazia)
function lerEtiquetas(recebidas: Recebida[]): { marca: Marca; vao?: number; retirado?: number } {
  const lista = [...recebidas].sort((a, b) => a.dist - b.dist);
  const doPrefixo = (p: Situacao) => lista.filter((x) => prefixo(x.t.linhas[0]) === p).map((x) => x.t.linhas[0]);
  const um = doPrefixo('novo')[0];
  let usadas = lista;
  if (um !== undefined) {
    // (1) e (3) no mesmo vão só viram troca quando os metros casam: diferença até max(2 m, 3% da (1)) (decisão do
    // Italo, 02/12/2026). Vale a (1) mais perto e a (3) mais perto entre as que casam.
    const m1 = vaoDaEtiqueta(um);
    const tres = m1 === undefined ? undefined : doPrefixo('retirado').find((t) => {
      const m3 = vaoDaEtiqueta(t);
      return m3 !== undefined && casamMetros(m1, m3);
    });
    if (m1 !== undefined && tres !== undefined) {
      // troca: o cabo existente sai (3) e o novo entra (1) no mesmo traçado; a metragem do vão é a da (1)
      return { marca: { situacao: 'troca', motivo: `troca: ${tres} → ${um}` }, vao: m1, retirado: vaoDaEtiqueta(tres) }; // aprovado pelo Italo, 02/12/2026
    }
    // nenhuma (3) casa com a (1): as (3) são de outro vão e ficam de fora
    usadas = lista.filter((x) => prefixo(x.t.linhas[0]) !== 'retirado');
  }
  // só (1), só (2), só (3) ou sem prefixo: vale a mais perto, como antes
  const t = usadas[0].t;
  const s = prefixo(t.linhas[0]);
  return {
    marca: s ? { situacao: s, motivo: `etiqueta ${t.linhas[0]}` } : { situacao: 'existente', motivo: 'etiqueta sem prefixo' },
    vao: vaoDaEtiqueta(t.linhas[0]),
  };
}

// `todos`: os lados da rede (para ver se um vão azul encosta em outro); `postes`: pontos dos símbolos de poste;
// `fora`: ids dos lados de camada fora do padrão que vão de poste a poste (recebem a marca e, sem tipo, o tipo pelo cabo)
function paraVaos(d: DxfGeo, ls: Lado[], tipoDe: (l: Lado) => TipoRede | null, todos: { id: string; pts: Pt[] }[], postes: Pt[],
  fora: Set<string> = new Set(), prontas?: Etiquetas): Vao[] {
  const { r: cotas, recebidos } = prontas ?? etiquetar(d, ls, tipoDe, fora);
  const solto = (l: Lado) =>
    l.pts.every((e) =>
      !todos.some((o) => o.id !== l.id && o.pts.some((q) => distP(e, q) <= TOL_TOCA_VAO)) &&
      !postes.some((q) => distP(e, q) <= TOL_TOCA_POSTE));
  // um vão com o tipo e as etiquetas dados; a cota vence as etiquetas, que vencem a cor
  const vao = (l: Lado, id: string, tipo: TipoRede | null, recebidas: Recebida[]): Vao => {
    const lidas = recebidas.length ? lerEtiquetas(recebidas) : null;
    const e = cotas.get(l.id) ?? lidas?.marca;
    // sem cota nem etiqueta, vale a cor da linha, ou a da camada quando a linha é "PorCamada" (decisão do Italo, 01/12)
    const cor = corEfetiva(l, d);
    const daCamada = l.cor === null && cor !== null;
    let situacao: Situacao, motivo: string;
    if (e) ({ situacao, motivo } = e);
    // motivos "pela cor da camada" e "magenta": aprovados pelo Italo, 02/12/2026
    else if (cor === 6) { situacao = 'retirado'; motivo = daCamada ? 'magenta pela cor da camada' : 'magenta, sem etiqueta'; }
    else if (cor === 5 && solto(l)) {
      situacao = 'existente';
      motivo = daCamada ? 'azul solto pela cor da camada, sem etiqueta (parece legenda)' : 'azul solto, sem etiqueta (parece legenda)';
    } else if (cor === 5) { situacao = 'novo'; motivo = daCamada ? 'azul pela cor da camada, sem etiqueta' : 'azul, sem etiqueta'; }
    else { situacao = 'existente'; motivo = 'sem etiqueta'; }
    if (fora.has(l.id)) motivo = `camada fora do padrão (${l.camada}), poste a poste; ${motivo}`; // aprovado pelo Italo, 02/12/2026
    const v: Vao = { id, pts: [l.pts[0], l.pts[1]], camada: l.camada, tipo, situacao, motivo };
    // a cota decide a situação: uma etiqueta (1) não dá os metros a um vão que a cota não diz novo; é de outro cabo
    // (decisão do Italo, 02/12, ponto A). As outras continuam dando os metros (obra real de MT, 27/11).
    const cota = cotas.get(l.id);
    const deOutroCabo = cota !== undefined && cota.situacao !== 'novo' && (lidas?.marca.situacao === 'novo' || lidas?.marca.situacao === 'troca');
    if (lidas?.vao !== undefined && !deOutroCabo) v.vaoEtiqueta = lidas.vao;
    if (situacao === 'troca' && lidas?.retirado !== undefined) {
      v.vaoRetirado = lidas.retirado;
      v.trocaLida = { tipo, retirado: lidas.retirado };
    }
    if (fora.has(l.id)) v.foraDoPadrao = true;
    return v;
  };
  return ls.flatMap((l) => {
    const recebidas = recebidos.get(l.id) ?? [];
    const tipo = tipoDe(l);
    if (!fora.has(l.id) || tipo !== null) return [vao(l, l.id, tipo, recebidas)];
    // fora do padrão sem MT/BT no nome: o tipo sai da classe do cabo das etiquetas; as duas classes = dois vãos na
    // mesma geometria, o MT com o id do lado e o BT com <id>b, cada um só com as etiquetas da sua classe
    const daClasse = (c: 'MT' | 'BT') => recebidas.filter((x) => classeDoCabo(x.t.linhas[0]) === c);
    const mt = daClasse('MT'), bt = daClasse('BT');
    if (mt.length && bt.length) return [vao(l, l.id, 'MT', mt), vao(l, `${l.id}b`, 'BT', bt)];
    return [vao(l, l.id, mt.length ? 'MT' : bt.length ? 'BT' : null, recebidas)];
  });
}

// fração de `a` que fica a até 1,5 m de `b`
function fracaoJunto(a: Pt[], b: Pt[]): number {
  const c = G.comprimento(G.linha(a));
  if (c === 0) return 0;
  const dentro = G.dentro(a, G.engrossa(G.linha(b), 1.5)).reduce((s, p) => s + G.comprimento(G.linha(p)), 0);
  return dentro / c;
}

// MT novo e BT novo correndo juntos (1,5 m em 90% do comprimento, nos dois sentidos) viram um vão CONJ com a geometria do MT.
// Cada vão entra em no máximo um par.
function juntarConjugadas(vaos: Vao[]): Vao[] {
  const novo = (v: Vao, t: TipoRede) => v.situacao === 'novo' && v.tipo === t;
  const bts = vaos.filter((v) => novo(v, 'BT'));
  const usados = new Set<string>();
  const conj = new Map<string, Vao>();
  for (const mt of vaos.filter((v) => novo(v, 'MT'))) {
    let melhor: { bt: Vao; f: number } | null = null;
    for (const bt of bts) {
      if (usados.has(bt.id)) continue;
      const f = Math.min(fracaoJunto(bt.pts, mt.pts), fracaoJunto(mt.pts, bt.pts));
      if (f >= 0.9 && (!melhor || f > melhor.f)) melhor = { bt, f };
    }
    if (!melhor) continue;
    usados.add(melhor.bt.id);
    conj.set(mt.id, { ...mt, tipo: 'CONJ', motivo: `${mt.motivo}; conjugada com ${melhor.bt.id}` });
  }
  return vaos.filter((v) => !usados.has(v.id)).map((v) => conj.get(v.id) ?? v);
}

// símbolo de poste: bloco numa camada com POSTE no nome, ou bloco com nome de poste em qualquer camada (03/12/2026)
const NOMES_POSTE = new Set(BLOCOS_POSTE.map(sem));
const ehBlocoPoste = (b: BlocoDxf): boolean => sem(b.camada).includes('POSTE') || NOMES_POSTE.has(sem(b.nome));

function postesDoDxf(d: DxfGeo, ls: Lado[]): Poste[] {
  const postes: Poste[] = d.blocos
    .filter(ehBlocoPoste)
    .map((b, i) => ({ id: `p${i + 1}`, ponto: b.ponto, numero: null, novo: false, coordEscrita: null, etiqueta: null }));
  const simbolos = postes.length;
  let n = simbolos;
  for (const t of d.textos) {
    if (!t.linhas.some((l) => RE_POSTE_NOVO.test(l))) continue;
    let p: Poste | null = null;
    let dmin = Infinity;
    for (const q of postes.slice(0, simbolos)) {
      const dist = distP(q.ponto, t.ponto);
      if (dist <= RAIO_TEXTO_POSTE && dist < dmin) { p = q; dmin = dist; }
    }
    if (!p) {
      // sem símbolo perto: nasce na ponta mais perto do vão mais perto (até 30 m), senão no ponto do texto
      let ponto: Pt = t.ponto;
      let vmin = Infinity;
      for (const l of ls) {
        const { dist } = noSegmento(t.ponto, l.pts);
        if (dist <= RAIO_TEXTO_POSTE && dist < vmin) {
          vmin = dist;
          ponto = distP(t.ponto, l.pts[0]) <= distP(t.ponto, l.pts[1]) ? l.pts[0] : l.pts[1];
        }
      }
      p = { id: `p${++n}`, ponto, numero: null, novo: false, coordEscrita: null, etiqueta: null };
      postes.push(p);
    }
    p.novo = true;
    p.etiqueta = t.ponto;
    const ultima = /^P?(\d+)$/i.exec((t.linhas[t.linhas.length - 1] ?? '').trim());
    p.numero = ultima ? ultima[1] : null;
    for (const l of t.linhas) {
      const m = RE_COORD.exec(l);
      if (m) { p.coordEscrita = [Number(m[1] ?? m[3]), Number(m[2] ?? m[4])]; break; }
    }
  }
  return postes;
}

// Rede em camada fora do padrão (decisão do Italo, 01/12/2026, medida nos DXFs reais em 02/12): um lado vira vão
// quando tem 5 m ou mais, as duas pontas ficam a até 5 m de dois símbolos de poste diferentes (só os blocos, não os postes
// que nascem do texto) e ele não repete um vão já aceito (as duas pontas a até 3 m das pontas dele, em qualquer ordem).
// Entram primeiro as camadas padrão, depois as de fora, pela ordem do arquivo. Ajustes da Tarefa 4 (02/12): só entra com
// sinal de rede: MT ou BT no nome da camada, etiqueta de cabo recebida, ou cor efetiva 5 (azul) ou 6 (magenta).
const MIN_LADO_FORA = 5; // m
const TOL_PONTA_POSTE = 5; // m: ponta do lado até o poste
const TOL_REPETE = 3; // m: pontas do lado até as pontas de um vão já aceito

function repete(a: [Pt, Pt], b: [Pt, Pt]): boolean {
  return (distP(a[0], b[0]) <= TOL_REPETE && distP(a[1], b[1]) <= TOL_REPETE) ||
    (distP(a[0], b[1]) <= TOL_REPETE && distP(a[1], b[0]) <= TOL_REPETE);
}

// as duas pontas a até 5 m de dois símbolos diferentes
function posteAPoste([a, b]: [Pt, Pt], postes: Pt[], grade: GradePontos): boolean {
  const pb = grade.perto(b).filter((j) => distP(b, postes[j]) <= TOL_PONTA_POSTE);
  if (pb.length === 0) return false;
  return grade.perto(a).some((i) => distP(a, postes[i]) <= TOL_PONTA_POSTE && pb.some((j) => j !== i));
}

const simbolosDePoste = (d: DxfGeo): Pt[] => d.blocos.filter(ehBlocoPoste).map((b) => b.ponto);
const tipoDoLado = (l: Lado) => tipoDaCamada(l.camada) ?? tipoNoNome(l.camada);

// lados já aceitos, para ver se outro lado os repete (pelas pontas)
class Aceitos {
  private pts: [Pt, Pt][] = [];
  private grade = new GradePontos(TOL_REPETE);
  add(p: [Pt, Pt]) { const i = this.pts.push(p) - 1; this.grade.add(p[0], i); this.grade.add(p[1], i); }
  repete(p: [Pt, Pt]): boolean { return this.grade.perto(p[0]).some((i) => repete(p, this.pts[i])); }
}

// Os lados da rede: os padrão e os de fora do padrão aceitos (`fora`), com as etiquetas já distribuídas entre eles.
// Duas passadas (revisão da Tarefa 4): (a) candidatos = poste a poste, sem repetir lado padrão; (b) etiquetas e sinal
// de rede; (c) entre os que têm sinal, pela ordem do arquivo, cai o que repete um aceito antes.
function lerLados(d: DxfGeo): { todos: Lado[]; ls: Lado[]; fora: Set<string>; etiquetas: Etiquetas; aceitos: Aceitos } {
  const todos = lados(d);
  const padrao = todos.filter((l) => tipoDaCamada(l.camada) !== null);
  const simbolos = simbolosDePoste(d);
  const gradePostes = new GradePontos(TOL_PONTA_POSTE);
  simbolos.forEach((p, i) => gradePostes.add(p, i));
  const aceitos = new Aceitos();
  for (const l of padrao) aceitos.add(l.pts);
  // (a)
  const candidatos = new Set<string>();
  for (const l of todos) {
    if (tipoDaCamada(l.camada) !== null || distP(l.pts[0], l.pts[1]) < MIN_LADO_FORA) continue;
    if (sem(l.camada).includes('CERCA')) continue; // cerca nunca é rede (decisão do Italo, 02/12, ponto C)
    if (posteAPoste(l.pts, simbolos, gradePostes) && !aceitos.repete(l.pts)) candidatos.add(l.id);
  }
  // (b) sinal de rede; a etiqueta conta depois da ordem de destino (vão padrão primeiro)
  const ls1 = todos.filter((l) => tipoDaCamada(l.camada) !== null || candidatos.has(l.id));
  const et1 = etiquetar(d, ls1, tipoDoLado, candidatos);
  const fora = new Set<string>();
  // (c)
  for (const l of ls1) {
    if (!candidatos.has(l.id)) continue;
    const cor = corEfetiva(l, d);
    if (tipoNoNome(l.camada) === null && !et1.recebidos.has(l.id) && cor !== 5 && cor !== 6) continue;
    if (aceitos.repete(l.pts)) continue;
    aceitos.add(l.pts);
    fora.add(l.id);
  }
  const ls = ls1.filter((l) => tipoDaCamada(l.camada) !== null || fora.has(l.id));
  // as etiquetas e cotas só mudam se caiu candidato que tinha alguma; senão vale a conta de (b)
  const caiuMarcado = [...candidatos].some((id) => !fora.has(id) && (et1.recebidos.has(id) || et1.r.has(id)));
  const etiquetas = caiuMarcado ? etiquetar(d, ls, tipoDoLado, fora) : et1;
  return { todos, ls, fora, etiquetas, aceitos };
}

export function proporRedeDxf(d: DxfGeo): Rede {
  const { ls, fora, etiquetas } = lerLados(d);
  const postes = postesDoDxf(d, ls.filter((l) => !fora.has(l.id)));
  return { origem: 'dxf', vaos: juntarConjugadas(paraVaos(d, ls, tipoDoLado, ls, simbolosDePoste(d), fora, etiquetas)), postes };
}

// camadas fora do padrão que ainda têm lado de 5 m ou mais fora da rede proposta (e que não repete um vão dela):
// o projetista pode incluí-las. A tela guarda o resultado por DXF (a conta é pesada nos kits grandes).
export function camadasCandidatas(d: DxfGeo): string[] {
  const { todos, fora, aceitos } = lerLados(d);
  const sobra = todos.filter((l) =>
    tipoDaCamada(l.camada) === null && !fora.has(l.id) && distP(l.pts[0], l.pts[1]) >= MIN_LADO_FORA && !aceitos.repete(l.pts));
  return [...new Set(sobra.map((l) => l.camada))].sort();
}

export function incluirCamada(r: Rede, d: DxfGeo, camada: string, tipo: TipoRede): Rede {
  const ls = lados(d).filter((l) => l.camada === camada);
  const ids = new Set(r.vaos.map((v) => v.id));
  const novos = paraVaos(d, ls, () => tipo, [...r.vaos, ...ls], simbolosDePoste(d)).filter((v) => !ids.has(v.id));
  return { ...r, vaos: juntarConjugadas([...r.vaos, ...novos]) };
}

export function marcarVao(r: Rede, id: string, mudanca: { tipo?: TipoRede | null; situacao?: Situacao }): Rede {
  return {
    ...r,
    vaos: r.vaos.map((v) => {
      if (v.id !== id) return v;
      const n: Vao = { ...v, pts: v.pts.map((p) => [...p] as Pt), motivo: 'definido pelo projetista' };
      if (mudanca.tipo !== undefined) n.tipo = mudanca.tipo;
      if (mudanca.situacao !== undefined) n.situacao = mudanca.situacao;
      // a metragem do (3) só vale na troca: saindo dela não pode ficar um número velho; voltando a ela (vão lido
      // como troca, decisão do Italo, 02/12, ponto 3 da revisão) vale a metragem lida do DXF
      if (n.situacao !== 'troca') delete n.vaoRetirado;
      else if (n.vaoRetirado === undefined && n.trocaLida) n.vaoRetirado = n.trocaLida.retirado;
      return n;
    }),
    postes: r.postes,
  };
}

const desenho = (pts: Pt[]): number => pts.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]), 0);
/** Extensão do vão: a da etiqueta do cabo quando há; senão a do desenho. */
export const metrosDoVao = (v: Vao): number => v.vaoEtiqueta ?? desenho(v.pts);
/** Quanto cada metro desenhado do vão vale (etiqueta ÷ desenho); 1 sem etiqueta. Para os pedaços dentro das áreas. */
export const fatorDoVao = (v: Vao): number => {
  const c = desenho(v.pts);
  return v.vaoEtiqueta !== undefined && c > 0 ? v.vaoEtiqueta / c : 1;
};
// decisão do Italo (20/11) para KML x CAD, usada também aqui: diferença até max(2 m, 3%) é normal
export const etiquetaDifere = (v: Vao): boolean =>
  v.vaoEtiqueta !== undefined && Math.abs(v.vaoEtiqueta - desenho(v.pts)) > Math.max(2, 0.03 * v.vaoEtiqueta);

export const redeNova = (r: Rede): Vao[] => r.vaos.filter((v) => v.situacao === 'novo' && v.tipo !== null);

export function proporRedeKml(f: Feicao[]): Rede {
  const vaos: Vao[] = [];
  const postes: Poste[] = [];
  let nv = 0, np = 0;
  for (const x of f) {
    // `_` e `-` viram espaço: pastas como rede_mt e 0000000001_rede_bt casam por palavra
    const rotulo = [...x.pasta, x.nome].join(' ').replace(/[_-]+/g, ' ');
    const semNome = x.nome.trim() === '';
    for (const g of x.geometrias) {
      if (g.t === 'linha') {
        const tipo: TipoRede | null = /CONJUG|MT ?BT|MT-BT/i.test(rotulo) ? 'CONJ' : /\bMT\b/i.test(rotulo) ? 'MT' : /\bBT\b/i.test(rotulo) ? 'BT' : null;
        vaos.push({ id: `v${++nv}`, pts: g.pts, camada: x.pasta.concat(x.nome).join('/'), tipo, situacao: 'novo', motivo: 'linha do KML' });
      } else if (g.t === 'ponto' && /POSTE/i.test(x.nome)) {
        postes.push({ id: `p${++np}`, ponto: g.p, numero: null, novo: true, coordEscrita: null, etiqueta: null });
      } else if (g.t === 'ponto' && semNome) {
        // ponto sem nome no KML de rede: proposto como poste novo, a confirmar no mapa
        postes.push({ id: `p${++np}`, ponto: g.p, numero: null, novo: true, coordEscrita: null, etiqueta: null, aConfirmar: true });
      }
    }
  }
  return { origem: 'kml', vaos, postes };
}
