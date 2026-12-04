// Tela simples do processo da SOP (faixa de domínio estadual), no visual de hoje (P3). Aparece só quando a rede nova
// entra na faixa de uma rodovia da malha SOP. Segue o jeito de painel-planta.ts: a lógica fica no núcleo
// (sop.ts, requerimento.ts, sop-planilhas.ts, sop-kml.ts, zip-sop.ts); aqui só o desenho e o que é da tela.
// A obra que também é ambiental continua com o zip ambiental no passo de hoje: são dois zips do mesmo caso (P4).
import {
  avisoCoordenadasDosRotulos, avisoMalhaSemKm, ESTADOS_POSTE, kmTexto, linhasDaPista, metrosDaOcupacao, ocupacoesSop, postesNaFaixa, rotulosDosPostes,
  type Correcao, type EdicaoPoste, type EstadoPoste, type OcupacaoSop, type RotuloPoste,
} from '../nucleo/sop.ts';
import { lerPlanilha, planilhaJaAssinada } from '../nucleo/planilha.ts';
import { TEXTOS_PLANILHA } from '../regras/planilha.ts';
import { nomeDoRequerimento, preencherRequerimento, type Projetista } from '../nucleo/requerimento.ts';
import { quadroDistribuicao, relacaoDosPostes } from '../nucleo/sop-planilhas.ts';
import { caboDaOcupacao, emailConsulta, kmlOcupacao, shpOcupacao } from '../nucleo/sop-kml.ts';
import { conferirSop, LIMITE_ZIP, montarZipSop, nomeDaPastaSop, reconhecerSop, type PapelSop, type SoltoSop } from '../nucleo/zip-sop.ts';
import { gravarShp } from '../nucleo/shp.ts';
import type { ArquivoZip } from '../nucleo/zip.ts';
import type { Malha } from '../nucleo/faixa.ts';
import type { DxfGeo } from '../nucleo/dxf.ts';
import type { Regional } from '../nucleo/obra.ts';
import type { Aviso, Pt, Rede, TipoRede } from '../nucleo/tipos.ts';
import { LARGURA_SOP, TEXTO_TIPO } from '../regras/sop.ts';
import { LARGURA_FAIXA } from '../regras/faixas.ts';
import type { Estado } from './estado.ts';
import type { ArquivoGuardado, GuardadosSop } from './guardados-sop.ts';
import { blocoAviso, botaoTrocar, h, itemConferencia, lerBytes, zonaVarios, type Filho } from './painel.ts';

export interface DepsPainelSop {
  estado: Pick<Estado, 'ler'>;
  guardados: GuardadosSop;
  /** Guarda no navegador (null apaga); rejeita se não gravou. */
  aoGuardar: <K extends keyof GuardadosSop>(k: K, v: GuardadosSop[K]) => Promise<void>;
  baixar: (nome: string, bytes: Uint8Array) => void;
  /** Município e regional dos dados da obra (Parte 2). */
  obra?: () => { municipio: string; regional: Regional | null; empresa?: string; uc?: Pt | null };
  /** Os modelos públicos da relação dos postes e do quadro (public/modelos). */
  lerModelos?: () => Promise<{ relacao: Uint8Array; quadro: Uint8Array }>;
  /** Planilha Rev.08 preenchida com a permissão da SOP e o validador (estado-kit). */
  planilhaRev08?: (modelo: ArquivoGuardado, validador: string | null, metros: Record<TipoRede, number>) => { nome: string; bytes: Uint8Array; avisos: Aviso[] };
  /** O DXF do projeto aberto (null: rede de KML ou nada aberto): a pista desenhada nele mede a ocupação (R12). */
  dxf?: () => DxfGeo | null;
  /** Data de hoje em AAAA-MM-DD (o teste passa uma fixa). */
  hoje?: () => string;
}

export interface PainelSop { el: HTMLElement; atualizar(): void }

