import { describe, expect, it } from 'vitest';
import type { Malha } from '../src/nucleo/faixa.ts';
import { avisoCoordenadasDosRotulos, avisoMalhaSemKm, kmTexto, linhasDaPista, metrosDaOcupacao, ocupacoesSop, postesNaFaixa, rotulosDosPostes, type OcupacaoSop } from '../src/nucleo/sop.ts';
import type { LinhaDxf, TextoDxf } from '../src/nucleo/dxf.ts';
import type { Pt, Rede, TipoRede, Vao } from '../src/nucleo/tipos.ts';
import { PORQUE_AVISO } from '../src/regras/textos.ts';
import { OCUPACAO_SHP, TEXTO_TIPO } from '../src/regras/sop.ts';

// tudo inventado: rodovia reta no eixo X, de x=0 a x=2000, km 10 a 12
const vao = (id: string, tipo: TipoRede, pts: Pt[], extra: Partial<Vao> = {}): Vao => ({ id, pts, camada: tipo, tipo, situacao: 'novo', motivo: '', ...extra });
const rede = (...vaos: Vao[]): Rede => ({ origem: 'dxf', vaos, postes: [] });
const redeBT = (pts: Pt[]) => rede(vao('v1', 'BT', pts));
const redeMT = (pts: Pt[]) => rede(vao('v1', 'MT', pts));

const linhaReta = (nome: string, y: number, kmIni: number, kmFim: number, situacao = 'SIMPLES'): Malha['linhas'][number] =>
  ({ nome, pts: [[0, y], [2000, y]], trecho: { kmIni, kmFim, situacao, pavimento: 'PAV' } });
// sem inverter, o trecho seguinte (km 12 a 13, de x=2000 a x=3000) confirma o sentido do km (R5)
const malhaReta = (situacao = 'SIMPLES', invertido = false, nome = 'CE-999'): Malha => ({
  tipo: 'SOP', nome: 'SOP.kml',
  linhas: invertido ? [linhaReta(nome, 0, 12, 10, situacao)]
    : [linhaReta(nome, 0, 10, 12, situacao), { nome, pts: [[2000, 0], [3000, 0]], trecho: { kmIni: 12, kmFim: 13, situacao, pavimento: 'PAV' } }],
});
const trecho = (kmIni: number, kmFim: number) => ({ kmIni, kmFim, situacao: 'SIMPLES', pavimento: 'PAV' });
const sentido = (o: OcupacaoSop) => o.avisos.filter((a) => a.codigo === 'SOP_SENTIDO_KM');

