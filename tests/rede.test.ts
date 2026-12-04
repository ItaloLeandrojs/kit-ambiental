import { describe, expect, it } from 'vitest';
import type { DxfGeo } from '../src/nucleo/dxf.ts';
import type { Feicao, Pt } from '../src/nucleo/tipos.ts';
import { camadasCandidatas, classeDoCabo, incluirCamada, marcarVao, proporRedeDxf, proporRedeKml, redeNova } from '../src/nucleo/rede.ts';

const vazio = (): DxfGeo => ({ versao: 'AC1027', linhas: [], blocos: [], textos: [], cotas: [] });
const linha = (camada: string, pts: Pt[], cor: number | null = null) => ({ camada, cor, pts });
const cota = (p1: Pt, p2: Pt, modelo: string, estilo = 'ISO-25') => ({
  camada: 'COTAS', estilo, modelo, p1, p2, medida: Math.hypot(p2[0] - p1[0], p2[1] - p1[1]),
});
const texto = (linhas: string[], ponto: Pt) => ({ camada: 'TEXTO', linhas, ponto, cor: null });

describe('proporRedeDxf: vãos e situação', () => {
  // 3 vãos MT com cota (1), 1 vão BT com texto (3), 1 vão sem etiqueta
  const d = (): DxfGeo => ({
    ...vazio(),
    linhas: [
      linha('LINHAMT', [[0, 0], [30, 0], [60, 0], [90, 0]]), // polilinha: 3 lados
      linha('LINHABT', [[0, 100], [40, 100]]),
      linha('LINHABT', [[0, 200], [40, 200]]),
      linha('RUAS', [[0, 300], [40, 300]]),
    ],
    cotas: [
      cota([0, 0], [30, 0], '(1)<>'),
      cota([60, 0], [30, 0], '(1)<>'), // pontas em ordem trocada
      cota([60, 0], [90, 0], '/1/<>'),
    ],
    textos: [texto(['(3)2AN00438'], [20, 103])],
  });

  it('cada lado vira um vão v<n>, na camada de rede, com o tipo pelo MT/BT', () => {
    const r = proporRedeDxf(d());
    expect(r.origem).toBe('dxf');
    expect(r.vaos.map((v) => [v.id, v.tipo])).toEqual([
      ['v1', 'MT'], ['v2', 'MT'], ['v3', 'MT'], ['v4', 'BT'], ['v5', 'BT'],
    ]);
    expect(r.vaos[0].pts).toEqual([[0, 0], [30, 0]]);
  });

  it('cota (1) e /1/ deixam o vão novo; texto (3) retira; sem etiqueta é existente', () => {
    const r = proporRedeDxf(d());
    expect(r.vaos.slice(0, 3).map((v) => v.situacao)).toEqual(['novo', 'novo', 'novo']);
    expect(r.vaos[3].situacao).toBe('retirado');
    expect(r.vaos[4].situacao).toBe('existente');
    expect(r.vaos[4].motivo).toBe('sem etiqueta');
  });

  it('cota de estilo "1." também marca como novo', () => {
    const g = { ...vazio(), linhas: [linha('MT', [[0, 0], [10, 0]])], cotas: [cota([0, 0], [10, 0], '<>', '1.Novo')] };
    expect(proporRedeDxf(g).vaos[0].situacao).toBe('novo');
  });

  it('cota com pontas e meio longe (20 m) não vale', () => {
    const g = { ...vazio(), linhas: [linha('MT', [[0, 0], [10, 0]])], cotas: [cota([0, 20], [10, 20], '(1)<>')] };
    expect(proporRedeDxf(g).vaos[0].situacao).toBe('existente');
  });

  it('texto de cabo a mais de 8 m ou com projeção fora do vão não vale', () => {
    const g = (t: Pt) => ({ ...vazio(), linhas: [linha('MT', [[0, 0], [10, 0]])], textos: [texto(['(1)AM035T26'], t)] });
    expect(proporRedeDxf(g([5, 7])).vaos[0].situacao).toBe('novo');
    expect(proporRedeDxf(g([5, 9])).vaos[0].situacao).toBe('existente');
    expect(proporRedeDxf(g([15, 1])).vaos[0].situacao).toBe('existente');
  });

  it('cabo com letra, número e letras (P2AN010) também é etiqueta', () => {
    const g = (t: string) => ({ ...vazio(), linhas: [linha('MT', [[0, 0], [10, 0]])], textos: [texto([t], [5, 1])] });
    expect(proporRedeDxf(g('(1)P2AN01081')).vaos[0].situacao).toBe('novo');
    expect(proporRedeDxf(g('(3)P3AN00425')).vaos[0].situacao).toBe('retirado');
    expect(proporRedeDxf(g('P3AN00425')).vaos[0].motivo).toBe('etiqueta sem prefixo');
    expect(proporRedeDxf(g('(1)PI')).vaos[0].motivo).toBe('sem etiqueta');
  });

  it('texto vai só para o vão mais perto', () => {
    const g = {
      ...vazio(),
      linhas: [linha('MT', [[0, 0], [10, 0]]), linha('BT', [[0, 4], [10, 4]])],
      textos: [texto(['(1)AM035T26'], [5, 3])],
    };
    expect(proporRedeDxf(g).vaos.map((v) => v.situacao)).toEqual(['existente', 'novo']);
  });

  it('realocado pelo prefixo (2) e /2/', () => {
    const g = {
      ...vazio(),
      linhas: [linha('MT', [[0, 0], [10, 0]]), linha('MT', [[0, 100], [10, 100]])],
      textos: [texto(['(2)3CA004'], [5, 1]), texto(['/2/AM035'], [5, 101])],
    };
    expect(proporRedeDxf(g).vaos.map((v) => v.situacao)).toEqual(['realocado', 'realocado']);
  });

  it('vão sem etiqueta e azul (cor 5) é novo, com motivo', () => {
    const g = { ...vazio(), linhas: [linha('LINHABT', [[0, 0], [10, 0]], 5), linha('LINHABT', [[10, 0], [20, 0]], 1)] };
    const r = proporRedeDxf(g);
    expect(r.vaos[0]).toMatchObject({ situacao: 'novo', motivo: 'azul, sem etiqueta' });
    expect(r.vaos[1].situacao).toBe('existente');
  });

  it('camada casa depois de tirar acento e espaço', () => {
    const g = { ...vazio(), linhas: [linha('Rede-BT', [[0, 0], [1, 0]]), linha('linha mt', [[0, 5], [1, 5]]), linha('BTX', [[0, 9], [10, 9]])] };
    expect(proporRedeDxf(g).vaos.map((v) => v.tipo)).toEqual(['BT', 'MT']);
    expect(camadasCandidatas(g)).toEqual(['BTX']);
  });
});

