import { describe, expect, it } from 'vitest';
import { conferirPlanta, lerPlanta, type PlantaLida } from '../src/nucleo/conferir-planta.ts';
import { lerItensComPdfjs, type PaginaPdf, type ItemPdf } from '../src/nucleo/pdf-texto.ts';
import { montarPlanta, type Planta } from '../src/nucleo/planta-textos.ts';
import { gravarMarca } from '../src/nucleo/planta-marca.ts';
import { pdfDeTexto } from './ajuda/pdf-simples.ts';
import { casoDoisDetalhes, casoUmaFolha, OS } from './ajuda/planta-exemplo.ts';
import type { ItemConferencia } from '../src/nucleo/conferir.ts';

// Monta, a partir da planta do site, as páginas do PDF como o QGIS as exporta (mesma disposição que a prova mediu):
// título no alto, etiquetas no mapa (linhas seguidas), crédito com a marca, carimbo à direita e o quadro à esquerda,
// abaixo de "CARACTERÍSTICAS AMBIENTAIS" (texto em x = 48, medida em x = 325, hectares logo abaixo).
const pi = (str: string, x: number, y: number): ItemPdf => ({ str, x, y, fimDeLinha: false });
const escalaTxt = (n: number): string => n.toLocaleString('pt-BR');

interface Opcoes { marca?: string | null; os?: string; titulo?: (n: number) => string; carimbo?: boolean; semCabecalho?: boolean }

function paginasDe(p: Planta, o: Opcoes = {}): PaginaPdf[] {
  const os = o.os ?? OS;
  const marca = o.marca === undefined ? gravarMarca({ os, escalas: p.folhas.map((f) => f.escala), assinada: true }) : o.marca;
  return p.folhas.map((f) => {
    const itens: ItemPdf[] = [];
    itens.push(pi(o.titulo ? o.titulo(f.numero) : `OS ${os} - PLANTA GEORREFERENCIADA`, 218, 1106));
    p.etiquetas.filter((e) => e.folha === f.numero).forEach((e, k) => e.linhas.forEach((l, j) => itens.push(pi(l, 300 + 20 * k, 800 - 40 * k - 9 * j))));
    itens.push(pi(`ESCALA 1:${escalaTxt(f.escala)}`, 468, 455));
    itens.push(pi(`Imagem: Esri · Kit Ambiental${marca ? ` · ${marca}` : ''}`, 243, 424));
    itens.push(pi('CARACTERÍSTICAS AMBIENTAIS', 106, 220), pi('MEDIDA', 353, 226), pi('(m e ha)', 354, 215));
    p.quadro.filter((l) => l.folha === f.numero).forEach((l, k) => {
      itens.push(pi(l.texto, 48, 196 - 23 * k), pi(l.medida, 325, 200 - 23 * k), pi(l.ha, 325, 192 - 23 * k));
      // texto do carimbo na mesma altura: está na metade direita e não pode entrar na linha
      if (o.carimbo !== false) itens.push(pi('1.234 m', 600, 200 - 23 * k));
    });
    itens.push(pi('ESCALA:', 425, 269), pi(`1:${escalaTxt(f.escala)}`, 445, 253));
    return { largura: 842, altura: 1191, itens };
  });
}

const niveis = (r: ItemConferencia[], n: string): ItemConferencia[] => r.filter((x) => x.nivel === n);
const codigos = (r: ItemConferencia[], n: string): string[] => niveis(r, n).map((x) => x.codigo);
const textoDe = (r: ItemConferencia[]): string => r.map((x) => `${x.titulo} ${x.porque}`).join(' | ');

const planta = (e = casoUmaFolha()): Planta => montarPlanta(e);
const confere = (paginas: PaginaPdf[], p: Planta | null, os = OS): ItemConferencia[] => conferirPlanta(lerPlanta(paginas), { os, planta: p });
// copia a planta trocando uma linha do quadro
const comQuadro = (p: Planta, i: number, muda: Partial<Planta['quadro'][number]>): Planta => ({ ...p, quadro: p.quadro.map((l, k) => (k === i ? { ...l, ...muda } : l)) });

