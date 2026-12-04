// Símbolo de poste no DXF (decisão do Italo, 03/12/2026): vale o bloco numa camada com POSTE no nome, como antes, e
// também o bloco com um destes NOMES em qualquer camada. Fonte: levantamento dos blocos nos DXF reais (casos privados
// do kit ambiental e as 3 obras da SOP, 03/12/2026): POE, PI, ps, pr e POSTE00 são os símbolos de poste que aparecem na
// camada POSTE; nas obras da SOP os postes (PE, PI, ps) ficam na camada LINHABT. Ficam de fora os outros blocos das
// camadas de rede e de poste (TE, TI, TP, amt, amte, abte, ABT, A, REG, UC À IMPLANTAR, PERIGO, NORTE...) e o bloco P,
// que aparece também fora de poste. Comparação sem diferença de maiúscula e minúscula.
export const BLOCOS_POSTE: readonly string[] = ['POE', 'PI', 'PS', 'PR', 'PE', 'POSTE00'];
