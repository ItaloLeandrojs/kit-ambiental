// Foto da leitura da rede: grava, para cada DXF, os vãos que o site propõe, para comparar antes e depois de uma mudança.
// Uso: node scripts/foto-rede.ts <pasta-ou-dxf>... --saida <arquivo.json>
//      node scripts/foto-rede.ts --comparar antes.json depois.json
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { lerDxfGeometria } from '../src/nucleo/dxf.ts';
import { metrosDoVao, proporRedeDxf } from '../src/nucleo/rede.ts';

interface VaoFoto { id: string; camada: string; tipo: string | null; situacao: string; metros: number }
interface Foto { [arquivo: string]: { vaos: VaoFoto[]; postesNovos: number } }

const arredonda = (n: number) => Math.round(n * 10) / 10;

function listarDxfs(entradas: string[]): string[] {
  const out: string[] = [];
  for (const e of entradas) {
    if (statSync(e).isDirectory()) {
      for (const f of readdirSync(e).sort()) if (f.toLowerCase().endsWith('.dxf')) out.push(join(e, f));
    } else out.push(e);
  }
  return out;
}

function tirarFoto(entradas: string[], saida: string) {
  const arquivos = listarDxfs(entradas);
  const foto: Foto = {};
  const pastaDe = (c: string) => basename(join(c, '..'));
  for (const c of arquivos) {
    // chave = nome do arquivo; se dois arquivos têm o mesmo nome, entra o nome da pasta na frente
    const repetido = arquivos.filter((o) => basename(o) === basename(c)).length > 1;
    const chave = repetido ? `${pastaDe(c)}/${basename(c)}` : basename(c);
    const rede = proporRedeDxf(lerDxfGeometria(new Uint8Array(readFileSync(c))));
    foto[chave] = {
      vaos: rede.vaos.map((v) => ({ id: v.id, camada: v.camada, tipo: v.tipo, situacao: v.situacao, metros: arredonda(metrosDoVao(v)) })),
      postesNovos: rede.postes.filter((p) => p.novo).length,
    };
    console.log(`${chave}: ${rede.vaos.length} vãos, ${foto[chave].postesNovos} postes novos`);
  }
  writeFileSync(saida, JSON.stringify(foto, null, 1));
  console.log(`${arquivos.length} arquivos gravados em ${saida}`);
}

function comparar(antesC: string, depoisC: string) {
  const a: Foto = JSON.parse(readFileSync(antesC, 'utf8'));
  const d: Foto = JSON.parse(readFileSync(depoisC, 'utf8'));
  const desc = (v: VaoFoto) => `${v.id} [${v.camada}] ${v.tipo ?? '-'} ${v.situacao} ${v.metros} m`;
  for (const arq of [...new Set([...Object.keys(a), ...Object.keys(d)])].sort()) {
    if (!a[arq]) { console.log(`${arq}: arquivo novo na foto depois`); continue; }
    if (!d[arq]) { console.log(`${arq}: arquivo sumiu da foto depois`); continue; }
    const mapaA = new Map(a[arq].vaos.map((v) => [v.id, v]));
    const mapaD = new Map(d[arq].vaos.map((v) => [v.id, v]));
    const linhas: string[] = [];
    for (const [id, v] of mapaD) if (!mapaA.has(id)) linhas.push(`  entrou: ${desc(v)}`);
    for (const [id, v] of mapaA) if (!mapaD.has(id)) linhas.push(`  saiu: ${desc(v)}`);
    for (const [id, v] of mapaA) {
      const n = mapaD.get(id);
      if (n && (n.tipo !== v.tipo || n.situacao !== v.situacao || n.metros !== v.metros)) linhas.push(`  mudou: ${desc(v)}  ->  ${n.tipo ?? '-'} ${n.situacao} ${n.metros} m`);
    }
    if (a[arq].postesNovos !== d[arq].postesNovos) linhas.push(`  postes novos: ${a[arq].postesNovos} -> ${d[arq].postesNovos}`);
    console.log(linhas.length ? `${arq}:\n${linhas.join('\n')}` : `${arq}: sem diferença`);
  }
}

const args = process.argv.slice(2);
if (args[0] === '--comparar') {
  if (args.length !== 3) { console.error('Uso: node scripts/foto-rede.ts --comparar antes.json depois.json'); process.exit(1); }
  comparar(args[1], args[2]);
} else {
  const i = args.indexOf('--saida');
  if (i < 0 || !args[i + 1] || i === 0) { console.error('Uso: node scripts/foto-rede.ts <pasta-ou-dxf>... --saida <arquivo.json>'); process.exit(1); }
  tirarFoto(args.slice(0, i), args[i + 1]);
}