describe('lerPlanta', () => {
  it('lê título, escala, marca, quadro e etiquetas da folha', () => {
    const p = planta();
    const l = lerPlanta(paginasDe(p));
    expect(l.legivel).toBe(true);
    expect(l.marca).toEqual({ os: OS, escalas: [5000], assinada: true });
    expect(l.folhas).toHaveLength(1);
    expect(l.folhas[0].os).toBe(OS);
    expect(l.folhas[0].escala).toBe(5000);
    const q = l.folhas[0].quadro;
    expect(q).toHaveLength(p.quadro.length);
    expect(q[0]).toMatchObject({ metros: 600, ha: 0.36 });
    expect(q[q.length - 1]).toMatchObject({ m2: 1200, metros: null });
    expect(l.folhas[0].etiquetas).toHaveLength(p.etiquetas.length);
  });

  it('lê o título do quadro partido em dois itens na mesma linha (PDF do CAD) e a escala escrita na mesma linha', () => {
    const p = planta();
    const paginas = paginasDe(p).map((pg) => ({
      ...pg,
      itens: pg.itens.flatMap((i) => (i.str === 'CARACTERÍSTICAS AMBIENTAIS'
        ? [pi('AMBIENTAIS', 185, i.y), pi('CARACTERÍSTICAS', 106, i.y)] // fora da ordem de x, como o PDF pode entregar
        : i.str.startsWith('ESCALA 1:') ? [pi('1:5.000', 500, i.y), pi('ESCALA', 468, i.y)] : [i])),
    }));
    const l = lerPlanta(paginas);
    expect(l.legivel).toBe(true);
    expect(l.folhas[0].escala).toBe(5000);
    expect(l.folhas[0].quadro).toHaveLength(p.quadro.length);
    expect(niveis(confere(paginas, p), 'vermelho')).toEqual([]);
  });

  it('o nome da categoria UC na LEGENDA (abaixo do crédito do mapa) não é etiqueta de UC; no mapa, é', () => {
    const p = planta(casoDoisDetalhes()); // sem UC no caso
    const comItem = (y: number): PaginaPdf[] => paginasDe(p).map((pg) => ({ ...pg, itens: [...pg.itens, pi('UC (USO SUSTENTÁVEL)', 93, y)] }));
    // legenda: y abaixo do crédito "Imagem: ..." (y = 424)
    expect(lerPlanta(comItem(351)).folhas.every((f) => f.etiquetas.every((e) => !/^UC/.test(e.linhas[0])))).toBe(true);
    expect(niveis(confere(comItem(351), p), 'vermelho')).toEqual([]);
    // dentro do mapa (acima do crédito): uma UC que não está no caso continua vermelha
    expect(codigos(confere(comItem(700), p), 'vermelho')).toContain('PLANTA_ETIQUETAS');
  });

  it('o texto do carimbo, na mesma altura do quadro, não entra na linha', () => {
    const l = lerPlanta(paginasDe(planta()));
    for (const linha of l.folhas[0].quadro) expect(linha.texto).not.toContain('1.234');
    expect(l.folhas[0].quadro.map((x) => x.metros)).not.toContain(1234);
  });

  it('lê "16m (0,0096 ha)" sem espaço e escalas 1:2.500, 1:2500 e 1:1600', () => {
    const pg = (escala: string): PaginaPdf => ({
      largura: 842, altura: 1191,
      itens: [pi(`ESCALA ${escala}`, 468, 455), pi('CARACTERÍSTICAS AMBIENTAIS', 106, 220), pi('EXTENSÃO EM ÁREA X', 48, 196), pi('16m (0,0096 ha)', 325, 200), pi('90 m²', 325, 177), pi('POSTE', 48, 173)],
    });
    const lido = (e: string): PlantaLida => lerPlanta([pg(e)]);
    expect(lido('1:2.500').folhas[0].escala).toBe(2500);
    expect(lido('1:2500').folhas[0].escala).toBe(2500);
    expect(lido('1:1600').folhas[0].escala).toBe(1600);
    const q = lido('1:2.500').folhas[0].quadro;
    expect(q[0]).toMatchObject({ texto: 'EXTENSÃO EM ÁREA X', metros: 16, ha: 0.0096 });
    expect(q[1]).toMatchObject({ texto: 'POSTE', m2: 90, ha: null });
  });

  it('lê o PDF de verdade, com o texto em x e y (pdf.js)', async () => {
    const bytes = pdfDeTexto([[
      { t: 'OS 0000000001 - PLANTA GEORREFERENCIADA', x: 40, y: 800 },
      { t: 'CARACTERÍSTICAS AMBIENTAIS', x: 40, y: 400 },
      { t: 'EXTENSÃO DA REDE EM ÁREA UM', x: 40, y: 380 },
      { t: '70 m', x: 250, y: 384 },
      { t: '(0,0420 ha)', x: 250, y: 376 },
    ]]);
    const ps = await lerItensComPdfjs(await import('pdfjs-dist/legacy/build/pdf.mjs') as never, bytes);
    expect(ps).toHaveLength(1);
    expect(ps[0].largura).toBeCloseTo(595, 0);
    const l = lerPlanta(ps);
    expect(l.legivel).toBe(true);
    expect(l.folhas[0].os).toBe('0000000001');
    expect(l.folhas[0].quadro).toEqual([{ texto: 'EXTENSÃO DA REDE EM ÁREA UM', metros: 70, m2: null, ha: 0.042 }]);
  });
});

