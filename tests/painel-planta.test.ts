// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { criarEstado, type Armazem, type Estado } from '../src/tela/estado.ts';
import { criarEstadoKit, type EstadoKit, type LerModelo } from '../src/tela/estado-kit.ts';
import { criarPainelKit } from '../src/tela/painel-kit.ts';
import { escalaTexto, textoDaFolha } from '../src/tela/painel-planta.ts';
import { postesNovos } from '../src/nucleo/obra.ts';
import type { AreaProtegida, BaseAreas } from '../src/nucleo/areas.ts';
import type { Pt } from '../src/nucleo/tipos.ts';
import { TEXTOS_PAINEL_PLANTA as T } from '../src/regras/textos-planta.ts';
import { abrirZip } from '../src/nucleo/zip.ts';
import { lerItensNoNode, lerPdfNoNode } from './ajuda/pdf-simples.ts';

// tudo inventado, perto de (500000, 9500000), como em tests/painel-kit.test.ts
const retangulo = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
const area = (id: number, nome: string, pasta: string[], x0: number, y0: number, x1: number, y1: number): AreaProtegida => ({
  id, nome, pasta, atributos: {}, poligonos: [[retangulo(x0, y0, x1, y1)]], linhas: [], caixa: [x0, y0, x1, y1],
});
const BASE: BaseAreas = {
  revisao: '1', data: '01/01/2024',
  areas: [area(1, 'UC Inventada', ['Unidade de Conservação Estadual', 'Uso Sustentável'], 500000, 9500000, 500200, 9500100)],
  municipios: [area(2, 'Cidade Teste', ['Municípios_CE'], 495000, 9495000, 505000, 9505000)],
};
const bytesDe = (t: string) => new TextEncoder().encode(t);
type Par = [number, string | number];
const texto = (pares: Par[]) => pares.map(([c, v]) => `${String(c).padStart(3)}\n${v}`).join('\n') + '\n';
const dxf = (e: Par[]) =>
  bytesDe(texto([[0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, 'AC1027'], [0, 'ENDSEC'], [0, 'SECTION'], [2, 'ENTITIES'], ...e, [0, 'ENDSEC'], [0, 'EOF']]));
const lado = (a: Pt, b: Pt): Par[] => [[0, 'LINE'], [8, 'LINHAMT'], [10, a[0]], [20, a[1]], [11, b[0]], [21, b[1]]];
const etiqueta = (p: Pt): Par[] => [[0, 'TEXT'], [8, 'ETIQ'], [10, p[0]], [20, p[1] + 2], [1, '(1)2AN00438']];
const OBRA = dxf([
  ...lado([500010, 9500050], [500050, 9500050]), ...etiqueta([500030, 9500050]),
  ...lado([500050, 9500050], [500110, 9500050]), ...etiqueta([500080, 9500050]),
]);
const OS = '0000000001';
// PNG mínimo (assinatura e IHDR de 1 x 1), como em tests/painel-kit.test.ts
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
const MODELO = readFileSync('src/planta/modelo.qgs', 'utf8');
const ESTADOS = JSON.parse(readFileSync('public/base/estados.json', 'utf8')) as unknown;
const modeloOk: LerModelo = async () => ({ modelo: MODELO, estados: ESTADOS });

let raiz: HTMLElement;
let base: Estado;
let kit: EstadoKit;
let salvos: { nome: string; conteudo: Uint8Array | string }[];
let abertas: boolean[];

const armazemEmMemoria = (): Armazem & { dados: Map<string, unknown> } => {
  const dados = new Map<string, unknown>();
  return { dados, guardar: async (k, v) => { dados.set(k, v); }, ler: async (k) => dados.get(k) };
};

async function montar(arquivo: Uint8Array | null = OBRA, o: { lerModelo?: LerModelo; armazem?: Armazem } = {}) {
  base = criarEstado({ lerAreas: async () => BASE, armazem: o.armazem });
  await base.carregarKmz(bytesDe('x'), 'Areas_Rev1.kmz');
  if (arquivo) await base.carregarProjeto(arquivo, 'obra.dxf', OS);
  kit = criarEstadoKit(base, { lerPdf: lerPdfNoNode, lerItensPdf: lerItensNoNode, lerModelo: o.lerModelo ?? modeloOk, armazem: o.armazem });
  criarPainelKit(raiz, kit, base, { salvar: (nome, conteudo) => { salvos.push({ nome, conteudo }); }, aoPlantaAberta: (a) => { abertas.push(a); } });
}

