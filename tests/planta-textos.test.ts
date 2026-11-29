import { describe, expect, it } from 'vitest';
import { montarPlanta, nomeNaPlanta, type EntradaPlanta, type Planta } from '../src/nucleo/planta-textos.ts';
import { montarMemorial, type EntradaMemorial } from '../src/nucleo/memorial.ts';
import { textoDoDocumento } from '../src/nucleo/docx.ts';
import { calcularCaso, type AreaConfirmada, type Caso, type Intervencao, type Trecho } from '../src/nucleo/caso.ts';
import { FAIXA } from '../src/regras/faixas.ts';
import { haTexto } from '../src/nucleo/formato.ts';
import { dadosVazios, type DadosObra, type Empresa, type Imagem, type Responsavel } from '../src/nucleo/obra.ts';
import type { AreaProtegida, BaseAreas } from '../src/nucleo/areas.ts';
import type { Arvore } from '../src/nucleo/arvores.ts';
import type { Poste, Pt, Rede, TipoRede, Vao } from '../src/nucleo/tipos.ts';

// tudo inventado, em metros, perto de (500000, 9500000)
const X = 500000;
const Y = 9500000;
const pt = (x: number, y: number): Pt => [X + x, Y + y];
const retangulo = (x0: number, y0: number, x1: number, y1: number): Pt[] => [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1), pt(x0, y0)];
let seq = 0;
const area = (nome: string, pasta: string[], x0: number, y0: number, x1: number, y1: number): AreaProtegida =>
  ({ id: ++seq, nome, pasta, atributos: {}, poligonos: [[retangulo(x0, y0, x1, y1)]], linhas: [], caixa: [X + x0, Y + y0, X + x1, Y + y1] });
const base = (areas: AreaProtegida[] = [], municipio = 'Eusébio'): BaseAreas =>
  ({ revisao: 'teste', data: '', areas, municipios: [area(municipio, ['Municípios_CE'], -5000, -5000, 5000, 5000)] });
const vao = (id: string, pts: Pt[], tipo: TipoRede | null = 'MT'): Vao => ({ id, pts, camada: 'C', tipo, situacao: 'novo', motivo: '' });
const poste = (id: string, ponto: Pt, numero: string | null, novo = true): Poste => ({ id, ponto, numero, novo, coordEscrita: null, etiqueta: null });
const redeDe = (vaos: Vao[], postes: Poste[] = []): Rede => ({ origem: 'dxf', vaos, postes });

const comp = (p: Pt[]): number => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);
const trecho = (pts: Pt[], tipo: TipoRede = 'MT'): Trecho => ({ tipo, metros: comp(pts), pts, de: null, ate: null });
const iv = (a: AreaProtegida | AreaConfirmada, trechos: Trecho[], postesSemRede: Intervencao['postesSemRede'] = [], hectares = 0): Intervencao => ({
  area: a, orgao: null, trechos, metros: { MT: 0, BT: 0, CONJ: 0 }, postesSemRede, hectares,
});
const casoDe = (ivs: Intervencao[], proximas: Caso['proximas'] = [], municipio: string | null = null): Caso =>
  ({ municipio, litoral: false, intervencoes: ivs, proximas, avisos: [] });
const APP = (nome = 'APP DO AÇUDE EXEMPLO', x0 = 0, x1 = 400, aguaId?: number): AreaConfirmada =>
  ({ nome, tipo: 'APP', poligonos: [[retangulo(x0, -20, x1, 20)]], largura: 100, ...(aguaId === undefined ? {} : { aguaId }) });

const empresa: Empresa = { nome: 'Empresa Exemplo Ltda', cnpj: '00.000.000/0001-00', endereco: 'Rua Exemplo, 1', municipio: 'Cidade Exemplo', telefone: '(00) 0000-0000', email: 'contato@exemplo.com', logo: null };
const png: Imagem = { bytes: new Uint8Array([1, 2, 3]), tipo: 'png', largura: 40, altura: 20 };
const rt = (assinatura: Imagem | null = png): Responsavel => ({ nome: 'Fulano de Tal', registro: '000000', rnp: '0000000000', email: 'rt@exemplo.com', assinatura });

function dados(mudar: (d: DadosObra) => void = () => {}): DadosObra {
  const d = dadosVazios();
  d.interessado = { nome: 'Fulano de Tal', endereco: 'Sítio Exemplo, s/n', bairro: 'Zona rural', cep: '00000-000' };
  d.obra = { endereco: 'Estrada Exemplo', municipio: 'Eusébio', sed: 'SED Exemplo', alimentador: 'EXE01', csi: 'X0001', dataSob: '2026-11-03', zona: 'RURAL' };
  d.finalidade = { tipo: 'extensao', fases: null, texto: '' };
  d.rede = { caboMT: 'CAA 1/0 AWG', caboBT: 'multiplexado 35 mm²', postes: [] };
  d.retirada = { nenhuma: true, metros: {}, postes: 0 };
  mudar(d);
  return d;
}

function entrada(rede: Rede, caso: Caso, mais: Partial<EntradaPlanta> = {}): EntradaPlanta {
  return {
    caso, rede, uc: null, arvores: [], limpeza: [], os: '0000000001', base: base(), dados: dados(), empresa, rt: rt(),
    assinar: true, logoEnel: png, data: new Date(2026, 10, 19), ...mais,
  };
}

// o caso do rascunho aprovado: MT de 610 m, BT de 930 m (ligada à MT), APP no MT (70 m) e assentamento no BT (270 m)
const ASSENTAMENTO = area('ASSENTAMENTO EXEMPLO', ['Teste'], 700, 10, 970, 50);
const REDE_RASCUNHO = redeDe(
  [vao('a', [pt(0, 0), pt(610, 0)], 'MT'), vao('b', [pt(610, 0), pt(610, 30), pt(1510, 30)], 'BT')],
  [poste('p1', pt(0, 0), '1'), poste('p2', pt(610, 0), '2'), poste('p3', pt(1510, 30), '3')],
);
const CASO_RASCUNHO = casoDe([
  iv(APP('APP DO AÇUDE EXEMPLO', 100, 170), [trecho([pt(100, 0), pt(170, 0)], 'MT')]),
  iv(ASSENTAMENTO, [trecho([pt(700, 30), pt(970, 30)], 'BT')]),
]);
const LIMPEZA_90: Pt[][] = [[pt(300, -5), pt(309, -5), pt(309, 5), pt(300, 5)]]; // 9 x 10 = 90 m² e cruza o MT de x = 300 a 309
const UC_PT = pt(615, 20);

