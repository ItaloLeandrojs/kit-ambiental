import { describe, expect, it } from 'vitest';
import { abrirZip } from '../src/nucleo/zip.ts';
import { conferirSop, LIMITE_ZIP, montarZipSop, nomeDaPastaSop, reconhecerSop, type PapelSop } from '../src/nucleo/zip-sop.ts';
import type { OcupacaoSop } from '../src/nucleo/sop.ts';

const OS = '0000000999';
const enc = new TextEncoder();
const ocup = (tipo: OcupacaoSop['tipo']): OcupacaoSop => ({ tipo } as OcupacaoSop);

// bytes pseudoaleatórios (xorshift com semente): não comprimem, então o teste mede o tamanho de verdade
function aleatorio(n: number): Uint8Array {
  const r = new Uint8Array(n);
  let x = 123456789;
  for (let i = 0; i < n; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; r[i] = x & 255; }
  return r;
}

const gerados = [
  { caminho: `1.REQUERIMENTO SOP_PROJETO ENEL_SOB ${OS}.docx`, bytes: enc.encode('req') },
  { caminho: `${OS}_ART_CONTRATUAL.pdf`, bytes: enc.encode('art guardada') },
  { caminho: `SHAPEFILE/${OS}_REDE.shp`, bytes: enc.encode('shp') },
  { caminho: `KML OS ${OS}.kml`, bytes: enc.encode('kml') },
];

describe('nomeDaPastaSop e reconhecerSop', () => {
  it('nome da pasta com a data DD.MM.AAAA', () => {
    expect(nomeDaPastaSop(OS, '2026-12-03')).toBe(`SOB ${OS}_PROCESSO DOCUMENTAL SOP_ATUAL 03.12.2026`);
  });
  it('reconhece os papéis pelas palavras', () => {
    const casos: [string, PapelSop | null][] = [
      ['MEMORIAL DESCRITIVO.pdf', 'memorial-pdf'], ['MEMORIAL DESCRITIVO.docx', 'memorial-docx'],
      ['CAD GERAL.dwg', 'cad-geral-dwg'], ['CAD GERAL.pdf', 'cad-geral-pdf'],
      ['CROQUI DE LOCALIZAÇÃO_OCUPAÇÃO LINEAR AÉREA.pdf', 'croqui-pdf'],
      ['OCUPAÇÃO 1.dwg', 'ocupacao-dwg'], ['PARALELISMO OCUPAÇÃO.jpg', 'ocupacao-jpg'], ['2.jpg', 'ocupacao-jpg'], ['foto.JPEG', 'ocupacao-jpg'],
      ['DETALHAMENTO TRAVESSIA.dwg', 'detalhamento-dwg'], ['DETALHAMENTO TRAVESSIA.pdf', 'detalhamento-pdf'],
      ['DETALHAMENTO SINALIZAÇÃO.pdf', 'sinalizacao-pdf'],
      [`${OS}_ART_CONTRATUAL.pdf`, 'art'], ['SOB X_Planilha Padrão de Entrega.pdf', 'planilha-pdf'],
    ];
    for (const [nome, papel] of casos) expect(reconhecerSop(nome), nome).toBe(papel);
  });
});

