import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { criarEstado, type Armazem, type Estado } from '../src/tela/estado.ts';
import { criarEstadoKit, ReposicaoDesistida } from '../src/tela/estado-kit.ts';
import { dadosVazios, metrosDaRede, postesNovos, type Empresa, type Imagem, type Responsavel } from '../src/nucleo/obra.ts';
import { assuntoTexto, partesDoAssunto } from '../src/nucleo/assunto.ts';
import { textoDoDocx } from '../src/nucleo/docx.ts';
import type { AreaProtegida, BaseAreas } from '../src/nucleo/areas.ts';
import type { Pt } from '../src/nucleo/tipos.ts';
import { TEXTOS_CASO_SALVO, TEXTOS_ESTADO_KIT, TEXTOS_GOM, TEXTOS_MEMORIAL } from '../src/regras/textos-memorial.ts';
import { lerItensNoNode, lerPdfNoNode, pdfDeTexto } from './ajuda/pdf-simples.ts';
import { planilhaInventada } from './ajuda/planilha-inventada.ts';
import { lerPlanilha } from '../src/nucleo/planilha.ts';
import { gravarCelulas, gravarXlsx, lerCelulas } from '../src/nucleo/xlsx.ts';
import { abrirZip, montarZip } from '../src/nucleo/zip.ts';
import type { ItemConferencia } from '../src/nucleo/conferir.ts';

// tudo inventado, perto de (500000, 9500000), no jeito de tests/estado.test.ts
const retangulo = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
const area = (id: number, nome: string, pasta: string[], x0: number, y0: number, x1: number, y1: number): AreaProtegida => ({
  id, nome, pasta, atributos: {}, poligonos: [[retangulo(x0, y0, x1, y1)]], linhas: [], caixa: [x0, y0, x1, y1],
});
const UC_AREA = area(1, 'UC Inventada', ['Unidade de Conservação Estadual', 'Uso Sustentável'], 500000, 9500000, 500200, 9500100);
const BASE: BaseAreas = {
  revisao: '1', data: '01/01/2024', areas: [UC_AREA],
  municipios: [area(2, 'Cidade Teste', ['Municípios_CE'], 495000, 9495000, 505000, 9505000)],
};
const lerBase = async () => BASE;
const bytesDe = (t: string) => new TextEncoder().encode(t);

type Par = [number, string | number];
const texto = (pares: Par[]) => pares.map(([c, v]) => `${String(c).padStart(3)}\n${v}`).join('\n') + '\n';
const dxf = (e: Par[]) =>
  bytesDe(texto([[0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, 'AC1027'], [0, 'ENDSEC'], [0, 'SECTION'], [2, 'ENTITIES'], ...e, [0, 'ENDSEC'], [0, 'EOF']]));
const lado = (a: Pt, b: Pt): Par[] => [[0, 'LINE'], [8, 'LINHAMT'], [10, a[0]], [20, a[1]], [11, b[0]], [21, b[1]]];
const etiqueta = (p: Pt): Par[] => [[0, 'TEXT'], [8, 'ETIQ'], [10, p[0]], [20, p[1] + 2], [1, '(1)2AN00438']];
const bloco = (nome: string, p: Pt): Par[] => [[0, 'INSERT'], [8, 'UC'], [2, nome], [10, p[0]], [20, p[1]]];
const obra = (extras: Par[] = []) => dxf([
  ...lado([500010, 9500050], [500050, 9500050]), ...etiqueta([500030, 9500050]),
  ...lado([500050, 9500050], [500110, 9500050]), ...etiqueta([500080, 9500050]),
  ...extras,
]);
const DXF_OBRA = obra();
const DXF_COM_UC = obra(bloco('UC A IMPLANTAR', [500060, 9500080]));
const OS = '0000000001';

function armazemEmMemoria(): Armazem & { dados: Map<string, unknown> } {
  const dados = new Map<string, unknown>();
  return {
    dados,
    guardar: async (k, v) => { dados.set(k, v); },
    ler: async (k) => dados.get(k),
  };
}

async function comProjeto(arquivo = DXF_OBRA, armazem?: Armazem): Promise<Estado> {
  const e = criarEstado({ lerAreas: lerBase, armazem });
  await e.carregarKmz(bytesDe('x'), 'Areas_Rev1.kmz');
  await e.carregarProjeto(arquivo, 'obra.dxf', OS);
  return e;
}

const png: Imagem = { bytes: new Uint8Array([1, 2, 3]), tipo: 'png', largura: 40, altura: 20 };
const EMPRESA: Empresa = { nome: 'Empresa Exemplo Ltda', cnpj: '00.000.000/0001-00', endereco: 'Rua Exemplo, 1', municipio: 'Cidade Exemplo', telefone: '(00) 0000-0000', email: 'contato@exemplo.com', logo: null };
const RT: Responsavel = { nome: 'Beltrano Exemplo', registro: '000000', rnp: '0000000000', email: 'rt@exemplo.com', assinatura: png };

// postes por tipo somando os postes novos da rede: sem isso os dados têm o vermelho POSTES_NAO_BATEM
function postesCertos(base: Estado) {
  const n = postesNovos(base.ler().rede!);
  return n > 0 ? [{ altura: 11, daN: 300, quantidade: n }] : [];
}