describe('conjugada', () => {
  it('MT e BT novos lado a lado viram um vão CONJ com a geometria do MT', () => {
    const g: DxfGeo = {
      ...vazio(),
      linhas: [linha('LINHAMT', [[0, 0], [50, 0]]), linha('LINHABT', [[0, 1], [50, 1]])],
      cotas: [cota([0, 0], [50, 0], '(1)<>'), cota([0, 1], [50, 1], '(1)<>')],
    };
    const r = proporRedeDxf(g);
    expect(r.vaos).toHaveLength(1);
    expect(r.vaos[0]).toMatchObject({ id: 'v1', tipo: 'CONJ', situacao: 'novo', pts: [[0, 0], [50, 0]] });
  });

  it('MT novo com BT existente ao lado não vira conjugada', () => {
    const g: DxfGeo = {
      ...vazio(),
      linhas: [linha('LINHAMT', [[0, 0], [50, 0]]), linha('LINHABT', [[0, 1], [50, 1]])],
      cotas: [cota([0, 0], [50, 0], '(1)<>')],
    };
    expect(proporRedeDxf(g).vaos.map((v) => v.tipo)).toEqual(['MT', 'BT']);
  });

  it('MT e BT novos afastados mais de 1,5 m ficam separados', () => {
    const g: DxfGeo = {
      ...vazio(),
      linhas: [linha('LINHAMT', [[0, 0], [50, 0]]), linha('LINHABT', [[0, 3], [50, 3]])],
      cotas: [cota([0, 0], [50, 0], '(1)<>'), cota([0, 3], [50, 3], '(1)<>')],
    };
    expect(proporRedeDxf(g).vaos.map((v) => v.tipo)).toEqual(['MT', 'BT']);
  });
});

describe('postes', () => {
  it('MTEXT (1)300/9 dá poste novo com número e coordenada escrita', () => {
    const g: DxfGeo = {
      ...vazio(),
      blocos: [
        { camada: 'POSTE', nome: 'P1', ponto: [100, 100] },
        { camada: 'POSTE-EXIST', nome: 'P1', ponto: [200, 100] },
        { camada: 'OUTRA', nome: 'X', ponto: [100, 105] },
      ],
      textos: [texto(['(1)300/9 S2N S2C', '(0469418, 9161031)', '7'], [105, 110])],
    };
    const r = proporRedeDxf(g);
    expect(r.postes).toHaveLength(2);
    expect(r.postes[0]).toEqual({
      id: 'p1', ponto: [100, 100], numero: '7', novo: true, coordEscrita: [469418, 9161031], etiqueta: [105, 110],
    });
    expect(r.postes[1]).toMatchObject({ id: 'p2', novo: false, numero: null, coordEscrita: null, etiqueta: null });
  });

  it('texto a mais de 30 m do símbolo não o torna novo (nasce outro poste no texto); número aceita P', () => {
    const g: DxfGeo = {
      ...vazio(),
      blocos: [{ camada: 'POSTES', nome: 'P', ponto: [0, 0] }],
      textos: [texto(['(1)600/12', 'P12'], [31, 0])],
    };
    const longe = proporRedeDxf(g).postes;
    expect(longe[0].novo).toBe(false);
    expect(longe).toHaveLength(2);
    expect(longe[1]).toMatchObject({ id: 'p2', ponto: [31, 0], novo: true, numero: '12', etiqueta: [31, 0] });
    g.textos[0].ponto = [29, 0];
    const perto = proporRedeDxf(g).postes;
    expect(perto).toHaveLength(1);
    expect(perto[0]).toMatchObject({ novo: true, numero: '12' });
  });

  // obra real de MT (27/11/2026): a descrição do poste termina na coordenada sem parênteses
  it('coordenada escrita sem parênteses, numa linha só dela', () => {
    const g: DxfGeo = {
      ...vazio(),
      blocos: [{ camada: 'POSTE', nome: 'P', ponto: [0, 0] }],
      textos: [texto(['(1)600/12^IMB3', '(1)TR15', '512345,9600123'], [10, 10])],
    };
    expect(proporRedeDxf(g).postes[0]).toMatchObject({ novo: true, numero: null, coordEscrita: [512345, 9600123] });
    g.textos[0].linhas = ['(1)600/12^IMB3', '0512345, 9600123'];
    expect(proporRedeDxf(g).postes[0].coordEscrita).toEqual([512345, 9600123]);
    // número solto ou par curto não é coordenada
    g.textos[0].linhas = ['(1)600/12^IMB3', '2xCONEC50,150'];
    expect(proporRedeDxf(g).postes[0].coordEscrita).toBeNull();
  });

  it('sem símbolo: o poste nasce na ponta mais perto do vão a até 30 m do texto', () => {
    const g: DxfGeo = {
      ...vazio(),
      linhas: [linha('LINHABT', [[0, 0], [50, 0]])],
      textos: [texto(['(1)300/9 S2N', '(0000001, 0000002)', 'P3'], [45, 20])],
    };
    const r = proporRedeDxf(g);
    expect(r.postes).toEqual([{ id: 'p1', ponto: [50, 0], numero: '3', novo: true, coordEscrita: [1, 2], etiqueta: [45, 20] }]);
  });

  // decisão do Italo (03/12/2026): poste pelo nome do bloco em qualquer camada; nos DXF reais da SOP os blocos de poste
  // ficam na camada da rede (LINHABT)
  it('bloco de poste pelo nome (PE, PI, ps) na camada LINHABT vira poste', () => {
    const g: DxfGeo = {
      ...vazio(),
      blocos: [
        { camada: 'LINHABT', nome: 'PE', ponto: [0, 0] },
        { camada: 'LINHABT', nome: 'PI', ponto: [40, 0] },
        { camada: 'LINHABT', nome: 'ps', ponto: [80, 0] },
      ],
    };
    expect(proporRedeDxf(g).postes.map((p) => p.ponto)).toEqual([[0, 0], [40, 0], [80, 0]]);
  });

  it('bloco que não é poste na camada LINHABT não vira poste; na camada POSTE continua valendo', () => {
    const g: DxfGeo = {
      ...vazio(),
      blocos: [
        { camada: 'LINHABT', nome: 'TE', ponto: [0, 0] },
        { camada: 'LINHABT', nome: 'amte', ponto: [10, 0] },
        { camada: 'LINHABT', nome: 'A', ponto: [20, 0] },
        { camada: 'LINHABT', nome: 'UC À IMPLANTAR 01', ponto: [30, 0] },
        { camada: 'LINHABT', nome: 'PERIGO', ponto: [40, 0] },
        { camada: 'POSTE', nome: 'X', ponto: [50, 0] },
      ],
    };
    expect(proporRedeDxf(g).postes.map((p) => p.ponto)).toEqual([[50, 0]]);
  });

  it('poste pelo nome também conta no poste a poste da camada fora do padrão', () => {
    const g: DxfGeo = {
      ...vazio(),
      blocos: [{ camada: 'LINHABT', nome: 'PE', ponto: [0, 0] }, { camada: 'LINHABT', nome: 'PI', ponto: [40, 0] }],
      linhas: [linha('CABOMT', [[2, 0], [38, 0]])],
    };
    expect(proporRedeDxf(g).vaos.map((v) => [v.camada, v.tipo, v.foraDoPadrao])).toEqual([['CABOMT', 'MT', true]]);
  });

  it('sem símbolo e sem vão a 30 m: o poste nasce no ponto do texto', () => {
    const g: DxfGeo = {
      ...vazio(),
      linhas: [linha('LINHABT', [[0, 0], [50, 0]])],
      textos: [texto(['(1)300/9 S2N'], [45, 40])],
    };
    expect(proporRedeDxf(g).postes).toHaveLength(1);
    expect(proporRedeDxf(g).postes[0]).toMatchObject({ ponto: [45, 40], novo: true });
  });
});

