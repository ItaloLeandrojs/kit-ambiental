import type { Aviso, Poste, Pt, Rede, TipoRede } from './tipos.ts';
import { metrosDoVao, redeNova } from './rede.ts';
import { semAcento } from './areas.ts';
import { TEXTOS_MEMORIAL } from '../regras/textos-memorial.ts';
import type { OrcamentoGom } from './gom.ts';

export interface Imagem { bytes: Uint8Array; tipo: 'png' | 'jpeg'; largura: number; altura: number } // px
export interface Empresa { nome: string; cnpj: string; endereco: string; municipio: string; telefone: string; email: string; logo: Imagem | null }
export interface Responsavel { nome: string; registro: string; rnp: string; email: string; assinatura: Imagem | null } // assinatura: só PNG
export type TipoAtendimento = 'ligacao-b' | 'ligacao-a' | 'extensao' | 'melhoria' | 'outro';
export type Regional = 'FORTALEZA' | 'METROPOLITANA' | 'LESTE' | 'NORTE' | 'SUL' | 'CENTRO-SUL' | 'ATLÂNTICO';
export type Resposta = 'SIM' | 'NÃO' | 'NÃO SE APLICA' | null;
export type Predominancia = 'arbustiva' | 'arborea' | 'mista-arbustiva' | 'mista-arborea';
export type TipoAgua = 'rio' | 'lagoa' | 'reservatorio';
export interface PosteTipo { altura: number; daN: number; quantidade: number }
export interface DadosObra {
  interessado: { nome: string; endereco: string; bairro: string; cep: string };
  obra: { endereco: string; municipio: string; sed: string; alimentador: string; csi: string; dataSob: string; zona: 'RURAL' | 'URBANA' | null }; // dataSob: aaaa-mm-dd
  finalidade: { tipo: TipoAtendimento | null; fases: 'mono' | 'tri' | null; texto: string }; // texto vazio = usar finalidadePadrao
  rede: { caboMT: string; caboBT: string; postes: PosteTipo[] };
  retirada: { nenhuma: boolean; metros: Partial<Record<TipoRede, number>>; postes: number };
  planilha: { regularidadeApresentou: Resposta; regularidadeAnexou: Resposta; reformaAgraria: Resposta; manutencao: Resposta; podaAnexada: Resposta; validador: string; cvtFotos: Resposta };
  regional: Regional | null;
  predominancia: Predominancia | null; // da limpeza de faixa, quando houver
  tipoAgua: Record<number, TipoAgua>; // por aguaId da APP confirmada
  gom: OrcamentoGom | null; // Relatório de Gestão da Obra do GOM (apartados 1 e 3), quando solto
}

export const dadosVazios = (): DadosObra => ({
  interessado: { nome: '', endereco: '', bairro: '', cep: '' },
  obra: { endereco: '', municipio: '', sed: '', alimentador: '', csi: '', dataSob: '', zona: null },
  finalidade: { tipo: null, fases: null, texto: '' },
  rede: { caboMT: '', caboBT: '', postes: [] },
  retirada: { nenhuma: false, metros: {}, postes: 0 },
  planilha: {
    regularidadeApresentou: null, regularidadeAnexou: null, reformaAgraria: null,
    manutencao: null, podaAnexada: null, validador: '', cvtFotos: null,
  },
  regional: null,
  predominancia: null,
  tipoAgua: {},
  gom: null,
});

// soma dos vãos novos com tipo, sem arredondar (quem mostra arredonda com metrosTexto); vão com extensão na etiqueta usa ela
export function metrosDaRede(rede: Rede): Record<TipoRede, number> {
  const m: Record<TipoRede, number> = { MT: 0, BT: 0, CONJ: 0 };
  for (const v of redeNova(rede)) m[v.tipo as TipoRede] += metrosDoVao(v);
  return m;
}

export const postesNovos = (rede: Rede): number => rede.postes.filter((p) => p.novo).length;

const TOL_NO = 3; // m: pontas de vão que são o mesmo poste (as linhas param na folga do símbolo)
const TOL_POSTE_PONTA = 5; // m: poste do desenho que fica na ponta da rede nova
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * Primeiro e último poste novo pelo número (P1, P2, ..., P10).
 * Sem número (uma obra real de MT, 27/11/2026): pelo traçado. A rede nova tem de ser uma corrente só (2 pontas); o início é a ponta
 * que encosta na rede existente e o fim é a outra. Em cada ponta vale o poste do desenho mais perto (até 5 m), senão a
 * própria ponta. `null` quando não dá para saber (ramal, nenhuma ou as duas pontas ligadas à existente).
 */