describe('ocupacoesSop', () => {
  it('paralelismo do lado de cima: lado esquerdo, km pelo KM_INI + distância, área = metros x 3', () => {
    const [o] = ocupacoesSop(redeBT([[263, 8], [324, 8]]), malhaReta());
    expect(o.rodovia).toBe('CE-999');
    expect(o.tipo).toBe('paralelismo');
    expect(o.lado).toBe('esquerdo');
    expect(kmTexto(o.kmIni)).toBe('10.263'); expect(kmTexto(o.kmFim)).toBe('10.324');
    expect(o.metros).toBeCloseTo(61, 0); expect(o.area).toBeCloseTo(183, 0); expect(o.largura).toBe(20);
    expect(o.fonteLargura).toBe('malha');
    expect(o.tensao).toBe('BT');
    expect(o.angulo).toBeNull();
    expect(o.vaos.map((v) => v.id)).toEqual(['v1']);
    expect(o.trecho).toEqual({ kmIni: 10, kmFim: 12, situacao: 'SIMPLES', pavimento: 'PAV' });
    // sem a pista do CAD: só o amarelo de que mediu pela malha
    expect(o.medida).toBe('malha SOP');
    expect(o.avisos.map((a) => a.codigo)).toEqual(['SOP_PISTA_PELA_MALHA']);
  });

  it('paralelismo do lado de baixo: lado direito', () => {
    expect(ocupacoesSop(redeBT([[263, -8], [324, -8]]), malhaReta())[0].lado).toBe('direito');
  });

  it('rede que cruza o eixo é travessia, com ângulo', () => {
    const [o] = ocupacoesSop(redeBT([[500, -15], [500, 15]]), malhaReta());
    expect(o.tipo).toBe('travessia'); expect(o.angulo).toBeCloseTo(90, 0);
    expect(kmTexto(o.kmIni)).toBe('10.500'); expect(kmTexto(o.kmFim)).toBe('10.500');
    expect(o.metros).toBeCloseTo(30, 6);
  });

  it('vértice da rede em cima do eixo, seguindo para o outro lado, é travessia', () => {
    const [o] = ocupacoesSop(redeBT([[500, -10], [500, 0], [500, 10]]), malhaReta());
    expect(o.tipo).toBe('travessia'); expect(o.angulo).toBeCloseTo(90, 6);
    // dois vãos que se encontram num poste em cima do eixo
    const r = rede(vao('v1', 'BT', [[500, -10], [500, 0]]), vao('v2', 'BT', [[500, 0], [510, 10]]));
    const [o2] = ocupacoesSop(r, malhaReta());
    expect(o2.tipo).toBe('travessia'); expect(o2.angulo).toBeCloseTo(45, 6);
  });

  it('vértice em cima do eixo voltando para o mesmo lado não é travessia', () => {
    expect(ocupacoesSop(redeBT([[500, -10], [500, 0], [510, -10]]), malhaReta())[0].tipo).not.toBe('travessia');
  });

  it('travessia inclinada: o ângulo é o menor entre o vão e o eixo', () => {
    const [o] = ocupacoesSop(redeBT([[490, -10], [510, 10]]), malhaReta());
    expect(o.tipo).toBe('travessia'); expect(o.angulo).toBeCloseTo(45, 6);
  });

  it('rede que entra e sai pelo mesmo lado é transversal sem travessia', () => {
    const [o] = ocupacoesSop(redeMT([[800, 5], [800, 40]]), malhaReta());
    expect(o.tipo).toBe('transversal'); expect(o.metros).toBeCloseTo(15, 0); expect(o.area).toBeCloseTo(90, 0);
    expect(o.tensao).toBe('MT');
    expect(o.angulo).toBeNull();
  });

  it('rede paralela que vem de fora da faixa continua paralelismo', () => {
    const [o] = ocupacoesSop(redeBT([[263, 60], [263, 8], [600, 8]]), malhaReta());
    expect(o.tipo).toBe('paralelismo');
    expect(o.metros).toBeCloseTo(12 + 337, 6);
    expect(kmTexto(o.kmIni)).toBe('10.263'); expect(kmTexto(o.kmFim)).toBe('10.600');
  });

  it('a etiqueta do cabo vale: os metros dentro seguem o fator do vão', () => {
    const r = rede(vao('v1', 'BT', [[263, 8], [324, 8]], { vaoEtiqueta: 122 }));
    expect(ocupacoesSop(r, malhaReta())[0].metros).toBeCloseTo(122, 6);
  });

  it('só rede nova conta; rede longe da faixa não dá ocupação', () => {
    expect(ocupacoesSop(rede(vao('v1', 'BT', [[263, 8], [324, 8]], { situacao: 'existente' })), malhaReta())).toEqual([]);
    expect(ocupacoesSop(redeBT([[263, 80], [324, 80]]), malhaReta())).toEqual([]);
  });

  it('malha que não é da SOP não dá ocupação', () => {
    expect(ocupacoesSop(redeBT([[263, 8], [324, 8]]), { ...malhaReta(), tipo: 'DNIT' })).toEqual([]);
  });

  it('pista dupla usa 30 m e a correção do projetista vence a malha', () => {
    expect(ocupacoesSop(redeBT([[263, 25], [324, 25]]), malhaReta('DUPD'))[0].largura).toBe(30);
    expect(ocupacoesSop(redeBT([[263, 25], [324, 25]]), malhaReta())).toEqual([]);
    const [o] = ocupacoesSop(redeBT([[263, 8], [324, 8]]), malhaReta(), { 'CE-999': { largura: { valor: 15, fonte: 'SOP por e-mail' } } });
    expect(o.largura).toBe(15); expect(o.fonteLargura).toBe('SOP por e-mail');
    expect(ocupacoesSop(redeBT([[263, 18], [324, 18]]), malhaReta(), { 'CE-999': { largura: { valor: 15, fonte: 'SOP por e-mail' } } })).toEqual([]);
  });

  it('CE-085 usa 35 m no lado norte e 25 m no sul', () => {
    const m = malhaReta('SIMPLES', false, 'CE-085');
    const norte = ocupacoesSop(redeBT([[263, 30], [324, 30]]), m);
    expect(norte).toHaveLength(1);
    expect(norte[0].largura).toBe(35);
    expect(ocupacoesSop(redeBT([[263, -30], [324, -30]]), m)).toEqual([]);
    const [sul] = ocupacoesSop(redeBT([[263, -22], [324, -22]]), m);
    expect(sul.largura).toBe(25);
    expect(sul.lado).toBe('direito');
    // desenhada de leste para oeste: o norte continua sendo y > 0
    const contra: Malha = { ...m, linhas: [{ ...m.linhas[0], pts: [[2000, 0], [0, 0]] }] };
    expect(ocupacoesSop(redeBT([[263, 30], [324, 30]]), contra)[0].largura).toBe(35);
    expect(ocupacoesSop(redeBT([[263, -30], [324, -30]]), contra)).toEqual([]);
  });

  it('KM_FINAL menor que KM_INI e sem vizinho: o km decresce no sentido do desenho, com amarelo', () => {
    const [o] = ocupacoesSop(redeBT([[263, 8], [324, 8]]), malhaReta('SIMPLES', true));
    expect(kmTexto(o.kmIni)).toBe('11.676');
    expect(kmTexto(o.kmFim)).toBe('11.737');
    // o km cresce para oeste: y > 0 fica à direita de quem anda no sentido do km
    expect(o.lado).toBe('direito');
    expect(sentido(o)).toHaveLength(1);
  });

  describe('sentido do km pelo trecho vizinho (R5)', () => {
    // trecho km 10 a 12 desenhado de x=2000 para x=0 (contra o km); o km 10 fica em x=0
    const contra = { nome: 'CE-999', pts: [[2000, 0], [0, 0]] as Pt[], trecho: trecho(10, 12) };
    const antes = { nome: 'CE-999', pts: [[-1000, 0], [0, 0]] as Pt[], trecho: trecho(9, 10) }; // termina no KM_INI
    const depois = { nome: 'CE-999', pts: [[3000, 0], [2000, 0]] as Pt[], trecho: trecho(12, 13) }; // começa no KM_FINAL
    const conferir = (m: Malha) => {
      const [o] = ocupacoesSop(redeBT([[263, 8], [324, 8]]), m);
      expect(kmTexto(o.kmIni)).toBe('10.263'); expect(kmTexto(o.kmFim)).toBe('10.324');
      expect(o.lado).toBe('esquerdo');
      expect(sentido(o)).toEqual([]);
    };
    it('o vizinho que termina no KM_INI marca a ponta do KM_INI', () => conferir({ tipo: 'SOP', nome: 'SOP.kml', linhas: [antes, contra] }));
    it('o vizinho que começa no KM_FINAL marca a ponta do KM_FINAL', () => conferir({ tipo: 'SOP', nome: 'SOP.kml', linhas: [contra, depois] }));
    it('vizinho com a ponta a 30 m (espaço entre trechos na malha) ainda conta', () => {
      const longe = { nome: 'CE-999', pts: [[-1000, 0], [-30, 0]] as Pt[], trecho: trecho(9, 10) };
      conferir({ tipo: 'SOP', nome: 'SOP.kml', linhas: [longe, contra] });
    });
    it('vizinho com a ponta a mais de 50 m não conta', () => {
      const longe = { nome: 'CE-999', pts: [[-1000, 0], [-60, 0]] as Pt[], trecho: trecho(9, 10) };
      const [o] = ocupacoesSop(redeBT([[263, 8], [324, 8]]), { tipo: 'SOP', nome: 'SOP.kml', linhas: [longe, contra] });
      expect(sentido(o)).toHaveLength(1);
    });
    it('os dois vizinhos juntos', () => conferir({ tipo: 'SOP', nome: 'SOP.kml', linhas: [antes, contra, depois] }));
    it('vizinho de outra rodovia não conta', () => {
      const [o] = ocupacoesSop(redeBT([[263, 8], [324, 8]]), { tipo: 'SOP', nome: 'SOP.kml', linhas: [{ ...antes, nome: 'CE-998' }, contra] });
      expect(sentido(o)).toHaveLength(1);
    });
    it('sem vizinho: fica o sentido do desenho, com amarelo', () => {
      const [o] = ocupacoesSop(redeBT([[263, 8], [324, 8]]), { tipo: 'SOP', nome: 'SOP.kml', linhas: [contra] });
      expect(kmTexto(o.kmIni)).toBe('11.676'); expect(kmTexto(o.kmFim)).toBe('11.737');
      expect(o.lado).toBe('direito');
      const [a] = sentido(o);
      expect(a.nivel).toBe('amarelo');
      expect(a.texto).toMatch(/CE-999.*10\.000.*12\.000.*sentido do km a confirmar/);
    });
    it('vizinhos que discordam: fica o sentido do desenho, com amarelo', () => {
      const errado = { nome: 'CE-999', pts: [[2000, 0], [2500, 0]] as Pt[], trecho: trecho(9, 10) }; // diz que x=2000 é o KM_INI
      const [o] = ocupacoesSop(redeBT([[263, 8], [324, 8]]), { tipo: 'SOP', nome: 'SOP.kml', linhas: [antes, contra, errado] });
      expect(sentido(o)[0].texto).toMatch(/não concordam/);
    });
  });

  describe('partes do mesmo trecho (R6)', () => {
    it('o km da 2ª parte soma o comprimento da 1ª', () => {
      const t = trecho(10, 12);
      const m: Malha = { tipo: 'SOP', nome: 'SOP.kml', linhas: [{ nome: 'CE-999', pts: [[0, 0], [1000, 0]], trecho: t }, { nome: 'CE-999', pts: [[1000, 0], [2000, 0]], trecho: t }] };
      const [o] = ocupacoesSop(redeBT([[1100, 8], [1200, 8]]), m);
      expect(kmTexto(o.kmIni)).toBe('11.100'); expect(kmTexto(o.kmFim)).toBe('11.200');
    });
    it('partes do trecho orientadas juntas pelo vizinho', () => {
      const t = trecho(10, 12);
      const m: Malha = { tipo: 'SOP', nome: 'SOP.kml', linhas: [
        { nome: 'CE-999', pts: [[2000, 0], [1000, 0]], trecho: t }, { nome: 'CE-999', pts: [[1000, 0], [0, 0]], trecho: t },
        { nome: 'CE-999', pts: [[-1000, 0], [0, 0]], trecho: trecho(9, 10) },
      ] };
      const [o] = ocupacoesSop(redeBT([[1100, 8], [1200, 8]]), m);
      expect(kmTexto(o.kmIni)).toBe('11.100'); expect(kmTexto(o.kmFim)).toBe('11.200');
      expect(sentido(o)).toEqual([]);
    });
    it('partes a 30 m uma da outra continuam um trecho só, sem amarelo', () => {
      const t = trecho(10, 12);
      const m: Malha = { tipo: 'SOP', nome: 'SOP.kml', linhas: [
        { nome: 'CE-999', pts: [[0, 0], [1000, 0]], trecho: t }, { nome: 'CE-999', pts: [[1030, 0], [2000, 0]], trecho: t },
        { nome: 'CE-999', pts: [[2000, 0], [3000, 0]], trecho: trecho(12, 13) },
      ] };
      const [o] = ocupacoesSop(redeBT([[1100, 8], [1200, 8]]), m);
      expect(sentido(o)).toEqual([]);
      // a 2ª parte começa depois de 1000 m desenhados: x=1100 fica a 1070 m do início
      expect(kmTexto(o.kmIni)).toBe('11.070');
    });
    it('partes que não se emendam: amarelo', () => {
      const t = trecho(10, 12);
      const m: Malha = { tipo: 'SOP', nome: 'SOP.kml', linhas: [
        { nome: 'CE-999', pts: [[0, 0], [1000, 0]], trecho: t }, { nome: 'CE-999', pts: [[1100, 0], [2000, 0]], trecho: t },
        { nome: 'CE-999', pts: [[2000, 0], [3000, 0]], trecho: trecho(12, 13) },
      ] };
      const [o] = ocupacoesSop(redeBT([[1100, 8], [1200, 8]]), m);
      expect(sentido(o)[0].texto).toMatch(/não se emendam/);
    });
  });

  it('km da tabela a mais de 50 m do km da malha: amarelo com os dois valores', () => {
    const [o] = ocupacoesSop(redeBT([[263, 8], [324, 8]]), malhaReta(), { 'CE-999': { kmTabela: 10.4 } });
    const a = o.avisos.find((x) => x.codigo === 'SOP_KM_DIVERGE');
    expect(a?.nivel).toBe('amarelo');
    expect(a?.texto).toMatch(/10\.263.*10\.400/);
    expect(a?.texto).not.toMatch(/—/);
  });

  it('km da tabela perto do km da malha: sem aviso', () => {
    const [o] = ocupacoesSop(redeBT([[263, 8], [324, 8]]), malhaReta(), { 'CE-999': { kmTabela: 10.3 } });
    expect(o.avisos.filter((a) => a.codigo === 'SOP_KM_DIVERGE')).toEqual([]);
  });

  it('duas rodovias perto da rede: uma ocupação por rodovia', () => {
    const m: Malha = { tipo: 'SOP', nome: 'SOP.kml', linhas: [linhaReta('CE-999', 0, 10, 12), linhaReta('CE-998', 100, 50, 52)] };
    const os = ocupacoesSop(redeBT([[300, 10], [300, 90]]), m);
    expect(os.map((o) => o.rodovia).sort()).toEqual(['CE-998', 'CE-999']);
    const ce998 = os.find((o) => o.rodovia === 'CE-998')!;
    expect(kmTexto(ce998.kmIni)).toBe('50.300');
    expect(ce998.metros).toBeCloseTo(10, 6);
    expect(ce998.lado).toBe('direito');
    expect(ce998.tipo).toBe('transversal');
  });

  it('dois trechos da mesma rodovia: o km de cada ponto vem do trecho mais perto', () => {
    const m: Malha = { tipo: 'SOP', nome: 'SOP.kml', linhas: [
      { nome: 'CE-999', pts: [[0, 0], [1000, 0]], trecho: { kmIni: 10, kmFim: 11, situacao: 'SIMPLES', pavimento: 'PAV' } },
      { nome: 'CE-999', pts: [[1000, 0], [2000, 0]], trecho: { kmIni: 11, kmFim: 12, situacao: 'SIMPLES', pavimento: 'PAV' } },
    ] };
    const os = ocupacoesSop(redeBT([[900, 8], [1100, 8]]), m);
    expect(os).toHaveLength(1);
    expect(kmTexto(os[0].kmIni)).toBe('10.900'); expect(kmTexto(os[0].kmFim)).toBe('11.100');
    expect(os[0].metros).toBeCloseTo(200, 6);
  });

  it('eixo e limites: só o pedaço perto da rede, no sentido do km, limite esquerdo primeiro', () => {
    const [o] = ocupacoesSop(redeBT([[263, 8], [324, 8]]), malhaReta());
    expect(o.eixo[0][0]).toBeCloseTo(163, 6); expect(o.eixo[o.eixo.length - 1][0]).toBeCloseTo(424, 6);
    expect(o.limites[0][0][1]).toBeCloseTo(20, 6); expect(o.limites[1][0][1]).toBeCloseTo(-20, 6);
    const [inv] = ocupacoesSop(redeBT([[263, 8], [324, 8]]), malhaReta('SIMPLES', true));
    expect(inv.eixo[0][0]).toBeCloseTo(424, 6);
    expect(inv.limites[0][0][1]).toBeCloseTo(-20, 6);
  });

  it('malha SOP sem km: amarelo pedindo para abrir a malha de novo, sem ocupação', () => {
    const semKm: Malha = { tipo: 'SOP', nome: 'SOP.kml', linhas: [{ nome: 'CE-999', pts: [[0, 0], [2000, 0]] }] };
    expect(ocupacoesSop(redeBT([[263, 8], [324, 8]]), semKm)).toEqual([]);
    const a = avisoMalhaSemKm(semKm);
    expect(a?.nivel).toBe('amarelo');
    expect(a?.codigo).toBe('SOP_MALHA_SEM_KM');
    expect(a?.comoCorrigir).toMatch(/abra .*malha da SOP de novo/);
    expect(avisoMalhaSemKm(malhaReta())).toBeNull();
    expect(avisoMalhaSemKm({ tipo: 'DNIT', nome: 'x', linhas: [{ nome: 'BR-1', pts: [[0, 0], [1, 0]] }] })).toBeNull();
  });
});