describe('azul solto (legenda)', () => {
  it('azul sem etiqueta que não encosta em nada não é novo', () => {
    const g: DxfGeo = { ...vazio(), linhas: [linha('LINHAMT', [[0, 0], [10, 0]], 5)] };
    expect(proporRedeDxf(g).vaos[0]).toMatchObject({ situacao: 'existente', motivo: 'azul solto, sem etiqueta (parece legenda)' });
  });

  it('azul sem etiqueta ligado a outro vão (1 m) ou a um poste (2 m) continua novo', () => {
    const g: DxfGeo = {
      ...vazio(),
      linhas: [linha('LINHAMT', [[0, 0], [10, 0]], 5), linha('LINHAMT', [[10.5, 0], [30, 0]], 1)],
    };
    expect(proporRedeDxf(g).vaos[0]).toMatchObject({ situacao: 'novo', motivo: 'azul, sem etiqueta' });
    const h: DxfGeo = {
      ...vazio(),
      linhas: [linha('LINHAMT', [[0, 0], [10, 0]], 5)],
      blocos: [{ camada: 'POSTE', nome: 'P', ponto: [11.5, 0] }],
    };
    expect(proporRedeDxf(h).vaos[0].situacao).toBe('novo');
  });
});

describe('cota casada pelo meio', () => {
  const g = (medida: number): DxfGeo => ({
    ...vazio(),
    linhas: [linha('LINHAMT', [[0, 0], [9, 0]])],
    // pontas a 11 m das do vão, mesmo comprimento
    cotas: [{ camada: 'X', estilo: '1.A', modelo: '(1)<>', p1: [0, 11], p2: [9, 11], medida }],
  });
  it('pontas longe mas meio a até 15 m e mesmo comprimento: casa', () => {
    expect(proporRedeDxf(g(9)).vaos[0].situacao).toBe('novo');
  });
  it('comprimento difere 1 m: não casa', () => {
    expect(proporRedeDxf(g(10)).vaos[0].situacao).toBe('existente');
  });
  it('vão já tomado por outra cota é pulado', () => {
    const d = g(9);
    d.cotas.push({ camada: 'X', estilo: '1.A', modelo: '(2)<>', p1: [0, 12], p2: [9, 12], medida: 9 });
    d.cotas.unshift({ camada: 'X', estilo: '1.A', modelo: '(3)<>', p1: [0, 0], p2: [9, 0], medida: 9 });
    expect(proporRedeDxf(d).vaos[0].situacao).toBe('retirado');
  });
});

