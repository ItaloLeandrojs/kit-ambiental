import { ESPACO_FOLHAS, FOLHA_MM, PIXELS } from '../regras/planta.ts';

/**
 * DXF R2000 (AC1015) com uma imagem referenciada por folha A3, em mm.
 * A estrutura segue o que o ezdxf grava (e o AutoCAD lê sem pedir recuperação):
 * tabelas completas, donos (330), layouts, dicionários e os objetos da imagem.
 */

/**
 * A OS como entra nos nomes de arquivo da planta: o que o Windows não aceita no nome (como `nomeDeArquivo` do kit),
 * mais `\` e caracteres de controle, vira espaço. O zip, as imagens do DXF e o `arquivo` de FOLHAS usam este nome.
 */
export const osNoArquivo = (os: string): string => os.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ');

export function nomeDaImagem(os: string, folha: number): string {
  return `${osNoArquivo(os)} PLANTA GEORREFERENCIADA FOLHA ${folha}.png`;
}

type Valor = string | number;
type Par = [number, Valor];

// Códigos de grupo que levam número real; os demais números são inteiros.
const ehReal = (c: number) => (c >= 10 && c <= 59) || (c >= 110 && c <= 149) || (c >= 210 && c <= 239) || (c >= 460 && c <= 469);

function numero(c: number, v: number): string {
  if (!ehReal(c)) return String(Math.trunc(v));
  return Number.isInteger(v) && Math.abs(v) < 1e15 ? `${v}.0` : String(v);
}

/** Texto fora do ASCII vira \U+XXXX, como o DXF antigo pede. */
function escapar(t: string): string {
  let s = '';
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    s += c < 128 ? t[i] : `\\U+${c.toString(16).toUpperCase().padStart(4, '0')}`;
  }
  return s;
}

class Escritor {
  private linhas: string[] = [];
  g(c: number, v: Valor): this {
    this.linhas.push(String(c).padStart(3, ' '), typeof v === 'number' ? numero(c, v) : escapar(v));
    return this;
  }
  /** Vários grupos de uma vez: [código, valor]. */
  gs(...p: Par[]): this {
    for (const [c, v] of p) this.g(c, v);
    return this;
  }
  /** Ponto: códigos c, c+10 (e c+20 se houver z). */
  ponto(c: number, x: number, y: number, z?: number): this {
    this.g(c, x).g(c + 10, y);
    return z === undefined ? this : this.g(c + 20, z);
  }
  secao(nome: string, corpo: () => void): void {
    this.g(0, 'SECTION').g(2, nome);
    corpo();
    this.g(0, 'ENDSEC');
  }
  texto(): string {
    return this.linhas.join('\r\n') + '\r\n';
  }
}

// Handles fixos dos objetos de estrutura (mesma numeração do ezdxf).
const H = {
  dicRaiz: 'A', grupos: 'C', layouts: 'D', mline: '10', plotCfg: '11', plotEstilo: '12', placeholder: '13',
  tabLayer: '1', tabLtype: '2', tabAppid: '3', tabDimstyle: '4', tabStyle: '5', tabUcs: '6', tabView: '7',
  tabVport: '8', tabBloco: '9',
  recModelo: '17', blocoModelo: '18', fimModelo: '19', layoutModelo: '1A',
  recPapel: '1B', blocoPapel: '1C', fimPapel: '1D', layoutPapel: '1E',
  mlineStd: '22', vport: '23', ltByBlock: '24', ltByLayer: '25', ltContinuous: '26',
  layer0: '27', style: '29', appid: '2A', dimstyle: '2B',
  imgVars: '30', imgDic: '31',
};
const PRIMEIRO_LIVRE = 0x32;

type Classe = [string, string, string, number, number];
const CLASSES_BASE: Classe[] = [
  ['ACDBDICTIONARYWDFLT', 'AcDbDictionaryWithDefault', 'ObjectDBX Classes', 0, 0],
  ['ACDBPLACEHOLDER', 'AcDbPlaceHolder', 'ObjectDBX Classes', 0, 0],
  ['LAYOUT', 'AcDbLayout', 'ObjectDBX Classes', 0, 0],
];
// Sinalizadores como o AutoCAD grava (IMAGE é entidade: 281 = 1).
const CLASSES_IMAGEM: Classe[] = [
  ['RASTERVARIABLES', 'AcDbRasterVariables', 'ISM', 0, 0],
  ['IMAGE', 'AcDbRasterImage', 'ISM', 2175, 1],
  ['IMAGEDEF', 'AcDbRasterImageDef', 'ISM', 0, 0],
  ['IMAGEDEF_REACTOR', 'AcDbRasterImageDefReactor', 'ISM', 1, 0],
];

