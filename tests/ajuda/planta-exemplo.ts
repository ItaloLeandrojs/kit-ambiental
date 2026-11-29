// Casos inventados da planta (OS 0000000001), para os testes do pacote e para a prova no QGIS.
// Nada aqui é real: obra, empresa, RT, áreas e municípios são de exemplo.
import { zlibSync } from 'fflate';
import type { EntradaPlanta } from '../../src/nucleo/planta-textos.ts';
import type { AreaConfirmada, Caso, Intervencao, Trecho } from '../../src/nucleo/caso.ts';
import { dadosVazios, type Empresa, type Imagem, type Responsavel } from '../../src/nucleo/obra.ts';
import type { AreaProtegida, BaseAreas, Orgao } from '../../src/nucleo/areas.ts';
import type { Arvore } from '../../src/nucleo/arvores.ts';
import type { Poste, Pt, Rede, TipoRede, Vao } from '../../src/nucleo/tipos.ts';

export const OS = '0000000001';
// interior do Ceará (EPSG:31984), como a prova da Tarefa 5
const X = 511800;
const Y = 9600600;
const pt = (x: number, y: number): Pt => [X + x, Y + y];
const retangulo = (x0: number, y0: number, x1: number, y1: number): Pt[] => [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1), pt(x0, y0)];
let seq = 0;
const area = (nome: string, pasta: string[], x0: number, y0: number, x1: number, y1: number): AreaProtegida =>
  ({ id: ++seq, nome, pasta, atributos: {}, poligonos: [[retangulo(x0, y0, x1, y1)]], linhas: [], caixa: [X + x0, Y + y0, X + x1, Y + y1] });
const vao = (id: string, pts: Pt[], tipo: TipoRede): Vao => ({ id, pts, camada: 'C', tipo, situacao: 'novo', motivo: '' });
const poste = (id: string, ponto: Pt, numero: string | null): Poste => ({ id, ponto, numero, novo: true, coordEscrita: null, etiqueta: null });
const comp = (p: Pt[]): number => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);
const trecho = (pts: Pt[], tipo: TipoRede): Trecho => ({ tipo, metros: comp(pts), pts, de: null, ate: null });
const orgao = (categoria: string): Orgao => ({ categoria, esfera: 'federal', licencia: 'X', gestor: 'Y' });
const iv = (a: AreaProtegida | AreaConfirmada, trechos: Trecho[], categoria: string | null, postesSemRede: Intervencao['postesSemRede'] = [], hectares = 0): Intervencao => ({
  area: a, orgao: categoria ? orgao(categoria) : null, trechos, metros: { MT: 0, BT: 0, CONJ: 0 }, postesSemRede, hectares,
});
const casoDe = (ivs: Intervencao[]): Caso => ({ municipio: null, litoral: false, intervencoes: ivs, proximas: [], avisos: [] });
const app = (nome: string, x0: number, y0: number, x1: number, y1: number, aguaId: number): AreaConfirmada =>
  ({ nome, tipo: 'APP', poligonos: [[retangulo(x0, y0, x1, y1)]], largura: 50, aguaId });

// ---------- PNG de verdade (o QGIS desenha a imagem do carimbo) ----------

const TABELA_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b: Uint8Array): number => {
  let c = 0xffffffff;
  for (const x of b) c = TABELA_CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const u32 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
function pedaco(tipo: string, dados: Uint8Array): number[] {
  const corpo = new Uint8Array([...tipo].map((c) => c.charCodeAt(0)).concat([...dados]));
  return [...u32(dados.length), ...corpo, ...u32(crc32(corpo))];
}

/** PNG RGB de uma cor só, de `largura` x `altura` pontos. */
export function pngLiso(largura: number, altura: number, cor: [number, number, number]): Imagem {
  const linha = [0, ...Array.from({ length: largura }, () => cor).flat()];
  const bruto = new Uint8Array(Array.from({ length: altura }, () => linha).flat());
  const ihdr = new Uint8Array([...u32(largura), ...u32(altura), 8, 2, 0, 0, 0]);
  const bytes = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...pedaco('IHDR', ihdr), ...pedaco('IDAT', zlibSync(bruto)), ...pedaco('IEND', new Uint8Array(0)),
  ]);
  return { bytes, tipo: 'png', largura, altura };
}

// ---------- dados comuns ----------

function municipios(): AreaProtegida[] {
  return [
    area('Município Exemplo', ['Municípios_CE'], -8000, -8000, 9000, 8000),
    area('Vizinho Um', ['Municípios_CE'], -8000, 8000, 9000, 20000),
    area('Vizinho Dois', ['Municípios_CE'], 9000, -8000, 22000, 8000),
  ];
}

export const empresaExemplo = (): Empresa => ({
  nome: 'Empresa Exemplo Ltda', cnpj: '00.000.000/0001-00', endereco: 'Rua Exemplo, 100', municipio: 'Fortaleza - CE',
  telefone: '(00) 0000-0000', email: 'contato@exemplo.com.br', logo: pngLiso(80, 22, [30, 30, 30]),
});
export const rtExemplo = (): Responsavel => ({
  nome: 'Fulano de Tal', registro: '000000000-0', rnp: '0000000000', email: 'rt@exemplo.com.br', assinatura: pngLiso(108, 30, [20, 20, 120]),
});

