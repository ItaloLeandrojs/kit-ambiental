// Guarda o formulário da OS aberta no navegador 1 s depois da última mudança e o repõe sozinho ao recarregar.
// Fica em cima do Estado e do EstadoKit; não sabe de DOM. Uma gravação por vez (a lista é lida, mexida e regravada).
import type { Estado, Projeto } from './estado.ts';
import { ReposicaoDesistida, type EstadoKit } from './estado-kit.ts';
import {
  apagarPreenchimento, gravarPreenchimento, lerPreenchimento, listaPreenchimentos,
  type ArmazemPreenchimento, type ItemLista,
} from './preenchimento.ts';

export interface RetratoGuardar {
  /** A OS que foi reposta ou está sendo guardada agora. */
  continuando: ItemLista | null;
  /** As OS guardadas, a mais nova primeiro. */
  lista: ItemLista[];
  /** A última gravação falhou (armazém cheio ou bloqueado); a próxima que der certo desliga. */
  falhaGuardar: boolean;
  /** A OS que não deu para repor, e por quê; o guardado continua no armazém. */
  naoRepos: { os: string; motivo: string } | null;
  /** A OS guardada espera o KMZ de Áreas Protegidas para ser reposta. */
  esperandoKmz: string | null;
  /** Uma OS está voltando, trocando ou saindo: a faixa não aceita outro clique até acabar. */
  ocupado: boolean;
  /** Ele abriu no passo 2 o projeto de outra OS e o formulário começou do zero para ela. */
  comecouDoZero: { anterior: string; nova: string } | null;
}

export interface GuardarSozinho {
  /** Lê a lista e repõe a OS mais nova (ou fica esperando o KMZ). */
  iniciar(): Promise<void>;
  ler(): RetratoGuardar;
  aoMudar(f: () => void): () => void;
  /** Fecha a obra e zera o formulário; nada guardado é apagado (a OS que não voltou continua em `naoRepos`). */
  comecarOutra(): void;
  /** Guarda a OS aberta e repõe a `os` da lista. */
  trocar(os: string): Promise<void>;
  /** Tira a `os` da lista e do armazém. */
  apagar(os: string): Promise<void>;
}

const MOTIVO_ESTRAGADO = 'O que estava guardado desta OS está estragado e não pôde ser aberto.';
const MOTIVO_NAO_GUARDOU = 'Não consegui guardar a OS que está aberta; ela continua na tela e a outra não foi aberta.';
const MOTIVO_GENERICO = 'Não consegui abrir de novo o que estava guardado desta OS.';
const mensagem = (e: unknown): string => (e instanceof Error && e.message ? e.message : MOTIVO_GENERICO);

