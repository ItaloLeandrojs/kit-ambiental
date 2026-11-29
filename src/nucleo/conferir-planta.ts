// Conferência do PDF da planta (desenho da Parte 3): lê o PDF que o operador exporta do QGIS e confere os números
// contra o caso. Com a marca do site (OS, escalas, assinatura e verificador), qualquer número diferente é vermelho.
// Sem a marca (planta de fora), só o que o rótulo diz com certeza é conferido; o resto é amarelo.
// Nunca vermelho falso e nunca verde sem ler: o que o PDF não deixa ler sai amarelo.
import type { Nivel } from './tipos.ts';
import type { ItemConferencia } from './conferir.ts';
import { nomeNaPlanta, type Planta, type LinhaQuadro } from './planta-textos.ts';
import type { PaginaPdf } from './pdf-texto.ts';
import { lerMarca, osDaMarca, type Marca } from './planta-marca.ts';
import { folgaMetros, TOL_COORD, TOL_HA } from './conferir-texto.ts';
import { coordTexto, haTexto, metrosTexto } from './formato.ts';
import { m2Texto } from './memorial.ts';
import { ehApp } from './figuras.ts';
import { semAcento } from './areas.ts';
import { TEXTOS_CONFERIR_PLANTA as T } from '../regras/textos-planta.ts';

export interface FolhaLida {
  os: string | null;
  escala: number | null;
  quadro: { texto: string; metros: number | null; m2: number | null; ha: number | null }[];
  etiquetas: { linhas: string[] }[];
}
export interface PlantaLida { marca: Marca | null; folhas: FolhaLida[]; legivel: boolean }

// ---------- leitura do PDF ----------

const TITULO_QUADRO = 'CARACTERISTICASAMBIENTAIS';
const FOLGA_ALTURA = 6; // pt: o texto da esquerda pode estar até isto acima do primeiro número da medida
const NUM = String.raw`(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?`;
const RE_COMECA_COM_MEDIDA = new RegExp(String.raw`^\s*${NUM}\s*(m²|m2|m)(?![\p{L}\d²])`, 'iu');
const RE_HA = /\(\s*(\d+[.,]\d{3,7})\s*ha\s*\)/i;
const RE_SO_HA = /^\s*\(\s*\d+[.,]\d{3,7}\s*ha\s*\)\s*$/i;
const RE_ESCALA = /ESCALA\s*:?\s*1\s*:\s*(\d{1,3}(?:\.\d{3})+|\d+)/i;
const RE_TITULO = /(?<![\p{L}\d])OS\s+(\S+?)\s*-\s*PLANTA\s+GEORREFERENCIADA/iu;