describe('kmTexto e textos', () => {
  it('3 casas com ponto', () => {
    expect(kmTexto(31.415)).toBe('31.415');
    expect(kmTexto(5)).toBe('5.000');
    expect(kmTexto(10 + 263 / 1000)).toBe('10.263');
  });
  it('textos do tipo e da ocupação no shapefile', () => {
    expect(TEXTO_TIPO.transversal).toBe('Ocupação transversal, sem travessia');
    expect(OCUPACAO_SHP).toEqual({ paralelismo: 'LONGITUDINAL', travessia: 'TRANSVERSAL', transversal: 'TRANSVERSAL' });
  });
});

describe('postesNaFaixa', () => {
  // rede nova de vãos seguidos ligando os postes em [x, y] (na ordem dada); o 1º poste tem número 12, o 2º é existente
  const poste = (id: string, ponto: Pt, novo = true, numero: string | null = null): Rede['postes'][number] =>
    ({ id, ponto, numero, novo, coordEscrita: null, etiqueta: null });
  const redeComPostes = (pos: [number, number][], extra: Rede['postes'] = []): Rede => ({
    origem: 'dxf',
    vaos: pos.slice(1).map((q, i) => vao(`v${i + 1}`, 'BT', [pos[i], q])),
    postes: [...pos.map(([x, y], i) => poste(`p${i}`, [x, y], i !== 1, i === 0 ? '12' : null)), ...extra],
  });
  const com = (r: Rede) => postesNaFaixa(r, ocupacoesSop(r, malhaReta())[0], 6);

  it('distância ao bordo = distância ao eixo − metade da plataforma; abaixo de 3 m é vermelho', () => {
    const { postes, avisos } = com(redeComPostes([[300, 9], [360, 5.5]]));
    expect(postes.map((p) => p.distBordo)).toEqual([6, 2.5]);
    const a = avisos.find((x) => x.codigo === 'SOP_POSTE_PERTO');
    expect(a?.nivel).toBe('vermelho');
    expect(avisos.filter((x) => x.codigo === 'SOP_POSTE_PERTO')).toHaveLength(1);
    expect(a?.texto).toContain('2,50 m');
  });
  it('sem a largura da plataforma: distância vazia e amarelo pedindo a largura', () => {
    const r = redeComPostes([[300, 9], [340, 9]]);
    const { postes, avisos } = postesNaFaixa(r, ocupacoesSop(r, malhaReta())[0], null);
    expect(postes[0].distBordo).toBeNull();
    expect(avisos.some((a) => a.codigo === 'SOP_SEM_PLATAFORMA' && a.nivel === 'amarelo')).toBe(true);
  });
  it('nome, situação e lado de cada poste', () => {
    const { postes } = com(redeComPostes([[300, 9], [310, 9], [320, -9]]));
    expect(postes.map((p) => [p.nome, p.situacao, p.lado])).toEqual([
      ['P12', 'A IMPLANTAR', 'esquerdo'], ['P2', 'EXISTENTE', 'esquerdo'], ['P3', 'A IMPLANTAR', 'direito'],
    ]);
  });
  it('poste dentro da plataforma (distância negativa) também é vermelho; 3,00 exato não é', () => {
    expect(com(redeComPostes([[300, 2], [340, 6]])).avisos.some((a) => a.codigo === 'SOP_POSTE_PERTO')).toBe(true);
    expect(com(redeComPostes([[300, 6], [340, 6]])).avisos).toEqual([]);
  });

  // R11: a relação lista só os postes da ocupação, não a rede existente que fica dentro da faixa
  it('só os postes nas pontas dos vãos da ocupação: poste da rede existente na faixa fica de fora', () => {
    const r = redeComPostes([[300, 9], [340, 9]], [poste('x1', [320, 5], false), poste('x2', [400, -10], false)]);
    r.vaos.push(vao('e1', 'BT', [[320, 5], [400, -10]], { situacao: 'existente' }));
    expect(com(r).postes.map((p) => p.poste.id)).toEqual(['p0', 'p1']);
  });
  it('ponta do vão a até 2 m do centro do poste (o vão nasce na borda do símbolo): um poste por ponta', () => {
    const r: Rede = {
      origem: 'dxf',
      vaos: [vao('v1', 'BT', [[301.2, 9], [338.8, 9]]), vao('v2', 'BT', [[341, 9.5], [379, 9]])],
      postes: [poste('a', [300, 9]), poste('b', [340, 9]), poste('c', [380, 9]), poste('d', [340, 11.5])],
    };
    expect(com(r).postes.map((p) => p.poste.id)).toEqual(['a', 'b', 'c']);
  });
  it('na ordem ao longo da rede, a partir da ponta de menor km, mesmo com os vãos fora de ordem', () => {
    const r: Rede = {
      origem: 'dxf',
      vaos: [vao('v2', 'BT', [[380, 9], [340, 9]]), vao('v3', 'BT', [[380, 9], [420, 12]]), vao('v1', 'BT', [[300, 9], [340, 9]])],
      postes: [poste('c', [380, 9]), poste('e', [420, 12]), poste('a', [300, 9]), poste('b', [340, 9])],
    };
    expect(com(r).postes.map((p) => p.poste.id)).toEqual(['a', 'b', 'c', 'e']);
    // malha com o km ao contrário: começa pela outra ponta
    const inv = postesNaFaixa(r, ocupacoesSop(r, malhaReta('SIMPLES', true))[0], 6);
    expect(inv.postes.map((p) => p.poste.id)).toEqual(['e', 'c', 'b', 'a']);
  });
  it('travessia: começa pelo poste do lado esquerdo', () => {
    const r: Rede = {
      origem: 'dxf', vaos: [vao('v1', 'BT', [[495, -10], [500, 10]])],
      postes: [poste('dir', [495, -10]), poste('esq', [500, 10])],
    };
    const [o] = ocupacoesSop(r, malhaReta());
    expect(o.tipo).toBe('travessia');
    expect(postesNaFaixa(r, o, 6).postes.map((p) => [p.poste.id, p.lado])).toEqual([['esq', 'esquerdo'], ['dir', 'direito']]);
  });
  it('transversal: de dentro da faixa para fora; o poste da ponta fora da faixa entra marcado', () => {
    const r: Rede = {
      origem: 'dxf',
      vaos: [vao('v1', 'MT', [[500, 40], [500, 8]]), vao('v2', 'MT', [[500, 40], [500, 90]])],
      postes: [poste('fora', [500, 40]), poste('dentro', [500, 8], false), poste('longe', [500, 90])],
    };
    const [o] = ocupacoesSop(r, malhaReta());
    expect(o.tipo).toBe('transversal');
    const { postes } = postesNaFaixa(r, o, 6);
    expect(postes.map((p) => [p.poste.id, p.situacao])).toEqual([['dentro', 'EXISTENTE'], ['fora', 'A IMPLANTAR (FORA DA FAIXA)']]);
  });
  it('todo código de aviso novo tem texto do porquê', () => {
    expect(PORQUE_AVISO.SOP_POSTE_PERTO).toContain('6.1');
    expect(PORQUE_AVISO.SOP_SEM_PLATAFORMA).toBeTruthy();
    expect(PORQUE_AVISO.SOP_PISTA_PELA_MALHA).toBeTruthy();
  });
});

