import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRIVADOS } from './caminhos.ts';
import { abrirZip } from '../../src/nucleo/zip.ts';
import { textoDoDocx } from '../../src/nucleo/docx.ts';
import { preencherRequerimento, type DadosRequerimento } from '../../src/nucleo/requerimento.ts';
import type { OcupacaoSop, TipoOcupacao } from '../../src/nucleo/sop.ts';
import { TEXTO_TIPO } from '../../src/regras/sop.ts';

const SOP = join(PRIVADOS, 'sop');
const requerimento = (obra: string): Uint8Array => {
  const pasta = join(SOP, obra);
  const nome = readdirSync(pasta).find((n) => n.startsWith('1.REQUERIMENTO') && n.endsWith('.docx'))!;
  return new Uint8Array(readFileSync(join(pasta, nome)));
};
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

// Os dados da obra saem do requerimento enviado (nada de obra real escrito aqui).
function dadosDoEnviado(texto: string): DadosRequerimento {
  const data = texto.match(/Fortaleza, (\d+) de (\S+) de (\d{4})/)!;
  const mes = MESES.indexOf(data[2]) + 1;
  const ped = texto.match(/implantação de REDE (BAIXA|MÉDIA) TENSÃO na faixa de domínio da rodovia (CE-\d+) no Município: (.+?) no KM ([\d.]+)(?: ao KM ([\d.]+))?\./)!;
  const obs = texto.match(/croqui de localização em anexo - (.+)/)!;
  const tipo = (Object.keys(TEXTO_TIPO) as TipoOcupacao[]).find((k) => TEXTO_TIPO[k] === obs[1].trim())!;
  const tel = texto.match(/Telefone: (\S+)\s+E-mail: (\S+)/)!;
  const nome = texto.match(/Dados do projetista: (.+)/)!;
  const o = {
    rodovia: ped[2], tensao: ped[1] === 'BAIXA' ? 'BT' : 'MT', kmIni: Number(ped[4]), kmFim: Number(ped[5] ?? ped[4]), tipo,
  } as OcupacaoSop;
  return {
    data: `${data[3]}-${String(mes).padStart(2, '0')}-${data[1].padStart(2, '0')}`, o, municipio: ped[3].trim(),
    projetista: { nome: nome[1].trim(), telefone: tel[1], email: tel[2] },
  };
}

describe.skipIf(!existsSync(join(SOP, 'obra-travessia')) || !existsSync(join(SOP, 'obra-paralelismo')))('requerimento real', () => {
  it('o modelo da obra-travessia preenchido com a obra-paralelismo dá o requerimento enviado dela', () => {
    const enviado = textoDoDocx(requerimento('obra-paralelismo'));
    const d = dadosDoEnviado(enviado);
    expect(d.o.tipo).toBe('paralelismo');
    const modelo = requerimento('obra-travessia');
    const { bytes, avisos } = preencherRequerimento(modelo, d);
    expect(avisos).toEqual([]);
    expect(textoDoDocx(bytes).split('\n')).toEqual(enviado.split('\n'));
    // fora o document.xml, tudo passa intacto
    const antes = abrirZip(modelo);
    const depois = abrirZip(bytes);
    expect(depois.map((a) => a.caminho)).toEqual(antes.map((a) => a.caminho));
    for (const a of antes) if (a.caminho !== 'word/document.xml') expect(depois.find((x) => x.caminho === a.caminho)!.bytes, a.caminho).toEqual(a.bytes);
  });

  it('os 3 enviados servem de modelo sem aviso', () => {
    for (const obra of ['obra-travessia', 'obra-paralelismo', 'obra-transversal']) {
      if (!existsSync(join(SOP, obra))) continue;
      const m = requerimento(obra);
      const { avisos } = preencherRequerimento(m, dadosDoEnviado(textoDoDocx(m)));
      expect(avisos, obra).toEqual([]);
    }
  });
});