describe('estado da Parte 2: armazém', () => {
  it('a empresa guardada volta num estado novo; os dados da obra começam vazios', async () => {
    const armazem = armazemEmMemoria();
    const base = await comProjeto(DXF_OBRA, armazem);
    const kit = criarEstadoKit(base, { armazem, lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    await kit.guardarEmpresa(EMPRESA);
    await kit.guardarRt(RT);

    const outro = criarEstadoKit(await comProjeto(DXF_OBRA, armazem), { armazem, lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    expect(outro.ler().empresa).toBeNull();
    await outro.iniciar();
    expect(outro.ler().empresa).toEqual(EMPRESA);
    expect(outro.ler().rt).toEqual(RT);
    expect(outro.ler().dados).toEqual(dadosVazios());
  });

  it('a planilha guardada é o arquivo original e é lida de novo ao iniciar', async () => {
    const armazem = armazemEmMemoria();
    const kit = criarEstadoKit(await comProjeto(DXF_OBRA, armazem), { armazem, lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    await kit.carregarPlanilha(planilhaInventada({ linhaCabecalho: 4 }), 'Planilha Inventada_REV 09_20.03.2026.xlsm');
    expect(kit.ler().planilha).toEqual({ nome: 'Planilha Inventada_REV 09_20.03.2026.xlsm', revisao: 'REV 09 · 20/03/2026' });

    const outro = criarEstadoKit(await comProjeto(DXF_OBRA, armazem), { armazem, lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    await outro.iniciar();
    expect(outro.ler().planilha?.nome).toBe('Planilha Inventada_REV 09_20.03.2026.xlsm');
    const p = outro.baixarPlanilha();
    expect(p.nome.startsWith(`SOB ${OS}_`)).toBe(true);
    expect(p.bytes.length).toBeGreaterThan(0);
  });

  it('planilha que não é a da Enel fica no erroPlanilha e não vai ao armazém', async () => {
    const armazem = armazemEmMemoria();
    const kit = criarEstadoKit(await comProjeto(DXF_OBRA, armazem), { armazem, lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    await kit.carregarPlanilha(bytesDe('lixo'), 'lixo.xlsx');
    expect(kit.ler().erroPlanilha).not.toBeNull();
    expect(kit.ler().planilha).toBeNull();
    expect(armazem.dados.has('planilha')).toBe(false);
  });

  it('os dados do cliente não vão ao armazém: só empresa, rt, planilha e as chaves da Parte 1', async () => {
    const armazem = armazemEmMemoria();
    const base = await comProjeto(DXF_OBRA, armazem);
    const kit = criarEstadoKit(base, { armazem, lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    await kit.guardarEmpresa(EMPRESA);
    await kit.guardarRt(RT);
    await kit.carregarPlanilha(planilhaInventada({ linhaCabecalho: 4 }), 'Planilha Inventada_REV 09.xlsm');
    kit.mudarDados((d) => {
      d.interessado = { nome: 'Fulano de Tal', endereco: 'Sítio Inventado, s/n', bairro: 'Zona rural', cep: '00000-000' };
      d.obra.endereco = 'Estrada Inventada';
    });
    kit.marcarUcNoMapa();
    kit.clicarNoMapa([500060, 9500080]);
    await kit.salvarCaso();
    expect(kit.ler().dados.interessado.nome).toBe('Fulano de Tal');

    const chaves = [...armazem.dados.keys()];
    for (const k of chaves) expect(['empresa', 'rt', 'planilha', 'base', 'malha-DNIT', 'malha-SOP', 'malha-FERROVIA']).toContain(k);
    expect(chaves).toEqual(expect.arrayContaining(['empresa', 'rt', 'planilha']));
    const tudo = JSON.stringify([...armazem.dados.entries()].map(([k, v]) => [k, k === 'planilha' ? (v as { nome: string }).nome : v]));
    expect(tudo).not.toContain('Fulano de Tal');
    expect(tudo).not.toContain('Estrada Inventada');
  });
});

describe('estado da Parte 2: UC', () => {
  it('bloco de UC perto da rede: um candidato, e escolherUc(0) preenche a UC', async () => {
    const kit = criarEstadoKit(await comProjeto(DXF_COM_UC), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    expect(kit.ler().candidatosUc).toHaveLength(1);
    expect(kit.ler().uc).toBeNull();
    kit.escolherUc(0);
    expect(kit.ler().uc?.ponto).toEqual([500060, 9500080]);
    expect(kit.ler().uc?.dentro.map((a) => a.nome)).toEqual(['UC Inventada']);
  });

  it('sem bloco: marcarUcNoMapa e o clique preenchem e devolvem true; sem o modo, o clique é da Parte 1', async () => {
    const kit = criarEstadoKit(await comProjeto(DXF_OBRA), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    expect(kit.ler().candidatosUc).toEqual([]);
    expect(kit.clicarNoMapa([500300, 9500300])).toBe(false);
    kit.marcarUcNoMapa();
    expect(kit.ler().escolhendoUc).toBe(true);
    expect(kit.clicarNoMapa([500300, 9500300])).toBe(true);
    expect(kit.ler().escolhendoUc).toBe(false);
    expect(kit.ler().uc?.ponto).toEqual([500300, 9500300]);
    expect(kit.ler().uc?.dentro).toEqual([]);
    expect(kit.clicarNoMapa([500301, 9500301])).toBe(false);
  });

  it('outro projeto aberto: a UC de antes some', async () => {
    const base = await comProjeto(DXF_OBRA);
    const kit = criarEstadoKit(base, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    kit.marcarUcNoMapa();
    kit.clicarNoMapa([500300, 9500300]);
    await base.carregarProjeto(DXF_COM_UC, 'outra.dxf', OS);
    expect(kit.ler().uc).toBeNull();
    expect(kit.ler().candidatosUc).toHaveLength(1);
  });
});

describe('estado da Parte 2: assinatura e memorial', () => {
  it('caso com vermelho: assinar é false e o memorial tem a nota de não assinado', async () => {
    const base = await comProjeto(DXF_OBRA);
    const kit = criarEstadoKit(base, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    await kit.guardarRt(RT);
    kit.mudarDados((d) => { d.rede.postes = postesCertos(base); });
    expect(kit.ler().assinar).toBe(true);
    const assinado = kit.baixarMemorial();
    expect(assinado.nome).toBe(`${OS} MEMORIAL DESCRITIVO.docx`);
    expect(textoDoDocx(assinado.bytes)).not.toContain(TEXTOS_MEMORIAL.naoAssinado);

    // vão novo sem tipo: vermelho no caso
    base.marcarVao(base.ler().rede!.vaos[0].id, { tipo: null });
    expect(base.ler().caso?.avisos.some((a) => a.nivel === 'vermelho')).toBe(true);
    expect(kit.ler().assinar).toBe(false);
    expect(textoDoDocx(kit.baixarMemorial().bytes)).toContain(TEXTOS_MEMORIAL.naoAssinado);
  });

  it('vermelho nos dados (postes que não batem) também tira a assinatura', async () => {
    const base = await comProjeto(DXF_OBRA);
    const kit = criarEstadoKit(base, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    await kit.guardarRt(RT);
    kit.mudarDados((d) => { d.rede.postes = [{ altura: 11, daN: 300, quantidade: postesNovos(base.ler().rede!) + 1 }]; });
    expect(kit.ler().avisosDados.some((a) => a.codigo === 'POSTES_NAO_BATEM' && a.nivel === 'vermelho')).toBe(true);
    expect(kit.ler().assinar).toBe(false);
  });

  it('RT sem assinatura (ou apagada) não assina', async () => {
    const base = await comProjeto(DXF_OBRA);
    const kit = criarEstadoKit(base, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    await kit.guardarRt(RT);
    kit.mudarDados((d) => { d.rede.postes = postesCertos(base); });
    await kit.apagarAssinatura();
    expect(kit.ler().rt?.assinatura).toBeNull();
    expect(kit.ler().assinar).toBe(false);
  });

  // revisão final (I2): a nota diz o motivo certo e leva a marca que a conferência do passo 7 acha
  it('sem a imagem guardada e sem vermelho: o memorial pede a assinatura com [PREENCHER] e não fala de vermelhos', async () => {
    const base = await comProjeto(DXF_OBRA);
    const kit = criarEstadoKit(base, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    await kit.guardarRt({ ...RT, assinatura: null });
    kit.mudarDados((d) => { d.rede.postes = postesCertos(base); });
    expect(kit.ler().assinar).toBe(false);
    const t = textoDoDocx(kit.baixarMemorial().bytes);
    expect(t).toContain(TEXTOS_MEMORIAL.semAssinatura);
    expect(t).toContain('[PREENCHER: assinatura');
    expect(t).toContain('5b');
    expect(t).not.toContain('corrija os vermelhos');
    // com vermelho, a nota é a dos vermelhos, também com a marca
    base.marcarVao(base.ler().rede!.vaos[0].id, { tipo: null });
    const v = textoDoDocx(kit.baixarMemorial().bytes);
    expect(v).toContain(TEXTOS_MEMORIAL.naoAssinado);
    expect(v).toContain('[PREENCHER: assinatura');
  });

  it('as figuras saem do caso e a associação fica no retrato depois de soltar as imagens', async () => {
    const base = await comProjeto(DXF_OBRA);
    const kit = criarEstadoKit(base, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    expect(kit.ler().figuras.map((f) => f.numero)).toEqual([1, 2, 3]);
    // PNG mínimo: assinatura e cabeçalho IHDR de 1 x 1
    const pngMinimo = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
    kit.soltarImagens([{ nome: 'Figura 2.png', bytes: pngMinimo }]);
    expect(kit.ler().associacoes).toEqual([{ figura: 2, arquivo: 'Figura 2.png', erro: null }]);
    expect(kit.baixarFiguras().nome).toBe(`${OS} FIGURAS.kmz`);
  });
});

describe('estado da Parte 2: kit completo', { timeout: 30000 }, () => {
  const falso = new Uint8Array([1, 2, 3]);
  const memorial = pdfDeTexto([['Memorial descritivo inventado da OS 0000000001']]);

  it('a mesma imagem da planta solta duas vezes fica uma só, com o papel planta-imagem', async () => {
    const kit = criarEstadoKit(await comProjeto(DXF_OBRA), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    const nome = '0000000001 PLANTA GEORREFERENCIADA FOLHA 1.png';
    kit.soltarArquivos([{ nome, bytes: falso }]);
    kit.soltarArquivos([{ nome, bytes: new Uint8Array([9, 9]) }]);
    const soltos = kit.ler().soltos.filter((s) => s.nome === nome);
    expect(soltos).toHaveLength(1);
    expect(soltos[0].papel).toBe('planta-imagem');
  });

  it('montarKit sem a ART devolve null e a conferência tem o vermelho', async () => {
    const base = await comProjeto(DXF_OBRA);
    const kit = criarEstadoKit(base, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    kit.mudarDados((d) => { d.regional = 'LESTE'; d.rede.postes = postesCertos(base); });
    kit.soltarArquivos([
      { nome: 'memorial descritivo.pdf', bytes: memorial },
      { nome: 'cvt.pdf', bytes: falso },
      { nome: 'projeto.dwg', bytes: falso },
      { nome: 'CAD obra.pdf', bytes: falso },
      { nome: 'planta georref.dwg', bytes: falso },
      { nome: 'planta georref.pdf', bytes: falso },
      { nome: 'SOB 0000000001_Planilha Inventada_REV 09.xlsm', bytes: planilhaInventada({ linhaCabecalho: 4 }) },
      { nome: 'SOB 0000000001_Planilha Inventada_REV 09.pdf', bytes: falso },
    ]);
    expect(kit.ler().soltos.every((s) => s.papel !== null)).toBe(true);
    expect(await kit.montarKit()).toBeNull();
    const c = kit.ler().conferencia!;
    expect(c.some((i) => i.nivel === 'vermelho' && i.titulo === 'Falta: ART')).toBe(true);
    expect(kit.ler().ocupado).toBe(false);
  });

  // revisão final (I3): o vermelho que tira a assinatura também trava o kit
  it('vermelho nos dados da obra (postes que não batem) trava o "Conferir e montar o kit"', async () => {
    const base = await comProjeto(DXF_OBRA);
    const kit = criarEstadoKit(base, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    kit.mudarDados((d) => { d.regional = 'LESTE'; d.rede.postes = [{ altura: 11, daN: 300, quantidade: postesNovos(base.ler().rede!) + 1 }]; });
    expect(kit.ler().avisosDados.some((a) => a.codigo === 'POSTES_NAO_BATEM' && a.nivel === 'vermelho')).toBe(true);
    kit.soltarArquivos([{ nome: 'memorial descritivo.pdf', bytes: memorial }]);
    expect(await kit.montarKit()).toBeNull();
    expect(kit.ler().erro).toBe(TEXTOS_ESTADO_KIT.vermelhoAntesDoKit);
    expect(kit.ler().conferencia).toBeNull();
  });

  it('arquivo sem papel trava o kit até o projetista dizer o que é', async () => {
    const base = await comProjeto(DXF_OBRA);
    const kit = criarEstadoKit(base, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    kit.mudarDados((d) => { d.regional = 'LESTE'; d.rede.postes = postesCertos(base); });
    kit.soltarArquivos([{ nome: 'documento.pdf', bytes: falso }]);
    expect(kit.ler().soltos[0].papel).toBeNull();
    expect(await kit.montarKit()).toBeNull();
    expect(kit.ler().conferencia).toEqual([expect.objectContaining({ nivel: 'vermelho', titulo: TEXTOS_ESTADO_KIT.papelFaltando, arquivos: ['documento.pdf'] })]);
    kit.mudarPapel('documento.pdf', 'art');
    expect(kit.ler().soltos[0].papel).toBe('art');
    expect(kit.ler().conferencia).toBeNull();
  });

  it('tirarSolto tira só o arquivo pedido', () => {
    const kit = criarEstadoKit(criarEstado({ lerAreas: lerBase }), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    kit.soltarArquivos([
      { nome: 'SOB 0000000001_Planilha antiga.xlsm', bytes: new Uint8Array([1]) },
      { nome: 'MODELO Planilha.xlsm', bytes: new Uint8Array([2]) },
      { nome: 'ART 1.pdf', bytes: new Uint8Array([3]) },
    ]);
    kit.tirarSolto('MODELO Planilha.xlsm');
    expect(kit.ler().soltos.map((s) => s.nome)).toEqual(['SOB 0000000001_Planilha antiga.xlsm', 'ART 1.pdf']);
    expect(kit.ler().conferencia).toBeNull();
    kit.tirarSolto('não existe.pdf');
    expect(kit.ler().soltos).toHaveLength(2);
  });

  it('conferirZip (passo 8) com um zip qualquer não estoura e diz que não é zip', async () => {
    const kit = criarEstadoKit(criarEstado({ lerAreas: lerBase }), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    const itens = await kit.conferirZip(bytesDe('isto não é zip'));
    expect(itens.some((i) => i.nivel === 'vermelho')).toBe(true);
  });
});

describe('estado da Parte 2: caso salvo', () => {
  it('salvar e abrir de novo repõe dados, UC, marcas e árvores, sem amarelo', async () => {
    const base = await comProjeto(DXF_OBRA);
    const kit = criarEstadoKit(base, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    kit.mudarDados((d) => { d.interessado.nome = 'Fulano de Tal'; d.regional = 'NORTE'; });
    kit.marcarUcNoMapa();
    kit.clicarNoMapa([500300, 9500300]);
    const vao = base.ler().rede!.vaos[0].id;
    base.marcarVao(vao, { tipo: 'BT' });
    const [id] = base.adicionarFotos([{ nome: 'arvore.jpg', bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) }]);
    base.colocarArvore(id);
    base.clicarNoMapa([500040, 9500060]);
    base.mudarArvore(id, { especie: 'Mangueira' });
    const salvo = await kit.salvarCaso();
    expect(salvo.nome).toBe(`${OS}.kitambiental`);

    const base2 = await comProjeto(DXF_OBRA);
    const kit2 = criarEstadoKit(base2, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    let avisos = 0;
    kit2.aoMudar(() => { avisos++; });
    await kit2.abrirCaso(salvo.texto);
    expect(kit2.ler().erro).toBeNull();
    expect(avisos).toBe(1);
    expect(kit2.ler().dados.interessado.nome).toBe('Fulano de Tal');
    expect(kit2.ler().dados.regional).toBe('NORTE');
    expect(kit2.ler().uc?.ponto).toEqual([500300, 9500300]);
    expect(kit2.ler().avisosDados.some((a) => a.codigo === 'CASO_OUTRO_PROJETO')).toBe(false);
    expect(base2.ler().rede!.vaos.find((v) => v.id === vao)?.tipo).toBe('BT');
    expect(base2.ler().arvores).toEqual([expect.objectContaining({ id, especie: 'Mangueira', ponto: [500040, 9500060] })]);
    // a próxima foto não repete o id da árvore reposta
    expect(base2.adicionarFotos([{ nome: 'outra.jpg', bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) }])).not.toContain(id);
  });

  it('caso salvo com marca troca é aceito e volta igual (os ids não mudam)', async () => {
    const base = await comProjeto(DXF_OBRA);
    const kit = criarEstadoKit(base, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    const vao = base.ler().rede!.vaos[0].id;
    base.marcarVao(vao, { tipo: 'BT', situacao: 'troca' });
    const salvo = await kit.salvarCaso();
    expect(JSON.parse(salvo.texto).marcas[vao]).toEqual({ tipo: 'BT', situacao: 'troca' });
    const base2 = await comProjeto(DXF_OBRA);
    const kit2 = criarEstadoKit(base2, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    await kit2.abrirCaso(salvo.texto);
    expect(kit2.ler().erro).toBeNull();
    const v = base2.ler().rede!.vaos.find((x) => x.id === vao)!;
    expect(v.situacao).toBe('troca');
    expect(v.tipo).toBe('BT');
  });

  it('abrirCaso com hash diferente do projeto aberto mostra o amarelo', async () => {
    const kit = criarEstadoKit(await comProjeto(DXF_OBRA), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    const salvo = await kit.salvarCaso();
    const kit2 = criarEstadoKit(await comProjeto(obra([[0, 'POINT'], [8, 'NOTA'], [10, 500500], [20, 9500500]])), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    await kit2.abrirCaso(salvo.texto);
    const amarelo = kit2.ler().avisosDados.find((a) => a.codigo === 'CASO_OUTRO_PROJETO');
    expect(amarelo?.nivel).toBe('amarelo');
    expect(amarelo?.texto).toBe('este caso foi salvo com outro arquivo de projeto; confira a rede');
    expect(kit2.ler().erro).toBeNull();
  });

  // revisão final (I4): a liberação da etiqueta longe só volta com o mesmo arquivo de projeto
  it('abrirCaso de outro arquivo não repõe a liberação da etiqueta; com o mesmo arquivo, repõe', async () => {
    const longe = (dist: number) => dxf([
      ...lado([500010, 9500050], [500050, 9500050]), ...etiqueta([500030, 9500050]),
      [0, 'MTEXT'], [8, 'ETIQ'], [10, 500010], [20, 9500050], [1, `(1)1234/12\\P(${String(500010 + dist).padStart(7, '0')}, 9500050)`],
    ]);
    const base = await comProjeto(longe(3000));
    expect(base.ler().bloqueio?.codigo).toBe('ETIQUETA_LONGE');
    base.liberarEtiqueta(true);
    const salvo = await criarEstadoKit(base, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode }).salvarCaso();
    expect(JSON.parse(salvo.texto).liberado).toBe(true);

    const outra = await comProjeto(longe(4000));
    await criarEstadoKit(outra, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode }).abrirCaso(salvo.texto);
    expect(outra.ler().liberado).toBe(false);
    expect(outra.ler().bloqueio?.codigo).toBe('ETIQUETA_LONGE');

    const mesma = await comProjeto(longe(3000));
    await criarEstadoKit(mesma, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode }).abrirCaso(salvo.texto);
    expect(mesma.ler().liberado).toBe(true);
    expect(mesma.ler().bloqueio).toBeNull();
  });

  it('arquivo que não é caso, ou malformado por dentro, vira erro em português, sem exceção', async () => {
    const kit = criarEstadoKit(await comProjeto(DXF_OBRA), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    await expect(kit.abrirCaso('{"x": 1')).resolves.toBeUndefined();
    expect(kit.ler().erro).toBe(TEXTOS_CASO_SALVO.naoEhCaso);
    const bom = JSON.parse((await kit.salvarCaso()).texto);
    await kit.abrirCaso(JSON.stringify({ ...bom, arvores: [{ id: 1 }] }));
    expect(kit.ler().erro).toBe(TEXTOS_CASO_SALVO.naoEhCaso);
    await kit.abrirCaso(JSON.stringify({ ...bom, versao: 2 }));
    expect(kit.ler().erro).toBe(TEXTOS_CASO_SALVO.versaoNova);
  });

  it('sem projeto aberto, abrirCaso pede o projeto', async () => {
    const kit = criarEstadoKit(criarEstado({ lerAreas: lerBase }), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    await kit.abrirCaso('{}');
    expect(kit.ler().erro).toBe(TEXTOS_CASO_SALVO.semProjeto);
  });
});

// ---------- rodada 1 da revisão ----------

const planilhaComA1 = (a1: string): Uint8Array => {
  const p = lerPlanilha(planilhaInventada({ linhaCabecalho: 4 }), 'Planilha Inventada_REV 09.xlsm');
  return gravarXlsx(gravarCelulas(p.pasta, p.aba, { A1: { t: 'texto', v: a1 } }));
};
// memorial inventado com mais de 200 letras (o pdf.js só conta como texto acima disso)
const memorialInventado = (os: string): Uint8Array => pdfDeTexto([[
  'MEMORIAL DESCRITIVO INVENTADO PARA TESTE',
  `Obra da SOB ${os}, no município de Cidade Teste, para atender a unidade consumidora do interessado.`,
  'Serão construídos 100 metros de rede de média tensão com cabo inventado, em postes de concreto.',
  'Não haverá poda de árvores. Não haverá supressão de vegetação. Não haverá limpeza de faixa.',
  'A obra não está inserida em nenhuma área protegida e não haverá abertura de vias de acesso.',
]]);
const codigos = (itens: ItemConferencia[], codigo: string) => itens.filter((i) => i.codigo === codigo);

describe('estado da Parte 2: correções da revisão', { timeout: 30000 }, () => {
  it('caso com campo de tipo errado nos dados: erro em português e o estado de antes fica', async () => {
    const base = await comProjeto(DXF_OBRA);
    const kit = criarEstadoKit(base, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    kit.mudarDados((d) => { d.interessado.nome = 'Antes'; });
    const bom = JSON.parse((await kit.salvarCaso()).texto);
    for (const dados of [
      { ...bom.dados, interessado: { ...bom.dados.interessado, cep: 5 } },
      { ...bom.dados, obra: { ...bom.dados.obra, municipio: null } },
      { ...bom.dados, retirada: { ...bom.dados.retirada, metros: { MT: 'dez' } } },
      { ...bom.dados, tipoAgua: { 7: 3 } },
    ]) {
      await expect(kit.abrirCaso(JSON.stringify({ ...bom, dados: { ...dados, interessado: { ...dados.interessado, nome: 'Depois' } } }))).resolves.toBeUndefined();
      expect(kit.ler().erro).toBe(TEXTOS_CASO_SALVO.naoEhCaso);
      expect(kit.ler().dados.interessado.nome).toBe('Antes');
    }
    // o estado segue de pé: mudar os dados e a Parte 1 avisarem não estoura
    expect(() => kit.mudarDados((d) => { d.interessado.cep = '00000-000'; })).not.toThrow();
    expect(() => base.marcarVao(base.ler().rede!.vaos[0].id, { tipo: 'BT' })).not.toThrow();
  });

  it('caso com camada que o projeto aberto não tem: mensagem própria e a rede não muda', async () => {
    const base = await comProjeto(DXF_OBRA);
    const kit = criarEstadoKit(base, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    const bom = JSON.parse((await kit.salvarCaso()).texto);
    const antes = base.ler().rede;
    await kit.abrirCaso(JSON.stringify({ ...bom, camadasIncluidas: [{ camada: 'CAMADA QUE NAO EXISTE', tipo: 'MT' }] }));
    expect(kit.ler().erro).toBe(TEXTOS_CASO_SALVO.naoBate);
    expect(base.ler().rede).toBe(antes);
  });

  it('erro na conferência do passo 8 vai para o erro do retrato, sem exceção', async () => {
    const base = criarEstado({ lerAreas: lerBase });
    // -1 = não quebra; 1 = deixa passar uma leitura (o aviso de ocupado) e quebra a seguinte (dentro da conferência)
    let pular = -1;
    const quebradico: Estado = {
      ...base,
      ler: () => {
        if (pular === 0) { pular = -1; throw new Error('boom'); }
        if (pular > 0) pular--;
        return base.ler();
      },
    };
    const kit = criarEstadoKit(quebradico, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    pular = 1;
    const itens = await kit.conferirZip(montarZip([{ caminho: 'a.txt', bytes: bytesDe('x') }]));
    expect(kit.ler().erro).toBe(TEXTOS_ESTADO_KIT.conferenciaFalhou);
    expect(itens.some((i) => i.nivel === 'vermelho')).toBe(true);
    expect(kit.ler().ocupado).toBe(false);
  });

  it('passo 8 sem a OS no nome da pasta: nada de conferência de OS, só um amarelo', async () => {
    const kit = criarEstadoKit(criarEstado({ lerAreas: lerBase }), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    const zip = montarZip([
      // 10 dígitos que não são a pasta do kit não valem como OS
      { caminho: 'obra 1234567890 fotos/memorial descritivo.pdf', bytes: memorialInventado('0000000099') },
      { caminho: 'obra 1234567890 fotos/SOB 0000000099_Planilha Inventada_REV 09.xlsm', bytes: planilhaComA1('Obs:\nSOB 0000000099_PROCESSO DOCUMENTAL_REDE EM APP') },
    ]);
    const itens = await kit.conferirZip(zip);
    expect(codigos(itens, 'OS').map((i) => i.nivel)).toEqual(['amarelo']);
    expect(codigos(itens, 'OS')[0].titulo).toBe('OS do kit não conferida');
    expect(codigos(itens, 'PLANILHA_ASSUNTO').some((i) => i.nivel === 'vermelho')).toBe(false);
  });

  it('passo 8 sem caso: metros, árvores e poda saem amarelo de não conferidos, nunca verde', async () => {
    const kit = criarEstadoKit(criarEstado({ lerAreas: lerBase }), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    const pasta = '0000000001_PROCESSO DOCUMENTAL_LESTE';
    const zip = montarZip([
      { caminho: `${pasta}/MEMORIAL/0000000001 MEMORIAL DESCRITIVO.pdf`, bytes: memorialInventado('0000000001') },
      { caminho: `${pasta}/KML/0000000001 PODA.kml`, bytes: bytesDe('<kml><Document><Placemark><name>Mangueira</name><Point><coordinates>-39,-5</coordinates></Point></Placemark></Document></kml>') },
    ]);
    const itens = await kit.conferirZip(zip);
    expect(codigos(itens, 'OS').map((i) => i.nivel)).toEqual(['verde']);
    expect(codigos(itens, 'METROS').map((i) => i.nivel)).toEqual(['amarelo']);
    expect(codigos(itens, 'ARVORE').map((i) => i.nivel)).toContain('amarelo');
    // NAO_TEM fica de fora: "não haverá abertura de vias" vale sem o caso
    for (const c of ['CONTRADICAO', 'ARVORE', 'METROS']) expect(codigos(itens, c).some((i) => i.nivel === 'verde')).toBe(false);
  });

  it('UC não marcada no 5a: o assunto "UC E REDE EM ..." do kit não vira vermelho falso', async () => {
    const base = await comProjeto(DXF_OBRA);
    const kit = criarEstadoKit(base, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    kit.mudarDados((d) => { d.regional = 'LESTE'; d.rede.postes = postesCertos(base); });
    const assunto = assuntoTexto(OS, partesDoAssunto(base.ler().caso!, null, metrosDaRede(base.ler().rede!)))!;
    expect(assunto).toMatch(/_PROCESSO DOCUMENTAL_REDE EM /);
    for (const a1 of [assunto, assunto.replace('_REDE EM ', '_UC E REDE EM ')]) {
      kit.soltarArquivos([
        { nome: 'memorial descritivo.pdf', bytes: memorialInventado(OS) },
        { nome: `SOB ${OS}_Planilha Inventada_REV 09.xlsm`, bytes: planilhaComA1(`Obs:\n${a1}`) },
      ]);
      await kit.montarKit();
      // revisão final (I1): sem a UC, nem vermelho falso nem verde: amarelo
      const c = codigos(kit.ler().conferencia!, 'PLANILHA_ASSUNTO');
      expect(c.map((i) => i.nivel)).toEqual(['amarelo']);
    }
  });

  // revisão final (I1): a planilha baixada sem a UC marcada não chuta "UC fora" na A1
  it('UC não marcada no 5a: a planilha baixada deixa a A1 como estava e dá o amarelo do assunto', async () => {
    const base = await comProjeto(DXF_OBRA);
    const kit = criarEstadoKit(base, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    kit.mudarDados((d) => { d.rede.postes = postesCertos(base); });
    const vazia = planilhaInventada({ linhaCabecalho: 4 });
    await kit.carregarPlanilha(vazia, 'Planilha Inventada_REV 09.xlsm');
    const sem = kit.baixarPlanilha();
    const a1 = (b: Uint8Array) => { const p = lerPlanilha(b, 'x.xlsm'); return lerCelulas(p.pasta, p.aba).get('A1'); };
    expect(a1(sem.bytes)).toBe(a1(vazia));
    expect(sem.avisos.filter((a) => a.codigo === 'PLANILHA_ASSUNTO').map((a) => a.nivel)).toEqual(['amarelo']);
    // marcada a UC (dentro da UC Inventada), a A1 ganha o assunto com a UC
    kit.marcarUcNoMapa();
    kit.clicarNoMapa([500100, 9500080]);
    const com = kit.baixarPlanilha();
    expect(a1(com.bytes)!.split('\n').pop()).toMatch(/_PROCESSO DOCUMENTAL_UC E REDE EM /);
    expect(com.avisos.filter((a) => a.codigo === 'PLANILHA_ASSUNTO')).toEqual([]);
  });
});

// ---------- Tarefa 19: o que a tela precisa ----------

describe('estado da Parte 2: o que a tela do passo 6a e do 5a usa', () => {
  const pngMinimo = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  const solta = (nome: string) => ({ nome, bytes: pngMinimo });

  it('escolherImagem troca as imagens de duas figuras; soltar imagens de novo desfaz a troca', async () => {
    const kit = criarEstadoKit(await comProjeto(DXF_OBRA), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    kit.soltarImagens([solta('Figura 1.png'), solta('print.png')]);
    const de = () => Object.fromEntries(kit.ler().associacoes.map((a) => [a.arquivo, a.figura]));
    expect(de()).toEqual({ 'Figura 1.png': 1, 'print.png': 2 });
    kit.escolherImagem(1, 'print.png');
    expect(de()).toEqual({ 'Figura 1.png': 2, 'print.png': 1 });
    // figura sem imagem: a imagem só muda de lugar
    kit.escolherImagem(3, 'print.png');
    expect(de()).toEqual({ 'Figura 1.png': 2, 'print.png': 3 });
    // imagem que não está em figura nenhuma, ou figura que não existe: nada muda
    kit.escolherImagem(9, 'print.png');
    kit.escolherImagem(1, 'nao-existe.png');
    expect(de()).toEqual({ 'Figura 1.png': 2, 'print.png': 3 });
    kit.soltarImagens([solta('outra.png')]);
    expect(de()).toEqual({ 'Figura 1.png': 1, 'outra.png': 2, 'print.png': 3 });
  });

  it('o memorial leva a imagem para a figura escolhida', async () => {
    const base = await comProjeto(DXF_OBRA);
    const kit = criarEstadoKit(base, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    kit.soltarImagens([solta('Figura 2.png')]);
    kit.escolherImagem(1, 'Figura 2.png');
    const texto = textoDoDocx(kit.baixarMemorial().bytes);
    expect(texto).not.toContain('[PREENCHER: solte a imagem da Figura 1 no site]');
    expect(texto).toContain('[PREENCHER: solte a imagem da Figura 2 no site]');
  });

  it('baixarMemorial({ semFiguras: true }) deixa a marca de cada figura, mesmo com imagem solta', async () => {
    const kit = criarEstadoKit(await comProjeto(DXF_OBRA), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    kit.soltarImagens([solta('Figura 2.png')]);
    expect(textoDoDocx(kit.baixarMemorial({ semFiguras: true }).bytes)).toContain('[PREENCHER: solte a imagem da Figura 2 no site]');
    expect(textoDoDocx(kit.baixarMemorial().bytes)).not.toContain('[PREENCHER: solte a imagem da Figura 2 no site]');
  });

  it('cancelarUc sai do modo de clique sem mudar a UC', async () => {
    const kit = criarEstadoKit(await comProjeto(DXF_OBRA), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    kit.marcarUcNoMapa();
    kit.cancelarUc();
    expect(kit.ler().escolhendoUc).toBe(false);
    expect(kit.ler().uc).toBeNull();
    expect(kit.clicarNoMapa([500300, 9500300])).toBe(false);
  });

  it('baixarPacote: o KML e o SHP da Parte 1, agora com a camada da UC', async () => {
    const base = await comProjeto(DXF_OBRA);
    const kit = criarEstadoKit(base, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    const sem = abrirZip(kit.baixarPacote().bytes).map((a) => a.caminho);
    expect(sem.some((c) => c.includes(`/${OS} UC.`))).toBe(false);
    kit.marcarUcNoMapa();
    kit.clicarNoMapa([500300, 9500300]);
    const p = kit.baixarPacote();
    expect(p.nome).toBe(base.baixarPacote().nome);
    const com = abrirZip(p.bytes).map((a) => a.caminho);
    expect(com.length).toBeGreaterThan(sem.length);
    expect(com.filter((c) => !sem.includes(c)).every((c) => c.includes(`/${OS} UC.`))).toBe(true);
  });
});

describe('estado da Parte 2: planta (6b)', { timeout: 30000 }, () => {
  const falso = new Uint8Array([1, 2, 3]);
  const memorial = pdfDeTexto([['Memorial descritivo inventado da OS 0000000001']]);
  const MODELO = readFileSync('src/planta/modelo.qgs', 'utf8');
  const ESTADOS = JSON.parse(readFileSync('public/base/estados.json', 'utf8')) as unknown;
  const deps = { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode, lerModelo: async () => ({ modelo: MODELO, estados: ESTADOS }) };

  it('com caso pronto, o retrato traz as folhas; sem caso, null', async () => {
    const kit = criarEstadoKit(await comProjeto(DXF_OBRA), deps);
    const p = kit.ler().planta!;
    expect(p.folhas.length).toBeGreaterThanOrEqual(1);
    expect(p.folhas[0]).toMatchObject({ numero: 1, detalhe: false });
    expect(criarEstadoKit(criarEstado({ lerAreas: lerBase }), deps).ler().planta).toBeNull();
  });

  it('baixarPlanta devolve "0000000001 PLANTA.zip" com a pasta da planta dentro', async () => {
    const kit = criarEstadoKit(await comProjeto(DXF_OBRA), deps);
    const p = await kit.baixarPlanta();
    expect(p.nome).toBe('0000000001 PLANTA.zip');
    const caminhos = abrirZip(p.bytes).map((a) => a.caminho);
    expect(caminhos).toContain('0000000001 PLANTA/0000000001 PLANTA.qgz');
    expect(caminhos).toContain('0000000001 PLANTA/LEIA-ME.txt');
    expect(caminhos.some((c) => c.endsWith('.dxf'))).toBe(true);
    expect(Array.isArray(p.avisos)).toBe(true);
  });

  it('sem caso, baixarPlanta rejeita com a mensagem de sempre; lerModelo que falha rejeita em português e o estado segue', async () => {
    const vazio = criarEstadoKit(criarEstado({ lerAreas: lerBase }), deps);
    await expect(vazio.baixarPlanta()).rejects.toThrow(/Abra o projeto|projeto/i);
    const semRede = criarEstadoKit(await comProjeto(DXF_OBRA), { ...deps, lerModelo: async () => { throw new TypeError('Failed to fetch'); } });
    await expect(semRede.baixarPlanta()).rejects.toThrow(/internet/);
    await expect(semRede.baixarPlanta()).rejects.not.toThrow(/Failed to fetch/);
    expect(semRede.ler().planta).not.toBeNull(); // o painel segue funcionando
    const semModelo = criarEstadoKit(await comProjeto(DXF_OBRA), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    await expect(semModelo.baixarPlanta()).rejects.toThrow(/modelo/);
  });

  it('falha dentro do pacote da planta chega em português, com o motivo, e o estado segue', async () => {
    // uma malha de estados que não é GeoJSON de feições faz as camadas lançarem
    const kit = criarEstadoKit(await comProjeto(DXF_OBRA), { ...deps, lerModelo: async () => ({ modelo: MODELO, estados: { quebrado: true } }) });
    await expect(kit.baixarPlanta()).rejects.toThrow(/^Não consegui montar o pacote da planta: .+/);
    expect(kit.ler().planta).not.toBeNull();
  });

  it('o logo da Enel guardado volta no iniciar(); apagar guarda null; o lixo no armazém é ignorado', async () => {
    const armazem = armazemEmMemoria();
    const kit = criarEstadoKit(await comProjeto(DXF_OBRA, armazem), { ...deps, armazem });
    await kit.guardarLogoEnel(png);
    expect(kit.ler().logoEnel).toEqual(png);
    expect(armazem.dados.get('logoEnel')).toEqual(png);
    const outro = criarEstadoKit(await comProjeto(DXF_OBRA, armazem), { ...deps, armazem });
    expect(outro.ler().logoEnel).toBeNull();
    await outro.iniciar();
    expect(outro.ler().logoEnel).toEqual(png);
    await outro.guardarLogoEnel(null);
    expect(outro.ler().logoEnel).toBeNull();
    armazem.dados.set('logoEnel', { qualquer: 'coisa' });
    const terceiro = criarEstadoKit(await comProjeto(DXF_OBRA, armazem), { ...deps, armazem });
    await terceiro.iniciar();
    expect(terceiro.ler().logoEnel).toBeNull();
  });

  it('mudar o nome do cliente não recalcula as folhas; mexer na rede recalcula', async () => {
    const base = await comProjeto(DXF_OBRA);
    const kit = criarEstadoKit(base, deps);
    const antes = kit.ler().planta!;
    kit.mudarDados((d) => { d.interessado.nome = 'Fulano de Tal'; });
    expect(kit.ler().planta!.folhas).toBe(antes.folhas);
    base.marcarVao(base.ler().rede!.vaos[0].id);
    expect(kit.ler().planta!.folhas).not.toBe(antes.folhas);
  });

  it('o logo e a empresa mudam os avisos, mas não as folhas', async () => {
    const kit = criarEstadoKit(await comProjeto(DXF_OBRA), deps);
    const antes = kit.ler().planta!;
    expect(antes.avisos.some((a) => a.codigo === 'PLANTA_SEM_LOGO_ENEL')).toBe(true);
    await kit.guardarLogoEnel(png);
    const depois = kit.ler().planta!;
    expect(depois.folhas).toBe(antes.folhas);
    expect(depois.avisos.some((a) => a.codigo === 'PLANTA_SEM_LOGO_ENEL')).toBe(false);
  });

  it('o kit conferido recebe a planta do caso: com o projeto aberto o amarelo "sem caso" não sai; sem ele, sai', async () => {
    // o PDF da planta só com o título do quadro (legível): sem a planta do caso a conferência diz PLANTA_SEM_CASO
    const pagina = [{ largura: 842, altura: 1191, itens: [{ str: 'OS 0000000001 - PLANTA GEORREFERENCIADA', x: 218, y: 1106, fimDeLinha: false }, { str: 'CARACTERÍSTICAS AMBIENTAIS', x: 106, y: 220, fimDeLinha: false }] }];
    const zip = montarZip([{ caminho: '0000000001_PROCESSO DOCUMENTAL_LESTE/planta georref.pdf', bytes: new Uint8Array([1, 2, 3]) }]);
    const lerItensPdf = async () => pagina;
    const codigos = async (kit: ReturnType<typeof criarEstadoKit>) => (await kit.conferirZip(zip)).map((i) => i.codigo);
    expect(await codigos(criarEstadoKit(criarEstado({ lerAreas: lerBase }), { ...deps, lerItensPdf }))).toContain('PLANTA_SEM_CASO');
    expect(await codigos(criarEstadoKit(await comProjeto(DXF_OBRA), { ...deps, lerItensPdf }))).not.toContain('PLANTA_SEM_CASO');
  });
});

describe('estado da Parte 2: fotografia, repor e comecarOutra', { timeout: 30000 }, () => {
  const deps = { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode };
  const novoKit = async () => {
    const base = await comProjeto(DXF_OBRA);
    return { base, kit: criarEstadoKit(base, deps) };
  };
  const kmzSo = async () => {
    const e = criarEstado({ lerAreas: lerBase });
    await e.carregarKmz(bytesDe('x'), 'Areas_Rev1.kmz');
    return e;
  };

  it('fotografia sem projeto é null', async () => {
    const kit = criarEstadoKit(criarEstado({ lerAreas: lerBase }), deps);
    expect(await kit.fotografia()).toBeNull();
  });

  it('fotografia → repor num estado novo devolve o mesmo', async () => {
    const { base, kit } = await novoKit();
    kit.mudarDados((d) => {
      d.interessado = { nome: 'Fulano de Tal', endereco: 'Sítio Inventado, s/n', bairro: 'Zona rural', cep: '00000-000' };
    });
    kit.marcarUcNoMapa();
    kit.clicarNoMapa([500060, 9500080]);
    const v = base.ler().rede!.vaos[0];
    base.marcarVao(v.id, { tipo: 'BT', situacao: 'novo' });
    kit.soltarImagens([{ nome: 'Figura 1.png', bytes: new Uint8Array([1, 2]) }, { nome: 'Figura 2.png', bytes: new Uint8Array([3, 4]) }]);
    kit.escolherImagem(1, 'Figura 2.png');
    kit.soltarArquivos([{ nome: 'ART 1.pdf', bytes: new Uint8Array([9, 9]) }, { nome: 'outro.pdf', bytes: new Uint8Array([8]) }]);
    kit.mudarPapel('outro.pdf', 'cvt');

    const foto = (await kit.fotografia())!;
    expect(foto.os).toBe(OS);
    expect(foto.versao).toBe(1);
    expect(foto.projeto.nome).toBe('obra.dxf');
    expect(foto.caso.projetoHash).not.toBe('');
    expect(Math.abs(foto.guardadoEm - Date.now())).toBeLessThan(5000);

    const base2 = await kmzSo();
    const kit2 = criarEstadoKit(base2, deps);
    await kit2.repor(foto);

    const a = kit.ler(); const b = kit2.ler();
    expect(b.dados).toEqual(a.dados);
    expect(b.uc).toEqual(a.uc);
    expect(b.associacoes).toEqual(a.associacoes);
    expect(b.soltos.map((s) => [s.nome, s.papel, [...s.bytes]])).toEqual(a.soltos.map((s) => [s.nome, s.papel, [...s.bytes]]));
    expect(b.avisosDados.some((x) => x.codigo === 'CASO_OUTRO_PROJETO')).toBe(false);
    expect(base2.ler().rede!.vaos.map((x) => [x.id, x.tipo, x.situacao])).toEqual(base.ler().rede!.vaos.map((x) => [x.id, x.tipo, x.situacao]));
    expect(base2.ler().projeto?.os).toBe(OS);
  });

  it('repor com projeto que não lê rejeita e deixa a tela vazia', async () => {
    const { kit } = await novoKit();
    const foto = (await kit.fotografia())!;
    const base2 = await kmzSo();
    const kit2 = criarEstadoKit(base2, deps);
    await expect(kit2.repor({ ...foto, projeto: { nome: 'obra.dxf', bytes: bytesDe('lixo') } })).rejects.toThrow(/projeto/i);
    expect(base2.ler().projeto).toBeNull();
    expect(kit2.ler().dados).toEqual(dadosVazios());
  });

  it('repor com outra obra aberta e projeto que não lê rejeita e deixa a tela vazia', async () => {
    const { kit } = await novoKit();
    const foto = (await kit.fotografia())!;
    const { base, kit: aberto } = await novoKit();
    aberto.mudarDados((d) => { d.interessado.nome = 'Fulano de Tal'; });
    await expect(aberto.repor({ ...foto, projeto: { nome: 'obra.dxf', bytes: bytesDe('lixo') } })).rejects.toThrow(/projeto/i);
    expect(base.ler().projeto).toBeNull();
    expect(aberto.ler().dados).toEqual(dadosVazios());
  });

  it('projeto aberto pelo usuário no meio do repor: o repor desiste e não põe o guardado por cima', async () => {
    const { kit } = await novoKit();
    kit.mudarDados((d) => { d.interessado.nome = 'Guardado'; });
    kit.soltarArquivos([{ nome: 'ART 1.pdf', bytes: new Uint8Array([9]) }]);
    const foto = (await kit.fotografia())!;
    const base2 = await kmzSo();
    const kit2 = criarEstadoKit(base2, deps);
    const repondo = kit2.repor(foto);
    const dele = base2.carregarProjeto(DXF_COM_UC, 'dele.dxf', '0000000009');
    await expect(repondo).rejects.toBeInstanceOf(ReposicaoDesistida);
    await dele;
    expect(base2.ler().projeto?.os).toBe('0000000009');
    expect(kit2.ler().dados.interessado.nome).toBe('');
    expect(kit2.ler().soltos).toEqual([]);
  });

  it('projeto aberto pelo usuário enquanto o repor calcula o hash: o repor desiste', async () => {
    const { kit } = await novoKit();
    kit.mudarDados((d) => { d.interessado.nome = 'Guardado'; });
    const foto = (await kit.fotografia())!;
    const base2 = await kmzSo();
    let dele: Promise<void> | null = null;
    let soltou = false;
    let armado = false; // o carregarProjeto do repor já terminou
    // o projeto guardado já entrou e o repor pede os bytes para o hash: é aí que o usuário solta o dele
    const espiao: Estado = {
      ...base2,
      carregarProjeto: async (bytes, nome, os) => { await base2.carregarProjeto(bytes, nome, os); armado = true; },
      projetoAberto: () => {
        const r = base2.projetoAberto();
        if (armado && !soltou && r && base2.ler().projeto?.os === OS) {
          soltou = true;
          dele = base2.carregarProjeto(DXF_COM_UC, 'dele.dxf', '0000000009');
        }
        return r;
      },
    };
    const kit2 = criarEstadoKit(espiao, deps);
    await expect(kit2.repor(foto)).rejects.toBeInstanceOf(ReposicaoDesistida);
    expect(dele).not.toBeNull();
    await dele;
    expect(base2.ler().projeto?.os).toBe('0000000009');
    expect(kit2.ler().dados.interessado.nome).toBe('');
  });

  it('comecarOutra limpa a obra e mantém empresa e RT', async () => {
    const { base, kit } = await novoKit();
    await kit.guardarEmpresa(EMPRESA);
    await kit.guardarRt(RT);
    kit.mudarDados((d) => { d.interessado.nome = 'Fulano de Tal'; });
    kit.marcarUcNoMapa();
    kit.clicarNoMapa([500060, 9500080]);
    kit.soltarImagens([{ nome: 'Figura 1.png', bytes: new Uint8Array([1]) }]);
    kit.soltarArquivos([{ nome: 'ART 1.pdf', bytes: new Uint8Array([9]) }]);
    kit.comecarOutra();
    const r = kit.ler();
    expect(base.ler().projeto).toBeNull();
    expect(base.ler().base).not.toBeNull();
    expect(r.dados).toEqual(dadosVazios());
    expect(r.uc).toBeNull();
    expect(r.associacoes).toEqual([]);
    expect(r.soltos).toEqual([]);
    expect(r.conferencia).toBeNull();
    expect(r.avisosDados.some((x) => x.codigo === 'CASO_OUTRO_PROJETO')).toBe(false);
    expect(r.empresa).toEqual(EMPRESA);
    expect(r.rt).toEqual(RT);
  });
});


describe('estado: relatório do GOM', { timeout: 30000 }, () => {
  const gomFicticio = () => new Uint8Array(readFileSync(new URL('./dados/gom-ficticio.xls', import.meta.url)));

  it('carregarGom com o fictício preenche e tirarGom só apaga o orçamento', async () => {
    const kit = criarEstadoKit(await comProjeto(DXF_OBRA), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    kit.mudarDados((d) => { d.interessado.nome = 'Fulano'; d.rede.caboMT = 'X'; });
    let avisos = 0;
    kit.aoMudar(() => { avisos++; });
    kit.carregarGom(gomFicticio(), 'gom.xls');
    expect(avisos).toBe(1);
    const d = kit.ler().dados;
    expect(kit.ler().erroGom).toBeNull();
    expect(d.gom?.os).toBe('0000000001');
    expect(d.gom?.nome).toBe('gom.xls');
    expect(d.rede.caboMT).toBe('CAA 1/0 AWG');
    expect(d.rede.postes).toEqual([{ altura: 12, daN: 600, quantidade: 6 }]);
    expect(d.retirada.postes).toBe(2);
    expect(d.interessado.nome).toBe('Fulano');
    expect(kit.ler().avisosDados.some((a) => a.codigo === 'GOM_OUTRA_OS')).toBe(false);
    kit.tirarGom();
    expect(avisos).toBe(2);
    expect(kit.ler().dados.gom).toBeNull();
    expect(kit.ler().dados.rede.caboMT).toBe('CAA 1/0 AWG');
    expect(kit.ler().dados.retirada.postes).toBe(2);
  });

  it('carregarGom com bytes de html dá erroGom e não muda os dados', async () => {
    const kit = criarEstadoKit(await comProjeto(DXF_OBRA), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    kit.mudarDados((d) => { d.rede.caboMT = 'X'; });
    const antes = kit.ler().dados;
    kit.carregarGom(new TextEncoder().encode('<html><body>nada</body></html>'), 'x.xls');
    expect(kit.ler().erroGom).toBe(TEXTOS_GOM.naoEhXls);
    expect(kit.ler().dados).toBe(antes);
    kit.carregarGom(gomFicticio(), 'gom.xls');
    expect(kit.ler().erroGom).toBeNull();
  });

  it('caso salvo: sem gom abre com null; gom malformado é recusado; gom válido volta igual', async () => {
    const kit = criarEstadoKit(await comProjeto(DXF_OBRA), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    const bom = JSON.parse((await kit.salvarCaso()).texto);
    delete bom.dados.gom;
    await kit.abrirCaso(JSON.stringify(bom));
    expect(kit.ler().erro).toBeNull();
    expect(kit.ler().dados.gom).toBeNull();

    await kit.abrirCaso(JSON.stringify({ ...bom, dados: { ...bom.dados, gom: { nome: 'a', os: null, estruturas: 'x', materiais: [] } } }));
    expect(kit.ler().erro).toBe(TEXTOS_CASO_SALVO.naoEhCaso);
    await kit.abrirCaso(JSON.stringify({ ...bom, dados: { ...bom.dados, gom: { nome: 'a', os: null, estruturas: [{ apartado: 4, codigo: 'a', descricao: 'b', quantidade: 1, unidade: null }], materiais: [] } } }));
    expect(kit.ler().erro).toBe(TEXTOS_CASO_SALVO.naoEhCaso);

    kit.carregarGom(gomFicticio(), 'gom.xls');
    const esperado = kit.ler().dados.gom;
    const salvo = (await kit.salvarCaso()).texto;
    const kit2 = criarEstadoKit(await comProjeto(DXF_OBRA), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    await kit2.abrirCaso(salvo);
    expect(kit2.ler().erro).toBeNull();
    expect(kit2.ler().dados.gom).toEqual(esperado);
    expect(JSON.parse(salvo).versao).toBe(1);
  });

  it('comecarOutra limpa o erroGom da obra anterior', async () => {
    const kit = criarEstadoKit(await comProjeto(DXF_OBRA), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    kit.carregarGom(new TextEncoder().encode('<html></html>'), 'x.xls');
    expect(kit.ler().erroGom).not.toBeNull();
    kit.comecarOutra();
    expect(kit.ler().erroGom).toBeNull();
  });

  it('fotografia → repor guarda o orçamento do GOM', async () => {
    const kit = criarEstadoKit(await comProjeto(DXF_OBRA), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    kit.carregarGom(new Uint8Array(readFileSync(new URL('./dados/gom-ficticio.xls', import.meta.url))), 'gom.xls');
    const foto = (await kit.fotografia())!;
    const kit2 = criarEstadoKit(await comProjeto(DXF_OBRA), { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
    await kit2.repor(foto);
    expect(kit2.ler().dados.gom).toEqual(kit.ler().dados.gom);
    expect(kit2.ler().dados.gom?.os).toBe('0000000001');
  });
});