const chaveLetras = (s: string): string => semAcento(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
const numeroBr = (inteiro: string, fracao?: string): number => Number(`${inteiro.replace(/\./g, '')}${fracao ? `.${fracao}` : ''}`);

interface Medida { metros: number | null; m2: number | null; ha: number | null }
/** Metros ou m² no começo do texto e hectares entre parênteses; `null` quando o texto não começa com uma medida. */
function medidaDe(texto: string): Medida | null {
  const ha = RE_HA.exec(texto);
  const m = RE_COMECA_COM_MEDIDA.exec(texto);
  if (!m) return null;
  const valor = numeroBr(m[1], m[2]);
  const quadrado = m[3] !== 'm' && m[3] !== 'M';
  return { metros: quadrado ? null : valor, m2: quadrado ? valor : null, ha: ha ? Number(ha[1].replace(',', '.')) : null };
}

const FOLGA_LINHA = 1; // pt: itens com altura até isto de diferença estão na mesma linha

/** Os itens da mesma linha (mesma altura) juntos, na ordem de x: o PDF do CAD entrega cada palavra como um item. */
function linhasDe(itens: PaginaPdf['itens']): { y: number; texto: string }[] {
  const linhas: { y: number; itens: PaginaPdf['itens'] }[] = [];
  for (const i of [...itens].sort((a, b) => b.y - a.y)) {
    const l = linhas.find((x) => Math.abs(x.y - i.y) <= FOLGA_LINHA);
    if (l) l.itens.push(i);
    else linhas.push({ y: i.y, itens: [i] });
  }
  return linhas.map((l) => ({ y: l.y, texto: l.itens.sort((a, b) => a.x - b.x).map((i) => i.str.trim()).join(' ') }));
}

// A legenda (abaixo do mapa) escreve "UC (USO SUSTENTÁVEL)" como nome de categoria, igual ao começo da etiqueta de UC do mapa.
// O mapa termina no crédito "Imagem: ..." (o desenho põe a legenda abaixo dele): um "UC (" abaixo do crédito não é etiqueta.
// Sem o crédito no PDF, nada é descartado.
function semLegendaDaUc(itens: PaginaPdf['itens']): PaginaPdf['itens'] {
  const credito = itens.find((i) => /^Imagem\s*:/i.test(i.str.trim()));
  return credito ? itens.filter((i) => !(RE_UC.test(i.str.trim()) && i.y < credito.y - FOLGA_LINHA)) : itens;
}

function lerFolha(pg: PaginaPdf): { folha: FolhaLida; temTitulo: boolean; texto: string } {
  const itens = pg.itens.filter((i) => i.str.trim() !== '');
  const texto = itens.map((i) => i.str).join(' ');
  const linhas = linhasDe(itens);
  const textoLinhas = linhas.map((l) => l.texto).join(' ');
  const titulo = RE_TITULO.exec(texto) ?? RE_TITULO.exec(textoLinhas);
  const escala = RE_ESCALA.exec(texto) ?? RE_ESCALA.exec(textoLinhas);
  const cabecalho = itens.find((i) => chaveLetras(i.str).includes(TITULO_QUADRO))
    ?? linhas.find((l) => chaveLetras(l.texto).includes(TITULO_QUADRO));
  return {
    texto,
    temTitulo: cabecalho !== undefined,
    folha: {
      os: titulo ? titulo[1] : null,
      escala: escala ? numeroBr(escala[1]) : null,
      quadro: cabecalho ? quadroDe(itens, pg.largura, cabecalho.y) : [],
      etiquetas: etiquetasDe(semLegendaDaUc(itens).map((i) => i.str.trim())),
    },
  };
}

// o quadro: metade esquerda da página, abaixo do título; cada medida (metros ou m²) abre uma linha, com o texto da
// esquerda que está na altura dela e os hectares que vêm logo abaixo. Pela posição: o carimbo, à direita, não entra.
function quadroDe(itens: PaginaPdf['itens'], largura: number, yTitulo: number): FolhaLida['quadro'] {
  const area = itens.filter((i) => i.x < largura / 2 && i.y < yTitulo - 1);
  const inicios = area.filter((i) => RE_COMECA_COM_MEDIDA.test(i.str)).sort((a, b) => b.y - a.y);
  const hectares = area.filter((i) => RE_SO_HA.test(i.str));
  const textos = area.filter((i) => !RE_COMECA_COM_MEDIDA.test(i.str) && !RE_SO_HA.test(i.str));
  return inicios.map((ini, k) => {
    const medida = medidaDe(ini.str)!;
    const ha = medida.ha ?? (() => {
      const proximo = inicios[k + 1]?.y ?? -Infinity;
      const h = hectares.filter((x) => x.y <= ini.y + 1 && x.y > proximo).sort((a, b) => b.y - a.y)[0];
      return h ? Number(RE_HA.exec(h.str)![1].replace(',', '.')) : null;
    })();
    const abaixoDe = inicios[k + 1] ? inicios[k + 1].y + FOLGA_ALTURA : -Infinity;
    const seus = textos.filter((x) => x.y <= ini.y + FOLGA_ALTURA && x.y > abaixoDe);
    seus.sort((a, b) => b.y - a.y || a.x - b.x);
    return { texto: seus.map((x) => x.str.trim()).join(' ').replace(/\s+/g, ' ').trim(), metros: medida.metros, m2: medida.m2, ha };
  });
}

const RE_INTERFERENCIA = /^INTERFER[ÊE]NCIA\s+[IVXLCDM]+/i;
const RE_INICIO_REDE = /^IN[ÍI]CIO DA REDE/i;
const RE_FIM_REDE = /^FIM DA REDE/i;
const RE_UC = /^UC\s*\(/i;
const RE_LIMPEZA = /^LIMPEZA DE FAIXA/i;
const RE_LIMPEZA_LINHA = /^(?:(?:IN[ÍI]CIO|FIM)\s*\(|TOTAL\b)/i;
const RE_COORD_SO = /^\(\s*\d{6,7}\s*,\s*\d{7}\s*\)$/;

const abreEtiqueta = (l: string): boolean => RE_INTERFERENCIA.test(l) || RE_INICIO_REDE.test(l) || RE_FIM_REDE.test(l) || RE_UC.test(l) || RE_LIMPEZA.test(l);
// etiqueta = linhas seguidas, na ordem do PDF, a partir de uma das palavras de abertura
function etiquetasDe(linhas: string[]): FolhaLida['etiquetas'] {
  const saida: FolhaLida['etiquetas'] = [];
  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i];
    if (RE_INTERFERENCIA.test(l)) {
      // a folha geral de kit com detalhes tem só "INTERFERÊNCIA I"; o nome e os hectares vêm só se não for outra etiqueta
      let n = 1;
      if (linhas[i + 1] !== undefined && !abreEtiqueta(linhas[i + 1])) n = 2;
      if (n === 2 && linhas[i + 2] !== undefined && /hectares/i.test(linhas[i + 2])) n = 3;
      saida.push({ linhas: linhas.slice(i, i + n) });
      i += n - 1;
    }
    else if (RE_INICIO_REDE.test(l) || RE_FIM_REDE.test(l)) {
      const coord = linhas[i + 1] !== undefined && RE_COORD_SO.test(linhas[i + 1]);
      saida.push({ linhas: coord ? [l, linhas[i + 1]] : [l] });
      if (coord) i += 1;
    } else if (RE_UC.test(l)) saida.push({ linhas: [l] });
    else if (RE_LIMPEZA.test(l)) {
      // só vale com as linhas INÍCIO, FIM ou TOTAL logo depois (a legenda e o quadro também escrevem "LIMPEZA DE FAIXA")
      let j = i + 1;
      while (j < linhas.length && RE_LIMPEZA_LINHA.test(linhas[j])) j++;
      if (j > i + 1) { saida.push({ linhas: linhas.slice(i, j) }); i = j - 1; }
    }
  }
  return saida;
}

export function lerPlanta(ps: PaginaPdf[]): PlantaLida {
  const lidas = ps.map(lerFolha);
  let marca: Marca | null = null;
  for (const l of lidas) { marca = lerMarca(l.texto); if (marca) break; }
  // sem o título "CARACTERÍSTICAS AMBIENTAIS" em todas as páginas o quadro não pode ser lido (texto em curvas, imagem)
  return { marca, folhas: lidas.map((l) => l.folha), legivel: lidas.length > 0 && lidas.every((l) => l.temTitulo) };
}

// ---------- conferência ----------

const ORDEM: Record<Nivel, number> = { vermelho: 0, amarelo: 1, verde: 2 };
const item = (nivel: Nivel, codigo: string, titulo: string, porque: string, comoCorrigir: string): ItemConferencia =>
  ({ nivel, codigo, titulo, porque, comoCorrigir, arquivos: [] });
const emOrdem = (itens: ItemConferencia[]): ItemConferencia[] =>
  itens.map((x, i) => ({ x, i })).sort((a, b) => ORDEM[a.x.nivel] - ORDEM[b.x.nivel] || a.i - b.i).map((e) => e.x);
const preencher = (t: string, v: Record<string, string | number>): string => t.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ''));
const chave = (s: string): string => semAcento(s).toLowerCase().replace(/[^a-z0-9²]/g, '');
const lista = (msgs: string[], max = 8): string => (msgs.length <= max ? msgs : [...msgs.slice(0, max), `e mais ${msgs.length - max}.`]).join(' ');