const passo = (id: string) => raiz.querySelector<HTMLDetailsElement>(`details.passo[data-passo="${id}"]`)!;
function abrir(id: string) {
  if (!passo(id).hasAttribute('open')) passo(id).querySelector('summary')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  return passo(id);
}
const botaoBaixar = () => raiz.querySelector<HTMLButtonElement>('button[data-foco="planta:baixar"]')!;
const esperar = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); };
const ate = async (pronto: () => boolean) => { for (let i = 0; i < 300 && !pronto(); i++) await new Promise((r) => setTimeout(r, 10)); };
function escolherArquivo(entrada: HTMLInputElement, nome: string, bytes: Uint8Array) {
  Object.defineProperty(entrada, 'files', { value: [new File([bytes as BlobPart], nome)], configurable: true });
  entrada.dispatchEvent(new Event('change', { bubbles: true }));
}
const entradaLogo = () => raiz.querySelector<HTMLInputElement>('input[aria-label="Escolher a imagem PNG ou JPG do logo da Enel"]')!;
const postesErrados = () => {
  const n = postesNovos(base.ler().rede!);
  kit.mudarDados((d) => { d.rede.postes = [{ altura: 11, daN: 300, quantidade: n + 1 }]; });
};

beforeEach(() => {
  document.body.innerHTML = '<div id="passos"></div>';
  raiz = document.getElementById('passos')!;
  salvos = [];
  abertas = [];
});

describe('textos das folhas', () => {
  it('escala com o ponto de milhar do Brasil', () => {
    expect(escalaTexto(5000)).toBe('1:5.000');
    expect(escalaTexto(500)).toBe('1:500');
    expect(escalaTexto(100000)).toBe('1:100.000');
  });

  it('folha geral e folhas de detalhe com as interferências em romano', () => {
    const comum = { caixa: [0, 0, 1, 1] as [number, number, number, number], grade: 100, continuacao: false };
    expect(textoDaFolha({ ...comum, numero: 1, escala: 5000, detalhe: false, interferencias: [1, 2, 3] })).toBe('Folha 1: geral, 1:5.000');
    expect(textoDaFolha({ ...comum, numero: 2, escala: 1000, detalhe: true, interferencias: [1, 2] })).toBe('Folha 2: detalhe, 1:1.000, interferências I e II');
    expect(textoDaFolha({ ...comum, numero: 3, escala: 500, detalhe: true, interferencias: [4] })).toBe('Folha 3: detalhe, 1:500, interferência IV');
    expect(textoDaFolha({ ...comum, numero: 4, escala: 500, detalhe: true, interferencias: [1, 2, 3] })).toBe('Folha 4: detalhe, 1:500, interferências I, II e III');
  });
});

