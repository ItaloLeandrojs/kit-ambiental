import { describe, expect, it } from 'vitest';
import { calcularFolhas, escalaQueCabe, type EntradaFolhas } from '../src/nucleo/planta-folhas.ts';
import { distanciaDoInicio, inicioFimDaRede, interferencias } from '../src/nucleo/planta-interferencias.ts';
import { haDoTrecho } from '../src/nucleo/memorial.ts';
import { calcularCaso, type AreaConfirmada, type Caso, type Intervencao, type Trecho } from '../src/nucleo/caso.ts';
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
const base = (areas: AreaProtegida[] = []): BaseAreas =>
  ({ revisao: 'teste', data: '', areas, municipios: [area('Eusébio', ['Municípios_CE'], -5000, -5000, 5000, 5000)] });
const vao = (id: string, pts: Pt[], tipo: TipoRede | null = 'MT'): Vao => ({ id, pts, camada: 'C', tipo, situacao: 'novo', motivo: '' });
const poste = (id: string, ponto: Pt, numero: string | null, novo = true): Poste => ({ id, ponto, numero, novo, coordEscrita: null, etiqueta: null });
const redeDe = (vaos: Vao[], postes: Poste[] = []): Rede => ({ origem: 'dxf', vaos, postes });

// casos montados à mão, para controlar a posição de cada trecho
const comp = (p: Pt[]): number => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);
const trecho = (pts: Pt[], tipo: TipoRede = 'MT'): Trecho => ({ tipo, metros: comp(pts), pts, de: null, ate: null });
const iv = (a: AreaProtegida | AreaConfirmada, trechos: Trecho[], postesSemRede: Intervencao['postesSemRede'] = []): Intervencao => ({
  area: a, orgao: null, trechos, metros: { MT: 0, BT: 0, CONJ: 0 }, postesSemRede, hectares: 0,
});
const casoDe = (ivs: Intervencao[]): Caso => ({ municipio: null, litoral: false, intervencoes: ivs, proximas: [], avisos: [] });
// área pequena em volta de um trecho reto
const areaEm = (nome: string, x0: number, y0: number, x1: number, y1: number): AreaProtegida => area(nome, ['Teste'], x0 - 20, y0 - 20, x1 + 20, y1 + 20);

function entrada(rede: Rede, caso: Caso = casoDe([]), mais: Partial<EntradaFolhas> = {}): EntradaFolhas {
  return { caso, rede, uc: null, arvores: [], limpeza: [], ...mais };
}

describe('escalaQueCabe', () => {
  it('a menor escala da lista em que cabe em 170 x 212 mm', () => {
    expect(escalaQueCabe([0, 0, 340, 0])).toBe(2000);
    expect(escalaQueCabe([0, 0, 341, 0])).toBe(2500);
    expect(escalaQueCabe([0, 0, 0, 0])).toBe(1000);
  });
  it('a altura também conta', () => {
    expect(escalaQueCabe([0, 0, 10, 424])).toBe(2000);
  });
  it('acima de 1:100.000 sobe de 50.000 em 50.000', () => {
    expect(escalaQueCabe([0, 0, 60000, 60000])).toBe(400000);
    expect(escalaQueCabe([0, 0, 17000, 0])).toBe(100000);
    expect(escalaQueCabe([0, 0, 17001, 0])).toBe(150000);
  });
});

