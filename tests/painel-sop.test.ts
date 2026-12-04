// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { avisosFaixa, type Malha } from '../src/nucleo/faixa.ts';
import type { Pt, Rede } from '../src/nucleo/tipos.ts';
import { abrirZip, montarZip } from '../src/nucleo/zip.ts';
import type { Retrato } from '../src/tela/estado.ts';
import { guardadosVazios, guardarSop, lerGuardadosSop, type ArmazemSop, type GuardadosSop } from '../src/tela/guardados-sop.ts';
import { criarPainelSop, type DepsPainelSop } from '../src/tela/painel-sop.ts';
import { abrirXlsx, lerCelulas } from '../src/nucleo/xlsx.ts';
import { planilhaInventada } from './ajuda/planilha-inventada.ts';

// tudo inventado: rodovia reta no eixo X, de x=0 a x=3000, km 10 a 13; rede BT paralela a 8 m do eixo
const OS = '0000000999';
const malhaSop = (comKm = true): Malha => ({
  tipo: 'SOP', nome: 'SOP.kml',
  linhas: comKm
    ? [{ nome: 'CE-999', pts: [[0, 0], [2000, 0]], trecho: { kmIni: 10, kmFim: 12, situacao: 'SIMPLES', pavimento: 'PAV' } },
      { nome: 'CE-999', pts: [[2000, 0], [3000, 0]], trecho: { kmIni: 12, kmFim: 13, situacao: 'SIMPLES', pavimento: 'PAV' } }]
    : [{ nome: 'CE-999', pts: [[0, 0], [3000, 0]] }],
});
const poste = (id: string, ponto: Pt) => ({ id, ponto, numero: id, novo: true, coordEscrita: null, etiqueta: null });
const REDE: Rede = {
  origem: 'dxf',
  vaos: [{ id: 'v1', pts: [[263, 8], [324, 8]], camada: 'BT', tipo: 'BT', situacao: 'novo', motivo: '' }],
  postes: [poste('P1', [263, 8]), poste('P2', [324, 8])],
};

function retrato(o: { malha?: Malha; semFaixa?: boolean; rede?: Rede } = {}): Retrato {
  const malha = o.malha ?? malhaSop();
  const rede = o.rede ?? REDE;
  return {
    rede, malhas: [malha], avisosFaixa: o.semFaixa ? [] : avisosFaixa(rede, [malhaSop()]),
    projeto: { nome: 'obra.dxf', os: OS, detalhe: '' },
  } as unknown as Retrato;
}

