// Textos da planta: etiquetas do mapa, quadro de medidas e legenda de cada folha.
// Todo número sai das mesmas contas do memorial (metrosTexto, haTexto, coordTexto e haDoTrecho); nada aqui mede de outro jeito.
import type { Aviso, Pt, Rede, TipoRede } from './tipos.ts';
import type { AreaConfirmada, Caixa, Caso, Intervencao } from './caso.ts';
import type { AreaProtegida, BaseAreas } from './areas.ts';
import { orgaoDaArea, semAcento } from './areas.ts';
import { calcularFolhas, type EntradaFolhas, type Folha } from './planta-folhas.ts';
import { distanciaDoInicio, inicioFimDaRede, interferencias, type Interferencia } from './planta-interferencias.ts';
import { haDoTrecho, limpezasValidas, m2DaLimpeza, m2Texto, fechado } from './memorial.ts';
import { metrosDaRede, type DadosObra, type Empresa, type Imagem, type Responsavel } from './obra.ts';
import { redeNova } from './rede.ts';
import { G } from './geom.ts';
import { coordTexto, haTexto, metrosTexto } from './formato.ts';
import { ehApp } from './figuras.ts';
import { MIN_DENTRO } from '../regras/faixas.ts';
import { osNoArquivo } from './planta-dxf.ts';
import { QUADRO_TEXTO as QT } from '../regras/planta.ts';
import { ROTULOS_PLANTA as R, TEXTOS_PLANTA } from '../regras/textos-planta.ts';

export interface EntradaPlanta extends EntradaFolhas {
  os: string; base: BaseAreas; dados: DadosObra; empresa: Empresa; rt: Responsavel;
  assinar: boolean; logoEnel: Imagem | null; data: Date;
}
export type TipoEtiqueta = 'interferencia' | 'inicio' | 'fim' | 'uc' | 'limpeza';
export interface Etiqueta { id: string; folha: number; tipo: TipoEtiqueta; ponto: Pt; linhas: string[] }
export interface LinhaQuadro {
  folha: number; ordem: number; chave: string; texto: string; medida: string; ha: string;
  area: string | null; tipo: TipoRede | null;
}
export interface ItemLegenda { bloco: string; nome: string } // bloco = id da camada no modelo (kit_<bloco>)
export interface Planta {
  folhas: Folha[]; interferencias: Interferencia[]; etiquetas: Etiqueta[]; quadro: LinhaQuadro[];
  fonteQuadro: number; legenda: ItemLegenda[]; avisos: Aviso[];
}

type Linha = Omit<LinhaQuadro, 'folha' | 'ordem'>;
const TIPOS: TipoRede[] = ['MT', 'BT', 'CONJ'];
const FOLGA = 1e-9;

/**
 * O nome da área como a planta o escreve: sem a OS na frente ("0012345678 APP DO AÇUDE" vira "APP DO AÇUDE"), com ou
 * sem espaços e zeros à esquerda na OS. Só a planta limpa; kit, KML, shapefile e memorial seguem com o nome inteiro.
 */