describe('conferirPlanta, com a marca do site', () => {
  it('planta inventada com tudo certo: nenhum vermelho e verde em OS, quadro e etiquetas', () => {
    const p = planta();
    const r = confere(paginasDe(p), p);
    expect(niveis(r, 'vermelho'), textoDe(r)).toEqual([]);
    expect(niveis(r, 'amarelo'), textoDe(r)).toEqual([]);
    expect(codigos(r, 'verde').sort()).toEqual(['PLANTA_ETIQUETAS', 'PLANTA_OS', 'PLANTA_QUADRO']);
  });

  it('as plantas de duas folhas (geral e detalhes) também passam', () => {
    const p = planta(casoDoisDetalhes());
    expect(p.folhas.length).toBe(3);
    const r = confere(paginasDe(p), p);
    expect(niveis(r, 'vermelho'), textoDe(r)).toEqual([]);
    expect(codigos(r, 'verde')).toContain('PLANTA_QUADRO');
  });

  it('metros 120 viram 121: vermelho citando os dois', () => {
    const p = planta();
    const i = p.quadro.findIndex((l) => l.medida === '120 m');
    const r = confere(paginasDe(comQuadro(p, i, { medida: '121 m' })), p);
    expect(codigos(r, 'vermelho')).toContain('PLANTA_QUADRO');
    const t = textoDe(niveis(r, 'vermelho'));
    expect(t).toContain('121 m');
    expect(t).toContain('120 m');
    expect(codigos(r, 'verde')).not.toContain('PLANTA_QUADRO');
  });

  it('hectares 0,0720 viram 0,0721: vermelho', () => {
    const p = planta();
    const i = p.quadro.findIndex((l) => l.ha === '(0,0720 ha)');
    const r = confere(paginasDe(comQuadro(p, i, { ha: '(0,0721 ha)' })), p);
    expect(codigos(r, 'vermelho')).toContain('PLANTA_QUADRO');
    expect(textoDe(niveis(r, 'vermelho'))).toMatch(/0,0721.*0,0720|0,0720.*0,0721/);
  });

  it('caso recalculado com rede diferente e PDF velho: vermelho', () => {
    const velha = planta();
    const e = casoUmaFolha();
    e.rede = { ...e.rede, vaos: e.rede.vaos.map((v) => (v.tipo === 'BT' ? { ...v, pts: v.pts.slice(0, 2) } : v)) };
    const nova = montarPlanta(e);
    expect(nova.quadro.map((l) => l.medida)).not.toEqual(velha.quadro.map((l) => l.medida));
    const r = confere(paginasDe(velha), nova);
    expect(codigos(r, 'vermelho')).toContain('PLANTA_QUADRO');
    // o PDF velho tem a BT de 400 m (0,1200 ha); o caso novo, 200 m (0,0600 ha): a mensagem cita os dois números
    const t = textoDe(niveis(r, 'vermelho'));
    expect(t).toContain('400 m');
    expect(t).toContain('200 m');
    expect(t).toContain('0,1200 ha');
    expect(t).toContain('0,0600 ha');
  });

  it('linha de área apagada do quadro: vermelho', () => {
    const p = planta();
    const r = confere(paginasDe({ ...p, quadro: p.quadro.filter((l) => !l.texto.includes('RESERVA')) }), p);
    expect(codigos(r, 'vermelho')).toContain('PLANTA_QUADRO');
    expect(textoDe(niveis(r, 'vermelho'))).toContain('RESERVA');
  });

  it('linha que sobra no quadro: vermelho', () => {
    const p = planta();
    const extra = { ...p.quadro[0], chave: 'x', texto: 'EXTENSÃO INVENTADA INSERIDA EM LUGAR NENHUM', medida: '10 m', ha: '(0,0010 ha)' };
    const r = confere(paginasDe({ ...p, quadro: [...p.quadro, extra] }), p);
    expect(codigos(r, 'vermelho')).toContain('PLANTA_QUADRO');
  });

  it('etiqueta com hectares errados, coordenada fora de 5 m ou etiqueta que falta: vermelho', () => {
    const p = planta();
    const i = p.etiquetas.findIndex((e) => e.tipo === 'interferencia');
    const troca = (muda: (ls: string[]) => string[]): Planta => ({ ...p, etiquetas: p.etiquetas.map((e, k) => (k === i ? { ...e, linhas: muda(e.linhas) } : e)) });
    const ha = confere(paginasDe(troca((ls) => ls.map((l) => l.replace(/0,0\d+ hectares/, '0,0999 hectares')))), p);
    expect(codigos(ha, 'vermelho')).toContain('PLANTA_ETIQUETAS');
    expect(textoDe(niveis(ha, 'vermelho'))).toContain('0,0999 ha');
    const ini = p.etiquetas.findIndex((e) => e.tipo === 'inicio');
    const noInicio = { ...p, etiquetas: p.etiquetas.map((e, k) => (k === ini ? { ...e, linhas: [e.linhas[0], '(0511820, 9600600)'] } : e)) };
    expect(codigos(confere(paginasDe(noInicio), p), 'vermelho')).toContain('PLANTA_ETIQUETAS');
    const pertoDe5 = { ...p, etiquetas: p.etiquetas.map((e, k) => (k === ini ? { ...e, linhas: [e.linhas[0], '(0511803, 9600602)'] } : e)) };
    expect(niveis(confere(paginasDe(pertoDe5), p), 'vermelho'), 'a menos de 5 m confere').toEqual([]);
    const semUma = { ...p, etiquetas: p.etiquetas.filter((_, k) => k !== i) };
    expect(codigos(confere(paginasDe(semUma), p), 'vermelho')).toContain('PLANTA_ETIQUETAS');
  });

  it('kit com detalhes: geral só com o número passa, texto solto depois do número não conta, detalhe com hectares errados é vermelho', () => {
    const p = planta(casoDoisDetalhes());
    const geral = p.etiquetas.filter((e) => e.folha === 1 && e.tipo === 'interferencia');
    expect(geral.length).toBeGreaterThan(0);
    for (const e of geral) expect(e.linhas).toHaveLength(1);
    expect(niveis(confere(paginasDe(p), p), 'vermelho')).toEqual([]);
    // nome de rio ou de área desenhado logo abaixo do número, na geral: não é da etiqueta
    const comSolto = { ...p, etiquetas: p.etiquetas.map((e) => (e === geral[0] ? { ...e, linhas: [...e.linhas, 'RIACHO EXEMPLO'] } : e)) };
    const solto = confere(paginasDe(comSolto), p);
    expect(niveis(solto, 'vermelho'), textoDe(solto)).toEqual([]);
    // no detalhe a etiqueta continua inteira e conferida
    const i = p.etiquetas.findIndex((e) => e.folha !== 1 && e.tipo === 'interferencia');
    expect(i).toBeGreaterThanOrEqual(0);
    const haErrado = { ...p, etiquetas: p.etiquetas.map((e, k) => (k === i ? { ...e, linhas: e.linhas.map((l) => l.replace(/\d+,\d+ hectares/, '0,0999 hectares')) } : e)) };
    const r = confere(paginasDe(haErrado), p);
    expect(codigos(r, 'vermelho')).toContain('PLANTA_ETIQUETAS');
    expect(textoDe(niveis(r, 'vermelho'))).toContain('0,0999');
  });

  it('OS trocada no título ou na marca: vermelho', () => {
    const p = planta();
    const noTitulo = confere(paginasDe(p, { titulo: () => 'OS 0000000002 - PLANTA GEORREFERENCIADA' }), p);
    expect(codigos(noTitulo, 'vermelho')).toContain('PLANTA_OS');
    expect(textoDe(niveis(noTitulo, 'vermelho'))).toContain('0000000002');
    const naMarca = confere(paginasDe(p, { os: '0000000002', titulo: () => `OS ${OS} - PLANTA GEORREFERENCIADA` }), p);
    expect(codigos(naMarca, 'vermelho')).toContain('PLANTA_OS_MARCA');
  });

  it('compara a OS pela osDaMarca dos dois lados (espaço e barra na OS do caso)', () => {
    const p = planta();
    const r = confere(paginasDe(p, { os: '00 00/00 00 01' }), p, '0000000001');
    expect(niveis(r, 'vermelho'), textoDe(r)).toEqual([]);
    const r2 = confere(paginasDe(p), p, '00000/00001');
    expect(niveis(r2, 'vermelho'), textoDe(r2)).toEqual([]);
  });

  it('2 páginas com marca de 3: amarelo', () => {
    const p = planta();
    const marca = gravarMarca({ os: OS, escalas: [5000, 500, 500], assinada: true });
    const r = confere(paginasDe(p, { marca }), p);
    expect(codigos(r, 'amarelo')).toContain('PLANTA_PAGINAS');
    expect(niveis(r, 'vermelho')).toEqual([]);
  });

  it('escala 1:2.500 com marca 2000: amarelo', () => {
    const p = planta();
    const marca = gravarMarca({ os: OS, escalas: [2000], assinada: true });
    const r = confere(paginasDe(p, { marca }), p);
    expect(codigos(r, 'amarelo')).toContain('PLANTA_ESCALA');
    expect(niveis(r, 'vermelho')).toEqual([]);
  });

  it('marca S: amarelo "planta sem assinatura"', () => {
    const p = planta();
    const marca = gravarMarca({ os: OS, escalas: [5000], assinada: false });
    const r = confere(paginasDe(p, { marca }), p);
    expect(codigos(r, 'amarelo')).toContain('PLANTA_SEM_ASSINATURA');
    expect(niveis(r, 'vermelho')).toEqual([]);
  });

  it('sem o caso (passo 8 sem projeto): lê e dá o amarelo "números não conferidos"', () => {
    const p = planta();
    const r = confere(paginasDe(p), null);
    expect(codigos(r, 'amarelo')).toContain('PLANTA_SEM_CASO');
    expect(niveis(r, 'vermelho')).toEqual([]);
    expect(codigos(r, 'verde')).not.toContain('PLANTA_QUADRO');
  });

  it('sem a OS do caso (zip conferido sem projeto aberto): não acusa OS diferente', () => {
    const p = planta();
    const r = confere(paginasDe(p), null, '');
    expect(codigos(r, 'vermelho')).not.toContain('PLANTA_OS');
    expect(codigos(r, 'vermelho')).not.toContain('PLANTA_OS_MARCA');
    expect(codigos(r, 'verde')).not.toContain('PLANTA_OS');
  });

  it('OS do título não lida: amarelo', () => {
    const p = planta();
    const r = confere(paginasDe(p, { titulo: () => 'PLANTA' }), p);
    expect(codigos(r, 'amarelo')).toContain('PLANTA_OS_NAO_LIDA');
    expect(codigos(r, 'verde')).not.toContain('PLANTA_OS');
  });
});