const mTxt = (n: number): string => `${metrosTexto(n)} m`;
const m2Txt = (n: number): string => `${m2Texto(n)} m²`;
const haTxt = (n: number): string => `${haTexto(n)} ha`;
const medidaTxt = (m: Medida): string => (m.metros !== null ? mTxt(m.metros) : m.m2 !== null ? m2Txt(m.m2) : '?');
const IGUAL = 1e-9;

// um número dentro de uma etiqueta ou de uma linha
type Numero = { k: 'coord'; e: number; n: number } | { k: 'ha'; v: number } | { k: 'm'; v: number } | { k: 'm2'; v: number };
const RE_NUMEROS = new RegExp(
  String.raw`\(\s*(\d{6,7})\s*,\s*(\d{7})\s*\)|(\d+[.,]\d{3,7})\s*(?:hectares?|ha)(?![\p{L}])|(?<![\d.,])${NUM}\s*(m²|m2|m)(?![\p{L}\d²])`, 'giu');
function numerosDe(linhas: string[]): Numero[] {
  const r: Numero[] = [];
  for (const l of linhas) {
    for (const m of l.matchAll(RE_NUMEROS)) {
      if (m[1] !== undefined) r.push({ k: 'coord', e: Number(m[1]), n: Number(m[2]) });
      else if (m[3] !== undefined) r.push({ k: 'ha', v: Number(m[3].replace(',', '.')) });
      else r.push({ k: m[6].toLowerCase() === 'm' ? 'm' : 'm2', v: numeroBr(m[4], m[5]) });
    }
  }
  return r;
}
const numeroTxt = (n: Numero): string =>
  n.k === 'coord' ? coordTexto([n.e, n.n]) : n.k === 'ha' ? haTxt(n.v) : n.k === 'm' ? mTxt(n.v) : m2Txt(n.v);
