import { describe, expect, it } from 'vitest';
import { montarZip, abrirZip } from '../src/nucleo/zip.ts';
import { textoDoDocx } from '../src/nucleo/docx.ts';
import { nomeDoRequerimento, preencherRequerimento, type DadosRequerimento } from '../src/nucleo/requerimento.ts';
import type { OcupacaoSop, TipoOcupacao } from '../src/nucleo/sop.ts';
import { PORQUE_AVISO } from '../src/regras/textos.ts';

const ROT = '<w:rPr><w:rFonts w:ascii="Arial"/></w:rPr>';
const CAM = '<w:rPr><w:rFonts w:ascii="Times New Roman"/><w:b/><w:u w:val="single"/></w:rPr>';
const r = (t: string): string => `<w:r>${ROT}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const c = (t: string): string => `<w:r>${CAM}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const p = (...runs: string[]): string => `<w:p><w:pPr><w:jc w:val="both"/></w:pPr>${runs.join('')}</w:p>`;

const IMAGEM = new Uint8Array([1, 2, 3, 4, 5, 250, 0, 7]);

// rótulo com o sublinhado desligado de propósito (<w:u w:val="none"/>): continua sendo rótulo
const SEM_U = '<w:rPr><w:rFonts w:ascii="Arial"/><w:u w:val="none"/></w:rPr>';
const rSemU = (t: string): string => `<w:r>${SEM_U}<w:t xml:space="preserve">${t}</w:t></w:r>`;