describe('conferirPlanta, sem a marca (planta de fora)', () => {
  it('verificador errado: trata como de fora, sempre com o amarelo', () => {
    const p = planta();
    const certa = gravarMarca({ os: OS, escalas: [5000], assinada: true });
    const errada = certa.slice(0, -1) + (certa.endsWith('0') ? '1' : '0');
    const r = confere(paginasDe(p, { marca: errada }), p);
    expect(codigos(r, 'amarelo')).toContain('PLANTA_FORA');
    expect(niveis(r, 'vermelho'), textoDe(r)).toEqual([]);
  });

  const pagina = (linhas: [string, string, string][], extra: ItemPdf[] = []): PaginaPdf[] => [{
    largura: 842, altura: 1191,
    itens: [
      pi('OS 0000000001 - PLANTA GEORREFERENCIADA', 218, 1106), pi('CARACTERÍSTICAS AMBIENTAIS', 106, 220),
      ...linhas.flatMap(([t, m, h], k) => [pi(t, 48, 196 - 23 * k), pi(m, 325, 200 - 23 * k), ...(h ? [pi(h, 325, 192 - 23 * k)] : [])]),
      ...extra,
    ],
  }];

  it('metros iguais: verde (com o amarelo de fora)', () => {
    const p = planta();
    const r = confere(pagina([['Extensão total MT', '600 m', '(0,3600 ha)'], ['Extensão total BT', '400 m', '(0,1200 ha)'], ['Rede em RESERVA EXEMPLO', '150 m', '(0,0900 ha)'], ['Rede na APP DO AÇUDE EXEMPLO', '120 m', '(0,0720 ha)'], ['Rede em ASSENTAMENTO EXEMPLO', '200 m', '(0,0600 ha)']]), p);
    expect(niveis(r, 'vermelho'), textoDe(r)).toEqual([]);
    expect(codigos(r, 'amarelo')).toEqual(['PLANTA_FORA']);
    expect(codigos(r, 'verde')).toContain('PLANTA_QUADRO');
  });

  it('metros dentro da folga: amarelo; fora: vermelho', () => {
    const p = planta();
    const dentro = confere(pagina([['Extensão total MT', '601 m', ''], ['Extensão total BT', '400 m', ''], ['REDE EM RESERVA EXEMPLO', '150 m', ''], ['REDE NA APP DO AÇUDE EXEMPLO', '120 m', ''], ['REDE EM ASSENTAMENTO EXEMPLO', '200 m', '']]), p);
    expect(codigos(dentro, 'amarelo')).toContain('PLANTA_METROS');
    expect(codigos(dentro, 'vermelho')).not.toContain('PLANTA_QUADRO');
    expect(textoDe(niveis(dentro, 'amarelo'))).toContain('601 m');
    const fora = confere(pagina([['Extensão total MT', '700 m', '']]), p);
    expect(textoDe(niveis(fora, 'vermelho'))).toContain('700 m');
  });

  it('"APP" vale quando o caso tem uma só APP; nome exato da área; rótulo desconhecido é amarelo', () => {
    const p = planta();
    const app = confere(pagina([['Rede na APP', '200 m', '']]), p);
    expect(textoDe(niveis(app, 'vermelho'))).toContain('200 m');
    const exato = confere(pagina([['REDE EM ASSENTAMENTO EXEMPLO', '200 m', '']]), p);
    // a linha do assentamento casou e confere: nenhum vermelho cita o assentamento (só faltam as outras áreas)
    expect(textoDe(niveis(exato, 'vermelho'))).not.toContain('ASSENTAMENTO');
    expect(textoDe(niveis(exato, 'vermelho'))).toContain('RESERVA EXEMPLO');
    const erradoNoNome = confere(pagina([['REDE EM ASSENTAMENTO EXEMPLO', '250 m', '']]), p);
    expect(textoDe(niveis(erradoNoNome, 'vermelho'))).toContain('250 m');
    const solto = confere(pagina([['Trecho do Fulano', '33 m', '']]), p);
    expect(codigos(solto, 'amarelo')).toContain('PLANTA_ROTULO');
  });

  it('"197 m" de total com soma 118: vermelho', () => {
    const p: Planta = { ...planta(), quadro: [
      { folha: 1, ordem: 1, chave: 'total-MT', texto: 'EXTENSÃO TOTAL DE REDE AÉREA (MT)', medida: '70 m', ha: '(0,0420 ha)', area: null, tipo: 'MT' },
      { folha: 1, ordem: 2, chave: 'total-BT', texto: 'EXTENSÃO TOTAL DE REDE AÉREA (BT)', medida: '48 m', ha: '(0,0144 ha)', area: null, tipo: 'BT' },
    ], interferencias: [] };
    const r = confere(pagina([['TOTAL DA REDE', '197 m', '']]), p);
    expect(textoDe(niveis(r, 'vermelho'))).toContain('197 m');
    expect(textoDe(niveis(r, 'vermelho'))).toContain('118 m');
    const certo = confere(pagina([['TOTAL DA REDE', '118 m', '']]), p);
    expect(niveis(certo, 'vermelho').map((x) => x.porque).join(' ')).not.toContain('118');
  });

  it('área do caso sem linha no quadro legível: vermelho', () => {
    const p = planta();
    const r = confere(pagina([['Extensão total MT', '600 m', ''], ['Extensão total BT', '400 m', ''], ['REDE EM RESERVA EXEMPLO', '150 m', ''], ['REDE NA APP DO AÇUDE EXEMPLO', '120 m', '']]), p);
    expect(textoDe(niveis(r, 'vermelho'))).toContain('ASSENTAMENTO EXEMPLO');
    // com um rótulo solto sem relação com a área: continua vermelho
    const comSolto = confere(pagina([['Extensão total MT', '600 m', ''], ['Extensão total BT', '400 m', ''], ['REDE EM RESERVA EXEMPLO', '150 m', ''], ['REDE NA APP DO AÇUDE EXEMPLO', '120 m', ''], ['Trecho do Fulano', '33 m', '']]), p);
    expect(textoDe(niveis(comSolto, 'vermelho'))).toContain('ASSENTAMENTO EXEMPLO');
    expect(codigos(comSolto, 'amarelo')).toContain('PLANTA_ROTULO');
  });

  it('área escrita de outro jeito, com palavra de 4 letras em comum com o nome: amarelo, citando o rótulo', () => {
    const p = planta();
    const r = confere(pagina([['Extensão total MT', '600 m', ''], ['Extensão total BT', '400 m', ''], ['REDE EM RESERVA EXEMPLO', '150 m', ''], ['REDE NA APP DO AÇUDE EXEMPLO', '120 m', ''], ['Rede no assentamento do Sítio', '200 m', '']]), p);
    expect(textoDe(niveis(r, 'vermelho'))).not.toContain('ASSENTAMENTO');
    const amarelo = niveis(r, 'amarelo').find((x) => x.codigo === 'PLANTA_ROTULO');
    expect(amarelo?.porque).toContain('Rede no assentamento do Sítio');
    expect(amarelo?.porque).toContain('ASSENTAMENTO EXEMPLO');
  });

  it('"Extensão total na RESERVA EXEMPLO" é linha da área, não o total da rede', () => {
    const p = planta();
    const r = confere(pagina([['Extensão total MT', '600 m', ''], ['Extensão total BT', '400 m', ''], ['Extensão total na RESERVA EXEMPLO', '150 m', ''], ['REDE NA APP DO AÇUDE EXEMPLO', '120 m', ''], ['REDE EM ASSENTAMENTO EXEMPLO', '200 m', '']]), p);
    expect(niveis(r, 'vermelho'), textoDe(r)).toEqual([]);
    expect(codigos(r, 'verde')).toContain('PLANTA_QUADRO');
  });

  it('página legível sem nenhuma linha lida no quadro, com a marca: um amarelo "não lido", sem vermelho', () => {
    const p = planta();
    const sem = paginasDe(p).map((pg) => ({ ...pg, itens: pg.itens.filter((x) => !(x.x < 421 && x.y < 220)) }));
    const r = confere(sem, p);
    expect(niveis(r, 'vermelho'), textoDe(r)).toEqual([]);
    expect(codigos(r, 'amarelo')).toContain('PLANTA_QUADRO_NAO_LIDO');
    expect(codigos(r, 'verde')).not.toContain('PLANTA_QUADRO');
  });
});