const linhasDe = (p: Planta, folha: number) => p.quadro.filter((l) => l.folha === folha);
const textos = (p: Planta, folha: number): string[] => linhasDe(p, folha).map((l) => l.texto);

describe('montarPlanta: etiquetas de interferência', () => {
  it('folha geral: INTERFERÊNCIA I, nome da área em maiúsculas e hectares', () => {
    const p = montarPlanta(entrada(REDE_RASCUNHO, CASO_RASCUNHO));
    expect(p.folhas).toHaveLength(1);
    const e = p.etiquetas.filter((x) => x.tipo === 'interferencia');
    expect(e.map((x) => x.linhas)).toEqual([
      ['INTERFERÊNCIA I', 'APP DO AÇUDE EXEMPLO', '0,0420 hectares'],
      ['INTERFERÊNCIA II', 'ASSENTAMENTO EXEMPLO', '0,0810 hectares'],
    ]);
    expect(e.map((x) => x.id)).toEqual(['1-interferencia-1', '1-interferencia-2']);
    expect(e[0].folha).toBe(1);
  });

  it('o nome vai em maiúsculas mesmo quando a base escreve em minúsculas', () => {
    const caso = casoDe([iv(area('Parque Exemplo', ['Teste'], 100, -20, 170, 20), [trecho([pt(100, 0), pt(170, 0)])])]);
    const p = montarPlanta(entrada(redeDe([vao('a', [pt(0, 0), pt(300, 0)])]), caso));
    expect(p.etiquetas.find((x) => x.tipo === 'interferencia')!.linhas[1]).toBe('PARQUE EXEMPLO');
  });

  it('folha de detalhe: a 3ª linha traz o tipo, os metros e os hectares', () => {
    // 5 km de rede: o trecho de 70 m fica com menos de 5 mm na geral e ganha folha de detalhe
    const rede = redeDe([vao('a', [pt(0, 0), pt(5000, 0)])]);
    const caso = casoDe([iv(APP('APP DO AÇUDE EXEMPLO', 2000, 2070), [trecho([pt(2000, 0), pt(2070, 0)])])]);
    const p = montarPlanta(entrada(rede, caso));
    expect(p.folhas.map((f) => f.detalhe)).toEqual([false, true]);
    const geral = p.etiquetas.find((x) => x.folha === 1 && x.tipo === 'interferencia')!;
    const detalhe = p.etiquetas.find((x) => x.folha === 2 && x.tipo === 'interferencia')!;
    expect(geral.linhas).toEqual(['INTERFERÊNCIA I']); // geral de kit com detalhe: só o número
    expect(detalhe.linhas).toEqual(['INTERFERÊNCIA I', 'APP DO AÇUDE EXEMPLO', 'MT: 70 m · 0,0420 hectares']);
    expect(detalhe.id).toBe('2-interferencia-1');
  });

  it('detalhe de rede conjugada diz CONJUGADA', () => {
    const rede = redeDe([vao('a', [pt(0, 0), pt(5000, 0)], 'CONJ')]);
    const caso = casoDe([iv(APP('APP DO AÇUDE EXEMPLO', 2000, 2070), [trecho([pt(2000, 0), pt(2070, 0)], 'CONJ')])]);
    const p = montarPlanta(entrada(rede, caso));
    expect(p.etiquetas.find((x) => x.folha === 2)!.linhas[2]).toBe('CONJUGADA: 70 m · 0,0420 hectares');
  });

  it('poste sem rede: 0,0002856 hectares na geral e no detalhe, nunca no detalhe', () => {
    const p1 = poste('p1', pt(50, 20), '3');
    const caso = casoDe([iv(APP(), [], [{ poste: p1, m2: 2.856 }], 0.0002856)]);
    const p = montarPlanta(entrada(redeDe([], [p1]), caso));
    const e = p.etiquetas.filter((x) => x.tipo === 'interferencia');
    expect(e).toHaveLength(1);
    expect(e[0].linhas).toEqual(['INTERFERÊNCIA I', 'APP DO AÇUDE EXEMPLO', '0,0002856 hectares']);
    expect(p.folhas.every((f) => !f.detalhe)).toBe(true);
  });
});

