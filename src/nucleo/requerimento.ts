// Requerimento da SOP preenchido a partir do Word modelo (o .docx que o projetista guarda no navegador).
// Só os parágrafos da tabela do plano mudam; o resto do .docx (logo, image3.emf, estilos) passa intacto.
// Campo = run sublinhado; rótulo = run sem sublinhado (achado nos 3 requerimentos enviados).
import type { Aviso } from './tipos.ts';
import { abrirZip, montarZip, type ArquivoZip } from './zip.ts';
import { textoDosT } from './docx.ts';
import { kmTexto, type OcupacaoSop } from './sop.ts';
import { TEXTO_TIPO } from '../regras/sop.ts';

export interface Projetista { nome: string; telefone: string; email: string }
export interface DadosRequerimento { data: string /* aaaa-mm-dd */; o: OcupacaoSop; municipio: string; projetista: Projetista }

export const nomeDoRequerimento = (os: string): string => `1.REQUERIMENTO SOP_PROJETO ENEL_SOB ${os}.docx`;

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const DOCUMENTO = 'word/document.xml';

/** Pedaço do texto novo: rótulo (formatação do primeiro run sem sublinhado) ou campo (do primeiro sublinhado). */
interface Peca { texto: string; campo: boolean }
const rot = (texto: string): Peca => ({ texto, campo: false });
const cam = (texto: string): Peca => ({ texto, campo: true });

const maiusculas = (s: string): string => s.trim().toLocaleUpperCase('pt-BR');
const escapar = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const textoDe = textoDosT;

interface Paragrafo { ini: number; fim: number; xml: string; texto: string }

/** Parágrafos do corpo em ordem, respeitando parágrafo dentro de parágrafo (caixa de texto): só os de fora contam. */
function paragrafos(xml: string): Paragrafo[] {
  const saida: Paragrafo[] = [];
  const re = /<w:p(?=[\s>/])[^>]*?(\/?)>|<\/w:p>/g;
  let nivel = 0;
  let ini = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    if (m[0] === '</w:p>') {
      nivel--;
      if (nivel === 0) {
        const p = xml.slice(ini, re.lastIndex);
        saida.push({ ini, fim: re.lastIndex, xml: p, texto: textoDe(p) });
      }
    } else if (m[1] !== '/') {
      if (nivel === 0) ini = m.index;
      nivel++;
    }
  }
  return saida;
}

interface Run { ini: number; fim: number; xml: string; texto: string; rPr: string; sublinhado: boolean; fixo: boolean }

function runs(p: string): Run[] {
  const saida: Run[] = [];
  for (const m of p.matchAll(/<w:r(?=[\s>])[^>]*>[\s\S]*?<\/w:r>/g)) {
    const xml = m[0];
    const rPr = xml.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? '';
    saida.push({
      ini: m.index, fim: m.index + xml.length, xml, texto: textoDe(xml), rPr, sublinhado: /<w:u\b(?![^>]*w:val="none")/.test(rPr),
      fixo: /<w:(drawing|pict|object)\b/.test(xml),
    });
  }
  return saida;
}

const novoRun = (rPr: string, texto: string): string => `<w:r>${rPr}<w:t xml:space="preserve">${escapar(texto)}</w:t></w:r>`;

/**
 * Mantém o começo do parágrafo até `corte` caracteres de texto (o <w:pPr> sempre fica) e troca o resto pelas peças.
 * Runs com desenho nunca saem.
 */
function reescrever(p: string, corte: number, pecas: Peca[]): string {
  const rs = runs(p);
  const rotulo = rs.find((r) => !r.sublinhado && !r.fixo)?.rPr ?? '';
  const campo = rs.find((r) => r.sublinhado && !r.fixo)?.rPr ?? rotulo;
  let pos = 0;
  let saida = '';
  let ultimo = 0; // onde o XML original foi copiado até agora
  let insercao = -1; // posição em `saida` onde entram as peças
  for (const r of rs) {
    const de = pos;
    pos += r.texto.length;
    saida += p.slice(ultimo, r.ini);
    ultimo = r.fim;
    if (r.fixo || pos <= corte) { saida += r.xml; if (!r.fixo) insercao = saida.length; continue; }
    if (de < corte) { saida += novoRun(r.rPr, r.texto.slice(0, corte - de)); insercao = saida.length; }
    // o resto do run sai
  }
  saida += p.slice(ultimo);
  if (insercao < 0) {
    const fimPPr = saida.indexOf('</w:pPr>');
    insercao = fimPPr >= 0 ? fimPPr + '</w:pPr>'.length : saida.indexOf('>') + 1;
  }
  const novos = pecas.filter((x) => x.texto !== '').map((x) => novoRun(x.campo ? campo : rotulo, x.texto)).join('');
  return saida.slice(0, insercao) + novos + saida.slice(insercao);
}

