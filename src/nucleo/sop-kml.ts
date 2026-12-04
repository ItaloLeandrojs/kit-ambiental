// Arquivos da ocupação SOP: KML (igual ao enviado à mão), shapefile da rede e e-mail da consulta prévia dos limites.
import type { CamadaKit } from './shp.ts';
import type { Projetista } from './requerimento.ts';
import { cruzamento, kmTexto, metrosDosDocumentos, type OcupacaoSop, type PosteSop } from './sop.ts';
import type { Pt, Rede, Vao } from './tipos.ts';
import { redeNova } from './rede.ts';
import { deUtm } from './utm.ts';
import { CAMPOS_SHP_SOP, EMAIL_CONSULTA_ASSUNTO, EMAIL_CONSULTA_CORPO, EMAIL_SOP, OCUPACAO_SHP, PRJ_SIRGAS_GRAUS, TIPO_SHP } from '../regras/sop.ts';

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const brNum = (v: number): string => v.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const coordenada = (p: Pt): string => { const [lon, lat] = deUtm(p); return `${lon.toFixed(8)},${lat.toFixed(8)},0`; };
const coords = (pts: Pt[]): string => pts.map(coordenada).join(' ');
const ponto = (p: Pt): string => `${Math.round(p[0])},${Math.round(p[1])}`;

function pino(nome: string, desc: string, p: Pt): string {
  const [lon, lat] = deUtm(p);
  const olhar = `<LookAt><longitude>${lon.toFixed(8)}</longitude><latitude>${lat.toFixed(8)}</latitude><altitude>0</altitude><heading>0</heading><tilt>0</tilt><range>60</range><altitudeMode>relativeToGround</altitudeMode></LookAt>`;
  return `<Placemark><name>${esc(nome)}</name><description>${esc(desc)}</description>${olhar}<styleUrl>#pino</styleUrl><Point><altitudeMode>clampToGround</altitudeMode><coordinates>${coordenada(p)}</coordinates></Point></Placemark>`;
}

function linha(nome: string, partes: Pt[][], estilo: string, desc = ''): string {
  const ls = partes.map((pts) => `<LineString><tessellate>1</tessellate><altitudeMode>clampToGround</altitudeMode><coordinates>${coords(pts)}</coordinates></LineString>`);
  const geo = ls.length === 1 ? ls[0] : `<MultiGeometry>${ls.join('')}</MultiGeometry>`;
  return `<Placemark><name>${esc(nome)}</name>${desc ? `<description>${esc(desc)}</description>` : ''}${estilo}${geo}</Placemark>`;
}

const estiloLinha = (cor: string, largura: number): string => `<Style><LineStyle><color>${cor}</color><width>${largura}</width></LineStyle></Style>`;
// T13 (f): nomes das pastas como nos KML enviados
const PASTA: Record<OcupacaoSop['tipo'], string> = { paralelismo: 'PARALELISMO 01', travessia: 'TRAVESSIA 01', transversal: 'OCUPAÇÃO 01' };
const TENSAO_TEXTO = { BT: 'baixa tensão', MT: 'média tensão' } as const;
// metros com vírgula, sem ",00", como nos KML enviados ("21 m", "52,38 m": exemplos inventados)
const metrosTexto = (v: number): string => brNum(Math.round(v * 100) / 100).replace(/,00$/, '');

// cabo na etiqueta do vão ("etiqueta (1)AM035T30" = AM035T, "(1)P2AN01027" = P2AN010): o código sem os metros do fim
const RE_CABO_MOTIVO = /etiqueta\s+(?:\(\d\)|\/\d\/)\s*((?:\d?[A-Z]{1,3}|[A-Z]\d[A-Z]{1,3})\d{3}[A-Z]?)/;
const caboDoVao = (v: Vao): string | null => RE_CABO_MOTIVO.exec(v.motivo)?.[1] ?? null;

/**
 * Cabo da ocupação (vai no KML e no shapefile, como nos enviados): o da etiqueta dos vãos da ocupação; se nenhum tem
 * etiqueta (vão marcado na tela), o mais usado nos vãos da rede nova do mesmo tipo. '' quando a rede não diz.
 */
