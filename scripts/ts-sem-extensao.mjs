// Deixa o Node rodar o núcleo direto: parte dos arquivos importa './zip' sem o '.ts' (o Vite aceita, o Node não).
// Uso: node --import ./scripts/ts-sem-extensao.mjs scripts/prova-planta.ts ...
import { registerHooks } from 'node:module';

registerHooks({
  resolve(especificador, contexto, proximo) {
    try {
      return proximo(especificador, contexto);
    } catch (erro) {
      if (erro?.code !== 'ERR_MODULE_NOT_FOUND' || !especificador.startsWith('.') || /\.[a-z]+$/i.test(especificador)) throw erro;
      return proximo(`${especificador}.ts`, contexto);
    }
  },
});
