// Dados inventados da planta (OS 0000000001), para montar o modelo do QGIS e para a prova de exportação.
// Uso: node scripts/prova-planta.ts dados <pasta>       grava as camadas GeoJSON do núcleo e dados.json
//      node scripts/prova-planta.ts preencher <pasta>   preenche src/planta/modelo.qgs com valores inventados
//                                                       e grava "<pasta>/0000000001 PLANTA.qgz" (só para a prova)
// A pasta fica FORA do repositório (a foto da Esri nunca entra nele). Tudo aqui é inventado.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { camadasDaPlanta, caixaMiniMapa } from '../src/nucleo/planta-camadas.ts';
import { montarPlanta, type EntradaPlanta } from '../src/nucleo/planta-textos.ts';
import type { AreaConfirmada, Caso, Intervencao, Trecho } from '../src/nucleo/caso.ts';
import { dadosVazios, type Empresa, type Imagem, type Responsavel } from '../src/nucleo/obra.ts';
import type { AreaProtegida, BaseAreas } from '../src/nucleo/areas.ts';
import type { Arvore } from '../src/nucleo/arvores.ts';
import type { Poste, Pt, Rede, TipoRede, Vao } from '../src/nucleo/tipos.ts';
import { ROTULOS_PLANTA } from '../src/regras/textos-planta.ts';

const OS = '0000000001';
// perto de (511800, 9600600), no interior do Ceará, para a foto da Esri mostrar terra
const X = 511800;
const Y = 9600600;
const pt = (x: number, y: number): Pt => [X + x, Y + y];
const anel = (pts: [number, number][]): Pt[] => [...pts.map(([x, y]) => pt(x, y)), pt(pts[0][0], pts[0][1])];
const caixaDe = (a: Pt[]): [number, number, number, number] =>
  [Math.min(...a.map((p) => p[0])), Math.min(...a.map((p) => p[1])), Math.max(...a.map((p) => p[0])), Math.max(...a.map((p) => p[1]))];
let seq = 0;
const areaBase = (nome: string, pasta: string[], pts: [number, number][]): AreaProtegida => {
  const a = anel(pts);
  return { id: ++seq, nome, pasta, atributos: {}, poligonos: [[a]], linhas: [], caixa: caixaDe(a) };
};
const comp = (p: Pt[]): number => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);
const vao = (id: string, pts: Pt[], tipo: TipoRede): Vao => ({ id, pts, camada: 'C', tipo, situacao: 'novo', motivo: '' });
const poste = (n: number, ponto: Pt): Poste => ({ id: `p${n}`, ponto, numero: `P${n}`, novo: true, coordEscrita: null, etiqueta: null });
const trecho = (pts: Pt[], tipo: TipoRede): Trecho => ({ tipo, metros: comp(pts), pts, de: null, ate: null });
const ponto = (t: number, a: Pt, b: Pt): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