function mesmoNumero(a: Numero, b: Numero): boolean {
  if (a.k !== b.k) return false;
  if (a.k === 'coord' && b.k === 'coord') return Math.abs(a.e - b.e) <= TOL_COORD && Math.abs(a.n - b.n) <= TOL_COORD;
  if (a.k === 'ha' && b.k === 'ha') return Math.abs(a.v - b.v) <= TOL_HA;
  return 'v' in a && 'v' in b && Math.abs(a.v - b.v) < IGUAL;
}
/** Os números que não batem entre o caso e a planta, escritos para a tela ("a planta tem X e o caso Y"). */
function diferencas(caso: string[], lida: string[]): string[] {
  const c = numerosDe(caso);
  const l = numerosDe(lida);
  if (c.length !== l.length) return [`a planta tem ${l.length} número(s) e o caso tem ${c.length}`];
  return c.flatMap((n, i) => (mesmoNumero(n, l[i]) ? [] : [`a planta tem ${numeroTxt(l[i])} e o caso tem ${numeroTxt(n)}`]));
}

function conferirOs(l: PlantaLida, os: string, itens: ItemConferencia[]): void {
  // sem a OS do caso (zip conferido sem projeto aberto) não há com o que comparar; o amarelo "OS do kit não conferida" já avisa
  if (os.trim() === '') return;
  const caso = osDaMarca(os);
  const erradas: string[] = [];
  const naoLidas: number[] = [];
  l.folhas.forEach((f, i) => {
    if (f.os === null) naoLidas.push(i + 1);
    else if (osDaMarca(f.os) !== caso) erradas.push(preencher(T.osTituloErradoPorque, { n: i + 1, lida: f.os, caso: os }));
  });
  const marcaErrada = l.marca !== null && osDaMarca(l.marca.os) !== caso;
  if (marcaErrada) itens.push(item('vermelho', 'PLANTA_OS_MARCA', T.osMarcaTitulo, preencher(T.osMarcaPorque, { marca: l.marca!.os, caso: os }), T.osComo));
  if (erradas.length) itens.push(item('vermelho', 'PLANTA_OS', T.osTituloErradoTitulo, lista(erradas), T.osComo));
  if (naoLidas.length) itens.push(item('amarelo', 'PLANTA_OS_NAO_LIDA', T.osNaoLidaTitulo, preencher(T.osNaoLidaPorque, { n: naoLidas.join(', ') }), T.osNaoLidaComo));
  if (!marcaErrada && !erradas.length && !naoLidas.length) itens.push(item('verde', 'PLANTA_OS', T.osOkTitulo, T.osOkPorque, 'Nada a corrigir.'));
}

// ---------- com a marca ----------

