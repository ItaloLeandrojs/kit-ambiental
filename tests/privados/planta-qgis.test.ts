// Prova no QGIS: 3 pacotes inventados, gravados numa pasta temporária com espaço e acento, exportados por
// scripts/exportar-planta.py --sem-foto (sem internet). Só roda neste PC, com o QGIS 3.44.15 instalado.
// Os PDFs e as imagens ficam na pasta temporária (a Tarefa 7 confere os mesmos PDFs).
import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { unzipSync } from 'fflate';
import { montarPacotePlanta } from '../../src/nucleo/planta-pacote.ts';
import { nomeDaImagem } from '../../src/nucleo/planta-dxf.ts';
import { gravarMarca, lerMarca } from '../../src/nucleo/planta-marca.ts';
import { lerItensNoNode, lerPdfNoNode } from '../ajuda/pdf-simples.ts';
import { conferirPlanta, lerPlanta } from '../../src/nucleo/conferir-planta.ts';
import { casoDoisDetalhes, casoSoPoste, casoUmaFolha, OS } from '../ajuda/planta-exemplo.ts';
import type { EntradaPlanta } from '../../src/nucleo/planta-textos.ts';

const QGIS = 'C:\\Program Files\\QGIS 3.44.15\\bin\\python-qgis-ltr.bat';
const SCRIPT = resolve('scripts/exportar-planta.py');
const MODELO = readFileSync('src/planta/modelo.qgs', 'utf8');
const ESTADOS = JSON.parse(readFileSync('public/base/estados.json', 'utf8')) as unknown;
const RAIZ = join(realpathSync.native(tmpdir()), 'kit planta prova ação');

