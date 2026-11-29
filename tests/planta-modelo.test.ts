import { describe, expect, it } from 'vitest';
import { readFileSync, statSync } from 'node:fs';
import { percorrerXml } from '../src/nucleo/xml.ts';

// O modelo do projeto do QGIS (gerado por scripts/modelo-planta.py; ninguém edita à mão).
const CAMINHO = 'src/planta/modelo.qgs';
const ler = (): string => readFileSync(CAMINHO, 'utf8');

// blocos opcionais: os da Tarefa 4 (AREA é um só, que o site repete) e as imagens do carimbo
// id da camada: kit_<bloco>_planta. O QGIS 3.44 troca, ao abrir o projeto, todo id com menos de 11 letras
// por um sorteado (kit_mt viraria _3f2a...), e o atlas e os mapas perderiam a camada.
const ID = (b: string): string => `kit_${b}_planta`;
const CAMADAS_OPCIONAIS: Record<string, string> = {
  MT: ID('mt'), BT: ID('bt'), CONJ: ID('conj'), POSTES: ID('postes'), FAIXA: ID('faixa'), APP: ID('app'), AGUA: ID('agua'),
  AREA: ID('area_0'), LIMPEZA: ID('limpeza'), PODA: ID('poda'), SUPRESSAO: ID('supressao'), UC: ID('uc'), MUNICIPIO: ID('municipio'),
};
const BLOCOS = [...Object.keys(CAMADAS_OPCIONAIS), 'LOGO_EMPRESA', 'LOGO_ENEL', 'ASSINATURA', 'TRECHOS'];
// duas camadas da foto da Esri (decisão T5-i): embaixo até o zoom 17 (tem foto em todo o Ceará); em cima até o 19
// com blankTile=false (a Esri responde 404 onde não tem o ladrilho, e aparece a de baixo, em vez do cinza do aviso)
const FOTOS = ['foto', 'foto_zoom'].map(ID);
const SEMPRE = [...FOTOS, ...['municipios', 'estados', 'folhas', 'etiquetas', 'quadro'].map(ID)];
const MARCADORES = [
  'OS', 'LINHA', 'DATA', 'EMPRESA', 'EMPRESA_ENDERECO', 'EMPRESA_CNPJ', 'EMPRESA_EMAIL', 'RT', 'RT_REGISTRO', 'RT_EMAIL',
  'MARCA', 'FONTE_QUADRO', 'MUNICIPIO', 'MINI1_X0', 'MINI1_Y0', 'MINI1_X1', 'MINI1_Y1',
];
const SO_NA_AREA = ['AREA_NOME', 'AREA_ARQUIVO'];

const blocoRe = (nome: string): RegExp => new RegExp(`<!--INI:${nome}-->[\\s\\S]*?<!--FIM:${nome}-->`, 'g');
const semBlocos = (t: string, nomes: string[]): string => nomes.reduce((s, n) => s.replace(blocoRe(n), ''), t);
const marcadoresDe = (t: string): Set<string> => new Set([...t.matchAll(/\{\{([A-Z0-9_]+)\}\}/g)].map((m) => m[1]));
// o id aparece inteiro (kit_municipio não pode casar dentro de kit_municipios)
const citaId = (t: string, id: string): boolean => new RegExp(`${id}(?![a-z0-9_])`).test(t);

/** Confere que as etiquetas abrem e fecham na ordem; devolve o erro ou null. */
function xmlFecha(t: string): string | null {
  const pilha: string[] = [];
  let erro: string | null = null;
  percorrerXml(t, {
    abre: (n) => { pilha.push(n); },
    fecha: (n) => {
      const topo = pilha.pop();
      if (topo !== n && erro === null) erro = `</${n}> fecha <${topo}>`;
    },
    texto: () => {},
  });
  if (erro) return erro;
  if (pilha.length) return `ficaram abertas: ${pilha.slice(-3).join(', ')}`;
  return null;
}