describe('montarZipSop', () => {
  const base = { os: OS, data: '2026-12-03', gerados };
  const pasta = nomeDaPastaSop(OS, '2026-12-03');

  it('arquivos pequenos: 1 zip com o nome da pasta e os caminhos gerados', () => {
    const r = montarZipSop({ ...base, soltos: [{ nome: 'CAD GERAL.dwg', bytes: enc.encode('dwg'), papel: 'cad-geral-dwg' }] });
    expect(r).toHaveLength(1);
    expect(r[0].nome).toBe(`${pasta}.zip`);
    const caminhos = abrirZip(r[0].bytes).map((a) => a.caminho).sort();
    expect(caminhos).toEqual([
      `${pasta}/1.REQUERIMENTO SOP_PROJETO ENEL_SOB ${OS}.docx`, `${pasta}/${OS}_ART_CONTRATUAL.pdf`, `${pasta}/CAD GERAL.dwg`,
      `${pasta}/KML OS ${OS}.kml`, `${pasta}/SHAPEFILE/${OS}_REDE.shp`,
    ].sort());
  });

  it('ART solta vence a guardada e nada se repete', () => {
    const r = montarZipSop({ ...base, soltos: [{ nome: `${OS}_ART_CONTRATUAL.pdf`, bytes: enc.encode('art solta'), papel: 'art' }] });
    const arq = abrirZip(r[0].bytes);
    const arts = arq.filter((a) => a.caminho.endsWith('_ART_CONTRATUAL.pdf'));
    expect(arts).toHaveLength(1);
    expect(new TextDecoder().decode(arts[0].bytes)).toBe('art solta');
  });

  it('DWG de 16 MB: dois zips, PDF e editáveis, sem repetir nem perder', () => {
    const dwg = aleatorio(16 * 1048576);
    const soltos = [
      { nome: 'CAD GERAL.dwg', bytes: dwg, papel: 'cad-geral-dwg' as const },
      { nome: 'CAD GERAL.pdf', bytes: enc.encode('pdf'), papel: 'cad-geral-pdf' as const },
    ];
    const r = montarZipSop({ ...base, soltos });
    expect(r.map((z) => z.nome)).toEqual([`${pasta}_PDF.zip`, `${pasta}_EDITAVEIS.zip`]);
    const pdf = abrirZip(r[0].bytes), edit = abrirZip(r[1].bytes);
    expect(pdf.every((a) => a.caminho.endsWith('.pdf'))).toBe(true);
    expect(edit.some((a) => a.caminho.endsWith('.pdf'))).toBe(false);
    const todos = [...pdf, ...edit].map((a) => a.caminho);
    expect(new Set(todos).size).toBe(todos.length);
    expect(todos).toHaveLength(gerados.length + soltos.length);
    expect(edit.find((a) => a.caminho.endsWith('CAD GERAL.dwg'))!.bytes.length).toBe(dwg.length);
  }, 30000);

  it('nomes com acento voltam iguais', () => {
    const r = montarZipSop({ ...base, soltos: [{ nome: 'OCUPAÇÃO 1.dwg', bytes: enc.encode('x'), papel: 'ocupacao-dwg' }] });
    expect(abrirZip(r[0].bytes).map((a) => a.caminho)).toContain(`${pasta}/OCUPAÇÃO 1.dwg`);
  });
});

describe('conferirSop', () => {
  const todos: PapelSop[] = ['art', 'memorial-pdf', 'cad-geral-dwg', 'cad-geral-pdf', 'croqui-pdf', 'detalhamento-dwg', 'detalhamento-pdf', 'sinalizacao-pdf'];
  const croqui = { nome: 'CROQUI DE LOCALIZAÇÃO_OCUPAÇÃO LINEAR AÉREA.pdf', tamanho: 500 * 1024 };
  const codigos = (i: ReturnType<typeof conferirSop>): string[] => i.map((x) => x.codigo);

  it('tudo certo: nada', () => {
    expect(conferirSop(todos, ocup('travessia'), [croqui])).toEqual([]);
  });
  it('falta ART, memorial, CAD e croqui: vermelho; detalhamento só na travessia', () => {
    const r = conferirSop([], ocup('paralelismo'), []);
    expect(r.every((x) => x.nivel === 'vermelho')).toBe(true);
    expect(codigos(r)).toEqual(['SOP_FALTA_ART', 'SOP_FALTA_MEMORIAL', 'SOP_FALTA_CAD_GERAL_DWG', 'SOP_FALTA_CAD_GERAL_PDF', 'SOP_FALTA_CROQUI']);
    expect(codigos(conferirSop([], ocup('travessia'), []))).toContain('SOP_FALTA_DETALHAMENTO_DWG');
  });
  it('travessia sem sinalização = amarelo; paralelismo = nada', () => {
    const sem = todos.filter((p) => p !== 'sinalizacao-pdf');
    const t = conferirSop(sem, ocup('travessia'), [croqui]);
    expect(t.map((x) => [x.nivel, x.codigo])).toEqual([['amarelo', 'SOP_SEM_SINALIZACAO']]);
    expect(conferirSop(sem, ocup('paralelismo'), [croqui])).toEqual([]);
  });
  it('croqui de 1 KB = vermelho SOP_CROQUI_VAZIO', () => {
    const r = conferirSop(todos, ocup('paralelismo'), [{ ...croqui, tamanho: 1024 }]);
    expect(r.map((x) => [x.nivel, x.codigo])).toEqual([['vermelho', 'SOP_CROQUI_VAZIO']]);
  });
  it('ocupação DWG sem nenhum jpg = amarelo; com jpg qualquer = nada', () => {
    const p: PapelSop[] = [...todos, 'ocupacao-dwg'];
    expect(conferirSop(p, ocup('paralelismo'), [croqui]).map((x) => x.nivel)).toEqual(['amarelo']);
    expect(conferirSop(p, ocup('paralelismo'), [croqui, { nome: `${OS}_1.jpg`, tamanho: 10 }])).toEqual([]);
  });
  it('editáveis acima de 15 MB = vermelho', () => {
    expect(conferirSop(todos, ocup('paralelismo'), [croqui], LIMITE_ZIP).length).toBe(0);
    expect(codigos(conferirSop(todos, ocup('paralelismo'), [croqui], LIMITE_ZIP + 1))).toEqual(['SOP_EDITAVEIS_GRANDE']);
  });
});