const FONTES = ['malha', 'SOP por e-mail'] as const;
const PAPEL_TEXTO: Record<PapelSop, string> = {
  'art': 'ART (PDF)',
  'memorial-pdf': 'memorial (PDF)',
  'memorial-docx': 'memorial (Word)',
  'cad-geral-dwg': 'CAD geral (DWG)',
  'cad-geral-pdf': 'CAD geral (PDF)',
  'croqui-pdf': 'croqui de localização (PDF)',
  'ocupacao-dwg': 'croqui da ocupação (DWG)',
  'ocupacao-jpg': 'foto do croqui (JPG)',
  'detalhamento-dwg': 'detalhamento da travessia (DWG)',
  'detalhamento-pdf': 'detalhamento da travessia (PDF)',
  'sinalizacao-pdf': 'detalhamento de sinalização (PDF)',
  'planilha-pdf': 'planilha (PDF)',
};
// nomes do zip (Global Constraints): a ART e o croqui soltos entram com o nome padrão
const NOME_CROQUI = 'CROQUI DE LOCALIZAÇÃO_OCUPAÇÃO LINEAR AÉREA.pdf';
const SEM_REV08 = 'A Planilha Rev.08 não entrou no zip: guarde a Planilha Rev.08 modelo';
const AVISO_SEM_REV08: Aviso = { nivel: 'amarelo', codigo: 'SOP_SEM_PLANILHA', texto: SEM_REV08, comoCorrigir: 'Guarde a Planilha Rev.08 modelo acima e baixe o zip de novo.' };
const PROJETISTA_VAZIO: Projetista = { nome: '', telefone: '', email: '' };
// D3: item vermelho (da conferência ou da ocupação) desliga o botão do zip. Os códigos daqui ficam vermelhos na tela
// mas não travam o zip (o poste a menos de 3 m: o projetista decide). Para passar a travar, tire o código da lista.
const VERMELHO_NAO_TRAVA: ReadonlySet<string> = new Set(['SOP_POSTE_PERTO']);
// antes de montar, os gerados pequenos (relação, quadro, KML e shapefile) entram na soma dos editáveis por esta folga;
// o requerimento e a Rev.08 entram pelo tamanho do modelo guardado (saem do mesmo tamanho, mais ou menos)
const FOLGA_GERADOS = 256 * 1024;
const TEXTO_EDITAVEIS_GRANDE = 'Os arquivos editáveis passam de 15 MB sozinhos: reduza o DWG (limpe o desenho com PURGE e salve de novo) ou divida o envio com a SOP.';

const mensagem = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const enc = new TextEncoder();
const numeroBr = (n: number, casas = 2): string => n.toFixed(casas).replace('.', ',');
const lerNumero = (t: string): number => (t.trim() === '' ? NaN : Number(t.trim().replace(',', '.')));
const extensao = (nome: string): string => /\.([^./\\]+)$/.exec(nome)?.[1].toLowerCase() ?? '';

