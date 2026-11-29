// Leitura de PDF no navegador. O pdf.js é pesado: só entra por import() dinâmico, no pedaço separado da conferência.
import { lerComPdfjs, lerItensComPdfjs, type LerItensPdf, type LerPdf } from '../nucleo/pdf-texto';

async function pdfjsDoNavegador() {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  return pdfjs;
}

export const lerPdfNoNavegador: LerPdf = async (bytes) => lerComPdfjs(await pdfjsDoNavegador(), bytes);

// Com posição (x, y) de cada pedaço de texto: a conferência da planta.
export const lerItensNoNavegador: LerItensPdf = async (bytes) => lerItensComPdfjs(await pdfjsDoNavegador(), bytes);