export function entradaInventada(): EntradaPlanta {
  // rede: MT descendo para o sudeste, BT descendo para o sul e uma conjugada curta
  const mt = [pt(0, 500), pt(150, 380), pt(300, 260), pt(430, 170)];
  const bt = [pt(430, 170), pt(470, 60), pt(420, -80), pt(330, -230), pt(260, -380), pt(220, -520)];
  const conj = [pt(430, 170), pt(560, 200)];
  const vaos = [vao('mt', mt, 'MT'), vao('bt', bt, 'BT'), vao('conj', conj, 'CONJ')];
  const vertices = [...mt, ...bt.slice(1), conj[1]];
  const rede: Rede = { origem: 'dxf', vaos, postes: vertices.map((p, i) => poste(i + 1, p)) };

  // açude e a APP dele: a MT passa só 19 m dentro da APP (vira folha de detalhe)
  const acude = areaBase('Açude Exemplo', ['Hidrografia'], [[236, 322], [262, 316], [300, 334], [306, 372], [270, 392], [238, 370]]);
  const app: AreaConfirmada = { nome: 'APP DO AÇUDE EXEMPLO', tipo: 'APP', poligonos: [[anel([[230, 296], [245, 296], [245, 330], [230, 330]])]], largura: 50, aguaId: acude.id };
  const dentroApp = [ponto((230 - 150) / 150, mt[1], mt[2]), ponto((245 - 150) / 150, mt[1], mt[2])];
  // riacho só de linha (como os rios do KMZ) e a APP dele, cruzada pela BT: a camada AGUA leva polígono e linha
  const riacho: AreaProtegida = { id: ++seq, nome: 'Riacho Exemplo', pasta: ['Hidrografia'], atributos: {}, poligonos: [],
    linhas: [[pt(250, -150), pt(330, -152), pt(400, -148), pt(520, -150)]], caixa: caixaDe([pt(250, -152), pt(520, -148)]) };
  const appRiacho: AreaConfirmada = { nome: 'APP DO RIACHO EXEMPLO', tipo: 'APP', poligonos: [[anel([[250, -165], [520, -165], [520, -135], [250, -135]])]], largura: 15, aguaId: riacho.id };
  const dentroRiacho = [ponto(55 / 150, bt[2], bt[3]), ponto(85 / 150, bt[2], bt[3])];
  // assentamento cruzado pela BT
  const assent = areaBase('Assentamento Exemplo', ['Assentamentos'], [[150, -300], [460, -300], [460, -620], [150, -620]]);
  const dentroAssent = [ponto(70 / 150, bt[3], bt[4]), bt[4], bt[5]];
  const iv = (area: AreaProtegida | AreaConfirmada, trechos: Trecho[], categoria: string | null): Intervencao => ({
    area, orgao: categoria ? { categoria, esfera: 'federal', licencia: 'X', gestor: 'Y' } : null, trechos,
    metros: { MT: 0, BT: 0, CONJ: 0 }, postesSemRede: [], hectares: 0,
  });
  const caso: Caso = {
    municipio: null, litoral: false, avisos: [], proximas: [],
    intervencoes: [iv(app, [trecho(dentroApp, 'MT')], null), iv(appRiacho, [trecho(dentroRiacho, 'BT')], null),
      iv(assent, [trecho(dentroAssent, 'BT')], 'ASSENTAMENTO (INCRA)')],
  };

  // o município da obra e os vizinhos (polígonos inventados)
  const municipios = [
    areaBase('Município Exemplo', ['Municípios_CE'], [[-9000, -7000], [2000, -9500], [9500, -6000], [8000, 4000], [3000, 9000], [-7000, 7500]]),
    areaBase('Vizinho Um', ['Municípios_CE'], [[-7000, 7500], [3000, 9000], [2000, 19000], [-12000, 17000]]),
    areaBase('Vizinho Dois', ['Municípios_CE'], [[3000, 9000], [8000, 4000], [19000, 6000], [18000, 18000], [2000, 19000]]),
    areaBase('Vizinho Três', ['Municípios_CE'], [[8000, 4000], [9500, -6000], [20000, -9000], [19000, 6000]]),
    areaBase('Vizinho Quatro', ['Municípios_CE'], [[-9000, -7000], [2000, -9500], [9500, -6000], [20000, -9000], [10000, -20000], [-14000, -18000]]),
    areaBase('Vizinho Cinco', ['Municípios_CE'], [[-9000, -7000], [-7000, 7500], [-12000, 17000], [-22000, 5000], [-14000, -18000]]),
  ];
  const base: BaseAreas = { revisao: 'inventada', data: '', areas: [acude, riacho, assent], municipios };

  const d = dadosVazios();
  d.interessado = { nome: 'Fulano de Tal', endereco: 'Sítio Exemplo, s/n', bairro: 'Zona rural', cep: '00000-000' };
  d.obra = { endereco: 'Estrada Exemplo', municipio: 'Município Exemplo', sed: 'SED Exemplo', alimentador: 'XYZ01C1', csi: 'X0001', dataSob: '2026-11-03', zona: 'RURAL' };
  d.finalidade = { tipo: 'extensao', fases: null, texto: '' };
  const png: Imagem = { bytes: new Uint8Array([1]), tipo: 'png', largura: 40, altura: 20 };
  const empresa: Empresa = { nome: 'Empresa Exemplo Ltda', cnpj: '00.000.000/0001-00', endereco: 'Rua Exemplo, 100', municipio: 'Fortaleza - CE', telefone: '(00) 0000-0000', email: 'contato@exemplo.com.br', logo: png };
  const rt: Responsavel = { nome: 'Fulano de Tal', registro: '000000000-0', rnp: '0000000000', email: 'rt@exemplo.com.br', assinatura: png };
  const arv = (id: string, intervencao: 'poda' | 'supressao', p: Pt): Arvore => ({ id, foto: `${id}.jpg`, ponto: p, especie: 'Exemplo', intervencao });
  const limpeza = [anel([[436, -20], [462, -20], [462, 20], [436, 20]])];
  return {
    caso, rede, uc: { ponto: pt(210, -532), dentro: [], emApp: false },
    arvores: [arv('a1', 'poda', pt(462, 40)), arv('a2', 'poda', pt(470, 30)), arv('a3', 'supressao', pt(445, 5))],
    limpeza, os: OS, base, dados: d, empresa, rt, assinar: true, logoEnel: png, data: new Date(2026, 10, 23),
  };
}

