// Zip do processo documental da SOP: um zip até 15 MB, ou dois (só PDF e editáveis) acima disso, e a conferência dos obrigatórios.
import { montarZip, type ArquivoZip } from './zip.ts';
import { semAcento } from './areas.ts';
import type { ItemConferencia } from './conferir.ts';
import type { Nivel } from './tipos.ts';
import type { OcupacaoSop } from './sop.ts';

export type PapelSop =
  | 'art' | 'memorial-pdf' | 'memorial-docx' | 'cad-geral-dwg' | 'cad-geral-pdf' | 'croqui-pdf' | 'ocupacao-dwg'
  | 'ocupacao-jpg' | 'detalhamento-dwg' | 'detalhamento-pdf' | 'sinalizacao-pdf' | 'planilha-pdf';

/** Um zip só até 15 MB (15 × 1.048.576 bytes). */
export const LIMITE_ZIP = 15 * 1048576;
/** Croqui em PDF com menos que isto é PDF vazio (provável LIMITS errado no CAD). */
export const MIN_CROQUI = 20 * 1024;

const extensao = (nome: string): string => /\.([^./\\]+)$/.exec(nome)?.[1].toLowerCase() ?? '';

/** Papel do arquivo pelo nome (sem caixa nem acento); null quando o nome não diz. */
export function reconhecerSop(nome: string): PapelSop | null {
  const ext = extensao(nome);
  const n = semAcento(nome);
  const tem = (p: string): boolean => n.includes(p);
  const pdf = ext === 'pdf', dwg = ext === 'dwg', jpg = ext === 'jpg' || ext === 'jpeg';
  if (tem('MEMORIAL')) return pdf ? 'memorial-pdf' : ext === 'docx' ? 'memorial-docx' : null;
  if (tem('CAD') && tem('GERAL')) return dwg ? 'cad-geral-dwg' : pdf ? 'cad-geral-pdf' : null;
  if (tem('CROQUI') && pdf) return 'croqui-pdf';
  if (tem('OCUPA')) return dwg ? 'ocupacao-dwg' : jpg ? 'ocupacao-jpg' : null;
  if (tem('DETALHAMENTO') && tem('SINALIZ')) return pdf ? 'sinalizacao-pdf' : null;
  if (tem('DETALHAMENTO')) return dwg ? 'detalhamento-dwg' : pdf ? 'detalhamento-pdf' : null;
  if (pdf && /(^|[^A-Z])ART([^A-Z]|$)/.test(n)) return 'art';
  if (tem('PLANILHA') && pdf) return 'planilha-pdf';
  // R10: as fotos do croqui enviadas não têm nome padrão ('<OS>_1.jpg', '2.jpg', 'PARALELISMO 2.jpg'): todo JPG solto é ela
  if (jpg) return 'ocupacao-jpg';
  return null;
}

/** "2026-12-03" vira "03.12.2026"; qualquer outro formato passa como veio. */
const dataTexto = (data: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data.trim());
  return m ? `${m[3]}.${m[2]}.${m[1]}` : data.trim();
};

/** Nome da pasta (e do zip): SOB <OS>_PROCESSO DOCUMENTAL SOP_ATUAL DD.MM.AAAA. data em AAAA-MM-DD. */
export function nomeDaPastaSop(os: string, data: string): string {
  return `SOB ${os}_PROCESSO DOCUMENTAL SOP_ATUAL ${dataTexto(data)}`;
}

export interface SoltoSop { nome: string; bytes: Uint8Array; papel: PapelSop | null }

/**
 * Monta o(s) zip(s). Os arquivos ficam dentro de uma pasta com o nome do zip (mesmo padrão dos outros zips do site).
 * Soma dos arquivos até LIMITE_ZIP: um zip só. Acima: `<pasta>_PDF.zip` só com os .pdf e `<pasta>_EDITAVEIS.zip` com o resto.
 * Arquivo solto com o mesmo caminho de um gerado vence (a ART solta vale mais que a guardada); nada se repete.
 */
export function montarZipSop(e: { os: string; data: string; gerados: ArquivoZip[]; soltos: SoltoSop[] }): { nome: string; bytes: Uint8Array }[] {
  const pasta = nomeDaPastaSop(e.os, e.data);
  const porCaminho = new Map<string, ArquivoZip>();
  const poe = (caminho: string, bytes: Uint8Array, vence: boolean): void => {
    const k = caminho.toLowerCase();
    if (porCaminho.has(k) && !vence) return;
    porCaminho.set(k, { caminho, bytes });
  };
  for (const g of e.gerados) poe(g.caminho, g.bytes, false);
  const soltosVistos = new Set<string>();
  for (const s of e.soltos) {
    const k = s.nome.toLowerCase();
    if (soltosVistos.has(k)) continue; // dois soltos com o mesmo nome: fica o primeiro
    soltosVistos.add(k);
    poe(s.nome, s.bytes, true);
  }
  const todos = [...porCaminho.values()];
  const dentro = (lista: ArquivoZip[]): ArquivoZip[] => lista.map((a) => ({ caminho: `${pasta}/${a.caminho}`, bytes: a.bytes }));
  const soma = todos.reduce((s, a) => s + a.bytes.length, 0);
  if (soma <= LIMITE_ZIP) return [{ nome: `${pasta}.zip`, bytes: montarZip(dentro(todos)) }];
  const ePdf = (a: ArquivoZip): boolean => extensao(a.caminho) === 'pdf';
  return [
    { nome: `${pasta}_PDF.zip`, bytes: montarZip(dentro(todos.filter(ePdf))) },
    { nome: `${pasta}_EDITAVEIS.zip`, bytes: montarZip(dentro(todos.filter((a) => !ePdf(a)))) },
  ];
}