describe('montarPlanta: início, fim, UC e limpeza', () => {
  it('INÍCIO DA REDE e FIM DA REDE com a coordenada do primeiro e do último poste novo', () => {
    const p = montarPlanta(entrada(REDE_RASCUNHO, CASO_RASCUNHO));
    expect(p.etiquetas.find((x) => x.tipo === 'inicio')!.linhas).toEqual(['INÍCIO DA REDE', '(0500000, 9500000)']);
    expect(p.etiquetas.find((x) => x.tipo === 'fim')!.linhas).toEqual(['FIM DA REDE', '(0501510, 9500030)']);
    expect(p.etiquetas.find((x) => x.tipo === 'inicio')!.ponto).toEqual(pt(0, 0));
    expect(p.avisos.map((a) => a.codigo)).not.toContain('PLANTA_SEM_INICIO_FIM');
  });

  it('UC numa linha só', () => {
    const p = montarPlanta(entrada(REDE_RASCUNHO, CASO_RASCUNHO, { uc: { ponto: UC_PT, dentro: [], emApp: false } }));
    const uc = p.etiquetas.filter((x) => x.tipo === 'uc');
    expect(uc.map((x) => x.linhas)).toEqual([['UC (0500615, 9500020)']]);
    expect(p.avisos.map((a) => a.codigo)).not.toContain('PLANTA_SEM_UC');
  });

  it('limpeza: uma etiqueta no centro do polígono, com início, fim e total', () => {
    const p = montarPlanta(entrada(REDE_RASCUNHO, CASO_RASCUNHO, { limpeza: LIMPEZA_90 }));
    const l = p.etiquetas.filter((x) => x.tipo === 'limpeza');
    expect(l).toHaveLength(1);
    expect(l[0].linhas).toEqual(['LIMPEZA DE FAIXA', 'INÍCIO (0500300, 9500000)', 'FIM (0500309, 9500000)', 'TOTAL 0,0090 hectares']);
    expect(l[0].ponto[0]).toBeCloseTo(X + 304.5, 6);
    expect(l[0].ponto[1]).toBeCloseTo(Y, 6);
  });

  it('limpeza que a rede não cruza: só o nome e o total, sem início nem fim', () => {
    const longe: Pt[][] = [[pt(300, 100), pt(309, 100), pt(309, 110), pt(300, 110)]];
    const p = montarPlanta(entrada(REDE_RASCUNHO, CASO_RASCUNHO, { limpeza: longe }));
    expect(p.etiquetas.find((x) => x.tipo === 'limpeza')!.linhas).toEqual(['LIMPEZA DE FAIXA', 'TOTAL 0,0090 hectares']);
  });

  it('dois polígonos: início e fim de cada um, na ordem, e o total é a soma', () => {
    const dois: Pt[][] = [LIMPEZA_90[0], [pt(400, -5), pt(409, -5), pt(409, 5), pt(400, 5)]];
    const p = montarPlanta(entrada(REDE_RASCUNHO, CASO_RASCUNHO, { limpeza: dois }));
    expect(p.etiquetas.find((x) => x.tipo === 'limpeza')!.linhas).toEqual([
      'LIMPEZA DE FAIXA', 'INÍCIO (0500300, 9500000)', 'FIM (0500309, 9500000)',
      'INÍCIO (0500400, 9500000)', 'FIM (0500409, 9500000)', 'TOTAL 0,0180 hectares',
    ]);
  });

  it('o início da limpeza é a ponta mais perto do início da rede pela rede, mesmo com o desenho ao contrário', () => {
    const rede = redeDe([vao('a', [pt(610, 0), pt(0, 0)])], [poste('p1', pt(0, 0), '1'), poste('p2', pt(610, 0), '2')]);
    const p = montarPlanta(entrada(rede, CASO_RASCUNHO, { limpeza: LIMPEZA_90 }));
    expect(p.etiquetas.find((x) => x.tipo === 'limpeza')!.linhas.slice(1, 3)).toEqual(['INÍCIO (0500300, 9500000)', 'FIM (0500309, 9500000)']);
  });

  it('rede que começa dentro do polígono: o início é o começo da rede', () => {
    const rede = redeDe([vao('a', [pt(302, 0), pt(610, 0)])], [poste('p1', pt(302, 0), '1'), poste('p2', pt(610, 0), '2')]);
    const p = montarPlanta(entrada(rede, casoDe([]), { limpeza: LIMPEZA_90 }));
    expect(p.etiquetas.find((x) => x.tipo === 'limpeza')!.linhas.slice(1, 3)).toEqual(['INÍCIO (0500302, 9500000)', 'FIM (0500309, 9500000)']);
  });

  it('polígono com menos de 3 pontos não vale: sem etiqueta e sem linha no quadro', () => {
    const p = montarPlanta(entrada(REDE_RASCUNHO, CASO_RASCUNHO, { limpeza: [[pt(300, 0), pt(309, 0)]] }));
    expect(p.etiquetas.some((x) => x.tipo === 'limpeza')).toBe(false);
    expect(p.quadro.some((l) => l.chave === 'limpeza')).toBe(false);
  });
});

describe('montarPlanta: etiquetas em todas as folhas', () => {
  it('a etiqueta sai em toda folha cuja caixa tem o ponto, com id <folha>-<tipo>-<n>', () => {
    const rede = redeDe([vao('a', [pt(0, 0), pt(5000, 0)])], [poste('p1', pt(0, 0), '1'), poste('p2', pt(5000, 0), '2')]);
    const caso = casoDe([iv(APP('APP DO AÇUDE EXEMPLO', 2000, 2070), [trecho([pt(2000, 0), pt(2070, 0)])])]);
    const p = montarPlanta(entrada(rede, caso));
    const [geral, detalhe] = p.folhas;
    const dentro = (f: typeof geral, q: Pt) => q[0] >= f.caixa[0] && q[0] <= f.caixa[2] && q[1] >= f.caixa[1] && q[1] <= f.caixa[3];
    for (const f of p.folhas) {
      const nesta = p.etiquetas.filter((x) => x.folha === f.numero);
      expect(nesta.every((x) => dentro(f, x.ponto))).toBe(true);
    }
    expect(p.etiquetas.filter((x) => x.tipo === 'inicio').map((x) => x.id)).toEqual(['1-inicio-1']);
    // o detalhe só mostra a interferência: o início e o fim ficam longe
    expect(p.etiquetas.filter((x) => x.folha === detalhe.numero).map((x) => x.id)).toEqual(['2-interferencia-1']);
    expect(p.etiquetas.filter((x) => x.folha === geral.numero).map((x) => x.id)).toContain('1-fim-1');
  });

  it('nenhuma etiqueta tem linha vazia', () => {
    const p = montarPlanta(entrada(REDE_RASCUNHO, CASO_RASCUNHO, { limpeza: LIMPEZA_90, uc: { ponto: UC_PT, dentro: [], emApp: false } }));
    expect(p.etiquetas.length).toBeGreaterThan(5);
    for (const e of p.etiquetas) for (const l of e.linhas) expect(l.trim()).not.toBe('');
  });
});