interface Ids {
  imagem: string;
  def: string;
  reator: string;
}

/** Altura da vista inicial: mostra todas as folhas numa janela mais larga que alta. */
const alturaDaVista = (larguraTotal: number) => Math.max(FOLHA_MM.altura, larguraTotal / 1.5) * 1.1;

function cabecalho(w: Escritor, larguraTotal: number, seed: string): void {
  w.secao('HEADER', () => {
    const v = (nome: string, ...p: Par[]) => w.g(9, nome).gs(...p);
    v('$ACADVER', [1, 'AC1015']);
    v('$ACADMAINTVER', [70, 6]);
    v('$DWGCODEPAGE', [3, 'ANSI_1252']);
    w.g(9, '$INSBASE').ponto(10, 0, 0, 0);
    w.g(9, '$EXTMIN').ponto(10, 0, 0, 0);
    w.g(9, '$EXTMAX').ponto(10, larguraTotal, FOLHA_MM.altura, 0);
    w.g(9, '$LIMMIN').ponto(10, 0, 0);
    w.g(9, '$LIMMAX').ponto(10, larguraTotal, FOLHA_MM.altura);
    v('$ORTHOMODE', [70, 0]);
    v('$REGENMODE', [70, 1]);
    v('$FILLMODE', [70, 1]);
    v('$QTEXTMODE', [70, 0]);
    v('$MIRRTEXT', [70, 1]);
    v('$LTSCALE', [40, 1]);
    v('$ATTMODE', [70, 1]);
    v('$TEXTSIZE', [40, 2.5]);
    v('$TEXTSTYLE', [7, 'Standard']);
    v('$CLAYER', [8, '0']);
    v('$CELTYPE', [6, 'ByLayer']);
    v('$CECOLOR', [62, 256]);
    v('$CELTSCALE', [40, 1]);
    v('$DIMSTYLE', [2, 'Standard']);
    v('$LUNITS', [70, 2]);
    v('$LUPREC', [70, 4]);
    v('$AUNITS', [70, 0]);
    v('$AUPREC', [70, 2]);
    v('$ELEVATION', [40, 0]);
    v('$PELEVATION', [40, 0]);
    v('$THICKNESS', [40, 0]);
    v('$LIMCHECK', [70, 0]);
    v('$ANGBASE', [50, 0]);
    v('$ANGDIR', [70, 0]);
    v('$PDMODE', [70, 0]);
    v('$PDSIZE', [40, 0]);
    v('$PLINEWID', [40, 0]);
    v('$HANDSEED', [5, seed]);
    w.g(9, '$UCSORG').ponto(10, 0, 0, 0);
    w.g(9, '$UCSXDIR').ponto(10, 1, 0, 0);
    w.g(9, '$UCSYDIR').ponto(10, 0, 1, 0);
    v('$WORLDVIEW', [70, 1]);
    v('$TILEMODE', [70, 1]);
    v('$MAXACTVP', [70, 64]);
    v('$PLIMCHECK', [70, 0]);
    w.g(9, '$PLIMMIN').ponto(10, 0, 0);
    w.g(9, '$PLIMMAX').ponto(10, FOLHA_MM.altura, FOLHA_MM.largura);
    v('$UNITMODE', [70, 0]);
    v('$VISRETAIN', [70, 1]);
    v('$PLINEGEN', [70, 0]);
    v('$PSLTSCALE', [70, 1]);
    v('$CMLSTYLE', [2, 'Standard']);
    v('$CMLJUST', [70, 0]);
    v('$CMLSCALE', [40, 20]);
    v('$PROXYGRAPHICS', [70, 1]);
    v('$MEASUREMENT', [70, 1]);
    v('$CELWEIGHT', [370, -1]);
    v('$ENDCAPS', [280, 0]);
    v('$JOINSTYLE', [280, 0]);
    v('$LWDISPLAY', [290, 0]);
    v('$INSUNITS', [70, 4]);
    v('$XEDIT', [290, 1]);
    v('$PSTYLEMODE', [290, 1]);
    v('$EXTNAMES', [290, 1]);
    v('$PSVPSCALE', [40, 0]);
    v('$OLESTARTUP', [290, 0]);
  });
}

function classes(w: Escritor, comImagens: boolean): void {
  w.secao('CLASSES', () => {
    for (const [nome, cpp, app, flags, entidade] of [...CLASSES_BASE, ...(comImagens ? CLASSES_IMAGEM : [])]) {
      w.g(0, 'CLASS').gs([1, nome], [2, cpp], [3, app], [90, flags], [280, 0], [281, entidade]);
    }
  });
}