function conferirComMarca(l: PlantaLida, marca: Marca, planta: Planta, itens: ItemConferencia[]): void {
  const msgsQuadro: string[] = [];
  const msgsEtiq: string[] = [];
  const msgsTexto: string[] = [];
  const vazias: number[] = [];
  const semEtiquetas: number[] = [];
  let linhasConferidas = 0;
  let etiquetasConferidas = 0;

  planta.folhas.forEach((f, idx) => {
    const lida = l.folhas[idx];
    const dela = planta.quadro.filter((q) => q.folha === f.numero);
    const das = planta.etiquetas.filter((e) => e.folha === f.numero);
    if (!lida) {
      msgsQuadro.push(`A folha ${f.numero} não está no PDF.`);
      return;
    }
    // quadro: cada linha do caso acha a do PDF pelo texto (cada linha lida serve uma vez só).
    // Página legível sem nenhuma linha lida: o quadro não foi lido (amarelo), não falta linha por linha (vermelho).
    if (lida.quadro.length === 0 && dela.length > 0) vazias.push(f.numero);
    const sobras = lida.quadro.map((q) => ({ q, usada: false }));
    for (const c of vazias.includes(f.numero) ? [] : dela) {
      const alvo = sobras.find((s) => !s.usada && chave(s.q.texto) === chave(c.texto));
      if (!alvo) { msgsQuadro.push(`Folha ${f.numero}: falta no PDF a linha "${c.texto}" (${c.medida} ${c.ha}).`); continue; }
      alvo.usada = true;
      linhasConferidas++;
      const d = diferencas([c.medida, c.ha], [textoDaLinha(alvo.q)]);
      for (const x of d) msgsQuadro.push(`Folha ${f.numero}, "${c.texto}": ${x}.`);
    }
    for (const s of sobras) if (!s.usada) msgsQuadro.push(`Folha ${f.numero}: o PDF tem a linha "${s.q.texto}" (${medidaTxt(s.q)}), que não está no caso.`);

    // etiquetas: pelo tipo e, nas interferências, pela primeira linha (INTERFERÊNCIA I, II...).
    // Folha com etiquetas no caso e nenhuma lida (mapa virado imagem no QGIS): não foram lidas (amarelo), não faltam (vermelho).
    if (lida.etiquetas.length === 0 && das.length > 0) { semEtiquetas.push(f.numero); return; }
    const lidas = lida.etiquetas.map((e) => ({ e, usada: false }));
    for (const c of das) {
      const k = chaveEtiqueta(c.linhas);
      const alvo = lidas.find((s) => !s.usada && chaveEtiqueta(s.e.linhas) === k);
      if (!alvo) { msgsEtiq.push(`Folha ${f.numero}: falta no PDF a etiqueta "${c.linhas[0]}".`); continue; }
      alvo.usada = true;
      etiquetasConferidas++;
      const lidaLinhas = c.tipo === 'interferencia' ? alvo.e.linhas.slice(0, c.linhas.length) : alvo.e.linhas; // geral só com o número: o que vem depois não é da etiqueta
      for (const x of diferencas(c.linhas, lidaLinhas)) msgsEtiq.push(`Folha ${f.numero}, etiqueta "${c.linhas[0]}": ${x}.`);
      if (chaveSemNumeros(c.linhas) !== chaveSemNumeros(lidaLinhas)) msgsTexto.push(`Folha ${f.numero}: a etiqueta "${c.linhas[0]}" tem texto diferente do caso.`);
    }
    for (const s of lidas) if (!s.usada) msgsEtiq.push(`Folha ${f.numero}: o PDF tem a etiqueta "${s.e.linhas[0]}", que não está no caso.`);
  });
  if (l.folhas.length > planta.folhas.length) msgsQuadro.push(`O PDF tem ${l.folhas.length} folhas e o caso tem ${planta.folhas.length}.`);

  if (msgsQuadro.length) itens.push(item('vermelho', 'PLANTA_QUADRO', T.quadroErroTitulo, lista(msgsQuadro), T.quadroErroComo));
  else if (!vazias.length && linhasConferidas > 0) itens.push(item('verde', 'PLANTA_QUADRO', T.quadroOkTitulo, preencher(T.quadroOkPorque, { n: linhasConferidas }), 'Nada a corrigir.'));
  if (vazias.length) itens.push(item('amarelo', 'PLANTA_QUADRO_NAO_LIDO', T.quadroNaoLidoTitulo, preencher(T.quadroNaoLidoPorque, { n: vazias.join(', ') }), T.quadroVazioComo));
  if (msgsEtiq.length) itens.push(item('vermelho', 'PLANTA_ETIQUETAS', T.etiquetasErroTitulo, lista(msgsEtiq), T.etiquetasErroComo));
  else if (!semEtiquetas.length && etiquetasConferidas > 0) itens.push(item('verde', 'PLANTA_ETIQUETAS', T.etiquetasOkTitulo, preencher(T.etiquetasOkPorque, { n: etiquetasConferidas }), 'Nada a corrigir.'));
  if (semEtiquetas.length) {
    itens.push(item('amarelo', 'PLANTA_ETIQUETAS_NAO_LIDAS', T.etiquetasNaoLidasTitulo, preencher(T.etiquetasNaoLidasPorque, { n: semEtiquetas.join(', ') }), T.etiquetasNaoLidasComo));
  }
  if (msgsTexto.length) itens.push(item('amarelo', 'PLANTA_ETIQUETA_TEXTO', T.etiquetasTextoTitulo, lista(msgsTexto), T.etiquetasTextoComo));

  // marca contra o PDF: folhas, escalas e assinatura (amarelo: pode ser só um PDF exportado de outro jeito)
  if (l.folhas.length !== marca.escalas.length) {
    itens.push(item('amarelo', 'PLANTA_PAGINAS', T.paginasTitulo, preencher(T.paginasPorque, { marca: marca.escalas.length, pdf: l.folhas.length }), T.paginasComo));
  }
  const escalas: string[] = [];
  const semEscala: number[] = [];
  l.folhas.forEach((f, i) => {
    if (f.escala === null) semEscala.push(i + 1);
    else if (marca.escalas[i] !== undefined && f.escala !== marca.escalas[i]) {
      escalas.push(preencher(T.escalaPorque, { n: i + 1, marca: marca.escalas[i].toLocaleString('pt-BR'), lida: f.escala.toLocaleString('pt-BR') }));
    }
  });
  if (escalas.length) itens.push(item('amarelo', 'PLANTA_ESCALA', T.escalaTitulo, lista(escalas), T.escalaComo));
  if (semEscala.length) itens.push(item('amarelo', 'PLANTA_ESCALA_NAO_LIDA', T.escalaNaoLidaTitulo, preencher(T.escalaNaoLidaPorque, { n: semEscala.join(', ') }), T.escalaNaoLidaComo));
  if (!marca.assinada) itens.push(item('amarelo', 'PLANTA_SEM_ASSINATURA', T.semAssinaturaTitulo, T.semAssinaturaPorque, T.semAssinaturaComo));
}