describe('montarPlanta: quadro', () => {
  it('totais por tipo e linhas por área, com os textos, as medidas e os hectares do rascunho', () => {
    const p = montarPlanta(entrada(REDE_RASCUNHO, CASO_RASCUNHO, { limpeza: LIMPEZA_90 }));
    expect(p.quadro.map((l) => [l.texto, l.medida, l.ha])).toEqual([
      ['EXTENSÃO TOTAL DE REDE AÉREA (MT)', '610 m', '(0,3660 ha)'],
      ['EXTENSÃO TOTAL DE REDE AÉREA (BT)', '930 m', '(0,2790 ha)'],
      ['EXTENSÃO DA REDE AÉREA (MT) INSERIDA EM APP DO AÇUDE EXEMPLO', '70 m', '(0,0420 ha)'],
      ['EXTENSÃO DA REDE AÉREA (BT) INSERIDA EM ASSENTAMENTO EXEMPLO', '270 m', '(0,0810 ha)'],
      ['LIMPEZA DE FAIXA', '90 m²', '(0,0090 ha)'],
    ]);
    expect(p.quadro.map((l) => l.ordem)).toEqual([1, 2, 3, 4, 5]);
    expect(p.quadro.every((l) => l.folha === 1)).toBe(true);
    expect(p.quadro.map((l) => l.chave)).toEqual(['total-MT', 'total-BT', 'area-0-MT', 'area-1-BT', 'limpeza']);
    expect(p.quadro.map((l) => l.area)).toEqual([null, null, 'APP DO AÇUDE EXEMPLO', 'ASSENTAMENTO EXEMPLO', null]);
    expect(p.quadro.map((l) => l.tipo)).toEqual(['MT', 'BT', 'MT', 'BT', null]);
  });

  it('conjugada: EXTENSÃO TOTAL DE REDE AÉREA (CONJUGADA), depois do BT', () => {
    const rede = redeDe([vao('a', [pt(0, 0), pt(100, 0)], 'CONJ'), vao('b', [pt(0, 10), pt(50, 10)], 'BT'), vao('c', [pt(0, 20), pt(80, 20)], 'MT')]);
    const p = montarPlanta(entrada(rede, casoDe([])));
    expect(p.quadro.map((l) => [l.texto, l.medida, l.ha])).toEqual([
      ['EXTENSÃO TOTAL DE REDE AÉREA (MT)', '80 m', '(0,0480 ha)'],
      ['EXTENSÃO TOTAL DE REDE AÉREA (BT)', '50 m', '(0,0150 ha)'],
      ['EXTENSÃO TOTAL DE REDE AÉREA (CONJUGADA)', '100 m', '(0,0600 ha)'],
    ]);
  });

  it('só os tipos que existem; tipo que arredonda para 0 m não tem linha', () => {
    const rede = redeDe([vao('a', [pt(0, 0), pt(100, 0)], 'MT'), vao('b', [pt(0, 10), pt(0.3, 10)], 'BT')]);
    const p = montarPlanta(entrada(rede, casoDe([])));
    expect(p.quadro.map((l) => l.chave)).toEqual(['total-MT']);
  });

  it('o ha do total vem dos metros inteiros: 99,6 m de MT são 100 m e 0,0600 ha', () => {
    const rede = redeDe([vao('a', [pt(0, 0), pt(99.6, 0)])]);
    const p = montarPlanta(entrada(rede, casoDe([])));
    expect(p.quadro[0]).toMatchObject({ medida: '100 m', ha: '(0,0600 ha)' });
  });

  it('poste em área: POSTE INSERIDO EM <ÁREA>, 2,856 m² e (0,0002856 ha)', () => {
    const p1 = poste('p1', pt(50, 20), '3');
    const caso = casoDe([iv(APP(), [], [{ poste: p1, m2: 2.856 }], 0.0002856)]);
    const p = montarPlanta(entrada(redeDe([], [p1]), caso));
    expect(p.quadro.map((l) => [l.texto, l.medida, l.ha, l.chave, l.area, l.tipo])).toEqual([
      ['POSTE INSERIDO EM APP DO AÇUDE EXEMPLO', '2,856 m²', '(0,0002856 ha)', 'poste-0', 'APP DO AÇUDE EXEMPLO', null],
    ]);
  });

  it('dois postes na mesma área: uma linha só, com a soma', () => {
    const p1 = poste('p1', pt(50, 20), '3');
    const p2 = poste('p2', pt(60, 20), '4');
    const caso = casoDe([iv(APP(), [], [{ poste: p1, m2: 2.856 }, { poste: p2, m2: 2.856 }], 0.0005712)]);
    const p = montarPlanta(entrada(redeDe([], [p1, p2]), caso));
    expect(p.quadro.map((l) => [l.medida, l.ha])).toEqual([['5,712 m²', '(0,0005712 ha)']]);
  });

  it('folha de detalhe: os totais e só as linhas da interferência dela, com (TRECHO n)', () => {
    const rede = redeDe([vao('a', [pt(0, 0), pt(5000, 0)])]);
    const caso = casoDe([
      iv(APP('APP DO AÇUDE EXEMPLO', 2000, 2070), [trecho([pt(2000, 0), pt(2070, 0)])]),
      iv(APP('OUTRA APP EXEMPLO', 4000, 4900), [trecho([pt(4000, 0), pt(4900, 0)])]),
    ]);
    const p = montarPlanta(entrada(rede, caso, { limpeza: [[pt(100, -5), pt(109, -5), pt(109, 5), pt(100, 5)]] }));
    expect(p.folhas.map((f) => f.detalhe)).toEqual([false, true]);
    expect(p.folhas[1].interferencias).toEqual([1]);
    expect(textos(p, 1)).toEqual([
      'EXTENSÃO TOTAL DE REDE AÉREA (MT)',
      'EXTENSÃO DA REDE AÉREA (MT) INSERIDA EM APP DO AÇUDE EXEMPLO',
      'EXTENSÃO DA REDE AÉREA (MT) INSERIDA EM OUTRA APP EXEMPLO',
      'LIMPEZA DE FAIXA',
    ]);
    expect(textos(p, 2)).toEqual([
      'EXTENSÃO TOTAL DE REDE AÉREA (MT)',
      'EXTENSÃO DA REDE AÉREA (MT) INSERIDA EM APP DO AÇUDE EXEMPLO (TRECHO 2)',
    ]);
    expect(linhasDe(p, 2).map((l) => l.ordem)).toEqual([1, 2]);
    expect(linhasDe(p, 2)[1]).toMatchObject({ medida: '70 m', ha: '(0,0420 ha)', chave: 'area-0-MT' });
    // o total do detalhe é o mesmo da geral
    expect(linhasDe(p, 2)[0]).toMatchObject({ medida: '5000 m', ha: '(3,0000 ha)' });
  });

  it('o n do (TRECHO n) é o número da folha de detalhe, não o da interferência', () => {
    const rede = redeDe([vao('a', [pt(0, 0), pt(5000, 0)])]);
    const caso = casoDe([
      iv(APP('APP UM', 500, 1400), [trecho([pt(500, 0), pt(1400, 0)])]),
      iv(APP('APP DOIS', 2000, 2900), [trecho([pt(2000, 0), pt(2900, 0)])]),
      iv(APP('APP TRES', 3000, 3070), [trecho([pt(3000, 0), pt(3070, 0)])]),
    ]);
    const p = montarPlanta(entrada(rede, caso));
    expect(p.folhas.map((f) => f.detalhe)).toEqual([false, true]);
    expect(p.folhas[1].interferencias).toEqual([3]);
    expect(p.etiquetas.find((x) => x.folha === 2 && x.tipo === 'interferencia')!.linhas[0]).toBe('INTERFERÊNCIA III');
    expect(textos(p, 2)[1]).toBe('EXTENSÃO DA REDE AÉREA (MT) INSERIDA EM APP TRES (TRECHO 2)');
    expect(textos(p, 1).some((t) => t.includes('TRECHO 2'))).toBe(false);
  });

  it('duas áreas com o mesmo nome: duas linhas, nunca somadas', () => {
    const rede = redeDe([vao('a', [pt(0, 0), pt(300, 0)])]);
    const caso = casoDe([
      iv(APP('APP DO AÇUDE EXEMPLO', 10, 60), [trecho([pt(10, 0), pt(60, 0)])]),
      iv(APP('APP DO AÇUDE EXEMPLO', 100, 140), [trecho([pt(100, 0), pt(140, 0)])]),
    ]);
    const p = montarPlanta(entrada(rede, caso));
    const linhas = p.quadro.filter((l) => l.area !== null);
    expect(linhas.map((l) => [l.texto, l.medida, l.chave])).toEqual([
      ['EXTENSÃO DA REDE AÉREA (MT) INSERIDA EM APP DO AÇUDE EXEMPLO', '50 m', 'area-0-MT'],
      ['EXTENSÃO DA REDE AÉREA (MT) INSERIDA EM APP DO AÇUDE EXEMPLO', '40 m', 'area-1-MT'],
    ]);
  });

  it('rede que entra e sai 3 vezes da mesma área: 3 etiquetas e 1 linha por tipo, com a soma', () => {
    const rede = redeDe([vao('a', [pt(0, 0), pt(300, 0)])]);
    const caso = casoDe([iv(APP('APP DO AÇUDE EXEMPLO', 0, 300), [
      trecho([pt(10, 0), pt(40, 0)]), trecho([pt(100, 0), pt(130, 0)]), trecho([pt(200, 0), pt(230, 0)]),
    ])]);
    const p = montarPlanta(entrada(rede, caso));
    expect(p.etiquetas.filter((x) => x.tipo === 'interferencia')).toHaveLength(3);
    const linhas = p.quadro.filter((l) => l.area !== null);
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({ medida: '90 m', ha: '(0,0540 ha)' });
  });

  it('a mesma área com MT e BT: uma linha por tipo, na ordem MT, BT', () => {
    const rede = redeDe([vao('a', [pt(0, 0), pt(300, 0)], 'MT'), vao('b', [pt(0, 10), pt(300, 10)], 'BT')]);
    const caso = casoDe([iv(APP('APP DO AÇUDE EXEMPLO', 0, 300), [trecho([pt(100, 10), pt(150, 10)], 'BT'), trecho([pt(100, 0), pt(160, 0)], 'MT')])]);
    const p = montarPlanta(entrada(rede, caso));
    expect(p.quadro.filter((l) => l.area !== null).map((l) => [l.chave, l.medida, l.ha])).toEqual([
      ['area-0-MT', '60 m', '(0,0360 ha)'], ['area-0-BT', '50 m', '(0,0150 ha)'],
    ]);
  });
});