function tabelas(w: Escritor, larguraTotal: number): void {
  const tabela = (nome: string, handle: string, qtd: number, extra: Par[], corpo: () => void) => {
    w.g(0, 'TABLE').g(2, nome).g(5, handle).g(330, '0').g(100, 'AcDbSymbolTable').g(70, qtd);
    w.gs(...extra);
    corpo();
    w.g(0, 'ENDTAB');
  };
  const reg = (tipo: string, handle: string, dono: string, sub: string) =>
    w.g(0, tipo).g(5, handle).g(330, dono).g(100, 'AcDbSymbolTableRecord').g(100, sub);

  w.secao('TABLES', () => {
    tabela('VPORT', H.tabVport, 1, [], () => {
      reg('VPORT', H.vport, H.tabVport, 'AcDbViewportTableRecord');
      w.gs([2, '*Active'], [70, 0]);
      w.ponto(10, 0, 0).ponto(11, 1, 1).ponto(12, larguraTotal / 2, FOLHA_MM.altura / 2);
      w.ponto(13, 0, 0).ponto(14, 0.5, 0.5).ponto(15, 0.5, 0.5).ponto(16, 0, 0, 1).ponto(17, 0, 0, 0);
      w.gs([40, alturaDaVista(larguraTotal)], [41, 1.5], [42, 50], [43, 0], [44, 0], [50, 0], [51, 0],
        [71, 0], [72, 1000], [73, 1], [74, 3], [75, 0], [76, 0], [77, 0], [78, 0], [281, 0], [65, 0], [146, 0]);
    });
    tabela('LTYPE', H.tabLtype, 3, [], () => {
      for (const [h, nome] of [[H.ltByBlock, 'ByBlock'], [H.ltByLayer, 'ByLayer'], [H.ltContinuous, 'Continuous']]) {
        reg('LTYPE', h, H.tabLtype, 'AcDbLinetypeTableRecord');
        w.gs([2, nome], [70, 0], [3, ''], [72, 65], [73, 0], [40, 0]);
      }
    });
    tabela('LAYER', H.tabLayer, 1, [], () => {
      reg('LAYER', H.layer0, H.tabLayer, 'AcDbLayerTableRecord');
      w.gs([2, '0'], [70, 0], [62, 7], [6, 'Continuous'], [370, -3], [390, H.placeholder]);
    });
    tabela('STYLE', H.tabStyle, 1, [], () => {
      reg('STYLE', H.style, H.tabStyle, 'AcDbTextStyleTableRecord');
      w.gs([2, 'Standard'], [70, 0], [40, 0], [41, 1], [50, 0], [71, 0], [42, 2.5], [3, 'txt'], [4, '']);
    });
    tabela('VIEW', H.tabView, 0, [], () => {});
    tabela('UCS', H.tabUcs, 0, [], () => {});
    tabela('APPID', H.tabAppid, 1, [], () => {
      reg('APPID', H.appid, H.tabAppid, 'AcDbRegAppTableRecord');
      w.gs([2, 'ACAD'], [70, 0]);
    });
    tabela('DIMSTYLE', H.tabDimstyle, 1, [[100, 'AcDbDimStyleTable']], () => {
      w.g(0, 'DIMSTYLE').g(105, H.dimstyle).g(330, H.tabDimstyle).g(100, 'AcDbSymbolTableRecord').g(100, 'AcDbDimStyleTableRecord');
      w.gs([2, 'Standard'], [70, 0], [3, ''], [4, ''], [40, 1], [41, 2.5], [42, 0.625], [43, 3.75], [44, 1.25], [45, 0], [46, 0], [47, 0], [48, 0],
        [140, 2.5], [141, 2.5], [142, 0], [143, 0.03937007874], [144, 1], [145, 0], [146, 1], [147, 0.625], [148, 0],
        [71, 0], [72, 0], [73, 0], [74, 0], [75, 0], [76, 0], [77, 1], [78, 8], [79, 3],
        [170, 0], [171, 3], [172, 1], [173, 0], [174, 0], [175, 0], [176, 0], [177, 0], [178, 0], [179, 2],
        [271, 2], [272, 2], [273, 2], [274, 3], [275, 0], [276, 0], [277, 2], [278, 44], [279, 0], [280, 0], [281, 0], [282, 0], [283, 0], [284, 8],
        [285, 0], [286, 0], [288, 0], [289, 3], [371, -2], [372, -2]);
    });
    tabela('BLOCK_RECORD', H.tabBloco, 2, [], () => {
      reg('BLOCK_RECORD', H.recModelo, H.tabBloco, 'AcDbBlockTableRecord');
      w.gs([2, '*Model_Space'], [340, H.layoutModelo]);
      reg('BLOCK_RECORD', H.recPapel, H.tabBloco, 'AcDbBlockTableRecord');
      w.gs([2, '*Paper_Space'], [340, H.layoutPapel]);
    });
  });
}