// "70 m (0,0420 ha)" da linha lida, no formato que `numerosDe` entende
const textoDaLinha = (q: FolhaLida['quadro'][number]): string =>
  `${q.metros !== null ? `${q.metros} m` : q.m2 !== null ? `${q.m2.toString().replace('.', ',')} m²` : ''} ${q.ha !== null ? `(${haTexto(q.ha)} ha)` : ''}`;

function chaveEtiqueta(linhas: string[]): string {
  const l0 = linhas[0] ?? '';
  if (RE_INTERFERENCIA.test(l0)) return `i:${chave(l0)}`;
  if (RE_INICIO_REDE.test(l0)) return 'inicio';
  if (RE_FIM_REDE.test(l0)) return 'fim';
  if (RE_UC.test(l0)) return 'uc';
  return 'limpeza';
}
// o texto da etiqueta sem os números (nomes, rótulos), para ver se foi editado
const chaveSemNumeros = (linhas: string[]): string => chave(linhas.join(' ').replace(RE_NUMEROS, ' ').replace(/\b[\d.,]+\b/g, ' '));

// ---------- sem a marca ----------

function tipoDoRotulo(b: string): 'MT' | 'BT' | 'CONJ' | null {
  const conj = /conjug|\bconj\b/.test(b);
  const mt = /\bmt\b|media tensao/.test(b);
  const bt = /\bbt\b|baixa tensao/.test(b);
  if (conj && !mt && !bt) return 'CONJ';
  if (mt && !bt && !conj) return 'MT';
  if (bt && !mt && !conj) return 'BT';
  return null;
}
const buscaTexto = (s: string): string => semAcento(s).toLowerCase().replace(/[^a-z0-9²]+/g, ' ').trim();
const contemPalavras = (texto: string, nome: string): boolean => ` ${buscaTexto(texto)} `.includes(` ${buscaTexto(nome)} `);