describe('conferirPlanta, etiquetas não lidas', () => {
  it('mapa virado imagem (nenhuma etiqueta lida na folha): um amarelo "não lidas", sem vermelho', () => {
    const p = planta();
    expect(p.etiquetas.length).toBeGreaterThan(0);
    const etiq = new Set(p.etiquetas.flatMap((e) => e.linhas));
    const sem = paginasDe(p).map((pg) => ({ ...pg, itens: pg.itens.filter((x) => !(etiq.has(x.str) && x.y > 300)) }));
    const r = confere(sem, p);
    expect(niveis(r, 'vermelho'), textoDe(r)).toEqual([]);
    const a = niveis(r, 'amarelo').find((x) => x.codigo === 'PLANTA_ETIQUETAS_NAO_LIDAS');
    expect(a?.porque).toContain('folha 1');
    expect(codigos(r, 'verde')).not.toContain('PLANTA_ETIQUETAS');
  });

  it('caso sem etiquetas nem linhas de quadro: nenhum verde de "0 conferidas"', () => {
    const p = { ...planta(), etiquetas: [], quadro: [] };
    const r = confere(paginasDe(p), p);
    expect(r.map((x) => x.codigo)).not.toContain('PLANTA_ETIQUETAS');
    expect(r.map((x) => x.codigo)).not.toContain('PLANTA_QUADRO');
  });

  it('uma etiqueta lida e outra faltando continua vermelho', () => {
    const p = planta();
    const primeira = p.etiquetas[0].linhas[0];
    const outras = new Set(p.etiquetas.slice(1).flatMap((e) => e.linhas));
    expect(p.etiquetas.length).toBeGreaterThan(1);
    const sem = paginasDe(p).map((pg) => ({ ...pg, itens: pg.itens.filter((x) => x.str === primeira || !(outras.has(x.str) && x.y > 300)) }));
    expect(codigos(confere(sem, p), 'vermelho')).toContain('PLANTA_ETIQUETAS');
  });
});

describe('conferirPlanta, texto ilegível', () => {
  it('texto em curvas com 300 letras de carimbo: um amarelo só, nunca vermelho', () => {
    const p = planta();
    const carimbo = Array.from({ length: 6 }, (_, k) => pi('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.repeat(2), 500, 400 - 12 * k));
    const r = confere([{ largura: 842, altura: 1191, itens: carimbo }], p);
    expect(r).toHaveLength(1);
    expect(r[0].nivel).toBe('amarelo');
    expect(r[0].codigo).toBe('PLANTA_ILEGIVEL');
    expect(r[0].porque + r[0].comoCorrigir).toMatch(/curvas/);
  });

  it('PDF sem página nenhuma: o mesmo amarelo', () => {
    const r = confere([], planta());
    expect(r.map((x) => x.nivel)).toEqual(['amarelo']);
  });
});
