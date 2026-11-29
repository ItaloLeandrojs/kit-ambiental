// Prova da planta contra os 11 kits que os órgãos já aprovaram. Os números de OS, os nomes das áreas e os metros vêm
// do casos-privados/gabarito.json (fora do git); aqui não há dado real. A chave `planta` de cada kit traz a escala de
// cada folha do aprovado (lida do PDF) e o que a conferência do PDF aprovado deve dizer.
// Empresa, RT, logo e data são de exemplo (o caso do kit não os tem): o que se prova é número, folha e conferência.
//   1) o quadro da planta bate com o memorial aprovado (mesma folga do kits.test.ts) e nenhuma folha sai com NaN;
//   2) o pacote exportado no QGIS (sem foto) passa na conferência do PDF, sem vermelho;
//   3) a conferência sobre o PDF aprovado dá o esperado do gabarito.
// Só roda neste PC (o passo 2 precisa do QGIS 3.44.15). Com PROVA_PLANTA_FOTO=<pasta>, o passo 4 exporta com a foto
// da Esri (o QGIS busca; precisa de internet) os kits de PROVA_PLANTA_KITS (índices de 1 a 11, separados por vírgula).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { unzipSync } from 'fflate';
import { PRIVADOS } from './caminhos.ts';
import { alvoETolerancia, FAIXA_GLOBAL, montarCasoDoKit, type KitGabarito } from './caso-do-kit.ts';
import { lerAreasProtegidas, type BaseAreas } from '../../src/nucleo/areas.ts';
import { dadosVazios } from '../../src/nucleo/obra.ts';
import { montarPlanta, nomeNaPlanta, type EntradaPlanta, type Planta } from '../../src/nucleo/planta-textos.ts';
import { montarPacotePlanta } from '../../src/nucleo/planta-pacote.ts';
import { nomeDaImagem } from '../../src/nucleo/planta-dxf.ts';
import { conferirPlanta, lerPlanta } from '../../src/nucleo/conferir-planta.ts';
import { abrirZip } from '../../src/nucleo/zip.ts';
import { lerItensNoNode } from '../ajuda/pdf-simples.ts';
import { empresaExemplo, rtExemplo } from '../ajuda/planta-exemplo.ts';
import type { TipoRede } from '../../src/nucleo/tipos.ts';

const GABARITO = join(PRIVADOS, 'gabarito.json');
const KMZ = join(PRIVADOS, 'areas-protegidas.kmz');
const QGIS = 'C:\\Program Files\\QGIS 3.44.15\\bin\\python-qgis-ltr.bat';
const SCRIPT = resolve('scripts/exportar-planta.py');
const TIPOS: TipoRede[] = ['MT', 'BT', 'CONJ'];

interface PlantaGabarito {
  escalasAprovado: number[];
  aprovado: { vermelho: boolean; amarelo: string[] | null; vermelhoEsperado?: { codigo: string; planta: number; caso: number }[] };
  comparaApp: boolean;
  /** Hectares do conjunto das APPs do kit quando o memorial aprovado tem erro de digitação nesse número (o total do memorial confirma este). */
  haAppDoKit?: number;
}
type KitComPlanta = KitGabarito & { planta: PlantaGabarito };

const temGabarito = existsSync(GABARITO) && existsSync(KMZ);
const kits: KitComPlanta[] = temGabarito ? JSON.parse(readFileSync(GABARITO, 'utf-8')).kits : [];
const osDoKit = (k: KitGabarito): string => /(\d+)\.zip$/.exec(k.zip)![1];

// o modelo e a malha dos estados só são lidos com o gabarito presente
const MODELO = temGabarito ? readFileSync('src/planta/modelo.qgs', 'utf8') : '';
const ESTADOS = temGabarito ? (JSON.parse(readFileSync('public/base/estados.json', 'utf8')) as unknown) : null;
const RAIZ = join(realpathSync.native(tmpdir()), 'kit planta prova kits');

let base: BaseAreas;
const montados = new Map<string, { entrada: EntradaPlanta; planta: Planta; bytesZip: Uint8Array; confirmadas: string[] }>();
function montar(kit: KitGabarito) {
  const os = osDoKit(kit);
  const ja = montados.get(os);
  if (ja) return ja;
  const c = montarCasoDoKit(kit, base);
  expect(c.problemas, 'APP sem polígono').toEqual([]);
  const entrada: EntradaPlanta = {
    caso: c.caso, rede: c.rede, uc: null, arvores: [], limpeza: [], os, base, dados: dadosVazios(),
    empresa: empresaExemplo(), rt: rtExemplo(), assinar: false, logoEnel: null, data: new Date(2026, 10, 26),
  };
  const r = { entrada, planta: montarPlanta(entrada), bytesZip: c.bytes, confirmadas: c.confirmadas.map((x) => nomeNaPlanta(x.nome, entrada.os).toLowerCase()) };
  montados.set(os, r);
  return r;
}