function dados(): EntradaPlanta['dados'] {
  const d = dadosVazios();
  d.interessado = { nome: 'Fulano de Tal', endereco: 'Sítio Exemplo, s/n', bairro: 'Zona rural', cep: '00000-000' };
  d.obra = { endereco: 'Estrada Exemplo', municipio: 'Município Exemplo', sed: 'SED Exemplo', alimentador: 'XYZ01C1', csi: 'X0001', dataSob: '2026-11-03', zona: 'RURAL' };
  d.finalidade = { tipo: 'extensao', fases: null, texto: '' };
  return d;
}

const comum = (caso: Caso, rede: Rede, areas: AreaProtegida[]): EntradaPlanta => ({
  caso, rede, uc: null, arvores: [], limpeza: [], os: OS,
  base: { revisao: 'inventada', data: '', areas, municipios: municipios() } satisfies BaseAreas,
  dados: dados(), empresa: empresaExemplo(), rt: rtExemplo(), assinar: true, logoEnel: pngLiso(60, 22, [200, 0, 0]), data: new Date(2026, 10, 26),
});

// ---------- os três casos ----------

/**
 * Uma folha só (1:5.000): MT de 600 m e BT de 400 m; a MT cruza a APP de um açude (120 m) e uma área de outra
 * categoria (150 m); a BT cruza um assentamento (200 m). Com UC, poda, supressão e limpeza. Duas categorias de área.
 */
export function casoUmaFolha(): EntradaPlanta {
  const mt = [pt(0, 0), pt(300, 0), pt(600, 0)];
  const bt = [pt(600, 0), pt(600, -200), pt(600, -400)];
  const rede: Rede = { origem: 'dxf', vaos: [vao('mt', mt, 'MT'), vao('bt', bt, 'BT')], postes: [pt(0, 0), pt(300, 0), pt(600, 0), pt(600, -200), pt(600, -400)].map((p, i) => poste(`p${i + 1}`, p, `P${i + 1}`)) };
  const acude = area('Açude Exemplo', ['Hidrografia'], 130, 40, 190, 110);
  const appAcude = app('APP DO AÇUDE EXEMPLO', 100, -30, 220, 140, acude.id);
  const reserva = area('Reserva Exemplo', ['Reservas'], 320, -60, 470, 60);
  const assent = area('Assentamento Exemplo', ['Assentamentos'], 560, -300, 700, -100);
  const caso = casoDe([
    iv(appAcude, [trecho([pt(100, 0), pt(220, 0)], 'MT')], null),
    iv(reserva, [trecho([pt(320, 0), pt(470, 0)], 'MT')], 'RESERVA EXEMPLO (ÓRGÃO EXEMPLO)'),
    iv(assent, [trecho([pt(600, -100), pt(600, -300)], 'BT')], 'ASSENTAMENTO (INCRA)'),
  ]);
  const e = comum(caso, rede, [acude, reserva, assent]);
  const arv = (id: string, intervencao: 'poda' | 'supressao', p: Pt): Arvore => ({ id, foto: `${id}.jpg`, ponto: p, especie: 'Exemplo', intervencao });
  e.uc = { ponto: pt(620, -410), dentro: [], emApp: false };
  e.arvores = [arv('a1', 'poda', pt(520, 8)), arv('a2', 'supressao', pt(540, -6))];
  e.limpeza = [retangulo(500, -10, 560, 10)];
  return e;
}

/** Geral (1:20.000) e 2 detalhes: MT de 3 km, que cruza 30 m da APP de dois açudes longe um do outro. Só MT. */
export function casoDoisDetalhes(): EntradaPlanta {
  const mt = [pt(-1500, 0), pt(0, 0), pt(1500, 0)];
  const rede: Rede = { origem: 'dxf', vaos: [vao('mt1', mt.slice(0, 2), 'MT'), vao('mt2', mt.slice(1), 'MT')], postes: mt.map((p, i) => poste(`p${i + 1}`, p, `P${i + 1}`)) };
  const acude1 = area('Açude Um', ['Hidrografia'], -1000, 20, -960, 60);
  const acude2 = area('Açude Dois', ['Hidrografia'], 1000, 20, 1040, 60);
  const caso = casoDe([
    iv(app('APP DO AÇUDE UM', -1000, -10, -970, 90, acude1.id), [trecho([pt(-1000, 0), pt(-970, 0)], 'MT')], null),
    iv(app('APP DO AÇUDE DOIS', 1000, -10, 1030, 90, acude2.id), [trecho([pt(1000, 0), pt(1030, 0)], 'MT')], null),
  ]);
  return comum(caso, rede, [acude1, acude2]);
}

/** Obra só de poste: um poste novo dentro de um assentamento, sem vão novo, sem UC. */
export function casoSoPoste(): EntradaPlanta {
  const p1 = poste('p1', pt(0, 0), 'P1');
  const rede: Rede = { origem: 'dxf', vaos: [], postes: [p1] };
  const assent = area('Assentamento Exemplo', ['Assentamentos'], -150, -150, 150, 150);
  const caso = casoDe([iv(assent, [], 'ASSENTAMENTO (INCRA)', [{ poste: p1, m2: 0.5 }], 0.00005)]);
  return comum(caso, rede, [assent]);
}
