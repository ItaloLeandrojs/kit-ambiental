// O pacote da planta: `<OS> PLANTA.zip`, com tudo numa pasta `<OS> PLANTA/`: o projeto do QGIS (`.qgz`, um zip só com
// o `.qgs`), as camadas em GeoJSON, os logos e a assinatura (quando houver), o DXF que referencia as imagens das
// folhas e o LEIA-ME. O QGIS do cadista abre o projeto, busca a foto e exporta o PDF e as imagens.
import type { Aviso } from './tipos.ts';
import { montarZip, type ArquivoZip } from './zip.ts';
import { avisosCamadas, camadasDaPlanta } from './planta-camadas.ts';
import { gravarDxfPlanta, osNoArquivo } from './planta-dxf.ts';
import { arquivoDaImagem, preencherModelo, semExpressao, temAssinatura } from './planta-qgis.ts';
import { montarPlanta, type EntradaPlanta, type Planta } from './planta-textos.ts';
import { LEIA_ME_PLANTA as L } from '../regras/textos-planta.ts';

const enc = new TextEncoder();

function leiaMe(os: string, comImagens: boolean): string {
  const troca = (s: string): string => s.replaceAll('{os}', os);
  const passos = [...L.passos.slice(0, 3), comImagens ? L.passos[3] : L.passo4SemImagens];
  return [troca(L.titulo), '', ...passos.map((p, i) => `${i + 1}. ${troca(p)}`), ''].join('\r\n');
}

// os avisos da planta e os das camadas, sem repetir o mesmo código
function juntarAvisos(...listas: Aviso[][]): Aviso[] {
  const saida: Aviso[] = [];
  for (const a of listas.flat()) if (!saida.some((x) => x.codigo === a.codigo)) saida.push(a);
  return saida;
}

/**
 * Monta o pacote da planta. `modelo` é o texto de `src/planta/modelo.qgs`; `estados`, a malha de `public/base/estados.json`
 * já lida. `comImagens: false` é o plano B (DXF só com os contornos; o LEIA-ME manda inserir as imagens).
 * A planta devolvida leva também os avisos das camadas (`avisosCamadas`), que `montarPlanta` não conhece.
 */
export function montarPacotePlanta(e: EntradaPlanta, modelo: string, estados: unknown, comImagens: boolean): { nome: string; bytes: Uint8Array; planta: Planta } {
  const p = montarPlanta(e);
  const cs = camadasDaPlanta(e, p, estados);
  const qgs = preencherModelo(modelo, e, p, cs);
  const os = osNoArquivo(e.os);
  const pasta = `${os} PLANTA`;

  const arquivos: ArquivoZip[] = [];
  const vistos = new Set<string>();
  const poe = (nome: string, bytes: Uint8Array): void => {
    const caminho = `${pasta}/${nome}`;
    if (vistos.has(caminho.toLowerCase())) throw new Error(`Nome de arquivo repetido no pacote da planta: ${caminho}`);
    vistos.add(caminho.toLowerCase());
    arquivos.push({ caminho, bytes });
  };

  poe(`${pasta}.qgz`, montarZip([{ caminho: `${pasta}.qgs`, bytes: enc.encode(qgs) }]));
  // o projeto cita cada camada com o "[%" trocado: o arquivo vai com o mesmo nome
  for (const c of cs) poe(semExpressao(c.arquivo), enc.encode(c.texto));
  if (e.empresa.logo) poe(arquivoDaImagem('logo-empresa', e.empresa.logo), e.empresa.logo.bytes);
  if (e.logoEnel) poe(arquivoDaImagem('logo-enel', e.logoEnel), e.logoEnel.bytes);
  if (temAssinatura(e)) poe('assinatura.png', e.rt.assinatura!.bytes);
  poe(`${os} PLANTA GEORREFERENCIADA.dxf`, gravarDxfPlanta(e.os, p.folhas.length, comImagens));
  poe('LEIA-ME.txt', enc.encode(leiaMe(os, comImagens)));

  return { nome: `${pasta}.zip`, bytes: montarZip(arquivos), planta: { ...p, avisos: juntarAvisos(p.avisos, avisosCamadas(e)) } };
}
