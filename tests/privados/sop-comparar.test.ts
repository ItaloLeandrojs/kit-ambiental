// Compara o que o núcleo da SOP gera (relação, quadro, KML, e-mail e requerimento) com o processo enviado de cada obra
// real. Não reprova nada: escreve as diferenças em casos-privados/sop/comparacao.txt (fora do repositório) para o
// relatório. Nada de obra real escrito aqui: a OS sai do nome dos arquivos enviados.
import { beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRIVADOS } from './caminhos.ts';
import { carregarObra, MALHA_SOP, OBRAS, type ObraCarregada } from './sop-obras.ts';
import { lerMalha, type Malha } from '../../src/nucleo/faixa.ts';
import { ocupacoesSop, postesNaFaixa, type OcupacaoSop } from '../../src/nucleo/sop.ts';
import { abrirXlsx, lerCelulas } from '../../src/nucleo/xlsx.ts';
import { lerXls } from '../../src/nucleo/xls.ts';
import { textoDoDocx } from '../../src/nucleo/docx.ts';
import { quadroDistribuicao, relacaoDosPostes } from '../../src/nucleo/sop-planilhas.ts';
import { emailConsulta, kmlOcupacao } from '../../src/nucleo/sop-kml.ts';
import { preencherRequerimento, type DadosRequerimento } from '../../src/nucleo/requerimento.ts';
import { TEXTO_TIPO } from '../../src/regras/sop.ts';

const SOP = join(PRIVADOS, 'sop');
const RAIZ = join(import.meta.dirname, '..', '..');
const arquivo = (pasta: string, teste: (n: string) => boolean): Uint8Array | null => {
  const n = readdirSync(pasta).find(teste);
  return n ? new Uint8Array(readFileSync(join(pasta, n))) : null;
};
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const celulasXlsx = (bytes: Uint8Array): Map<string, string> => { const p = abrirXlsx(bytes); return lerCelulas(p, p.abas[0].nome); };
const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
function celulasXls(bytes: Uint8Array): Map<string, string> {
  const m = new Map<string, string>();
  lerXls(bytes).forEach((linha, l) => linha.forEach((v, c) => { if (v !== null && String(v).trim() !== '') m.set(`${LETRAS[c]}${l + 1}`, String(v)); }));
  return m;
}
function diferencas(enviado: Map<string, string>, gerado: Map<string, string>): string[] {
  const r: string[] = [];
  const chaves = [...new Set([...enviado.keys(), ...gerado.keys()])].sort((a, b) => {
    const la = Number(a.replace(/\D/g, '')), lb = Number(b.replace(/\D/g, ''));
    return la - lb || a.localeCompare(b);
  });
  for (const k of chaves) {
    const e = (enviado.get(k) ?? '').trim(), g = (gerado.get(k) ?? '').trim();
    if (e === g) continue;
    const ne = Number(e.replace(',', '.')), ng = Number(g.replace(',', '.'));
    if (e !== '' && g !== '' && Number.isFinite(ne) && Number.isFinite(ng) && Math.abs(ne - ng) < 0.005) continue;
    r.push(`  ${k}: enviado "${e}" | gerado "${g}"`);
  }
  return r;
}
const nomesKml = (k: string): string[] => [...k.matchAll(/<name>([^<]*)<\/name>/g)].map((m) => m[1]);
const descricoesKml = (k: string): string[] => [...k.matchAll(/<description>([^<]*)<\/description>/g)].map((m) => m[1]).filter((d) => d.trim() !== '');

// dados do requerimento enviado (data, município, projetista), como no requerimento.test.ts privado
function dadosDoEnviado(texto: string, o: OcupacaoSop): DadosRequerimento {
  const data = texto.match(/Fortaleza, (\d+) de (\S+) de (\d{4})/)!;
  const mes = MESES.indexOf(data[2]) + 1;
  const mun = texto.match(/no Município: (.+?) no KM/)!;
  const tel = texto.match(/Telefone: (\S+)\s+E-mail: (\S+)/)!;
  const nome = texto.match(/Dados do projetista: (.+)/)!;
  return {
    data: `${data[3]}-${String(mes).padStart(2, '0')}-${data[1].padStart(2, '0')}`, o, municipio: mun[1].trim(),
    projetista: { nome: nome[1].trim(), telefone: tel[1], email: tel[2] },
  };
}

