// Painel de passos. Fica aberto só o passo atual; os passos feitos viram uma linha de resumo,
// e clicar no resumo reabre o passo. O passo 4 (árvores) é opcional: "se houver".
import type { Aviso, Poste, Pt, TipoRede, Vao } from '../nucleo/tipos.ts';
import { linhaArvores, type Arvore } from '../nucleo/arvores.ts';
import type { Caso, Intervencao } from '../nucleo/caso.ts';
import { ehAgua } from '../nucleo/areas.ts';
import type { ItemConferencia } from '../nucleo/conferir.ts';
import type { TipoMalha } from '../nucleo/faixa.ts';
import { coordTexto, haTexto, metrosTexto } from '../nucleo/formato.ts';
import { metrosDoVao } from '../nucleo/rede.ts';
import { resumoTexto } from '../nucleo/resumo.ts';
import { LARGURA_APP, M2_POSTE_SEM_REDE } from '../regras/faixas.ts';
import { PORQUE_AVISO } from '../regras/textos.ts';
import { contaNaRede, ERRO_APP_PENDENTE, ERRO_ARVORE_SEM_PONTO, ERRO_AVISO_VERMELHO, osValida, type AppDoCaso, type Estado, type Retrato } from './estado.ts';
import { SITUACAO_TEXTO, TIPO_TEXTO } from './mapa.ts';

export type Filho = Node | string | null | false | undefined;
type Attrs = Record<string, string | number | boolean | ((e: Event) => void) | undefined>;

// monta DOM sem innerHTML: nome de arquivo e de área são texto, nunca HTML
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...filhos: Filho[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') e.addEventListener(k.replace(/^on/, ''), v);
    else if (v === true) e.setAttribute(k, '');
    else if (k === 'value') (e as unknown as HTMLInputElement).value = String(v);
    else e.setAttribute(k, String(v));
  }
  for (const f of filhos) if (f) e.append(f);
  return e;
}

const PASSOS = [
  { n: 1, titulo: 'KMZ de Áreas Protegidas' },
  { n: 2, titulo: 'Projeto' },
  { n: 3, titulo: 'Confirmar a rede' },
  { n: 4, titulo: 'Árvores' },
  { n: 5, titulo: 'O caso' },
  { n: 6, titulo: 'Baixar' },
  { n: 7, titulo: 'Conferir um zip' },
] as const;
const AVISOS_DA_REDE = new Set(['POSTE_A_CONFIRMAR', 'SEM_REDE_NOVA', 'VAO_SEM_TIPO', 'VAO_ETIQUETA', 'CAMADA_FORA_DO_PADRAO']); // aparecem no passo 3 e de novo no 5
// avisos das árvores que vão ao memorial: aparecem também no passo 5 e no resumo
const AVISOS_ARVORE_NO_CASO = new Set(['ARVORE_CARNAUBA', 'ARVORE_SEM_ESPECIE']);
const ERRO_M2_TELA = 'Os m² do poste precisam ser um número, zero ou maior.';
const PRAZO_POSTE = 5; // m: poste que dá nome à ponta do vão

export const milhar = (n: number): string => n.toLocaleString('pt-BR');
const comprimento = (p: Pt[]): number => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);

function posteDa(postes: Poste[], p: Pt): Poste | null {
  let m: Poste | null = null;
  let d = PRAZO_POSTE;
  for (const q of postes) {
    const x = Math.hypot(q.ponto[0] - p[0], q.ponto[1] - p[1]);
    if (x <= d) { m = q; d = x; }
  }
  return m;
}

export function nomeDoVao(v: Vao, postes: Poste[]): string {
  const a = posteDa(postes, v.pts[0]);
  const b = posteDa(postes, v.pts[v.pts.length - 1]);
  return a?.numero && b?.numero ? `P-${a.numero} a P-${b.numero}` : v.id;
}

export function totaisDaRede(vaos: Vao[]): Record<TipoRede, number> & { semTipo: number } {
  const t = { MT: 0, BT: 0, CONJ: 0, semTipo: 0 };
  for (const v of vaos) {
    if (v.situacao !== 'novo') continue;
    if (v.tipo === null) t.semTipo++;
    else t[v.tipo] += metrosDoVao(v);
  }
  return t;
}

export const lerBytes = async (f: File): Promise<Uint8Array> => new Uint8Array(await f.arrayBuffer());

// zona de soltar arquivo; o input escondido também abre pelo teclado
export function zona(texto: string, accept: string, aoEscolher: (f: File) => void, rotulo: string): HTMLElement {
  const entrada = h('input', { type: 'file', accept, 'aria-label': rotulo, onchange: (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) aoEscolher(f);
  } });
  const z = h('label', {
    class: 'soltar',
    ondragover: (e) => { e.preventDefault(); z.classList.add('sobre'); },
    ondragleave: () => z.classList.remove('sobre'),
    ondrop: (e) => {
      e.preventDefault();
      z.classList.remove('sobre');
      const f = (e as DragEvent).dataTransfer?.files?.[0];
      if (f) aoEscolher(f);
    },
  }, texto, entrada);
  return z;
}

// zona de soltar várias fotos de uma vez
function zonaFotos(texto: string, aoEscolher: (fs: File[]) => void, rotulo: string): HTMLElement {
  return zonaVarios(texto, 'image/*,.jpg,.jpeg,.heic,.heif', aoEscolher, rotulo);
}

// zona de soltar vários arquivos de uma vez (fotos, imagens das figuras, arquivos do kit)
export function zonaVarios(texto: Filho, accept: string, aoEscolher: (fs: File[]) => void, rotulo: string): HTMLElement {
  const entrada = h('input', { type: 'file', accept, multiple: true, 'aria-label': rotulo, onchange: (e) => {
    const fs = [...((e.target as HTMLInputElement).files ?? [])];
    if (fs.length) aoEscolher(fs);
    (e.target as HTMLInputElement).value = '';
  } });
  const z = h('label', {
    class: 'soltar',
    ondragover: (e) => { e.preventDefault(); z.classList.add('sobre'); },
    ondragleave: () => z.classList.remove('sobre'),
    ondrop: (e) => {
      e.preventDefault();
      z.classList.remove('sobre');
      const fs = [...((e as DragEvent).dataTransfer?.files ?? [])];
      if (fs.length) aoEscolher(fs);
    },
  }, texto, entrada);
  return z;
}

export function botaoTrocar(accept: string, aoEscolher: (f: File) => void, rotulo: string, texto = 'trocar'): HTMLElement {
  const entrada = h('input', { type: 'file', accept, 'aria-label': rotulo, class: 'so-leitor', tabindex: -1, style: 'display:none', onchange: (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) aoEscolher(f);
  } });
  return h('span', {}, h('button', { type: 'button', class: 'link', onclick: () => entrada.click() }, texto), entrada);
}

