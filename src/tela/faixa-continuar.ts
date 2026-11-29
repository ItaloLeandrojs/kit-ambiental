// Faixa no topo: diz qual OS está sendo continuada, deixa começar outra, trocar de OS guardada ou apagá-la.
import { TEXTOS_FAIXA as T } from '../regras/textos.ts';
import { h } from './painel.ts';
import type { GuardarSozinho } from './guardar-sozinho.ts';

// hora e minuto do relógio do computador
const hora = (t: number): string => {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

// troca cada {chave} pelo valor, sem os padrões especiais do replace ($&, $1...) que um motivo pode trazer
const preencher = (modelo: string, valores: Record<string, string>): string =>
  modelo.replace(/\{(\w+)\}/g, (todo, k: string) => valores[k] ?? todo);
// o modelo do naoRepos já põe o ponto depois do motivo
const semPontoFinal = (t: string): string => t.trim().replace(/\.+$/, '');

export function criarFaixaContinuar(el: HTMLElement, g: GuardarSozinho): void {
  let erro: string | null = null; // trocar rejeitou: a mensagem fica até a próxima mudança

  const tentar = (f: () => Promise<void>) => {
    erro = null;
    f().catch((e: unknown) => { erro = e instanceof Error ? e.message : String(e); desenhar(); });
  };

  function desenhar() {
    const r = g.ler();
    const outras = r.lista.filter((i) => i.os !== r.continuando?.os);
    // enquanto uma OS volta, troca ou sai, nenhum botão aceita outro clique
    const parado = r.ocupado;
    const filhos: (HTMLElement | null)[] = [];
    if (r.continuando) {
      filhos.push(h('div', { class: 'continuar-linha' },
        h('span', {}, preencher(T.continuando, { os: r.continuando.os, hora: hora(r.continuando.guardadoEm) })),
        h('button', { type: 'button', class: 'link', disabled: parado, onclick: () => { erro = null; g.comecarOutra(); } }, T.comecarOutra)));
    } else if (r.esperandoKmz) {
      filhos.push(h('p', { class: 'ajuda', role: 'status' }, preencher(T.esperandoKmz, { os: r.esperandoKmz })));
    }
    if (r.comecouDoZero) filhos.push(h('p', { class: 'ajuda', role: 'status' }, preencher(T.comecouDoZero, r.comecouDoZero)));
    for (const i of outras) {
      filhos.push(h('div', { class: 'continuar-linha' },
        h('button', { type: 'button', class: 'link', disabled: parado, onclick: () => tentar(() => g.trocar(i.os)) },
          preencher(T.trocarPara, { os: i.os, hora: hora(i.guardadoEm) })),
        h('button', {
          type: 'button', class: 'link', disabled: parado,
          // apagar não tem volta: pergunta antes
          onclick: () => { if (confirm(preencher(T.apagarConfirma, { os: i.os }))) tentar(() => g.apagar(i.os)); },
        }, T.apagar)));
    }
    if (r.naoRepos) filhos.push(h('p', { class: 'erro', role: 'alert' }, preencher(T.naoRepos, { os: r.naoRepos.os, motivo: semPontoFinal(r.naoRepos.motivo) })));
    if (r.falhaGuardar) filhos.push(h('p', { class: 'erro', role: 'alert' }, T.naoGuardou));
    if (erro) filhos.push(h('p', { class: 'erro', role: 'alert' }, erro));
    el.replaceChildren(...filhos.filter((x): x is HTMLElement => x !== null));
  }

  g.aoMudar(() => { erro = null; desenhar(); });
  desenhar();
}