describe('painel do passo 6b (Planta)', () => {
  it('sem caso o passo não abre', async () => {
    await montar(null);
    expect(passo('6b').classList.contains('bloqueado')).toBe(true);
    expect(passo('6b').querySelector('button')).toBeNull();
    expect(abrir('6b').hasAttribute('open')).toBe(false);
  });

  it('com caso: lista as folhas com a escala, o logo e o botão; avisa o mapa que o passo abriu e fechou', async () => {
    await montar();
    expect(abertas).toEqual([]);
    const p = abrir('6b');
    expect(abertas).toEqual([true]);
    const itens = [...p.querySelectorAll('.folhas-lista li')].map((l) => l.textContent);
    expect(itens.length).toBeGreaterThanOrEqual(1);
    expect(itens[0]).toMatch(/^Folha 1: geral, 1:[\d.]+$/);
    expect(p.textContent).toContain(T.logoTitulo);
    expect(botaoBaixar().textContent).toBe(T.botao);
    expect(p.querySelectorAll('ol.passos-planta li')).toHaveLength(4);
    expect(p.querySelector('ol.passos-planta')!.textContent).toContain(`${OS} PLANTA.qgz`);
    // o aviso do que falta aparece (sem logo da Enel, por exemplo)
    expect(p.textContent).toContain('PLANTA_SEM_LOGO_ENEL');
    passo('6b').querySelector('summary')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); // fecha
    expect(abertas).toEqual([true, false]);
  });

  it('baixar entrega 0000000001 PLANTA.zip (o pacote com o qgz) e diz que baixou', async () => {
    await montar();
    abrir('6b');
    botaoBaixar().click();
    await ate(() => salvos.length > 0);
    await esperar();
    expect(salvos).toHaveLength(1);
    expect(salvos[0].nome).toBe(`${OS} PLANTA.zip`);
    expect(abrirZip(salvos[0].conteudo as Uint8Array).some((a) => a.caminho.endsWith('.qgz'))).toBe(true);
    expect(passo('6b').textContent).toContain(`Pacote baixado: ${OS} PLANTA.zip`);
    expect(botaoBaixar().disabled).toBe(false);
  });

  it('lerModelo que falha (sem internet): mensagem em português, nada baixa e o painel segue', async () => {
    await montar(OBRA, { lerModelo: async () => { throw new TypeError('Failed to fetch'); } });
    abrir('6b');
    botaoBaixar().click();
    await ate(() => !!passo('6b').querySelector('.erro'));
    const erro = passo('6b').querySelector('.erro')!;
    expect(erro.textContent).toBe(T.semInternet);
    expect(erro.textContent).not.toContain('Failed to fetch');
    expect(salvos).toHaveLength(0);
    expect(botaoBaixar().disabled).toBe(false);
    expect(passo('6b').querySelectorAll('.folhas-lista li').length).toBeGreaterThanOrEqual(1);
  });

  it('com vermelho no caso, a tela diz que baixa sem a assinatura e baixa mesmo assim', async () => {
    await montar();
    postesErrados();
    abrir('6b');
    expect(passo('6b').textContent).toContain(T.semAssinaturaVermelho);
    botaoBaixar().click();
    await ate(() => salvos.length > 0);
    expect(salvos[0].nome).toBe(`${OS} PLANTA.zip`);
    // o pacote baixado traz o aviso "planta sem assinatura"
    await esperar();
    expect(passo('6b').textContent).toContain('PLANTA_SEM_ASSINATURA');
  });

  it('o logo da Enel: PNG guardado aparece com a descrição e apagar tira', async () => {
    const armazem = armazemEmMemoria();
    await montar(OBRA, { armazem });
    abrir('6b');
    escolherArquivo(entradaLogo(), 'logo.png', PNG);
    await ate(() => armazem.dados.has('logoEnel'));
    await esperar();
    expect(kit.ler().logoEnel).toMatchObject({ tipo: 'png', largura: 1, altura: 1 });
    expect(passo('6b').textContent).toContain('imagem PNG · 1 × 1 px');
    expect(passo('6b').textContent).not.toContain('PLANTA_SEM_LOGO_ENEL');
    (passo('6b').querySelector('button[aria-label="apagar o logo da Enel guardado"]') as HTMLButtonElement).click();
    await esperar();
    expect(kit.ler().logoEnel).toBeNull();
    expect(passo('6b').textContent).toContain(T.logoSem);
  });

  it('imagem que não é PNG nem JPG é recusada com mensagem e nada é guardado', async () => {
    const armazem = armazemEmMemoria();
    await montar(OBRA, { armazem });
    abrir('6b');
    escolherArquivo(entradaLogo(), 'logo.gif', bytesDe('GIF89a isto nao e png nem jpg'));
    await ate(() => !!passo('6b').querySelector('.erro'));
    expect(passo('6b').querySelector('.erro')!.textContent).toBe(T.logoInvalido);
    expect(kit.ler().logoEnel).toBeNull();
    expect(armazem.dados.has('logoEnel')).toBe(false);
  });

  it('trocar de projeto limpa o que a tela guardou da planta', async () => {
    await montar(OBRA, { lerModelo: async () => { throw new Error('x'); } });
    abrir('6b');
    botaoBaixar().click();
    await ate(() => !!passo('6b').querySelector('.erro'));
    expect(passo('6b').querySelector('.erro')).not.toBeNull();
    await base.carregarProjeto(OBRA, 'outra.dxf', '0000000002');
    abrir('6b');
    if (!passo('6b').hasAttribute('open')) abrir('6b');
    expect(passo('6b').querySelector('.erro')).toBeNull();
    expect(passo('6b').textContent).toContain('0000000002 PLANTA.zip');
  });
});