describe('edição e camadas candidatas', () => {
  const base = () => proporRedeDxf({
    ...vazio(),
    linhas: [linha('MT', [[0, 0], [10, 0]]), linha('RUA', [[0, 9], [10, 9]]), linha('RUA', [[0, 20], [10, 20]])],
    cotas: [cota([0, 0], [10, 0], '(1)<>')],
  });

  it('marcarVao devolve outra rede e não muda a original', () => {
    const r = base();
    const copia = JSON.stringify(r);
    const r2 = marcarVao(r, 'v1', { situacao: 'existente' });
    expect(JSON.stringify(r)).toBe(copia);
    expect(r2.vaos[0].situacao).toBe('existente');
    expect(r2.vaos[0].tipo).toBe('MT');
    expect(marcarVao(r, 'v1', { tipo: null }).vaos[0].tipo).toBeNull();
  });

  it('marcarVao limpa vaoRetirado quando a situação deixa de ser troca', () => {
    const r = base();
    r.vaos[0] = { ...r.vaos[0], situacao: 'troca', vaoRetirado: 40 };
    expect(marcarVao(r, 'v1', { tipo: 'BT' }).vaos[0].vaoRetirado).toBe(40);
    expect(marcarVao(r, 'v1', { situacao: 'troca' }).vaos[0].vaoRetirado).toBe(40);
    const n = marcarVao(r, 'v1', { situacao: 'novo' }).vaos[0];
    expect(n.situacao).toBe('novo');
    expect(n.vaoRetirado).toBeUndefined();
  });

  it('marcarVao: vão lido como troca volta à troca com os metros da (3) lidos; sem leitura, fica sem', () => {
    const r = base();
    r.vaos[0] = { ...r.vaos[0], situacao: 'troca', vaoRetirado: 41, trocaLida: { tipo: 'MT', retirado: 41 } };
    const fora = marcarVao(r, 'v1', { situacao: 'existente' });
    expect(fora.vaos[0].vaoRetirado).toBeUndefined();
    expect(marcarVao(fora, 'v1', { situacao: 'troca' }).vaos[0]).toMatchObject({ situacao: 'troca', vaoRetirado: 41 });
    expect(marcarVao(base(), 'v1', { situacao: 'troca' }).vaos[0].vaoRetirado).toBeUndefined();
  });

  it('redeNova só devolve novo com tipo', () => {
    const r = base();
    expect(redeNova(r).map((v) => v.id)).toEqual(['v1']);
    expect(redeNova(marcarVao(r, 'v1', { tipo: null }))).toEqual([]);
  });

  it('camadasCandidatas lista as outras camadas; incluirCamada as traz com o tipo', () => {
    const g: DxfGeo = {
      ...vazio(),
      linhas: [linha('MT', [[0, 0], [10, 0]]), linha('RUA', [[10, 0.5], [20, 0.5]], 5)],
    };
    expect(camadasCandidatas(g)).toEqual(['RUA']);
    const r = incluirCamada(proporRedeDxf(g), g, 'RUA', 'BT');
    expect(r.vaos.map((v) => [v.id, v.camada, v.tipo, v.situacao])).toEqual([
      ['v1', 'MT', 'MT', 'existente'],
      ['v2', 'RUA', 'BT', 'novo'],
    ]);
  });
});

describe('proporRedeKml', () => {
  const f = (pasta: string[], nome: string, geometrias: Feicao['geometrias']): Feicao => ({ pasta, nome, atributos: {}, geometrias });
  it('cada linha vira vão novo; tipo pelo nome ou pasta; POSTE vira poste novo', () => {
    const r = proporRedeKml([
      f(['REDE CONJUGADA'], 'Trecho 1', [{ t: 'linha', pts: [[0, 0], [10, 0], [20, 0]] }]),
      f(['PROJETO'], 'MT-BT 2', [{ t: 'linha', pts: [[0, 5], [10, 5]] }]),
      f([], 'Rede MT', [{ t: 'linha', pts: [[0, 9], [10, 9]] }]),
      f(['X'], 'ramal BT', [{ t: 'linha', pts: [[0, 12], [10, 12]] }]),
      f(['X'], 'qualquer', [{ t: 'linha', pts: [[0, 15], [10, 15]] }]),
      f(['X'], 'POSTE 1', [{ t: 'ponto', p: [3, 3] }]),
      f(['X'], 'sem nada', [{ t: 'ponto', p: [4, 4] }]),
    ]);
    expect(r.origem).toBe('kml');
    expect(r.vaos.map((v) => [v.tipo, v.situacao])).toEqual([
      ['CONJ', 'novo'], ['CONJ', 'novo'], ['MT', 'novo'], ['BT', 'novo'], [null, 'novo'],
    ]);
    expect(r.vaos[0].pts).toHaveLength(3);
    expect(r.postes).toEqual([{ id: 'p1', ponto: [3, 3], numero: null, novo: true, coordEscrita: null, etiqueta: null }]);
  });

  it('_ e - viram espaço: pastas rede_mt e 0000000001_rede_bt dão MT e BT', () => {
    const r = proporRedeKml([
      f(['rede_mt'], '', [{ t: 'linha', pts: [[0, 0], [10, 0]] }]),
      f(['0000000001_rede_bt'], '', [{ t: 'linha', pts: [[0, 5], [10, 5]] }]),
      f(['rede-conjugada'], '', [{ t: 'linha', pts: [[0, 9], [10, 9]] }]),
      f(['rede_mt_bt'], '', [{ t: 'linha', pts: [[0, 12], [10, 12]] }]),
      f(['admt'], '', [{ t: 'linha', pts: [[0, 15], [10, 15]] }]),
    ]);
    expect(r.vaos.map((v) => v.tipo)).toEqual(['MT', 'BT', 'CONJ', 'CONJ', null]);
  });

  it('ponto sem nome vira poste novo a confirmar; ponto com outro nome continua fora', () => {
    const r = proporRedeKml([
      f(['0000000001_poste_e_trafo'], '', [{ t: 'ponto', p: [1, 1] }]),
      f(['X'], '  ', [{ t: 'ponto', p: [2, 2] }]),
      f(['X'], 'P7', [{ t: 'ponto', p: [3, 3] }]),
      f(['X'], 'POSTE 1', [{ t: 'ponto', p: [4, 4] }]),
    ]);
    expect(r.postes.map((p) => [p.ponto, p.novo, p.aConfirmar ?? false])).toEqual([
      [[1, 1], true, true], [[2, 2], true, true], [[4, 4], true, false],
    ]);
  });
});