// valores de uma etiqueta ou atributo em todo o modelo
const valoresDaEtiqueta = (t: string, nome: string): string[] => [...t.matchAll(new RegExp(`<${nome}>([^<]*)</${nome}>`, 'g'))].map((m) => m[1].trim());
const valoresDoAtributo = (t: string, nome: string): string[] => [...t.matchAll(new RegExp(`\\s${nome}="([^"]*)"`, 'g'))].map((m) => m[1]);

describe('modelo do projeto QGIS: dados pessoais', () => {
  it('menor que 1,5 MB', () => {
    expect(statSync(CAMINHO).size).toBeLessThan(1.5 * 1024 * 1024);
  });

  it('sem usuário, data de gravação, autor, criação, caminho do PC nem imagem embutida', () => {
    const t = ler();
    for (const proibido of ['saveUser', 'saveDateTime', '<creation', 'C:\\', 'Users', 'base64:']) expect(t, proibido).not.toContain(proibido);
    expect(t.toLowerCase()).not.toContain('italo');
    expect(t).not.toMatch(/<author>\s*[^<\s]/); // <author> vazio ou ausente
    expect(t).not.toMatch(/(^|[^A-Za-z])[A-Za-z]:[\\/]/); // nenhuma letra de unidade (C:/, D:\)
  });

  it('todas as camadas lêem o arquivo pelo caminho relativo à pasta do projeto', () => {
    const t = ler();
    const fontes = valoresDaEtiqueta(t, 'datasource');
    expect(fontes.length).toBe(Object.keys(CAMADAS_OPCIONAIS).length + SEMPRE.length);
    for (const f of fontes) {
      if (f.startsWith('type=xyz')) continue;
      expect(f, f).toMatch(/^\.\/([^/\\]+\.geojson|\{\{AREA_ARQUIVO\}\})$/);
    }
  });
});

describe('modelo do projeto QGIS: blocos e marcadores', () => {
  it('todo INI:X tem o seu FIM:X, sem cruzar, e cada bloco existe', () => {
    const t = ler();
    const pilha: string[] = [];
    const vistos = new Set<string>();
    for (const m of t.matchAll(/<!--(INI|FIM):([A-Z0-9_]+)-->/g)) {
      const [, tipo, nome] = m;
      expect(BLOCOS, nome).toContain(nome);
      if (tipo === 'INI') { pilha.push(nome); vistos.add(nome); continue; }
      expect(pilha.pop(), `FIM:${nome}`).toBe(nome);
    }
    expect(pilha).toEqual([]);
    expect([...vistos].sort()).toEqual([...BLOCOS].sort());
  });

  it('fora do bloco AREA, exatamente os 17 marcadores; dentro dele, só os 2 a mais', () => {
    const t = ler();
    expect([...marcadoresDe(semBlocos(t, ['AREA']))].sort()).toEqual([...MARCADORES].sort());
    const area = [...t.matchAll(blocoRe('AREA'))].map((m) => m[0]).join('\n');
    const naArea = marcadoresDe(area);
    for (const m of SO_NA_AREA) expect(naArea.has(m), m).toBe(true);
    for (const m of naArea) expect([...MARCADORES, ...SO_NA_AREA], m).toContain(m);
  });

  it('cada bloco de camada cita a camada dele, e as imagens citam o arquivo relativo', () => {
    const t = ler();
    for (const [bloco, id] of Object.entries(CAMADAS_OPCIONAIS)) {
      const miolo = [...t.matchAll(blocoRe(bloco))].map((m) => m[0]).join('\n');
      expect(citaId(miolo, id), bloco).toBe(true);
    }
    const imagem = (b: string): string => [...t.matchAll(blocoRe(b))].map((m) => m[0]).join('\n');
    expect(imagem('LOGO_EMPRESA')).toContain('./logo-empresa.');
    expect(imagem('LOGO_ENEL')).toContain('./logo-enel.');
    expect(imagem('ASSINATURA')).toContain('./assinatura.png');
  });

  it('tirando todos os blocos opcionais: nenhuma camada opcional citada, nenhum marcador da área, e o XML fecha', () => {
    const t = ler();
    expect(xmlFecha(t)).toBeNull();
    const nu = semBlocos(t, BLOCOS);
    for (const id of Object.values(CAMADAS_OPCIONAIS)) expect(citaId(nu, id), id).toBe(false);
    for (const id of SEMPRE) expect(citaId(nu, id), id).toBe(true);
    for (const m of SO_NA_AREA) expect(nu).not.toContain(`{{${m}}}`);
    expect(nu).not.toContain('logo-empresa');
    expect(nu).not.toContain('assinatura.png');
    expect(xmlFecha(nu)).toBeNull();
  });

  it('o bloco AREA repetido duas vezes (como o site faz) continua fechando', () => {
    const t = ler();
    const duas = t.replace(blocoRe('AREA'), (b) => [1, 2].map((k) => b.replaceAll('kit_area_0', `kit_area_${k}`)).join(''));
    expect(xmlFecha(duas)).toBeNull();
    expect(citaId(duas, ID('area_1')) && citaId(duas, ID('area_2'))).toBe(true);
    expect(duas).not.toContain('kit_area_0');
  });
});