export function caboDaOcupacao(rede: Rede, o: OcupacaoSop): string {
  const maisUsado = (vs: Vao[]): string => {
    const n = new Map<string, number>();
    for (const v of vs) { const c = caboDoVao(v); if (c) n.set(c, (n.get(c) ?? 0) + 1); }
    return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  };
  const tipos = new Set(o.vaos.map((v) => v.tipo));
  return maisUsado(o.vaos) || maisUsado(redeNova(rede).filter((v) => tipos.has(v.tipo)));
}

// "EXISTENTE 600/12 N1 (FORA DA FAIXA)" vira "Existente 600/12 N1 (fora da faixa)", como nos pinos enviados
const frasePoste = (situacao: string): string => situacao
  .replace(/^A IMPLANTAR/, 'A implantar').replace(/^EXISTENTE/, 'Existente')
  .replace('(TRANSFORMADOR)', '(transformador)').replace('(FORA DA FAIXA)', '(fora da faixa)');

/**
 * KML da ocupação, como os enviados (T13): pasta da rede (um pino por poste, o primeiro e o último com INÍCIO/FIM; na
 * travessia o pino do cruzamento com o km; na transversal o pino do fim no limite da faixa; o pino da UC; a linha da
 * rede com o cabo) e pasta da rodovia (os dois limites, pelo lado de cada poste na travessia, e o eixo).
 * extra.cabo: código do cabo (caboDaOcupacao); extra.uc: ponto da UC (UTM).
 */