export function nomeNaPlanta(nome: string, os: string): string {
  const digitos = osNoArquivo(os).replace(/\s+/g, '').replace(/^0+/, '');
  const limpo = nome.trim();
  if (digitos === '') return limpo;
  const escapa = (c: string): string => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^0*${[...digitos].map(escapa).join('\\s*')}(?:\\s*[-–:]\\s*|\\s+)`);
  const sem = limpo.replace(re, '').trim();
  return sem === '' ? limpo : sem;
}

const hectares = (ha: number): string => `${haTexto(ha)} ${R.hectares}`;
const parenteses = (ha: number): string => `(${haTexto(ha)} ha)`;
const dentroDaCaixa = (c: Caixa, p: Pt): boolean => p[0] >= c[0] && p[0] <= c[2] && p[1] >= c[1] && p[1] <= c[3];

// ---------- quadro ----------

// os totais da rede, por tipo: metros inteiros e metros inteiros x faixa
function linhasDeTotais(rede: Rede): Linha[] {
  const metros = metrosDaRede(rede);
  return TIPOS.filter((t) => Math.round(metros[t]) > 0).map((t) => ({
    chave: `total-${t}`, texto: `${R.extensaoTotal} (${R.nomeTipo[t]})`,
    medida: `${metrosTexto(metros[t])} m`, ha: parenteses(haDoTrecho({ tipo: t, metros: metros[t], pts: [], de: null, ate: null })),
    area: null, tipo: t,
  }));
}

// uma linha por área (e por tipo de rede), na ordem em que a área aparece nas interferências; poste depois do trecho.
// `folhaDetalhe`: na folha de detalhe a linha termina com o número dela (TRECHO n), que é o título da folha.
function linhasDeAreas(caso: Caso, os: string, lista: Interferencia[], folhaDetalhe: number | null): Linha[] {
  const areas: Intervencao[] = [];
  for (const i of lista) if (!areas.includes(i.iv)) areas.push(i.iv);
  const linhas: Linha[] = [];
  for (const iv of areas) {
    const idx = caso.intervencoes.indexOf(iv);
    const nome = nomeNaPlanta(iv.area.nome, os).toUpperCase();
    const suas = lista.filter((i) => i.iv === iv);
    for (const t of TIPOS) {
      const trechos = suas.filter((i) => i.trecho?.tipo === t);
      if (trechos.length === 0) continue;
      const metros = trechos.reduce((s, i) => s + Math.round(i.trecho!.metros), 0);
      const ha = trechos.reduce((s, i) => s + haDoTrecho(i.trecho!), 0);
      const sufixo = folhaDetalhe === null ? '' : ` (${R.trecho} ${folhaDetalhe})`;
      linhas.push({
        chave: `area-${idx}-${t}`, texto: `${R.extensaoEm} (${R.nomeTipo[t]}) ${R.inseridaEm} ${nome}${sufixo}`,
        medida: `${metrosTexto(metros)} m`, ha: parenteses(ha), area: nome, tipo: t,
      });
    }
    const postes = suas.filter((i) => i.poste !== null);
    if (postes.length) {
      const m2 = postes.reduce((s, i) => s + i.poste!.m2, 0);
      linhas.push({
        chave: `poste-${idx}`, texto: `${R.posteEm} ${nome}`, medida: `${m2Texto(m2)} m²`, ha: parenteses(iv.hectares), area: nome, tipo: null,
      });
    }
  }
  return linhas;
}

function linhaDaLimpeza(limpezas: Pt[][]): Linha[] {
  if (limpezas.length === 0) return [];
  const m2 = m2DaLimpeza(limpezas);
  return [{ chave: 'limpeza', texto: R.limpeza, medida: `${Math.round(m2).toLocaleString('pt-BR')} m²`, ha: parenteses(m2 / 10000), area: null, tipo: null }];
}

// quantas linhas o texto ocupa na coluna de 98 mm, com a letra de `fonte` mm
function linhasDoTexto(texto: string, fonte: number): number {
  const cabem = Math.max(1, Math.floor(QT.largura / (QT.larguraLetra * fonte) + FOLGA));
  let n = 1;
  let atual = 0;
  for (const palavra of texto.split(' ')) {
    const t = palavra.length;
    if (atual > 0 && atual + 1 + t <= cabem) { atual += 1 + t; continue; }
    if (atual > 0) n++;
    n += Math.floor((t - 1) / cabem); // palavra maior que a linha quebra no meio
    atual = ((t - 1) % cabem) + 1;
  }
  return n;
}

const alturaDaLinha = (l: Linha, fonte: number): number =>
  Math.max(linhasDoTexto(l.texto, fonte), QT.linhasDaMedida) * QT.entrelinha * fonte + QT.folgaLinha;

const cabe = (linhas: Linha[], fonte: number): boolean => linhas.reduce((s, l) => s + alturaDaLinha(l, fonte), 0) <= QT.altura + FOLGA;

// a maior letra (de 2,4 a 1,8 mm, de 0,1 em 0,1) com que as linhas cabem; 1,8 mm quando nem assim cabem
function maiorFonte(linhas: Linha[]): number {
  const porMm = Math.round(1 / QT.passo); // passos de 0,1 mm em 1 mm; trabalha com inteiros para não acumular erro
  for (let k = Math.round(QT.fonteMaxima * porMm); k > Math.round(QT.fonteMinima * porMm); k--) if (cabe(linhas, k / porMm)) return k / porMm;
  return QT.fonteMinima;
}

// as linhas que cabem na folha e as que sobram (ao menos uma linha por folha, para nunca travar)
function partir(linhas: Linha[], fonte: number): [Linha[], Linha[]] {
  let usado = 0;
  let n = 0;
  for (const l of linhas) {
    const h = alturaDaLinha(l, fonte);
    if (n > 0 && usado + h > QT.altura + FOLGA) break;
    usado += h;
    n++;
  }
  return [linhas.slice(0, n), linhas.slice(n)];
}

// ---------- etiquetas ----------

// centro do polígono (pela área); polígono sem área usa a média dos pontos
function centroDoPoligono(l: Pt[]): Pt {
  const a = fechado(l);
  let dobro = 0, cx = 0, cy = 0;
  for (let i = 0; i + 1 < a.length; i++) {
    const f = a[i][0] * a[i + 1][1] - a[i + 1][0] * a[i][1];
    dobro += f;
    cx += (a[i][0] + a[i + 1][0]) * f;
    cy += (a[i][1] + a[i + 1][1]) * f;
  }
  if (Math.abs(dobro) > FOLGA) return [cx / (3 * dobro), cy / (3 * dobro)];
  return [l.reduce((s, p) => s + p[0], 0) / l.length, l.reduce((s, p) => s + p[1], 0) / l.length];
}

const comp = (p: Pt[]): number => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);

// por polígono que a rede nova cruza: a ponta do pedaço mais perto do início da rede (pela rede) e a mais longe
function inicioEFimDaLimpeza(rede: Rede, limpezas: Pt[][]): string[] {
  const noInicio = distanciaDoInicio(rede);
  const vaos = redeNova(rede);
  const linhas: string[] = [];
  for (const l of limpezas) {
    const geo = G.poligono([fechado(l)]);
    const pontas: { p: Pt; ordem: [number, number] }[] = [];
    for (const v of vaos) {
      for (const pedaco of G.dentro(v.pts, geo)) {
        if (comp(pedaco) < MIN_DENTRO) continue;
        for (const p of [pedaco[0], pedaco[pedaco.length - 1]]) {
          const r = noInicio(p);
          pontas.push({ p, ordem: [r.ligado ? 0 : 1, r.d] });
        }
      }
    }
    if (pontas.length === 0) continue;
    const antes = (a: [number, number], b: [number, number]): boolean => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
    let ini = pontas[0], fim = pontas[0];
    for (const x of pontas) {
      if (antes(x.ordem, ini.ordem)) ini = x;
      if (antes(fim.ordem, x.ordem)) fim = x;
    }
    linhas.push(`${R.limpezaInicio} ${coordTexto(ini.p)}`, `${R.limpezaFim} ${coordTexto(fim.p)}`);
  }
  return linhas;
}

interface Fonte { tipo: TipoEtiqueta; ponto: Pt; linhas: (detalhe: boolean, soNumero: boolean) => string[] }

function fontesDeEtiqueta(e: EntradaPlanta, lista: Interferencia[], limpezas: Pt[][]): Fonte[] {
  const fontes: Fonte[] = [];
  for (const i of lista) {
    fontes.push({
      tipo: 'interferencia', ponto: i.ponto,
      linhas: (detalhe, soNumero) => soNumero ? [`${R.interferencia} ${i.romano}`] : [
        `${R.interferencia} ${i.romano}`, nomeNaPlanta(i.iv.area.nome, e.os).toUpperCase(),
        detalhe && i.trecho ? `${R.nomeTipo[i.trecho.tipo]}: ${metrosTexto(i.trecho.metros)} m · ${hectares(i.ha)}` : hectares(i.ha),
      ],
    });
  }
  // início e fim só existem com vão novo e com postes novos numerados
  const inicioFim = redeNova(e.rede).length > 0 ? inicioFimDaRede(e.rede) : null;
  if (inicioFim) {
    fontes.push({ tipo: 'inicio', ponto: inicioFim.ini.ponto, linhas: () => [R.inicio, coordTexto(inicioFim.ini.ponto)] });
    fontes.push({ tipo: 'fim', ponto: inicioFim.fim.ponto, linhas: () => [R.fim, coordTexto(inicioFim.fim.ponto)] });
  }
  if (e.uc) {
    const ponto = e.uc.ponto;
    fontes.push({ tipo: 'uc', ponto, linhas: () => [`${R.uc} ${coordTexto(ponto)}`] });
  }
  if (limpezas.length) {
    fontes.push({
      tipo: 'limpeza', ponto: centroDoPoligono(limpezas[0]),
      linhas: () => [R.limpeza, ...inicioEFimDaLimpeza(e.rede, limpezas), `${R.limpezaTotal} ${hectares(m2DaLimpeza(limpezas) / 10000)}`],
    });
  }
  return fontes;
}

// ---------- legenda ----------

/** O município da obra no KMZ, pelo mesmo nome do memorial (o digitado, senão o do caso); sem ele no KMZ, `undefined`. */
export function municipioDaObra(e: EntradaPlanta): AreaProtegida | undefined {
  const municipio = e.dados.obra.municipio.trim() || e.caso.municipio?.trim() || '';
  return municipio ? e.base.municipios.find((m) => semAcento(m.nome.trim()) === semAcento(municipio)) : undefined;
}

/**
 * As categorias de área da legenda, na ordem dela (AREA_1, AREA_2...), cada uma com as áreas dela: as cruzadas
 * (menos a APP, que tem camada própria) e as próximas. Sem órgão, a categoria é ÁREA PROTEGIDA.
 */
export function areasPorCategoria(e: EntradaPlanta): { nome: string; areas: (AreaProtegida | AreaConfirmada)[] }[] {
  const grupos: { nome: string; areas: (AreaProtegida | AreaConfirmada)[] }[] = [];
  const poe = (c: string | undefined, a: AreaProtegida | AreaConfirmada): void => {
    const nome = c?.toUpperCase() ?? R.areaProtegida;
    let g = grupos.find((x) => x.nome === nome);
    if (!g) { g = { nome, areas: [] }; grupos.push(g); }
    if (!g.areas.includes(a)) g.areas.push(a);
  };
  for (const iv of e.caso.intervencoes) if (!ehApp(iv)) poe(iv.orgao?.categoria, iv.area);
  for (const p of e.caso.proximas) poe(orgaoDaArea(p.area)?.categoria, p.area);
  return grupos;
}

function legendaDaPlanta(e: EntradaPlanta): ItemLegenda[] {
  const itens: ItemLegenda[] = [];
  const vaos = redeNova(e.rede);
  for (const t of ['BT', 'MT', 'CONJ'] as TipoRede[]) {
    if (vaos.some((v) => v.tipo === t)) itens.push({ bloco: t, nome: `${R.construir} ${R.nomeTipo[t]}` });
  }
  if (vaos.length === 0 && e.rede.postes.some((p) => p.novo)) itens.push({ bloco: 'POSTES', nome: R.posteNovo });
  const ivs = e.caso.intervencoes;
  if (ivs.some(ehApp)) itens.push({ bloco: 'APP', nome: R.app });
  if (ivs.some((iv) => ehApp(iv) && 'aguaId' in iv.area && iv.area.aguaId !== undefined)) itens.push({ bloco: 'AGUA', nome: R.agua });
  areasPorCategoria(e).forEach((c, k) => itens.push({ bloco: `AREA_${k + 1}`, nome: c.nome }));
  if (limpezasValidas(e.limpeza).length) itens.push({ bloco: 'LIMPEZA', nome: R.limpeza });
  if (ivs.some((iv) => iv.trechos.length > 0)) itens.push({ bloco: 'FAIXA', nome: R.faixa });
  const comPonto = e.arvores.filter((a) => a.ponto);
  if (comPonto.some((a) => a.intervencao === 'poda')) itens.push({ bloco: 'PODA', nome: R.poda });
  if (comPonto.some((a) => a.intervencao === 'supressao')) itens.push({ bloco: 'SUPRESSAO', nome: R.supressao });
  if (e.uc) itens.push({ bloco: 'UC', nome: R.uc });
  // o nome sai como está na base (com o acento do KMZ), não como foi digitado
  const noKmz = municipioDaObra(e);
  if (noKmz) itens.push({ bloco: 'MUNICIPIO', nome: `${R.municipio} ${noKmz.nome.trim().toUpperCase()}` });
  itens.push({ bloco: 'MUNICIPIOS', nome: R.limiteMunicipal }, { bloco: 'ESTADOS', nome: R.limiteEstadual });
  return itens;
}

// ---------- avisos ----------

const amarelo = (codigo: string, texto: string, comoCorrigir: string): Aviso => ({ nivel: 'amarelo', codigo, texto, comoCorrigir });

export function avisosDaPlanta(e: EntradaPlanta, continuacao: boolean): Aviso[] {
  const T = TEXTOS_PLANTA;
  const avisos: Aviso[] = [];
  if (continuacao) avisos.push(amarelo('PLANTA_QUADRO', T.quadroTexto, T.quadroComo));
  if (!e.logoEnel) avisos.push(amarelo('PLANTA_SEM_LOGO_ENEL', T.semLogoEnelTexto, T.semLogoEnelComo));
  if (!e.uc) avisos.push(amarelo('PLANTA_SEM_UC', T.semUcTexto, T.semUcComo));
  // sem vão novo não há rede para começar e terminar: o aviso só vale com vão novo e postes sem número
  if (redeNova(e.rede).length > 0 && !inicioFimDaRede(e.rede)) avisos.push(amarelo('PLANTA_SEM_INICIO_FIM', T.semInicioFimTexto, T.semInicioFimComo));
  if (e.dados.obra.alimentador.trim() === '') avisos.push(amarelo('PLANTA_SEM_ALIMENTADOR', T.semAlimentadorTexto, T.semAlimentadorComo));
  if (!e.assinar || !e.rt.assinatura) avisos.push(amarelo('PLANTA_SEM_ASSINATURA', T.semAssinaturaTexto, T.semAssinaturaComo));
  return avisos;
}

// ---------- tudo junto ----------

export function montarPlanta(e: EntradaPlanta): Planta {
  const calculo = calcularFolhas(e);
  const lista = interferencias(e.caso, e.rede);
  const limpezas = limpezasValidas(e.limpeza);

  // as linhas do quadro de cada folha (a geral: tudo; o detalhe: os totais e só as interferências dele)
  const totais = linhasDeTotais(e.rede);
  const linhasDaFolha = (f: Folha): Linha[] => f.detalhe
    ? [...totais, ...linhasDeAreas(e.caso, e.os, lista.filter((i) => f.interferencias.includes(i.numero) && i.trecho !== null), f.numero)]
    : [...totais, ...linhasDeAreas(e.caso, e.os, lista, null), ...linhaDaLimpeza(limpezas)];

  // uma letra só para o projeto: a menor que alguma folha precisou
  const fonteQuadro = calculo.folhas.reduce((m, f) => Math.min(m, maiorFonte(linhasDaFolha(f))), QT.fonteMaxima);

  // o que não cabe nem na letra de 1,8 mm vai para folhas de continuação, no fim da lista
  const folhas = [...calculo.folhas];
  const fila = calculo.folhas.map((folha) => ({ folha, linhas: linhasDaFolha(folha) }));
  const quadro: LinhaQuadro[] = [];
  let comContinuacao = false;
  for (let i = 0; i < fila.length; i++) {
    const { folha, linhas } = fila[i];
    const [cabem, resto] = partir(linhas, fonteQuadro);
    cabem.forEach((l, k) => quadro.push({ ...l, folha: folha.numero, ordem: k + 1 }));
    if (resto.length) {
      const continuacao: Folha = { ...folha, numero: folhas.length + 1, continuacao: true };
      folhas.push(continuacao);
      fila.push({ folha: continuacao, linhas: resto });
      comContinuacao = true;
    }
  }

  const fontes = fontesDeEtiqueta(e, lista, limpezas);
  const etiquetas: Etiqueta[] = [];
  const geralComDetalhes = folhas.some((f) => f.detalhe); // com folha de detalhe, a geral mostra só o número da interferência
  for (const f of folhas) {
    const n: Partial<Record<TipoEtiqueta, number>> = {};
    for (const x of fontes) {
      if (!dentroDaCaixa(f.caixa, x.ponto)) continue;
      n[x.tipo] = (n[x.tipo] ?? 0) + 1;
      etiquetas.push({ id: `${f.numero}-${x.tipo}-${n[x.tipo]}`, folha: f.numero, tipo: x.tipo, ponto: x.ponto, linhas: x.linhas(f.detalhe, geralComDetalhes && !f.detalhe) });
    }
  }

  return {
    folhas, interferencias: lista, etiquetas, quadro, fonteQuadro, legenda: legendaDaPlanta(e),
    avisos: [...calculo.avisos, ...avisosDaPlanta(e, comContinuacao)],
  };
}
