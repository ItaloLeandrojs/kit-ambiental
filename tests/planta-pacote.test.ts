import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { gravarMarca, lerMarca, osDaMarca } from '../src/nucleo/planta-marca.ts';
import { preencherModelo } from '../src/nucleo/planta-qgis.ts';
import { montarPacotePlanta } from '../src/nucleo/planta-pacote.ts';
import { camadasDaPlanta } from '../src/nucleo/planta-camadas.ts';
import { montarPlanta, type EntradaPlanta } from '../src/nucleo/planta-textos.ts';
import { nomeDaImagem } from '../src/nucleo/planta-dxf.ts';
import { percorrerXml } from '../src/nucleo/xml.ts';
import { casoDoisDetalhes, casoSoPoste, casoUmaFolha, OS } from './ajuda/planta-exemplo.ts';

const MODELO = readFileSync('src/planta/modelo.qgs', 'utf8');
const ESTADOS = JSON.parse(readFileSync('public/base/estados.json', 'utf8')) as unknown;

// ---------- ajudas ----------

/** Leitor estrito: cada etiqueta bem formada, atributos entre aspas sem "<", todo "&" é entidade, tudo fecha na ordem. */
function xmlValido(t: string): string | null {
  const s = t.replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '').replace(/<\?[\s\S]*?\?>/g, '').replace(/<!DOCTYPE[^>]*>/g, '');
  const amp = /&(?!(?:#\d+|#x[0-9a-fA-F]+|amp|lt|gt|quot|apos);)/.exec(s);
  if (amp) return `"&" solto em ${JSON.stringify(s.slice(amp.index - 30, amp.index + 30))}`;
  const ETIQUETA = /<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
  const pilha: string[] = [];
  for (let i = s.indexOf('<'); i >= 0; i = s.indexOf('<', i)) {
    ETIQUETA.lastIndex = i;
    const m = ETIQUETA.exec(s);
    if (!m) return `etiqueta mal formada em ${JSON.stringify(s.slice(i, i + 80))}`;
    if (m[1]) {
      if (pilha.pop() !== m[2]) return `</${m[2]}> fora de ordem`;
    } else if (!m[4]) pilha.push(m[2]);
    i = ETIQUETA.lastIndex;
  }
  return pilha.length ? `ficaram abertas: ${pilha.slice(-3).join(', ')}` : null;
}

/** O labelText (já sem as entidades) de cada item de texto do layout. */
function textosDoLayout(t: string): string[] {
  const saida: string[] = [];
  percorrerXml(t, { abre: (n, a) => { if (n === 'LayoutItem' && a.labelText !== undefined) saida.push(a.labelText); }, fecha: () => {}, texto: () => {} });
  return saida;
}

const contar = (t: string, s: string): number => t.split(s).length - 1;
const citaId = (t: string, id: string): boolean => new RegExp(`${id}(?![a-z0-9_])`).test(t);

function abrir(e: EntradaPlanta, comImagens = true) {
  const r = montarPacotePlanta(e, MODELO, ESTADOS, comImagens);
  const zip = unzipSync(r.bytes);
  const pasta = `${OS} PLANTA/`;
  const qgz = unzipSync(zip[`${pasta}${OS} PLANTA.qgz`]);
  const qgs = strFromU8(qgz[`${OS} PLANTA.qgs`]);
  return { r, zip, pasta, qgz, qgs };
}

// arquivos que o projeto cita por caminho relativo
const citados = (qgs: string): string[] => {
  const s = new Set<string>();
  const dec = (x: string): string => x.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  for (const m of qgs.matchAll(/(?:source|file)="\.\/([^"]+)"/g)) s.add(dec(m[1]));
  for (const m of qgs.matchAll(/<datasource>\.\/([^<]+)<\/datasource>/g)) s.add(dec(m[1]));
  return [...s];
};

// os nomes de arquivo das imagens (grupo 1 de cada IMAGEDEF) no DXF
function imagensDoDxf(dxf: string): string[] {
  const l = dxf.split('\r\n');
  const nomes: string[] = [];
  for (let i = 0; i + 1 < l.length; i += 2) {
    if (l[i].trim() !== '0' || l[i + 1] !== 'IMAGEDEF') continue;
    for (let k = i + 2; k + 1 < l.length && l[k].trim() !== '0'; k += 2) if (l[k].trim() === '1') nomes.push(l[k + 1]);
  }
  return nomes;
}

// ---------- marca ----------

describe('marca da linha de crédito', () => {
  it('grava no formato OS/escalas/A ou S/4 hex e volta igual', () => {
    const m = { os: OS, escalas: [5000, 1000], assinada: true };
    const t = gravarMarca(m);
    expect(t).toMatch(/^0000000001\/5000\.1000\/A\/[0-9A-F]{4}$/);
    expect(lerMarca(`Imagem: Esri · Kit Ambiental · ${t}`)).toEqual(m);
    const s = gravarMarca({ os: OS, escalas: [500], assinada: false });
    expect(s).toMatch(/^0000000001\/500\/S\//);
    expect(lerMarca(`Kit Ambiental · ${s}`)).toEqual({ os: OS, escalas: [500], assinada: false });
  });

  it('o verificador é o FNV-1a de 32 bits do texto anterior (os 4 últimos hex)', () => {
    // FNV-1a("0000000001/5000.1000/A/"), conta à parte
    let h = 0x811c9dc5;
    for (const c of '0000000001/5000.1000/A/') { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
    expect(gravarMarca({ os: OS, escalas: [5000, 1000], assinada: true }).slice(-4)).toBe(h.toString(16).padStart(8, '0').slice(-4).toUpperCase());
  });

  it('lê com espaços no meio (como o pdf.js às vezes devolve)', () => {
    const t = gravarMarca({ os: OS, escalas: [10000, 500, 500], assinada: true });
    const espalhado = `Kit  Ambien tal · ${t.split('').join(' ')}`;
    expect(lerMarca(espalhado)).toEqual({ os: OS, escalas: [10000, 500, 500], assinada: true });
  });

  it('OS com /, \\, espaço e controle: grava limpa e volta igual (ida e volta)', () => {
    const os = '00/00\\01 \u0001X';
    const t = gravarMarca({ os, escalas: [5000, 500], assinada: false });
    expect(t).toMatch(/^000001X\/5000\.500\/S\/[0-9A-F]{4}$/);
    expect(osDaMarca(os)).toBe('000001X');
    expect(lerMarca(`Kit Ambiental · ${t}`)).toEqual({ os: '000001X', escalas: [5000, 500], assinada: false });
    // o mesmo texto partido com espaços, como o pdf.js devolve
    expect(lerMarca(`Kit Ambiental · ${t.split('').join(' ')}`)).toEqual({ os: '000001X', escalas: [5000, 500], assinada: false });
  });

  it('um dígito trocado dá null; texto sem marca dá null', () => {
    const t = gravarMarca({ os: OS, escalas: [5000], assinada: true });
    expect(lerMarca(`Kit Ambiental · ${t.replace('5000', '5001')}`)).toBeNull();
    expect(lerMarca(`Kit Ambiental · ${t.replace('/A/', '/S/')}`)).toBeNull();
    expect(lerMarca(`Kit Ambiental · ${t.replace(/^0000000001/, '0000000002')}`)).toBeNull();
    expect(lerMarca('planta feita fora do site')).toBeNull();
  });
});

// ---------- preenchimento ----------

describe('preencherModelo', () => {
  it('escapa & < > " \' e troca [% por [ %; o XML continua legível (Review Focus 2)', () => {
    const e = casoUmaFolha();
    e.empresa.nome = 'A & B <"Ltda">';
    e.rt.nome = "[% 1+1 %] O'Neil";
    e.dados.obra.alimentador = 'AL & <1> [%x%]';
    e.caso.intervencoes[1].orgao!.categoria = 'CAT & <"X"> [% 2+2 %]';
    const p = montarPlanta(e);
    const t = preencherModelo(MODELO, e, p, camadasDaPlanta(e, p, ESTADOS));
    expect(xmlValido(t)).toBeNull();
    expect(t).toContain('A &amp; B &lt;&quot;LTDA&quot;&gt;');
    const textos = textosDoLayout(t);
    expect(textos).toContain('A & B <"LTDA">');
    expect(textos).toContain("[ % 1+1 %] O'Neil");
    expect(textos).toContain("CREA 000000000-0");
    expect(textos).toContain('MUNICÍPIO EXEMPLO | AL & <1> [ %x%]');
    // nenhum valor vira expressão: os [% que sobram são só os do próprio modelo
    for (const s of ['[% 1+1', '[%x', '[% 2+2']) expect(t).not.toContain(s);
    expect(t).toContain('CAT &amp; &lt;&quot;X&quot;&gt; [ % 2+2 %]');
    // o arquivo da área com esse nome é o mesmo no projeto e no zip
    const { qgs, zip, pasta } = abrir(e);
    const nomes = Object.keys(zip).map((k) => k.slice(pasta.length));
    for (const c of citados(qgs)) expect(nomes, c).toContain(c);
    expect(nomes.some((n) => n.includes('[ % 2+2 %]'))).toBe(true);
  });

  it('nenhum {{ nem bloco sobra; MINI1 e FONTE_QUADRO saem com ponto decimal', () => {
    for (const f of [casoUmaFolha, casoDoisDetalhes, casoSoPoste]) {
      const { qgs, r } = abrir(f());
      expect(qgs, f.name).not.toContain('{{');
      expect(qgs, f.name).not.toContain('INI:');
      expect(qgs, f.name).not.toContain('FIM:');
      expect(xmlValido(qgs), f.name).toBeNull();
      expect(qgs).toContain(`fontSize="${r.planta.fonteQuadro}"`);
      const ext = /<Extent xmax="([^"]+)" xmin="([^"]+)" ymax="([^"]+)" ymin="([^"]+)"\/>/.exec(qgs);
      expect(ext).not.toBeNull();
      for (const v of ext!.slice(1)) expect(v).toMatch(/^-?\d+(\.\d+)?$/);
    }
  });

  it('carimbo: OS, LINHA, DATA, empresa, RT e marca', () => {
    const { qgs, r } = abrir(casoUmaFolha());
    const textos = textosDoLayout(qgs);
    expect(qgs).toContain(`projectname="${OS} PLANTA"`);
    expect(textos).toContain('MUNICÍPIO EXEMPLO | XYZ01C1');
    expect(textos).toContain('26/11/2026');
    expect(textos).toContain('EMPRESA EXEMPLO LTDA');
    expect(textos).toContain('Rua Exemplo, 100 · Fortaleza - CE');
    expect(textos).toContain('CNPJ 00.000.000/0001-00');
    expect(textos).toContain('Fulano de Tal');
    const credito = textos.find((x) => x.includes('Kit Ambiental'))!;
    expect(lerMarca(credito)).toEqual({ os: OS, escalas: r.planta.folhas.map((f) => f.escala), assinada: true });
  });

  it('caso sem BT não cita kit_bt (nem conjugada, poda, UC...)', () => {
    const { qgs } = abrir(casoDoisDetalhes());
    for (const id of ['kit_bt_planta', 'kit_conj_planta', 'kit_poda_planta', 'kit_supressao_planta', 'kit_uc_planta', 'kit_limpeza_planta', 'kit_area_1_planta', 'kit_area_0_planta']) {
      expect(citaId(qgs, id), id).toBe(false);
    }
    expect(citaId(qgs, 'kit_mt_planta')).toBe(true);
  });

  it('duas categorias de área geram kit_area_1 e kit_area_2 em todos os lugares do kit_area_0', () => {
    const { qgs, zip, pasta } = abrir(casoUmaFolha());
    const n = contar(MODELO, 'kit_area_0_planta');
    expect(n).toBeGreaterThan(3);
    expect(contar(qgs, 'kit_area_0')).toBe(0);
    expect(contar(qgs, 'kit_area_1_planta')).toBe(n);
    expect(contar(qgs, 'kit_area_2_planta')).toBe(n);
    expect(citaId(qgs, 'kit_area_3_planta')).toBe(false);
    // na ordem de areasPorCategoria: a reserva (cruzada antes) e depois o assentamento
    expect(qgs).toContain('source="./AREA RESERVA EXEMPLO (ÓRGÃO EXEMPLO).geojson"');
    expect(qgs).toContain('source="./AREA ASSENTAMENTO (INCRA).geojson"');
    expect(qgs.indexOf('kit_area_1_planta')).toBeLessThan(qgs.indexOf('kit_area_2_planta'));
    expect(qgs).toMatch(/id="kit_area_1_planta"[^>]*name="RESERVA EXEMPLO \(ÓRGÃO EXEMPLO\)"/);
    expect(qgs).toMatch(/id="kit_area_2_planta"[^>]*name="ASSENTAMENTO \(INCRA\)"/);
    expect(zip[`${pasta}AREA ASSENTAMENTO (INCRA).geojson`]).toBeDefined();
  });

  it('o .qgs só cita arquivos que estão no zip, e todo GeoJSON do zip é citado', () => {
    for (const f of [casoUmaFolha, casoDoisDetalhes, casoSoPoste]) {
      const { qgs, zip, pasta } = abrir(f());
      const nomes = Object.keys(zip).map((k) => k.slice(pasta.length));
      for (const c of citados(qgs)) expect(nomes, `${f.name}: ${c}`).toContain(c);
      for (const n of nomes.filter((x) => x.endsWith('.geojson'))) expect(citados(qgs), `${f.name}: ${n}`).toContain(n);
    }
  });

  it('obra só de poste: POSTES e a área, sem MT, BT, faixa nem TRECHOS', () => {
    const { qgs } = abrir(casoSoPoste());
    expect(citaId(qgs, 'kit_postes_planta')).toBe(true);
    expect(citaId(qgs, 'kit_area_1_planta')).toBe(true);
    for (const id of ['kit_mt_planta', 'kit_bt_planta', 'kit_faixa_planta']) expect(citaId(qgs, id), id).toBe(false);
    expect(qgs).not.toContain('label="TRECHO"');
    expect(abrir(casoDoisDetalhes()).qgs).toContain('label="TRECHO"');
  });
});

// ---------- pacote ----------

describe('montarPacotePlanta', () => {
  it('zip <OS> PLANTA.zip com tudo na pasta <OS> PLANTA/: qgz, GeoJSON, logos, assinatura, DXF e LEIA-ME', () => {
    const { r, zip, pasta, qgz } = abrir(casoUmaFolha());
    expect(r.nome).toBe(`${OS} PLANTA.zip`);
    for (const k of Object.keys(zip)) expect(k.startsWith(pasta), k).toBe(true);
    expect(Object.keys(qgz)).toEqual([`${OS} PLANTA.qgs`]);
    for (const n of ['logo-empresa.png', 'logo-enel.png', 'assinatura.png', `${OS} PLANTA GEORREFERENCIADA.dxf`, 'LEIA-ME.txt', 'MT.geojson', 'FOLHAS.geojson']) {
      expect(zip[pasta + n], n).toBeDefined();
    }
    expect(zip[`${pasta}logo-empresa.png`]).toEqual(casoUmaFolha().empresa.logo!.bytes);
  });

  it('o .qgz leva a variável kit_folha_etiquetas = 1 e o LEIA-ME explica como mover as etiquetas', () => {
    const { zip, pasta, qgs } = abrir(casoUmaFolha());
    expect(qgs).toMatch(/<value>kit_folha_etiquetas<\/value>[\s\S]*<variableValues type="QStringList">\s*<value>1<\/value>/);
    expect(qgs).toContain('coalesce(to_int(@kit_folha_etiquetas), 1)');
    const t = strFromU8(zip[`${pasta}LEIA-ME.txt`]);
    expect(t).toContain('ferramenta Mover etiqueta');
    expect(t).toContain('kit_folha_etiquetas');
    expect(t).toContain('Projeto > Propriedades > Variáveis');
    expect(t).toContain('desligue a prévia do atlas');
    expect(t).toContain('retângulo tracejado da folha');
  });

  it('LEIA-ME com 4 passos, o primeiro "Extraia a pasta inteira antes de abrir"', () => {
    const { zip, pasta } = abrir(casoUmaFolha());
    const t = strFromU8(zip[`${pasta}LEIA-ME.txt`]);
    const passos = t.split(/\r?\n/).filter((l) => /^\d+\. /.test(l));
    expect(passos.map((l) => l.slice(0, 2))).toEqual(['1.', '2.', '3.', '4.']);
    expect(passos[0]).toMatch(/^1\. Extraia a pasta inteira antes de abrir/);
    expect(t).toContain(`${OS} PLANTA.qgz`);
    expect(t).not.toMatch(/licenci|autoriza/i);
    expect(t).not.toContain('—');
  });

  it('sem logo da Enel: sem o bloco, sem o arquivo e com o amarelo', () => {
    const e = casoUmaFolha();
    e.logoEnel = null;
    const { qgs, zip, pasta, r } = abrir(e);
    expect(qgs).not.toContain('logo-enel');
    expect(qgs).not.toContain('id="logo_enel"');
    expect(Object.keys(zip).some((k) => k.includes('logo-enel'))).toBe(false);
    expect(r.planta.avisos.filter((a) => a.codigo === 'PLANTA_SEM_LOGO_ENEL')).toHaveLength(1);
    expect(r.planta.avisos.find((a) => a.codigo === 'PLANTA_SEM_LOGO_ENEL')!.nivel).toBe('amarelo');
    expect(zip[`${pasta}logo-empresa.png`]).toBeDefined();
  });

  it('assinar: false não leva assinatura.png e a marca diz S; sem a imagem do RT, também S', () => {
    for (const mudar of [(e: EntradaPlanta) => { e.assinar = false; }, (e: EntradaPlanta) => { e.rt.assinatura = null; }]) {
      const e = casoUmaFolha();
      mudar(e);
      const { qgs, zip, r } = abrir(e);
      expect(qgs).not.toContain('assinatura.png');
      expect(Object.keys(zip).some((k) => k.endsWith('assinatura.png'))).toBe(false);
      const credito = textosDoLayout(qgs).find((x) => x.includes('Kit Ambiental'))!;
      expect(lerMarca(credito)?.assinada).toBe(false);
      expect(credito).toMatch(/\/S\/[0-9A-F]{4}$/);
      expect(r.planta.avisos.some((a) => a.codigo === 'PLANTA_SEM_ASSINATURA')).toBe(true);
    }
  });

  it('logo em JPEG vai como .jpg no zip e no projeto (T6-c)', () => {
    const e = casoUmaFolha();
    e.empresa.logo = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), tipo: 'jpeg', largura: 10, altura: 10 };
    const { qgs, zip, pasta } = abrir(e);
    expect(zip[`${pasta}logo-empresa.jpg`]).toEqual(e.empresa.logo.bytes);
    expect(zip[`${pasta}logo-empresa.png`]).toBeUndefined();
    expect(qgs).toContain('file="./logo-empresa.jpg"');
    expect(qgs).not.toContain('logo-empresa.png');
    expect(qgs).toContain('file="./logo-enel.png"');
  });

  it('sem logo da empresa: sem o bloco e sem o arquivo', () => {
    const e = casoUmaFolha();
    e.empresa.logo = null;
    const { qgs, zip } = abrir(e);
    expect(qgs).not.toContain('logo-empresa');
    expect(Object.keys(zip).some((k) => k.includes('logo-empresa'))).toBe(false);
  });

  it('avisos do pacote: os da planta e os das camadas, sem repetir (T6-a)', () => {
    const e = casoDoisDetalhes();
    e.dados.obra.municipio = 'Município Que Não Existe';
    const { r, qgs } = abrir(e);
    const codigos = r.planta.avisos.map((a) => a.codigo);
    expect(codigos).toContain('PLANTA_SEM_MUNICIPIO');
    expect(codigos).toContain('PLANTA_SEM_UC');
    expect(new Set(codigos).size).toBe(codigos.length);
    expect(citaId(qgs, 'kit_municipio_planta')).toBe(false);
    expect(abrir(casoUmaFolha()).r.planta.avisos.map((a) => a.codigo)).not.toContain('PLANTA_SEM_MUNICIPIO');
  });

  it('o DXF tem uma imagem por folha, com os nomes de "arquivo" de FOLHAS', () => {
    for (const f of [casoUmaFolha, casoDoisDetalhes, casoSoPoste]) {
      const { zip, pasta, r } = abrir(f());
      const dxf = strFromU8(zip[`${pasta}${OS} PLANTA GEORREFERENCIADA.dxf`]);
      const folhas = JSON.parse(strFromU8(zip[`${pasta}FOLHAS.geojson`])) as { features: { properties: { folha: number; arquivo: string } }[] };
      const arquivos = folhas.features.map((x) => `${x.properties.arquivo}.png`);
      expect(arquivos.length, f.name).toBe(r.planta.folhas.length);
      expect(imagensDoDxf(dxf), f.name).toEqual(arquivos);
      expect(arquivos, f.name).toEqual(r.planta.folhas.map((x) => nomeDaImagem(OS, x.numero)));
    }
  });

  it('comImagens = false: o DXF sai sem imagem e o LEIA-ME manda inserir', () => {
    const { zip, pasta } = abrir(casoDoisDetalhes(), false);
    expect(imagensDoDxf(strFromU8(zip[`${pasta}${OS} PLANTA GEORREFERENCIADA.dxf`]))).toEqual([]);
    expect(strFromU8(zip[`${pasta}LEIA-ME.txt`])).toContain('317,0');
  });

  it('OS com /, \\ e caractere de controle: o mesmo nome limpo no zip, nas imagens do DXF e em FOLHAS (T6-b)', () => {
    const e = casoDoisDetalhes();
    e.os = '00/00\\01\u0001X';
    const r = montarPacotePlanta(e, MODELO, ESTADOS, true);
    const limpo = '00 00 01 X';
    expect(r.nome).toBe(`${limpo} PLANTA.zip`);
    const zip = unzipSync(r.bytes);
    for (const k of Object.keys(zip)) {
      expect(k.startsWith(`${limpo} PLANTA/`), k).toBe(true);
      expect(k.split('/')).toHaveLength(2);
      expect(k).not.toMatch(/[\\\u0000-\u001f]/);
    }
    const pasta = `${limpo} PLANTA/`;
    const dxf = strFromU8(zip[`${pasta}${limpo} PLANTA GEORREFERENCIADA.dxf`]);
    const folhas = JSON.parse(strFromU8(zip[`${pasta}FOLHAS.geojson`])) as { features: { properties: { arquivo: string } }[] };
    const arquivos = folhas.features.map((x) => `${x.properties.arquivo}.png`);
    expect(arquivos[0]).toBe(`${limpo} PLANTA GEORREFERENCIADA FOLHA 1.png`);
    expect(imagensDoDxf(dxf)).toEqual(arquivos);
    expect(nomeDaImagem(e.os, 2)).toBe(arquivos[1]);
    const qgs = strFromU8(unzipSync(zip[`${pasta}${limpo} PLANTA.qgz`])[`${limpo} PLANTA.qgs`]);
    expect(xmlValido(qgs)).toBeNull();
    // a marca do .qgs volta com a OS limpa e o verificador certo
    const credito = textosDoLayout(qgs).find((x) => x.includes('Kit Ambiental'))!;
    expect(lerMarca(credito)).toEqual({ os: osDaMarca(e.os), escalas: r.planta.folhas.map((f) => f.escala), assinada: true });
    expect(osDaMarca(e.os)).toBe('000001X');
  });
});