/** Hoje em AAAA-MM-DD, no fuso do computador. */
export function hojeIso(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** AAAA-MM-DD de um dia que existe. */
export function dataValida(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return false;
  const [a, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(a, mes - 1, dia));
  return d.getUTCFullYear() === a && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

/** O aviso FAIXA_DOMINIO que vem de uma malha da SOP (o órgão vai entre parênteses no "como corrigir"). */
export const temFaixaSop = (avisos: Aviso[]): boolean => avisos.some((a) => a.codigo === 'FAIXA_DOMINIO' && a.comoCorrigir.includes('(SOP)'));

async function lerModelosDoSite(): Promise<{ relacao: Uint8Array; quadro: Uint8Array }> {
  const um = async (nome: string): Promise<Uint8Array> => {
    const r = await fetch(`${import.meta.env.BASE_URL}modelos/${nome}`);
    if (!r.ok) throw new Error(nome);
    return new Uint8Array(await r.arrayBuffer());
  };
  try {
    const [relacao, quadro] = await Promise.all([um('sop-relacao-postes.xlsx'), um('sop-quadro.xlsx')]);
    return { relacao, quadro };
  } catch {
    throw new Error('Não consegui buscar os modelos da relação dos postes e do quadro no site. Confira a internet e tente de novo.');
  }
}

export function criarPainelSop(d: DepsPainelSop): PainelSop {
  const g: GuardadosSop = { ...d.guardados, validadores: { ...d.guardados.validadores } };
  const correcoes: Record<string, Correcao> = {};
  const plataformas: Record<string, string> = {}; // texto digitado, por rodovia
  const erroLargura: Record<string, string> = {};
  let soltos: SoltoSop[] = [];
  let data = (d.hoje ?? hojeIso)();
  let escolhida = 0; // ocupação do zip, quando a rede ocupa mais de uma rodovia
  let ocupado = false;
  let erro: string | null = null;
  let feito: string | null = null;
  let avisosZip: Aviso[] = [];
  let copiado: string | null = null;
  // sobe a cada troca de OS: o zip que estava sendo montado para a OS de antes é jogado fora
  let vez = 0;
  // ocupacoesSop faz buffers: só refaz quando a rede, a malha ou as correções mudam
  let osAnterior: string | null | undefined; // undefined = ainda não desenhou
  let memo: { rede: Rede; malha: Malha; cor: string; dxf: DxfGeo | null; ocs: OcupacaoSop[] } | null = null;

  const el = h('section', { class: 'sop', 'data-sop': '', 'aria-label': 'Processo da SOP' });

  const obra = () => d.obra?.() ?? { municipio: '', regional: null };
  // T13: o município do KMZ (o cinza do passo 5b) vale quando os dados da obra não têm outro
  const municipio = (): string => obra().municipio.trim() || d.estado.ler().caso?.municipio?.trim() || '';
  // rótulos dos postes no DXF (coordenada escrita): calculados uma vez por DXF e rede
  // e o amarelo dos rótulos com a coordenada escrita longe do poste desenhado (04/12)
  let memoRot: { dxf: DxfGeo | null; rede: Rede; rot: Map<string, RotuloPoste>; aviso: Aviso | null } | null = null;
  const lerRotulosDoDxf = (rede: Rede) => {
    const dxf = d.dxf?.() ?? null;
    if (!memoRot || memoRot.dxf !== dxf || memoRot.rede !== rede) {
      memoRot = { dxf, rede, rot: dxf ? rotulosDosPostes(dxf.textos, rede.postes) : new Map(), aviso: dxf ? avisoCoordenadasDosRotulos(dxf.textos, rede.postes) : null };
    }
    return memoRot;
  };
  const rotulos = (rede: Rede): Map<string, RotuloPoste> => lerRotulosDoDxf(rede).rot;
  const postesDe = (rede: Rede, o: OcupacaoSop) =>
    postesNaFaixa(rede, o, plataformaDe(o.rodovia), { rotulos: rotulos(rede), edicoes: correcoes[o.rodovia]?.postes });
  // T13 (tela 3): a Rev.08 guardada já assinada trava o botão antes do zip (calculado uma vez por arquivo guardado)
  let memoAss: { bytes: Uint8Array; assinada: boolean } | null = null;
  const rev08Assinada = (): boolean => {
    const a = g.planilhaRev08;
    if (!a) return false;
    if (memoAss?.bytes !== a.bytes) {
      let assinada = false;
      try { assinada = planilhaJaAssinada(lerPlanilha(a.bytes, a.nome)); } catch { /* planilha que não abre: o zip avisa */ }
      memoAss = { bytes: a.bytes, assinada };
    }
    return memoAss.assinada;
  };
  const plataformaDe = (rod: string): number | null => {
    const n = lerNumero(plataformas[rod] ?? '');
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  // a correção dos postes (nome e situação) não muda a ocupação: fica fora da chave do memo
  const chaveCorrecoes = (): string => JSON.stringify(correcoes, (k, v) => (k === 'postes' ? undefined : v));
  function ocupacoes(rede: Rede, malha: Malha): OcupacaoSop[] {
    const cor = chaveCorrecoes();
    const dxf = d.dxf?.() ?? null;
    if (!memo || memo.rede !== rede || memo.malha !== malha || memo.cor !== cor || memo.dxf !== dxf) {
      memo = { rede, malha, cor, dxf, ocs: ocupacoesSop(rede, malha, correcoes, dxf ? linhasDaPista(dxf) : null) };
    }
    return memo.ocs;
  }

  const guardar = <K extends keyof GuardadosSop>(k: K, v: GuardadosSop[K]): void => {
    g[k] = v;
    erro = null;
    d.aoGuardar(k, v).catch(() => { erro = 'Não consegui guardar neste navegador. O valor vale só até fechar a página.'; atualizar(); });
    atualizar();
  };
  const guardarArquivo = (k: 'art' | 'requerimento' | 'planilhaRev08') => (f: File) =>
    void lerBytes(f).then((bytes) => guardar(k, { nome: f.name, bytes }), () => { erro = `Não consegui ler o arquivo ${f.name}. Tente de novo.`; atualizar(); });

  const corrigir = (rod: string, f: (c: Correcao) => void): void => {
    const c = { ...(correcoes[rod] ?? {}) };
    f(c);
    if (c.postes && Object.keys(c.postes).length === 0) delete c.postes;
    if (c.largura === undefined && c.kmTabela === undefined && c.postes === undefined) delete correcoes[rod];
    else correcoes[rod] = c;
    atualizar();
  };

  function arquivoGuardado(k: 'art' | 'requerimento' | 'planilhaRev08', titulo: string, accept: string, rotulo: string, ajuda: string): HTMLElement {
    const a = g[k];
    return h('div', { class: 'arquivo' },
      h('div', {},
        h('div', { class: 'nome' }, titulo),
        h('div', { class: 'det' }, a ? a.nome : 'nada guardado'),
        h('p', { class: 'ajuda' }, ajuda)),
      h('div', { class: 'acoes' },
        botaoTrocar(accept, guardarArquivo(k), rotulo, a ? 'trocar' : 'escolher'),
        a ? h('button', { type: 'button', class: 'link', 'aria-label': `apagar ${titulo} guardado`, onclick: () => guardar(k, null) }, 'apagar') : null));
  }

  function cartao(o: OcupacaoSop, rede: Rede): HTMLElement {
    const rod = o.rodovia;
    const plat = plataformaDe(rod);
    const { postes, avisos } = postesDe(rede, o);
    const pelaMalha = !o.pista || avisos.some((a) => a.codigo === 'SOP_PISTA_PELA_MALHA');
    const km = kmTexto(o.kmIni) === kmTexto(o.kmFim) ? kmTexto(o.kmIni) : `${kmTexto(o.kmIni)} ao ${kmTexto(o.kmFim)}`;
    const cor = correcoes[rod];
    const p = g.projetista ?? PROJETISTA_VAZIO;
    let email: Filho;
    try {
      const e = emailConsulta(o, municipio(), p, obra().empresa ?? '');
      const texto = `Para: ${e.para}\nAssunto: ${e.assunto}\n\n${e.corpo}`;
      email = h('div', { class: 'email-sop' },
        h('p', {}, h('strong', {}, 'Para: '), e.para),
        h('p', {}, h('strong', {}, 'Assunto: '), e.assunto),
        h('textarea', { readonly: true, rows: 8, 'aria-label': `Texto do e-mail de consulta da ${rod}` }, e.corpo),
        h('div', { class: 'acoes-linha' },
          h('button', { type: 'button', class: 'botao mini', onclick: () => void copiar(rod, texto) }, 'copiar'),
          copiado === rod ? h('span', { class: 'ok', role: 'status' }, 'Copiado.') : null));
    } catch (e) {
      email = h('p', { class: 'erro', role: 'alert' }, mensagem(e));
    }
    return h('article', { class: 'cartao', 'data-rodovia': rod },
      h('h3', { class: 'sub' }, rod),
      h('dl', { class: 'dados-sop' },
        h('dt', {}, 'Lado'), h('dd', {}, o.lado),
        h('dt', {}, 'km'), h('dd', {}, km, cor?.kmTabela !== undefined ? h('span', { class: 'ajuda' }, ` (tabela: ${kmTexto(cor.kmTabela)})`) : null),
        h('dt', {}, 'Tipo'), h('dd', {}, TEXTO_TIPO[o.tipo], o.angulo !== null ? `, ângulo de ${Math.round(o.angulo)}°` : ''),
        h('dt', {}, 'Rede'), h('dd', {}, `${o.tensao}, ${numeroBr(o.metros)} m na faixa`,
          h('span', { class: 'ajuda' }, ` (só o que entra na faixa da SOP, ${numeroBr(o.largura).replace(/,00$/, '')} m de cada lado; o aviso da faixa no passo 5 conta até ${LARGURA_FAIXA.SOP} m do eixo e pode dar mais)`)),
        h('dt', {}, 'Área'), h('dd', {}, `${numeroBr(o.area)} m²`),
        h('dt', {}, 'Medida'), h('dd', { 'data-medida': '' }, o.medida === 'pista do CAD'
          ? 'pista do CAD (metros e distância ao bordo pela pista desenhada no DXF)'
          : 'malha SOP (metros pelo eixo da malha, distância ao bordo pela plataforma digitada)')),
      h('div', { class: 'campo' },
        h('label', {}, 'Largura da faixa (m, de cada lado)'),
        h('input', { type: 'text', inputmode: 'decimal', value: numeroBr(o.largura).replace(/,00$/, ''), 'aria-label': `Largura da faixa da ${rod}, em metros`, 'data-foco': `sop:largura:${rod}`,
          onchange: (ev) => {
            const n = lerNumero((ev.target as HTMLInputElement).value);
            if (!Number.isFinite(n) || n <= 0) { erroLargura[rod] = 'A largura da faixa precisa ser um número maior que zero, em metros.'; atualizar(); return; }
            delete erroLargura[rod];
            corrigir(rod, (c) => { c.largura = { valor: n, fonte: c.largura?.fonte ?? 'SOP por e-mail' }; });
          } })),
      h('div', { class: 'campo' },
        h('label', {}, 'Fonte da largura'),
        h('select', { 'aria-label': `Fonte da largura da ${rod}`, 'data-foco': `sop:fonte:${rod}`,
          onchange: (ev) => {
            const f = (ev.target as HTMLSelectElement).value;
            corrigir(rod, (c) => { if (f === 'malha') delete c.largura; else c.largura = { valor: o.largura, fonte: f }; });
          } }, ...FONTES.map((f) => h('option', { value: f, selected: o.fonteLargura === f }, f)))),
      erroLargura[rod] ? h('p', { class: 'erro', role: 'alert' }, erroLargura[rod]) : null,
      h('div', { class: 'campo' },
        h('label', {}, 'km da tabela antiga (opcional)'),
        h('input', { type: 'text', inputmode: 'decimal', value: cor?.kmTabela !== undefined ? kmTexto(cor.kmTabela) : '', 'aria-label': `km da tabela antiga da ${rod}`, 'data-foco': `sop:km:${rod}`,
          onchange: (ev) => {
            const n = lerNumero((ev.target as HTMLInputElement).value);
            corrigir(rod, (c) => { if (Number.isFinite(n) && n >= 0) c.kmTabela = n; else delete c.kmTabela; });
          } })),
      // com a pista do CAD a distância vai até o bordo desenhado: a plataforma digitada só entra para o poste que fica
      // além da pista desenhada (R12)
      !pelaMalha ? null : h('div', { class: 'campo' },
        h('label', {}, 'Largura da plataforma (m)'),
        h('input', { type: 'text', inputmode: 'decimal', value: plataformas[rod] ?? '', 'aria-label': `Largura da plataforma da ${rod}, em metros`, 'data-foco': `sop:plataforma:${rod}`,
          onchange: (ev) => { plataformas[rod] = (ev.target as HTMLInputElement).value; atualizar(); } })),
      plat === null && pelaMalha ? h('p', { class: 'amarelo-txt', role: 'status' }, 'Para a distância dos postes ao bordo da pista, informe a largura da plataforma (pista mais acostamentos), em metros.') : null,
      postes.length
        ? h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, 'Poste'), h('th', {}, 'Situação'), h('th', {}, 'Lado'), h('th', { class: 'n' }, 'Ao bordo'))),
          h('tbody', {}, ...postes.map((q) => h('tr', { 'data-poste': q.nome },
            h('td', {}, h('input', { type: 'text', class: 'nome-poste', value: q.nome, 'aria-label': `Nome do poste ${q.nome}`, 'data-foco': `sop:poste:${rod}:${q.poste.id}`,
              onchange: (ev) => editarPoste(rod, q.poste.id, { nome: (ev.target as HTMLInputElement).value.trim() || undefined }) })),
            h('td', {},
              h('select', { 'aria-label': `Situação do poste ${q.nome}`,
                onchange: (ev) => editarPoste(rod, q.poste.id, { estado: (ev.target as HTMLSelectElement).value as EstadoPoste }) },
              ...ESTADOS_POSTE.map((e) => h('option', { value: e, selected: q.estado === e }, e))),
              h('div', { class: 'ajuda sit-poste' }, q.situacao)),
            h('td', {}, q.lado),
            h('td', { class: q.distBordo !== null && q.distBordo < 3 ? 'n dist vermelho-txt' : 'n dist' }, q.distBordo === null ? '' : `${numeroBr(q.distBordo)} m`)))))
        : h('p', { class: 'ajuda' }, 'Nenhum poste nas pontas dos vãos da ocupação.'),
      ...[...o.avisos, ...avisos].map(blocoAviso),
      h('h3', { class: 'sub' }, 'E-mail de consulta prévia'),
      email);
  }

  // correção do nome ou da situação de um poste, guardada com as correções da OS (some ao trocar de OS)
  function editarPoste(rod: string, id: string, mudanca: EdicaoPoste): void {
    corrigir(rod, (c) => {
      const postes = { ...(c.postes ?? {}) };
      const e: EdicaoPoste = { ...(postes[id] ?? {}), ...mudanca };
      if (e.nome === undefined) delete e.nome;
      if (Object.keys(e).length === 0) delete postes[id]; else postes[id] = e;
      c.postes = postes;
    });
  }

  async function copiar(rod: string, texto: string): Promise<void> {
    try { await navigator.clipboard.writeText(texto); copiado = rod; } catch { copiado = null; erro = 'Não consegui copiar sozinho: selecione o texto do e-mail e use Ctrl+C.'; }
    atualizar();
  }

  function soltarArquivos(fs: File[]): void {
    void Promise.all(fs.map(async (f) => ({ nome: f.name, bytes: await lerBytes(f), papel: reconhecerSop(f.name) }))).then((novos) => {
      const nomes = new Set(novos.map((s) => s.nome));
      soltos = [...soltos.filter((s) => !nomes.has(s.nome)), ...novos];
      feito = null;
      atualizar();
    }, () => { erro = 'Não consegui ler os arquivos soltos. Tente de novo.'; atualizar(); });
  }

  function faltas(os: string | null, o: OcupacaoSop | null, semPostes: boolean): string[] {
    const f: string[] = [];
    if (!g.art && !soltos.some((s) => s.papel === 'art')) f.push('Falta a ART');
    if (!g.requerimento) f.push('Falta o requerimento modelo');
    if (!g.projetista?.nome.trim()) f.push('Falta o nome do projetista');
    if (!os) f.push('Falta a OS do projeto');
    if (!o) f.push('Falta a ocupação da rodovia');
    else if (semPostes) f.push('Falta poste nas pontas dos vãos da ocupação: a relação dos postes e o quadro de distribuição precisam do primeiro e do último poste');
    if (!dataValida(data)) f.push('Data inválida: escolha a data do processo');
    return f;
  }

  async function baixarZip(os: string, o: OcupacaoSop, rede: Rede): Promise<void> {
    if (ocupado) return;
    ocupado = true; erro = null; feito = null; avisosZip = [];
    const minha = vez;
    atualizar();
    try {
      const modelos = await (d.lerModelos ?? lerModelosDoSite)();
      if (minha !== vez) return; // trocou de OS enquanto buscava os modelos
      const { postes } = postesDe(rede, o);
      const req = preencherRequerimento(g.requerimento!.bytes, { data, o, municipio: municipio(), projetista: g.projetista ?? PROJETISTA_VAZIO });
      const vermelho = req.avisos.find((a) => a.nivel === 'vermelho');
      if (vermelho || req.bytes.length === 0) throw new Error(vermelho?.texto ?? 'O requerimento não foi gerado.');
      avisosZip.push(...req.avisos);
      const cabo = caboDaOcupacao(rede, o);
      const shp = gravarShp(shpOcupacao(os, o, postes, cabo));
      const base = `SHAPEFILE/${os}_REDE`;
      const gerados: ArquivoZip[] = [
        { caminho: nomeDoRequerimento(os), bytes: req.bytes },
        { caminho: `${os}_RELAÇÃO DOS POSTES.xlsx`, bytes: relacaoDosPostes(modelos.relacao, o, postes) },
        { caminho: `${os}_QUADRO DE DISTRIBUIÇÃO DE REDE.xlsx`, bytes: quadroDistribuicao(modelos.quadro, o, postes) },
        { caminho: `KML OS ${os}.kml`, bytes: enc.encode(kmlOcupacao(os, o, postes, { cabo, uc: obra().uc ?? null })) },
        { caminho: `${base}.shp`, bytes: shp.shp }, { caminho: `${base}.shx`, bytes: shp.shx }, { caminho: `${base}.dbf`, bytes: shp.dbf },
        { caminho: `${base}.prj`, bytes: enc.encode(shp.prj) }, { caminho: `${base}.cpg`, bytes: enc.encode(shp.cpg) },
      ];
      if (g.art) gerados.push({ caminho: `${os}_ART_CONTRATUAL.pdf`, bytes: g.art.bytes });
      if (g.planilhaRev08 && d.planilhaRev08) {
        const reg = obra().regional;
        const validador = reg ? (g.validadores[reg]?.trim() || null) : null;
        try {
          // T13 (c): a Rev.08 da SOP leva os metros da ocupação (dentro da faixa), não os da obra toda
          const pl = d.planilhaRev08(g.planilhaRev08, validador, metrosDaOcupacao(o));
          gerados.push({ caminho: pl.nome, bytes: pl.bytes });
          avisosZip.push(...pl.avisos);
        } catch (e) {
          avisosZip.push({ nivel: 'amarelo', codigo: 'SOP_SEM_PLANILHA', texto: `A Planilha Rev.08 não entrou no zip: ${mensagem(e)}`, comoCorrigir: 'Resolva o motivo acima e baixe o zip de novo.' });
        }
      } else if (!g.planilhaRev08) {
        avisosZip.push(AVISO_SEM_REV08);
      }
      // a ART e o croqui soltos entram com o nome padrão (a ART solta vence a guardada)
      const renomeados = soltos.map((s) => s.papel === 'art' ? { ...s, nome: `${os}_ART_CONTRATUAL.pdf` }
        : s.papel === 'croqui-pdf' ? { ...s, nome: NOME_CROQUI } : s);
      // a conta exata dos editáveis (a da conferência é estimada antes de gerar)
      const editaveis = [...gerados.map((a) => ({ nome: a.caminho, n: a.bytes.length })), ...renomeados.map((s) => ({ nome: s.nome, n: s.bytes.length }))]
        .filter((a) => extensao(a.nome) !== 'pdf').reduce((n, a) => n + a.n, 0);
      if (editaveis > LIMITE_ZIP) throw new Error(TEXTO_EDITAVEIS_GRANDE);
      const zips = montarZipSop({ os, data, gerados, soltos: renomeados });
      for (const z of zips) d.baixar(z.nome, z.bytes);
      feito = zips.length === 1 ? `Baixei ${zips[0].nome}.` : `Passou de 15 MB: baixei ${zips.map((z) => z.nome).join(' e ')}.`;
    } catch (e) {
      if (minha === vez) erro = mensagem(e);
    } finally {
      ocupado = false;
      if (minha !== vez) { avisosZip = []; feito = null; }
      atualizar();
    }
  }

  function guardadosEl(): Filho[] {
    const p = g.projetista ?? PROJETISTA_VAZIO;
    const reg = obra().regional;
    const campoProjetista = (k: keyof Projetista, rotulo: string, tipo = 'text') =>
      h('div', { class: 'campo' }, h('label', {}, rotulo),
        h('input', { type: tipo, value: p[k], 'aria-label': `${rotulo} do projetista`, 'data-foco': `sop:projetista:${k}`,
          onchange: (ev) => guardar('projetista', { ...(g.projetista ?? PROJETISTA_VAZIO), [k]: (ev.target as HTMLInputElement).value.trim() }) }));
    return [
      h('h3', { class: 'sub' }, 'Guardados neste navegador'),
      h('p', { class: 'ajuda' }, 'Ficam só neste computador: o site não envia para lugar nenhum.'),
      arquivoGuardado('art', 'ART', '.pdf', 'Escolher o PDF da ART', 'Entra no zip como <OS>_ART_CONTRATUAL.pdf. Uma ART solta abaixo vale mais que a guardada.'),
      arquivoGuardado('requerimento', 'Requerimento modelo', '.docx', 'Escolher o Word modelo do requerimento', 'Um requerimento da SOP já enviado (.docx): o site troca data, rodovia, km e projetista.'),
      arquivoGuardado('planilhaRev08', 'Planilha Rev.08 modelo', '.xlsm', 'Escolher a Planilha Rev.08 modelo', 'Sem ela o zip sai sem a planilha.'),
      campoProjetista('nome', 'Nome'), campoProjetista('telefone', 'Telefone'), campoProjetista('email', 'E-mail', 'email'),
      reg
        ? h('div', { class: 'campo' }, h('label', {}, `Validador (${reg})`),
          h('input', { type: 'text', value: g.validadores[reg] ?? '', 'aria-label': `Validador da regional ${reg}`, 'data-foco': 'sop:validador',
            onchange: (ev) => guardar('validadores', { ...g.validadores, [reg]: (ev.target as HTMLInputElement).value.trim() }) }))
        : h('p', { class: 'ajuda' }, 'Escolha a regional nos dados da obra para guardar o validador dela.'),
    ];
  }

  function corpo(): Filho[] {
    const r = d.estado.ler();
    const malha = r.malhas.find((m) => m.tipo === 'SOP') ?? null;
    const semKm = malha ? avisoMalhaSemKm(malha) : null;
    const ocs = r.rede && malha && !semKm ? ocupacoes(r.rede, malha) : [];
    if (escolhida >= ocs.length) escolhida = 0;
    const o = ocs[escolhida] ?? null;
    const os = r.projeto?.os ?? null;
    const daOcupacao = o && r.rede ? postesDe(r.rede, o) : null;
    const falta = faltas(os, o, daOcupacao !== null && daOcupacao.postes.length === 0);
    const soltosT = soltos.map((s) => ({ nome: s.nome, tamanho: s.bytes.length }));
    const papeis = [...soltos.flatMap((s) => (s.papel ? [s.papel] : [])), ...(g.art ? ['art' as const] : [])];
    // o _EDITAVEIS.zip leva os soltos que não são PDF e os gerados: requerimento, Rev.08, relação, quadro, KML e shapefile
    const editaveis = soltos.filter((s) => extensao(s.nome) !== 'pdf').reduce((n, s) => n + s.bytes.length, 0)
      + (g.requerimento?.bytes.length ?? 0) + (g.planilhaRev08?.bytes.length ?? 0) + FOLGA_GERADOS;
    const conferencia = o ? conferirSop(papeis, o, soltosT, editaveis) : [];
    const travam = [
      ...conferencia.filter((i) => i.nivel === 'vermelho' && !VERMELHO_NAO_TRAVA.has(i.codigo)).map((i) => i.titulo),
      ...(o ? [...o.avisos, ...(daOcupacao?.avisos ?? [])] : []).filter((a) => a.nivel === 'vermelho' && !VERMELHO_NAO_TRAVA.has(a.codigo)).map((a) => a.texto),
      ...(rev08Assinada() ? [TEXTOS_PLANILHA.jaAssinada.replace(/\.$/, '')] : []),
    ];
    return [
      h('p', { class: 'ajuda' }, 'A rede nova entra na faixa de domínio de rodovia estadual: o processo de permissão da SOP é outro zip, separado do zip ambiental.'),
      semKm ? blocoAviso(semKm) : null,
      o && r.rede && lerRotulosDoDxf(r.rede).aviso ? blocoAviso(lerRotulosDoDxf(r.rede).aviso!) : null,
      // o aviso da faixa (passo 5) olha até LARGURA_FAIXA.SOP (35 m) do eixo; a ocupação usa a largura da faixa da SOP
      // (20 m na pista simples, 30 m na dupla): entre as duas a rede passa perto, mas não entra na faixa
      !semKm && ocs.length === 0 ? h('p', { class: 'amarelo-txt', role: 'status' },
        `A rede passa perto da rodovia (até ${LARGURA_FAIXA.SOP} m do eixo), mas não entra na faixa de domínio da SOP pela malha (${LARGURA_SOP.simples} m de cada lado na pista simples, ${LARGURA_SOP.dupla} m na dupla): não há ocupação para pedir. Se a SOP informar outra largura para o trecho, confira a rede e a malha no mapa.`) : null,
      ocs.length && municipio() === '' ? h('p', { class: 'amarelo-txt', role: 'status' }, 'Falta o município nos dados da obra: o requerimento e o e-mail saem sem ele.') : null,
      ...(r.rede ? ocs.map((x) => cartao(x, r.rede!)) : []),
      ...guardadosEl(),
      h('h3', { class: 'sub' }, 'Arquivos do processo'),
      zonaVarios('Solte aqui os PDFs, DWGs e JPGs que você fez (memorial, CAD geral, croqui, detalhamento)', '.pdf,.dwg,.jpg,.jpeg,.docx', soltarArquivos, 'Escolher os arquivos do processo da SOP'),
      soltos.length
        ? h('ul', { class: 'soltos-sop' }, ...soltos.map((s) => h('li', {},
          h('code', {}, s.nome), ' ', h('span', { class: s.papel ? 'ajuda' : 'amarelo-txt' }, s.papel ? PAPEL_TEXTO[s.papel] : 'não reconhecido: vai no zip com este nome'), ' ',
          h('button', { type: 'button', class: 'link', 'aria-label': `tirar ${s.nome}`, onclick: () => { soltos = soltos.filter((x) => x !== s); atualizar(); } }, 'tirar'))))
        : null,
      ...conferencia.map(itemConferencia),
      ocs.length > 1
        ? h('div', { class: 'campo' }, h('label', {}, 'Rodovia do zip'),
          h('select', { 'aria-label': 'Rodovia do zip da SOP', onchange: (ev) => { escolhida = Number((ev.target as HTMLSelectElement).value); atualizar(); } },
            ...ocs.map((x, i) => h('option', { value: String(i), selected: i === escolhida }, x.rodovia))))
        : null,
      h('div', { class: 'campo' }, h('label', {}, 'Data do processo'),
        h('input', { type: 'text', value: data, placeholder: 'AAAA-MM-DD', 'aria-label': 'Data do processo', 'data-foco': 'sop:data',
          class: dataValida(data) ? undefined : 'invalido', onchange: (ev) => { data = (ev.target as HTMLInputElement).value.trim(); atualizar(); } })),
      falta.length ? h('p', { class: 'amarelo-txt', role: 'status' }, `${falta.join('. ')}.`) : null,
      !g.planilhaRev08 && !avisosZip.includes(AVISO_SEM_REV08) ? h('p', { class: 'amarelo-txt', role: 'status' }, `${SEM_REV08}.`) : null,
      ...avisosZip.map(blocoAviso),
      erro ? h('p', { class: 'erro', role: 'alert' }, erro) : null,
      feito ? h('p', { class: 'ok', role: 'status' }, feito) : null,
      h('div', { class: 'baixa' },
        h('span', { class: 'nome' }, 'Zip da SOP'),
        h('button', {
          type: 'button', class: 'botao forte grande', 'data-foco': 'sop:baixar', disabled: falta.length > 0 || travam.length > 0 || ocupado,
          'aria-busy': ocupado ? 'true' : undefined, onclick: () => { if (os && o && r.rede) void baixarZip(os, o, r.rede); },
        }, ocupado ? 'Montando o zip...' : 'Baixar zip da SOP'),
        os && dataValida(data) ? h('code', {}, `${nomeDaPastaSop(os, data)}.zip`) : null),
      travam.length ? h('p', { class: 'vermelho-txt', role: 'status', 'data-bloqueio': '' }, `O zip não sai enquanto houver item vermelho: ${travam.join('; ')}.`) : null,
    ];
  }

  function atualizar(): void {
    const r = d.estado.ler();
    // outra OS: o que a tela juntou para a OS de antes não vale para a nova
    const osAgora = r.projeto?.os ?? null;
    if (osAnterior !== undefined && osAgora !== osAnterior) {
      soltos = [];
      for (const k of Object.keys(correcoes)) delete correcoes[k];
      for (const k of Object.keys(plataformas)) delete plataformas[k];
      for (const k of Object.keys(erroLargura)) delete erroLargura[k];
      memoAss = null;
      avisosZip = []; feito = null; erro = null; copiado = null; escolhida = 0;
      vez++;
      data = (d.hoje ?? hojeIso)();
    }
    osAnterior = osAgora;
    const mostrar = temFaixaSop(r.avisosFaixa) && r.malhas.some((m) => m.tipo === 'SOP');
    el.hidden = !mostrar;
    if (!mostrar) { el.replaceChildren(); return; }
    // o campo em que a pessoa está digitando volta com o foco e com o que ainda não foi confirmado (mudança vinda de fora)
    const ativo = document.activeElement instanceof HTMLInputElement && el.contains(document.activeElement) ? document.activeElement : null;
    const foco = ativo?.dataset.foco ?? null;
    const digitado = ativo?.value ?? null;
    const rolagem = el.scrollTop;
    const det = h('div', { class: 'passo', 'data-passo': 'sop' },
      h('h2', { class: 'titulo-sop' }, h('span', { class: 'num' }, 'S'), h('span', {}, 'Faixa de domínio da SOP', h('small', {}, 'processo de permissão, outro zip'))),
      h('div', { class: 'corpo' }, ...corpo()));
    el.replaceChildren(det);
    el.scrollTop = rolagem;
    const alvo = foco ? el.querySelector<HTMLInputElement>(`input[data-foco="${CSS.escape(foco)}"]`) : null;
    if (alvo) { if (digitado !== null) alvo.value = digitado; alvo.focus({ preventScroll: true }); }
  }

  return { el, atualizar };
}