describe('montarPlanta: espaço do quadro', () => {
  const sete = (n: number): EntradaPlanta => {
    // n áreas de 10 m cada, coladas ao trecho (a folha geral continua a 1:2.000)
    const rede = redeDe([vao('a', [pt(0, 0), pt(n * 13, 0)])]);
    const ivs = Array.from({ length: n }, (_, k) => iv(area(`AREA ${String(k + 1).padStart(2, '0')}`, ['Teste'], k * 13, 0, k * 13 + 10, 0.001), [trecho([pt(k * 13, 0), pt(k * 13 + 10, 0)])]));
    return entrada(rede, casoDe(ivs));
  };

  it('quadro curto: letra de 2,4 mm', () => {
    const p = montarPlanta(entrada(REDE_RASCUNHO, CASO_RASCUNHO));
    expect(p.fonteQuadro).toBeCloseTo(2.4, 9);
    expect(p.avisos.map((a) => a.codigo)).not.toContain('PLANTA_QUADRO');
  });

  it('quadro mais cheio: a letra desce em passos de 0,1 mm até caber em 60 mm (8 linhas: 1,9 mm, pela altura medida no QGIS)', () => {
    const p = montarPlanta(sete(7)); // 1 total + 7 áreas
    expect(p.quadro).toHaveLength(8);
    expect(p.fonteQuadro).toBeCloseTo(1.9, 9);
    expect(p.folhas.every((f) => !f.continuacao)).toBe(true);
  });

  it('9 linhas curtas (caso real da prova no QGIS): nenhuma folha passa de 60 mm pela altura que o QGIS desenha', () => {
    // medido no PDF exportado pelo QGIS: linha de uma linha de texto e medida de duas = 2 x 1,16 x letra + 2,76 mm
    const real = (fonte: number): number => 2 * 1.16 * fonte + 2.76;
    const p = montarPlanta(sete(8)); // 1 total + 8 áreas = 9 linhas
    expect(p.quadro.filter((l) => l.folha === 1).length).toBeLessThan(9);
    expect(p.folhas.some((f) => f.continuacao)).toBe(true);
    for (const f of p.folhas) {
      const n = p.quadro.filter((l) => l.folha === f.numero).length;
      expect(n * real(p.fonteQuadro), `folha ${f.numero}: ${n} linhas com letra ${p.fonteQuadro}`).toBeLessThanOrEqual(60);
    }
    // todas as linhas continuam no quadro, uma vez cada
    expect(p.quadro).toHaveLength(9);
  });

  it('texto comprido que quebra em duas linhas ocupa mais espaço', () => {
    const nome = 'PARQUE ESTADUAL DE NOME MUITO COMPRIDO PARA QUEBRAR EM DUAS LINHAS NO QUADRO DE MEDIDAS DA PLANTA';
    const curto = montarPlanta(sete(5));
    const rede = redeDe([vao('a', [pt(0, 0), pt(65, 0)])]);
    const ivs = Array.from({ length: 5 }, (_, k) => iv(area(nome, ['Teste'], k * 13, 0, k * 13 + 10, 0.001), [trecho([pt(k * 13, 0), pt(k * 13 + 10, 0)])]));
    const comprido = montarPlanta(entrada(rede, casoDe(ivs)));
    expect(comprido.fonteQuadro).toBeLessThan(curto.fonteQuadro);
  });

  it('a fonte do projeto é uma só: a menor que alguma folha precisou', () => {
    // geral com quadro cheio e detalhe com quadro curto
    const n = 7;
    const rede = redeDe([vao('a', [pt(0, 0), pt(5000, 0)])]);
    const ivs = Array.from({ length: n }, (_, k) => iv(APP(`APP ${k + 1}`, 100 * k, 100 * k + 40), [trecho([pt(100 * k, 0), pt(100 * k + 40, 0)])]));
    const p = montarPlanta(entrada(rede, casoDe(ivs)));
    expect(p.folhas.some((f) => f.detalhe)).toBe(true);
    expect(p.fonteQuadro).toBeLessThan(2.4);
    expect(p.fonteQuadro).toBeCloseTo(1.9, 9);
  });

  it('30 áreas: folhas de continuação, amarelo PLANTA_QUADRO, e todas as áreas aparecem uma vez só', () => {
    const p = montarPlanta(sete(30));
    expect(p.fonteQuadro).toBeCloseTo(1.8, 9);
    const gerais = p.folhas.filter((f) => !f.detalhe);
    const continuacoes = p.folhas.filter((f) => f.continuacao);
    expect(continuacoes.length).toBeGreaterThanOrEqual(2);
    expect(p.folhas.slice(-continuacoes.length)).toEqual(continuacoes);
    expect(continuacoes.map((f) => f.numero)).toEqual(continuacoes.map((_, k) => p.folhas.length - continuacoes.length + k + 1));
    expect(p.avisos.filter((a) => a.codigo === 'PLANTA_QUADRO')).toHaveLength(1);
    expect(p.avisos.find((a) => a.codigo === 'PLANTA_QUADRO')!.nivel).toBe('amarelo');
    const chaves = gerais.flatMap((f) => linhasDe(p, f.numero)).filter((l) => l.chave.startsWith('area-')).map((l) => l.chave);
    expect(chaves).toHaveLength(30);
    expect(new Set(chaves).size).toBe(30);
    // a ordem recomeça em 1 em cada folha e cada folha cabe em 60 mm
    for (const f of gerais) {
      const l = linhasDe(p, f.numero);
      expect(l.map((x) => x.ordem)).toEqual(l.map((_, k) => k + 1));
    }
    // as folhas de continuação mostram o mesmo mapa (a mesma caixa e a mesma escala)
    expect(continuacoes[0].caixa).toEqual(p.folhas[0].caixa);
    expect(continuacoes[0].escala).toBe(p.folhas[0].escala);
  });

  it('as etiquetas também saem nas folhas de continuação', () => {
    const p = montarPlanta(sete(30));
    const continuacao = p.folhas.find((f) => f.continuacao)!;
    expect(p.etiquetas.filter((e) => e.folha === continuacao.numero && e.tipo === 'interferencia')).toHaveLength(30);
  });
});

