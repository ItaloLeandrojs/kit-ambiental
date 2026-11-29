// Prova com uma obra real: o preenchimento guardado sozinho volta igual numa "página nova".
// Qual obra, e o que conferir nela, vem de casos-privados/preenchimento-real.json (fora do git):
// { "os": "...", "dxf": "dxf/<arquivo>.dxf", "vaosNovos": ["v1", "v2"], "metrosMT": 100 }.
// Pula se o JSON, o DXF ou o KMZ não estiverem lá.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { PRIVADOS } from './caminhos.ts';
import { criarEstado } from '../../src/tela/estado.ts';
import { criarEstadoKit } from '../../src/tela/estado-kit.ts';
import { ligarGuardarSozinho } from '../../src/tela/guardar-sozinho.ts';
import { lerAreasProtegidas, type BaseAreas } from '../../src/nucleo/areas.ts';
import { metrosDaRede } from '../../src/nucleo/obra.ts';
import type { ArmazemPreenchimento } from '../../src/tela/preenchimento.ts';
import { lerItensNoNode, lerPdfNoNode } from '../ajuda/pdf-simples.ts';

const KMZ = join(PRIVADOS, 'areas-protegidas.kmz');
const CONFIG = join(PRIVADOS, 'preenchimento-real.json');
interface Config { os: string; dxf: string; vaosNovos: string[]; metrosMT: number }
const config: Config | null = existsSync(CONFIG) ? (JSON.parse(readFileSync(CONFIG, 'utf8')) as Config) : null;
const DXF = config ? join(PRIVADOS, config.dxf) : '';
const OS = config?.os ?? '';
const NOME_DXF = config ? basename(config.dxf) : '';
const PDF_DA_OS = `OS ${OS}.pdf`;
const ESPERA_MS = 30;

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function ate(cond: () => boolean, ms = 60000): Promise<void> {
  const fim = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > fim) throw new Error('esperei demais');
    await dormir(20);
  }
}

describe.skipIf(!config || !existsSync(KMZ) || !existsSync(DXF))('preenchimento guardado: obra real', { timeout: 600_000 }, () => {

  it('recarregar a página repõe dados, marcas, soltos e os metros da rede', async () => {
    const baseAreas: BaseAreas = lerAreasProtegidas(new Uint8Array(readFileSync(KMZ)), 'Areas_Rev37.kmz');
    const dxf = new Uint8Array(readFileSync(DXF));
    // o mesmo armazém nas duas "páginas", como o IndexedDB do navegador
    const dados = new Map<string, unknown>();
    const armazem: ArmazemPreenchimento = {
      guardar: async (k, v) => { dados.set(k, structuredClone(v)); },
      ler: async (k) => structuredClone(dados.get(k)),
      apagar: async (k) => { dados.delete(k); },
    };
    const pagina = () => {
      const base = criarEstado({ lerAreas: async () => baseAreas });
      const kit = criarEstadoKit(base, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode });
      const g = ligarGuardarSozinho(base, kit, armazem, ESPERA_MS);
      return { base, kit, g };
    };

    // ---- primeira página ----
    const a = pagina();
    await a.g.iniciar();
    expect(a.g.ler().lista).toEqual([]);
    await a.base.carregarKmz(new Uint8Array([1]), 'Areas_Rev37.kmz');
    await a.base.carregarProjeto(dxf, NOME_DXF, OS);
    expect(a.base.ler().rede).not.toBeNull();

    // os vãos do JSON passam a novos: é o que dá os metros de MT do JSON
    for (const id of config!.vaosNovos) a.base.marcarVao(id, { situacao: 'novo' });
    const antes = metrosDaRede(a.base.ler().rede!);
    expect(Math.round(antes.MT)).toBe(config!.metrosMT);

    a.kit.mudarDados((d) => { d.interessado.nome = 'Interessado de Teste'; d.obra.zona = 'RURAL'; });
    const grande = new Uint8Array(32 * 1024 * 1024).fill(7);
    a.kit.soltarArquivos([
      { nome: PDF_DA_OS, bytes: grande },
      { nome: 'solto-um.txt', bytes: new Uint8Array([1, 2, 3]) },
      { nome: 'solto-dois.txt', bytes: new Uint8Array([4, 5, 6, 7]) },
    ]);

    // espera o guardar sozinho (a lista só aparece depois de gravar)
    await ate(() => a.g.ler().lista.length === 1 && a.g.ler().continuando?.os === OS);
    await dormir(ESPERA_MS * 4);
    await ate(() => a.g.ler().lista.length === 1);
    const marcasA = a.base.ler().rede!.vaos.map((v) => [v.id, v.tipo, v.situacao]);
    const soltosA = a.kit.ler().soltos.map((s) => [s.nome, s.bytes.length, s.papel]);
    const dadosA = a.kit.ler().dados;
    expect(a.g.ler().falhaGuardar).toBe(false);

    // ---- segunda página: nada na memória, só o armazém ----
    const b = pagina();
    await b.base.carregarKmz(new Uint8Array([1]), 'Areas_Rev37.kmz');
    await b.g.iniciar();
    await ate(() => b.g.ler().continuando?.os === OS);

    expect(b.g.ler().naoRepos).toBeNull();
    expect(b.kit.ler().dados).toEqual(dadosA);
    expect(b.kit.ler().dados.interessado.nome).toBe('Interessado de Teste');
    expect(b.base.ler().rede!.vaos.map((v) => [v.id, v.tipo, v.situacao])).toEqual(marcasA);
    expect(b.kit.ler().soltos.map((s) => [s.nome, s.bytes.length, s.papel])).toEqual(soltosA);
    expect(b.kit.ler().soltos.find((s) => s.nome === PDF_DA_OS)!.bytes.length).toBe(32 * 1024 * 1024);
    const depois = metrosDaRede(b.base.ler().rede!);
    expect(Math.round(depois.MT)).toBe(config!.metrosMT);
    expect(depois).toEqual(antes);
  });
});