function conferirDeFora(l: PlantaLida, planta: Planta, os: string, itens: ItemConferencia[]): void {
  const quadro = planta.quadro;
  const lidas = l.folhas.flatMap((f) => f.quadro);
  if (lidas.length === 0) {
    itens.push(item('amarelo', 'PLANTA_QUADRO_VAZIO', T.quadroVazioTitulo, T.quadroVazioPorque, T.quadroVazioComo));
    return;
  }
  const medidaDe1 = (q: LinhaQuadro): Medida => medidaDe(`${q.medida} ${q.ha}`)!;
  const totais = quadro.filter((q) => q.chave.startsWith('total-'));
  const somaDoCaso = totais.reduce((s, q) => s + (medidaDe1(q).metros ?? 0), 0);
  const nomesDeArea = [...new Set(quadro.flatMap((q) => (q.area ? [q.area] : [])))].sort((a, b) => b.length - a.length);
  const apps = [...new Set(planta.interferencias.filter((i) => ehApp(i.iv)).map((i) => nomeNaPlanta(i.iv.area.nome, os).toUpperCase()))];
  const vermelhos: string[] = [];
  const folgas: string[] = [];
  const soltas: string[] = [];
  const casadas = new Set<string>();
  let iguais = 0;
  const vistas = new Set<string>();

  const compara = (rotulo: string, lida: FolhaLida['quadro'][number], candidatas: LinhaQuadro[]): boolean => {
    const unidade = lida.m2 !== null ? 'm2' : 'metros';
    const cs = candidatas.filter((c) => (unidade === 'm2' ? medidaDe1(c).m2 !== null : medidaDe1(c).metros !== null));
    if (cs.length === 0) return false;
    const v = (unidade === 'm2' ? lida.m2 : lida.metros)!;
    const valorDe = (c: LinhaQuadro): number => (unidade === 'm2' ? medidaDe1(c).m2! : medidaDe1(c).metros!);
    const melhor = cs.reduce((a, c) => (Math.abs(valorDe(c) - v) < Math.abs(valorDe(a) - v) ? c : a));
    const esperado = valorDe(melhor);
    const dif = Math.abs(esperado - v);
    const lidoTxt = unidade === 'm2' ? m2Txt(v) : mTxt(v);
    const esperadoTxt = unidade === 'm2' ? m2Txt(esperado) : mTxt(esperado);
    if (dif < IGUAL) {
      const haCaso = medidaDe1(melhor).ha;
      if (lida.ha !== null && haCaso !== null && Math.abs(lida.ha - haCaso) > TOL_HA) {
        vermelhos.push(`"${rotulo}": a planta tem ${haTxt(lida.ha)} e o caso tem ${haTxt(haCaso)}.`);
      } else iguais++;
    } else if (dif <= folgaMetros(esperado)) folgas.push(`"${rotulo}": a planta tem ${lidoTxt} e o caso tem ${esperadoTxt}.`);
    else vermelhos.push(`"${rotulo}": a planta tem ${lidoTxt} e o caso tem ${esperadoTxt}.`);
    return true;
  };

  for (const lida of lidas) {
    const id = `${chave(lida.texto)}|${lida.metros}|${lida.m2}|${lida.ha}`;
    if (vistas.has(id)) continue; // a mesma linha repetida em outra folha
    vistas.add(id);
    const b = buscaTexto(lida.texto);
    const rotulo = lida.texto;
    // 1) o texto igual ao de uma linha do caso (planta do site, sem a marca)
    const iguaisNoTexto = quadro.filter((q) => chave(q.texto) === chave(lida.texto));
    if (iguaisNoTexto.length && compara(rotulo, lida, iguaisNoTexto)) {
      for (const q of iguaisNoTexto) if (q.area) casadas.add(q.area);
      continue;
    }
    // um rótulo com o nome de uma área do caso (ou "APP") é linha dessa área, nunca o total da rede
    let nome = nomesDeArea.find((n) => contemPalavras(lida.texto, n));
    if (!nome && apps.length === 1 && /(^| )app( |$)/.test(b)) nome = apps[0];
    // 2) total: por tipo de rede, ou o total geral
    if (!nome && /\btotal\b/.test(b) && lida.metros !== null) {
      const t = tipoDoRotulo(b);
      if (t) {
        const deste = totais.filter((q) => q.tipo === t);
        if (deste.length && compara(rotulo, lida, deste)) continue;
      } else if (totais.length) {
        const dif = Math.abs(lida.metros - somaDoCaso);
        if (dif < IGUAL) iguais++;
        else if (dif <= folgaMetros(somaDoCaso)) folgas.push(`"${rotulo}": a planta tem ${mTxt(lida.metros)} e a soma do caso é ${mTxt(somaDoCaso)}.`);
        else vermelhos.push(`"${rotulo}": a planta tem ${mTxt(lida.metros)} e a soma do caso é ${mTxt(somaDoCaso)}.`);
        continue;
      }
    }
    // 3) nome exato de uma área do caso (ou "APP", quando o caso tem uma só)
    if (nome) {
      let cand = quadro.filter((q) => q.area === nome);
      const t = tipoDoRotulo(b);
      if (/\bposte/.test(b)) cand = cand.filter((q) => q.chave.startsWith('poste-'));
      else if (t) cand = cand.filter((q) => q.tipo === t);
      else if (new Set(cand.map((q) => q.tipo ?? 'poste')).size > 1) cand = []; // o rótulo não diz qual das linhas da área é
      if (cand.length && compara(rotulo, lida, cand)) { casadas.add(nome); continue; }
    }
    soltas.push(rotulo);
  }

  // área do caso sem nenhuma linha no quadro: vermelho. Amarelo só quando um rótulo solto tem uma palavra de 4 letras
  // ou mais do nome da área (ou "APP", numa área APP): pode ser a linha dela escrita de outro jeito.
  const faltam = nomesDeArea.filter((n) => !casadas.has(n));
  const parecido = (n: string, r: string): boolean => {
    const rb = ` ${buscaTexto(r)} `;
    return buscaTexto(n).split(' ').some((w) => w.length >= 4 && rb.includes(` ${w} `)) || (apps.includes(n) && rb.includes(' app '));
  };
  const amarelasDeArea: string[] = [];
  for (const n of faltam) {
    const rs = soltas.filter((r) => parecido(n, r));
    if (rs.length) amarelasDeArea.push(`A área "${n}" do caso não tem linha reconhecida; pode ser ${rs.map((r) => `"${r}"`).join(' ou ')}.`);
    else vermelhos.push(`O quadro não tem nenhuma linha da área "${n}", que está no caso.`);
  }
  if (vermelhos.length) itens.push(item('vermelho', 'PLANTA_QUADRO', T.quadroErroTitulo, lista(vermelhos), T.quadroErroComo));
  if (folgas.length) itens.push(item('amarelo', 'PLANTA_METROS', T.metrosFolgaTitulo, lista(folgas), T.metrosFolgaComo));
  if (soltas.length) itens.push(item('amarelo', 'PLANTA_ROTULO', T.rotuloTitulo, lista([...soltas.map((r) => `"${r}"`), ...amarelasDeArea]), T.rotuloComo));
  if (!vermelhos.length && !folgas.length && !soltas.length && iguais > 0) {
    itens.push(item('verde', 'PLANTA_QUADRO', T.foraOkTitulo, preencher(T.foraOkPorque, { n: iguais }), 'Nada a corrigir.'));
  }
}

