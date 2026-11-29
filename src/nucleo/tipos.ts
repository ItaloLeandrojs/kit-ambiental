export type Pt = [number, number]; // UTM 24S em metros (E, N)
export type Geometria = { t: 'ponto'; p: Pt } | { t: 'linha'; pts: Pt[] } | { t: 'poligono'; aneis: Pt[][] }; // aneis[0] = externo
export interface Feicao { pasta: string[]; nome: string; atributos: Record<string, string>; geometrias: Geometria[] }
export type TipoRede = 'MT' | 'BT' | 'CONJ';
export type Situacao = 'novo' | 'existente' | 'realocado' | 'retirado';
// vaoEtiqueta: extensão do vão escrita na etiqueta do cabo no DXF ("(1)P2AN01040" = 40 m); quando há, vale ela, não o desenho
export interface Vao { id: string; pts: Pt[]; camada: string; tipo: TipoRede | null; situacao: Situacao; motivo: string; vaoEtiqueta?: number }
// aConfirmar: poste proposto sem prova (ponto sem nome no KML de rede); o caso pede a confirmação no mapa
export interface Poste { id: string; ponto: Pt; numero: string | null; novo: boolean; coordEscrita: Pt | null; etiqueta: Pt | null; aConfirmar?: boolean }
export interface Rede { origem: 'dxf' | 'kml'; vaos: Vao[]; postes: Poste[] }
export type Nivel = 'verde' | 'amarelo' | 'vermelho';
export interface Aviso { nivel: Nivel; codigo: string; texto: string; comoCorrigir: string }