export function kmlOcupacao(os: string, o: OcupacaoSop, postes: PosteSop[], extra: { cabo?: string; uc?: Pt | null } = {}): string {
  const largura = `${o.largura} m`;
  const kmTrecho = o.tipo === 'travessia' ? `KM ${kmTexto(o.kmIni)}` : `KM ${kmTexto(o.kmIni)} AO KM ${kmTexto(o.kmFim)}`;
  const saida = o.tipo === 'transversal' ? o.saidas?.[0] ?? null : null;
  // transversal: começa no km que não é o da saída da faixa
  const kmInicio = o.tipo === 'transversal' && saida
    ? (Math.abs(saida.km - o.kmFim) <= Math.abs(saida.km - o.kmIni) ? o.kmIni : o.kmFim) : o.kmIni;
  const marca = (i: number): string => {
    const ultimo = i === postes.length - 1 && i > 0;
    if (o.tipo === 'travessia') return i === 0 ? ' | INÍCIO DA TRAVESSIA' : ultimo ? ' | FIM DA TRAVESSIA' : '';
    if (o.tipo === 'paralelismo') return i === 0 ? ` | INÍCIO DO PARALELISMO (KM ${kmTexto(o.kmIni)})` : ultimo ? ` | FIM DO PARALELISMO (KM ${kmTexto(o.kmFim)})` : '';
    return i === 0 ? ` | INÍCIO DA OCUPAÇÃO (KM ${kmTexto(kmInicio)})` : '';
  };
  const pinos = postes.map((p, i) => {
    const dist = p.distBordo === null ? 'Distância ao bordo da pista: não informada.' : `Distância ao bordo da pista: ${brNum(p.distBordo)} m.`;
    return pino(`${p.nome}${marca(i)} (0${ponto(p.poste.ponto)})`, `Poste ${frasePoste(p.situacao)}. ${dist} UTM SIRGAS 2000, fuso 24S.`, p.poste.ponto);
  });
  if (o.tipo === 'travessia' && o.cruza) {
    pinos.splice(Math.min(1, pinos.length), 0, pino(`${PASTA.travessia} | KM ${kmTexto(o.kmIni)}`, `Cruzamento da rede ${o.tensao} com o eixo da ${o.rodovia}.`, o.cruza));
  }
  if (saida) {
    pinos.push(pino(`FIM DA OCUPAÇÃO | LIMITE DA FAIXA (KM ${kmTexto(saida.km)})`, `Ponto onde a ${o.tensao} nova sai da faixa de domínio (${largura} do eixo).`, saida.ponto));
  }
  const cabo = extra.cabo ? ` (${extra.cabo})` : '';
  const partesRede = o.vaos.filter((v) => v.pts.length >= 2).map((v) => v.pts);
  // D4 (04/12): na transversal o total é a derivação inteira (a linha desenhada continua só com os vãos da ocupação)
  const nomeRede = o.tipo === 'transversal'
    ? `REDE ${o.tensao} NOVA${cabo} | ${metrosTexto(metrosDosDocumentos(o))} m (${metrosTexto(o.metros)} m dentro da faixa)`
    : `REDE ${o.tensao}${cabo} | ${metrosTexto(o.metros)} m`;
  const descRede = o.tipo === 'travessia' ? `Travessia aérea de ${TENSAO_TEXTO[o.tensao]}.`
    : o.tipo === 'paralelismo' ? `Rede de ${TENSAO_TEXTO[o.tensao]} em paralelismo com a ${o.rodovia}, lado ${o.lado}.`
      : `Rede de ${TENSAO_TEXTO[o.tensao]} que entra na faixa de domínio da ${o.rodovia} pelo lado ${o.lado} e sai dela.`;
  const rede = partesRede.length > 0 ? [linha(nomeRede, partesRede, estiloLinha('ffffff00', 6), descRede)] : [];
  const uc = extra.uc ? [pino(`UC | SOLICITANTE (0${ponto(extra.uc)})`, 'Unidade consumidora a ligar.', extra.uc)] : [];
  // limites: limites[0] = esquerdo; na travessia, pelo poste de cada lado; nos outros, o lado da rede e o outro
  const nomeLado = (lado: 'esquerdo' | 'direito'): string => {
    if (o.tipo === 'travessia') { const p = postes.find((q) => q.lado === lado); return p ? `lado do ${p.nome}` : `lado ${lado}`; }
    return o.lado === lado ? 'lado da rede' : 'outro lado';
  };
  const centro = postes[0]?.poste.ponto ?? o.eixo[0];
  const [lon, lat] = deUtm(centro);
  const meio = o.eixo[Math.floor(o.eixo.length / 2)];
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2">',
    '<Document>',
    `<name>OS ${esc(os)}</name>`,
    '<open>1</open>',
    `<LookAt><longitude>${lon.toFixed(8)}</longitude><latitude>${lat.toFixed(8)}</latitude><altitude>0</altitude><heading>0</heading><tilt>0</tilt><range>190</range><altitudeMode>relativeToGround</altitudeMode></LookAt>`,
    '<Style id="pino"><IconStyle><scale>1.1</scale><Icon><href>http://maps.google.com/mapfiles/kml/pushpin/ylw-pushpin.png</href></Icon><hotSpot x="20" y="2" xunits="pixels" yunits="pixels"/></IconStyle><LabelStyle><color>ffffffff</color><scale>1.0</scale></LabelStyle></Style>',
    `<Folder><name>${esc(`${PASTA[o.tipo]} | ${o.rodovia} | ${kmTrecho}`)}</name><open>1</open>`,
    ...pinos,
    ...rede,
    ...uc,
    '</Folder>',
    `<Folder><name>${esc(o.rodovia)}</name><open>1</open>`,
    linha(`LIMITE DA FAIXA DE DOMÍNIO (${largura}) - ${nomeLado('esquerdo')}`, [o.limites[0]], estiloLinha('ffff00ff', 4)),
    linha(`LIMITE DA FAIXA DE DOMÍNIO (${largura}) - ${nomeLado('direito')}`, [o.limites[1]], estiloLinha('ffff00ff', 4)),
    linha(`EIXO DA ${o.rodovia}`, [o.eixo], estiloLinha('ff00ffff', 2)),
    ...(meio ? [`<Placemark><name>${esc(o.rodovia)}</name><Style><IconStyle><scale>0</scale></IconStyle><LabelStyle><color>ffffffff</color><scale>0.9</scale></LabelStyle></Style><Point><coordinates>${coordenada(meio)}</coordinates></Point></Placemark>`] : []),
    '</Folder>',
    '</Document>',
    '</kml>',
  ].join('\n') + '\n';
}