// o <maplayer> inteiro de uma camada
const camada = (t: string, id: string): string => {
  const i = t.indexOf(`<id>${id}</id>`);
  const ini = t.lastIndexOf('<maplayer', i);
  return t.slice(ini, t.indexOf('</maplayer>', i));
};
// o item do layout pelo id dele
const itemDoLayout = (t: string, id: string): string => {
  const i = t.search(new RegExp(`<LayoutItem [^>]* id="${id}"`));
  return i < 0 ? '' : t.slice(i, t.indexOf('</LayoutItem>', i));
};

describe('modelo do projeto QGIS: camadas e layout', () => {
  it('água e área desenham também o que é só linha (rio do KMZ), com a cor delas', () => {
    const t = ler();
    for (const [id, cor] of [[ID('agua'), '31,63,255'], [ID('area_0'), '92,199,92']]) {
      const ml = camada(t, id);
      const regra = ml.match(/<rule [^>]*filter="geometry_type\(\$geometry\) = 'Line'"[^>]*>/)?.[0];
      expect(regra, id).toBeDefined();
      const nome = regra!.match(/symbol="([^"]+)"/)![1];
      const simbolo = ml.slice(ml.search(new RegExp(`<symbol [^>]*name="${nome}"`)));
      expect(simbolo.slice(0, simbolo.indexOf('>')), id).toContain('type="line"');
      expect(simbolo.slice(0, simbolo.indexOf('</symbol>')), id).toContain(`value="${cor},255`);
      expect(ml, id).toMatch(/<rule [^>]*filter="geometry_type\(\$geometry\) = 'Polygon'"/);
    }
    // na legenda, uma linha só (o símbolo do polígono com o nome da legenda), como as outras camadas
    for (const [id, nome] of [[ID('agua'), 'RIOS / LAGOAS / AÇUDES'], [ID('area_0'), '{{AREA_NOME}}']]) {
      // o da legenda é o último (o primeiro é o da árvore do projeto)
      const i = [...t.matchAll(new RegExp(`<layer-tree-layer [^>]*id="${id}"[^>]*>`, 'g'))].at(-1)!.index;
      const no = t.slice(i, t.indexOf('</layer-tree-layer>', i));
      expect(no, id).toContain('name="legend/title-style" type="QString" value="hidden"');
      expect(no, id).toContain(`name="legend/label-0" type="QString" value="${nome}"`);
    }
  });

  it('a legenda do município da obra tem amostra magenta fixa (a cor do mapa é data-defined e sairia transparente)', () => {
    const t = ler();
    const i = [...t.matchAll(new RegExp(`<layer-tree-layer [^>]*id="${ID('municipio')}"[^>]*>`, 'g'))].at(-1)!.index;
    const no = t.slice(i, t.indexOf('</layer-tree-layer>', i));
    const amostra = no.match(/name="legend\/custom-symbol-0"[^>]*value="([^"]*)"/)?.[1] ?? '';
    expect(amostra).toContain('255,0,255,255');
    expect(amostra).not.toContain('map_id');
  });

  it('linha de crédito com contorno escuro e nomes de município do mapinha sem sobreposição', () => {
    const t = ler();
    expect(itemDoLayout(t, 'credito')).toMatch(/<text-buffer [^>]*bufferDraw="1"/);
    expect(camada(t, ID('municipios'))).toMatch(/overlapHandling="PreventOverlap"/);
  });


  it('nada de opacidade de camada, modo de mistura, sombra nem efeito', () => {
    const t = ler();
    const opacidades = valoresDaEtiqueta(t, 'layerOpacity');
    expect(opacidades.length).toBe(Object.keys(CAMADAS_OPCIONAIS).length + SEMPRE.length - FOTOS.length); // a foto (raster) usa o opacity do rasterrenderer
    for (const v of opacidades) expect(Number(v)).toBe(1);
    for (const v of valoresDaEtiqueta(t, 'layerTransparency')) expect(Number(v)).toBe(0);
    for (const nome of ['blendMode', 'featureBlendMode']) {
      for (const v of [...valoresDaEtiqueta(t, nome), ...valoresDoAtributo(t, nome)]) expect(Number(v), nome).toBe(0);
    }
    for (const v of valoresDoAtributo(t, 'opacity')) expect(Number(v), 'opacity').toBe(1);
    expect(t).not.toMatch(/shadowDraw="1"/);
    expect(t).not.toMatch(/<effect[^>]*enabled="1"/);
  });

  it('cada camada com o id fixo kit_<bloco>', () => {
    const ids = valoresDaEtiqueta(ler(), 'id').filter((i) => i !== 'Annotations_planta');
    expect([...ids].sort()).toEqual([...Object.values(CAMADAS_OPCIONAIS), ...SEMPRE].sort());
    for (const i of ids) expect(i.length, i).toBeGreaterThanOrEqual(11);
  });

  it('foto da Esri em duas camadas XYZ (até o 17 embaixo; até o 19 com blankTile=false em cima) e projeto em UTM 24S', () => {
    const t = ler();
    const fonte = (id: string): URLSearchParams => {
      const ml = camada(t, id);
      const ds = ml.match(/<datasource>([^<]*)<\/datasource>/)![1].replaceAll('&amp;', '&');
      return new URLSearchParams(ds);
    };
    const baixo = fonte(ID('foto'));
    const cima = fonte(ID('foto_zoom'));
    for (const f of [baixo, cima]) {
      expect(f.get('type')).toBe('xyz');
      expect(f.get('zmin')).toBe('0');
      expect(f.get('url')).toMatch(/^https:\/\/server\.arcgisonline\.com\/ArcGIS\/rest\/services\/World_Imagery\/MapServer\/tile\/\{z\}\/\{y\}\/\{x\}/);
    }
    expect(baixo.get('zmax')).toBe('17');
    expect(baixo.get('url')).not.toContain('blankTile');
    expect(cima.get('zmax')).toBe('19');
    expect(cima.get('url')).toMatch(/\?blankTile=false$/);
    // nos 3 mapas, a de cima antes da de baixo (a lista vai de cima para baixo); nenhuma das duas na legenda
    for (const mapa of ['mapa', 'mini1', 'mini2']) {
      const item = itemDoLayout(t, mapa);
      const ic = item.indexOf(`>${ID('foto_zoom')}</Layer>`);
      const ib = item.indexOf(`>${ID('foto')}</Layer>`);
      expect(ic, mapa).toBeGreaterThan(0);
      expect(ib, mapa).toBeGreaterThan(ic);
    }
    const legenda = itemDoLayout(t, 'legenda');
    for (const id of FOTOS) expect(citaId(legenda, id), id).toBe(false);
    expect(t).toMatch(/<projectCrs>[\s\S]*?<authid>EPSG:31984<\/authid>/);
  });

  it('exportar-planta.py --sem-foto tira as duas camadas da foto', () => {
    const script = readFileSync('scripts/exportar-planta.py', 'utf8');
    expect(script).toContain("lyr.id().startswith('kit_foto')");
    for (const id of FOTOS) expect(id.startsWith('kit_foto')).toBe(true);
  });

  it('layout PLANTA em A3 a 300 dpi, com as opções de exportação e o atlas sobre FOLHAS', () => {
    const t = ler();
    expect(t).toMatch(/<Layout [^>]*name="PLANTA"/);
    expect(t).toMatch(/<Layout [^>]*printResolution="300"/);
    // as opções de exportação ficam nas propriedades do layout (a ordem dos atributos não importa)
    const opcao = (nome: string): string | undefined => t.match(new RegExp(`<Option [^>]*name="${nome}"[^>]*>`))?.[0].match(/value="([^"]*)"/)?.[1];
    expect(opcao('singleFile')).toBe('true');
    expect(opcao('atlasRasterFormat')).toBe('png');
    expect(opcao('pdfTextFormat')).toBe('1');
    expect(t).toMatch(/<Atlas [^>]*coverageLayer="kit_folhas_planta"/);
    expect(t).toMatch(/<Atlas [^>]*filenamePattern="&quot;arquivo&quot;"/);
    expect(t).toMatch(/<Atlas [^>]*enabled="1"/);
    // a folha do atlas, e a folha 1 quando o atlas ainda não escolheu nenhuma: ao abrir, @atlas_geometry é vazia,
    // o mínimo dela é NaN e o QGIS guarda a proporção NaN, deixando o mapa em branco em todas as folhas
    expect(t).toContain("x_min(if(is_empty_or_null(@atlas_geometry), geometry(get_feature('kit_folhas_planta','folha',1)), @atlas_geometry))");
    expect(t).toContain('[% &quot;titulo&quot; %]');
    expect(t).toContain('1:[% format_number(&quot;escala&quot;,0,\'pt\') %]');
    expect(t).toContain('Imagem: Esri, Maxar, Earthstar Geographics · Limites: IBGE e KMZ de Áreas Protegidas (SGI) · Kit Ambiental · {{MARCA}}');
    expect(t).toContain('&quot;folha&quot; = attribute(@atlas_feature,\'folha\')');
    // etiquetas: no atlas a folha do atlas; fora dele a folha da variável kit_folha_etiquetas (1 se faltar)
    expect(t).toContain('coalesce(&quot;folha&quot; = attribute(@atlas_feature,\'folha\'), &quot;folha&quot; = coalesce(to_int(@kit_folha_etiquetas), 1))');
    expect(t).toMatch(/<Variables>\s*<variableNames type="QStringList">\s*<value>kit_folha_etiquetas<\/value>\s*<\/variableNames>\s*<variableValues type="QStringList">\s*<value>1<\/value>/);
    for (const fixo of ['DP   DOMÍNIO PÚBLICO', 'PROJETO INICIAL', 'COORDENADAS UTM / DATUM SIRGAS 2000 / ZONA 24S', 'CARACTERÍSTICAS AMBIENTAIS']) expect(t).toContain(fixo);
  });
});

describe('modelo do projeto QGIS: rótulos de nome no mapa', () => {
  // o bloco <maplayer> de uma camada, do id até o fim dela
  const camada = (id: string): string => {
    const t = ler();
    const a = t.indexOf(`<id>${id}</id>`);
    const ini = t.lastIndexOf('<maplayer', a);
    return t.slice(ini, t.indexOf('</maplayer>', a));
  };
  it('APP e área não têm rótulo solto com o nome (o nome já vai na etiqueta e no quadro)', () => {
    for (const id of [ID('app'), ID('area_0')]) {
      expect(camada(id)).not.toContain('<labeling');
      expect(camada(id)).toContain('labelsEnabled="0"');
    }
  });
  it('água e município continuam com o nome', () => {
    for (const id of [ID('agua'), ID('municipio'), ID('municipios')]) expect(camada(id)).toContain('<labeling');
  });
});
