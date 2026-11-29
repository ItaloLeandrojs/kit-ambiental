// Preenche o modelo do projeto do QGIS (src/planta/modelo.qgs, gerado por scripts/modelo-planta.py):
// troca os marcadores {{X}}, tira os blocos <!--INI:X-->...<!--FIM:X--> das camadas e imagens que o caso não tem
// e repete o bloco AREA uma vez por categoria de área (kit_area_1, kit_area_2...).
// Todo valor entra escapado para o XML, e "[%" vira "[ %", para o QGIS nunca avaliar um nome como expressão.
import type { Imagem } from './obra.ts';
import type { CamadaPlanta } from './planta-camadas.ts';
import { caixaMiniMapa } from './planta-camadas.ts';
import { municipioDaObra, type EntradaPlanta, type Planta } from './planta-textos.ts';
import { gravarMarca } from './planta-marca.ts';

/** "[%" abre uma expressão nos textos do QGIS: com o espaço no meio, sai escrito como está. */
export const semExpressao = (s: string): string => s.replace(/\[%/g, '[ %');

const XML: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
// caractere de controle não vale no XML (nem em atributo): vira espaço
const seguro = (s: string): string => semExpressao(s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[&<>"']/g, (c) => XML[c]);

/** O nome do arquivo de uma imagem do carimbo no pacote: `.png`, ou `.jpg` quando a imagem é JPEG. */
export const arquivoDaImagem = (base: string, img: Imagem): string => `${base}.${img.tipo === 'jpeg' ? 'jpg' : 'png'}`;

/** A assinatura só entra com `assinar` (sem vermelho) e com a imagem do RT, como no memorial. */
export const temAssinatura = (e: EntradaPlanta): boolean => e.assinar && e.rt.assinatura !== null;

/** As escalas das folhas, a OS e a assinatura, na marca da linha de crédito. */
export const marcaDaPlanta = (e: EntradaPlanta, p: Planta): string =>
  gravarMarca({ os: e.os, escalas: p.folhas.map((f) => f.escala), assinada: temAssinatura(e) });

const BLOCOS_CAMADA = ['MT', 'BT', 'CONJ', 'POSTES', 'FAIXA', 'APP', 'AGUA', 'LIMPEZA', 'PODA', 'SUPRESSAO', 'UC', 'MUNICIPIO'];
const BLOCOS_IMAGEM = ['LOGO_EMPRESA', 'LOGO_ENEL', 'ASSINATURA', 'TRECHOS'];
const RE_BLOCO = /<!--INI:([A-Z_0-9]+)-->([\s\S]*?)<!--FIM:\1-->/g;
const RE_MARCADOR = /\{\{([A-Z0-9_]+)\}\}/g;
const SO_NA_AREA = new Set(['AREA_NOME', 'AREA_ARQUIVO']);

const doisDigitos = (n: number): string => String(n).padStart(2, '0');
const dataTexto = (d: Date): string => `${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)}/${d.getFullYear()}`;
// número para expressão e atributo do QGIS: ponto decimal, sem separador de milhar
const numero = (v: number): string => {
  if (!Number.isFinite(v)) throw new Error('Número inválido no modelo da planta.');
  return String(Math.round(v * 1000) / 1000);
};

function marcadores(e: EntradaPlanta, p: Planta): Record<string, string> {
  const noKmz = municipioDaObra(e)?.nome.trim().toUpperCase() ?? '';
  const municipio = noKmz || (e.dados.obra.municipio.trim() || e.caso.municipio?.trim() || '').toUpperCase();
  const mini = caixaMiniMapa(e);
  const juntar = (partes: string[], sep: string): string => partes.map((x) => x.trim()).filter((x) => x !== '').join(sep);
  return {
    OS: e.os,
    LINHA: juntar([municipio, e.dados.obra.alimentador], ' | '),
    DATA: dataTexto(e.data),
    EMPRESA: e.empresa.nome.trim().toUpperCase(),
    EMPRESA_ENDERECO: juntar([e.empresa.endereco, e.empresa.municipio], ' · '),
    EMPRESA_CNPJ: e.empresa.cnpj.trim(),
    EMPRESA_EMAIL: e.empresa.email.trim(),
    RT: e.rt.nome.trim(),
    RT_REGISTRO: e.rt.registro.trim(),
    RT_EMAIL: e.rt.email.trim(),
    MARCA: marcaDaPlanta(e, p),
    FONTE_QUADRO: numero(p.fonteQuadro),
    MUNICIPIO: noKmz,
    MINI1_X0: numero(mini[0]), MINI1_Y0: numero(mini[1]), MINI1_X1: numero(mini[2]), MINI1_Y1: numero(mini[3]),
  };
}

/**
 * O `.qgs` do caso: `cs` são as camadas de `camadasDaPlanta` (um bloco fica só se a camada dele existe).
 * O arquivo de cada camada é citado como `./<arquivo>` com o "[%" trocado (o pacote grava o arquivo com o mesmo nome).
 */
export function preencherModelo(modelo: string, e: EntradaPlanta, p: Planta, cs: CamadaPlanta[]): string {
  if (/\{\{AREA_(NOME|ARQUIVO)\}\}/.test(modelo.replace(/<!--INI:AREA-->[\s\S]*?<!--FIM:AREA-->/g, ''))) {
    throw new Error('Marcador de área fora do bloco AREA no modelo da planta.');
  }
  const v = marcadores(e, p);
  // 1) os marcadores de fora do AREA, numa passada só (um valor nunca é lido de novo como marcador)
  let t = modelo.replace(RE_MARCADOR, (todo, k: string) => {
    if (SO_NA_AREA.has(k)) return todo;
    if (!(k in v)) throw new Error(`Marcador desconhecido no modelo da planta: ${k}`);
    return seguro(v[k]);
  });

  // 2) os blocos
  const tem = new Set(cs.map((c) => c.bloco));
  const areas = cs.filter((c) => /^AREA_\d+$/.test(c.bloco));
  const fica: Record<string, boolean> = {
    LOGO_EMPRESA: e.empresa.logo !== null, LOGO_ENEL: e.logoEnel !== null, ASSINATURA: temAssinatura(e),
    TRECHOS: p.folhas.some((f) => f.detalhe),
  };
  t = t.replace(RE_BLOCO, (_, nome: string, miolo: string) => {
    if (nome === 'AREA') {
      return areas.map((c) => {
        const k = c.bloco.slice('AREA_'.length);
        const nomeArea = seguro(c.nomeLegenda ?? c.bloco);
        const arquivo = seguro(c.arquivo);
        return miolo.replaceAll('kit_area_0', `kit_area_${k}`)
          .replace(RE_MARCADOR, (todo, m: string) => (m === 'AREA_NOME' ? nomeArea : m === 'AREA_ARQUIVO' ? arquivo : todo));
      }).join('');
    }
    if (BLOCOS_CAMADA.includes(nome)) return tem.has(nome) ? miolo : '';
    if (!BLOCOS_IMAGEM.includes(nome)) throw new Error(`Bloco desconhecido no modelo da planta: ${nome}`);
    if (!fica[nome]) return '';
    if (nome === 'LOGO_EMPRESA' && e.empresa.logo) return miolo.replaceAll('./logo-empresa.png', `./${arquivoDaImagem('logo-empresa', e.empresa.logo)}`);
    if (nome === 'LOGO_ENEL' && e.logoEnel) return miolo.replaceAll('./logo-enel.png', `./${arquivoDaImagem('logo-enel', e.logoEnel)}`);
    return miolo;
  });
  if (/<!--(INI|FIM):/.test(t)) throw new Error('Sobrou bloco no modelo da planta (INI sem FIM?).');
  return t;
}