const aviso = (faltam: string[]): Aviso => ({
  nivel: 'vermelho',
  codigo: 'REQ_MODELO',
  texto: `O Word modelo do requerimento não tem ${faltam.length > 1 ? 'os parágrafos' : 'o parágrafo'} ${faltam.map((f) => `"${f}"`).join(', ')}. O requerimento não foi gerado.`,
  comoCorrigir: 'Guarde de novo o Word modelo: use um requerimento da SOP já enviado (1.REQUERIMENTO SOP_PROJETO ENEL_SOB ...docx), sem mudar os textos fixos.',
});

/** Preenche o requerimento. Se o modelo não tem algum parágrafo da tabela, devolve bytes vazios e um vermelho. */
export function preencherRequerimento(modelo: Uint8Array, d: DadosRequerimento): { bytes: Uint8Array; avisos: Aviso[] } {
  let arquivos: ArquivoZip[];
  try {
    arquivos = abrirZip(modelo);
  } catch {
    arquivos = [];
  }
  const doc = arquivos.find((a) => a.caminho === DOCUMENTO);
  if (!doc) return { bytes: new Uint8Array(), avisos: [aviso(['Fortaleza,', 'vem solicitar', 'Observação:', 'Telefone:', 'Dados do projetista:'])] };
  const xml = new TextDecoder().decode(doc.bytes);
  const ps = paragrafos(xml);

  const { o, projetista } = d;
  const [ano, mes, dia] = d.data.split('-').map(Number);
  const bt = o.tensao === 'BT';
  const ki = kmTexto(o.kmIni);
  const kf = kmTexto(o.kmFim);
  const km = ki === kf ? ki : `${ki} ao KM ${kf}`;
  const rod = o.rodovia.match(/^(.*-)(.*)$/);
  const PEDIDO = 'implantação';

  const trocas = new Map<Paragrafo, string>();
  const faltam: string[] = [];
  const achar = (rotulo: string, teste: (t: string) => boolean): Paragrafo[] => {
    const achados = ps.filter((p) => teste(p.texto.trimStart()));
    if (!achados.length) faltam.push(rotulo);
    return achados;
  };

  for (const p of achar('Fortaleza,', (t) => t.startsWith('Fortaleza,'))) {
    trocas.set(p, reescrever(p.xml, 0, [rot('Fortaleza, '), cam(String(dia)), rot(' de '), cam(MESES[mes - 1] ?? ''), rot(` de ${ano}`)]));
  }
  for (const p of achar('vem solicitar', (t) => t.includes('vem solicitar') && t.includes(PEDIDO))) {
    trocas.set(p, reescrever(p.xml, p.texto.indexOf(PEDIDO) + PEDIDO.length, [
      rot(' de '), cam(bt ? 'REDE BAIXA TENSÃO' : 'REDE MÉDIA TENSÃO'),
      rot(` na faixa de domínio da rodovia ${rod ? rod[1] : ''}`), cam(rod ? rod[2] : o.rodovia),
      rot(' no Município: '), cam(maiusculas(d.municipio)), rot(` no KM ${km}.`),
    ]));
  }
  for (const p of achar('Observação:', (t) => t.startsWith('Observação:'))) {
    trocas.set(p, reescrever(p.xml, 0, [
      rot('Observação: '),
      cam(`Ampliação de rede de distribuição de energia elétrica em ${bt ? 'baixa' : 'média'} tensão conforme croqui de localização em anexo - ${TEXTO_TIPO[o.tipo]}`),
    ]));
  }
  for (const p of achar('Telefone:', (t) => /^Telefone\s*:/.test(t))) {
    // o espaço entre o telefone e o "E-mail" fica como no modelo (um dos dois parágrafos tem dois espaços)
    const sep = p.texto.match(/\S(\s+)E-mail/)?.[1] ?? ' ';
    const temEmail = /E-mail\s*:/.test(p.texto);
    trocas.set(p, reescrever(p.xml, 0, [
      rot('Telefone: '), cam(projetista.telefone.trim()),
      ...(temEmail ? [rot(`${sep}E-mail: `), cam(projetista.email.trim())] : []),
    ]));
  }
  for (const p of achar('Dados do projetista:', (t) => t.startsWith('Dados do projetista:'))) {
    trocas.set(p, reescrever(p.xml, 0, [rot('Dados do projetista: '), cam(maiusculas(projetista.nome))]));
  }
  if (faltam.length) return { bytes: new Uint8Array(), avisos: [aviso(faltam)] };

  let novo = '';
  let ultimo = 0;
  for (const p of ps) {
    const t = trocas.get(p);
    if (t === undefined) continue;
    novo += xml.slice(ultimo, p.ini) + t;
    ultimo = p.fim;
  }
  novo += xml.slice(ultimo);
  const bytes = montarZip(arquivos.map((a) => (a === doc ? { caminho: a.caminho, bytes: new TextEncoder().encode(novo) } : a)));
  return { bytes, avisos: [] };
}
