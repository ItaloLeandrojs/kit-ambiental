// Passo 6b da tela (Planta): as folhas com a escala, os avisos, o logo da Enel e o botão do pacote da planta.
// Segue o jeito de painel-kit.ts: este arquivo só desenha o corpo do passo e guarda o que é da tela (erro, "baixando...").
// Nada sai do navegador: o pacote é montado aqui mesmo.
import { lerImagem } from '../nucleo/docx.ts';
import { romano } from '../nucleo/planta-interferencias.ts';
import type { Folha } from '../nucleo/planta-folhas.ts';
import type { Aviso } from '../nucleo/tipos.ts';
import { LEIA_ME_PLANTA, TEXTOS_PAINEL_PLANTA as T } from '../regras/textos-planta.ts';
import type { EstadoKit, RetratoKit } from './estado-kit.ts';
import type { Retrato } from './estado.ts';
import { botaoTrocar, h, lerBytes, type Filho } from './painel.ts';

const TIPO_ZIP = 'application/zip';
const mensagem = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** "1:5.000", com o ponto de milhar do Brasil. */
export const escalaTexto = (escala: number): string => `1:${escala.toLocaleString('pt-BR')}`;

const listaDe = (nomes: string[]): string => (nomes.length <= 1 ? (nomes[0] ?? '') : `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}`);

/** "Folha 1: geral, 1:5.000" ou "Folha 2: detalhe, 1:1.000, interferências I e II". */
export function textoDaFolha(f: Folha): string {
  const escala = escalaTexto(f.escala);
  const n = String(f.numero);
  if (!f.detalhe) return T.folhaGeral.replace('{n}', n).replace('{escala}', escala);
  if (f.interferencias.length === 0) return T.folhaDetalheSemInterf.replace('{n}', n).replace('{escala}', escala);
  const modelo = f.interferencias.length === 1 ? T.interferencia : T.interferencias;
  const interf = modelo.replace('{lista}', listaDe(f.interferencias.map(romano)));
  return T.folhaDetalhe.replace('{n}', n).replace('{escala}', escala).replace('{interf}', interf);
}

export interface DepsPassoPlanta {
  kit: EstadoKit;
  redesenhar(): void;
  salvar(nome: string, conteudo: Uint8Array | string, tipo: string): void;
  /** Os mesmos vermelhos que tiram a assinatura do memorial: com eles a planta sai sem a assinatura. */
  vermelhos(r: Retrato, k: RetratoKit): Aviso[];
  avisoKit(a: Aviso): HTMLElement;
  urlDe(bytes: Uint8Array, tipo: string): string | null;
}

export interface PassoPlanta {
  corpo(r: Retrato, k: RetratoKit, os: string): Filho[];
  legenda(k: RetratoKit): string;
  /** Outro projeto ou outro caso: o que a tela guardou da planta de antes sai. */
  zerar(): void;
}