// R12: a pista desenhada no CAD (camada com RODOV, PISTA ou ESTRADA no nome) mede a distância ao bordo e os metros
describe('medida pela pista do CAD', () => {
  const poste = (id: string, ponto: Pt, novo = true): Rede['postes'][number] => ({ id, ponto, numero: null, novo, coordEscrita: null, etiqueta: null });
  // bordos da pista desenhada 4,5 m acima do eixo da malha: y = 1,5 e y = 7,5 (eixo do CAD em y = 4,5), cada um em 2 LINE
  const linha = (camada: string, pts: Pt[]): LinhaDxf => ({ camada, cor: null, pts });
  const PISTA: LinhaDxf[] = [
    linha('Rodoviária', [[100, 1.5], [350, 1.5]]), linha('Rodoviária', [[350, 1.5], [600, 1.5]]),
    linha('Rodoviária', [[100, 7.5], [350, 7.5]]), linha('Rodoviária', [[350, 7.5], [600, 7.5]]),
  ];
  const pista = (ls: LinhaDxf[]) => linhasDaPista({ versao: 'AC1027', linhas: ls, blocos: [], textos: [], cotas: [] });
  const paralela: Rede = {
    origem: 'dxf', vaos: [vao('v1', 'BT', [[263, 12], [324, 12]])], postes: [poste('a', [263, 12]), poste('b', [324, 12], false)],
  };

  it('linhasDaPista: só as camadas com RODOV, PISTA ou ESTRADA no nome, sem acento nem caixa', () => {
    const ls = [linha('Rodoviária', [[0, 0], [1, 0]]), linha('pista 1', [[0, 1], [1, 1]]), linha('estrada_eixo', [[0, 2], [1, 2]]),
      linha('LINHABT', [[0, 3], [1, 3]]), linha('RODOVIARIA', [[0, 4], [1, 4]])];
    expect(pista(ls).map((p) => p[0][1])).toEqual([0, 1, 2, 4]);
  });
  it('distância ao bordo do CAD do lado do poste, sem precisar da plataforma digitada', () => {
    const [o] = ocupacoesSop(paralela, malhaReta(), {}, pista(PISTA));
    expect(o.medida).toBe('pista do CAD');
    expect(o.avisos.map((a) => a.codigo)).not.toContain('SOP_PISTA_PELA_MALHA');
    // km, lado e rodovia continuam pela malha
    expect([o.lado, kmTexto(o.kmIni), kmTexto(o.kmFim)]).toEqual(['esquerdo', '10.263', '10.324']);
    const { postes, avisos } = postesNaFaixa(paralela, o, null);
    expect(postes.map((p) => p.distBordo)).toEqual([4.5, 4.5]);
    expect(avisos.map((a) => a.codigo)).toEqual([]);
    // a plataforma digitada não muda nada quando a pista está no CAD
    expect(postesNaFaixa(paralela, o, 20).postes.map((p) => p.distBordo)).toEqual([4.5, 4.5]);
  });
  it('poste em cima da pista do CAD: distância negativa e vermelho', () => {
    const r: Rede = { origem: 'dxf', vaos: [vao('v1', 'BT', [[263, 3], [324, 12]])], postes: [poste('a', [263, 3]), poste('b', [324, 12])] };
    const [o] = ocupacoesSop(r, malhaReta(), {}, pista(PISTA));
    const { postes, avisos } = postesNaFaixa(r, o, null);
    expect(postes[0].distBordo).toBe(-1.5);
    expect(avisos.filter((a) => a.codigo === 'SOP_POSTE_PERTO')).toHaveLength(1);
  });
  it('metros dentro da faixa pelo eixo do CAD (meio dos dois bordos), com a mesma largura', () => {
    const r: Rede = { origem: 'dxf', vaos: [vao('v1', 'MT', [[500, 10], [500, 60]])], postes: [poste('a', [500, 10]), poste('b', [500, 60])] };
    expect(ocupacoesSop(r, malhaReta())[0].metros).toBeCloseTo(10, 1); // malha: de y=10 a y=20
    const [o] = ocupacoesSop(r, malhaReta(), {}, pista(PISTA));
    expect(o.metros).toBeCloseTo(14.5, 1); // CAD: de y=10 a y=24,5
    expect(o.tipo).toBe('transversal');
  });
  it('pista desenhada torta em relação à malha (cruza o eixo da malha) e bordo em 2 LINE com quebra', () => {
    const torta: LinhaDxf[] = [
      linha('Rodoviária', [[100, -3], [350, 0]]), linha('Rodoviária', [[350, 0], [600, 3]]),
      linha('Rodoviária', [[100, 3], [350, 6]]), linha('Rodoviária', [[350, 6], [600, 9]]),
    ];
    const r: Rede = { origem: 'dxf', vaos: [vao('v1', 'BT', [[300, 12], [400, 12]])], postes: [poste('a', [300, 12]), poste('b', [400, 12])] };
    const [o] = ocupacoesSop(r, malhaReta(), {}, pista(torta));
    expect(o.medida).toBe('pista do CAD');
    const { postes } = postesNaFaixa(r, o, null);
    // bordo de cima em x=300: y = 5,4; em x=400: y = 6,6 (inclinação 3/250)
    expect(postes[0].distBordo!).toBeCloseTo((12 - 5.4) * Math.cos(Math.atan(3 / 250)), 2);
    expect(postes[1].distBordo!).toBeCloseTo((12 - 6.6) * Math.cos(Math.atan(3 / 250)), 2);
  });
  // rede 6,5 m abaixo do eixo: com bordos em y = -3 e y = 3, os postes ficam a 3,5 m do bordo de baixo
  const abaixo: Rede = {
    origem: 'dxf', vaos: [vao('v1', 'BT', [[263, -6.5], [324, -6.5]])], postes: [poste('a', [263, -6.5]), poste('b', [324, -6.5])],
  };
  const dist = (r: Rede, ls: LinhaDxf[]) => {
    const [o] = ocupacoesSop(r, malhaReta(), {}, pista(ls));
    return { o, ...postesNaFaixa(r, o, null) };
  };
  it('bordo em 2 LINE com falha (entrada de rua) é um bordo só', () => {
    const { o, postes } = dist(abaixo, [
      linha('Rodoviária', [[100, -3], [280, -3]]), linha('Rodoviária', [[290, -3], [600, -3]]), linha('Rodoviária', [[100, 3], [600, 3]]),
    ]);
    expect(o.medida).toBe('pista do CAD');
    expect(o.pista!.largura).toBeCloseTo(6, 6);
    expect(postes.map((p) => p.distBordo)).toEqual([3.5, 3.5]);
  });
  it('poste além da ponta do bordo desenhado: mede pela reta do bordo estendida (até 50 m)', () => {
    const { postes, avisos } = dist(abaixo, [linha('Rodoviária', [[100, -3], [300, -3]]), linha('Rodoviária', [[100, 3], [300, 3]])]);
    expect(postes.map((p) => p.distBordo)).toEqual([3.5, 3.5]);
    expect(avisos.map((a) => a.codigo)).toEqual([]);
  });
  it('poste mais de 50 m além do bordo desenhado: aquele poste mede pela malha, com amarelo', () => {
    const { postes, avisos } = dist(abaixo, [linha('Rodoviária', [[100, -3], [250, -3]]), linha('Rodoviária', [[100, 3], [250, 3]])]);
    // x=263 fica 13 m além (bordo estendido); x=324 fica 74 m além: pela malha, sem a plataforma digitada não há distância
    expect(postes.map((p) => p.distBordo)).toEqual([3.5, null]);
    const a = avisos.filter((x) => x.codigo === 'SOP_PISTA_PELA_MALHA');
    expect(a.map((x) => x.nivel)).toEqual(['amarelo']);
    expect(a[0].texto).toContain('b');
    const r6 = postesNaFaixa(abaixo, ocupacoesSop(abaixo, malhaReta(), {}, pista([linha('Rodoviária', [[100, -3], [250, -3]]), linha('Rodoviária', [[100, 3], [250, 3]])]))[0], 6);
    expect(r6.postes.map((p) => p.distBordo)).toEqual([3.5, 3.5]);
  });
  it('um bordo e uma linha de eixo (3 m entre elas) não são pista: mede pela malha com amarelo', () => {
    const { o } = dist(abaixo, [linha('Rodoviária', [[100, -3], [600, -3]]), linha('Rodoviária', [[100, 0], [600, 0]])]);
    expect(o.medida).toBe('malha SOP');
    expect(o.avisos.map((a) => a.codigo)).toContain('SOP_PISTA_PELA_MALHA');
  });
  it('poste um pouco fora do bordo é positivo; em cima do bordo é zero', () => {
    const ls = [linha('Rodoviária', [[100, -3], [600, -3]]), linha('Rodoviária', [[100, 3], [600, 3]])];
    const r: Rede = { origem: 'dxf', vaos: [vao('v1', 'BT', [[263, -3.2], [324, -3]])], postes: [poste('a', [263, -3.2]), poste('b', [324, -3])] };
    const { postes } = dist(r, ls);
    expect(postes[0].distBordo).toBe(0.2);
    expect(Object.is(postes[1].distBordo, 0)).toBe(true);
  });
  it('mais de uma pista desenhada (4 bordos): não confia no CAD, mede pela malha com amarelo próprio', () => {
    const ls = [-3, 3, 15, 21].map((y) => linha('Rodoviária', [[100, y], [600, y]]));
    const { o, postes } = dist(abaixo, ls);
    expect(o.medida).toBe('malha SOP');
    expect(o.pista).toBeNull();
    const a = o.avisos.filter((x) => x.codigo === 'SOP_PISTA_CAD_AMBIGUA');
    expect(a.map((x) => x.nivel)).toEqual(['amarelo']);
    expect(a[0].texto).toBe('O CAD tem mais de uma pista desenhada na camada Rodoviária: a distância e os metros foram medidos pela malha SOP; confira no desenho');
    expect(o.avisos.map((x) => x.codigo)).not.toContain('SOP_PISTA_PELA_MALHA');
    expect(postes.map((p) => p.distBordo)).toEqual([null, null]);
    expect(PORQUE_AVISO.SOP_PISTA_CAD_AMBIGUA).toBeTruthy();
  });
  it('vermelho do poste perto escreve a distância com vírgula, como a tabela', () => {
    const { avisos } = dist(abaixo, [linha('Rodoviária', [[100, -5], [600, -5]]), linha('Rodoviária', [[100, 1], [600, 1]])]);
    expect(avisos.find((a) => a.codigo === 'SOP_POSTE_PERTO')!.texto).toContain('fica a 1,50 m do bordo da pista, menos de 3,00 m');
  });
  it('rede sem DXF (KML): o amarelo não fala de camada do CAD', () => {
    const [o] = ocupacoesSop(paralela, malhaReta());
    const a = o.avisos.find((x) => x.codigo === 'SOP_PISTA_PELA_MALHA')!;
    expect(a.texto).toBe('A rede não veio de um CAD com a pista desenhada: a distância e os metros foram medidos pela malha SOP e podem diferir alguns metros');
    expect(a.comoCorrigir).not.toMatch(/camada/i);
  });
  it('cópia da pista longe do eixo, rua perpendicular e um bordo só não contam: mede pela malha com amarelo', () => {
    const outras: LinhaDxf[] = [
      linha('Rodoviária', [[100, 121.5], [600, 121.5]]), linha('Rodoviária', [[100, 124.5], [600, 124.5]]), // cópia em meia escala
      linha('ESTRADA', [[280, 2], [280, 40]]), // rua que chega na rodovia
    ];
    for (const ls of [outras, [...outras, PISTA[0], PISTA[1]], []]) {
      const [o] = ocupacoesSop(paralela, malhaReta(), {}, pista(ls));
      expect(o.medida).toBe('malha SOP');
      const a = o.avisos.find((x) => x.codigo === 'SOP_PISTA_PELA_MALHA');
      expect(a?.nivel).toBe('amarelo');
      expect(a?.texto).toContain('A pista não está desenhada no CAD (camada RODOVIÁRIA)');
      expect(a?.texto).not.toMatch(/—/);
      // tudo como hoje: plataforma digitada
      expect(postesNaFaixa(paralela, o, 6).postes.map((p) => p.distBordo)).toEqual([9, 9]);
    }
  });
});