const TITULO_AVISO: Record<string, string> = {
  CRUZA_LINHA: 'Área só em linha',
  MUNICIPIO_INCERTO: 'Município incerto',
  POSTE_A_CONFIRMAR: 'Poste a confirmar',
  SEM_REDE_NOVA: 'Nenhuma rede nova marcada',
  APP_POSSIVEL: 'Possível APP',
  PROXIMA: 'Perto, sem cruzar',
  LITORAL: 'Município do litoral',
  ASSENTAMENTO_BT: 'Rede nova em assentamento (INCRA)',
  ASSENTAMENTO_MT: 'Rede nova em assentamento (INCRA)',
  SEM_ORGAO: 'Órgão não identificado',
  SEM_AREA: 'Sem área protegida no KMZ',
  ARVORE_CARNAUBA: 'Carnaúba',
  ARVORE_MUITAS: 'Muitas árvores',
  ARVORE_SEM_ESPECIE: 'Árvore sem espécie',
  ARVORE_SEM_PONTO: 'Árvore sem posição',
  ARVORE_EM_AREA: 'Árvore em área protegida',
  FAIXA_DOMINIO: 'Faixa de domínio',
  FAIXA_SEM_MALHA: 'Malhas de faixa de domínio',
  FAIXA_SEM_FERROVIA: 'Ferrovia não conferida',
  AREA_CONSERTADA: 'Área com desenho consertado',
};

function linhasDoAviso(a: Aviso, porque?: string): Filho[] {
  const pq = porque ?? PORQUE_AVISO[a.codigo];
  return [
    h('dt', {}, 'O que é'), h('dd', {}, a.texto),
    pq ? h('dt', {}, 'Por que importa') : null, pq ? h('dd', {}, pq) : null,
    h('dt', {}, 'O que fazer'), h('dd', {}, a.comoCorrigir),
  ];
}

export function blocoAviso(a: Aviso): HTMLElement {
  const titulo = a.nivel === 'vermelho' && !a.codigo.startsWith('ARVORE_') ? 'Pare e confira' : (TITULO_AVISO[a.codigo] ?? (a.nivel === 'vermelho' ? 'Pare e confira' : 'Confira'));
  return h('div', { class: `aviso ${a.nivel}`, role: a.nivel === 'vermelho' ? 'alert' : undefined },
    h('h2', {}, titulo, h('span', { class: 'cod' }, a.codigo)),
    h('dl', {}, ...linhasDoAviso(a)));
}

const nomeDoPoste = (p: Poste | null, ponta: Pt): string => (p?.numero ? `P-${p.numero}` : `o ponto ${coordTexto(ponta)}`);
const entreTexto = (iv: Intervencao): string =>
  iv.trechos.map((t) => `entre ${nomeDoPoste(t.de, t.pts[0])} e ${nomeDoPoste(t.ate, t.pts[t.pts.length - 1])}`).join(' e ');
const m2Texto = (m2: number): string => String(m2).replace('.', ',');

function linhaIntervencao(iv: Intervencao, aoMudarM2: (id: string, texto: string) => void): HTMLElement {
  const m = iv.metros;
  const o = iv.orgao;
  const entre = entreTexto(iv);
  return h('article', { class: o && !o.aConfirmar ? 'cartao' : 'cartao atencao' },
    h('h2', {}, iv.area.nome),
    o ? h('div', { class: 'tipo-area' }, `${o.categoria} (${o.esfera})`) : null,
    o
      ? h('div', { class: 'orgaos' },
        h('span', {}, 'Protocolar em: ', h('b', {}, o.licencia), ' · Anuência: ', h('b', {}, o.gestor)),
        o.aConfirmar ? h('span', { class: 'nota' }, `Quem licencia aqui ainda está a confirmar (${o.aConfirmar} a confirmar). Pergunte ao P&M antes de protocolar.`) : null)
      : h('p', { class: 'nota' }, 'Órgão não identificado; consultar o P&M.'),
    h('div', { class: 'nums' },
      h('div', {}, h('b', {}, `${metrosTexto(m.MT)} m`), h('span', {}, 'MT')),
      h('div', {}, h('b', {}, `${metrosTexto(m.BT)} m`), h('span', {}, 'BT')),
      h('div', {}, h('b', {}, `${metrosTexto(m.CONJ)} m`), h('span', {}, 'conjugada'))),
    h('div', { class: 'ha' }, 'Área de intervenção: ', h('b', {}, `${haTexto(iv.hectares)} ha`),
      ' ', h('span', { class: 'nota' }, '(metros × faixa de 6 m na MT e na conjugada e 3 m na BT)')),
    entre ? h('div', { class: 'entre' }, `Trechos ${entre}.`) : null,
    ...iv.postesSemRede.map(({ poste, m2 }) => h('div', { class: 'ha' },
      `Poste novo ${poste.numero ? `P-${poste.numero} ` : ''}sem rede nova na área: `,
      h('label', { class: 'larg' }, h('input', {
        type: 'text', inputmode: 'decimal', value: m2Texto(m2), 'aria-label': `m² do poste ${poste.numero ?? poste.id}`,
        onchange: (e) => aoMudarM2(poste.id, (e.target as HTMLInputElement).value),
      }), ' m²'))),
    h('p', { class: 'nota' }, 'Use o nome exatamente assim no memorial.'));
}

// um item da conferência (verde, amarelo ou vermelho), com o porquê e o como corrigir
export function itemConferencia(i: ItemConferencia): HTMLElement {
  return h('div', { class: `item ${i.nivel}` },
    h('span', { class: 'b' }),
    h('div', {},
      h('strong', {}, i.titulo),
      h('p', {}, i.porque),
      i.arquivos.length ? h('p', {}, ...i.arquivos.flatMap((a, k) => [k ? ', ' : '', h('code', {}, a)])) : null,
      i.nivel === 'verde' ? null : h('p', { class: 'como' }, `Como corrigir: ${i.comoCorrigir}`)));
}

export interface Painel { desenhar(): void }

/** O que o painel de um passo de fora (Parte 2) pode pedir ao painel de passos. */
export interface ContextoPasso {
  /** Fecha este passo e abre o seguinte. */
  seguir(): void;
  desenhar(): void;
}

/**
 * Passos que vêm depois do passo 5, no lugar do 6 (baixar) e do 7 (conferir) da Parte 1.
 * O painel continua dono da lista: abre só o passo atual, guarda o que a pessoa abriu à mão e o foco.
 */
export interface ExtensaoPainel {
  passos: { id: string; titulo: string }[];
  /** Texto do botão do passo 5 que leva ao primeiro passo de fora. */
  seguirDo5: string;
  corpo(id: string, r: Retrato, ctx: ContextoPasso): Filho[];
  legenda(id: string, r: Retrato): string;
  /** Passo que não depende do caso (o conferir um zip): nunca fica travado. */
  livre?(id: string): boolean;
  /** Feito sem depender da posição (o conferir, depois de uma conferência); null deixa o painel decidir. */
  feito?(id: string, r: Retrato): boolean | null;
  /** Avisa, depois de cada desenho, quais passos estão abertos (o mapa mostra as folhas da planta só com o 6b aberto). */
  aoDesenhar?(abertos: string[]): void;
}