const item = (nivel: Nivel, codigo: string, titulo: string, porque: string, comoCorrigir: string): ItemConferencia =>
  ({ nivel, codigo, titulo, porque, comoCorrigir, arquivos: [] });

const OBRIGATORIOS: { papel: PapelSop; cod: string; nome: string; so?: OcupacaoSop['tipo'] }[] = [
  { papel: 'art', cod: 'SOP_FALTA_ART', nome: 'a ART (PDF)' },
  { papel: 'memorial-pdf', cod: 'SOP_FALTA_MEMORIAL', nome: 'o memorial em PDF' },
  { papel: 'cad-geral-dwg', cod: 'SOP_FALTA_CAD_GERAL_DWG', nome: 'o CAD geral em DWG' },
  { papel: 'cad-geral-pdf', cod: 'SOP_FALTA_CAD_GERAL_PDF', nome: 'o CAD geral em PDF' },
  { papel: 'croqui-pdf', cod: 'SOP_FALTA_CROQUI', nome: 'o croqui de localização em PDF' },
  { papel: 'detalhamento-dwg', cod: 'SOP_FALTA_DETALHAMENTO_DWG', nome: 'o detalhamento da travessia em DWG', so: 'travessia' },
  { papel: 'detalhamento-pdf', cod: 'SOP_FALTA_DETALHAMENTO_PDF', nome: 'o detalhamento da travessia em PDF', so: 'travessia' },
];

/**
 * Confere os arquivos do processo da SOP. soltos: nome e tamanho dos arquivos que o projetista soltou (o tamanho do croqui
 * vem daí). editaveisBytes: soma dos arquivos que iriam no zip de editáveis (vermelho se passar de LIMITE_ZIP sozinha).
 */
export function conferirSop(papeis: PapelSop[], o: OcupacaoSop, soltos: { nome: string; tamanho: number }[], editaveisBytes?: number): ItemConferencia[] {
  const tem = new Set(papeis);
  const itens: ItemConferencia[] = [];
  for (const ob of OBRIGATORIOS) {
    if (ob.so && ob.so !== o.tipo) continue;
    if (tem.has(ob.papel)) continue;
    itens.push(item('vermelho', ob.cod, `Falta ${ob.nome}`, `O processo da SOP não é aceito sem ${ob.nome}.`, `Solte ${ob.nome} junto com os outros arquivos.`));
  }
  const croquis = soltos.filter((s) => reconhecerSop(s.nome) === 'croqui-pdf');
  if (croquis.length > 0 && Math.max(...croquis.map((s) => s.tamanho)) < MIN_CROQUI) {
    itens.push(item('vermelho', 'SOP_CROQUI_VAZIO', 'O croqui em PDF está vazio', 'O PDF do croqui tem menos de 20 KB, então quase certamente saiu sem desenho.',
      'PDF vazio: confira o LIMITS do desenho no CAD e gere o PDF de novo.'));
  }
  if (o.tipo === 'travessia' && !tem.has('sinalizacao-pdf')) {
    itens.push(item('amarelo', 'SOP_SEM_SINALIZACAO', 'Falta o detalhamento de sinalização em PDF', 'A travessia costuma levar a sinalização junto com o detalhamento (P8).',
      'Solte o PDF do detalhamento de sinalização, se a SOP pedir para esta travessia.'));
  }
  const temJpg = tem.has('ocupacao-jpg') || soltos.some((s) => ['jpg', 'jpeg'].includes(extensao(s.nome)));
  if (tem.has('ocupacao-dwg') && !temJpg) {
    itens.push(item('amarelo', 'SOP_SEM_FOTO_CROQUI', 'Falta a foto do croqui (.jpg)', 'A foto do croqui não fica dentro do DWG da ocupação (P5).',
      'A foto do croqui não fica dentro do DWG: mande o .jpg junto.'));
  }
  if (editaveisBytes !== undefined && editaveisBytes > LIMITE_ZIP) {
    itens.push(item('vermelho', 'SOP_EDITAVEIS_GRANDE', 'Os arquivos editáveis passam de 15 MB sozinhos', 'Mesmo separando os PDFs, o zip de editáveis passa do limite de 15 MB.',
      'Reduza o DWG (limpe o desenho com PURGE e salve de novo) ou divida o envio com a SOP.'));
  }
  return itens;
}