describe.skipIf(!existsSync(MALHA_SOP) || OBRAS.some((c) => !existsSync(join(SOP, c))))('SOP: o gerado comparado com o enviado', () => {
  let malha: Malha;
  beforeAll(() => { malha = lerMalha(new Uint8Array(readFileSync(MALHA_SOP)), 'SOP.kmz'); }, 180_000);

  it('escreve as diferenças das 3 obras', () => {
    const saida: string[] = [];
    const modeloRelacao = new Uint8Array(readFileSync(join(RAIZ, 'public', 'modelos', 'sop-relacao-postes.xlsx')));
    const modeloQuadro = new Uint8Array(readFileSync(join(RAIZ, 'public', 'modelos', 'sop-quadro.xlsx')));
    const modeloReq = arquivo(join(SOP, 'obra-travessia'), (n) => n.startsWith('1.REQUERIMENTO') && n.endsWith('.docx'))!;
    for (const caso of OBRAS) {
      const pasta = join(SOP, caso);
      const ob: ObraCarregada = carregarObra(caso);
      const os = readdirSync(pasta).find((n) => n.endsWith('_RELAÇÃO DOS POSTES.xlsx'))!.split('_')[0];
      saida.push(`===== ${caso}`);
      const ocs = ocupacoesSop(ob.rede, malha, ob.correcao, ob.pista);
      if (ocs.length === 0) { saida.push('  nenhuma ocupação SOP'); continue; }
      const o = ocs[0];
      const { postes, avisos } = postesNaFaixa(ob.rede, o, ob.prova.plataforma);
      saida.push(`  ocupação: ${o.rodovia} ${o.tipo} ${o.tensao} lado ${o.lado} ${o.metros.toFixed(2)} m km ${o.kmIni.toFixed(3)} a ${o.kmFim.toFixed(3)}`);
      saida.push(`  postes: ${postes.map((p) => `${p.nome} ${p.situacao} ${p.lado} (${p.poste.ponto.map(Math.round).join(',')}) ${p.distBordo ?? '-'}`).join(' | ') || 'nenhum'}`);
      saida.push(`  avisos: ${[...o.avisos, ...avisos].map((a) => `${a.nivel} ${a.codigo}`).join(', ') || 'nenhum'}`);

      saida.push('-- relação dos postes (xlsx, célula a célula)');
      const relEnv = arquivo(pasta, (n) => n.endsWith('_RELAÇÃO DOS POSTES.xlsx'))!;
      const relGer = relacaoDosPostes(modeloRelacao, o, postes);
      saida.push(...(diferencas(celulasXlsx(relEnv), celulasXlsx(relGer)).map((l) => l.replaceAll(os, '<OS>'))));

      saida.push('-- quadro de distribuição (enviado .xls, gerado .xlsx)');
      const quaEnv = arquivo(pasta, (n) => n.includes('QUADRO DE DISTRIBUI') && n.endsWith('.xls'))!;
      try {
        const quaGer = quadroDistribuicao(modeloQuadro, o, postes);
        saida.push(...diferencas(celulasXls(quaEnv), celulasXlsx(quaGer)));
      } catch (e) {
        saida.push(`  não gerado: ${(e as Error).message}`);
        saida.push(`  enviado linha 6: ${[...celulasXls(quaEnv)].filter(([k]) => /^[A-J]6$/.test(k)).map(([k, v]) => `${k}=${v}`).join(' ')}`);
      }

      saida.push('-- KML (nomes e descrições)');
      const kmlEnv = new TextDecoder().decode(arquivo(pasta, (n) => n.startsWith('KML OS') && n.endsWith('.kml'))!);
      const kmlGer = kmlOcupacao(os, o, postes);
      saida.push(`  enviado nomes: ${nomesKml(kmlEnv).join(' / ')}`.replaceAll(os, '<OS>'));
      saida.push(`  gerado  nomes: ${nomesKml(kmlGer).join(' / ')}`.replaceAll(os, '<OS>'));
      saida.push(`  enviado descrições: ${descricoesKml(kmlEnv).join(' / ')}`);
      saida.push(`  gerado  descrições: ${descricoesKml(kmlGer).join(' / ')}`);

      saida.push('-- requerimento (parágrafo a parágrafo; modelo = requerimento enviado da obra-travessia)');
      const reqEnv = textoDoDocx(arquivo(pasta, (n) => n.startsWith('1.REQUERIMENTO') && n.endsWith('.docx'))!);
      const dados = dadosDoEnviado(reqEnv, o);
      const req = preencherRequerimento(modeloReq, dados);
      const ger = textoDoDocx(req.bytes).split('\n'), env = reqEnv.split('\n');
      for (let i = 0; i < Math.max(ger.length, env.length); i++) {
        if ((ger[i] ?? '').trim() !== (env[i] ?? '').trim()) saida.push(`  § ${i + 1}: enviado "${env[i] ?? ''}" | gerado "${ger[i] ?? ''}"`.replaceAll(os, '<OS>'));
      }
      if (req.avisos.length) saida.push(`  avisos: ${req.avisos.map((a) => a.codigo).join(', ')}`);

      saida.push('-- e-mail de consulta (não há o enviado para comparar)');
      const em = emailConsulta(o, dados.municipio, dados.projetista, 'EMPRESA EXEMPLO');
      saida.push(`  assunto: ${em.assunto}`);
      saida.push(...em.corpo.split('\n').filter((l) => /Trecho|marco/.test(l)).map((l) => `  ${l}`));
      expect(TEXTO_TIPO[o.tipo]).toBeTruthy();
    }
    writeFileSync(join(SOP, 'comparacao.txt'), saida.join('\n') + '\n', 'utf-8');
  }, 300_000);
});