describe('calcularFolhas: folha geral', () => {
  it('rede reta de 300 m: uma folha a 1:2.000, caixa de 380 x 464 m centrada na rede, grade de 100', () => {
    const { folhas, avisos } = calcularFolhas(entrada(redeDe([vao('a', [pt(0, 0), pt(300, 0)])])));
    expect(avisos).toEqual([]);
    expect(folhas).toHaveLength(1);
    const f = folhas[0];
    expect(f).toMatchObject({ numero: 1, escala: 2000, grade: 100, detalhe: false, continuacao: false, interferencias: [] });
    expect(f.caixa[2] - f.caixa[0]).toBeCloseTo(380, 6);
    expect(f.caixa[3] - f.caixa[1]).toBeCloseTo(464, 6);
    expect((f.caixa[0] + f.caixa[2]) / 2).toBeCloseTo(X + 150, 6);
    expect((f.caixa[1] + f.caixa[3]) / 2).toBeCloseTo(Y, 6);
  });

  it('área de 100 km em volta da rede não muda a escala', () => {
    const grande = area('APA Grande', ['Teste'], -50000, -50000, 50000, 50000);
    const { folhas } = calcularFolhas(entrada(redeDe([vao('a', [pt(0, 0), pt(300, 0)])]), casoDe([iv(grande, [])])));
    expect(folhas).toHaveLength(1);
    expect(folhas[0].escala).toBe(2000);
  });

  it('área de 400 x 400 m entra inteira, a 1:2.500', () => {
    const media = area('APA Media', ['Teste'], -50, -200, 350, 200);
    const { folhas } = calcularFolhas(entrada(redeDe([vao('a', [pt(0, 0), pt(300, 0)])]), casoDe([iv(media, [])])));
    expect(folhas[0].escala).toBe(2500);
    expect(folhas[0].caixa[0]).toBeLessThanOrEqual(X - 50);
    expect(folhas[0].caixa[2]).toBeGreaterThanOrEqual(X + 350);
  });

  it('a área que passa do degrau é pulada e a seguinte, de caixa maior, ainda é tentada', () => {
    // a caixa estreita de 10 km tem menos área que a de 400 x 400 m: é tentada primeiro e fica de fora
    const estreita = area('APA Estreita', ['Teste'], -5000, -1, 5000, 1);
    const media = area('APA Media', ['Teste'], -50, -200, 350, 200);
    const { folhas } = calcularFolhas(entrada(redeDe([vao('a', [pt(0, 0), pt(300, 0)])]), casoDe([iv(estreita, []), iv(media, [])])));
    expect(folhas[0].escala).toBe(2500);
  });

  it('rede de 60 x 60 km: 1:400.000 e aviso amarelo PLANTA_ESCALA', () => {
    const { folhas, avisos } = calcularFolhas(entrada(redeDe([vao('a', [pt(0, 0), pt(60000, 0), pt(60000, 60000)])])));
    expect(folhas[0].escala).toBe(400000);
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({ nivel: 'amarelo', codigo: 'PLANTA_ESCALA' });
    expect(avisos[0].texto).toContain('400.000');
  });

  it('postes novos, UC, árvores e limpeza também entram no enquadramento; árvore sem ponto é ignorada', () => {
    const arvores: Arvore[] = [
      { id: 'a1', foto: 'a1.jpg', ponto: pt(0, 1000), especie: 'Exemplo', intervencao: 'poda' },
      { id: 'a2', foto: 'a2.jpg', ponto: null, especie: 'Exemplo', intervencao: 'poda' },
    ];
    const limpeza: Pt[][] = [[pt(900, 0), pt(1000, 0), pt(1000, 10)]];
    const e = entrada(redeDe([vao('a', [pt(0, 0), pt(300, 0)])], [poste('p1', pt(0, 0), '1'), poste('p9', pt(-200, 0), '9', false)]),
      casoDe([]), { arvores, limpeza, uc: { ponto: pt(0, -500), dentro: [], emApp: false } });
    const { folhas } = calcularFolhas(e);
    // de x = 0 a 1000 e de y = -500 a 1000: 1000 m de largura, 1500 m de altura
    expect(folhas[0].escala).toBe(10000);
    expect(folhas[0].caixa.every(Number.isFinite)).toBe(true);
  });

  it('sem nada para desenhar: nenhuma folha, sem NaN', () => {
    const arvores: Arvore[] = [{ id: 'a2', foto: 'a2.jpg', ponto: null, especie: 'Exemplo', intervencao: 'poda' }];
    expect(calcularFolhas(entrada(redeDe([]), casoDe([]), { arvores }))).toEqual({ folhas: [], avisos: [] });
    // vão novo sem tipo não é rede nova
    expect(calcularFolhas(entrada(redeDe([vao('a', [pt(0, 0), pt(10, 0)], null)]))).folhas).toEqual([]);
  });

  it('obra só de poste: 1:1.000, uma folha, sem NaN, sem UC e sem árvores', () => {
    const p = poste('p1', pt(5, 5), '1');
    const a = area('APA Exemplo', ['Teste'], -10, -10, 20, 20);
    const r = redeDe([], [p]);
    const { folhas, avisos } = calcularFolhas(entrada(r, casoDe([iv(a, [], [{ poste: p, m2: 2.856 }])])));
    expect(avisos).toEqual([]);
    expect(folhas).toHaveLength(1);
    expect(folhas[0].escala).toBe(1000);
    expect(folhas[0].caixa.every(Number.isFinite)).toBe(true);
    expect(folhas[0].interferencias).toEqual([1]);
    expect(folhas[0].grade).toBe(50);
  });
});