// o .bat do QGIS repassa os argumentos com %*: pelo cmd /s /c, com aspas, o caminho com espaço e acento chega inteiro
function exportar(pasta: string): { codigo: number | null; saida: string } {
  const linha = `""${QGIS}" "${SCRIPT}" "${pasta}" --sem-foto"`;
  const r = spawnSync('cmd.exe', ['/d', '/s', '/c', linha], { windowsVerbatimArguments: true, encoding: 'utf8', timeout: 170_000, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  return { codigo: r.status, saida: `${r.stdout}\n${r.stderr}` };
}

function gravarPacote(nome: string, e: EntradaPlanta) {
  const r = montarPacotePlanta(e, MODELO, ESTADOS, true);
  const destino = join(RAIZ, nome);
  rmSync(destino, { recursive: true, force: true });
  for (const [caminho, bytes] of Object.entries(unzipSync(r.bytes))) {
    const f = join(destino, caminho);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, bytes);
  }
  return { r, pasta: join(destino, `${OS} PLANTA`) };
}

// largura e altura do PNG (IHDR)
const tamanhoPng = (b: Uint8Array): [number, number] => {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return [dv.getUint32(16), dv.getUint32(20)];
};
const junto = (s: string): string => s.replace(/\s+/g, '');
const escalaTexto = (n: number): string => `1:${n.toLocaleString('pt-BR')}`;

const CASOS: [string, () => EntradaPlanta, number][] = [
  ['uma folha', casoUmaFolha, 1],
  ['geral e dois detalhes', casoDoisDetalhes, 3],
  ['só de poste', casoSoPoste, 1],
];

describe.skipIf(!existsSync(QGIS))('planta exportada no QGIS (pasta com espaço e acento, sem foto)', () => {
  for (const [nome, caso, nFolhas] of CASOS) {
    it(nome, async () => {
      const { r, pasta } = gravarPacote(nome, caso());
      const p = r.planta;
      expect(p.folhas).toHaveLength(nFolhas);
      const { codigo, saida } = exportar(pasta);
      writeFileSync(join(pasta, 'exportacao.log'), saida);
      expect(saida, saida).not.toContain('INVÁLIDA');
      expect(codigo, saida).toBe(0);
      expect(saida).toMatch(/pdf: .* \(ok\)/);
      expect(saida).toContain('imagens: ok');
      // cada camada do zip foi aberta e está válida (mais as que estão sempre no projeto)
      const validas = [...saida.matchAll(/camada (\S+)\s+válida/g)].map((m) => m[1]);
      const geojson = readdirSync(pasta).filter((f) => f.endsWith('.geojson'));
      expect(validas.length).toBe(geojson.length);

      // uma imagem de 3507 x 4960 por folha, com o nome do DXF
      for (const f of p.folhas) {
        const png = join(pasta, nomeDaImagem(OS, f.numero));
        expect(existsSync(png), png).toBe(true);
        expect(tamanhoPng(readFileSync(png))).toEqual([3507, 4960]);
      }
      expect(readdirSync(pasta).filter((f) => f.endsWith('.png') && f.includes('FOLHA'))).toHaveLength(nFolhas);

      // o PDF: páginas = folhas; título, escala, quadro, etiquetas e marca no texto de cada página
      const pdf = await lerPdfNoNode(readFileSync(join(pasta, `${OS} PLANTA GEORREFERENCIADA.pdf`)));
      expect(pdf.paginas).toHaveLength(nFolhas);
      const folhas = JSON.parse(readFileSync(join(pasta, 'FOLHAS.geojson'), 'utf8')) as { features: { properties: { folha: number; titulo: string } }[] };
      const marca = gravarMarca({ os: OS, escalas: p.folhas.map((f) => f.escala), assinada: true });
      p.folhas.forEach((f, i) => {
        const pagina = junto(pdf.paginas[i]);
        const titulo = folhas.features.find((x) => x.properties.folha === f.numero)!.properties.titulo;
        expect(pagina, `folha ${f.numero}: título`).toContain(junto(titulo));
        expect(pagina, `folha ${f.numero}: escala`).toContain(junto(escalaTexto(f.escala)));
        for (const l of p.quadro.filter((x) => x.folha === f.numero)) {
          for (const s of [l.texto, l.medida, l.ha]) expect(pagina, `folha ${f.numero}: quadro "${s}"`).toContain(junto(s));
        }
        for (const et of p.etiquetas.filter((x) => x.folha === f.numero)) {
          for (const s of et.linhas) expect(pagina, `folha ${f.numero}: etiqueta "${s}"`).toContain(junto(s));
        }
        expect(pagina, `folha ${f.numero}: marca`).toContain(junto(`Kit Ambiental · ${marca}`));
        expect(lerMarca(pdf.paginas[i])).toEqual({ os: OS, escalas: p.folhas.map((x) => x.escala), assinada: true });
      });

      // a conferência do PDF da planta (Tarefa 7) sobre o PDF que o QGIS acabou de exportar: nenhum vermelho
      const lida = lerPlanta(await lerItensNoNode(readFileSync(join(pasta, `${OS} PLANTA GEORREFERENCIADA.pdf`))));
      expect(lida.legivel).toBe(true);
      expect(lida.marca).toEqual({ os: OS, escalas: p.folhas.map((f) => f.escala), assinada: true });
      const itens = conferirPlanta(lida, { os: OS, planta: p });
      const texto = itens.map((x) => `${x.nivel} ${x.codigo}: ${x.porque}`).join(' | ');
      expect(itens.filter((x) => x.nivel === 'vermelho'), texto).toEqual([]);
      expect(itens.filter((x) => x.nivel === 'amarelo'), texto).toEqual([]);
      expect(itens.filter((x) => x.nivel === 'verde').map((x) => x.codigo).sort(), texto).toEqual(['PLANTA_ETIQUETAS', 'PLANTA_OS', 'PLANTA_QUADRO']);
      // trocando um número do caso, sai vermelho
      const outroCaso = { ...p, quadro: p.quadro.map((l, k) => (k === 0 ? { ...l, medida: l.medida.replace(/^\d+/, (n) => String(Number(n) + 1)) } : l)) };
      const trocado = conferirPlanta(lida, { os: OS, planta: outroCaso });
      expect(trocado.filter((x) => x.nivel === 'vermelho').map((x) => x.codigo)).toContain('PLANTA_QUADRO');
    }, 180_000);
  }
});