const inteiro = (s: string): number => Number(/^\s*(\d[\d.]*)/.exec(s)![1].replace(/\./g, ''));
const hectaresDe = (s: string): number => Number(/\(\s*([\d.,]+)\s*ha\s*\)/.exec(s)![1].replace(',', '.'));
const tabela: Record<string, unknown> = {};
const lerEscalasDoQuadro = (p: Planta): number[] => p.folhas.map((f) => f.escala);

beforeAll(() => {
  if (!temGabarito) return;
  base = lerAreasProtegidas(new Uint8Array(readFileSync(KMZ)), 'areas-protegidas.kmz');
}, 120_000);
afterAll(() => {
  if (temGabarito && Object.keys(tabela).length) writeFileSync(join(PRIVADOS, 'tmp', 'prova-planta.json'), JSON.stringify(tabela, null, 1));
});

// ---------- 1) o quadro contra o memorial ----------

describe.skipIf(!temGabarito)('planta dos kits aprovados: números do quadro', () => {
  it('o gabarito tem os 11 kits com a chave planta', () => {
    expect(kits).toHaveLength(11);
    expect(kits.every((k) => k.planta && Array.isArray(k.planta.escalasAprovado))).toBe(true);
  });

  kits.forEach((kit, i) => {
    it(`kit ${i + 1}`, () => {
      const { planta: p, confirmadas } = montar(kit);

      // nenhuma folha com NaN, nenhum texto com NaN
      for (const f of p.folhas) {
        expect(Number.isFinite(f.escala) && f.escala > 0, `folha ${f.numero}: escala ${f.escala}`).toBe(true);
        expect(f.caixa.every(Number.isFinite), `folha ${f.numero}: caixa ${f.caixa.join(' ')}`).toBe(true);
        expect(Number.isFinite(f.grade) && f.grade > 0, `folha ${f.numero}: grade`).toBe(true);
      }
      for (const q of p.quadro) expect(`${q.texto} ${q.medida} ${q.ha}`, 'quadro').not.toMatch(/NaN|undefined|Infinity/);
      for (const e of p.etiquetas) {
        expect(e.ponto.every(Number.isFinite), `etiqueta ${e.id}: ponto`).toBe(true);
        expect(e.linhas.join(' '), `etiqueta ${e.id}`).not.toMatch(/NaN|undefined|Infinity/);
      }

      // as linhas da folha geral (as de detalhe repetem pedaços delas)
      const gerais = new Set(p.folhas.filter((f) => !f.detalhe).map((f) => f.numero));
      const linhas = p.quadro.filter((l) => gerais.has(l.folha) && l.area !== null);
      const calculo: Record<string, unknown> = {};

      const soma = (lista: typeof linhas) => {
        const metros: Record<TipoRede, number> = { MT: 0, BT: 0, CONJ: 0 };
        let ha = 0;
        for (const l of lista) {
          if (l.tipo) metros[l.tipo] += inteiro(l.medida);
          ha += hectaresDe(l.ha);
        }
        return { metros, ha };
      };
      // alvo e folga de um grupo de intervenções do gabarito (mesma conta do memorial-gerado.test.ts)
      const alvo = (lista: KitGabarito['intervencoes']) => {
        const metros: Record<TipoRede, number> = { MT: 0, BT: 0, CONJ: 0 };
        const tol: Record<TipoRede, number> = { MT: 0, BT: 0, CONJ: 0 };
        let ha = 0;
        let haTol = 0;
        for (const e of lista) {
          for (const t of TIPOS) {
            const x = alvoETolerancia(e, t);
            metros[t] += x.alvo;
            tol[t] += x.tol;
            ha += (x.alvo * FAIXA_GLOBAL[t]) / 10000;
            haTol += (x.tol * FAIXA_GLOBAL[t]) / 10000;
          }
          if (!e.metrosKml) ha += e.haMemorial - TIPOS.reduce((s, t) => s + ((e.metrosMemorial[t] ?? 0) * FAIXA_GLOBAL[t]) / 10000, 0);
        }
        return { metros, tol, ha, haTol: Math.max(haTol, 1e-6) };
      };
      const conferir = (nome: string, lista: typeof linhas, esperado: KitGabarito['intervencoes'], haCorrigido?: number) => {
        const c = soma(lista);
        const a = alvo(esperado);
        if (haCorrigido !== undefined) a.ha = haCorrigido;
        calculo[nome] = { quadro: c, memorial: { metros: a.metros, ha: a.ha }, folga: { metros: a.tol, ha: a.haTol } };
        expect(lista.length, `${nome}: linhas no quadro`).toBeGreaterThan(0);
        for (const t of TIPOS) {
          expect.soft(Math.abs(c.metros[t] - a.metros[t]), `${nome}, ${t}: quadro ${c.metros[t]} m, memorial ${a.metros[t]} m ±${a.tol[t].toFixed(1)}`).toBeLessThanOrEqual(a.tol[t]);
        }
        expect.soft(Math.abs(c.ha - a.ha), `${nome}, hectares: quadro ${c.ha.toFixed(4)}, memorial ${a.ha.toFixed(4)} ±${a.haTol.toFixed(4)}`).toBeLessThanOrEqual(a.haTol + 1e-9);
      };

      // áreas do KMZ: uma a uma pelo nome
      for (const esperado of kit.intervencoes) {
        if (esperado.nomeNoKmz === null) continue;
        conferir(esperado.nomeNoKmz, linhas.filter((l) => l.area === esperado.nomeNoKmz), [esperado]);
      }
      // APPs desenhadas no kit: o memorial as conta trecho a trecho, e o quadro por nome de APP; compara o conjunto.
      // (kit onde o memorial e o KML dividem a rede de outro jeito não entra: `comparaApp` falso, como no kits.test.ts)
      const apps = kit.intervencoes.filter((x) => x.nomeNoKmz === null);
      if (apps.length && kit.planta.comparaApp) conferir('APPs do kit', linhas.filter((l) => confirmadas.includes(l.area!.toLowerCase())), apps, kit.planta.haAppDoKit);

      tabela[osDoKit(kit)] = { escalaNossa: lerEscalasDoQuadro(p), escalaAprovado: kit.planta.escalasAprovado, folhas: p.folhas.length, ...calculo };
    }, 120_000);
  });
});