describe('calcularFolhas: detalhes', () => {
  // rede de 42 km em 12 x 11 km; três trechos de 30 m: dois a 200 m um do outro e um a 8 km
  const redeGrande = redeDe([vao('a', [pt(0, 0), pt(12000, 0), pt(12000, 11000), pt(0, 11000), pt(0, 5000), pt(1000, 5000)])]);
  const trechoA = trecho([pt(1000, 0), pt(1030, 0)]);
  const trechoB = trecho([pt(1230, 0), pt(1260, 0)]);
  const trechoC = trecho([pt(9260, 0), pt(9290, 0)]);
  // o caso traz o trecho C primeiro: a numeração não segue a ordem do caso
  const caso3 = (): Caso => casoDe([
    iv(areaEm('Area C', 9260, 0, 9290, 0), [trechoC]),
    iv(areaEm('Area A', 1000, 0, 1030, 0), [trechoA]),
    iv(areaEm('Area B', 1230, 0, 1260, 0), [trechoB]),
  ]);

  it('42 km: geral a 1:75.000 e dois detalhes; os dois vizinhos juntos a 1:2.000, o outro sozinho a 1:1.000', () => {
    const { folhas, avisos } = calcularFolhas(entrada(redeGrande, caso3()));
    expect(avisos).toEqual([]);
    expect(folhas.map((f) => f.numero)).toEqual([1, 2, 3]);
    expect(folhas[0]).toMatchObject({ escala: 75000, detalhe: false, grade: 5000, interferencias: [1, 2, 3] });
    expect(folhas[1]).toMatchObject({ escala: 2000, detalhe: true, interferencias: [1, 2], continuacao: false, grade: 100 });
    expect(folhas[2]).toMatchObject({ escala: 1000, detalhe: true, interferencias: [3], continuacao: false, grade: 50 });
    // o detalhe tem o tamanho de quadro da escala dele
    expect(folhas[1].caixa[2] - folhas[1].caixa[0]).toBeCloseTo(380, 6);
    expect(folhas[2].caixa[3] - folhas[2].caixa[1]).toBeCloseTo(232, 6);
    // centrado no grupo
    expect((folhas[1].caixa[0] + folhas[1].caixa[2]) / 2).toBeCloseTo(X + 1130, 6);
  });

  it('trecho de 2 m: detalhe a 1:1.000', () => {
    const t = trecho([pt(100, 0), pt(102, 0)]);
    const { folhas } = calcularFolhas(entrada(redeDe([vao('a', [pt(0, 0), pt(300, 0)])]), casoDe([iv(areaEm('A', 100, 0, 102, 0), [t])])));
    expect(folhas).toHaveLength(2);
    expect(folhas[0].escala).toBe(2000);
    expect(folhas[1]).toMatchObject({ detalhe: true, escala: 1000, interferencias: [1] });
  });

  it('trecho de 2 m com a geral já a 1:1.000: nenhum detalhe', () => {
    const t = trecho([pt(0, 0), pt(2, 0)]);
    const { folhas } = calcularFolhas(entrada(redeDe([vao('a', [pt(0, 0), pt(2, 0)])]), casoDe([iv(areaEm('A', 0, 0, 2, 0), [t])])));
    expect(folhas).toHaveLength(1);
    expect(folhas[0]).toMatchObject({ escala: 1000, detalhe: false, interferencias: [1] });
  });

  it('trecho que já mede 5 mm ou mais na geral não abre detalhe; poste também não', () => {
    const grande = trecho([pt(0, 0), pt(300, 0)]);
    const p = poste('p1', pt(10, 10), '1');
    const { folhas } = calcularFolhas(entrada(redeDe([vao('a', [pt(0, 0), pt(300, 0)])], [p]),
      casoDe([iv(areaEm('A', 0, 0, 300, 0), [grande]), iv(areaEm('B', 10, 10, 10, 10), [], [{ poste: p, m2: 2.856 }])])));
    expect(folhas).toHaveLength(1);
    expect(folhas[0].interferencias).toEqual([1, 2]);
  });

  it('APP e APA com o mesmo trecho de 2 m dão um detalhe só, com as duas interferências', () => {
    const t = trecho([pt(100, 0), pt(102, 0)]);
    const app: AreaConfirmada = { nome: 'APP EXEMPLO', tipo: 'APP', poligonos: [[retangulo(90, -10, 110, 10)]], largura: 100 };
    const { folhas } = calcularFolhas(entrada(redeDe([vao('a', [pt(0, 0), pt(300, 0)])]),
      casoDe([iv(areaEm('APA', 100, 0, 102, 0), [t]), iv(app, [t])])));
    const detalhes = folhas.filter((f) => f.detalhe);
    expect(detalhes).toHaveLength(1);
    expect(detalhes[0]).toMatchObject({ escala: 1000, interferencias: [1, 2] });
  });

  it('trecho que nem a 1:1.000 chega a 5 mm fica sozinho, mesmo ao lado de outro', () => {
    const a = trecho([pt(1000, 0), pt(1002, 0)]);
    const b = trecho([pt(1010, 0), pt(1040, 0)]);
    const { folhas } = calcularFolhas(entrada(redeGrande, casoDe([iv(areaEm('A', 1000, 0, 1002, 0), [a]), iv(areaEm('B', 1010, 0, 1040, 0), [b])])));
    const detalhes = folhas.filter((f) => f.detalhe);
    expect(detalhes.map((f) => [f.escala, f.interferencias])).toEqual([[1000, [1]], [1000, [2]]]);
  });
});