// Word modelo mínimo com os parágrafos que o requerimento troca (como em tests/requerimento.test.ts)
const ROT = '<w:rPr><w:rFonts w:ascii="Arial"/></w:rPr>';
const CAM = '<w:rPr><w:b/><w:u w:val="single"/></w:rPr>';
const r = (t: string): string => `<w:r>${ROT}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const c = (t: string): string => `<w:r>${CAM}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const p = (...runs: string[]): string => `<w:p>${runs.join('')}</w:p>`;
function docxModelo(): Uint8Array {
  const corpo = [
    p(r('Fortaleza,'), r(' '), c('1'), c(' '), r('de'), c(' '), c('Janeiro'), c(' '), r('de 2000')),
    p(r('A empresa: '), c('EMPRESA EXEMPLO'), r(' vem solicitar a autorização para implantação'), r(' de '),
      c('REDE '), c('BAIXA '), c('TENSÃO'), r(' na faixa de domínio da rodovia CE-'), c('111'), r(' no Município:'),
      c(' '), c('ANTIGO '), r('no KM '), r('1.000'), r('.')),
    p(r('Observação:'), c(' '), c('Ampliação de rede em baixa tensão em anexo - Travessia')),
    p(r('Telefone:'), c(' '), c('0000-0000'), c(' '), r('E-mail:'), r(' '), c('antigo@exemplo.invalid')),
    p(r('Dados do projetista: '), c('NOME ANTIGO')),
    p(r('Telefone'), r(': '), c('0000-0000'), c(' '), r(' '), r('E-mail'), r(': '), c('antigo@exemplo.invalid')),
  ].join('');
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${corpo}<w:sectPr/></w:body></w:document>`;
  return montarZip([
    { caminho: '[Content_Types].xml', bytes: new TextEncoder().encode('<Types/>') },
    { caminho: 'word/document.xml', bytes: new TextEncoder().encode(doc) },
  ]);
}

const ART = { nome: 'ART_CONTRATO.pdf', bytes: new TextEncoder().encode('%PDF-1.4 art') };
const PROJETISTA = { nome: 'FULANO EXEMPLO', telefone: '(85) 0000-0000', email: 'fulano@exemplo.invalid' };
const tudoGuardado = (): GuardadosSop => ({ ...guardadosVazios(), art: ART, requerimento: { nome: 'req.docx', bytes: docxModelo() }, projetista: PROJETISTA });
const lerModelos = async () => ({
  relacao: new Uint8Array(readFileSync('public/modelos/sop-relacao-postes.xlsx')),
  quadro: new Uint8Array(readFileSync('public/modelos/sop-quadro.xlsx')),
});

let guardados: [string, unknown][];
let baixados: { nome: string; bytes: Uint8Array }[];

function montar(o: { guardados?: GuardadosSop; r?: Retrato; deps?: Partial<DepsPainelSop> } = {}) {
  const painel = criarPainelSop({
    estado: { ler: () => o.r ?? retrato() },
    guardados: o.guardados ?? guardadosVazios(),
    aoGuardar: async (k, v) => { guardados.push([k, v]); },
    baixar: (nome, bytes) => { baixados.push({ nome, bytes }); },
    obra: () => ({ municipio: 'EXEMPLO', regional: 'SUL', empresa: 'EMPRESA EXEMPLO' }),
    lerModelos,
    hoje: () => '2026-12-03',
    ...o.deps,
  });
  document.body.replaceChildren(painel.el);
  painel.atualizar();
  return painel;
}
const el = () => document.body;
const botaoZip = () => el().querySelector<HTMLButtonElement>('button[data-foco="sop:baixar"]')!;
const campo = (rotulo: string) => el().querySelector<HTMLInputElement>(`input[aria-label="${rotulo}"]`)!;
function digitar(entrada: HTMLInputElement, valor: string) {
  entrada.value = valor;
  entrada.dispatchEvent(new Event('change', { bubbles: true }));
}
function escolherArquivos(entrada: HTMLInputElement, arquivos: { nome: string; bytes: Uint8Array }[]) {
  Object.defineProperty(entrada, 'files', { value: arquivos.map((a) => new File([a.bytes as BlobPart], a.nome)), configurable: true });
  entrada.dispatchEvent(new Event('change', { bubbles: true }));
}
// os obrigatórios da conferência (paralelismo): memorial, CAD geral em DWG e PDF e o croqui com desenho (20 KB ou mais)
const OBRIGATORIOS = [
  { nome: 'MEMORIAL DESCRITIVO.pdf', bytes: new Uint8Array(10) },
  { nome: 'CAD GERAL.dwg', bytes: new Uint8Array(10) },
  { nome: 'CAD GERAL.pdf', bytes: new Uint8Array(10) },
  { nome: 'CROQUI DE LOCALIZAÇÃO.pdf', bytes: new Uint8Array(25 * 1024) },
];
const soltarObrigatorios = () => escolherArquivos(campo('Escolher os arquivos do processo da SOP'), OBRIGATORIOS);
const esperar = async () => { for (let i = 0; i < 20; i++) await new Promise((res) => setTimeout(res, 0)); };
const celulaDoPoste = (nome: string) => el().querySelector(`tr[data-poste="${nome}"] td.dist`)!;

beforeEach(() => { guardados = []; baixados = []; });

describe('painel da SOP', () => {
  it('só aparece com aviso FAIXA_DOMINIO da SOP', () => {
    montar({ r: retrato({ semFaixa: true }) });
    expect(el().textContent).not.toContain('CE-999');
    expect(el().querySelector<HTMLElement>('[data-sop]')!.hidden).toBe(true);
  });

  it('mostra rodovia, km e tipo da ocupação', () => {
    montar();
    const t = el().textContent!;
    expect(t).toContain('CE-999');
    expect(t).toContain('10.263');
    expect(t).toContain('Paralelismo');
    expect(t).toContain('esquerdo');
  });

  it('malha SOP sem km: mostra o aviso amarelo', () => {
    montar({ r: retrato({ malha: malhaSop(false) }) });
    expect(el().textContent).toContain('SOP_MALHA_SEM_KM');
    expect(botaoZip().disabled).toBe(true);
  });

  it('sem ART guardada o botão fica desligado e diz o que falta', () => {
    montar();
    expect(botaoZip().disabled).toBe(true);
    expect(el().textContent).toContain('Falta a ART');
    expect(el().textContent).toContain('Falta o requerimento modelo');
  });

  it('soltar a ART guarda no navegador', async () => {
    montar();
    escolherArquivos(campo('Escolher o PDF da ART'), [ART]);
    await esperar();
    expect(guardados.map(([k]) => k)).toEqual(['art']);
    expect((guardados[0][1] as { nome: string }).nome).toBe('ART_CONTRATO.pdf');
    expect(el().textContent).toContain('ART_CONTRATO.pdf');
    expect(el().textContent).not.toContain('Falta a ART');
  });

  it('largura da plataforma: sem ela não há distância; 6 m recalcula', () => {
    montar();
    expect(el().textContent).toContain('informe a largura da plataforma');
    expect(celulaDoPoste('P1').textContent).toBe('');
    digitar(campo('Largura da plataforma da CE-999, em metros'), '6');
    expect(celulaDoPoste('P1').textContent).toBe('5,00 m');
    expect(el().textContent).not.toContain('informe a largura da plataforma');
    for (const ruim of ['0', '-2', '', 'abc']) {
      digitar(campo('Largura da plataforma da CE-999, em metros'), ruim);
      expect(celulaDoPoste('P1').textContent, ruim).toBe('');
      expect(el().textContent).toContain('informe a largura da plataforma');
    }
  });

  it('sem DXF com a pista: mostra que mediu pela malha SOP e o amarelo SOP_PISTA_PELA_MALHA', () => {
    montar();
    expect(el().querySelector('[data-medida]')!.textContent).toMatch(/^malha SOP/);
    expect(el().textContent).toContain('SOP_PISTA_PELA_MALHA');
  });

  it('DXF com a pista na camada Rodoviária: mede pela pista do CAD, sem pedir a plataforma', () => {
    // bordos em y = -1,5 e y = 4,5: os postes (y = 8) ficam a 3,50 m do bordo de cima
    const linha = (y: number) => ({ camada: 'Rodoviária', cor: null, pts: [[0, y], [600, y]] as Pt[] });
    const dxf = { versao: 'AC1027', linhas: [linha(-1.5), linha(4.5)], blocos: [], textos: [], cotas: [] };
    montar({ deps: { dxf: () => dxf } });
    expect(el().querySelector('[data-medida]')!.textContent).toMatch(/^pista do CAD/);
    expect(el().textContent).not.toContain('SOP_PISTA_PELA_MALHA');
    expect(el().querySelector('input[aria-label="Largura da plataforma da CE-999, em metros"]')).toBeNull();
    expect(el().textContent).not.toContain('informe a largura da plataforma');
    expect(celulaDoPoste('P1').textContent).toBe('3,50 m');
  });

  it('poste a menos de 3 m do bordo fica vermelho', () => {
    montar();
    digitar(campo('Largura da plataforma da CE-999, em metros'), '12');
    expect(celulaDoPoste('P1').textContent).toBe('2,00 m');
    expect(celulaDoPoste('P1').classList.contains('vermelho-txt')).toBe(true);
    expect(el().textContent).toContain('SOP_POSTE_PERTO');
  });

  it('e-mail de consulta: sem o nome do projetista mostra o erro; com ele, o assunto', () => {
    montar();
    expect(el().textContent).toContain('Preencha o nome do projetista');
    montar({ guardados: tudoGuardado() });
    expect(el().textContent).toContain('Solicitação Prévia Limites Largura Faixa de Domínio CE-999');
    expect(el().textContent).toContain('faixadedominio@sop.ce.gov.br');
  });

  it('projetista digitado é guardado', () => {
    montar();
    digitar(campo('Nome do projetista'), 'FULANO EXEMPLO');
    expect(guardados).toEqual([['projetista', { nome: 'FULANO EXEMPLO', telefone: '', email: '' }]]);
  });

  it('validador da regional da obra é guardado', () => {
    montar();
    digitar(campo('Validador da regional SUL'), 'FULANO EXEMPLO');
    expect(guardados).toEqual([['validadores', { SUL: 'FULANO EXEMPLO' }]]);
  });

  it('data inválida: mensagem e botão desligado', async () => {
    montar({ guardados: tudoGuardado() });
    soltarObrigatorios();
    await esperar();
    expect(botaoZip().disabled).toBe(false);
    digitar(campo('Data do processo'), '2026-13-40');
    expect(el().textContent).toContain('Data inválida');
    expect(botaoZip().disabled).toBe(true);
  });

  it('arquivos soltos: papel reconhecido e conferência', async () => {
    montar({ guardados: tudoGuardado() });
    escolherArquivos(campo('Escolher os arquivos do processo da SOP'), [
      { nome: 'CROQUI DE LOCALIZAÇÃO.pdf', bytes: new Uint8Array(100) },
      { nome: 'MEMORIAL DESCRITIVO.pdf', bytes: new Uint8Array(10) },
    ]);
    await esperar();
    const t = el().textContent!;
    expect(t).toContain('CROQUI DE LOCALIZAÇÃO.pdf');
    expect(t).toContain('croqui de localização (PDF)');
    expect(t).toContain('O croqui em PDF está vazio');
    expect(t).toContain('Falta o CAD geral em DWG');
    expect(t).not.toContain('Falta o memorial em PDF');
  });

  it('com tudo guardado, baixa o zip da SOP com os documentos gerados', async () => {
    montar({ guardados: tudoGuardado() });
    soltarObrigatorios();
    await esperar();
    digitar(campo('Largura da plataforma da CE-999, em metros'), '6');
    botaoZip().click();
    await esperar();
    expect(baixados).toHaveLength(1);
    expect(baixados[0].nome.endsWith('SOP_ATUAL 03.12.2026.zip')).toBe(true);
    const caminhos = abrirZip(baixados[0].bytes).map((a) => a.caminho.split('/').slice(1).join('/'));
    expect(caminhos).toEqual(expect.arrayContaining([
      `1.REQUERIMENTO SOP_PROJETO ENEL_SOB ${OS}.docx`, `${OS}_ART_CONTRATUAL.pdf`, `${OS}_RELAÇÃO DOS POSTES.xlsx`,
      `${OS}_QUADRO DE DISTRIBUIÇÃO DE REDE.xlsx`, `KML OS ${OS}.kml`, `SHAPEFILE/${OS}_REDE.shp`, `SHAPEFILE/${OS}_REDE.dbf`,
    ]));
  });

  it('ART solta na hora vence a guardada', async () => {
    montar({ guardados: tudoGuardado() });
    escolherArquivos(campo('Escolher os arquivos do processo da SOP'), [...OBRIGATORIOS, { nome: 'ART NOVA.pdf', bytes: new TextEncoder().encode('art solta') }]);
    await esperar();
    botaoZip().click();
    await esperar();
    const arq = abrirZip(baixados[0].bytes).filter((a) => a.caminho.includes('ART'));
    expect(arq).toHaveLength(1);
    expect(new TextDecoder().decode(arq[0].bytes)).toBe('art solta');
  });

  it('sem o nome do projetista o botão fica desligado (R8)', () => {
    montar({ guardados: { ...tudoGuardado(), projetista: null } });
    expect(botaoZip().disabled).toBe(true);
    expect(el().textContent).toContain('Falta o nome do projetista');
    montar({ guardados: { ...tudoGuardado(), projetista: { nome: '  ', telefone: '', email: '' } } });
    expect(botaoZip().disabled).toBe(true);
  });

  it('sem a Rev.08 modelo: amarelo antes e depois de baixar', async () => {
    montar({ guardados: tudoGuardado() });
    soltarObrigatorios();
    await esperar();
    expect(el().textContent).toContain('A Planilha Rev.08 não entrou no zip: guarde a Planilha Rev.08 modelo');
    botaoZip().click();
    await esperar();
    expect(baixados).toHaveLength(1);
    expect([...el().querySelectorAll('.aviso.amarelo')].some((x) => x.textContent!.includes('SOP_SEM_PLANILHA'))).toBe(true);
    expect(el().textContent).toContain('A Planilha Rev.08 não entrou no zip: guarde a Planilha Rev.08 modelo');
  });

  it('trocar de OS limpa soltos, plataforma, correções e o resultado do zip', async () => {
    let r = retrato();
    const painel = montar({ guardados: tudoGuardado(), deps: { estado: { ler: () => r } } });
    soltarObrigatorios();
    await esperar();
    digitar(campo('Largura da plataforma da CE-999, em metros'), '6');
    digitar(campo('km da tabela antiga da CE-999'), '11.5');
    botaoZip().click();
    await esperar();
    expect(el().textContent).toContain('MEMORIAL DESCRITIVO.pdf');
    expect(el().textContent).toContain('SOP_KM_DIVERGE');
    expect(el().textContent).toContain('Baixei');
    r = { ...retrato(), projeto: { nome: 'outra.dxf', os: '0000000998', detalhe: '' } } as Retrato;
    painel.atualizar();
    const t = el().textContent!;
    expect(t).not.toContain('MEMORIAL DESCRITIVO.pdf');
    expect(t).not.toContain('SOP_KM_DIVERGE');
    expect(t).not.toContain('Baixei');
    expect(campo('Largura da plataforma da CE-999, em metros').value).toBe('');
    expect(t).toContain('informe a largura da plataforma');
  });

  it('item vermelho da conferência desliga o botão e diz o motivo perto dele (D3)', async () => {
    montar({ guardados: tudoGuardado() });
    expect(botaoZip().disabled).toBe(true);
    const motivo = el().querySelector('[data-bloqueio]')!;
    expect(motivo.textContent).toContain('O zip não sai enquanto houver item vermelho');
    expect(motivo.textContent).toContain('Falta o memorial em PDF');
    soltarObrigatorios();
    await esperar();
    expect(botaoZip().disabled).toBe(false);
    expect(el().querySelector('[data-bloqueio]')).toBeNull();
  });

  it('o poste a menos de 3 m (vermelho SOP_POSTE_PERTO) não desliga o botão', async () => {
    montar({ guardados: tudoGuardado() });
    soltarObrigatorios();
    await esperar();
    digitar(campo('Largura da plataforma da CE-999, em metros'), '12');
    expect(el().textContent).toContain('SOP_POSTE_PERTO');
    expect(botaoZip().disabled).toBe(false);
  });

  it('editáveis: a Rev.08 e os gerados entram na soma; passou de 15 MB, vermelho e botão desligado', async () => {
    const grande = { nome: 'Rev08.xlsm', bytes: new Uint8Array(15 * 1048576) };
    montar({ guardados: { ...tudoGuardado(), planilhaRev08: grande } });
    soltarObrigatorios();
    await esperar();
    expect(el().textContent).toContain('Os arquivos editáveis passam de 15 MB sozinhos');
    expect(botaoZip().disabled).toBe(true);
  });

  it('sem postes nas pontas dos vãos: botão desligado com o motivo', async () => {
    montar({ guardados: tudoGuardado(), r: retrato({ rede: { ...REDE, postes: [] } }) });
    soltarObrigatorios();
    await esperar();
    expect(botaoZip().disabled).toBe(true);
    expect(el().textContent).toContain('Falta poste nas pontas dos vãos da ocupação');
  });

  it('trocar de OS enquanto o zip é montado: o zip da OS antiga não baixa nem diz "Baixei"', async () => {
    let r = retrato();
    let solta: () => void = () => {};
    const devagar = () => new Promise<Awaited<ReturnType<typeof lerModelos>>>((res) => { solta = () => void lerModelos().then(res); });
    const painel = montar({ guardados: tudoGuardado(), deps: { estado: { ler: () => r }, lerModelos: devagar } });
    soltarObrigatorios();
    await esperar();
    botaoZip().click();
    await esperar();
    r = { ...retrato(), projeto: { nome: 'outra.dxf', os: '0000000998', detalhe: '' } } as Retrato;
    painel.atualizar();
    solta();
    await esperar();
    expect(baixados).toHaveLength(0);
    expect(el().textContent).not.toContain('Baixei');
    expect(el().textContent).not.toContain('0000000999');
  });

  it('rede perto (até 35 m) mas fora da faixa da SOP (20 m): diz que não há ocupação para pedir', () => {
    const longe: Rede = { ...REDE, vaos: [{ ...REDE.vaos[0], pts: [[263, 28], [324, 28]] }], postes: [poste('P1', [263, 28]), poste('P2', [324, 28])] };
    montar({ r: retrato({ rede: longe }) });
    const t = el().textContent!;
    expect(t).not.toContain('O site não achou a ocupação');
    expect(t).toContain('A rede passa perto da rodovia (até 35 m do eixo)');
    expect(t).toContain('não há ocupação para pedir');
  });

  it('o cartão explica que os metros são só os de dentro da faixa da SOP', () => {
    montar();
    expect(el().textContent).toContain('o aviso da faixa no passo 5 conta até 35 m do eixo');
  });
});

// T13: defeitos da tela achados no teste com as 3 obras (03/12) e a correção dos postes
describe('painel da SOP: T13', () => {
  it('município do KMZ (o cinza do passo 5b) vale como município: não pede o município', () => {
    const r = { ...retrato(), caso: { municipio: 'CIDADE EXEMPLO' } } as unknown as Retrato;
    montar({ r, guardados: tudoGuardado(), deps: { obra: () => ({ municipio: '', regional: 'SUL', empresa: 'EMPRESA EXEMPLO' }) } });
    expect(el().textContent).not.toContain('Falta o município');
    expect(el().querySelector('textarea')!.textContent).toContain('município de CIDADE EXEMPLO - CE');
  });
  it('sem município nos dados nem no KMZ, continua pedindo', () => {
    montar({ deps: { obra: () => ({ municipio: '', regional: 'SUL', empresa: 'EMPRESA EXEMPLO' }) } });
    expect(el().textContent).toContain('Falta o município');
  });
  it('Rev.08 guardada já assinada: vermelho e botão desligado antes do zip', async () => {
    const assinada = { nome: 'Rev08.xlsm', bytes: planilhaInventada({ linhaCabecalho: 4, assinaturaAntiga: true }) };
    montar({ guardados: { ...tudoGuardado(), planilhaRev08: assinada } });
    soltarObrigatorios();
    await esperar();
    expect(botaoZip().disabled).toBe(true);
    expect(el().querySelector('[data-bloqueio]')!.textContent).toContain('já tem uma imagem de assinatura');
    expect(baixados).toEqual([]);
  });
  it('Rev.08 guardada em branco não trava', async () => {
    const branca = { nome: 'Rev08.xlsm', bytes: planilhaInventada({ linhaCabecalho: 4 }) };
    montar({ guardados: { ...tudoGuardado(), planilhaRev08: branca } });
    soltarObrigatorios();
    await esperar();
    expect(botaoZip().disabled).toBe(false);
  });
  it('JPG solto com qualquer nome é a foto do croqui (não fica amarelo "não reconhecido")', async () => {
    montar();
    escolherArquivos(campo('Escolher os arquivos do processo da SOP'), [{ nome: '2.jpg', bytes: new Uint8Array(10) }, { nome: 'OBRA 2.JPEG', bytes: new Uint8Array(10) }]);
    await esperar();
    const t = el().querySelector('.soltos-sop')!.textContent!;
    expect(t).not.toContain('não reconhecido');
    expect(t.match(/foto do croqui \(JPG\)/g)).toHaveLength(2);
  });
  it('a Rev.08 recebe os metros da ocupação (dentro da faixa), não os da obra', async () => {
    const pedidos: unknown[] = [];
    montar({
      guardados: { ...tudoGuardado(), planilhaRev08: { nome: 'Rev08.xlsm', bytes: new Uint8Array(10) } },
      deps: { planilhaRev08: (_m, _v, metros) => { pedidos.push(metros); return { nome: 'x.xlsm', bytes: new Uint8Array(1), avisos: [] }; } },
    });
    soltarObrigatorios();
    await esperar();
    botaoZip().click();
    await esperar();
    expect(pedidos).toEqual([{ BT: 61, MT: 0, CONJ: 0 }]);
  });
  it('nome digitado igual ao de outro poste: amarelo na tela (M3)', () => {
    montar({ guardados: tudoGuardado() });
    expect(el().textContent).not.toContain('está em mais de um poste');
    digitar(campo('Nome do poste P2'), 'P1');
    expect(el().textContent).toContain('o nome P1 está em mais de um poste');
  });
  it('o projetista corrige o nome e a situação de cada poste; vale para a relação do zip', async () => {
    montar({ guardados: tudoGuardado() });
    digitar(campo('Nome do poste P1'), 'P0');
    expect(el().querySelector('tr[data-poste="P0"]')).not.toBeNull();
    const sel = el().querySelector<HTMLSelectElement>('select[aria-label="Situação do poste P2"]')!;
    sel.value = 'TROCA';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    expect(el().querySelector('tr[data-poste="P2"]')!.textContent).toContain('A IMPLANTAR (substitui o existente)');
    soltarObrigatorios();
    await esperar();
    botaoZip().click();
    await esperar();
    const zip = abrirZip(baixados[0].bytes);
    const rel = zip.find((a) => a.caminho.endsWith('RELAÇÃO DOS POSTES.xlsx'))!;
    const xlsx = abrirXlsx(rel.bytes);
    const c = lerCelulas(xlsx, xlsx.abas[0].nome);
    expect([c.get('A3'), c.get('A4'), c.get('B4')]).toEqual(['P0', 'P2', 'A IMPLANTAR (substitui o existente)']);
  });
  it('rótulo do poste no DXF (coordenada escrita) dá a situação do poste', () => {
    const dxf = { versao: 'AC1027', linhas: [], blocos: [], cotas: [], textos: [{ camada: 'DESCRICAOPROJETADA', linhas: ['(3)300/9', '(1)600/12', '263,8'], ponto: [263, 60] as Pt, cor: null }] };
    montar({ deps: { dxf: () => dxf } });
    expect(el().querySelector('tr[data-poste="P1"]')!.textContent).toContain('A IMPLANTAR 600/12 (substitui 300/9)');
  });
  it('trocar de OS apaga as correções dos postes', () => {
    let os = OS;
    const r = () => ({ ...retrato(), projeto: { nome: 'obra.dxf', os, detalhe: '' } }) as unknown as Retrato;
    const painel = criarPainelSop({ estado: { ler: r }, guardados: guardadosVazios(), aoGuardar: async () => {}, baixar: () => {}, hoje: () => '2026-12-03' });
    document.body.replaceChildren(painel.el);
    painel.atualizar();
    digitar(campo('Nome do poste P1'), 'P0');
    expect(el().querySelector('tr[data-poste="P0"]')).not.toBeNull();
    os = '0000000998';
    painel.atualizar();
    expect(el().querySelector('tr[data-poste="P0"]')).toBeNull();
  });
});

describe('guardados da SOP', () => {
  it('grava, lê de volta e null apaga', async () => {
    const m = new Map<string, unknown>();
    const a: ArmazemSop = { ler: async (k) => m.get(k), gravar: async (k, v) => { m.set(k, v); }, apagar: async (k) => { m.delete(k); } };
    await guardarSop('art', ART, a);
    await guardarSop('validadores', { SUL: 'FULANO EXEMPLO' }, a);
    expect([...m.keys()].sort()).toEqual(['sop-art', 'sop-validadores']);
    const g = await lerGuardadosSop(a);
    expect(g.art?.nome).toBe('ART_CONTRATO.pdf');
    expect(g.validadores).toEqual({ SUL: 'FULANO EXEMPLO' });
    expect(g.projetista).toBeNull();
    await guardarSop('art', null, a);
    expect((await lerGuardadosSop(a)).art).toBeNull();
  });
});