// valores inventados de cada marcador, para a prova (o site preenche os de verdade na Tarefa 6)
function marcadores(e: EntradaPlanta, fonte: number): Record<string, string> {
  const c = caixaMiniMapa(e);
  return {
    OS, LINHA: 'MUNICÍPIO EXEMPLO | XYZ01C1', DATA: '23/11/2026', EMPRESA: 'EMPRESA EXEMPLO LTDA',
    EMPRESA_ENDERECO: 'Rua Exemplo, 100 · Fortaleza - CE', EMPRESA_CNPJ: '00.000.000/0001-00', EMPRESA_EMAIL: 'contato@exemplo.com.br',
    RT: 'Fulano de Tal', RT_REGISTRO: '000000000-0', RT_EMAIL: 'rt@exemplo.com.br', MARCA: '0000000001/5000.1000/A/0000',
    FONTE_QUADRO: String(fonte), MUNICIPIO: 'MUNICÍPIO EXEMPLO',
    MINI1_X0: c[0].toFixed(1), MINI1_Y0: c[1].toFixed(1), MINI1_X1: c[2].toFixed(1), MINI1_Y1: c[3].toFixed(1),
  };
}

function gravarDados(pasta: string): void {
  mkdirSync(pasta, { recursive: true });
  const e = entradaInventada();
  const p = montarPlanta(e);
  const estados = JSON.parse(readFileSync('public/base/estados.json', 'utf8'));
  const cs = camadasDaPlanta(e, p, estados);
  for (const c of cs) writeFileSync(join(pasta, c.arquivo), c.texto);
  const dados = {
    os: OS,
    blocos: cs.map((c) => ({ bloco: c.bloco, arquivo: c.arquivo, nomeLegenda: c.nomeLegenda })),
    rotulos: ROTULOS_PLANTA,
    fonteQuadro: p.fonteQuadro,
    folhas: p.folhas.map((f) => ({ numero: f.numero, escala: f.escala, grade: f.grade, detalhe: f.detalhe, caixa: f.caixa })),
    marcadores: marcadores(e, p.fonteQuadro),
  };
  writeFileSync(join(pasta, 'dados.json'), JSON.stringify(dados, null, 2));
  console.log(`${cs.length} camadas em ${pasta}: ${cs.map((c) => c.bloco).join(', ')}`);
  console.log(`folhas: ${p.folhas.map((f) => `${f.numero} 1:${f.escala}${f.detalhe ? ' detalhe' : ''}`).join('; ')}; fonte do quadro ${p.fonteQuadro}`);
}

const escXml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// só para a prova: o preenchimento de verdade (com escape de [% e tudo o mais) é da Tarefa 6
function preencher(pasta: string): void {
  const dados = JSON.parse(readFileSync(join(pasta, 'dados.json'), 'utf8')) as {
    blocos: { bloco: string; arquivo: string; nomeLegenda: string | null }[]; marcadores: Record<string, string>;
  };
  let t = readFileSync('src/planta/modelo.qgs', 'utf8');
  const tem = new Set(dados.blocos.map((b) => b.bloco));
  const areas = dados.blocos.filter((b) => b.bloco.startsWith('AREA_'));
  const bloco = (nome: string): RegExp => new RegExp(`<!--INI:${nome}-->([\\s\\S]*?)<!--FIM:${nome}-->`, 'g');
  t = t.replace(bloco('AREA'), (_, miolo: string) => areas.map((a, k) => miolo
    .replaceAll('kit_area_0', `kit_area_${k + 1}`)
    .replaceAll('{{AREA_NOME}}', escXml(a.nomeLegenda ?? a.bloco))
    .replaceAll('{{AREA_ARQUIVO}}', escXml(a.arquivo))).join(''));
  const sempre = new Set(['LOGO_EMPRESA', 'LOGO_ENEL', 'ASSINATURA', 'TRECHOS']);
  t = t.replace(/<!--INI:([A-Z_0-9]+)-->([\s\S]*?)<!--FIM:\1-->/g, (_, nome: string, miolo: string) => (tem.has(nome) || sempre.has(nome) ? miolo : ''));
  for (const [k, v] of Object.entries(dados.marcadores)) t = t.replaceAll(`{{${k}}}`, escXml(v));
  if (/\{\{|<!--INI:/.test(t)) throw new Error('sobrou marcador ou bloco no modelo preenchido');
  const nome = `${OS} PLANTA`;
  writeFileSync(join(pasta, `${nome}.qgs`), t);
  writeFileSync(join(pasta, `${nome}.qgz`), zipSync({ [`${nome}.qgs`]: strToU8(t) }));
  console.log(`gravado ${join(pasta, `${nome}.qgz`)}`);
}

const [modo, pasta] = process.argv.slice(2);
if (modo === 'dados' && pasta) gravarDados(pasta);
else if (modo === 'preencher' && pasta) preencher(pasta);
else {
  console.error('Uso: node scripts/prova-planta.ts dados|preencher <pasta>');
  process.exit(1);
}