// ---------- 3) a conferência sobre o PDF aprovado ----------

async function lerAprovado(bytesZip: Uint8Array) {
  const pdfs = abrirZip(bytesZip).filter((a) => /planta/i.test(a.caminho) && /\.pdf$/i.test(a.caminho)).sort((a, b) => a.caminho.localeCompare(b.caminho));
  const paginas = [];
  for (const a of pdfs) paginas.push(...(await lerItensNoNode(a.bytes)));
  return { pdfs: pdfs.length, lida: lerPlanta(paginas) };
}

describe.skipIf(!temGabarito)('planta dos kits aprovados: conferência do PDF aprovado', () => {
  kits.forEach((kit, i) => {
    it(`kit ${i + 1}`, async () => {
      const { planta, bytesZip } = montar(kit);
      const { pdfs, lida } = await lerAprovado(bytesZip);
      expect(pdfs, 'PDF da planta no zip').toBeGreaterThan(0);
      const itens = conferirPlanta(lida, { os: osDoKit(kit), planta });
      const texto = itens.filter((x) => x.nivel !== 'verde').map((x) => `${x.nivel} ${x.codigo}: ${x.porque}`).join(' | ');
      const vermelhos = itens.filter((x) => x.nivel === 'vermelho');
      const amarelos = itens.filter((x) => x.nivel === 'amarelo').map((x) => x.codigo);
      expect.soft(vermelhos.length > 0, texto).toBe(kit.planta.aprovado.vermelho);
      // erro conhecido do aprovado: exatamente esse vermelho (código e os dois números), nenhum outro
      const conhecidos = kit.planta.aprovado.vermelhoEsperado;
      if (conhecidos) {
        expect.soft(vermelhos.map((x) => x.codigo), texto).toEqual(conhecidos.map((x) => x.codigo));
        for (const c of conhecidos) {
          const porque = vermelhos.map((x) => x.porque).join(' ');
          expect.soft(porque, 'números do vermelho conhecido').toContain(`${c.planta} m`);
          expect.soft(porque, 'números do vermelho conhecido').toContain(`${c.caso} m`);
        }
      }
      if (kit.planta.aprovado.amarelo) expect.soft(amarelos, texto).toEqual(kit.planta.aprovado.amarelo);
      tabela[`${osDoKit(kit)}-aprovado`] = { legivel: lida.legivel, escalasLidas: lida.folhas.map((f) => f.escala), itens: itens.filter((x) => x.nivel !== 'verde').map((x) => `${x.nivel} ${x.codigo}`) };
    }, 120_000);
  });
});

// ---------- 2) o pacote exportado no QGIS, sem foto ----------