describe('extensão do vão pela etiqueta do cabo (obra real de MT, 27/11/2026)', () => {
  // (1)P2AN01040 = cabo P2AN010, vão de 40 m; o desenho mede 38,8 m
  const d = (etiquetas: string[]): DxfGeo => ({
    ...vazio(),
    linhas: [linha('LINHAMT', [[0, 0], [38.8, 0]]), linha('LINHABT', [[0, 100], [16.3, 100]])],
    textos: etiquetas.map((t, i) => texto([t], i === 0 ? [19, 2] : [8, 101])),
  });

  it('o número depois do código do cabo é a extensão do vão', () => {
    const cases: [string, string, number][] = [
      ['(1)P2AN01040', '(1)AM035T22', 40], ['(1)P2AN010100', '(3)2AN00438', 100],
    ];
    for (const [mt, bt, m] of cases) {
      const r = proporRedeDxf(d([mt, bt]));
      expect(r.vaos[0].vaoEtiqueta).toBe(m);
      expect(r.vaos[1].vaoEtiqueta).toBe(bt === '(1)AM035T22' ? 22 : 38);
    }
  });

  it('sem número depois do cabo, ou sem o prefixo (1)/(2)/(3), não há extensão escrita', () => {
    const r = proporRedeDxf(d(['(1)P2AN010', 'P3AN00425']));
    expect(r.vaos[0].vaoEtiqueta).toBeUndefined();
    expect(r.vaos[1].vaoEtiqueta).toBeUndefined();
  });

  it('a cota decide a situação, mas a extensão vem da etiqueta do mesmo vão', () => {
    const g = d(['(2)P2AN01040']);
    g.cotas = [cota([0, 0], [38.8, 0], '(1)<>')];
    const v = proporRedeDxf(g).vaos[0];
    expect(v.situacao).toBe('novo');
    expect(v.vaoEtiqueta).toBe(40);
  });

  it('marcarVao mantém a extensão escrita', () => {
    const r = marcarVao(proporRedeDxf(d(['(2)P2AN01040'])), 'v1', { situacao: 'novo' });
    expect(r.vaos[0].vaoEtiqueta).toBe(40);
  });
});

describe('situação do vão: todas as etiquetas, classe do cabo e cor da camada (02/12/2026)', () => {
  it('(3) e (1) no mesmo vão viram troca, com os metros dos dois', () => {
    const g: DxfGeo = {
      ...vazio(),
      linhas: [linha('LINHABT', [[0, 0], [40, 0]])],
      textos: [texto(['(3)4AN00440'], [20, 1]), texto(['(1)AM050T40'], [20, -1])],
    };
    const r = proporRedeDxf(g);
    expect(r.vaos[0]).toMatchObject({ situacao: 'troca', vaoEtiqueta: 40, vaoRetirado: 40 });
    expect(r.vaos[0].motivo).toBe('troca: (3)4AN00440 → (1)AM050T40');
    expect(redeNova(r)).toEqual([]);
  });

  it('(1) e (3) com metros que não casam: novo pela (1), a (3) é de outro vão', () => {
    const g: DxfGeo = {
      ...vazio(),
      linhas: [linha('LINHABT', [[0, 0], [28, 0]])],
      textos: [texto(['(1)AM035T29'], [14, 2]), texto(['(3)2AN00438'], [14, -7])],
    };
    const v = proporRedeDxf(g).vaos[0];
    expect(v.situacao).toBe('novo');
    expect(v.vaoEtiqueta).toBe(29);
    expect(v.vaoRetirado).toBeUndefined();
  });

  it('(1) 40 m e (3) 41 m casam pela folga: troca', () => {
    const g: DxfGeo = {
      ...vazio(),
      linhas: [linha('LINHABT', [[0, 0], [40, 0]])],
      textos: [texto(['(3)4AN00441'], [20, 1]), texto(['(1)AM050T40'], [20, -1])],
    };
    expect(proporRedeDxf(g).vaos[0]).toMatchObject({ situacao: 'troca', vaoEtiqueta: 40, vaoRetirado: 41 });
  });

  it('etiqueta de MT vai para a linha MT mesmo com a BT mais perto', () => {
    const g: DxfGeo = {
      ...vazio(),
      linhas: [linha('LINHAMT', [[0, 0], [40, 0]]), linha('LINHABT', [[0, 1], [40, 1]])],
      textos: [texto(['(1)P3AN26640'], [20, 1.5])],
    };
    expect(proporRedeDxf(g).vaos.map((v) => [v.tipo, v.situacao])).toEqual([['MT', 'novo'], ['BT', 'existente']]);
  });

  it('sem vão da classe, a etiqueta vai para o mais perto (camada trocada)', () => {
    const g: DxfGeo = {
      ...vazio(),
      linhas: [linha('LINHAMT', [[0, 0], [40, 0]])],
      textos: [texto(['(1)AM050T40'], [20, 1])],
    };
    expect(proporRedeDxf(g).vaos[0].situacao).toBe('novo');
  });

  it('duas (1) no mesmo vão: novo, com a metragem da mais perto', () => {
    const g: DxfGeo = {
      ...vazio(),
      linhas: [linha('LINHABT', [[0, 0], [40, 0]])],
      textos: [texto(['(1)AM035T30'], [20, 3]), texto(['(1)AM035T26'], [20, 1])],
    };
    const v = proporRedeDxf(g).vaos[0];
    expect(v.situacao).toBe('novo');
    expect(v.vaoEtiqueta).toBe(26);
    expect(v.vaoRetirado).toBeUndefined();
  });

  it('magenta sem etiqueta é retirado, pela linha ou pela camada', () => {
    const pelaLinha: DxfGeo = { ...vazio(), linhas: [linha('LINHAMT', [[0, 0], [40, 0]], 6)] };
    expect(proporRedeDxf(pelaLinha).vaos[0]).toMatchObject({ situacao: 'retirado', motivo: 'magenta, sem etiqueta' });
    const pelaCamada: DxfGeo = { ...vazio(), linhas: [linha('LINHAMT', [[0, 0], [40, 0]])], camadas: { LINHAMT: 6 } };
    const v = proporRedeDxf(pelaCamada).vaos[0];
    expect(v.situacao).toBe('retirado');
    expect(v.motivo).toContain('cor da camada');
  });

  it('azul pela cor da camada é novo quando encosta em outro vão', () => {
    const g: DxfGeo = {
      ...vazio(),
      linhas: [linha('LINHABT', [[0, 0], [20, 0]]), linha('LINHABT', [[20, 0], [40, 0]])],
      camadas: { LINHABT: 5 },
    };
    const r = proporRedeDxf(g);
    expect(r.vaos.map((v) => v.situacao)).toEqual(['novo', 'novo']);
    expect(r.vaos[0].motivo).toContain('cor da camada');
    // a cor da própria linha vence a da camada
    g.linhas[1].cor = 1;
    expect(proporRedeDxf(g).vaos[1].situacao).toBe('existente');
    // azul solto pela camada continua sendo legenda
    const solto: DxfGeo = { ...vazio(), linhas: [linha('LINHABT', [[0, 0], [20, 0]])], camadas: { LINHABT: 5 } };
    expect(proporRedeDxf(solto).vaos[0].situacao).toBe('existente');
  });

  it('classeDoCabo: P depois do prefixo é MT, o resto é BT', () => {
    expect(classeDoCabo('(3)P3AN00444')).toBe('MT');
    expect(classeDoCabo('/1/AM050T40')).toBe('BT');
    expect(classeDoCabo('4AN004')).toBe('BT');
  });
});