/**
 * Camada linha `<OS>_REDE` como os shapefiles enviados (T13): uma feição, a linha da rede pelos postes da ocupação na
 * ordem (sem dois postes, os vãos), em graus SIRGAS 2000, com os campos de CAMPOS_SHP_SOP. EXT_M = metros dos documentos
 * (na transversal, a derivação inteira: D4, 04/12).
 */
export function shpOcupacao(os: string, o: OcupacaoSop, postes: PosteSop[], cabo: string): CamadaKit {
  const emGraus = (pts: Pt[]): Pt[] => pts.map((p) => deUtm(p));
  const geometria = postes.length >= 2
    ? [{ t: 'linha' as const, pts: emGraus(postes.map((p) => p.poste.ponto)) }]
    : o.vaos.filter((v) => v.pts.length >= 2).map((v) => ({ t: 'linha' as const, pts: emGraus(v.pts) }));
  const km = o.tipo === 'travessia' ? kmTexto(o.kmIni) : `${kmTexto(o.kmIni)} A ${kmTexto(o.kmFim)}`;
  return {
    nome: `${os}_REDE`,
    tipo: 'linha',
    campos: CAMPOS_SHP_SOP.map((c) => ({ ...c })),
    prj: PRJ_SIRGAS_GRAUS,
    feicoes: [{
      name: `${o.tensao} ${OCUPACAO_SHP[o.tipo]}`,
      geometria,
      atributos: { OS: os, RODOVIA: o.rodovia, KM: km, TIPO: TIPO_SHP[o.tensao], CABO: cabo, OCUPACAO: OCUPACAO_SHP[o.tipo], EXT_M: Math.round(metrosDosDocumentos(o) * 100) / 100 },
    }],
  };
}

/**
 * E-mail da consulta prévia à SOP. Sem telefone, a linha de contato traz só o e-mail (sem os dois, some).
 * empresa: o nome da empresa dos dados da obra (o mesmo que vai na planilha).
 */
export function emailConsulta(o: OcupacaoSop, municipio: string, projetista: Projetista, empresa: string): { para: string; assunto: string; corpo: string } {
  if (projetista.nome.trim() === '') throw new Error('Preencha o nome do projetista para gerar o e-mail de consulta.');
  if (empresa.trim() === '') throw new Error('Preencha o nome da empresa (dados da empresa) para gerar o e-mail de consulta.');
  const ini = kmTexto(o.trecho.kmIni);
  const fim = kmTexto(o.trecho.kmFim);
  const pts = o.vaos.flatMap((v) => v.pts);
  const ponto0 = (o.tipo === 'travessia' ? cruzamento(o.vaos.map((v) => v.pts), [o.eixo]) : null) ?? pts[0];
  const ocupacao = o.tipo === 'travessia' ? `Travessia: ${kmTexto(o.kmIni)}km`
    : `${o.tipo === 'paralelismo' ? 'Paralelismo' : 'Ocupação transversal'}: ${kmTexto(o.kmIni)}km a ${kmTexto(o.kmFim)}km`;
  const contato = [projetista.telefone.trim(), projetista.email.trim()].filter((s) => s !== '').join(' | ');
  const troca: Record<string, string> = {
    rodovia: o.rodovia, kmIni: ini, kmFim: fim, ocupacao, municipio, projetista: projetista.nome.trim(),
    coordenadas: ponto0 ? `0${ponto(ponto0)}` : 'a informar', contato, empresa: empresa.trim(),
    doMarco: o.tipo === 'travessia' ? 'da travessia' : 'do início da ocupação',
  };
  const preencher = (t: string): string => t.replace(/\{(\w+)\}/g, (m, k: string) => (k in troca ? troca[k] : m));
  const corpo = preencher(EMAIL_CONSULTA_CORPO).replace(/\n+$/, '');
  return { para: EMAIL_SOP, assunto: preencher(EMAIL_CONSULTA_ASSUNTO), corpo };
}