/** Confere a planta lida contra o caso (`planta` = montarPlanta do caso, ou null quando o site ainda não tem o projeto). */
export function conferirPlanta(l: PlantaLida, ctx: { os: string; planta: Planta | null }): ItemConferencia[] {
  if (!l.legivel) return [item('amarelo', 'PLANTA_ILEGIVEL', T.ilegivelTitulo, T.ilegivelPorque, T.ilegivelComo)];
  const itens: ItemConferencia[] = [];
  conferirOs(l, ctx.os, itens);
  if (!ctx.planta) itens.push(item('amarelo', 'PLANTA_SEM_CASO', T.semCasoTitulo, T.semCasoPorque, T.semCasoComo));
  if (l.marca) {
    if (ctx.planta) conferirComMarca(l, l.marca, ctx.planta, itens);
    else if (!l.marca.assinada) itens.push(item('amarelo', 'PLANTA_SEM_ASSINATURA', T.semAssinaturaTitulo, T.semAssinaturaPorque, T.semAssinaturaComo));
  } else {
    itens.push(item('amarelo', 'PLANTA_FORA', T.foraTitulo, T.foraPorque, T.foraComo));
    if (ctx.planta) conferirDeFora(l, ctx.planta, ctx.os, itens);
  }
  return emOrdem(itens);
}