// T13 (d): a travessia tem um km só, o do ponto onde a rede cruza o eixo, como no processo enviado ("KM a", nunca "KM a ao KM a+0.001")
describe('km único da travessia', () => {
  it('kmIni = kmFim = km do cruzamento com o eixo; o ponto do cruzamento fica na ocupação', () => {
    const [o] = ocupacoesSop(redeBT([[495, -10], [505, 10]]), malhaReta());
    expect(o.tipo).toBe('travessia');
    expect(kmTexto(o.kmIni)).toBe('10.500');
    expect(o.kmFim).toBe(o.kmIni);
    expect(o.cruza?.[0]).toBeCloseTo(500, 6);
    expect(o.cruza?.[1]).toBeCloseTo(0, 6);
  });
  it('paralelismo continua com o km das duas pontas e sem ponto de cruzamento', () => {
    const [o] = ocupacoesSop(redeBT([[263, 8], [324, 8]]), malhaReta());
    expect([kmTexto(o.kmIni), kmTexto(o.kmFim)]).toEqual(['10.263', '10.324']);
    expect(o.cruza ?? null).toBeNull();
  });
  it('transversal: o ponto onde a rede sai da faixa, com o km dele', () => {
    const [o] = ocupacoesSop(redeMT([[500, 8], [500, 40]]), malhaReta());
    expect(o.tipo).toBe('transversal');
    expect(o.saidas).toHaveLength(1);
    expect(o.saidas![0].ponto[1]).toBeCloseTo(20, 3);
    expect(kmTexto(o.saidas![0].km)).toBe('10.500');
  });
});