describe('montarPlanta: legenda', () => {
  it('só o que existe no caso, na ordem', () => {
    const arvores: Arvore[] = [
      { id: 'a1', foto: 'a1.jpg', ponto: pt(50, 5), especie: 'Mangueira', intervencao: 'poda' },
      { id: 'a2', foto: 'a2.jpg', ponto: pt(60, 5), especie: 'Cajueiro', intervencao: 'supressao' },
    ];
    const p = montarPlanta(entrada(REDE_RASCUNHO, CASO_RASCUNHO, {
      limpeza: LIMPEZA_90, arvores, uc: { ponto: UC_PT, dentro: [], emApp: false },
    }));
    expect(p.legenda.map((l) => [l.bloco, l.nome])).toEqual([
      ['BT', 'TRECHO A CONSTRUIR BT'],
      ['MT', 'TRECHO A CONSTRUIR MT'],
      ['APP', 'ÁREA DE PRESERVAÇÃO PERMANENTE (APP)'],
      ['AREA_1', 'ÁREA PROTEGIDA'],
      ['LIMPEZA', 'LIMPEZA DE FAIXA'],
      ['FAIXA', 'REDE EM ÁREA - POLÍGONO'],
      ['PODA', 'PODA'],
      ['SUPRESSAO', 'SUPRESSÃO'],
      ['UC', 'UC'],
      ['MUNICIPIO', 'MUNICÍPIO DE EUSÉBIO'],
      ['MUNICIPIOS', 'LIMITE INTERMUNICIPAL'],
      ['ESTADOS', 'LIMITE INTERESTADUAL'],
    ]);
  });

  it('caso sem nada: só o trecho a construir e os limites que sempre existem', () => {
    const p = montarPlanta(entrada(redeDe([vao('a', [pt(0, 0), pt(300, 0)])]), casoDe([]), { dados: dados((d) => { d.obra.municipio = ''; }) }));
    expect(p.legenda.map((l) => l.bloco)).toEqual(['MT', 'MUNICIPIOS', 'ESTADOS']);
  });

  it('conjugada: TRECHO A CONSTRUIR CONJUGADA', () => {
    const p = montarPlanta(entrada(redeDe([vao('a', [pt(0, 0), pt(300, 0)], 'CONJ')]), casoDe([])));
    expect(p.legenda[0]).toEqual({ bloco: 'CONJ', nome: 'TRECHO A CONSTRUIR CONJUGADA' });
  });

  it('POSTE NOVO só em obra sem vão novo', () => {
    const p1 = poste('p1', pt(50, 20), '3');
    const so = montarPlanta(entrada(redeDe([], [p1]), casoDe([])));
    expect(so.legenda.map((l) => l.bloco)).toContain('POSTES');
    expect(so.legenda[0]).toEqual({ bloco: 'POSTES', nome: 'POSTE NOVO' });
    const com = montarPlanta(entrada(REDE_RASCUNHO, CASO_RASCUNHO));
    expect(com.legenda.map((l) => l.bloco)).not.toContain('POSTES');
  });

  it('as categorias das áreas cruzadas e próximas: em maiúsculas, sem repetir, na ordem de aparição', () => {
    const catA = { categoria: 'UC (Uso Sustentável)', esfera: 'estadual', licencia: 'X', gestor: 'Y' };
    const catB = { categoria: 'Assentamento', esfera: 'federal', licencia: 'X', gestor: 'Y' };
    const a1 = area('A1', ['Teste'], 100, -20, 170, 20);
    const a2 = area('A2', ['Teste'], 200, -20, 270, 20);
    const a3 = area('A3', ['Teste'], 300, -20, 370, 20);
    const caso = casoDe([
      { ...iv(a1, [trecho([pt(100, 0), pt(170, 0)])]), orgao: catB },
      { ...iv(a2, [trecho([pt(200, 0), pt(270, 0)])]), orgao: catA },
      { ...iv(a3, [trecho([pt(300, 0), pt(370, 0)])]), orgao: catB },
      iv(APP(), [trecho([pt(0, 0), pt(30, 0)])]),
    ], [{ area: area('A4', ['Teste'], 0, 0, 1, 1), distancia: 50 }]);
    const p = montarPlanta(entrada(redeDe([vao('a', [pt(0, 0), pt(400, 0)])]), caso));
    expect(p.legenda.filter((l) => l.bloco.startsWith('AREA_')).map((l) => [l.bloco, l.nome])).toEqual([
      ['AREA_1', 'ASSENTAMENTO'], ['AREA_2', 'UC (USO SUSTENTÁVEL)'], ['AREA_3', 'ÁREA PROTEGIDA'],
    ]);
  });

  it('RIOS / LAGOAS / AÇUDES só quando uma APP confirmada tem água', () => {
    const rede = redeDe([vao('a', [pt(0, 0), pt(300, 0)])]);
    const com = montarPlanta(entrada(rede, casoDe([iv(APP('APP DO AÇUDE EXEMPLO', 0, 300, 7), [trecho([pt(10, 0), pt(40, 0)])])])));
    expect(com.legenda.map((l) => l.bloco)).toEqual(['MT', 'APP', 'AGUA', 'FAIXA', 'MUNICIPIO', 'MUNICIPIOS', 'ESTADOS']);
    expect(com.legenda.find((l) => l.bloco === 'AGUA')!.nome).toBe('RIOS / LAGOAS / AÇUDES');
    const sem = montarPlanta(entrada(rede, casoDe([iv(APP('APP DO AÇUDE EXEMPLO', 0, 300), [trecho([pt(10, 0), pt(40, 0)])])])));
    expect(sem.legenda.map((l) => l.bloco)).not.toContain('AGUA');
  });

  it('MUNICÍPIO DE só quando o município está na base; o caso serve quando a obra não digitou', () => {
    const rede = redeDe([vao('a', [pt(0, 0), pt(300, 0)])]);
    const naoTem = montarPlanta(entrada(rede, casoDe([]), { dados: dados((d) => { d.obra.municipio = 'Outro Lugar'; }) }));
    expect(naoTem.legenda.map((l) => l.bloco)).not.toContain('MUNICIPIO');
    const doCaso = montarPlanta(entrada(rede, casoDe([], [], 'EUSEBIO'), { dados: dados((d) => { d.obra.municipio = ' '; }) }));
    expect(doCaso.legenda.find((l) => l.bloco === 'MUNICIPIO')!.nome).toBe('MUNICÍPIO DE EUSÉBIO');
  });

  it('árvore sem ponto não entra na legenda', () => {
    const arvores: Arvore[] = [{ id: 'a1', foto: 'a1.jpg', ponto: null, especie: 'Mangueira', intervencao: 'poda' }];
    const p = montarPlanta(entrada(redeDe([vao('a', [pt(0, 0), pt(300, 0)])]), casoDe([]), { arvores }));
    expect(p.legenda.map((l) => l.bloco)).not.toContain('PODA');
  });
});

