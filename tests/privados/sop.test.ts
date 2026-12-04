// Prova da ocupação SOP com as 3 obras reais enviadas. Os valores esperados (rodovia, km, postes, medidas do processo
// enviado) ficam em casos-privados/sop/<obra>/prova.json, fora do repositório: aqui só as regras da comparação.
// O que o site ainda não alcança fica em it.fails (campo "falha" do prova.json, com a causa): quando passar, o teste avisa.
import { beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRIVADOS } from './caminhos.ts';
import { carregarObra, lerProva, MALHA_SOP, OBRAS, type Obra } from './sop-obras.ts';
import { lerMalha, type Malha } from '../../src/nucleo/faixa.ts';
import { ocupacoesSop, postesNaFaixa, type OcupacaoSop, type PosteSop } from '../../src/nucleo/sop.ts';

const SOP = join(PRIVADOS, 'sop');
const pronto = existsSync(MALHA_SOP) && OBRAS.every((c) => existsSync(join(SOP, c, 'prova.json')));

describe.skipIf(!pronto)('SOP: as 3 obras enviadas', () => {
  let malha: Malha;
  const ocs = new Map<Obra, OcupacaoSop[]>();
  beforeAll(() => {
    malha = lerMalha(new Uint8Array(readFileSync(MALHA_SOP)), 'SOP.kmz');
    for (const c of OBRAS) { const ob = carregarObra(c); ocs.set(c, ocupacoesSop(ob.rede, malha, ob.correcao, ob.pista)); }
  }, 300_000);
  const uma = (c: Obra): OcupacaoSop => { const l = ocs.get(c)!; expect(l).toHaveLength(1); return l[0]; };
  const postesDe = (c: Obra): PosteSop[] => {
    const ob = carregarObra(c);
    return postesNaFaixa(ob.rede, uma(c), ob.prova.plataforma).postes;
  };

  for (const c of pronto ? OBRAS : []) {
    const e = lerProva(c).esperado;

    // o DXF original pode desenhar a rede nova como existente (sem etiqueta (1)): o projetista marca o vão na tela
    it(`${c}: rodovia, tipo, tensão e lado como no processo enviado; vãos marcados na tela`, () => {
      expect(carregarObra(c).marcados).toHaveLength(e.marcados);
      const o = uma(c);
      expect([o.rodovia, o.tipo, o.tensao]).toEqual([e.rodovia, e.tipo, e.tensao]);
      if (e.lado) expect(o.lado).toBe(e.lado);
    });
    it(`${c}: km pela malha`, () => {
      const o = uma(c);
      expect(Math.abs(o.kmIni - e.kmIni)).toBeLessThanOrEqual(e.tolKm);
      if (e.kmFim !== undefined) expect(Math.abs(o.kmFim - e.kmFim)).toBeLessThanOrEqual(e.tolKm);
    });
    it(`${c}: amarelo SOP_KM_DIVERGE só quando o km da tabela usado no processo fica longe do km da malha`, () => {
      expect(uma(c).avisos.filter((a) => a.codigo === 'SOP_KM_DIVERGE').map((a) => a.nivel)).toEqual(e.kmDiverge ? ['amarelo'] : []);
    });
    // R12: pista do CAD quando o DXF tem os 2 bordos perto do eixo; senão malha com o amarelo
    it(`${c}: de onde vem a medida (pista do CAD ou malha SOP)`, () => {
      const o = uma(c);
      expect(o.medida).toBe(e.medida);
      const amarelo = o.avisos.filter((a) => a.codigo === 'SOP_PISTA_PELA_MALHA').map((a) => a.nivel);
      expect(amarelo).toEqual(e.medida === 'malha SOP' ? ['amarelo'] : []);
    });
    (e.metrosEnviado.falha ? it.fails : it)(`${c}: metros dentro da faixa como no processo enviado`, () => {
      expect(Math.abs(uma(c).metros - e.metrosEnviado.valor)).toBeLessThanOrEqual(e.metrosEnviado.tol);
    });
    if (e.metrosSite !== undefined) {
      it(`${c}: metros que o site mede hoje (ver a causa da diferença no prova.json)`, () => {
        expect(uma(c).metros).toBeCloseTo(e.metrosSite!, 1);
      });
    }
    if (e.metrosMalha !== undefined) {
      it(`${c}: sem a pista do CAD, metros pelo eixo da malha`, () => {
        const ob = carregarObra(c);
        expect(ocupacoesSop(ob.rede, malha, ob.correcao)[0].metros).toBeCloseTo(e.metrosMalha!, 1);
      });
    }
    // R11: só os postes das pontas dos vãos da ocupação, na ordem da relação enviada. Os nomes foram dados pelo
    // projetista (o site usa os do DXF): a prova confere o ponto (a relação enviada arredonda ao metro) e o lado
    it(`${c}: postes da ocupação na ordem da relação enviada`, () => {
      const postes = postesDe(c);
      expect(postes).toHaveLength(e.postes.length);
      e.postes.forEach(([x, y, lado], i) => {
        expect(Math.hypot(postes[i].poste.ponto[0] - x, postes[i].poste.ponto[1] - y)).toBeLessThanOrEqual(2);
        expect(postes[i].lado).toBe(lado);
      });
      if (e.novos) expect(postes.map((p) => p.poste.novo)).toEqual(e.novos);
      for (const i of e.foraDaFaixa ?? []) expect(postes[i].situacao).toContain('(FORA DA FAIXA)');
    });
    if (e.distBordo) {
      it(`${c}: distância dos postes ao bordo como na relação enviada`, () => {
        const postes = postesDe(c);
        for (const [i, valor, tol] of e.distBordo!) expect(Math.abs(postes[i].distBordo! - valor), `poste ${i}`).toBeLessThanOrEqual(tol);
      });
    }
    if (e.original) {
      // o DXF de antes da correção do projetista: o site pega o poste perto demais da pista (vermelho da NT 01.1)
      it(`${c}: no DXF de antes da correção, o poste fica a menos de 3 m e sai o vermelho`, () => {
        const ob = carregarObra(c, e.original!.dxf);
        const [o] = ocupacoesSop(ob.rede, malha, ob.correcao, ob.pista);
        expect(o.medida).toBe('pista do CAD');
        const { postes, avisos } = postesNaFaixa(ob.rede, o, ob.prova.plataforma);
        expect(Math.abs(postes[e.original!.poste].distBordo! - e.original!.distBordo)).toBeLessThanOrEqual(e.original!.tol);
        expect(avisos.some((a) => a.codigo === 'SOP_POSTE_PERTO' && a.nivel === 'vermelho' && a.texto.includes(postes[e.original!.poste].nome))).toBe(true);
      }, 120_000);
    }
  }
});