describe('camada fora do padrão, poste a poste (02/12/2026)', () => {
  const poste = (ponto: Pt) => ({ camada: 'POSTE', nome: 'P', ponto });

  it('camada fora do padrão: entra só o lado que vai de poste a poste', () => {
    const g: DxfGeo = {
      ...vazio(),
      blocos: [poste([0, 0]), poste([40, 0]), poste([80, 0])],
      // RUA magenta: sinal de rede pela cor, sem MT/BT no nome nem etiqueta
      linhas: [linha('CABOMT', [[2, 0], [38, 0]]), linha('CABOMT', [[100, 0], [140, 0]]), linha('RUA', [[0, 3], [80, 3]], 6)],
    };
    const r = proporRedeDxf(g);
    expect(r.vaos.map((v) => [v.id, v.camada, v.tipo, v.situacao, v.foraDoPadrao])).toEqual([
      ['v1', 'CABOMT', 'MT', 'existente', true],
      ['v3', 'RUA', null, 'retirado', true],
    ]);
    expect(r.vaos[0].motivo).toBe('camada fora do padrão (CABOMT), poste a poste; sem etiqueta');
  });

  it('pedaço de símbolo não entra', () => {
    const g: DxfGeo = { ...vazio(), blocos: [poste([0, 1])], linhas: [linha('POSTE', [[0, 0], [0, 3]])] };
    expect(proporRedeDxf(g).vaos).toEqual([]);
    // 6 m, mas as duas pontas perto do mesmo poste
    const mesmo: DxfGeo = { ...vazio(), blocos: [poste([0, 0])], linhas: [linha('POSTE', [[-3, 0], [3, 0]])] };
    expect(proporRedeDxf(mesmo).vaos).toEqual([]);
  });

  it('lado que repete vão padrão não entra de novo', () => {
    const g: DxfGeo = {
      ...vazio(),
      blocos: [poste([0, 0]), poste([40, 0])],
      linhas: [linha('LINHAMT', [[0, 0], [40, 0]]), linha('POSTE', [[40, 1], [0.5, 0]]), linha('CABO', [[0, 0], [40, 0]])],
    };
    expect(proporRedeDxf(g).vaos.map((v) => v.id)).toEqual(['v1']);
  });

  it('tipo pelo cabo: P = MT, as duas classes = dois vãos', () => {
    const g = (...ts: string[]): DxfGeo => ({
      ...vazio(),
      blocos: [poste([0, 0]), poste([44, 0])],
      linhas: [linha('POSTE', [[0, 0], [44, 0]])],
      textos: ts.map((t, i) => texto([t], [22, i === 0 ? 1 : -1])),
    });
    const tipos = (d: DxfGeo) => proporRedeDxf(d).vaos.map((v) => [v.id, v.tipo, v.situacao]);
    expect(tipos(g('(1)P3AN26644'))).toEqual([['v1', 'MT', 'novo']]);
    expect(tipos(g('(1)AM050T44'))).toEqual([['v1', 'BT', 'novo']]);
    // as duas classes: um vão MT e um BT na mesma geometria, cada um com as etiquetas da sua classe
    expect(tipos(g('(1)P3AN26644', '(3)AM050T44'))).toEqual([['v1', 'MT', 'novo'], ['v1b', 'BT', 'retirado']]);
    const dois = proporRedeDxf(g('(1)P3AN26644', '(3)AM050T44')).vaos;
    expect(dois[1].pts).toEqual(dois[0].pts);
    expect(dois.every((v) => v.foraDoPadrao)).toBe(true);
    // MT e BT novos na mesma geometria seguem a regra da conjugada (juntarConjugadas)
    expect(tipos(g('(1)P3AN26644', '(1)AM050T44'))).toEqual([['v1', 'CONJ', 'novo']]);
  });

  it('azul pela cor da camada, fora do padrão e poste a poste, é novo', () => {
    const g: DxfGeo = {
      ...vazio(),
      blocos: [poste([0, 0]), poste([30, 0]), poste([60, 0])],
      linhas: [linha('REDE NOVA', [[0, 1], [30, 1], [60, 1]]), linha('REDE NOVA', [[200, 200], [210, 200]])],
      camadas: { 'REDE NOVA': 5 },
    };
    const r = proporRedeDxf(g);
    expect(r.vaos.map((v) => [v.id, v.situacao])).toEqual([['v1', 'novo'], ['v2', 'novo']]);
    expect(r.vaos[0].motivo).toBe('camada fora do padrão (REDE NOVA), poste a poste; azul pela cor da camada, sem etiqueta');
    // a legenda azul solta (v3) não vai de poste a poste e continua fora
    expect(r.vaos.some((v) => v.id === 'v3')).toBe(false);
  });

  it('camadasCandidatas não lista camada que já entrou inteira', () => {
    const g: DxfGeo = {
      ...vazio(),
      blocos: [poste([0, 0]), poste([40, 0])],
      linhas: [
        linha('CABOMT', [[0, 0], [40, 0]]), // entrou inteira
        linha('RUA', [[0, 10], [40, 10]]), // pontas longe dos postes: fica para incluir na mão
        linha('CERCA', [[0, 20], [3, 20]]), // menos de 5 m
        linha('ESTRADA', [[0, 4], [40, 4]]), // poste a poste, mas sem sinal de rede: continua para incluir na mão
      ],
    };
    expect(camadasCandidatas(g)).toEqual(['ESTRADA', 'RUA']);
  });

  it('cerca poste a poste sem tipo, etiqueta nem cor não entra', () => {
    const g: DxfGeo = {
      ...vazio(),
      blocos: [poste([0, 0]), poste([40, 0]), poste([80, 0])],
      linhas: [linha('CERCA', [[0, 2], [40, 2], [80, 2]])],
      camadas: { CERCA: 3 },
    };
    expect(proporRedeDxf(g).vaos).toEqual([]);
    expect(camadasCandidatas(g)).toEqual(['CERCA']);
  });

  it('etiqueta perto de vão padrão e de lado fora fica no padrão', () => {
    const g: DxfGeo = {
      ...vazio(),
      blocos: [poste([0, 0]), poste([40, 0])],
      // o muro vai de poste a poste e fica mais perto da etiqueta, mas a LINHAMT (a 6 m) a aceita
      linhas: [linha('LINHAMT', [[0, -5], [40, -5]]), linha('MURO', [[0, 2], [40, 2]])],
      textos: [texto(['(1)P3AN26640'], [20, 1])],
    };
    const r = proporRedeDxf(g);
    expect(r.vaos.map((v) => [v.id, v.situacao])).toEqual([['v1', 'novo']]);
    // sem a LINHAMT, a etiqueta vai para o muro, que entra como MT (cerca nunca entra: ponto C, 02/12)
    const sem: DxfGeo = { ...g, linhas: [g.linhas[1]] };
    expect(proporRedeDxf(sem).vaos.map((v) => [v.id, v.tipo, v.situacao, v.foraDoPadrao])).toEqual([['v1', 'MT', 'novo', true]]);
  });

  it('estrada sem sinal antes de uma linha azul na mesma geometria não a derruba', () => {
    const g: DxfGeo = {
      ...vazio(),
      blocos: [poste([0, 0]), poste([40, 0])],
      linhas: [linha('ESTRADA', [[0, 1], [40, 1]]), linha('REDE NOVA', [[40, 1], [0, 1]])],
      camadas: { 'REDE NOVA': 5 },
    };
    expect(proporRedeDxf(g).vaos.map((v) => [v.id, v.camada, v.situacao])).toEqual([['v2', 'REDE NOVA', 'novo']]);
    // a estrada repete a rede que entrou: não fica para incluir na mão
    expect(camadasCandidatas(g)).toEqual([]);
  });

  it('dois lados com sinal na mesma geometria: entra só o primeiro do arquivo', () => {
    const g: DxfGeo = {
      ...vazio(),
      blocos: [poste([0, 0]), poste([40, 0])],
      linhas: [linha('CABO_MT', [[0, 1], [40, 1]]), linha('REDE NOVA', [[40, 1], [0, 1]], 5)],
    };
    expect(proporRedeDxf(g).vaos.map((v) => v.id)).toEqual(['v1']);
  });

  it('etiqueta de MT com só LINHABT e lado de fora sem tipo: fica na LINHABT (camada trocada)', () => {
    const g = (fora: string): DxfGeo => ({
      ...vazio(),
      blocos: [poste([0, 0]), poste([40, 0])],
      linhas: [linha('LINHABT', [[0, -5], [40, -5]]), linha(fora, [[0, 2], [40, 2]])],
      textos: [texto(['(1)P3AN26640'], [20, 1])],
    });
    // lado de fora sem tipo não é "da classe": a etiqueta vai para o vão padrão mais perto, e a cerca fica de fora
    expect(proporRedeDxf(g('CERCA')).vaos.map((v) => [v.id, v.tipo, v.situacao])).toEqual([['v1', 'BT', 'novo']]);
    // lado de fora com MT declarado no nome é da classe e vence o vão padrão de outra classe
    expect(proporRedeDxf(g('CABO_MT')).vaos.map((v) => [v.id, v.tipo, v.situacao])).toEqual([['v1', 'BT', 'existente'], ['v2', 'MT', 'novo']]);
  });

  it('desempenho: 20 mil lados, 4 mil postes e 4 mil etiquetas em poucos segundos', () => {
    const linhas = [];
    const blocos = [];
    const textos = [];
    for (let i = 0; i < 4000; i++) {
      const x = (i % 200) * 40, y = Math.floor(i / 200) * 40;
      blocos.push(poste([x, y]));
      textos.push(texto([i % 2 ? '(1)AM035T40' : '(3)P3AN00440'], [x + 20, y + 1]));
    }
    for (let i = 0; i < 20000; i++) {
      const x = (i % 200) * 40, y = Math.floor(i / 200) * 8;
      linhas.push(linha(i % 4 === 0 ? 'LINHABT' : i % 4 === 1 ? 'CERCA' : i % 4 === 2 ? 'RUA' : 'ESTRADA', [[x, y], [x + 40, y]]));
    }
    const g: DxfGeo = { ...vazio(), linhas, blocos, textos };
    const t = performance.now();
    proporRedeDxf(g);
    camadasCandidatas(g);
    expect(performance.now() - t).toBeLessThan(3000);
  });
});