describe('montarPlanta: avisos amarelos', () => {
  const rede = redeDe([vao('a', [pt(0, 0), pt(300, 0)])], [poste('p1', pt(0, 0), '1'), poste('p2', pt(300, 0), '2')]);
  const codigos = (e: EntradaPlanta): string[] => montarPlanta(e).avisos.map((a) => a.codigo);

  it('tudo certo: nenhum aviso', () => {
    expect(montarPlanta(entrada(rede, casoDe([]), { uc: { ponto: UC_PT, dentro: [], emApp: false } })).avisos).toEqual([]);
  });

  it('sem logo da Enel, sem UC, sem alimentador', () => {
    const e = entrada(rede, casoDe([]), { logoEnel: null, dados: dados((d) => { d.obra.alimentador = '  '; }) });
    expect(codigos(e)).toEqual(['PLANTA_SEM_LOGO_ENEL', 'PLANTA_SEM_UC', 'PLANTA_SEM_ALIMENTADOR']);
    expect(montarPlanta(e).avisos.every((a) => a.nivel === 'amarelo' && a.texto !== '' && a.comoCorrigir !== '')).toBe(true);
  });

  it('assinatura: com vermelho no caso (assinar falso) ou sem a imagem guardada', () => {
    const uc = { ponto: UC_PT, dentro: [], emApp: false };
    expect(codigos(entrada(rede, casoDe([]), { uc, assinar: false }))).toEqual(['PLANTA_SEM_ASSINATURA']);
    expect(codigos(entrada(rede, casoDe([]), { uc, rt: rt(null) }))).toEqual(['PLANTA_SEM_ASSINATURA']);
  });

  it('postes sem número em obra com vão novo: PLANTA_SEM_INICIO_FIM e nenhuma etiqueta de início e fim', () => {
    const semNumero = redeDe([vao('a', [pt(0, 0), pt(300, 0)])], [poste('p1', pt(0, 0), null), poste('p2', pt(300, 0), null)]);
    const p = montarPlanta(entrada(semNumero, casoDe([]), { uc: { ponto: UC_PT, dentro: [], emApp: false } }));
    expect(p.avisos.map((a) => a.codigo)).toEqual(['PLANTA_SEM_INICIO_FIM']);
    expect(p.etiquetas.some((e) => e.tipo === 'inicio' || e.tipo === 'fim')).toBe(false);
    expect(JSON.stringify(p)).not.toContain('PREENCHER');
  });

  it('o aviso da escala (da geral) continua saindo', () => {
    const longa = redeDe([vao('a', [pt(0, 0), pt(20000, 0)])], [poste('p1', pt(0, 0), '1'), poste('p2', pt(20000, 0), '2')]);
    expect(codigos(entrada(longa, casoDe([]), { uc: { ponto: UC_PT, dentro: [], emApp: false } }))).toEqual(['PLANTA_ESCALA']);
  });
});

describe('montarPlanta: obra só de poste', () => {
  it('sem UC e sem números nos postes: só os amarelos esperados e nenhuma etiqueta com linha vazia', () => {
    const p1 = poste('p1', pt(50, 20), null);
    const caso = casoDe([iv(APP(), [], [{ poste: p1, m2: 2.856 }], 0.0002856)]);
    const p = montarPlanta(entrada(redeDe([], [p1]), caso));
    expect(p.avisos.map((a) => a.codigo)).toEqual(['PLANTA_SEM_UC']);
    expect(p.etiquetas.map((e) => e.tipo)).toEqual(['interferencia']);
    for (const e of p.etiquetas) for (const l of e.linhas) expect(l.trim()).not.toBe('');
    expect(p.quadro.map((l) => l.chave)).toEqual(['poste-0']);
  });
});