describe('interferencias', () => {
  it('rede P1 a P9 desenhada de trás para a frente: a I é a mais perto do P1; APP dentro de APA no mesmo trecho: I (APP) e II (APA)', () => {
    const postes = Array.from({ length: 9 }, (_, i) => poste(`p${i + 1}`, pt(i * 100, 0), `P${i + 1}`));
    const rede = redeDe([vao('a', [pt(800, 0), pt(400, 0)]), vao('b', [pt(400, 0), pt(0, 0)])], postes);
    const apa = area('APA Exemplo', ['Teste'], 100, -10, 300, 10);
    const outra = area('APA Outra', ['Teste'], 500, -10, 600, 10);
    const app: AreaConfirmada = { nome: 'APP DO AÇUDE EXEMPLO', tipo: 'APP', poligonos: [[retangulo(150, -10, 250, 10)]], largura: 100 };
    const caso = calcularCaso(rede, base([outra, apa]), [app]);
    const is = interferencias(caso, rede);
    expect(is.map((i) => [i.numero, i.romano, i.iv.area.nome])).toEqual([
      [1, 'I', 'APP DO AÇUDE EXEMPLO'], [2, 'II', 'APA Exemplo'], [3, 'III', 'APA Outra'],
    ]);
    expect(is[0].trecho!.metros).toBeCloseTo(100, 6);
    expect(is[1].trecho!.metros).toBeCloseTo(200, 6);
    expect(is[0].poste).toBeNull();
    expect(is[0].ha).toBeCloseTo(haDoTrecho(is[0].trecho!), 12);
    expect(is[0].ponto[0]).toBeCloseTo(X + 200, 6);
    expect(is[0].ponto[1]).toBeCloseTo(Y, 6);
    expect(is[1].ponto[0]).toBeCloseTo(X + 200, 6);
    const { folhas } = calcularFolhas({ caso, rede, uc: null, arvores: [], limpeza: [] });
    expect(folhas[0].interferencias).toEqual([1, 2, 3]);
  });

  it('o mesmo trecho em duas áreas fica seguido: APP antes, mesmo com a APA na frente no caso', () => {
    const rede = redeDe([vao('a', [pt(0, 0), pt(500, 0)])]);
    const apa = area('APA Exemplo', ['Teste'], 100, -10, 300, 10);
    const app: AreaConfirmada = { nome: 'APP EXEMPLO', tipo: 'APP', poligonos: [[retangulo(150, -10, 250, 10)]], largura: 100 };
    const meio = area('APA Meio', ['Teste'], 120, -10, 140, 10);
    const caso = calcularCaso(rede, base([apa, meio]), [app]);
    expect(interferencias(caso, rede).map((i) => i.iv.area.nome)).toEqual(['APP EXEMPLO', 'APA Exemplo', 'APA Meio']);
  });

  it('poste sem rede: ha = m2 / 10.000', () => {
    const p = poste('p1', pt(400, 300), '7');
    const rede = redeDe([vao('a', [pt(0, 0), pt(100, 0)])], [p]);
    const a = areaEm('APA Poste', 400, 300, 400, 300);
    const is = interferencias(casoDe([iv(a, [], [{ poste: p, m2: 2.856 }])]), rede);
    expect(is).toHaveLength(1);
    expect(is[0].ha).toBeCloseTo(0.0002856, 12);
    expect(is[0].trecho).toBeNull();
    expect(is[0].poste).toEqual({ poste: p, m2: 2.856 });
    expect(is[0].ponto).toEqual(p.ponto);
  });

  it('poste sem rede a menos de 5 m da rede entra pela distância na rede; a mais de 5 m vem depois de tudo', () => {
    const perto = poste('p1', pt(50, 3), '1');
    const longe = poste('p2', pt(10, 40), '2');
    const rede = redeDe([vao('a', [pt(0, 0), pt(300, 0)])], [perto, longe]);
    const caso = casoDe([
      iv(areaEm('Longe', 10, 40, 10, 40), [], [{ poste: longe, m2: 2.856 }]),
      iv(areaEm('Trecho', 100, 0, 110, 0), [trecho([pt(100, 0), pt(110, 0)])]),
      iv(areaEm('Perto', 50, 3, 50, 3), [], [{ poste: perto, m2: 2.856 }]),
    ]);
    expect(interferencias(caso, rede).map((i) => i.iv.area.nome)).toEqual(['Perto', 'Trecho', 'Longe']);
  });

  it('romanos: 1, 4, 9 e 14 são I, IV, IX e XIV', () => {
    const ivs = Array.from({ length: 14 }, (_, i) => iv(areaEm(`A${i + 1}`, i * 20, 0, i * 20 + 10, 0), [trecho([pt(i * 20, 0), pt(i * 20 + 10, 0)])]));
    const rede = redeDe([vao('a', [pt(0, 0), pt(300, 0)])]);
    const is = interferencias(casoDe(ivs), rede);
    expect(is).toHaveLength(14);
    expect([1, 4, 9, 14].map((n) => is[n - 1].romano)).toEqual(['I', 'IV', 'IX', 'XIV']);
    expect(is.map((i) => i.numero)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
  });

  it('empate de distância: vale a ordem do caso', () => {
    const rede = redeDe([vao('a', [pt(0, 0), pt(300, 0)])]);
    const t = trecho([pt(100, 0), pt(110, 0)]);
    const is = interferencias(casoDe([iv(areaEm('Primeira', 100, 0, 110, 0), [t]), iv(areaEm('Segunda', 100, 0, 110, 0), [t])]), rede);
    expect(is.map((i) => i.iv.area.nome)).toEqual(['Primeira', 'Segunda']);
  });

  it('a ordem vem do P1, mesmo que o primeiro desenhado seja o fim da rede', () => {
    const postes = [poste('a', pt(300, 0), 'P9'), poste('b', pt(0, 0), 'P1')];
    const rede = redeDe([vao('a', [pt(0, 0), pt(300, 0)])], postes);
    const caso = casoDe([iv(areaEm('Fim', 250, 0, 260, 0), [trecho([pt(250, 0), pt(260, 0)])]), iv(areaEm('Inicio', 10, 0, 20, 0), [trecho([pt(10, 0), pt(20, 0)])])]);
    expect(interferencias(caso, rede).map((i) => i.iv.area.nome)).toEqual(['Inicio', 'Fim']);
    // sem número nos postes, vale o primeiro ponto do primeiro vão
    const semNumero = redeDe([vao('a', [pt(300, 0), pt(0, 0)])], [poste('a', pt(300, 0), null)]);
    expect(interferencias(caso, semNumero).map((i) => i.iv.area.nome)).toEqual(['Fim', 'Inicio']);
  });

  it('a rede dá a volta: a distância é pela rede, não em linha reta', () => {
    // em U: o trecho B está perto do início em linha reta, mas longe pela rede
    const rede = redeDe([vao('a', [pt(0, 0), pt(0, 1000), pt(10, 1000), pt(10, 0)])]);
    const caso = casoDe([
      iv(areaEm('B', 10, 0, 10, 20), [trecho([pt(10, 20), pt(10, 0)])]),
      iv(areaEm('A', 0, 500, 0, 520), [trecho([pt(0, 500), pt(0, 520)])]),
    ]);
    expect(interferencias(caso, rede).map((i) => i.iv.area.nome)).toEqual(['A', 'B']);
  });

  it('dois pedaços de rede não ligados: numera os dois, o ligado ao início primeiro', () => {
    const rede = redeDe([vao('b', [pt(1000, 5000), pt(1100, 5000)]), vao('a', [pt(0, 0), pt(100, 0)])]);
    const caso = casoDe([
      iv(areaEm('B2', 1050, 5000, 1060, 5000), [trecho([pt(1050, 5000), pt(1060, 5000)])]),
      iv(areaEm('B1', 1010, 5000, 1020, 5000), [trecho([pt(1010, 5000), pt(1020, 5000)])]),
      iv(areaEm('A1', 50, 0, 60, 0), [trecho([pt(50, 0), pt(60, 0)])]),
    ]);
    // o primeiro vão do arquivo é o do pedaço B: é de lá que a contagem começa
    expect(interferencias(caso, rede).map((i) => i.iv.area.nome)).toEqual(['B1', 'B2', 'A1']);
    const comP1 = redeDe(rede.vaos, [poste('p1', pt(0, 0), '1')]);
    expect(interferencias(caso, comP1).map((i) => [i.numero, i.iv.area.nome])).toEqual([[1, 'A1'], [2, 'B1'], [3, 'B2']]);
  });

  // rede em U desenhada em 3 vãos, com folga entre eles (o símbolo do poste deixa um vazio no desenho)
  const emU = (folga: number): Rede => redeDe([
    vao('a', [pt(0, 0), pt(0, 1000)]),
    vao('b', [pt(folga, 1000), pt(12, 1000)]),
    vao('c', [pt(12, 1000 - folga), pt(12, 0)]),
  ]);
  const casoU = (): Caso => casoDe([
    iv(areaEm('X', 12, 20, 12, 30), [trecho([pt(12, 20), pt(12, 30)])]),
    iv(areaEm('Z', 6, 1000, 8, 1000), [trecho([pt(6, 1000), pt(8, 1000)])]),
  ]);

  it('folga de 2 m no poste: a ordem sai pela rede, não pela linha reta', () => {
    // em linha reta o X (12 m do início) está mais perto que o Z (1.000 m); pela rede é o contrário
    expect(interferencias(casoU(), emU(2)).map((i) => i.iv.area.nome)).toEqual(['Z', 'X']);
  });

  it('folga de 6 m: o pedaço continua solto e vem depois dos ligados', () => {
    const rede = emU(6);
    const caso = casoDe([
      ...casoU().intervencoes,
      iv(areaEm('W', 0, 900, 0, 910), [trecho([pt(0, 900), pt(0, 910)])]),
    ]);
    expect(interferencias(caso, rede).map((i) => i.iv.area.nome)).toEqual(['W', 'X', 'Z']);
    expect(distanciaDoInicio(rede)(pt(9, 1000)).ligado).toBe(false);
  });

  it('sem nada para numerar: lista vazia', () => {
    expect(interferencias(casoDe([]), redeDe([]))).toEqual([]);
  });
});

describe('distanciaDoInicio', () => {
  it('distância pela rede, e "ligado" só perto da rede ligada ao início', () => {
    const rede = redeDe([vao('a', [pt(0, 0), pt(100, 0), pt(100, 100)]), vao('b', [pt(500, 500), pt(600, 500)])], [poste('p1', pt(0, 0), '1')]);
    const d = distanciaDoInicio(rede);
    const noMeio = d(pt(100, 50));
    expect(noMeio.ligado).toBe(true);
    expect(noMeio.d).toBeCloseTo(150, 6);
    // 3 m ao lado da rede: ligado pela tolerância padrão de 5 m, não ligado com 1 m
    expect(d(pt(103, 50)).ligado).toBe(true);
    expect(d(pt(103, 50), 1).ligado).toBe(false);
    // pedaço de rede sem ligação com o início: linha reta
    const solto = d(pt(550, 500));
    expect(solto.ligado).toBe(false);
    expect(solto.d).toBeCloseTo(Math.hypot(550, 500), 6);
  });
});

describe('inicioFimDaRede', () => {
  const rede = (numeros: (string | null)[], novo = true): Rede => redeDe([vao('a', [pt(0, 0), pt(10, 0)])], numeros.map((n, i) => poste(`p${i}`, pt(i, 0), n, novo)));
  it('postes P2, P10 e P1 dão P1 e P10', () => {
    const r = inicioFimDaRede(rede(['P2', 'P10', 'P1']));
    expect(r?.ini.numero).toBe('P1');
    expect(r?.fim.numero).toBe('P10');
  });
  it('sem número, null; poste existente não conta', () => {
    expect(inicioFimDaRede(rede([null, '  ']))).toBeNull();
    expect(inicioFimDaRede(rede(['1', '2'], false))).toBeNull();
  });
  it('um poste numerado só: início e fim são o mesmo', () => {
    const r = inicioFimDaRede(rede(['P5']));
    expect(r?.ini).toBe(r?.fim);
  });

  // obra real de MT (27/11/2026): postes novos sem número; o início é a ponta da rede nova que encosta na existente
  const existente = (id: string, pts: Pt[]): Vao => ({ ...vao(id, pts), situacao: 'existente' });
  it('sem número: início na ponta que encosta na rede existente, fim na outra ponta', () => {
    const r = inicioFimDaRede(redeDe(
      [existente('e', [pt(-50, 0), pt(0, 0)]), vao('a', [pt(1, 0), pt(40, 0)]), vao('b', [pt(41, 1), pt(80, 0)])],
      [poste('pe', pt(0, 0), null, false), poste('p1', pt(40, 0), null), poste('p2', pt(80, 0), null)]));
    expect(r?.ini.id).toBe('pe');
    expect(r?.fim.id).toBe('p2');
  });
  it('sem número e sem poste na ponta: usa a própria ponta da rede', () => {
    const r = inicioFimDaRede(redeDe([existente('e', [pt(-50, 0), pt(0, 0)]), vao('a', [pt(0, 0), pt(40, 0)])]));
    expect(r?.ini.ponto).toEqual(pt(0, 0));
    expect(r?.fim.ponto).toEqual(pt(40, 0));
    expect(r?.ini.numero).toBeNull();
  });
  it('sem número e rede com ramal (mais de 2 pontas) ou sem ligação com a existente: null', () => {
    expect(inicioFimDaRede(redeDe([existente('e', [pt(-50, 0), pt(0, 0)]),
      vao('a', [pt(0, 0), pt(40, 0)]), vao('b', [pt(40, 0), pt(80, 0)]), vao('c', [pt(40, 0), pt(40, 40)])]))).toBeNull();
    expect(inicioFimDaRede(redeDe([vao('a', [pt(0, 0), pt(40, 0)])]))).toBeNull();
  });
});