export function inicioFimDaRede(rede: Rede): { ini: Poste; fim: Poste } | null {
  const numerados = rede.postes.filter((p) => p.novo && p.numero?.trim())
    .sort((a, c) => a.numero!.trim().localeCompare(c.numero!.trim(), 'pt-BR', { numeric: true }));
  if (numerados.length) return { ini: numerados[0], fim: numerados[numerados.length - 1] };
  const novos = redeNova(rede).filter((v) => v.pts.length > 1);
  if (!novos.length) return null;
  // pontas da corrente: cada ponta de vão conta quantas pontas (dela e de outros vãos) caem junto
  const pontas = novos.flatMap((v) => [v.pts[0], v.pts[v.pts.length - 1]]);
  const soltas = pontas.filter((p) => pontas.filter((q) => dist(p, q) <= TOL_NO).length === 1);
  if (soltas.length !== 2) return null;
  const ids = new Set(novos.map((v) => v.id));
  const existentes = rede.vaos.filter((v) => !ids.has(v.id));
  const ligada = (p: Pt) => existentes.some((v) => v.pts.some((q) => dist(p, q) <= TOL_NO));
  const [a, b] = soltas;
  if (ligada(a) === ligada(b)) return null;
  const [pIni, pFim] = ligada(a) ? [a, b] : [b, a];
  const posteEm = (p: Pt, id: string, novo: boolean): Poste => {
    let melhor: Poste | null = null;
    for (const q of rede.postes) if (dist(q.ponto, p) <= TOL_POSTE_PONTA && (!melhor || dist(q.ponto, p) < dist(melhor.ponto, p))) melhor = q;
    return melhor ?? { id, ponto: p, numero: null, novo, coordEscrita: null, etiqueta: null };
  };
  return { ini: posteEm(pIni, 'inicio', false), fim: posteEm(pFim, 'fim', true) };
}

// texto de finalidade no estilo dos memoriais aprovados; texto digitado vale como está
export function finalidadePadrao(d: DadosObra): string {
  const f = d.finalidade;
  if (f.texto.trim() !== '') return f.texto;
  if (f.tipo === null) return '';
  const partes = [d.obra.endereco.trim(), d.obra.municipio.trim() ? `${d.obra.municipio.trim()} - CE` : ''].filter((s) => s !== '');
  const local = partes.length > 0 ? partes.join(', ') : TEXTOS_MEMORIAL.localVazio;
  const T = TEXTOS_MEMORIAL;
  // sem saber se é mono ou tri, não chuta: deixa o campo para preencher
  if (f.tipo === 'ligacao-b' && f.fases === null) return T.finalidadeFasesVazias.replace('{local}', local);
  const modelo = {
    'ligacao-b': f.fases === 'tri' ? T.finalidadeLigacaoBTri : T.finalidadeLigacaoBMono,
    'ligacao-a': T.finalidadeLigacaoA,
    extensao: T.finalidadeExtensao,
    melhoria: T.finalidadeMelhoria,
    outro: T.finalidadeOutro,
  }[f.tipo];
  return modelo.replace('{local}', local);
}

export function validarDados(d: DadosObra, ctx: { postesNovos: number; municipioKmz: string | null; os: string | null }): Aviso[] {
  const T = TEXTOS_MEMORIAL;
  const avisos: Aviso[] = [];
  if (d.interessado.cep.trim() === '') {
    avisos.push({ nivel: 'amarelo', codigo: 'CEP_VAZIO', texto: T.cepVazio, comoCorrigir: T.cepVazioComo });
  }
  if (d.finalidade.tipo === 'ligacao-b' && d.finalidade.fases === null) {
    avisos.push({ nivel: 'amarelo', codigo: 'FASES_VAZIAS', texto: T.fasesVazias, comoCorrigir: T.fasesVaziasComo });
  }
  const soma = d.rede.postes.reduce((s, p) => s + p.quantidade, 0);
  if (soma !== ctx.postesNovos) {
    avisos.push({
      nivel: 'vermelho',
      codigo: 'POSTES_NAO_BATEM',
      texto: T.postesNaoBatem.replace('{soma}', String(soma)).replace('{novos}', String(ctx.postesNovos)),
      comoCorrigir: T.postesNaoBatemComo,
    });
  }
  const digitado = d.obra.municipio.trim();
  if (ctx.municipioKmz && digitado !== '' && semAcento(digitado) !== semAcento(ctx.municipioKmz.trim())) {
    avisos.push({
      nivel: 'amarelo',
      codigo: 'MUNICIPIO_EDITADO',
      texto: T.municipioEditado.replace('{digitado}', digitado).replace('{kmz}', ctx.municipioKmz),
      comoCorrigir: T.municipioEditadoComo,
    });
  }
  if (d.gom) {
    const osGom = d.gom.os?.replace(/\D/g, '') ?? '';
    const osObra = ctx.os?.replace(/\D/g, '') ?? '';
    if (osGom !== '' && osObra !== '' && osGom !== osObra) {
      avisos.push({
        nivel: 'vermelho',
        codigo: 'GOM_OUTRA_OS',
        texto: T.gomOutraOs.replace('{gom}', d.gom.os ?? '').replace('{obra}', ctx.os ?? ''),
        comoCorrigir: T.gomOutraOsComo,
      });
    }
    if (d.gom.estruturas.length === 0 && d.gom.materiais.length === 0) {
      avisos.push({ nivel: 'amarelo', codigo: 'GOM_VAZIO', texto: T.gomVazio, comoCorrigir: T.gomVazioComo });
    }
  }
  return avisos;
}

// a tabela de regionais fica em regras/regionais.ts; reexportada aqui para quem só importa a obra
export { REGIONAL_DO_MUNICIPIO, regionalSugerida } from '../regras/regionais.ts';