describe('montarPlanta: os mesmos números do memorial', () => {
  // o caso inventado de memorial.test.ts (mesma rede MT de 300 m, mesmos postes 5, 6, 8 e 9, mesma APP), mais um trecho BT de 100 m e um assentamento
  const POSTES = [poste('p5', pt(0, 20), '5'), poste('p6', pt(10, 20), '6'), poste('p8', pt(110, 20), '8'), poste('p9', pt(300, 20), '9'), poste('p10', pt(400, 20), '10')];
  const redeMemorial = redeDe([vao('a', [pt(0, 20), pt(300, 20)], 'MT'), vao('b', [pt(300, 20), pt(400, 20)], 'BT')], POSTES);
  const appMemorial: AreaConfirmada = { nome: 'APP DO AÇUDE EXEMPLO', tipo: 'APP', poligonos: [[retangulo(10, 0, 110, 40)]], largura: 100 };
  const assent = area('ASSENTAMENTO EXEMPLO', ['Teste'], 320, 0, 390, 40);
  const casoMemorial = calcularCaso(redeMemorial, base([assent]), [appMemorial]);
  const limpeza: Pt[][] = [[pt(0, 15), pt(10, 15), pt(10, 25), pt(0, 25)]];

  it('cada medida e cada ha do quadro, e cada ha de etiqueta, aparecem no texto do memorial', () => {
    const planta = montarPlanta(entrada(redeMemorial, casoMemorial, { limpeza }));
    const d = dados((x) => { x.rede.postes = [{ altura: 11, daN: 300, quantidade: 5 }]; });
    const memorial: EntradaMemorial = {
      os: '0000000001', caso: casoMemorial, rede: redeMemorial, dados: d, empresa, rt: rt(),
      uc: null, arvores: [], limpeza, data: new Date(2026, 10, 19), assinar: true, imagens: {},
    };
    const t = textoDoDocumento(montarMemorial(memorial));
    // os dois totais por área e a limpeza existem no quadro
    expect(planta.quadro.map((l) => l.chave)).toEqual(['total-MT', 'total-BT', 'area-1-MT', 'area-0-BT', 'limpeza']);
    // área: a frase do total daquela área, com o nome dela, tem os mesmos metros e ha da linha do quadro
    const frases = t.split('\n');
    const frasesDa = (nome: string): string[] => frases.filter((f) => f.startsWith('Ao todo, o projeto possui') && f.includes(`estão inseridos em ${nome}.`));
    const tabela = t.slice(t.indexOf('EXTENSÃO TOTAL'));
    for (const l of planta.quadro) {
      const metros = l.medida.replace(/ m²?$/, '');
      const ha = l.ha.replace(/^\(|\sha\)$/g, '');
      if (l.chave === 'limpeza') {
        expect(t, l.texto).toContain(`${l.medida} (${ha} ha)`);
      } else if (l.area !== null) {
        const f = frasesDa(l.area);
        expect(f, l.texto).toHaveLength(1);
        expect(f[0], l.texto).toContain(`destes, ${metros} metros (${ha} ha) estão inseridos em ${l.area}.`);
      } else {
        // o memorial só escreve metros nos totais por tipo (tabela da extensão); o ha é metros inteiros x faixa / 10.000
        expect(tabela, l.texto).toMatch(new RegExp(`\n${metros}\n`));
        expect(ha, l.texto).toBe(haTexto((Number(metros) * FAIXA[l.tipo!]) / 10000));
      }
    }
    // e a etiqueta de cada área diz o mesmo ha da frase do total da área
    for (const e of planta.etiquetas.filter((x) => x.tipo === 'interferencia')) {
      expect(frasesDa(e.linhas[1])[0]).toContain(`(${e.linhas[2].replace(' hectares', '')} ha)`);
    }
    const etiquetasDeArea = planta.etiquetas.filter((e) => e.tipo === 'interferencia');
    expect(etiquetasDeArea).toHaveLength(2);
    const l = planta.etiquetas.find((e) => e.tipo === 'limpeza')!;
    expect(t).toContain(`${l.linhas[l.linhas.length - 1].replace(/^TOTAL /, '').replace(' hectares', '')} ha`);
  });
});

describe('nomeNaPlanta: o nome da área sem a OS na frente', () => {
  it('tira a OS (com zeros, sem zeros ou com espaços) e deixa o resto como está', () => {
    expect(nomeNaPlanta('0012345678 APP DO AÇUDE EXEMPLO', '0012345678')).toBe('APP DO AÇUDE EXEMPLO');
    expect(nomeNaPlanta('12345678 APP RIACHO', '0012345678')).toBe('APP RIACHO');
    expect(nomeNaPlanta('0098765432 - APP RIACHO', '0098765432')).toBe('APP RIACHO');
    expect(nomeNaPlanta('0098765432  APP RIACHO', '0098765432')).toBe('APP RIACHO');
    expect(nomeNaPlanta('APP DO AÇUDE EXEMPLO', '0000000001')).toBe('APP DO AÇUDE EXEMPLO');
    expect(nomeNaPlanta('0012345678', '0012345678')).toBe('0012345678');
  });
  it('etiqueta e quadro mostram o nome sem a OS; o caso segue com o nome inteiro', () => {
    const rede = redeDe([vao('a', [pt(0, 0), pt(400, 0)])]);
    const caso = casoDe([iv(APP('0000000001 APP DO AÇUDE EXEMPLO'), [trecho([pt(0, 0), pt(70, 0)])])]);
    const p = montarPlanta(entrada(rede, caso));
    expect(p.etiquetas.find((x) => x.tipo === 'interferencia')!.linhas[1]).toBe('APP DO AÇUDE EXEMPLO');
    expect(p.quadro.some((q) => q.texto.includes('APP DO AÇUDE EXEMPLO') && !q.texto.includes('0000000001'))).toBe(true);
    expect(p.quadro.every((q) => !q.texto.includes('0000000001'))).toBe(true);
    expect(caso.intervencoes[0].area.nome).toBe('0000000001 APP DO AÇUDE EXEMPLO');
  });
});
