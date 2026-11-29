import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { criarEstado, type Estado } from '../src/tela/estado.ts';
import { criarEstadoKit, type EstadoKit } from '../src/tela/estado-kit.ts';
import { ligarGuardarSozinho } from '../src/tela/guardar-sozinho.ts';
import { lerPreenchimento, listaPreenchimentos, type ArmazemPreenchimento } from '../src/tela/preenchimento.ts';
import type { AreaProtegida, BaseAreas } from '../src/nucleo/areas.ts';
import type { Pt } from '../src/nucleo/tipos.ts';
import { lerItensNoNode, lerPdfNoNode } from './ajuda/pdf-simples.ts';

// tudo inventado, no jeito de tests/estado-kit.test.ts
const retangulo = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
const area = (id: number, nome: string, pasta: string[], x0: number, y0: number, x1: number, y1: number): AreaProtegida => ({
  id, nome, pasta, atributos: {}, poligonos: [[retangulo(x0, y0, x1, y1)]], linhas: [], caixa: [x0, y0, x1, y1],
});
const BASE: BaseAreas = {
  revisao: '1', data: '01/01/2024',
  areas: [area(1, 'UC Inventada', ['Unidade de Conservação Estadual', 'Uso Sustentável'], 500000, 9500000, 500200, 9500100)],
  municipios: [area(2, 'Cidade Teste', ['Municípios_CE'], 495000, 9495000, 505000, 9505000)],
};
const lerBase = async () => BASE;
const bytesDe = (t: string) => new TextEncoder().encode(t);
type Par = [number, string | number];
const texto = (pares: Par[]) => pares.map(([c, v]) => `${String(c).padStart(3)}\n${v}`).join('\n') + '\n';
const dxf = (e: Par[]) =>
  bytesDe(texto([[0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, 'AC1027'], [0, 'ENDSEC'], [0, 'SECTION'], [2, 'ENTITIES'], ...e, [0, 'ENDSEC'], [0, 'EOF']]));
const lado = (a: Pt, b: Pt): Par[] => [[0, 'LINE'], [8, 'LINHAMT'], [10, a[0]], [20, a[1]], [11, b[0]], [21, b[1]]];
const etiqueta = (p: Pt): Par[] => [[0, 'TEXT'], [8, 'ETIQ'], [10, p[0]], [20, p[1] + 2], [1, '(1)2AN00438']];
const DXF_OBRA = dxf([
  ...lado([500010, 9500050], [500050, 9500050]), ...etiqueta([500030, 9500050]),
  ...lado([500050, 9500050], [500110, 9500050]), ...etiqueta([500080, 9500050]),
]);
const OS = '0000000001';
const OS2 = '0000000002';
const setTimeoutReal = globalThis.setTimeout; // o de verdade, guardado antes do relógio falso
const esperaReal = (f: () => void, ms: number) => setTimeoutReal(f, ms);
const deps = { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode };

type Memoria = ArmazemPreenchimento & { dados: Map<string, unknown>; guardar: ReturnType<typeof vi.fn> };
function memoria(): Memoria {
  const dados = new Map<string, unknown>();
  return {
    dados,
    guardar: vi.fn(async (k: string, v: unknown) => { dados.set(k, v); }),
    ler: async (k) => dados.get(k),
    apagar: async (k) => { dados.delete(k); },
  };
}
const gravacoes = (m: Memoria, chave: string) => m.guardar.mock.calls.filter((c) => c[0] === chave).length;

// o estado usa setTimeout(0) para respirar: com relógio falso uma promessa só termina se o tempo andar
async function esperar<T>(p: Promise<T>): Promise<T> {
  let fim = false;
  const v = p.finally(() => { fim = true; });
  v.catch(() => { /* quem espera trata */ });
  for (let i = 0; i < 3000 && !fim; i++) {
    await vi.advanceTimersByTimeAsync(1);
    await new Promise<void>((r) => esperaReal(r, 1));
  }
  return v;
}

// avança o relógio falso e dá tempo ao que é de verdade (o hash do projeto usa o crypto, que não depende do relógio)
async function passar(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  for (let i = 0; i < 6; i++) {
    await new Promise<void>((r) => esperaReal(r, 15));
    await vi.advanceTimersByTimeAsync(0);
  }
}

async function sessao(opcoes: { kmz?: boolean; projeto?: boolean; os?: string } = {}): Promise<{ base: Estado; kit: EstadoKit }> {
  const { kmz = true, projeto = true, os = OS } = opcoes;
  const base = criarEstado({ lerAreas: lerBase });
  if (kmz) await esperar(base.carregarKmz(bytesDe('x'), 'Areas_Rev1.kmz'));
  if (kmz && projeto) await esperar(base.carregarProjeto(DXF_OBRA, 'obra.dxf', os));
  return { base, kit: criarEstadoKit(base, deps) };
}
const nome = (kit: EstadoKit, n: string) => kit.mudarDados((d) => { d.interessado.nome = n; });