export interface OpcoesPainel {
  /** Entrega um arquivo ao usuário; nos testes é trocada por um espião. */
  salvar?: (nome: string, conteudo: Uint8Array | string, tipo: string) => void;
  /** Os passos da Parte 2 (painel-kit.ts). Sem ela, o painel é o da Parte 1, com os passos 1 a 7. */
  extensao?: ExtensaoPainel;
  /** Quem avisa que é hora de redesenhar; por padrão, o estado da Parte 1. */
  ouvir?: (f: () => void) => void;
}

export function salvarNoNavegador(nome: string, conteudo: Uint8Array | string, tipo: string): void {
  const url = URL.createObjectURL(new Blob([conteudo as BlobPart], { type: tipo }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function criarPainel(raiz: HTMLElement, estado: Estado, opcoes: OpcoesPainel = {}): Painel {
  const salvar = opcoes.salvar ?? salvarNoNavegador;
  const ext = opcoes.extensao;
  // a lista de passos por id ('1' a '7' na Parte 1; com a Parte 2, '1' a '5' e depois os dela)
  const LISTA: { id: string; titulo: string }[] = ext
    ? [...PASSOS.filter((p) => p.n <= 5).map((p) => ({ id: String(p.n), titulo: p.titulo })), ...ext.passos]
    : PASSOS.map((p) => ({ id: String(p.n), titulo: p.titulo }));
  const pos = (id: string): number => LISTA.findIndex((p) => p.id === id);
  const daExtensao = (id: string): boolean => !!ext && pos(id) > pos('5');
  const seguinte = (id: string): string => LISTA[pos(id) + 1]?.id ?? id;
  let os = '';
  let atualAnterior = '';
  let avanco = ''; // '4' em diante: a pessoa já seguiu do passo 3 para as árvores, o caso, o download...
  const larguras = new Map<number, string>(); // o que está escrito no campo de largura de cada APP
  let erroM2: string | null = null;
  let ultimaBase: Retrato['base'] = null;
  let ultimoProjeto: Retrato['projeto'] = null;
  let erroBaixar: string | null = null;
  let copia: 'nao' | 'copiado' | 'falhou' = 'nao';
  let conferencia: { arquivo: string; itens: ItemConferencia[] } | null = null;
  let erroConferir: string | null = null;
  let zipLido: { bytes: Uint8Array; nome: string } | null = null;
  let dxfConferir: Uint8Array | null = null;
  const abertura = new Map<string, boolean>(); // o que a pessoa abriu ou fechou à mão
  let projetoLido: { bytes: Uint8Array; nome: string } | null = null;
  const cartoesArvore = new Map<string, { chave: string; el: HTMLElement }>(); // cartão pronto, reaproveitado enquanto nada nele mudou
  const miniaturas = new Map<string, string>(); // id da árvore -> endereço local da miniatura (nada sai do navegador)

  const soltarMiniatura = (id: string) => {
    const url = miniaturas.get(id);
    if (url) { try { URL.revokeObjectURL(url); } catch { /* sem miniatura */ } }
    miniaturas.delete(id);
  };
  const lerFotos = (fs: File[]) => {
    void Promise.all(fs.map(async (f) => ({ nome: f.name, bytes: await lerBytes(f) }))).then((fotos) => {
      const ids = estado.adicionarFotos(fotos);
      ids.forEach((id, i) => {
        try { miniaturas.set(id, URL.createObjectURL(fs[i])); } catch { /* sem miniatura: a lista mostra o nome */ }
      });
      desenhar();
    });
  };

  const lerProjeto = (f: File) => {
    void lerBytes(f).then((bytes) => {
      projetoLido = { bytes, nome: f.name };
      return estado.carregarProjeto(bytes, f.name, os);
    });
  };

  function passoAtual(r: Retrato): string {
    if (!r.base) return '1';
    if (!r.rede) return '2';
    if (!r.caso) return '3';
    return avanco && pos(avanco) >= pos('4') ? avanco : '3';
  }

  function resumoDoPasso(n: number, r: Retrato): string | null {
    if (n === 1 && r.base) {
      const quantas = `${milhar(r.base.areas.length)} áreas`;
      return r.base.revisao === '?' ? `Revisão não identificada · ${quantas}` : `Rev. ${r.base.revisao} · ${r.base.data} · ${quantas}`;
    }
    if (n === 2 && r.projeto) return `OS ${r.projeto.os} · ${r.projeto.nome}`;
    if (n === 3 && r.rede) {
      const novos = r.rede.vaos.filter(contaNaRede).length;
      return `${novos} de ${r.rede.vaos.length} vãos são rede nova`;
    }
    if (n === 4 && r.caso) {
      const podas = r.arvores.filter((a) => a.intervencao === 'poda').length;
      const sup = r.arvores.filter((a) => a.intervencao === 'supressao').length;
      const lim = r.limpeza.length;
      if (r.arvores.length === 0 && lim === 0) return 'nenhuma árvore';
      return [`${r.arvores.length} ${r.arvores.length === 1 ? 'árvore' : 'árvores'}`, `${podas} poda${podas === 1 ? '' : 's'}`, `${sup} ${sup === 1 ? 'supressão' : 'supressões'}`, lim ? `${lim} limpeza${lim === 1 ? '' : 's'} de faixa` : ''].filter(Boolean).join(' · ');
    }
    if (n === 5 && r.caso) return `${r.caso.intervencoes.length} áreas cruzadas · ${r.caso.avisos.length + r.avisosFaixa.length} avisos`;
    if (n === 6 && r.caso) {
      if (r.caso.avisos.some((a) => a.nivel === 'vermelho')) return 'resolva os avisos vermelhos antes';
      return r.appsPendentes > 0 ? 'responda as APPs antes' : 'KML e SHP prontos';
    }
    if (n === 7 && conferencia) {
      const v = conferencia.itens.filter((i) => i.nivel === 'vermelho').length;
      const a = conferencia.itens.filter((i) => i.nivel === 'amarelo').length;
      return `${v} vermelhos · ${a} amarelos`;
    }
    return null;
  }

  // malhas de rodovia e ferrovia: opcionais, mas sem elas o site só avisa que não conferiu a faixa de domínio
  function malhasDoPasso1(r: Retrato): Filho[] {
    const rotulos: [TipoMalha, string][] = [['DNIT', 'DNIT (rodovias federais)'], ['SOP', 'SOP (rodovias estaduais)'], ['FERROVIA', 'Ferrovia']];
    return [
      h('p', { class: 'ajuda' }, h('strong', {}, 'Malhas de faixa de domínio (opcional)')),
      r.erroMalha ? h('p', { class: 'erro', role: 'alert' }, r.erroMalha) : null,
      ...rotulos.map(([tipo, rotulo]) => {
        const lerMalhaArquivo = (f: File) => void lerBytes(f).then((b) => estado.carregarMalha(b, f.name, tipo));
        const m = r.malhas.find((x) => x.tipo === tipo);
        return m
          ? h('div', { class: 'arquivo' },
            h('div', {}, h('div', { class: 'nome' }, m.nome), h('div', { class: 'det' }, `${rotulo} · ${milhar(m.linhas.length)} linhas · lido e guardado neste computador`)),
            botaoTrocar('.kml,.kmz', lerMalhaArquivo, `Escolher outra malha ${rotulo}`))
          : zona(`Arraste aqui a malha ${rotulo}, ou clique para escolher.`, '.kml,.kmz', lerMalhaArquivo, `Escolher a malha ${rotulo}`);
      }),
      h('p', { class: 'ajuda' }, 'Com elas o site avisa quando a rede nova entra na faixa de domínio de uma rodovia ou ferrovia. Só na primeira vez; ficam guardadas aqui.'),
    ];
  }

  function passo1(r: Retrato): Filho[] {
    const base = r.base;
    const lerKmz = (f: File) => void lerBytes(f).then((b) => estado.carregarKmz(b, f.name));
    const avisoRevisao = base?.revisao === '?'
      ? h('p', { class: 'amarelo-txt' }, 'Revisão não identificada no nome do arquivo; confira se é a mais nova.')
      : null;
    return [
      r.erroPasso === 1 && r.erro ? h('p', { class: 'erro', role: 'alert' }, r.erro) : null,
      r.ocupado && r.trabalho ? h('p', { class: 'ajuda', role: 'status' }, r.trabalho) : null,
      base
        ? h('div', { class: 'arquivo' },
          h('div', {}, h('div', { class: 'nome' }, r.kmzNome ?? 'KMZ'),
            h('div', { class: 'det' }, base.revisao === '?' ? 'lido e guardado neste computador' : `Rev. ${base.revisao} · ${base.data} · lido e guardado neste computador`)),
          botaoTrocar('.kmz,.kml', lerKmz, 'Escolher outro KMZ de Áreas Protegidas'))
        : zona('Arraste aqui o KMZ de Áreas Protegidas, ou clique para escolher.', '.kmz,.kml', lerKmz, 'Escolher o KMZ de Áreas Protegidas'),
      avisoRevisao,
      ...malhasDoPasso1(r),
      h('p', { class: 'ajuda' }, 'É o mapa de todas as áreas protegidas do Ceará. ', h('strong', {}, 'Só precisa na primeira vez.'), ' Nada sai do seu computador.'),
    ];
  }

  function passo2(r: Retrato): Filho[] {
    const campo = h('input', {
      id: 'os', type: 'text', inputmode: 'numeric', maxlength: 10, value: os, autocomplete: 'off',
      oninput: (e) => {
        os = (e.target as HTMLInputElement).value.trim();
        (e.target as HTMLInputElement).classList.toggle('invalido', os !== '' && !osValida(os));
      },
      onchange: () => {
        // OS que faltava ou mudou: lê o projeto de novo com ela
        if (projetoLido && osValida(os) && os !== r.projeto?.os) void estado.carregarProjeto(projetoLido.bytes, projetoLido.nome, os);
      },
    });
    return [
      r.erroPasso === 2 && r.erro ? h('p', { class: 'erro', role: 'alert' }, r.erro) : null,
      r.ocupado && r.trabalho ? h('p', { class: 'ajuda', role: 'status' }, r.trabalho) : null,
      h('div', { class: 'campo' }, h('label', { for: 'os' }, 'OS'), campo),
      r.projeto
        ? h('div', { class: 'arquivo' },
          h('div', {}, h('div', { class: 'nome' }, r.projeto.nome), h('div', { class: 'det' }, r.projeto.detalhe)),
          botaoTrocar('.dxf,.dwg,.kml,.kmz', lerProjeto, 'Escolher outro projeto'))
        : zona('Arraste aqui o DXF do projeto (ou o KML da rede), ou clique para escolher.', '.dxf,.dwg,.kml,.kmz', lerProjeto, 'Escolher o projeto'),
      r.projeto && !r.bloqueio ? h('p', { class: 'ok' }, 'Desenho dentro do Ceará e em metros (UTM 24S).') : null,
      h('p', { class: 'ajuda' }, 'Se o desenho estiver fora do lugar, o site para aqui e avisa, para o kit não sair deslocado. Trocar a OS lê o projeto de novo e desfaz as marcações dos vãos.'),
    ];
  }

  function avisoDeBloqueio(r: Retrato): Filho {
    const b = r.bloqueio;
    if (b) {
      return h('div', { class: 'bloco-bloqueio' },
        blocoAviso(b),
        b.codigo === 'ETIQUETA_LONGE' ? caixaEtiqueta(false) : null);
    }
    if (r.liberado) {
      return h('div', { class: 'aviso amarelo' },
        h('h2', {}, 'Etiquetas liberadas por você', h('span', { class: 'cod' }, 'ETIQUETA_LONGE')),
        h('p', {}, 'As coordenadas escritas nas etiquetas não batem com o desenho, e você confirmou que o desenho está no lugar certo.'),
        caixaEtiqueta(true));
    }
    return null;
  }

  function caixaEtiqueta(marcada: boolean): HTMLElement {
    const c = h('input', { type: 'checkbox', checked: marcada, onchange: (e) => estado.liberarEtiqueta((e.target as HTMLInputElement).checked) });
    (c as HTMLInputElement).checked = marcada;
    return h('label', { class: 'confirma-solta' }, c, 'O desenho está no lugar certo');
  }

  function passo3(r: Retrato): Filho[] {
    const rede = r.rede!;
    const t = totaisDaRede(rede.vaos);
    const linhas = rede.vaos.map((v) => {
      const novo = v.situacao === 'novo';
      const classe = v.tipo === null ? (novo ? 'sem' : 'fora') : novo ? v.tipo.toLowerCase() : 'fora';
      const nome = nomeDoVao(v, rede.postes);
      const tipoTexto = v.tipo === null ? '?' : TIPO_TEXTO[v.tipo];
      const situacao = SITUACAO_TEXTO[v.situacao];
      // o nome acessível do botão começa pelo texto que a pessoa vê nele
      // a troca diz "Troca", igual ao tracejado do mapa (decisão do Italo, 02/12)
      const visivel = v.situacao === 'troca' ? 'Troca' : !novo ? 'Fora' : v.tipo === null ? 'Sem tipo' : tipoTexto;
      return h('tr', { class: `vao-linha${novo && v.tipo !== null ? '' : ' fora-da-conta'}${novo && v.tipo === null ? ' sem-tipo' : ''}` },
        h('td', {}, nome),
        h('td', {}, h('button', {
          type: 'button', class: 'ciclo', 'data-vao': v.id,
          'aria-label': `${visivel}: vão ${nome}, ${situacao}. Trocar a marca.`,
          onclick: () => estado.marcarVao(v.id),
        }, h('span', { class: `tipo ${classe}` }, visivel))),
        h('td', { class: 'sit' }, situacao),
        // com extensão na etiqueta do cabo vale ela; o desenho fica no título da célula
        h('td', v.vaoEtiqueta !== undefined ? { class: 'n', title: `Da etiqueta do cabo; o desenho mede ${metrosTexto(comprimento(v.pts))} m` } : { class: 'n' },
          metrosTexto(metrosDoVao(v))));
    });
    const doCaso = (r.caso?.avisos ?? []).filter((a) => AVISOS_DA_REDE.has(a.codigo));
    return [
      h('p', { class: 'ajuda' }, 'O site já separou a rede pelo desenho. ', h('strong', {}, 'Só a rede nova entra na conta.'),
        ' Rede existente, realocada e retirada ficam de fora. Clique no vão (no mapa ou na coluna Tipo) para trocar: MT, BT, conjugada, fora.'),
      h('div', { class: 'tabela-rolagem' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Vão'), h('th', {}, 'Tipo'), h('th', {}, 'Situação'), h('th', { class: 'n' }, 'm'))),
        h('tbody', {}, ...linhas))),
      h('table', {}, h('tfoot', {},
        h('tr', {}, h('td', { colspan: 4 }, `Rede nova (${rede.vaos.length} vãos no total)`)),
        h('tr', {}, h('td', { colspan: 4, class: 'sub' },
          `MT ${metrosTexto(t.MT)} m · BT ${metrosTexto(t.BT)} m · conjugada ${metrosTexto(t.CONJ)} m`)))),
      t.semTipo && !doCaso.some((a) => a.codigo === 'VAO_SEM_TIPO') ? h('p', { class: 'amarelo-txt' }, `${t.semTipo} ${t.semTipo === 1 ? 'vão novo está' : 'vãos novos estão'} sem tipo (tracejado amarelo no mapa) e ficam fora da conta. Clique para escolher MT, BT ou conjugada.`) : null,
      h('div', { class: 'legenda', role: 'group', 'aria-label': 'Cores no mapa' },
        h('span', {}, h('i', { class: 'c-mt' }), 'MT (média tensão)'),
        h('span', {}, h('i', { class: 'c-bt' }), 'BT (baixa tensão)'),
        h('span', {}, h('i', { class: 'c-conj' }), 'Conjugada'),
        h('span', {}, h('i', { class: 'c-ex' }), 'Existente ou fora da conta')),
      r.camadas.length ? h('div', { class: 'camadas-extra' },
        h('p', { class: 'ajuda' }, h('strong', {}, 'Camadas do DXF que não parecem rede.'), ' Se alguma for rede, inclua com o tipo certo.'),
        ...r.camadas.map((c) => h('div', { class: 'linha' }, h('code', {}, c),
          h('button', { type: 'button', class: 'botao mini', 'aria-label': `Incluir a camada ${c} como MT`, onclick: () => estado.incluirCamada(c, 'MT') }, 'MT'),
          h('button', { type: 'button', class: 'botao mini', 'aria-label': `Incluir a camada ${c} como BT`, onclick: () => estado.incluirCamada(c, 'BT') }, 'BT')))) : null,
      avisoDeBloqueio(r),
      ...doCaso.map(blocoAviso),
      h('button', {
        type: 'button', class: 'botao forte', disabled: !r.caso,
        onclick: () => { avanco = '4'; desenhar(); },
      }, 'Rede confirmada, seguir'),
    ];
  }

  // Digitar a espécie ou trocar a intervenção não refaz o cartão: o campo que a pessoa está usando continua o mesmo
  // elemento (o foco e o Tab seguem). Só ponto, origem, aviso da foto, miniatura e modo de clique refazem.
  function cartaoArvore(a: Arvore, r: Retrato): HTMLElement {
    const info = r.infoFotos[a.id];
    const url = miniaturas.get(a.id);
    const esperando = r.modoMapa?.t === 'arvore' && r.modoMapa.id === a.id;
    const chave = JSON.stringify([a.foto, a.ponto, info, esperando, url ?? null]);
    const guardado = cartoesArvore.get(a.id);
    if (guardado && guardado.chave === chave) {
      // o estado pode ter mudado por outro caminho: o que está escrito acompanha, menos no campo em uso
      const campo = guardado.el.querySelector<HTMLInputElement>('input[type="text"]');
      if (campo && campo !== document.activeElement) campo.value = a.especie;
      const sel = guardado.el.querySelector<HTMLSelectElement>('select');
      if (sel && sel !== document.activeElement) sel.value = a.intervencao;
      return guardado.el;
    }
    const especie = h('input', {
      type: 'text', value: a.especie, 'data-foco': `${a.id}:especie`, placeholder: 'Espécie (digite)', 'aria-label': `Espécie da árvore da foto ${a.foto}`,
      onchange: (e) => estado.mudarArvore(a.id, { especie: (e.target as HTMLInputElement).value }),
    });
    const intervencao = h('select', {
      'data-foco': `${a.id}:intervencao`, 'aria-label': `Intervenção da árvore da foto ${a.foto}`,
      onchange: (e) => estado.mudarArvore(a.id, { intervencao: (e.target as HTMLSelectElement).value as Arvore['intervencao'] }),
    }, h('option', { value: 'poda' }, 'Poda simples'), h('option', { value: 'supressao' }, 'Supressão'));
    (intervencao as HTMLSelectElement).value = a.intervencao;
    const linha = a.ponto
      ? `${info?.origem === 'gps' ? 'GPS da foto' : 'Marcada no mapa'} · ${milhar(Math.round(a.ponto[1]))} N · ${milhar(Math.round(a.ponto[0]))} E`
      : 'Sem posição: clique no mapa onde ela está.';
    const el = h('div', { class: 'arvore', 'data-arvore': a.id },
      url ? h('div', { class: 'foto' }, h('img', { src: url, alt: `Foto ${a.foto}` })) : h('div', { class: a.ponto ? 'foto' : 'foto sem' }, a.ponto ? '' : 'sem GPS'),
      h('div', {},
        h('div', { class: 't' }, especie),
        h('div', { class: a.ponto ? 'l' : 'l verm' }, `${a.foto} · ${linha}`),
        info?.aviso ? h('p', { class: 'nota am' }, info.aviso) : null,
        h('div', { class: 'campos' },
          intervencao,
          h('button', {
            type: 'button', class: 'botao mini', 'data-foco': `${a.id}:colocar`, 'aria-pressed': esperando ? 'true' : 'false',
            onclick: () => estado.colocarArvore(a.id),
          }, esperando ? 'Cancelar o clique' : a.ponto ? 'Mover no mapa' : 'Clicar no mapa'),
          h('button', {
            type: 'button', class: 'botao mini', 'aria-label': `Tirar a árvore da foto ${a.foto}`,
            onclick: () => { soltarMiniatura(a.id); estado.removerArvore(a.id); },
          }, 'Tirar'))));
    cartoesArvore.set(a.id, { chave, el });
    return el;
  }

  function passo4(r: Retrato): Filho[] {
    const modo = r.modoMapa;
    for (const id of [...cartoesArvore.keys()]) if (!r.arvores.some((a) => a.id === id)) cartoesArvore.delete(id);
    return [
      r.erroArvores ? h('p', { class: 'erro', role: 'alert' }, r.erroArvores) : null,
      zonaFotos('Jogue aqui as fotos das árvores. Se a foto tiver GPS, o site lê o lugar sozinho.', lerFotos, 'Escolher as fotos das árvores'),
      h('p', { class: 'ajuda' }, 'As fotos ficam só neste computador: o site lê a posição e mostra uma miniatura, nada é enviado.'),
      modo?.t === 'arvore' ? h('p', { class: 'amarelo-txt', role: 'status' }, 'Clique no mapa onde a árvore está.') : null,
      modo?.t === 'limpeza'
        ? h('p', { class: 'amarelo-txt', role: 'status' }, `Desenhando a limpeza de faixa: ${modo.pts.length} ${modo.pts.length === 1 ? 'canto' : 'cantos'}. Clique os cantos no mapa e feche com duplo clique.`)
        : null,
      r.arvores.length ? h('div', { class: 'arvores-lista' }, ...r.arvores.map((a) => cartaoArvore(a, r))) : null,
      h('div', { class: 'avisos-modo' },
        modo?.t === 'limpeza'
          ? h('button', { type: 'button', class: 'botao mini forte', onclick: () => estado.fecharLimpeza() }, 'Fechar a área')
          : h('button', { type: 'button', class: 'botao mini', onclick: () => estado.comecarLimpeza() }, 'Desenhar limpeza de faixa'),
        modo ? h('button', { type: 'button', class: 'botao mini', onclick: () => estado.cancelarModo() }, 'Cancelar') : null),
      ...r.limpeza.map((l, i) => h('div', { class: 'arvore' },
        h('div', { class: 'foto sem' }, 'faixa'),
        h('div', {}, h('div', { class: 't' }, `Limpeza de faixa ${i + 1}`), h('div', { class: 'l' }, `${l.length} cantos`),
          h('div', { class: 'campos' }, h('button', { type: 'button', class: 'botao mini', onclick: () => estado.removerLimpeza(i) }, 'Tirar'))))),
      ...r.avisosArvores.map(blocoAviso),
      h('p', { class: 'ajuda' }, 'Poda drástica não existe: vira supressão. Com mais de 20 árvores, desenhe a área de limpeza de faixa.'),
      h('button', { type: 'button', class: 'botao forte', onclick: () => { estado.cancelarModo(); avanco = '5'; desenhar(); } }, 'Seguir para o caso'),
    ];
  }

  function cartaoApp(a: AppDoCaso, i: number): HTMLElement {
    const nome = a.proposta.agua.nome;
    if (a.resposta === 'confirmada') {
      return h('article', { class: 'cartao' },
        h('h2', {}, `APP confirmada: ${nome}`),
        h('p', { class: 'nota' }, `Largura de ${m2Texto(a.proposta.largura)} m. Entrou na conta (metros e hectares) e nas camadas do kit. Confira em campo.`),
        h('button', { type: 'button', class: 'botao mini', onclick: () => estado.reabrirApp(i) }, 'Desfazer'));
    }
    if (a.resposta === 'recusada') {
      return h('article', { class: 'cartao atencao' },
        h('h2', {}, `Sem APP: ${nome}`),
        h('p', { class: 'nota' }, 'Você disse que a margem não é APP. A margem não entra na conta nem no kit.'),
        h('button', { type: 'button', class: 'botao mini', onclick: () => estado.reabrirApp(i) }, 'Voltar atrás'));
    }
    const tipo = ehAgua(a.proposta.agua);
    const padrao = tipo ? LARGURA_APP[tipo] : null;
    const escrito = larguras.get(a.proposta.agua.id) ?? m2Texto(a.proposta.largura);
    const campo = h('input', {
      type: 'text', inputmode: 'decimal', value: escrito, 'aria-label': `Largura da APP de ${nome} em metros`,
      oninput: (e) => { larguras.set(a.proposta.agua.id, (e.target as HTMLInputElement).value); },
    });
    const largura = (): number => Number((campo.value || '').replace(',', '.'));
    return h('div', { class: 'aviso amarelo' },
      h('h2', {}, 'Possível APP', h('span', { class: 'cod' }, 'APP_POSSIVEL')),
      h('dl', {},
        h('dt', {}, 'O que é'), h('dd', {}, `Rede nova a menos de 100 m de ${nome}. APP é a margem protegida em volta da água.`),
        h('dt', {}, 'Por que importa'), h('dd', {}, a.proposta.porque),
        h('dt', {}, 'O que fazer'), h('dd', {}, `Veja a APP proposta (tracejado amarelo no mapa). Confirme a largura de ${m2Texto(a.proposta.largura)} m ou ajuste, e confira em campo.`)),
      padrao !== null ? h('p', { class: 'nota' }, `Largura padrão de ${padrao} m: a confirmar com o P&M.`) : null,
      a.erro ? h('p', { class: 'erro', role: 'alert' }, a.erro) : null,
      h('div', { class: 'acoes' },
        h('button', { type: 'button', class: 'botao mini forte', onclick: () => estado.confirmarApp(i, largura()) }, 'Confirmar APP'),
        h('label', { class: 'larg' }, 'Largura ', campo, ' m'),
        h('button', { type: 'button', class: 'botao mini', onclick: () => estado.refazerApp(i, largura()) }, 'Ver no mapa'),
        h('button', { type: 'button', class: 'botao mini', onclick: () => estado.recusarApp(i) }, 'Não é APP')));
  }

  async function copiarResumo(texto: string) {
    try {
      await navigator.clipboard.writeText(texto);
      copia = 'copiado';
    } catch {
      copia = 'falhou'; // sem permissão: o texto fica selecionado para Ctrl+C
    }
    desenhar();
  }

  function passo5(r: Retrato, caso: Caso): Filho[] {
    // o cartão de APP faz o papel do aviso APP_POSSIVEL da sua água (o aviso fala "de <nome da água>")
    const nomesComCartao = r.apps.map((a) => a.proposta.agua.nome);
    const cobertoPorCartao = (a: Aviso): boolean =>
      a.codigo === 'APP_POSSIVEL' && nomesComCartao.some((n) => a.texto.startsWith(`Rede nova a menos de 100 m de ${n}.`));
    const daArvore = r.avisosArvores.filter((a) => AVISOS_ARVORE_NO_CASO.has(a.codigo));
    // os avisos da rede (sem rede nova, vão sem tipo, poste a confirmar) aparecem aqui também: o caso não pode parecer limpo
    const outros = [...caso.avisos.filter((a) => !cobertoPorCartao(a)), ...daArvore, ...r.avisosEmArea, ...r.avisosFaixa];
    const linhaDasArvores = linhaArvores(r.arvores, r.limpeza);
    const texto = resumoTexto(caso, r.projeto?.os ?? '', [...(linhaDasArvores ? [linhaDasArvores] : []), ...[...daArvore, ...r.avisosEmArea, ...r.avisosFaixa].map((a) => `Aviso: ${a.texto}`)]);
    const paraConferir = outros.length + r.appsPendentes;
    return [
      h('div', { class: 'resumo-topo' },
        h('span', { class: 'pilula' }, `${caso.intervencoes.length} áreas cruzadas`),
        h('span', { class: paraConferir ? 'pilula am' : 'pilula' }, `${paraConferir} avisos para conferir`)),
      caso.municipio ? h('p', { class: 'ajuda' }, 'Município: ', h('strong', {}, caso.municipio)) : null,
      erroM2 ? h('p', { class: 'erro', role: 'alert' }, erroM2) : null,
      ...caso.intervencoes.map((iv) => linhaIntervencao(iv, (id, t) => {
        const n = Number(t.trim().replace(',', '.'));
        if (t.trim() === '' || !Number.isFinite(n) || n < 0) { erroM2 = ERRO_M2_TELA; desenhar(); return; }
        erroM2 = null;
        estado.mudarM2Poste(id, n);
      })),
      ...r.apps.map(cartaoApp),
      ...outros.map(blocoAviso),
      h('button', { type: 'button', class: 'botao', onclick: () => void copiarResumo(texto) }, 'Copiar resumo'),
      copia === 'copiado' ? h('p', { class: 'ok', role: 'status' }, 'Resumo copiado.') : null,
      copia === 'falhou' ? h('p', { class: 'amarelo-txt', role: 'status' }, 'Não consegui copiar sozinho. O texto abaixo está selecionado: use Ctrl+C.') : null,
      h('pre', { class: 'resumo-txt' }, texto),
      h('button', { type: 'button', class: 'botao forte', onclick: () => { avanco = seguinte('5'); desenhar(); } }, ext ? ext.seguirDo5 : 'Seguir para baixar'),
    ];
  }

  function baixar(fazer: () => void) {
    erroBaixar = null;
    try { fazer(); } catch (e) { erroBaixar = e instanceof Error ? e.message : String(e); }
    desenhar();
  }

  function passo6(r: Retrato): Filho[] {
    const vermelhoNoCaso = !!r.caso?.avisos.some((a) => a.nivel === 'vermelho');
    const travado = vermelhoNoCaso || r.appsPendentes > 0 || r.arvoresSemPonto > 0;
    return [
      vermelhoNoCaso ? h('p', { class: 'erro', role: 'alert' }, ERRO_AVISO_VERMELHO) : null,
      r.appsPendentes > 0 ? h('p', { class: 'amarelo-txt', role: 'status' }, ERRO_APP_PENDENTE) : null,
      r.arvoresSemPonto > 0 ? h('p', { class: 'erro', role: 'alert' }, ERRO_ARVORE_SEM_PONTO) : null,
      erroBaixar ? h('p', { class: 'erro', role: 'alert' }, erroBaixar) : null,
      h('button', {
        type: 'button', class: 'botao forte grande', disabled: travado,
        onclick: () => baixar(() => { const k = estado.baixarPacote(); salvar(k.nome, k.bytes, 'application/zip'); }),
      }, 'Baixar KML e SHP'),
      h('p', { class: 'ajuda' }, 'Um zip com duas pastas: ', h('code', {}, 'KML/'), ' e ', h('code', {}, 'SHAPEFILE/'),
        ', cada uma com as camadas separadas e a unificada, com o nome da OS.'),
      h('button', {
        type: 'button', class: 'botao', disabled: travado,
        onclick: () => baixar(() => { const g = estado.baixarGoogleEarth(); salvar(g.nome, g.texto, 'application/vnd.google-earth.kml+xml'); }),
      }, 'Abrir no Google Earth'),
      h('p', { class: 'ajuda' }, 'Baixa o KML para você ver a rede em cima da imagem de satélite. O site não mostra satélite.'),
    ];
  }

  function rodarConferencia() {
    if (!zipLido) return;
    erroConferir = null;
    try {
      conferencia = { arquivo: zipLido.nome, itens: estado.conferir(zipLido.bytes, dxfConferir ?? undefined) };
    } catch (e) {
      conferencia = null;
      erroConferir = e instanceof Error ? e.message : String(e);
    }
    desenhar();
  }

  function passo7(): Filho[] {
    const lerZip = (f: File) => void lerBytes(f).then((bytes) => { zipLido = { bytes, nome: f.name }; rodarConferencia(); });
    const lerDxf = (f: File) => void lerBytes(f).then((bytes) => { dxfConferir = bytes; rodarConferencia(); });
    const itens = conferencia?.itens ?? [];
    const v = itens.filter((i) => i.nivel === 'vermelho').length;
    const a = itens.filter((i) => i.nivel === 'amarelo').length;
    const docs = itens.filter((i) => i.codigo === 'DOCUMENTOS');
    const semDocumentos = ['Falta: Memorial descritivo', 'Falta: ART', 'Falta: CVT'].every((t) => docs.some((d) => d.titulo === t));
    return [
      erroConferir ? h('p', { class: 'erro', role: 'alert' }, erroConferir) : null,
      conferencia
        ? h('div', { class: 'arquivo' },
          h('div', {}, h('div', { class: 'nome' }, conferencia.arquivo),
            h('div', { class: 'det' }, `${v} vermelhos · ${a} amarelos · ${itens.length - v - a} verdes`)),
          botaoTrocar('.zip', lerZip, 'Escolher outro zip do kit'))
        : zona('Arraste aqui o zip do kit montado. Ele não sai do seu computador.', '.zip', lerZip, 'Escolher o zip do kit'),
      h('div', { class: 'arquivo' },
        h('div', {}, h('div', { class: 'nome' }, 'DXF do projeto (opcional)'),
          h('div', { class: 'det' }, dxfConferir ? 'lido: os metros do zip são comparados com o desenho' : 'se você soltar o DXF, o site compara os metros')),
        botaoTrocar('.dxf', lerDxf, 'Escolher o DXF do projeto')),
      semDocumentos ? h('p', { class: 'amarelo-txt', role: 'status' }, 'Este zip só tem a parte espacial (KML e SHP). Junte memorial, ART, CVT, planta e projeto antes de mandar ao órgão.') : null,
      ...itens.map(itemConferencia),
    ];
  }

  function corpoDoPasso(n: number, r: Retrato): Filho[] {
    if (n === 1) return passo1(r);
    if (n === 2) return passo2(r);
    if (n === 3 && r.rede) return passo3(r);
    if (n === 4 && r.caso) return passo4(r);
    if (n === 5 && r.caso) return passo5(r, r.caso);
    if (n === 6 && r.caso) return passo6(r);
    if (n === 7) return passo7();
    return [];
  }

  function legendaDoPasso(n: number, r: Retrato): string {
    const feito = resumoDoPasso(n, r);
    if (n === 4) return !r.caso ? 'depois da rede' : (feito ?? 'se houver');
    if (n === 2 && !r.base) return 'abra o KMZ primeiro';
    if (n === 3 && !r.rede) return 'depois do projeto';
    if (n === 5) return r.bloqueio ? 'resolva o aviso vermelho do passo 3' : !r.caso ? 'depois da rede' : (feito ?? '');
    if (n === 6) return !r.caso ? 'depois do caso' : (feito ?? '');
    if (n === 7) return feito ?? 'antes de mandar ao órgão';
    return feito ?? (n === 3 ? 'quais vãos são rede nova' : '');
  }

  // o passo da Parte 1 pelo número; os da extensão, pelo painel dela
  function travado(id: string, r: Retrato): boolean {
    if (daExtensao(id)) return ext!.livre?.(id) ? false : !r.caso;
    const n = Number(id);
    return n === 4 || n === 5 || n === 6 ? !r.caso : n === 3 ? !r.rede : n === 2 ? !r.base : false;
  }
  function jaFeito(id: string, r: Retrato, atual: string): boolean {
    const depois = pos(atual) > pos(id);
    if (daExtensao(id)) return ext!.feito?.(id, r) ?? depois;
    const n = Number(id);
    return (n === 1 && !!r.base) || (n === 2 && !!r.rede) || (n >= 3 && n <= 5 && depois) || (n === 7 && !!conferencia);
  }

  function desenhar() {
    const r = estado.ler();
    const atual = passoAtual(r);
    if (pos(atual) < pos('3')) avanco = '';
    // outro KMZ ou outro projeto: o que estava escrito nos campos de largura é de outra obra
    if (r.base !== ultimaBase || r.projeto !== ultimoProjeto) { larguras.clear(); ultimaBase = r.base; ultimoProjeto = r.projeto; }
    if (atual !== atualAnterior) { abertura.clear(); atualAnterior = atual; }

    // foco e rolagem sobrevivem ao redesenho (a tabela muda a cada clique; os campos do 5b, a cada letra)
    const ativo = document.activeElement as HTMLElement | null;
    const vaoFocado = ativo?.dataset?.vao ?? null;
    const focoFocado = ativo?.dataset?.foco ?? null;
    let selecao: [number, number] | null = null;
    if (ativo instanceof HTMLInputElement || ativo instanceof HTMLTextAreaElement) {
      try { selecao = ativo.selectionStart === null || ativo.selectionEnd === null ? null : [ativo.selectionStart, ativo.selectionEnd]; } catch { /* campo sem seleção (data) */ }
    }
    const rolagem = raiz.querySelector('.tabela-rolagem')?.scrollTop ?? 0;
    const rolagemPainel = raiz.scrollTop;

    const abertos: string[] = [];
    const lista = LISTA.map(({ id, titulo }) => {
      const daExt = daExtensao(id);
      const corpo = daExt ? ext!.corpo(id, r, { seguir: () => { avanco = seguinte(id); desenhar(); }, desenhar }) : corpoDoPasso(Number(id), r);
      const bloqueado = travado(id, r);
      const feito = jaFeito(id, r, atual);
      const aberto = !bloqueado && (abertura.get(id) ?? id === atual);
      if (aberto) abertos.push(id);
      const classe = ['passo', feito ? 'feito' : '', id === atual ? 'atual' : '', bloqueado ? 'bloqueado' : ''].filter(Boolean).join(' ');
      const sumario = h('summary', {
        'aria-disabled': bloqueado ? 'true' : undefined,
        'data-foco': `passo:${id}`,
        onclick: (e) => {
          e.preventDefault();
          if (bloqueado) return;
          abertura.set(id, !aberto);
          desenhar();
        },
      }, h('span', { class: 'num' }, id), h('span', {}, titulo, h('small', {}, daExt ? ext!.legenda(id, r) : legendaDoPasso(Number(id), r))));
      const d = h('details', { class: classe, 'data-passo': id }, sumario, aberto ? h('div', { class: 'corpo' }, ...corpo) : null);
      if (aberto) d.setAttribute('open', '');
      return d;
    });
    raiz.replaceChildren(...lista);
    ext?.aoDesenhar?.(abertos);
    raiz.scrollTop = rolagemPainel;
    const tab = raiz.querySelector('.tabela-rolagem');
    if (tab) tab.scrollTop = rolagem;
    if (vaoFocado) raiz.querySelector<HTMLElement>(`[data-vao="${CSS.escape(vaoFocado)}"]`)?.focus();
    if (focoFocado) {
      const alvo = raiz.querySelector<HTMLElement>(`[data-foco="${CSS.escape(focoFocado)}"]`);
      if (alvo && alvo !== document.activeElement) {
        alvo.focus({ preventScroll: true });
        // o cursor do campo volta para onde estava (digitar uma letra redesenha o painel)
        if (selecao && (alvo instanceof HTMLInputElement || alvo instanceof HTMLTextAreaElement)) {
          try { alvo.setSelectionRange(selecao[0], selecao[1]); } catch { /* campo sem seleção */ }
        }
      }
    }
    if (copia === 'falhou') {
      // sem área de transferência: deixa o resumo selecionado para Ctrl+C
      const pre = raiz.querySelector('.resumo-txt');
      if (pre) {
        const faixa = document.createRange();
        faixa.selectNodeContents(pre);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(faixa);
      }
      copia = 'nao'; // o aviso vale só para este desenho
    }
  }

  (opcoes.ouvir ?? ((f: () => void) => { estado.aoMudar(f); }))(desenhar);
  desenhar();
  return { desenhar };
}

export interface BarraStatus { cursor(p: Pt | null): void; /** Aviso curto na barra (ou null para tirar). */ aviso(texto: string | null): void }

export function criarStatus(raiz: HTMLElement, estado: Estado): BarraStatus {
  // o cursor muda a cada movimento do mouse: só o texto dele é trocado, o resto não é redesenhado
  const posicao = h('span', {});
  let aviso: string | null = null;
  const escreve = (p: Pt | null) => {
    posicao.textContent = p ? `E ${milhar(Math.round(p[0]))} · N ${milhar(Math.round(p[1]))}` : 'E · · N ·';
  };
  function desenhar() {
    const r = estado.ler();
    const t = r.rede ? totaisDaRede(r.rede.vaos) : null;
    raiz.replaceChildren(...[
      posicao,
      h('span', {}, 'UTM 24S · SIRGAS 2000'),
      aviso ? h('span', { class: 'aviso-barra', role: 'status' }, aviso) : null,
      t ? h('span', {}, 'Rede nova: ', h('b', {}, `MT ${metrosTexto(t.MT)} m`), ' · ', h('b', {}, `BT ${metrosTexto(t.BT)} m`), ' · ', h('b', {}, `Conj. ${metrosTexto(t.CONJ)} m`)) : null,
      r.trabalho
        ? h('span', { class: 'dir ocupado', role: 'status' }, r.trabalho)
        : h('span', { class: 'dir' }, 'Nada sai do seu computador')].filter((x): x is HTMLElement => !!x));
  }
  escreve(null);
  estado.aoMudar(desenhar);
  desenhar();
  return { cursor: escreve, aviso: (t) => { aviso = t; desenhar(); } };
}
