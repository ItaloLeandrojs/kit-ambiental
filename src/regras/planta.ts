/** Medidas da planta georreferenciada: uma folha A3 em pé por imagem. */
export const FOLHA_MM = { largura: 297, altura: 420 };
/** A3 a 300 dpi, medido no QGIS 3.44. */
export const PIXELS = { largura: 3507, altura: 4960 };
/** Espaço entre as folhas no DXF, em mm. */
export const ESPACO_FOLHAS = 20;

/** Escalas aceitas, da mais detalhada para a menos. Acima de 1:100.000 sobe de 50.000 em 50.000. */
export const ESCALAS = [1000, 1500, 2000, 2500, 5000, 10000, 20000, 30000, 40000, 50000, 60000, 75000, 100000];
/** Quadro do mapa dentro da folha A3, em mm. */
export const QUADRO_MAPA = { x: 15, y: 40, largura: 190, altura: 232 };
/** Folga do conteúdo dentro do quadro, em mm, de cada lado. */
export const MARGEM_MAPA = 10;
/** Menor tamanho que um trecho pode ter no papel, em mm. */
export const MINIMO_PAPEL = 5;
/** Intervalos da grade em metros; vale o primeiro que dá 40 mm ou mais no papel. */
export const INTERVALOS_GRADE = [25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000];

/** Quadro de medidas da folha: altura e largura da coluna de texto (mm), fontes (mm), entrelinha e folgas da estimativa. */
export const QUADRO_TEXTO = {
  altura: 60, largura: 98,
  fonteMaxima: 2.4, fonteMinima: 1.8, passo: 0.1,
  // calibrado no PDF que o QGIS exporta (tabela com margem de célula de 1,5 mm): entre duas linhas de texto a distância é
  // ~1,16 x a letra e cada linha da tabela gasta ~2,76 mm de margem e grade; aqui 1,17 e 3,0 (2 margens), do lado seguro
  entrelinha: 1.17, // altura de uma linha de texto = fonte x isto
  folgaLinha: 3.0, // mm a mais em cada linha do quadro
  larguraLetra: 0.65, // largura de uma letra = fonte x isto (maiúscula do Arial, do lado seguro)
  linhasDaMedida: 2, // a medida ocupa duas linhas: "70 m" e "(0,0420 ha)"
};