describe('guardar sozinho', { timeout: 30000 }, () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('grava 1 s depois da última mudança, uma vez só', async () => {
    const m = memoria();
    const { kit, base } = await sessao();
    const g = ligarGuardarSozinho(base, kit, m);
    for (let i = 0; i < 5; i++) {
      nome(kit, `Fulano ${i}`);
      kit.soltarArquivos([{ nome: 'grande.pdf', bytes: new Uint8Array(30 * 1024 * 1024) }]);
      await passar(100);
    }
    expect(gravacoes(m, `preenchimento:${OS}`)).toBe(0);
    await passar(1000);
    expect(gravacoes(m, `preenchimento:${OS}`)).toBe(1);
    const p = (await lerPreenchimento(m, OS))!;
    expect(p.caso.dados.interessado.nome).toBe('Fulano 4');
    expect(g.ler().lista.map((i) => i.os)).toEqual([OS]);
    expect(g.ler().continuando?.os).toBe(OS);
    expect(g.ler().falhaGuardar).toBe(false);
  });

  it('sem projeto não grava', async () => {
    const m = memoria();
    const { kit, base } = await sessao({ projeto: false });
    ligarGuardarSozinho(base, kit, m);
    nome(kit, 'Fulano');
    await passar(3000);
    expect(m.guardar).not.toHaveBeenCalled();
  });

  it('não grava durante o repor', async () => {
    const m = memoria();
    const a = await sessao();
    ligarGuardarSozinho(a.base, a.kit, m);
    nome(a.kit, 'Fulano');
    await passar(1000);
    const antes = structuredClone(m.dados.get(`preenchimento:${OS}`));
    const listaAntes = structuredClone(m.dados.get('preenchimentos'));
    m.guardar.mockClear();

    const b = await sessao({ projeto: false });
    const g2 = ligarGuardarSozinho(b.base, b.kit, m);
    await esperar(g2.iniciar());
    await passar(5000);
    expect(g2.ler().continuando?.os).toBe(OS);
    expect(m.guardar).not.toHaveBeenCalled();
    expect(m.dados.get(`preenchimento:${OS}`)).toEqual(antes);
    expect(m.dados.get('preenchimentos')).toEqual(listaAntes);
  });

  it('recarga: uma instância nova repõe a mais nova', async () => {
    const m = memoria();
    const a = await sessao();
    ligarGuardarSozinho(a.base, a.kit, m);
    nome(a.kit, 'Fulano');
    await passar(1000);

    const b = await sessao({ projeto: false });
    const g = ligarGuardarSozinho(b.base, b.kit, m);
    await esperar(g.iniciar());
    expect(g.ler().continuando?.os).toBe(OS);
    expect(g.ler().naoRepos).toBeNull();
    expect(b.kit.ler().dados.interessado.nome).toBe('Fulano');
    expect(b.base.ler().projeto?.os).toBe(OS);
  });

  it('sem KMZ fica esperando e repõe quando o KMZ chega', async () => {
    const m = memoria();
    const a = await sessao();
    ligarGuardarSozinho(a.base, a.kit, m);
    nome(a.kit, 'Fulano');
    await passar(1000);

    const b = await sessao({ kmz: false });
    const g = ligarGuardarSozinho(b.base, b.kit, m);
    await esperar(g.iniciar());
    expect(g.ler().esperandoKmz).toBe(OS);
    expect(g.ler().continuando).toBeNull();
    await esperar(b.base.carregarKmz(bytesDe('x'), 'Areas_Rev1.kmz'));
    for (let i = 0; i < 50 && g.ler().continuando === null; i++) await passar(10);
    expect(g.ler().esperandoKmz).toBeNull();
    expect(g.ler().continuando?.os).toBe(OS);
    expect(b.kit.ler().dados.interessado.nome).toBe('Fulano');
  });

  it('projeto de outra OS no passo 2 grava separado', async () => {
    const m = memoria();
    const a = await sessao();
    const g = ligarGuardarSozinho(a.base, a.kit, m);
    nome(a.kit, 'Primeira');
    await passar(1000);
    const primeira = structuredClone(m.dados.get(`preenchimento:${OS}`));

    await esperar(a.base.carregarProjeto(DXF_OBRA, 'obra2.dxf', OS2));
    nome(a.kit, 'Segunda');
    await passar(1000);
    expect(g.ler().lista.map((i) => i.os).sort()).toEqual([OS, OS2]);
    expect(m.dados.get(`preenchimento:${OS}`)).toEqual(primeira);
    expect((await lerPreenchimento(m, OS2))!.caso.dados.interessado.nome).toBe('Segunda');
  });

  it('projeto de outra OS no passo 2 começa do zero: grava sem mexer e a B vem vazia', async () => {
    const m = memoria();
    const a = await sessao();
    const g = ligarGuardarSozinho(a.base, a.kit, m);
    nome(a.kit, 'Primeira');
    a.kit.mudarDados((d) => { d.interessado.cep = '60000-000'; });
    a.kit.soltarArquivos([{ nome: `${OS} ART.pdf`, bytes: new Uint8Array([1, 2, 3]) }]);
    await passar(1000);
    const primeira = structuredClone(m.dados.get(`preenchimento:${OS}`));

    await esperar(a.base.carregarProjeto(DXF_OBRA, 'obra2.dxf', OS2));
    await passar(1000);
    const b = (await lerPreenchimento(m, OS2))!;
    expect(b.caso.dados.interessado.nome).toBe('');
    expect(b.caso.dados.interessado.cep).toBe('');
    expect(b.soltos).toEqual([]);
    expect(m.dados.get(`preenchimento:${OS}`)).toEqual(primeira);
    expect(g.ler().comecouDoZero).toEqual({ anterior: OS, nova: OS2 });
    // Começar outra OS tira o aviso
    g.comecarOutra();
    expect(g.ler().comecouDoZero).toBeNull();
  });

  it('projeto da mesma OS aberto de novo no passo 2 mantém o preenchimento', async () => {
    const m = memoria();
    const a = await sessao();
    const g = ligarGuardarSozinho(a.base, a.kit, m);
    nome(a.kit, 'Primeira');
    await passar(1000);
    await esperar(a.base.carregarProjeto(DXF_OBRA, 'obra-revisada.dxf', OS));
    await passar(1000);
    expect(a.kit.ler().dados.interessado.nome).toBe('Primeira');
    expect(g.ler().comecouDoZero).toBeNull();
  });

  it('armazém que falha liga falhaGuardar e a página segue', async () => {
    const m = memoria();
    const { kit, base } = await sessao();
    const g = ligarGuardarSozinho(base, kit, m);
    m.guardar.mockRejectedValueOnce(new Error('cheio'));
    nome(kit, 'Fulano');
    await passar(1000);
    expect(g.ler().falhaGuardar).toBe(true);
    nome(kit, 'Fulano 2');
    await passar(1000);
    expect(g.ler().falhaGuardar).toBe(false);
  });

  it('guardado estragado: naoRepos e o guardado fica', async () => {
    const m = memoria();
    m.dados.set('preenchimentos', [{ os: OS, guardadoEm: 5 }]);
    m.dados.set(`preenchimento:${OS}`, { lixo: true });
    const { kit, base } = await sessao({ projeto: false });
    const g = ligarGuardarSozinho(base, kit, m);
    await esperar(g.iniciar());
    expect(g.ler().naoRepos?.os).toBe(OS);
    expect(g.ler().naoRepos?.motivo.length).toBeGreaterThan(0);
    expect(g.ler().continuando).toBeNull();
    expect(m.dados.has(`preenchimento:${OS}`)).toBe(true);
    expect((await listaPreenchimentos(m)).map((i) => i.os)).toEqual([OS]);
  });

  it('comecarOutra limpa a tela e mantém a lista; apagar tira da lista', async () => {
    const m = memoria();
    const { kit, base } = await sessao();
    const g = ligarGuardarSozinho(base, kit, m);
    nome(kit, 'Fulano');
    await passar(1000);
    g.comecarOutra();
    expect(base.ler().projeto).toBeNull();
    expect(g.ler().continuando).toBeNull();
    expect(g.ler().lista.map((i) => i.os)).toEqual([OS]);
    await passar(3000);
    expect(m.dados.has(`preenchimento:${OS}`)).toBe(true);
    await g.apagar(OS);
    expect(g.ler().lista).toEqual([]);
    expect(m.dados.has(`preenchimento:${OS}`)).toBe(false);
  });

  it('trocar grava a atual antes de repor a outra', async () => {
    const m = memoria();
    const a = await sessao({ os: OS2 });
    ligarGuardarSozinho(a.base, a.kit, m);
    nome(a.kit, 'Outra');
    await passar(1000);

    const b = await sessao({ projeto: false });
    const g = ligarGuardarSozinho(b.base, b.kit, m);
    await esperar(g.iniciar());
    expect(g.ler().continuando?.os).toBe(OS2);
    await esperar(b.base.carregarProjeto(DXF_OBRA, 'obra.dxf', OS));
    nome(b.kit, 'Atual');
    await esperar(g.trocar(OS2));
    expect((await lerPreenchimento(m, OS))!.caso.dados.interessado.nome).toBe('Atual');
    expect(b.base.ler().projeto?.os).toBe(OS2);
    expect(b.kit.ler().dados.interessado.nome).toBe('Outra');
    expect(g.ler().continuando?.os).toBe(OS2);
  });

  it('nunca duas gravações ao mesmo tempo', async () => {
    const m = memoria();
    let emVoo = 0; let maximo = 0;
    const original = m.guardar.getMockImplementation() as (k: string, v: unknown) => Promise<void>;
    m.guardar.mockImplementation(async (k: string, v: unknown) => {
      emVoo++; maximo = Math.max(maximo, emVoo);
      await new Promise((r) => setTimeout(r, 400));
      await original(k, v);
      emVoo--;
    });
    const { kit, base } = await sessao();
    ligarGuardarSozinho(base, kit, m);
    nome(kit, 'A');
    await passar(1000);
    nome(kit, 'B'); // chega com a gravação em andamento
    await passar(1100);
    await passar(5000);
    expect(maximo).toBe(1);
    expect((await lerPreenchimento(m, OS))!.caso.dados.interessado.nome).toBe('B');
  });

  it('mudança no meio de um repor demorado não é gravada', async () => {
    const m = memoria();
    const a = await sessao();
    ligarGuardarSozinho(a.base, a.kit, m);
    nome(a.kit, 'Fulano');
    await passar(1000);
    m.guardar.mockClear();

    const b = await sessao({ projeto: false });
    const lento: EstadoKit = {
      ...b.kit,
      repor: async (p) => {
        await b.kit.repor(p);
        nome(b.kit, 'mexeu no meio');
        await new Promise<void>((r) => setTimeout(r, 3000)); // o repor ainda não terminou
      },
    };
    const g = ligarGuardarSozinho(b.base, lento, m);
    let acabou = false;
    const fim = g.iniciar().then(() => { acabou = true; });
    await passar(2500);
    expect(acabou).toBe(false); // o repor ainda corre
    expect(m.guardar).not.toHaveBeenCalled();
    for (let i = 0; i < 20 && !acabou; i++) await passar(500);
    await fim;
    await passar(3000);
    expect(m.guardar).not.toHaveBeenCalled();
    expect(g.ler().continuando?.os).toBe(OS);
  });
  it('trocar não repõe a outra OS se a atual não foi guardada', async () => {
    const m = memoria();
    const a = await sessao({ os: OS2 });
    ligarGuardarSozinho(a.base, a.kit, m);
    nome(a.kit, 'Outra');
    await passar(1000);

    const b = await sessao();
    const g = ligarGuardarSozinho(b.base, b.kit, m);
    nome(b.kit, 'Atual');
    m.guardar.mockRejectedValueOnce(new Error('cheio'));
    await expect(g.trocar(OS2)).rejects.toThrow(/continua na tela/);
    expect(g.ler().falhaGuardar).toBe(true);
    expect(b.base.ler().projeto?.os).toBe(OS);
    expect(b.kit.ler().dados.interessado.nome).toBe('Atual');
  });

  it('apagar entra na mesma fila das gravações', async () => {
    const m = memoria();
    const a = await sessao();
    ligarGuardarSozinho(a.base, a.kit, m);
    nome(a.kit, 'Primeira');
    await passar(1000);

    const b = await sessao({ os: OS2 });
    const g = ligarGuardarSozinho(b.base, b.kit, m);
    await esperar(g.iniciar());
    await esperar(b.base.carregarProjeto(DXF_OBRA, 'obra2.dxf', OS2));
    const original = m.guardar.getMockImplementation() as (k: string, v: unknown) => Promise<void>;
    m.guardar.mockImplementation(async (k: string, v: unknown) => {
      await new Promise((r) => setTimeout(r, 400));
      await original(k, v);
    });
    nome(b.kit, 'Segunda');
    await passar(1100); // a gravação de OS2 está em voo
    const apagou = g.apagar(OS);
    await passar(5000);
    await apagou;
    expect((await listaPreenchimentos(m)).map((i) => i.os)).toEqual([OS2]);
    expect(m.dados.has(`preenchimento:${OS}`)).toBe(false);
    expect(g.ler().lista.map((i) => i.os)).toEqual([OS2]);
  });

  it('falha da fotografia liga falhaGuardar', async () => {
    const m = memoria();
    const { kit, base } = await sessao();
    const g = ligarGuardarSozinho(base, { ...kit, fotografia: async () => { throw new Error('sem memória'); } }, m);
    nome(kit, 'Fulano');
    await passar(1000);
    expect(g.ler().falhaGuardar).toBe(true);
    expect(m.guardar).not.toHaveBeenCalled();
  });

  it('KMZ que chega com projeto já aberto não repõe por cima', async () => {
    const m = memoria();
    const a = await sessao();
    ligarGuardarSozinho(a.base, a.kit, m);
    nome(a.kit, 'Guardado');
    await passar(1000);

    const b = await sessao({ kmz: false });
    const comProjeto = { ...b.base, ler: () => ({ ...b.base.ler(), projeto: { os: OS2, nome: 'x.dxf' } }) } as unknown as Estado;
    const repor = vi.fn(b.kit.repor);
    const g = ligarGuardarSozinho(comProjeto, { ...b.kit, repor }, m);
    await esperar(g.iniciar());
    expect(g.ler().esperandoKmz).toBe(OS);
    await esperar(b.base.carregarKmz(bytesDe('x'), 'Areas_Rev1.kmz'));
    await passar(500);
    expect(g.ler().esperandoKmz).toBeNull();
    expect(repor).not.toHaveBeenCalled();
    expect(g.ler().continuando).toBeNull();
  });

  it('iniciar com um projeto já aberto não repõe por cima', async () => {
    const m = memoria();
    const a = await sessao({ os: OS2 });
    ligarGuardarSozinho(a.base, a.kit, m);
    nome(a.kit, 'Guardado');
    await passar(1000);

    const b = await sessao(); // o usuário já abriu o projeto dele
    nome(b.kit, 'Dele');
    const repor = vi.fn(b.kit.repor);
    const g = ligarGuardarSozinho(b.base, { ...b.kit, repor }, m);
    await esperar(g.iniciar());
    expect(repor).not.toHaveBeenCalled();
    expect(b.base.ler().projeto?.os).toBe(OS);
    expect(b.kit.ler().dados.interessado.nome).toBe('Dele');
    expect(g.ler().continuando).toBeNull();
    expect(g.ler().lista.map((i) => i.os)).toEqual([OS2]);
  });

  it('a faixa sabe da reposição desde o começo: ocupado do começo ao fim, com a lista já lida', async () => {
    const m = memoria();
    const a = await sessao();
    ligarGuardarSozinho(a.base, a.kit, m);
    nome(a.kit, 'Fulano');
    await passar(1000);

    const b = await sessao({ projeto: false });
    let soltar: () => void = () => {};
    const lento: EstadoKit = { ...b.kit, repor: async (p) => { await new Promise<void>((r) => { soltar = r; }); await b.kit.repor(p); } };
    const g = ligarGuardarSozinho(b.base, lento, m);
    const retratos: { ocupado: boolean; lista: number }[] = [];
    g.aoMudar(() => { retratos.push({ ocupado: g.ler().ocupado, lista: g.ler().lista.length }); });
    expect(g.ler().ocupado).toBe(false);
    const fim = g.iniciar();
    await passar(50);
    expect(g.ler().ocupado).toBe(true);
    expect(retratos[0]).toEqual({ ocupado: true, lista: 1 });
    soltar();
    await esperar(fim);
    expect(g.ler().ocupado).toBe(false);
    expect(g.ler().continuando?.os).toBe(OS);
  });

  it('projeto aberto pelo usuário durante a reposição da carga: vale o dele, nada da guardada', async () => {
    const m = memoria();
    const a = await sessao();
    ligarGuardarSozinho(a.base, a.kit, m);
    nome(a.kit, 'Guardado');
    a.kit.soltarArquivos([{ nome: 'ART 1.pdf', bytes: new Uint8Array([9]) }]);
    await passar(1000);
    const guardado = structuredClone(m.dados.get(`preenchimento:${OS}`));

    const b = await sessao({ projeto: false });
    let soltar: () => void = () => {};
    let segurou = false;
    // a leitura do projeto guardado começa e fica lenta (o DXF grande): o usuário solta o dele nesse tempo
    const lenta: Estado = {
      ...b.base,
      carregarProjeto: async (bytes, n, os) => {
        const r = b.base.carregarProjeto(bytes, n, os);
        segurou = true;
        await new Promise<void>((x) => { soltar = x; });
        return r;
      },
    };
    const kit = criarEstadoKit(lenta, deps);
    b.kit = kit;
    const g = ligarGuardarSozinho(b.base, kit, m);
    const fim = g.iniciar();
    for (let i = 0; i < 50 && !segurou; i++) await passar(10);
    expect(g.ler().ocupado).toBe(true);
    const dele = b.base.carregarProjeto(DXF_OBRA, 'dele.dxf', OS2);
    soltar();
    await esperar(fim);
    await esperar(dele);
    expect(b.base.ler().projeto?.os).toBe(OS2);
    expect(b.kit.ler().dados.interessado.nome).toBe('');
    expect(b.kit.ler().soltos).toEqual([]);
    expect(g.ler().continuando).toBeNull();
    expect(g.ler().naoRepos).toBeNull();
    expect(g.ler().ocupado).toBe(false);
    // a gravação volta para o projeto dele, e a guardada fica como estava
    nome(b.kit, 'Dele');
    await passar(1000);
    expect((await lerPreenchimento(m, OS2))!.caso.dados.interessado.nome).toBe('Dele');
    expect(m.dados.get(`preenchimento:${OS}`)).toEqual(guardado);
  });

  it('dois trocar seguidos sem esperar: termina com a segunda OS inteira e nada grava durante os repor', async () => {
    const m = memoria();
    const OS3 = '0000000003';
    // duas OS guardadas, cada uma com os seus dados, imagens e soltos
    for (const [os, quem] of [[OS2, 'Dois'], [OS3, 'Tres']] as const) {
      const x = await sessao({ os });
      ligarGuardarSozinho(x.base, x.kit, m);
      nome(x.kit, quem);
      x.kit.soltarImagens([{ nome: `Figura ${quem}.png`, bytes: new Uint8Array([1]) }]);
      x.kit.soltarArquivos([{ nome: `solto ${quem}.pdf`, bytes: new Uint8Array([2]) }]);
      await passar(1000);
    }

    const b = await sessao();
    let repondo = 0;
    const comFlag: EstadoKit = { ...b.kit, repor: async (p) => { repondo++; try { await b.kit.repor(p); } finally { repondo--; } } };
    const g = ligarGuardarSozinho(b.base, comFlag, m);
    nome(b.kit, 'Um');
    const original = m.guardar.getMockImplementation() as (k: string, v: unknown) => Promise<void>;
    let gravouRepondo = 0;
    m.guardar.mockImplementation(async (k: string, v: unknown) => { if (repondo > 0) gravouRepondo++; await original(k, v); });

    const vistas: string[] = []; // a OS da faixa, cada vez que muda
    g.aoMudar(() => { const os = g.ler().continuando?.os; if (os && vistas[vistas.length - 1] !== os) vistas.push(os); });
    const t1 = g.trocar(OS2);
    const t2 = g.trocar(OS3);
    expect(g.ler().ocupado).toBe(true);
    await esperar(Promise.all([t1, t2]));
    await passar(3000);

    // uma troca depois da outra: a primeira repõe a OS2 inteira antes de a segunda começar
    expect(vistas).toEqual([OS, OS2, OS3]);

    expect(gravouRepondo).toBe(0);
    expect(b.base.ler().projeto?.os).toBe(OS3);
    expect(b.kit.ler().dados.interessado.nome).toBe('Tres');
    expect(b.kit.ler().soltos.map((x) => x.nome)).toEqual(['solto Tres.pdf']);
    expect(b.kit.ler().associacoes.map((x) => x.arquivo).filter(Boolean)).toEqual(['Figura Tres.png']);
    expect(g.ler().continuando?.os).toBe(OS3);
    expect(g.ler().ocupado).toBe(false);
    expect((await lerPreenchimento(m, OS))!.caso.dados.interessado.nome).toBe('Um');
    expect((await lerPreenchimento(m, OS2))!.caso.dados.interessado.nome).toBe('Dois');
    expect((await lerPreenchimento(m, OS2))!.soltos.map((x) => x.nome)).toEqual(['solto Dois.pdf']);
    expect((await lerPreenchimento(m, OS3))!.soltos.map((x) => x.nome)).toEqual(['solto Tres.pdf']);
  });

  it('repor que falhou: enquanto não volta, a gravação não toca no guardado da OS', async () => {
    const m = memoria();
    const a = await sessao();
    ligarGuardarSozinho(a.base, a.kit, m);
    nome(a.kit, 'Guardado');
    await passar(1000);
    const guardado = structuredClone(m.dados.get(`preenchimento:${OS}`));

    const b = await sessao({ projeto: false });
    const g = ligarGuardarSozinho(b.base, { ...b.kit, repor: async () => { throw new Error('O leitor mudou.'); } }, m);
    await esperar(g.iniciar());
    expect(g.ler().naoRepos?.os).toBe(OS);
    // ele abre o projeto da mesma OS (como a faixa manda), a reposição falha de novo, e ele mexe
    await esperar(b.base.carregarProjeto(DXF_OBRA, 'obra.dxf', OS));
    await passar(500);
    nome(b.kit, 'Por cima');
    await passar(3000);
    expect(g.ler().naoRepos?.os).toBe(OS);
    expect(m.dados.get(`preenchimento:${OS}`)).toEqual(guardado);
  });

  it('repor que falhou: abrir o projeto da OS no passo 2 traz o guardado de volta e a gravação volta', async () => {
    const m = memoria();
    const a = await sessao();
    ligarGuardarSozinho(a.base, a.kit, m);
    nome(a.kit, 'Guardado');
    a.kit.soltarArquivos([{ nome: 'ART 1.pdf', bytes: new Uint8Array([9, 9]) }]);
    await passar(1000);
    // o projeto guardado não lê mais (o leitor mudou); o resto do guardado está bom
    const reg = m.dados.get(`preenchimento:${OS}`) as { projeto: { nome: string; bytes: Uint8Array } };
    reg.projeto = { nome: 'obra.dxf', bytes: bytesDe('lixo') };

    const b = await sessao({ projeto: false });
    const g = ligarGuardarSozinho(b.base, b.kit, m);
    await esperar(g.iniciar());
    expect(g.ler().naoRepos?.os).toBe(OS);
    expect(b.base.ler().projeto).toBeNull();

    await esperar(b.base.carregarProjeto(DXF_OBRA, 'obra-de-novo.dxf', OS));
    for (let i = 0; i < 50 && g.ler().naoRepos !== null; i++) await passar(20);
    expect(g.ler().naoRepos).toBeNull();
    expect(g.ler().continuando?.os).toBe(OS);
    expect(b.base.ler().projeto?.nome).toBe('obra-de-novo.dxf');
    expect(b.kit.ler().dados.interessado.nome).toBe('Guardado');
    expect(b.kit.ler().soltos.map((x) => x.nome)).toEqual(['ART 1.pdf']);

    nome(b.kit, 'Depois');
    await passar(1000);
    const novo = (await lerPreenchimento(m, OS))!;
    expect(novo.caso.dados.interessado.nome).toBe('Depois');
    expect(novo.projeto.nome).toBe('obra-de-novo.dxf');
    expect(novo.soltos.map((x) => x.nome)).toEqual(['ART 1.pdf']);
  });

  it('Apagar a OS que não voltou limpa o aviso', async () => {
    const m = memoria();
    m.dados.set('preenchimentos', [{ os: OS, guardadoEm: 5 }]);
    m.dados.set(`preenchimento:${OS}`, { lixo: true });
    const { kit, base } = await sessao({ projeto: false });
    const g = ligarGuardarSozinho(base, kit, m);
    await esperar(g.iniciar());
    expect(g.ler().naoRepos?.os).toBe(OS);
    await esperar(g.apagar(OS));
    expect(g.ler().naoRepos).toBeNull();
    // e daí a OS grava normalmente
    await esperar(base.carregarProjeto(DXF_OBRA, 'obra.dxf', OS));
    nome(kit, 'Nova');
    await passar(1000);
    expect((await lerPreenchimento(m, OS))!.caso.dados.interessado.nome).toBe('Nova');
  });

  it('projeto da mesma OS aberto pelo usuário durante a reposição da carga: o guardado vai por cima do dele', async () => {
    const m = memoria();
    const a = await sessao();
    ligarGuardarSozinho(a.base, a.kit, m);
    nome(a.kit, 'Guardado');
    a.kit.soltarArquivos([{ nome: 'ART 1.pdf', bytes: new Uint8Array([9]) }]);
    await passar(1000);

    const b = await sessao({ projeto: false });
    let soltar: () => void = () => {};
    let segurou = false;
    const lenta: Estado = {
      ...b.base,
      carregarProjeto: async (bytes, n, os) => {
        const r = b.base.carregarProjeto(bytes, n, os);
        if (!segurou) { segurou = true; await new Promise<void>((x) => { soltar = x; }); }
        return r;
      },
    };
    const kit = criarEstadoKit(lenta, deps);
    const g = ligarGuardarSozinho(b.base, kit, m);
    const fim = g.iniciar();
    for (let i = 0; i < 50 && !segurou; i++) await passar(10);
    const dele = b.base.carregarProjeto(DXF_OBRA, 'dele.dxf', OS);
    soltar();
    await esperar(fim);
    await esperar(dele);
    for (let i = 0; i < 50 && g.ler().continuando === null; i++) await passar(20);
    expect(b.base.ler().projeto?.nome).toBe('dele.dxf');
    expect(kit.ler().dados.interessado.nome).toBe('Guardado');
    expect(kit.ler().soltos.map((x) => x.nome)).toEqual(['ART 1.pdf']);
    expect(g.ler().continuando?.os).toBe(OS);
    expect(g.ler().naoRepos).toBeNull();
    await passar(3000);
    expect((await lerPreenchimento(m, OS))!.caso.dados.interessado.nome).toBe('Guardado');
  });

  // a leitura do guardado (o registro grande) fica lenta: o usuário solta o projeto dele nesse tempo
  async function lendoDevagar(osDele: string) {
    const m = memoria();
    const a = await sessao();
    ligarGuardarSozinho(a.base, a.kit, m);
    nome(a.kit, 'Guardado');
    a.kit.soltarArquivos([{ nome: 'ART 1.pdf', bytes: new Uint8Array([9]) }]);
    await passar(1000);
    const guardado = structuredClone(m.dados.get(`preenchimento:${OS}`));

    let soltar: () => void = () => {};
    let segurou = false;
    const lento: Memoria = {
      ...m,
      ler: async (k) => {
        if (k === `preenchimento:${OS}` && !segurou) {
          segurou = true;
          await new Promise<void>((x) => { soltar = x; });
        }
        return m.ler(k);
      },
    };
    const b = await sessao({ projeto: false });
    const g = ligarGuardarSozinho(b.base, b.kit, lento);
    const fim = g.iniciar();
    for (let i = 0; i < 50 && !segurou; i++) await passar(10);
    expect(segurou).toBe(true);
    const dele = b.base.carregarProjeto(DXF_OBRA, 'dele.dxf', osDele);
    soltar();
    await esperar(fim);
    await esperar(dele);
    return { m, b, g, guardado };
  }

  it('projeto aberto pelo usuário durante a leitura do guardado na carga: vale o dele, nada da guardada', async () => {
    const { m, b, g, guardado } = await lendoDevagar(OS2);
    for (let i = 0; i < 20; i++) await passar(20);
    expect(b.base.ler().projeto?.os).toBe(OS2);
    expect(b.base.ler().projeto?.nome).toBe('dele.dxf');
    expect(b.kit.ler().dados.interessado.nome).toBe('');
    expect(b.kit.ler().soltos).toEqual([]);
    expect(g.ler().continuando).toBeNull();
    expect(g.ler().naoRepos).toBeNull();
    expect(g.ler().ocupado).toBe(false);
    nome(b.kit, 'Dele');
    await passar(1000);
    expect((await lerPreenchimento(m, OS2))!.caso.dados.interessado.nome).toBe('Dele');
    expect(m.dados.get(`preenchimento:${OS}`)).toEqual(guardado);
  });

  it('projeto da mesma OS aberto pelo usuário durante a leitura do guardado na carga: o guardado vai por cima do dele', async () => {
    const { m, b, g } = await lendoDevagar(OS);
    for (let i = 0; i < 50 && g.ler().continuando === null; i++) await passar(20);
    expect(b.base.ler().projeto?.nome).toBe('dele.dxf');
    expect(b.kit.ler().dados.interessado.nome).toBe('Guardado');
    expect(b.kit.ler().soltos.map((x) => x.nome)).toEqual(['ART 1.pdf']);
    expect(g.ler().continuando?.os).toBe(OS);
    expect(g.ler().naoRepos).toBeNull();
    await passar(3000);
    expect((await lerPreenchimento(m, OS))!.caso.dados.interessado.nome).toBe('Guardado');
  });

  it('Começar outra OS não tira a proteção da OS que não voltou', async () => {
    const m = memoria();
    const a = await sessao();
    ligarGuardarSozinho(a.base, a.kit, m);
    nome(a.kit, 'Guardado');
    await passar(1000);
    const guardado = structuredClone(m.dados.get(`preenchimento:${OS}`));

    const b = await sessao({ projeto: false });
    const g = ligarGuardarSozinho(b.base, { ...b.kit, repor: async () => { throw new Error('O leitor mudou.'); } }, m);
    await esperar(g.iniciar());
    // ele trabalha noutra OS, depois começa outra, e abre o projeto da que não voltou
    await esperar(b.base.carregarProjeto(DXF_OBRA, 'outra.dxf', OS2));
    nome(b.kit, 'Outra');
    await passar(1000);
    g.comecarOutra();
    expect(g.ler().naoRepos?.os).toBe(OS);
    await esperar(b.base.carregarProjeto(DXF_OBRA, 'obra.dxf', OS));
    nome(b.kit, 'Por cima');
    await passar(3000);
    expect(m.dados.get(`preenchimento:${OS}`)).toEqual(guardado);
  });
});