export function ligarGuardarSozinho(base: Estado, kit: EstadoKit, a: ArmazemPreenchimento, esperaMs = 1000): GuardarSozinho {
  const ouvintes = new Set<() => void>();
  let continuando: ItemLista | null = null;
  let lista: ItemLista[] = [];
  let falhaGuardar = false;
  let naoRepos: RetratoGuardar['naoRepos'] = null;
  let esperandoKmz: string | null = null;
  // a reposição desta OS desistiu porque o usuário abriu um projeto no meio: se o dele for desta OS,
  // a guardada vai por cima (como a que não voltou); se for de outra, a marca cai
  let sobrePendente: string | null = null;
  // a OS cujo guardado não pode ser regravado pela tela agora
  const protegida = (os: string): boolean => os === naoRepos?.os || os === sobrePendente;

  let relogio: ReturnType<typeof setTimeout> | null = null;
  let suspenso = false;            // dentro de um repor: nada é gravado
  let ocupados = 0;                // reposições, trocas e apagar ainda não terminados

  const retrato = (): RetratoGuardar => ({ continuando, lista, falhaGuardar, naoRepos, esperandoKmz, ocupado: ocupados > 0, comecouDoZero: kit.ler().comecouDoZero });
  let atual: RetratoGuardar = retrato();
  const avisar = () => {
    atual = retrato();
    for (const f of [...ouvintes]) f();
  };

  const parar = () => {
    if (relogio !== null) { clearTimeout(relogio); relogio = null; }
  };
  const agendar = () => {
    parar();
    relogio = setTimeout(() => { relogio = null; void salvarAgora(); }, esperaMs);
  };

  // marca ocupado (e avisa a faixa) do começo ao fim de `f`
  async function ocupar<T>(f: () => Promise<T>): Promise<T> {
    ocupados++;
    avisar();
    try { return await f(); } finally { ocupados--; avisar(); }
  }

  // tudo o que mexe na lista guardada (gravar e apagar) passa por esta fila: um de cada vez
  let cadeia: Promise<unknown> = Promise.resolve();
  const naFila = <T,>(f: () => Promise<T>): Promise<T> => {
    const r = cadeia.then(f);
    cadeia = r.then(() => undefined, () => undefined);
    return r;
  };

  // uma gravação: fotografa, e se há o que guardar grava; devolve false se falhou (e liga falhaGuardar)
  async function uma(): Promise<boolean> {
    let p;
    try { p = await kit.fotografia(); } catch {
      if (!suspenso) { falhaGuardar = true; avisar(); }
      return false;
    }
    if (!p || suspenso) return true;
    // a OS que não voltou: o guardado dela é o que vale, a tela (vazia ou outra) não grava por cima
    if (protegida(p.os)) return true;
    let ok = true;
    try {
      lista = await gravarPreenchimento(a, p);
      continuando = lista.find((i) => i.os === p.os) ?? { os: p.os, guardadoEm: p.guardadoEm };
      falhaGuardar = false;
    } catch {
      falhaGuardar = true;
      ok = false;
    }
    avisar();
    return ok;
  }

  // grava agora. Uma gravação ainda não começada já cobre as mudanças que chegarem até ela começar
  let aguardando: Promise<boolean> | null = null;
  function salvarAgora(): Promise<boolean> {
    parar();
    if (!aguardando) aguardando = naFila(async () => { aguardando = null; return uma(); });
    return aguardando;
  }

  let zeroVisto = kit.ler().comecouDoZero;
  kit.aoMudar(() => {
    // o aviso de "começou do zero" mudou: a faixa redesenha
    if (kit.ler().comecouDoZero !== zeroVisto) { zeroVisto = kit.ler().comecouDoZero; avisar(); }
    if (suspenso) return;
    agendar();
  });

  // abre a guardada sem gravar nada durante a reposição; roda dentro da fila (uma gravação em andamento termina antes).
  // 'carga': a da carga da página, que não entra se o usuário já abriu um projeto.
  // 'sobre': a OS que não voltou, posta por cima do projeto dela que o usuário acabou de abrir no passo 2.
  async function reporDe(os: string, modo: 'carga' | 'troca' | 'sobre' = 'troca'): Promise<void> {
    suspenso = true;
    parar();
    let desistiu = false;
    try {
      if (modo === 'carga' && base.ler().projeto) return;
      // o projeto que ele abriu (só no 'sobre'); se já não é o da OS, não há o que repor
      const r = base.ler();
      const aberto = base.projetoAberto();
      if (modo === 'sobre' && (!protegida(os) || r.projeto?.os !== os || !aberto)) return;
      const pedidoAntes = base.pedidoProjeto();
      const g = await lerPreenchimento(a, os);
      // o usuário abriu (ou está abrindo) um projeto enquanto o guardado era lido: vale o dele, como na desistência do repor
      if (modo === 'carga' && (base.ler().projeto || base.ler().ocupado || base.pedidoProjeto() !== pedidoAntes)) {
        desistiu = true;
        sobrePendente = os;
        continuando = null;
        return;
      }
      if (!g) {
        naoRepos = { os, motivo: MOTIVO_ESTRAGADO };
        continuando = null;
        return;
      }
      const p = modo === 'sobre' && r.projeto && aberto ? { ...g, projeto: { nome: r.projeto.nome, bytes: aberto.bytes } } : g;
      try {
        await kit.repor(p);
        naoRepos = null;
        sobrePendente = null;
        continuando = lista.find((i) => i.os === os) ?? { os, guardadoEm: g.guardadoEm };
      } catch (e) {
        continuando = null;
        if (e instanceof ReposicaoDesistida) {
          // o usuário abriu o projeto dele no meio: vale o dele, a guardada fica como estava (verSobre decide quando o dele entrar)
          desistiu = true;
          sobrePendente = os;
        } else {
          naoRepos = { os, motivo: mensagem(e) };
          sobrePendente = null;
        }
      }
    } finally {
      parar();
      suspenso = false;
      // as mudanças do projeto dele chegaram com a gravação parada: guarda o que ele abriu
      if (desistiu) agendar();
      avisar();
      verSobre();
    }
  }

  // a OS que não voltou e o usuário abriu o projeto dela no passo 2: repõe o guardado por cima desse projeto (uma vez por projeto aberto)
  let tentado: Projeto | null = null;
  function verSobre() {
    const r = base.ler();
    if (suspenso || r.ocupado) return;
    // o projeto que ele abriu depois da desistência é de outra OS (ou não abriu): nada a pôr por cima
    if (sobrePendente !== null && r.projeto?.os !== sobrePendente) sobrePendente = null;
    if (!r.projeto || !protegida(r.projeto.os) || r.projeto === tentado) return;
    const os = r.projeto.os;
    tentado = r.projeto;
    void ocupar(() => naFila(() => reporDe(os, 'sobre')));
  }

  base.aoMudar(() => {
    verSobre();
    const os = esperandoKmz;
    if (os === null || suspenso) return;
    const r = base.ler();
    if (!r.base) return;
    esperandoKmz = null;
    // quem já abriu um projeto enquanto o KMZ não vinha está trabalhando: não se repõe por cima
    if (r.projeto) { avisar(); return; }
    void ocupar(() => naFila(() => reporDe(os, 'carga')));
  });

  return {
    async iniciar() {
      try { lista = await listaPreenchimentos(a); } catch { lista = []; }
      const nova = lista[0];
      if (!nova) { avisar(); return; }
      if (!base.ler().base) { esperandoKmz = nova.os; avisar(); return; }
      // o usuário já abriu um projeto: está trabalhando, não se repõe por cima
      if (base.ler().projeto) { avisar(); return; }
      await ocupar(() => naFila(() => reporDe(nova.os, 'carga')));
    },

    ler: () => atual,
    aoMudar(f) {
      ouvintes.add(f);
      return () => { ouvintes.delete(f); };
    },

    comecarOutra() {
      parar();
      kit.comecarOutra();
      continuando = null;
      // naoRepos fica: a OS que não voltou continua protegida até voltar ou ele apagar
      sobrePendente = null;
      esperandoKmz = null;
      avisar();
    },

    // a troca inteira (guardar a atual e repor a outra) é um passo só da fila: um segundo trocar espera este acabar
    trocar(os) {
      parar();
      return ocupar(() => naFila(async () => {
        parar();
        // se a atual não ficou guardada, ela continua na tela: repor apagaria o que não foi salvo
        if (!(await uma())) throw new Error(MOTIVO_NAO_GUARDOU);
        esperandoKmz = null;
        await reporDe(os);
      }));
    },

    apagar(os) {
      return ocupar(() => naFila(async () => {
        lista = await apagarPreenchimento(a, os);
        if (continuando?.os === os) continuando = null;
        if (naoRepos?.os === os) naoRepos = null;
        if (sobrePendente === os) sobrePendente = null;
        if (esperandoKmz === os) esperandoKmz = null;
      }));
    },
  };
}
