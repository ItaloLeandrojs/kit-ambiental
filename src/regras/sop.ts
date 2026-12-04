// Regras da faixa de domínio da SOP (rodovias estaduais do Ceará). Fontes no desenho de 03/12/2026:
// WorkShop Enel CE + procedimento Enel "Elaboração Processo Documental SOP" Rev 02 (26/03/2025) e NT 01.1 da SOP.
import type { TipoOcupacao } from '../nucleo/sop.ts';

// metros de CADA lado do eixo, pela SITUAÇÃO do trecho na malha (P10); a SOP pode confirmar outro valor por e-mail
export const LARGURA_SOP = { simples: 20, dupla: 30 } as const;
// CE-085: 35 m no lado norte e 25 m no lado sul (P10)
export const LARGURA_CE085 = { norte: 35, sul: 25 } as const;
// metros: km da tabela antiga (KM DAS BR E CE) mais longe que isso do km da malha SOP 2025 vira amarelo (P9)
export const DIVERGENCIA_KM = 50;
// metros: poste a menos disso da plataforma é vermelho (NT 01.1 item 6.1)
export const DIST_MIN_PLATAFORMA = 3;

export const TEXTO_TIPO: Record<TipoOcupacao, string> = {
  paralelismo: 'Paralelismo (ocupação longitudinal), sem travessia',
  travessia: 'Travessia',
  transversal: 'Ocupação transversal, sem travessia',
};
// campo de ocupação do shapefile da SOP
export const OCUPACAO_SHP: Record<TipoOcupacao, string> = {
  paralelismo: 'LONGITUDINAL',
  travessia: 'TRANSVERSAL',
  transversal: 'TRANSVERSAL',
};
// coluna J (tipo de ocupação) do quadro de distribuição: como nos quadros dos 3 processos enviados em 2026
// (o shapefile da travessia enviada diz TRANSVERSAL, o quadro dela diz TRAVESSIA)
export const QUADRO_TIPO: Record<TipoOcupacao, string> = {
  paralelismo: 'LONGITUDINAL',
  travessia: 'TRAVESSIA',
  transversal: 'TRANSVERSAL (SEM TRAVESSIA)',
};

// e-mail da consulta prévia dos limites da faixa de domínio (modelo da obra-travessia); {chaves} são trocadas em sop-kml.ts
export const EMAIL_SOP = 'faixadedominio@sop.ce.gov.br';
export const EMAIL_CONSULTA_ASSUNTO = 'Solicitação Prévia Limites Largura Faixa de Domínio {rodovia}: Trecho {kmIni}km (inicial) até {kmFim}km (final)';
export const EMAIL_CONSULTA_CORPO = `Prezados, bom dia!

Sou {projetista}, trabalho na empresa {empresa}, prestadora de serviços de elaboração de projetos da Enel Distribuição Ceará. Tomamos conhecimento que, para alguns trechos específicos das rodovias estaduais, pode ocorrer variação no limite da largura das faixas de domínio. Face ao exposto, objetivando a obtenção de AUTORIZAÇÃO E TERMO DE PERMISSÃO DE USO ESPECIAL DA FAIXA DE DOMÍNIO, necessitamos da informação prévia acerca dos limites da largura da faixa de domínio para o trecho/marco quilométrico abaixo:

{rodovia}: Trecho {kmIni}km (inicial) até {kmFim}km (final) - {ocupacao} - Coordenadas em UTM: {coordenadas} (SIRGAS 2000, fuso 24S), município de {municipio} - CE.

Pedimos também confirmar o marco quilométrico {doMarco} nas coordenadas acima.

Atenciosamente,
{projetista}
{empresa}
{contato}`;

// shapefile da SOP como os .dbf dos 3 processos enviados em 2026 (T13): OS, RODOVIA, KM, TIPO, CABO, OCUPACAO e EXT_M.
// A travessia enviada usou REDE (com acento) no lugar de TIPO e escreveu as coordenadas dos postes (P1_UTM, P2_UTM);
// a paralelismo e a transversal usaram TIPO sem acento e não têm KM. Aqui vale um conjunto só (a confirmar com a SOP).
export const CAMPOS_SHP_SOP = [
  { nome: 'OS', tipo: 'C', tamanho: 12, decimais: 0 },
  { nome: 'RODOVIA', tipo: 'C', tamanho: 10, decimais: 0 },
  { nome: 'KM', tipo: 'C', tamanho: 20, decimais: 0 },
  { nome: 'TIPO', tipo: 'C', tamanho: 20, decimais: 0 },
  { nome: 'CABO', tipo: 'C', tamanho: 12, decimais: 0 },
  { nome: 'OCUPACAO', tipo: 'C', tamanho: 14, decimais: 0 },
  { nome: 'EXT_M', tipo: 'N', tamanho: 10, decimais: 2 },
] as const;
export const TIPO_SHP = { BT: 'BAIXA TENSAO', MT: 'MEDIA TENSAO' } as const;
// .prj dos shapefiles enviados: coordenadas em graus, SIRGAS 2000
export const PRJ_SIRGAS_GRAUS = 'GEOGCS["SIRGAS 2000",DATUM["Sistema_de_Referencia_Geocentrico_para_las_AmericaS_2000",SPHEROID["GRS 1980",6378137,298.257222101]],PRIMEM["Greenwich",0],UNIT["Degree",0.0174532925199433]]';