function blocos(w: Escritor): void {
  w.secao('BLOCKS', () => {
    for (const [nome, rec, ini, fim] of [
      ['*Model_Space', H.recModelo, H.blocoModelo, H.fimModelo],
      ['*Paper_Space', H.recPapel, H.blocoPapel, H.fimPapel],
    ]) {
      w.g(0, 'BLOCK').g(5, ini).g(330, rec).g(100, 'AcDbEntity').g(8, '0').g(100, 'AcDbBlockBegin');
      w.gs([2, nome], [70, 0]).ponto(10, 0, 0, 0).gs([3, nome], [1, '']);
      w.g(0, 'ENDBLK').g(5, fim).g(330, rec).g(100, 'AcDbEntity').g(8, '0').g(100, 'AcDbBlockEnd');
    }
  });
}

function entidades(w: Escritor, nFolhas: number, contornos: string[], ids: Ids[] | null): void {
  w.secao('ENTITIES', () => {
    for (let n = 0; n < nFolhas; n++) {
      const x0 = n * (FOLHA_MM.largura + ESPACO_FOLHAS);
      const x1 = x0 + FOLHA_MM.largura;
      w.g(0, 'LWPOLYLINE').g(5, contornos[n]).g(330, H.recModelo).g(100, 'AcDbEntity').g(8, '0').g(100, 'AcDbPolyline').g(90, 4).g(70, 1);
      w.ponto(10, x0, 0).ponto(10, x1, 0).ponto(10, x1, FOLHA_MM.altura).ponto(10, x0, FOLHA_MM.altura);
      if (!ids) continue;
      const i = ids[n];
      w.g(0, 'IMAGE').g(5, i.imagem).g(330, H.recModelo).g(100, 'AcDbEntity').g(8, '0').g(100, 'AcDbRasterImage').g(90, 0);
      w.ponto(10, x0, 0, 0).ponto(11, FOLHA_MM.largura / PIXELS.largura, 0, 0).ponto(12, 0, FOLHA_MM.altura / PIXELS.altura, 0);
      w.ponto(13, PIXELS.largura, PIXELS.altura);
      // 70 = 3: mostra a imagem, inclusive quando a vista não está alinhada. 71 = 1: moldura retangular.
      w.gs([340, i.def], [70, 3], [280, 0], [281, 50], [282, 50], [283, 0], [360, i.reator], [71, 1], [91, 2]);
      w.ponto(14, -0.5, -0.5).ponto(14, PIXELS.largura - 0.5, PIXELS.altura - 0.5);
    }
  });
}

function layout(w: Escritor, handle: string, nome: string, ordem: number, rec: string, flagsPlot: number): void {
  w.g(0, 'LAYOUT').g(5, handle).g(330, H.layouts).g(100, 'AcDbPlotSettings');
  w.gs([1, ''], [4, 'A3'], [6, ''], [40, 7.5], [41, 20], [42, 7.5], [43, 20], [44, FOLHA_MM.altura], [45, FOLHA_MM.largura], [46, 0], [47, 0], [48, 0], [49, 0],
    [140, 0], [141, 0], [142, 1], [143, 1], [70, flagsPlot], [72, 1], [73, 0], [74, 5], [7, ''], [75, 16], [76, 0], [77, 2], [78, 300], [147, 1], [148, 0], [149, 0]);
  w.g(100, 'AcDbLayout').gs([1, nome], [70, 1], [71, ordem]);
  w.ponto(10, 0, 0).ponto(11, FOLHA_MM.altura, FOLHA_MM.largura).ponto(12, 0, 0, 0);
  w.ponto(14, 1e20, 1e20, 1e20).ponto(15, -1e20, -1e20, -1e20);
  w.g(146, 0).ponto(13, 0, 0, 0).ponto(16, 1, 0, 0).ponto(17, 0, 1, 0).g(76, 1).g(330, rec);
}