export function criarPassoPlanta(d: DepsPassoPlanta): PassoPlanta {
  let ocupado = false;
  let erro: string | null = null;
  let erroLogo: string | null = null;
  let feito: string | null = null;
  // os avisos do pacote baixado (têm o das folhas de continuação, que a prévia não sabe); valem enquanto nada mudou
  let doPacote: { avisos: Aviso[]; folhas: Folha[]; dados: RetratoKit['dados']; logo: RetratoKit['logoEnel']; rt: RetratoKit['rt'] } | null = null;

  const baixar = (k: RetratoKit) => {
    if (ocupado) return;
    ocupado = true; erro = null; feito = null;
    d.redesenhar();
    d.kit.baixarPlanta().then(
      (p) => {
        d.salvar(p.nome, p.bytes, TIPO_ZIP);
        feito = T.feito.replace('{nome}', p.nome);
        const atual = d.kit.ler();
        doPacote = { avisos: p.avisos, folhas: atual.planta?.folhas ?? k.planta?.folhas ?? [], dados: atual.dados, logo: atual.logoEnel, rt: atual.rt };
      },
      (e: unknown) => { erro = mensagem(e); },
    ).finally(() => { ocupado = false; d.redesenhar(); });
  };

  const lerLogo = (f: File) => void lerBytes(f).then((b) => {
    const img = lerImagem(b);
    if (!img) { erroLogo = T.logoInvalido; d.redesenhar(); return; }
    erroLogo = null;
    void d.kit.guardarLogoEnel(img);
  });

  function logo(k: RetratoKit): HTMLElement {
    const l = k.logoEnel;
    const url = l ? d.urlDe(l.bytes, l.tipo === 'png' ? 'image/png' : 'image/jpeg') : null;
    return h('div', { class: 'arquivo' },
      h('div', {},
        h('div', { class: 'nome' }, T.logoTitulo),
        h('div', { class: 'det' }, l ? T.logoCom.replace('{tipo}', l.tipo === 'png' ? 'PNG' : 'JPG').replace('{largura}', String(l.largura)).replace('{altura}', String(l.altura)) : T.logoSem),
        l && url ? h('div', { class: 'assin folga' }, h('img', { src: url, alt: T.logoAlt })) : null,
        h('p', { class: 'ajuda folga' }, T.logoAjuda)),
      h('div', { class: 'acoes' },
        botaoTrocar('.png,.jpg,.jpeg', lerLogo, 'Escolher a imagem PNG ou JPG do logo da Enel', l ? 'trocar' : 'escolher'),
        l ? h('button', { type: 'button', class: 'link', 'aria-label': 'apagar o logo da Enel guardado', onclick: () => void d.kit.guardarLogoEnel(null) }, 'apagar') : null));
  }

  return {
    zerar() { erro = null; erroLogo = null; feito = null; doPacote = null; ocupado = false; },

    legenda(k) {
      if (!k.planta) return 'depois das APPs e das árvores';
      const n = k.planta.folhas.length;
      return `${n} ${n === 1 ? 'folha' : 'folhas'} · ${k.logoEnel ? 'com logo da Enel' : 'sem logo da Enel'}`;
    },

    corpo(r, k, os) {
      const p = k.planta;
      const vermelho = d.vermelhos(r, k).length > 0;
      const valido = !!doPacote && !!p && doPacote.folhas === p.folhas && doPacote.dados === k.dados && doPacote.logo === k.logoEnel && doPacote.rt === k.rt;
      const avisos: Aviso[] = [...(p?.avisos ?? [])];
      if (valido) for (const a of doPacote!.avisos) if (!avisos.some((x) => x.codigo === a.codigo)) avisos.push(a);
      const passos = LEIA_ME_PLANTA.passos.map((t) => t.replaceAll('{os}', os));
      return [
        h('h3', { class: 'sub' }, T.folhas),
        p && p.folhas.length
          ? h('ul', { class: 'folhas-lista' }, ...p.folhas.map((f) => h('li', {}, textoDaFolha(f))))
          : h('p', { class: 'amarelo-txt', role: 'status' }, T.semFolhas),
        p && p.folhas.length ? h('p', { class: 'ajuda' }, T.maisFolhas, ' ', T.noMapa) : null,
        avisos.length ? h('h3', { class: 'sub' }, T.avisos) : null,
        ...avisos.map((a) => d.avisoKit(a)),
        logo(k),
        erroLogo ? h('p', { class: 'erro', role: 'alert' }, erroLogo) : null,
        vermelho ? h('p', { class: 'amarelo-txt', role: 'status' }, T.semAssinaturaVermelho) : null,
        erro ? h('p', { class: 'erro', role: 'alert' }, erro) : null,
        feito ? h('p', { class: 'ok', role: 'status' }, feito) : null,
        h('div', { class: 'baixa' },
          h('span', { class: 'nome' }, 'Pacote da planta'),
          h('button', {
            type: 'button', class: 'botao forte grande', 'data-foco': 'planta:baixar', disabled: !p || p.folhas.length === 0 || ocupado,
            'aria-busy': ocupado ? 'true' : undefined, onclick: () => baixar(k),
          }, ocupado ? T.baixando : T.botao),
          h('code', {}, `${os} PLANTA.zip`)),
        h('h3', { class: 'sub' }, T.passosTitulo),
        h('ol', { class: 'passos-planta' }, ...passos.map((t) => h('li', {}, t))),
        h('p', { class: 'ajuda' }, T.campoChave),
      ];
    },
  };
}
