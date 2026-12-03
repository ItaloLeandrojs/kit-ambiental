export type Pt = [number, number]; // UTM 24S em metros (E, N)
export type Geometria = { t: 'ponto'; p: Pt } | { t: 'linha'; pts: Pt[] } | { t: 'poligono'; aneis: Pt[][] }; // aneis[0] = externo
export interface Feicao { pasta: string[]; nome: string; atributos: Record<string, string>; geometrias: Geometria[] }
export type TipoRede = 'MT' | 'BT' | 'CONJ';
// troca: (3) e (1) no mesmo vão (o cabo existente sai e o novo entra no mesmo traçado); fora da rede nova (02/12/2026)
export type Situacao = 'novo' | 'existente' | 'realocado' | 'retirado' | 'troca';
// vaoEtiqueta: extensão do vão escrita na etiqueta do cabo no DXF ("(1)P2AN01040" = 40 m); quando há, vale ela, não o desenho.
// Num vão de troca, vaoEtiqueta é a da (1) (instalado) e vaoRetirado a da (3) (retirado).
// foraDoPadrao: lado de camada com nome fora do padrão que entrou por ir de poste a poste (conferir no mapa).
// trocaLida: o DXF leu o vão como troca (tipo e metros da (3)); fica guardado para o clique poder voltar à troca.
export interface Vao {
  id: string; pts: Pt[]; camada: string; tipo: TipoRede | null; situacao: Situacao; motivo: string; vaoEtiqueta?: number; vaoRetirado?: number;
  foraDoPadrao?: true; trocaLida?: { tipo: TipoRede | null; retirado: number };
}
// aConfirmar: poste proposto sem prova (ponto sem nome no KML de rede); o caso pede a confirmação no mapa
export interface Poste { id: string; ponto: Pt; numero: string | null; novo: boolean; coordEscrita: Pt | null; etiqueta: Pt | null; aConfirmar?: boolean }
export interface Rede { origem: 'dxf' | 'kml'; vaos: Vao[]; postes: Poste[] }
export type Nivel = 'verde' | 'amarelo' | 'vermelho';
export interface Aviso { nivel: Nivel; codigo: string; texto: string; comoCorrigir: string }
