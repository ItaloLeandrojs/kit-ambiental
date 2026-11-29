// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { criarFaixaContinuar } from '../src/tela/faixa-continuar.ts';
import type { GuardarSozinho, RetratoGuardar } from '../src/tela/guardar-sozinho.ts';

// guardadoEm no meio do dia, para a hora local não virar o dia em fuso nenhum
const em = (h: number, m: number) => new Date(2026, 0, 15, h, m).getTime();
const vazio: RetratoGuardar = { continuando: null, lista: [], falhaGuardar: false, naoRepos: null, esperandoKmz: null, ocupado: false, comecouDoZero: null };

function falso(r: Partial<RetratoGuardar> = {}) {
  let retrato: RetratoGuardar = { ...vazio, ...r };
  const ouvintes = new Set<() => void>();
  const g = {
    iniciar: vi.fn(async () => {}),
    ler: () => retrato,
    aoMudar: (f: () => void) => { ouvintes.add(f); return () => ouvintes.delete(f); },
    comecarOutra: vi.fn(),
    trocar: vi.fn(async (_os: string) => {}),
    apagar: vi.fn(async (_os: string) => {}),
  } satisfies GuardarSozinho;
  return { g, muda: (n: Partial<RetratoGuardar>) => { retrato = { ...retrato, ...n }; for (const f of [...ouvintes]) f(); } };
}

let el: HTMLElement;
beforeEach(() => { document.body.innerHTML = '<div id="continuar"></div>'; el = document.getElementById('continuar')!; });

describe('faixa Continuando a OS', () => {
  it('sem nada guardado a faixa fica vazia', () => {
    criarFaixaContinuar(el, falso().g);
    expect(el.children.length).toBe(0);
  });

  it('mostra Continuando a OS e a hora', () => {
    const { g } = falso({ continuando: { os: '0000000001', guardadoEm: em(14, 32) }, lista: [{ os: '0000000001', guardadoEm: em(14, 32) }] });
    criarFaixaContinuar(el, g);
    expect(el.textContent).toContain('Continuando a OS 0000000001, guardado às 14:32.');
  });

  it('Começar outra OS chama comecarOutra', () => {
    const { g } = falso({ continuando: { os: '0000000001', guardadoEm: em(14, 32) }, lista: [{ os: '0000000001', guardadoEm: em(14, 32) }] });
    criarFaixaContinuar(el, g);
    const b = [...el.querySelectorAll('button')].find((x) => x.textContent === 'Começar outra OS')!;
    b.click();
    expect(g.comecarOutra).toHaveBeenCalledOnce();
  });

  it('com mais de uma OS lista as outras com Continuar e Apagar', () => {
    const a = { os: '0000000001', guardadoEm: em(14, 32) };
    const b = { os: '0000000002', guardadoEm: em(9, 5) };
    const { g } = falso({ continuando: a, lista: [a, b] });
    const pergunta = vi.fn((_t: string) => true); vi.stubGlobal('confirm', pergunta);
    criarFaixaContinuar(el, g);
    const botoes = [...el.querySelectorAll('button')];
    const continuar = botoes.find((x) => x.textContent === 'Continuar a OS 0000000002 (09:05)')!;
    const apagar = botoes.find((x) => x.textContent === 'Apagar')!;
    expect(botoes.some((x) => x.textContent?.includes('0000000001 (14:32)'))).toBe(false);
    continuar.click();
    apagar.click();
    expect(g.trocar).toHaveBeenCalledWith('0000000002');
    expect(g.apagar).toHaveBeenCalledWith('0000000002');
    expect(pergunta.mock.calls[0][0]).toContain('0000000002');
    vi.unstubAllGlobals();
  });

  it('Apagar pergunta antes; respondendo Cancelar, nada é apagado', () => {
    const a = { os: '0000000001', guardadoEm: em(14, 32) };
    const b = { os: '0000000002', guardadoEm: em(9, 5) };
    const { g } = falso({ continuando: a, lista: [a, b] });
    const pergunta = vi.fn((_t: string) => false); vi.stubGlobal('confirm', pergunta);
    criarFaixaContinuar(el, g);
    [...el.querySelectorAll('button')].find((x) => x.textContent === 'Apagar')!.click();
    expect(pergunta).toHaveBeenCalledOnce();
    expect(g.apagar).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('trocar que rejeita mostra a mensagem, sem erro solto', async () => {
    const a = { os: '1', guardadoEm: em(14, 32) };
    const b = { os: '2', guardadoEm: em(9, 5) };
    const { g } = falso({ continuando: a, lista: [a, b] });
    g.trocar.mockRejectedValueOnce(new Error('Não consegui guardar a OS que está aberta.'));
    criarFaixaContinuar(el, g);
    [...el.querySelectorAll('button')].find((x) => x.textContent?.startsWith('Continuar a OS 2'))!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(el.textContent).toContain('Não consegui guardar a OS que está aberta.');
  });

  it('falhaGuardar mostra o aviso naoGuardou', () => {
    criarFaixaContinuar(el, falso({ falhaGuardar: true }).g);
    expect(el.textContent).toContain('Não consegui guardar o preenchimento neste navegador.');
  });

  it('naoRepos e esperandoKmz mostram os textos deles', () => {
    const { g, muda } = falso({ naoRepos: { os: '7', motivo: 'estragado' } });
    criarFaixaContinuar(el, g);
    expect(el.textContent).toContain('Não deu para continuar a OS 7: estragado. O guardado continua aqui; abra o projeto de novo no passo 2.');
    muda({ naoRepos: null, esperandoKmz: '7' });
    expect(el.textContent).toContain('A OS 7 está guardada. Carregue o KMZ no passo 1 e ela volta sozinha.');
    expect(el.textContent).not.toContain('Não deu para continuar');
  });

  it('motivo com $ sai igual e o ponto final dele não dobra', () => {
    criarFaixaContinuar(el, falso({ naoRepos: { os: '7', motivo: 'O arquivo $& custou $1.' } }).g);
    expect(el.textContent).toContain('Não deu para continuar a OS 7: O arquivo $& custou $1. O guardado continua aqui');
    expect(el.textContent).not.toContain('..');
  });

  it('comecouDoZero diz que a outra OS começou do zero e a anterior continua guardada', () => {
    const { g } = falso({ comecouDoZero: { anterior: '0000000001', nova: '0000000002' } });
    criarFaixaContinuar(el, g);
    const aviso = el.querySelector('[role="status"]')!;
    expect(aviso.textContent).toBe('Você abriu o projeto da OS 0000000002, então o formulário começou do zero para ela. A OS 0000000001 continua guardada neste navegador.');
  });

  it('ocupado desabilita todos os botões; ao terminar voltam', () => {
    const a = { os: '0000000001', guardadoEm: em(14, 32) };
    const b = { os: '0000000002', guardadoEm: em(9, 5) };
    const { g, muda } = falso({ continuando: a, lista: [a, b], ocupado: true });
    criarFaixaContinuar(el, g);
    const botoes = [...el.querySelectorAll('button')];
    expect(botoes.length).toBe(3);
    expect(botoes.every((x) => x.disabled)).toBe(true);
    for (const x of botoes) x.click();
    expect(g.trocar).not.toHaveBeenCalled();
    expect(g.apagar).not.toHaveBeenCalled();
    expect(g.comecarOutra).not.toHaveBeenCalled();
    muda({ ocupado: false });
    expect([...el.querySelectorAll('button')].every((x) => !x.disabled)).toBe(true);
  });
});