// o .bat do QGIS repassa os argumentos com %*: pelo cmd /s /c, com aspas, o caminho com espaço e acento chega inteiro
function exportar(pasta: string, semFoto: boolean): { codigo: number | null; saida: string } {
  const linha = `""${QGIS}" "${SCRIPT}" "${pasta}"${semFoto ? ' --sem-foto' : ''}"`;
  const r = spawnSync('cmd.exe', ['/d', '/s', '/c', linha], { windowsVerbatimArguments: true, encoding: 'utf8', timeout: 540_000, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  return { codigo: r.status, saida: `${r.stdout}\n${r.stderr}` };
}

function gravarPacote(raiz: string, kit: KitGabarito) {
  const { entrada } = montar(kit);
  const r = montarPacotePlanta(entrada, MODELO, ESTADOS, true);
  const destino = join(raiz, osDoKit(kit));
  rmSync(destino, { recursive: true, force: true });
  for (const [caminho, bytes] of Object.entries(unzipSync(r.bytes))) {
    const f = join(destino, caminho);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, bytes);
  }
  return { r, pasta: join(destino, `${osDoKit(kit)} PLANTA`) };
}

async function exportarEConferir(raiz: string, kit: KitGabarito, semFoto: boolean) {
  const os = osDoKit(kit);
  const { r, pasta } = gravarPacote(raiz, kit);
  const { codigo, saida } = exportar(pasta, semFoto);
  writeFileSync(join(pasta, 'exportacao.log'), saida);
  expect(saida, saida).not.toContain('INVÁLIDA');
  expect(codigo, saida).toBe(0);
  expect(saida).toMatch(/pdf: .* \(ok\)/);
  expect(saida).toContain('imagens: ok');
  for (const f of r.planta.folhas) expect(existsSync(join(pasta, nomeDaImagem(os, f.numero))), `imagem da folha ${f.numero}`).toBe(true);
  const arquivoPdf = join(pasta, `${os} PLANTA GEORREFERENCIADA.pdf`);
  const lida = lerPlanta(await lerItensNoNode(readFileSync(arquivoPdf)));
  const itens = conferirPlanta(lida, { os, planta: r.planta });
  return { r, pasta, lida, itens, arquivoPdf };
}

describe.skipIf(!temGabarito || !existsSync(QGIS))('planta dos kits aprovados: exportada no QGIS (sem foto)', () => {
  kits.forEach((kit, i) => {
    it(`kit ${i + 1}`, async () => {
      const { r, lida, itens } = await exportarEConferir(RAIZ, kit, true);
      expect(lida.legivel).toBe(true);
      expect(lida.folhas).toHaveLength(r.planta.folhas.length);
      const texto = itens.filter((x) => x.nivel !== 'verde').map((x) => `${x.nivel} ${x.codigo}: ${x.porque}`).join(' | ');
      expect(itens.filter((x) => x.nivel === 'vermelho'), texto).toEqual([]);
      tabela[`${osDoKit(kit)}-qgis`] = { folhas: r.planta.folhas.length, itens: itens.map((x) => `${x.nivel} ${x.codigo}`) };
    }, 600_000);
  });
});

// ---------- 4) com a foto, para olhar ao lado do aprovado (só quando pedido) ----------

const SAIDA_FOTO = process.env.PROVA_PLANTA_FOTO;
describe.skipIf(!temGabarito || !existsSync(QGIS) || !SAIDA_FOTO)('planta dos kits aprovados: exportada com a foto', () => {
  const quais = (process.env.PROVA_PLANTA_KITS ?? '').split(',').map((x) => Number(x.trim())).filter((n) => n >= 1 && n <= 11);
  for (const n of quais) {
    it(`kit ${n}`, async () => {
      const kit = kits[n - 1];
      const destino = join(SAIDA_FOTO!, `kit-${n}`);
      mkdirSync(destino, { recursive: true });
      const { pasta, itens, arquivoPdf } = await exportarEConferir(join(RAIZ, 'foto'), kit, false);
      expect(itens.filter((x) => x.nivel === 'vermelho')).toEqual([]);
      copyFileSync(arquivoPdf, join(destino, 'nossa.pdf'));
      for (const f of readdirSync(pasta).filter((x) => x.endsWith('.png') && x.includes('FOLHA'))) copyFileSync(join(pasta, f), join(destino, f));
      const aprovados = abrirZip(montar(kit).bytesZip).filter((a) => /planta/i.test(a.caminho) && /\.pdf$/i.test(a.caminho)).sort((a, b) => a.caminho.localeCompare(b.caminho));
      aprovados.forEach((a, k) => writeFileSync(join(destino, `aprovado-${k + 1}.pdf`), a.bytes));
    }, 600_000);
  }
});