// T13 (a) e (b): nome e situação de cada poste, pelo rótulo do poste no DXF (a coordenada escrita nele), como nas relações enviadas
describe('nome e situação dos postes', () => {
  const poste = (id: string, ponto: Pt, novo = false, numero: string | null = null): Rede['postes'][number] =>
    ({ id, ponto, numero, novo, coordEscrita: null, etiqueta: null });
  const texto = (linhas: string[], ponto: Pt = [0, 500]): TextoDxf => ({ camada: 'DESCRICAOPROJETADA', linhas, ponto, cor: null });
  // 3 postes da rede nova paralela ao eixo (x = 300, 340, 380; y = 9); o rótulo fica longe do poste (40 m), com a coordenada
  const r: Rede = {
    origem: 'dxf',
    vaos: [vao('v1', 'BT', [[300, 9], [340, 9]]), vao('v2', 'BT', [[340, 9], [380, 9]])],
    postes: [poste('a', [300, 9]), poste('b', [340, 9]), poste('c', [380, 9])],
  };
  const o = () => ocupacoesSop(r, malhaReta())[0];

  it('sem rótulo nem número: P1, P2, P3 na ordem da rede; situação pelo poste novo ou existente', () => {
    const { postes } = postesNaFaixa(r, o(), 6);
    expect(postes.map((p) => [p.nome, p.estado, p.situacao])).toEqual([
      ['P1', 'EXISTENTE', 'EXISTENTE'], ['P2', 'EXISTENTE', 'EXISTENTE'], ['P3', 'EXISTENTE', 'EXISTENTE'],
    ]);
  });
  it('rótulo com a coordenada do poste: tipo, novo (1), troca (3)+(1), transformador e o nome da última linha', () => {
    const rot = rotulosDosPostes([
      texto(['1000/12 M2', 'TR75', 'TT75KVA SPTR75', '(2)S2B', '300,9']),
      texto(['(3)300/9 S2N S2C', '(1)600/12^I2xS2B S2C', '340,8']),
      texto(['(1)600/12 M4', '0380,9', 'P7']),
      texto(['600/12 N1', '999,9']),
    ], r.postes);
    const { postes } = postesNaFaixa(r, o(), 6, { rotulos: rot });
    expect(postes.map((p) => [p.nome, p.estado, p.situacao])).toEqual([
      ['P1', 'EXISTENTE', 'EXISTENTE 1000/12 M2 (TRANSFORMADOR)'],
      ['P2', 'TROCA', 'A IMPLANTAR 600/12 (substitui 300/9)'],
      ['P7', 'A IMPLANTAR', 'A IMPLANTAR 600/12 M4'],
    ]);
  });
  it('coordenada escrita a mais de 10 m do poste não vale (rótulo de outro poste)', () => {
    const rot = rotulosDosPostes([texto(['(1)600/12 M4', '312,9'])], r.postes);
    expect(rot.size).toBe(0);
  });

  // 04/12: rótulo em pedaços soltos (OS de teste com o nome no círculo, o tipo numa linha e a coordenada embaixo, cada um
  // um texto) e coordenada escrita até 10 m do poste (decisão do Italo: liga só quando não há dúvida, com aviso amarelo)
  describe('rótulo em pedaços e coordenada até 10 m', () => {
    const solto = (linhas: string[], ponto: Pt, camada = '0'): TextoDxf => ({ camada, linhas, ponto, cor: null });
    // um rótulo como no CAD: coordenada embaixo, o tipo 3,3 m acima e o nome 6,4 m acima (posição do texto: [x, y])
    const pedacos = (coord: string, tipo: string, nome: string, x: number, y: number): TextoDxf[] => [
      solto([coord], [x, y], 'coords1'), solto([tipo], [x - 0.2, y + 3.3]), solto([nome], [x + 0.2, y + 6.4], 'mapa'),
    ];
    it('junta coordenada, tipo e nome soltos perto um do outro; o engaste de duas letras (MB3) entra no tipo', () => {
      const rot = rotulosDosPostes(pedacos('(0340,9)', '(1)600/12 MB3.3 A°93', 'P36', 0, 500), r.postes);
      expect(rot.get('b')).toEqual({ nome: 'P36', estado: 'A IMPLANTAR', tipo: '600/12 MB3' });
    });
    it('cada pedaço vai para a coordenada mais perto (dois rótulos lado a lado)', () => {
      const rot = rotulosDosPostes([...pedacos('(0300,9)', '(1)600/12 MB1', 'P1', 0, 500), ...pedacos('(0380,9)', '(1)600/12 NB1', 'P3', 12, 500)], r.postes);
      expect([rot.get('a')?.nome, rot.get('a')?.tipo, rot.get('c')?.nome, rot.get('c')?.tipo]).toEqual(['P1', '600/12 MB1', 'P3', '600/12 NB1']);
    });
    it('pedaço longe (mais de 15 m) da coordenada não entra', () => {
      const rot = rotulosDosPostes([solto(['(0340,9)'], [0, 500], 'coords1'), solto(['P9'], [0, 520], 'mapa')], r.postes);
      expect(rot.get('b')?.nome).toBeUndefined();
    });
    it('coordenada escrita a 5 m do poste, sem outro poste perto: liga', () => {
      const rot = rotulosDosPostes(pedacos('(0345,9)', '(1)600/12 MB1', 'P8', 0, 500), r.postes);
      expect(rot.get('b')?.nome).toBe('P8');
    });
    it('dois postes a até 10 m da coordenada escrita: não liga nenhum (dúvida)', () => {
      const perto = [poste('x', [0, 0]), poste('y', [8, 0])];
      expect(rotulosDosPostes(pedacos('(4,1)', '(1)600/12 MB1', 'P5', 0, 500), perto).size).toBe(0);
    });
    it('a mesma coordenada escrita em dois rótulos (a mais de 3 m): não liga nenhum', () => {
      const rot = rotulosDosPostes([...pedacos('(0345,9)', '(1)600/12 MB1', 'P37', 0, 500), ...pedacos('(0345,9)', '(1)600/12 MB1', 'P38', 0, 600)], r.postes);
      expect(rot.size).toBe(0);
    });
    it('até 3 m continua como antes: o mais perto liga, mesmo com outro poste a menos de 10 m', () => {
      const perto = [poste('x', [0, 0]), poste('y', [8, 0])];
      expect(rotulosDosPostes(pedacos('(1,0)', '(1)600/12 MB1', 'P5', 0, 500), perto).get('x')?.nome).toBe('P5');
    });
    it('coordenada sem rótulo (LOCAL DA OBRA) não toma o lugar do rótulo do poste', () => {
      const rot = rotulosDosPostes([solto(['0340,9'], [0, 400], 'LOCAL_DA_OBRA'), ...pedacos('(0340,9)', '(1)600/12 MB1', 'P2', 0, 500)], r.postes);
      expect(rot.get('b')?.nome).toBe('P2');
    });
    it('aviso amarelo com os rótulos cuja coordenada escrita fica a mais de 3 m do poste desenhado', () => {
      const textos = [
        ...pedacos('(0345,9)', '(1)600/12 MB1', 'P8', 0, 500),
        ...pedacos('(0380,3709)', '(1)600/12 MB1', 'P13', 0, 600),
        ...pedacos('(0300,9)', '(1)600/12 MB1', 'P1', 0, 700),
        solto(['0302,30'], [0, 800], 'TEXTO'),
      ];
      const a = avisoCoordenadasDosRotulos(textos, r.postes);
      expect(a?.nivel).toBe('amarelo');
      expect(a?.codigo).toBe('SOP_COORD_ROTULO');
      expect(a?.texto).toContain('P8 (5,00 m)');
      expect(a?.texto).toContain('P13 (3,70 km)');
      expect(a?.texto).not.toContain('P1 ');
      expect(PORQUE_AVISO.SOP_COORD_ROTULO).toBeTruthy();
      expect(avisoCoordenadasDosRotulos(pedacos('(0300,9)', '(1)600/12 MB1', 'P1', 0, 700), r.postes)).toBeNull();
    });
    it('aviso também quando dois rótulos de nomes diferentes têm a mesma coordenada escrita (mesmo perto do poste)', () => {
      const textos = [...pedacos('(0300,9)', '(1)600/12 MB1', 'P33', 0, 500), ...pedacos('(0300,9)', '(1)600/12 MB1', 'P34', 0, 600)];
      expect(avisoCoordenadasDosRotulos(textos, r.postes)?.texto).toContain('P33 e P34 com a mesma coordenada (300,9)');
      // a mesma etiqueta copiada duas vezes (mesmo nome) não é erro
      expect(avisoCoordenadasDosRotulos([...pedacos('(0300,9)', '(1)600/12 MB1', 'P1', 0, 500), ...pedacos('(0300,9)', '(1)600/12 MB1', 'P1', 0, 600)], r.postes)).toBeNull();
    });
  });
  it('o projetista corrige o nome e a situação de cada poste; o nome repetido do automático pula', () => {
    const { postes } = postesNaFaixa(r, o(), 6, { edicoes: { b: { nome: 'P0', estado: 'TROCA' }, c: { estado: 'A IMPLANTAR' }, a: { nome: 'P2' } } });
    expect(postes.map((p) => [p.nome, p.estado, p.situacao])).toEqual([
      ['P2', 'EXISTENTE', 'EXISTENTE'], ['P0', 'TROCA', 'A IMPLANTAR (substitui o existente)'], ['P3', 'A IMPLANTAR', 'A IMPLANTAR'],
    ]);
  });
  it('nome digitado igual ao de outro poste: amarelo dizendo quais (M3)', () => {
    // o automático já pula nome usado; o repetido vem de dois nomes digitados (ou de rótulo) iguais
    const { postes, avisos } = postesNaFaixa(r, o(), 6, { edicoes: { b: { nome: 'P5' }, c: { nome: 'p5' } } });
    expect(postes.map((p) => p.nome)).toEqual(['P1', 'P5', 'p5']);
    const a = avisos.filter((x) => x.codigo === 'SOP_NOME_REPETIDO');
    expect(a).toHaveLength(1);
    expect(a[0].nivel).toBe('amarelo');
    expect(a[0].texto).toBe('CE-999: o nome P5 está em mais de um poste (P5, p5)');
    expect(postesNaFaixa(r, o(), 6).avisos.some((x) => x.codigo === 'SOP_NOME_REPETIDO')).toBe(false);
  });
  it('número do poste novo lido pela rede (texto (1)... P12) vira P12', () => {
    const r2: Rede = { ...r, postes: [poste('a', [300, 9], true, '12'), poste('b', [340, 9]), poste('c', [380, 9])] };
    expect(postesNaFaixa(r2, ocupacoesSop(r2, malhaReta())[0], 6).postes.map((p) => p.nome)).toEqual(['P12', 'P2', 'P3']);
  });
});