function objetos(w: Escritor, os: string, ids: Ids[] | null): void {
  const dic = (handle: string, dono: string, itens: [string, string][]) => {
    w.g(0, 'DICTIONARY').g(5, handle).g(330, dono).g(100, 'AcDbDictionary').g(281, 1);
    for (const [nome, h] of itens) w.g(3, nome).g(350, h);
  };
  w.secao('OBJECTS', () => {
    const raiz: [string, string][] = [
      ['ACAD_GROUP', H.grupos], ['ACAD_LAYOUT', H.layouts], ['ACAD_MLINESTYLE', H.mline],
      ['ACAD_PLOTSETTINGS', H.plotCfg], ['ACAD_PLOTSTYLENAME', H.plotEstilo],
    ];
    if (ids) raiz.push(['ACAD_IMAGE_VARS', H.imgVars], ['ACAD_IMAGE_DICT', H.imgDic]);
    dic(H.dicRaiz, '0', raiz);
    dic(H.grupos, H.dicRaiz, []);
    dic(H.layouts, H.dicRaiz, [['Model', H.layoutModelo], ['Layout1', H.layoutPapel]]);
    dic(H.mline, H.dicRaiz, [['Standard', H.mlineStd]]);
    dic(H.plotCfg, H.dicRaiz, []);
    // Dicionário com padrão: o estilo "Normal" é um ACDBPLACEHOLDER, que as camadas citam (390).
    w.g(0, 'ACDBDICTIONARYWDFLT').g(5, H.plotEstilo).g(330, H.dicRaiz).g(100, 'AcDbDictionary').g(281, 1).g(3, 'Normal').g(350, H.placeholder);
    w.g(100, 'AcDbDictionaryWithDefault').g(340, H.placeholder);
    w.g(0, 'ACDBPLACEHOLDER').g(5, H.placeholder).g(330, H.plotEstilo);
    layout(w, H.layoutModelo, 'Model', 0, H.recModelo, 1024);
    layout(w, H.layoutPapel, 'Layout1', 1, H.recPapel, 0);
    w.g(0, 'MLINESTYLE').g(5, H.mlineStd).g(102, '{ACAD_REACTORS').g(330, H.mline).g(102, '}').g(330, H.mline).g(100, 'AcDbMlineStyle');
    w.gs([2, 'Standard'], [70, 0], [3, ''], [62, 256], [51, 90], [52, 90], [71, 2],
      [49, 0.5], [62, 256], [6, 'BYLAYER'], [49, -0.5], [62, 256], [6, 'BYLAYER']);
    if (!ids) return;
    w.g(0, 'RASTERVARIABLES').g(5, H.imgVars).g(102, '{ACAD_REACTORS').g(330, H.dicRaiz).g(102, '}').g(330, H.dicRaiz).g(100, 'AcDbRasterVariables');
    w.gs([90, 0], [70, 0], [71, 1], [72, 3]);
    dic(H.imgDic, H.dicRaiz, ids.map((i, n) => [nomeDaImagem(os, n + 1), i.def]));
    ids.forEach((i, n) => {
      w.g(0, 'IMAGEDEF').g(5, i.def).g(102, '{ACAD_REACTORS').g(330, H.imgDic).g(330, i.reator).g(102, '}').g(330, H.imgDic).g(100, 'AcDbRasterImageDef');
      w.gs([90, 0], [1, nomeDaImagem(os, n + 1)]).ponto(10, PIXELS.largura, PIXELS.altura).ponto(11, 0.01, 0.01).gs([280, 1], [281, 0]);
      w.g(0, 'IMAGEDEF_REACTOR').g(5, i.reator).g(330, i.imagem).g(100, 'AcDbRasterImageDefReactor').g(90, 2).g(330, i.imagem);
    });
  });
}

/**
 * Gera o DXF da planta: `nFolhas` contornos A3 (297 x 420 mm) lado a lado, cada um com a
 * imagem da folha. `comImagens: false` é o plano B (só contornos, o projetista insere as imagens).
 */
export function gravarDxfPlanta(os: string, nFolhas: number, comImagens = true): Uint8Array {
  const larguraTotal = nFolhas * FOLHA_MM.largura + Math.max(0, nFolhas - 1) * ESPACO_FOLHAS;
  let contador = PRIMEIRO_LIVRE;
  const prox = () => (contador++).toString(16).toUpperCase();
  const contornos: string[] = [];
  const ids: Ids[] = [];
  for (let n = 0; n < nFolhas; n++) {
    contornos.push(prox());
    if (comImagens) ids.push({ imagem: prox(), def: prox(), reator: prox() });
  }
  const seed = prox();
  const imagens = comImagens ? ids : null;

  const w = new Escritor();
  cabecalho(w, larguraTotal, seed);
  classes(w, comImagens);
  tabelas(w, larguraTotal);
  blocos(w);
  entidades(w, nFolhas, contornos, imagens);
  objetos(w, os, imagens);
  w.g(0, 'EOF');
  return new TextEncoder().encode(w.texto());
}