describe('ajustes depois da prova nas 18 obras (02/12/2026)', () => {
  const poste = (ponto: Pt) => ({ camada: 'POSTE', nome: 'P', ponto });

  it('par (1)/(3) longe (8 a 12 m) que casa nos metros: troca no vão padrão livre', () => {
    const g: DxfGeo = {
      ...vazio(),
      linhas: [linha('LINHABT', [[0, 0], [42, 0]])],
      textos: [texto(['(3)P3AN00442'], [21, 9]), texto(['(1)AM050T42'], [21, -11.5])],
    };
    const v = proporRedeDxf(g).vaos[0];
    expect(v).toMatchObject({ situacao: 'troca', vaoEtiqueta: 42, vaoRetirado: 42 });
  });

  it('par longe: etiqueta sozinha, metros que não casam, longe demais ou vão já etiquetado: nada muda', () => {
    const base = (textos: ReturnType<typeof texto>[]): DxfGeo => ({ ...vazio(), linhas: [linha('LINHABT', [[0, 0], [42, 0]])], textos });
    expect(proporRedeDxf(base([texto(['(1)AM050T42'], [21, -10])])).vaos[0]).toMatchObject({ situacao: 'existente', motivo: 'sem etiqueta' });
    expect(proporRedeDxf(base([texto(['(3)4AN00430'], [21, 9]), texto(['(1)AM050T42'], [21, -10])])).vaos[0].situacao).toBe('existente');
    expect(proporRedeDxf(base([texto(['(3)4AN00442'], [21, 13]), texto(['(1)AM050T42'], [21, -10])])).vaos[0].situacao).toBe('existente');
    // o vão já tem etiqueta perto: o par longe não entra (a (3) dos metros que não casam também não, como par misto)
    const v = proporRedeDxf(base([texto(['(1)AM050T42'], [21, 1]), texto(['(3)4AN00430'], [21, 9]), texto(['(1)AM050T42'], [21, -10])])).vaos[0];
    expect(v).toMatchObject({ situacao: 'novo', motivo: 'etiqueta (1)AM050T42' });
  });

  it('par misto: (1) perto e (3) solta entre 8 e 12 m que casa nos metros viram troca', () => {
    const base = (textos: ReturnType<typeof texto>[]): DxfGeo => ({ ...vazio(), linhas: [linha('LINHABT', [[0, 0], [42, 0]])], textos });
    expect(proporRedeDxf(base([texto(['(1)AM050T42'], [21, 1]), texto(['(3)P3AN00441'], [21, 10])])).vaos[0])
      .toMatchObject({ situacao: 'troca', vaoEtiqueta: 42, vaoRetirado: 41, trocaLida: { tipo: 'BT', retirado: 41 } });
    // ao contrário: (3) perto e (1) solta
    expect(proporRedeDxf(base([texto(['(3)P3AN00442'], [21, -2]), texto(['(1)AM050T42'], [21, 11])])).vaos[0])
      .toMatchObject({ situacao: 'troca', vaoEtiqueta: 42, vaoRetirado: 42 });
    // metros que não casam ou longe demais: nada muda
    expect(proporRedeDxf(base([texto(['(1)AM050T42'], [21, 1]), texto(['(3)P3AN00430'], [21, 10])])).vaos[0].situacao).toBe('novo');
    expect(proporRedeDxf(base([texto(['(1)AM050T42'], [21, 1]), texto(['(3)P3AN00442'], [21, 13])])).vaos[0].situacao).toBe('novo');
  });

  it('par misto: a (1) solta de MT não vai para vão de BT; vão com cota fica de fora', () => {
    const g: DxfGeo = {
      ...vazio(),
      linhas: [linha('LINHABT', [[0, 0], [40, 0]])],
      textos: [texto(['(3)P3AN00440'], [20, 2]), texto(['(1)P3AN26640'], [20, -10])],
    };
    expect(proporRedeDxf(g).vaos[0].situacao).toBe('retirado');
    const comCota: DxfGeo = {
      ...vazio(),
      linhas: [linha('LINHABT', [[0, 0], [40, 0]])],
      cotas: [cota([0, 0], [40, 0], '(2)<>')],
      textos: [texto(['(1)AM050T40'], [20, 2]), texto(['(3)P3AN00440'], [20, -10])],
    };
    expect(proporRedeDxf(comCota).vaos[0].situacao).not.toBe('troca');
  });

  it('par longe: a (1) de MT não vai para vão de BT', () => {
    const g: DxfGeo = {
      ...vazio(),
      linhas: [linha('LINHABT', [[0, 0], [11, 0]])],
      textos: [texto(['(3)P3AN00411'], [5, 10]), texto(['(1)P3AN26611'], [5, -9])],
    };
    expect(proporRedeDxf(g).vaos[0].situacao).toBe('existente');
  });

  it('a cota decide a situação: etiqueta (1) não dá os metros a vão que a cota não diz novo; com cota (1), dá', () => {
    const outra: DxfGeo = {
      ...vazio(),
      linhas: [linha('LINHAMT', [[0, 0], [31.8, 0]])],
      cotas: [cota([0, 0], [31.8, 0], 'P3LA050<>')],
      textos: [texto(['(1)P3AM18535'], [15, 3])],
    };
    const v = proporRedeDxf(outra).vaos[0];
    expect(v.situacao).toBe('existente');
    expect(v.vaoEtiqueta).toBeUndefined();
    const mesma: DxfGeo = { ...outra, cotas: [cota([0, 0], [31.8, 0], '(1)P3AN266<>')], textos: [texto(['(1)P3AN26632'], [15, 3])] };
    expect(proporRedeDxf(mesma).vaos[0]).toMatchObject({ situacao: 'novo', vaoEtiqueta: 32 });
    // troca com cota (3): os metros também não vêm da (1)
    const troca: DxfGeo = { ...outra, cotas: [cota([0, 0], [31.8, 0], '(3)<>')], textos: [texto(['(1)P3AN26640'], [15, 3]), texto(['(3)P3AN00440'], [15, -3])] };
    const vt = proporRedeDxf(troca).vaos[0];
    expect(vt.situacao).toBe('retirado');
    expect(vt.vaoEtiqueta).toBeUndefined();
  });

  it('camada com CERCA no nome nunca entra como rede; outra camada igual entra', () => {
    const g = (camada: string): DxfGeo => ({
      ...vazio(),
      blocos: [poste([0, 0]), poste([40, 0])],
      linhas: [linha(camada, [[0, 0], [40, 0]])],
      textos: [texto(['P3AN266'], [20, 2])],
    });
    expect(proporRedeDxf(g('CERCA')).vaos).toEqual([]);
    expect(proporRedeDxf(g('CERCA ARAME')).vaos).toEqual([]);
    expect(proporRedeDxf(g('MURO')).vaos.map((v) => [v.camada, v.tipo, v.foraDoPadrao])).toEqual([['MURO', 'MT', true]]);
  });

  it('MT/BT como palavra separada por espaço no nome da camada dá o tipo', () => {
    const g = (camada: string): DxfGeo => ({ ...vazio(), blocos: [poste([0, 0]), poste([40, 0])], linhas: [linha(camada, [[0, 0], [40, 0]])] });
    expect(proporRedeDxf(g('CABO MT EXISTENTE')).vaos.map((v) => v.tipo)).toEqual(['MT']);
    expect(proporRedeDxf(g('FIO BT NOVO')).vaos.map((v) => v.tipo)).toEqual(['BT']);
    expect(proporRedeDxf(g('FIOBTNOVO')).vaos).toEqual([]); // colado no meio, sem separador: sem tipo e sem sinal
  });
});