// Decisões do Italo (04/12): D5, a travessia mede o vão de centro a centro dos postes (o vão do DXF nasce na borda do
// símbolo); D4, a transversal leva a derivação inteira para a Rev.08, o shapefile, o KML e a relação
describe('metros da travessia e da derivação (decisões de 04/12)', () => {
  const poste = (id: string, ponto: Pt): Rede['postes'][number] => ({ id, ponto, numero: null, novo: false, coordEscrita: null, etiqueta: null });
  // vão de A a B desenhado da borda de um símbolo (1,25 m do centro) à do outro
  const daBorda = (a: Pt, b: Pt): Pt[] => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
    return [[a[0] + 1.25 * ux, a[1] + 1.25 * uy], [b[0] - 1.25 * ux, b[1] - 1.25 * uy]];
  };
  it('travessia: o vão vale de centro a centro dos postes, não de borda a borda dos símbolos (D5)', () => {
    const a: Pt = [498, -12], b: Pt = [502, 12];
    const r: Rede = { origem: 'dxf', vaos: [vao('v1', 'BT', daBorda(a, b))], postes: [poste('a', a), poste('b', b)] };
    const [o] = ocupacoesSop(r, malhaReta());
    expect(o.tipo).toBe('travessia');
    expect(o.metros).toBeCloseTo(Math.hypot(4, 24), 6);
    expect(metrosDaOcupacao(o).BT).toBeCloseTo(Math.hypot(4, 24), 6);
  });
  it('travessia: vão com a etiqueta de metros fica com a etiqueta (ela já é o vão inteiro)', () => {
    const a: Pt = [498, -12], b: Pt = [502, 12];
    const r: Rede = { origem: 'dxf', vaos: [vao('v1', 'BT', daBorda(a, b), { vaoEtiqueta: 30 })], postes: [poste('a', a), poste('b', b)] };
    expect(ocupacoesSop(r, malhaReta())[0].metros).toBeCloseTo(30, 6);
  });
  it('paralelismo continua de borda a borda (o enviado bate assim; D5 é só da travessia)', () => {
    const a: Pt = [300, 9], b: Pt = [340, 9];
    const r: Rede = { origem: 'dxf', vaos: [vao('v1', 'BT', daBorda(a, b))], postes: [poste('a', a), poste('b', b)] };
    const [o] = ocupacoesSop(r, malhaReta());
    expect(o.tipo).toBe('paralelismo');
    expect(o.metros).toBeCloseTo(37.5, 6);
  });
  it('transversal: derivação = a rede nova ligada à ocupação, do mesmo tipo, desde a rede existente até a ponta (D4)', () => {
    // MT nova: entra na faixa em (500, 8), sai e segue até (500, 100); BT nova pendurada na ponta e MT existente não contam
    const r: Rede = {
      origem: 'dxf',
      vaos: [
        vao('v1', 'MT', [[500, 8], [500, 40]]),
        vao('v2', 'MT', [[500, 41], [500, 100]], { vaoEtiqueta: 60 }),
        vao('v3', 'BT', [[500, 100], [540, 100]]),
        vao('v4', 'MT', [[500, 8], [900, 8]], { situacao: 'existente' }),
        vao('v5', 'MT', [[1500, 300], [1500, 330]]),
      ],
      postes: [poste('a', [500, 8]), poste('b', [500, 40.5]), poste('c', [500, 100])],
    };
    const [o] = ocupacoesSop(r, malhaReta());
    expect(o.tipo).toBe('transversal');
    expect(o.metros).toBeCloseTo(12, 6);
    expect(o.derivacao).toBeCloseTo(32 + 60, 6);
    expect(metrosDaOcupacao(o)).toEqual({ BT: 0, MT: o.derivacao, CONJ: 0 });
  });
  it('paralelismo e travessia não têm derivação: a Rev.08 leva os metros da ocupação', () => {
    const [o] = ocupacoesSop(redeBT([[263, 8], [324, 8]]), malhaReta());
    expect(o.derivacao ?? null).toBeNull();
    expect(metrosDaOcupacao(o).BT).toBeCloseTo(61, 6);
  });
});