function docxModelo(o: { semPedido?: boolean; rotuloSemU?: boolean } = {}): Uint8Array {
  const corpo = [
    p(r('REQUERIMENTO')),
    p(r('Fortaleza,'), r(' '), c('1'), c(' '), r('de'), c(' '), c('Janeiro'), c(' '), r('de 2000')),
    p(r('Prezado Senhor,')),
    o.semPedido
      ? p(r('A empresa: '), c('EMPRESA EXEMPLO'), r(' pede outra coisa.'))
      : p(r('A empresa: '), c('EMPRESA EXEMPLO'), r(' vem solicitar a autorização para implantação'), r(' de '),
        c('REDE '), c('BAIXA '), c('TENSÃO'), r(' na faixa de domínio da rodovia CE-'), c('111'), r(' no Município:'),
        c(' '), c('ANTIGO '), r('no KM '), r('1.000'), r('.')),
    p(r('Observação:'), c(' '), c('Ampliação de rede em baixa tensão em anexo - Travessia')),
    p(r('Telefone:'), c(' '), c('0000-0000'), c(' '), r('E-mail:'), r(' '), c('antigo@exemplo.invalid')),
    p((o.rotuloSemU ? rSemU : r)('Dados do projetista: '), c('NOME ANTIGO')),
    p(r('Telefone'), r(': '), c('0000-0000'), c(' '), r(' '), r('E-mail'), r(': '), c('antigo@exemplo.invalid')),
    p(r('Atenciosamente,')),
  ].join('');
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${corpo}<w:sectPr/></w:body></w:document>`;
  return montarZip([
    { caminho: '[Content_Types].xml', bytes: new TextEncoder().encode('<Types/>') },
    { caminho: 'word/document.xml', bytes: new TextEncoder().encode(doc) },
    { caminho: 'word/media/image3.emf', bytes: IMAGEM },
  ]);
}

interface Extra { data?: string; tensao?: 'BT' | 'MT'; rodovia?: string; municipio?: string; kmIni?: number; kmFim?: number; tipo?: TipoOcupacao }
function dados(x: Extra): DadosRequerimento {
  const o = {
    rodovia: x.rodovia ?? 'CE-123', lado: 'direito', kmIni: x.kmIni ?? 5.5, kmFim: x.kmFim ?? 5.6, tipo: x.tipo ?? 'paralelismo',
    tensao: x.tensao ?? 'BT', metros: 100, area: 300, largura: 20, fonteLargura: 'malha', angulo: null, eixo: [], limites: [[], []],
    vaos: [], avisos: [], trecho: { kmIni: 0, kmFim: 10, situacao: 'PAV', pavimento: 'SIMPLES' }, medida: 'malha SOP', pista: null,
  } as OcupacaoSop;
  return {
    data: x.data ?? '2026-01-15', o, municipio: x.municipio ?? 'CIDADE EXEMPLO',
    projetista: { nome: 'Fulano de Tal', telefone: '11999990000', email: 'fulano@exemplo.invalid' },
  };
}

function runsSublinhados(bytes: Uint8Array): string[] {
  const xml = new TextDecoder().decode(abrirZip(bytes).find((a) => a.caminho === 'word/document.xml')!.bytes);
  return (xml.match(/<w:r>[\s\S]*?<\/w:r>/g) ?? [])
    .filter((x) => x.includes('<w:u '))
    .map((x) => (x.match(/<w:t[^>]*>([^<]*)<\/w:t>/g) ?? []).map((t) => t.replace(/<[^>]+>/g, '')).join(''));
}

describe('requerimento da SOP a partir do Word modelo', () => {
  it('troca data, tensão, rodovia, município, km e observação e mantém o sublinhado dos campos', () => {
    const { bytes, avisos } = preencherRequerimento(docxModelo(), dados({ data: '2026-12-03', tensao: 'MT', rodovia: 'CE-999', municipio: 'EXEMPLO', kmIni: 10.263, kmFim: 10.324, tipo: 'transversal' }));
    const t = textoDoDocx(bytes);
    expect(t).toContain('Fortaleza, 3 de Dezembro de 2026');
    expect(t).toContain('implantação de REDE MÉDIA TENSÃO na faixa de domínio da rodovia CE-999 no Município: EXEMPLO no KM 10.263 ao KM 10.324.');
    expect(t).toContain('em média tensão conforme croqui de localização em anexo - Ocupação transversal, sem travessia');
    expect(runsSublinhados(bytes)).toContain('EXEMPLO');
    expect(avisos).toEqual([]);
  });

  it('um km só quando as pontas dão o mesmo km escrito; baixa tensão; começo do pedido fica', () => {
    const { bytes } = preencherRequerimento(docxModelo(), dados({ kmIni: 45.6781, kmFim: 45.6784, tipo: 'travessia', municipio: 'Exemplo' }));
    const t = textoDoDocx(bytes);
    expect(t).toContain('A empresa: EMPRESA EXEMPLO vem solicitar a autorização para implantação de REDE BAIXA TENSÃO na faixa de domínio da rodovia CE-123 no Município: EXEMPLO no KM 45.678.');
    expect(t).toContain('Observação: Ampliação de rede de distribuição de energia elétrica em baixa tensão conforme croqui de localização em anexo - Travessia');
    expect(t).toContain('Fortaleza, 15 de Janeiro de 2026');
  });

  it('projetista: nome em maiúsculas, telefone e e-mail nos dois parágrafos', () => {
    const { bytes } = preencherRequerimento(docxModelo(), dados({}));
    const linhas = textoDoDocx(bytes).split('\n');
    expect(linhas).toContain('Dados do projetista: FULANO DE TAL');
    expect(linhas).toContain('Telefone: 11999990000 E-mail: fulano@exemplo.invalid');
    expect(linhas).toContain('Telefone: 11999990000  E-mail: fulano@exemplo.invalid');
    expect(linhas.join('\n')).not.toContain('antigo@');
    expect(runsSublinhados(bytes)).toEqual(expect.arrayContaining(['FULANO DE TAL', '11999990000', 'fulano@exemplo.invalid']));
  });

  it('<w:u w:val="none"/> não é sublinhado: o rótulo fica rótulo e o nome sai com o sublinhado do campo', () => {
    const { bytes } = preencherRequerimento(docxModelo({ rotuloSemU: true }), dados({}));
    const xml = new TextDecoder().decode(abrirZip(bytes).find((a) => a.caminho === 'word/document.xml')!.bytes);
    const run = (texto: string) => (xml.match(/<w:r>[\s\S]*?<\/w:r>/g) ?? []).find((x) => x.includes(`>${texto}<`)) ?? '';
    expect(run('FULANO DE TAL')).toContain('<w:u w:val="single"/>');
    expect(run('Dados do projetista: ')).not.toContain('w:val="single"');
  });

  it('rótulos sem sublinhado, outros arquivos do docx intactos e parágrafos fora da tabela iguais', () => {
    const modelo = docxModelo();
    const { bytes } = preencherRequerimento(modelo, dados({}));
    expect(runsSublinhados(bytes).some((x) => x.includes('Fortaleza') || x.includes('Observação'))).toBe(false);
    const saida = abrirZip(bytes);
    expect(saida.map((a) => a.caminho)).toEqual(abrirZip(modelo).map((a) => a.caminho));
    expect(saida.find((a) => a.caminho === 'word/media/image3.emf')!.bytes).toEqual(IMAGEM);
    const linhas = textoDoDocx(bytes).split('\n');
    expect(linhas[0]).toBe('REQUERIMENTO');
    expect(linhas).toContain('Atenciosamente,');
  });

  it('modelo sem o parágrafo do pedido: vermelho, sem gerar com dado antigo', () => {
    const { bytes, avisos } = preencherRequerimento(docxModelo({ semPedido: true }), dados({}));
    expect(avisos[0]).toMatchObject({ nivel: 'vermelho', codigo: 'REQ_MODELO' });
    expect(avisos[0].texto).toContain('vem solicitar');
    expect(bytes.length).toBe(0);
    expect(PORQUE_AVISO.REQ_MODELO).toBeTruthy();
  });

  it('arquivo que não é docx: vermelho', () => {
    const { bytes, avisos } = preencherRequerimento(new Uint8Array([1, 2, 3]), dados({}));
    expect(avisos[0]).toMatchObject({ nivel: 'vermelho', codigo: 'REQ_MODELO' });
    expect(bytes.length).toBe(0);
  });

  it('nome do arquivo', () => {
    expect(nomeDoRequerimento('OS-EXEMPLO')).toBe('1.REQUERIMENTO SOP_PROJETO ENEL_SOB OS-EXEMPLO.docx');
  });
});
