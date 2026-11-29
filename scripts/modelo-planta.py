# Monta no PyQGIS o projeto da planta georreferenciada e grava o modelo com marcadores em src/planta/modelo.qgs.
# Ninguém edita o modelo à mão: muda-se este script e roda-se de novo (o resultado é sempre o mesmo arquivo).
#
# Uso (a pasta fica FORA do repositório):
#   node --import ./scripts/ts-sem-extensao.mjs scripts/prova-planta.ts dados <pasta>
#   "C:\Program Files\QGIS 3.44.15\bin\python-qgis-ltr.bat" scripts/modelo-planta.py <pasta>
#
# Medidas em mm e posições copiadas do rascunho aprovado (rascunhos/parte3-planta.html, viewBox 297 x 420).
# Regra do plano: nada de opacidade de camada, modo de mistura nem sombra (o QGIS vira o mapa em imagem e o
# texto some do PDF). Transparência só na cor do símbolo ou do fundo da etiqueta.
import json
import os
import re
import sys

from lxml import etree
from qgis.core import (
    Qgis, QgsApplication, QgsCoordinateReferenceSystem, QgsCoordinateTransform, QgsExpressionContextUtils, QgsFillSymbol,
    QgsLayoutFrame, QgsLayoutItemAttributeTable, QgsLayoutItemLabel, QgsLayoutItemLegend, QgsLayoutItemMap,
    QgsLayoutItemMapGrid, QgsLayoutItemPage, QgsLayoutItemPicture, QgsLayoutItemPolygon, QgsLayoutItemPolyline,
    QgsLayoutItemScaleBar, QgsLayoutItemShape, QgsLayoutMeasurement, QgsLayoutMultiFrame, QgsLayoutObject,
    QgsLayoutPoint, QgsLayoutSize, QgsLayoutTable, QgsLayoutTableColumn, QgsLegendRenderer, QgsLegendStyle, QgsLineSymbol,
    QgsMapLayerLegendUtils, QgsMarkerLineSymbolLayer, QgsMarkerSymbol, QgsNullSymbolRenderer, QgsPalLayerSettings, QgsPrintLayout,
    QgsProject, QgsProperty, QgsRasterLayer, QgsRectangle, QgsRuleBasedLabeling,
    QgsRuleBasedRenderer, QgsSimpleFillSymbolLayer, QgsSimpleLineCallout, QgsSimpleLineSymbolLayer,
    QgsSimpleMarkerSymbolLayer, QgsSingleSymbolRenderer, QgsTextBackgroundSettings, QgsTextBufferSettings,
    QgsTextFormat, QgsVectorLayer, QgsVectorLayerSimpleLabeling,
)
from qgis.PyQt.QtCore import QPointF, QSizeF, Qt
from qgis.PyQt.QtGui import QColor, QFont, QImage, QPainter, QPen, QPolygonF

MM = Qgis.RenderUnit.Millimeters
AQUI = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(AQUI)
SAIDA = os.path.join(REPO, 'src', 'planta', 'modelo.qgs')

# Foto da Esri em duas camadas (decisão T5-i). No interior do Ceará a Esri muitas vezes não tem o zoom 18 nem o 19
# e devolve um ladrilho cinza "Map data not yet available". Embaixo: até o zoom 17 (medido: tem foto em todo o
# Ceará), e o QGIS amplia nas folhas de detalhe. Em cima: até o 19 com blankTile=false, que faz a Esri responder 404
# onde não tem o ladrilho (medido); ali aparece a de baixo. Nada de opacidade nem mistura entre as duas.
_TILE = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/%7Bz%7D/%7By%7D/%7Bx%7D'
ESRI = 'type=xyz&url=' + _TILE + '&zmax=17&zmin=0'
ESRI_ZOOM = 'type=xyz&url=' + _TILE + '%3FblankTile%3Dfalse&zmax=19&zmin=0'
CREDITO = ('Imagem: Esri, Maxar, Earthstar Geographics · Limites: IBGE e KMZ de Áreas Protegidas (SGI) · '
           'Kit Ambiental · {{MARCA}}')

# cores do plano (Global Constraints)
COR = {
    'BT': '#22e022', 'MT': '#ff7f27', 'CONJ': '#8a2be2', 'APP': '#f4a6b4', 'AGUA': '#1f3fff', 'LIMPEZA': '#ffff00',
    'FAIXA': '#e8d3a4', 'MUNICIPIO': '#ff00ff', 'AREA': '#9be39b', 'AREA_BORDA': '#5cc75c', 'PODA': '#ff8c00',
    'SUPRESSAO': '#d40000', 'UC': '#00e600', 'TINTA': '#111111',
}
FONTE = 'Arial'

# Blocos opcionais (Tarefa 4) e os sempre presentes. A ordem é a do desenho, de baixo para cima.
OPCIONAIS = ['MT', 'BT', 'CONJ', 'POSTES', 'FAIXA', 'APP', 'AGUA', 'AREA', 'LIMPEZA', 'PODA', 'SUPRESSAO', 'UC', 'MUNICIPIO']
DESENHO = ['ESTADOS', 'MUNICIPIOS', 'MUNICIPIO', 'AREA', 'APP', 'AGUA', 'FAIXA', 'LIMPEZA', 'MT', 'BT', 'CONJ',
           'POSTES', 'SUPRESSAO', 'PODA', 'UC', 'FOLHAS', 'ETIQUETAS']
# ordem da legenda: a mesma de legendaDaPlanta (planta-textos.ts)
LEGENDA = ['BT', 'MT', 'CONJ', 'POSTES', 'APP', 'AGUA', 'AREA', 'LIMPEZA', 'FAIXA', 'PODA', 'SUPRESSAO', 'UC',
           'MUNICIPIO', 'MUNICIPIOS', 'ESTADOS']
MAPA_PRINCIPAL = ['ETIQUETAS', 'FOLHAS', 'UC', 'PODA', 'SUPRESSAO', 'POSTES', 'CONJ', 'BT', 'MT', 'LIMPEZA', 'FAIXA',
                  'AGUA', 'APP', 'AREA', 'MUNICIPIO', 'MUNICIPIOS', 'ESTADOS']
MINI1 = ['ESTADOS', 'MUNICIPIOS', 'MUNICIPIO']
MINI2 = ['ESTADOS', 'MUNICIPIO']


def id_do(bloco):
    # kit_<bloco>_planta: o QGIS 3.44 troca por um id sorteado, ao abrir o projeto, todo id com menos de
    # 11 letras (kit_mt viraria _3f2a...), e o atlas, os mapas e a legenda perderiam a camada
    return 'kit_%s_planta' % ('area_0' if bloco == 'AREA' else bloco.lower())


FOLHA1 = "get_feature('kit_folhas_planta','folha',1)"


def cor(hexa, alfa=255):
    c = QColor(hexa)
    c.setAlpha(alfa)
    return c


# ---------- símbolos ----------

def linha(hexa, largura, alfa=255):
    s = QgsLineSymbol()
    s.deleteSymbolLayer(0)
    l = QgsSimpleLineSymbolLayer(cor(hexa, alfa), largura)
    l.setWidthUnit(MM)
    l.setPenCapStyle(Qt.PenCapStyle.RoundCap)
    l.setPenJoinStyle(Qt.PenJoinStyle.RoundJoin)
    s.appendSymbolLayer(l)
    return s


def preenchimento(hexa, alfa, borda=None, largura_borda=0.3, tracejado=None):
    s = QgsFillSymbol()
    s.deleteSymbolLayer(0)
    f = QgsSimpleFillSymbolLayer()
    if hexa is None:
        f.setBrushStyle(Qt.BrushStyle.NoBrush)
        f.setFillColor(QColor(0, 0, 0, 0))
    else:
        f.setFillColor(cor(hexa, alfa))
    if borda is None:
        f.setStrokeStyle(Qt.PenStyle.NoPen)
    else:
        f.setStrokeColor(cor(borda))
        f.setStrokeWidth(largura_borda)
        f.setStrokeWidthUnit(MM)
    if tracejado:
        f.setStrokeStyle(Qt.PenStyle.DashLine)
    s.appendSymbolLayer(f)
    return s


def tracejado_branco():
    # retângulo tracejado do TRECHO n (rascunho: stroke #fff .6, dasharray 2 1.2)
    s = QgsFillSymbol()
    s.deleteSymbolLayer(0)
    l = QgsSimpleLineSymbolLayer(QColor('#ffffff'), 0.6)
    l.setWidthUnit(MM)
    l.setUseCustomDashPattern(True)
    l.setCustomDashVector([2.0, 1.2])
    l.setCustomDashPatternUnit(MM)
    s.appendSymbolLayer(l)
    return s


def ponto(hexa, diametro, borda='#111111', largura_borda=0.2):
    s = QgsMarkerSymbol()
    s.deleteSymbolLayer(0)
    m = QgsSimpleMarkerSymbolLayer(Qgis.MarkerShape.Circle, diametro)
    m.setSizeUnit(MM)
    m.setColor(cor(hexa))
    m.setStrokeColor(cor(borda))
    m.setStrokeWidth(largura_borda)
    m.setStrokeWidthUnit(MM)
    s.appendSymbolLayer(m)
    return s


def limite_municipal():
    # linha branca com contorno escuro: aparece na foto e na legenda (rascunho: branco com borda preta)
    s = QgsFillSymbol()
    s.deleteSymbolLayer(0)
    for hexa, largura in (('#111111', 0.65), ('#ffffff', 0.35)):
        l = QgsSimpleLineSymbolLayer(QColor(hexa), largura)
        l.setWidthUnit(MM)
        s.appendSymbolLayer(l)
    return s


def municipio_da_obra():
    # magenta nos mapinhas; no mapa principal só o contorno branco (o nome sai como rótulo)
    s = QgsFillSymbol()
    s.deleteSymbolLayer(0)
    f = QgsSimpleFillSymbolLayer()
    f.setFillColor(cor(COR['MUNICIPIO'], 191))
    f.setStrokeColor(QColor('#ffffff'))
    f.setStrokeWidth(0.5)
    f.setStrokeWidthUnit(MM)
    f.setDataDefinedProperty(QgsSimpleFillSymbolLayer.Property.FillColor if hasattr(QgsSimpleFillSymbolLayer, 'Property')
                             else QgsSimpleFillSymbolLayer.PropertyFillColor,
                             QgsProperty.fromExpression("if(@map_id = 'mapa', '0,0,0,0', '255,0,255,191')"))
    s.appendSymbolLayer(f)
    return s


def seta_da_chamada():
    # linha branca da etiqueta até o ponto, com a ponta de seta branca de borda preta no ponto
    s = linha('#ffffff', 0.7)
    seta = QgsMarkerSymbol()
    seta.deleteSymbolLayer(0)
    m = QgsSimpleMarkerSymbolLayer(Qgis.MarkerShape.ArrowHeadFilled, 2.2)
    m.setSizeUnit(MM)
    m.setColor(QColor('#ffffff'))
    m.setStrokeColor(QColor('#111111'))
    m.setStrokeWidth(0.2)
    m.setStrokeWidthUnit(MM)
    seta.appendSymbolLayer(m)
    ml = QgsMarkerLineSymbolLayer(True)
    ml.setPlacements(Qgis.MarkerLinePlacement.LastVertex)
    ml.setSubSymbol(seta)
    s.appendSymbolLayer(ml)
    return s


# ---------- textos ----------

def formato(tamanho, negrito=False, hexa='#111111', contorno=None):
    f = QgsTextFormat()
    q = QFont(FONTE)
    q.setBold(negrito)
    f.setFont(q)
    f.setSize(tamanho)
    f.setSizeUnit(MM)
    f.setColor(QColor(hexa))
    if contorno:
        b = QgsTextBufferSettings()
        b.setEnabled(True)
        b.setSize(contorno)
        b.setSizeUnit(MM)
        b.setColor(QColor('#111111'))
        f.setBuffer(b)
    return f


def rotulo(texto, tamanho, negrito=True, contorno=0.25):
    p = QgsPalLayerSettings()
    p.fieldName = texto
    p.isExpression = True
    p.setFormat(formato(tamanho, negrito, '#ffffff', contorno))
    return p


def mostrar_so(p, expressao):
    dd = p.dataDefinedProperties()
    dd.setProperty(QgsPalLayerSettings.Property.Show, QgsProperty.fromExpression(expressao))
    p.setDataDefinedProperties(dd)


def rotulo_de_poligono(texto, tamanho, so_no_mapa):
    p = rotulo(texto, tamanho)
    p.placement = Qgis.LabelPlacement.OverPoint
    p.centroidWhole = False  # o centro da parte que aparece no quadro
    p.centroidInside = True
    mostrar_so(p, "@map_id = '%s'" % so_no_mapa)
    p.placementSettings().setOverlapHandling(Qgis.LabelOverlapHandling.AllowOverlapIfRequired)
    return p


def etiqueta():
    # caixa branca translúcida (alfa 220) com borda fina e seta até o ponto; nenhuma etiqueta some
    p = QgsPalLayerSettings()
    p.fieldName = 'texto'
    p.isExpression = False
    f = formato(2.9, True)
    fundo = QgsTextBackgroundSettings()
    fundo.setEnabled(True)
    fundo.setType(QgsTextBackgroundSettings.ShapeType.ShapeRectangle)
    fundo.setSizeType(QgsTextBackgroundSettings.SizeType.SizeBuffer)
    fundo.setSize(QSizeF(1.4, 0.9))
    fundo.setSizeUnit(MM)
    fundo.setFillColor(QColor(255, 255, 255, 220))
    fundo.setStrokeColor(QColor('#111111'))
    fundo.setStrokeWidth(0.25)
    fundo.setStrokeWidthUnit(MM)
    f.setBackground(fundo)
    p.setFormat(f)
    p.multilineAlign = Qgis.LabelMultiLineAlignment.Center
    p.placement = Qgis.LabelPlacement.AroundPoint
    p.dist = 7
    p.distUnits = MM
    p.priority = 10
    p.placementSettings().setOverlapHandling(Qgis.LabelOverlapHandling.AllowOverlapIfRequired)
    p.placementSettings().setAllowDegradedPlacement(True)
    c = QgsSimpleLineCallout()
    c.setEnabled(True)
    c.setLineSymbol(seta_da_chamada())
    c.setMinimumLength(0)
    p.setCallout(c)
    # no atlas, a folha do atlas; fora dele (mapa principal do QGIS, onde se move a etiqueta), a folha da variável
    # do projeto kit_folha_etiquetas (1 se faltar ou não for número)
    mostrar_so(p, "coalesce(\"folha\" = attribute(@atlas_feature,'folha'), \"folha\" = coalesce(to_int(@kit_folha_etiquetas), 1))")
    return p


# ---------- camadas ----------

def camada_vetor(pasta, bloco, arquivo, nome):
    lyr = QgsVectorLayer(os.path.join(pasta, arquivo), nome, 'ogr')
    if not lyr.isValid():
        raise SystemExit('camada inválida: %s (%s)' % (bloco, arquivo))
    lyr.setId(id_do(bloco))
    perfil_fixo(lyr)
    return lyr


def perfil_fixo(lyr):
    # o QGIS sorteia a cor dos símbolos do perfil de elevação; com cor fixa, o modelo sai sempre igual
    ep = lyr.elevationProperties()
    for nome, simbolo in (('setProfileLineSymbol', lambda: linha('#888888', 0.6)),
                          ('setProfileFillSymbol', lambda: preenchimento('#888888', 255, '#555555', 0.3)),
                          ('setProfileMarkerSymbol', lambda: ponto('#888888', 3.0))):
        if hasattr(ep, nome):
            getattr(ep, nome)(simbolo())


def poligono_e_linha(simbolo_poligono, simbolo_linha):
    # a legenda mostra só a regra do polígono (ver LEGENDA_SO_POLIGONO)
    raiz = QgsRuleBasedRenderer.Rule(None)
    raiz.appendChild(QgsRuleBasedRenderer.Rule(simbolo_poligono, 0, 0, "geometry_type($geometry) = 'Polygon'", 'POLIGONO'))
    raiz.appendChild(QgsRuleBasedRenderer.Rule(simbolo_linha, 0, 0, "geometry_type($geometry) = 'Line'", 'LINHA'))
    return QgsRuleBasedRenderer(raiz)


LEGENDA_SO_POLIGONO = ('AGUA', 'AREA')


def estilizar(lyr, bloco):
    rot = None
    if bloco in ('MT', 'BT', 'CONJ'):
        r = QgsSingleSymbolRenderer(linha(COR[bloco], 1.3))
    elif bloco == 'POSTES':
        r = QgsSingleSymbolRenderer(ponto('#ffffff', 1.0, '#111111', 0.2))
    elif bloco == 'FAIXA':
        r = QgsSingleSymbolRenderer(preenchimento(COR['FAIXA'], 102, COR['FAIXA'], 0.7))
    elif bloco == 'APP':
        r = QgsSingleSymbolRenderer(preenchimento(COR['APP'], 140, '#f08aa0', 0.5))
        # sem rótulo do nome: o nome já está na etiqueta e no quadro
    elif bloco == 'AGUA':
        # rio do KMZ costuma ser só linha (planta-camadas.ts): uma regra para o polígono e outra para a linha
        r = poligono_e_linha(preenchimento(COR['AGUA'], 204), linha(COR['AGUA'], 0.8))
        rot = rotulo_de_poligono('upper("nome")', 2.6, 'mapa')
    elif bloco == 'AREA':
        # sem rótulo do nome: o nome já está na etiqueta e no quadro
        r = poligono_e_linha(preenchimento(COR['AREA'], 89, COR['AREA_BORDA'], 0.6), linha(COR['AREA_BORDA'], 0.8))
    elif bloco == 'LIMPEZA':
        r = QgsSingleSymbolRenderer(preenchimento(COR['LIMPEZA'], 190, COR['LIMPEZA'], 0.5))
    elif bloco in ('PODA', 'SUPRESSAO'):
        r = QgsSingleSymbolRenderer(ponto(COR[bloco], 2.2))
    elif bloco == 'UC':
        r = QgsSingleSymbolRenderer(ponto(COR['UC'], 2.6, '#111111', 0.3))
    elif bloco == 'MUNICIPIO':
        r = QgsSingleSymbolRenderer(municipio_da_obra())
        rot = rotulo_de_poligono('upper("nome")', 4.0, 'mapa')
    elif bloco == 'MUNICIPIOS':
        r = QgsSingleSymbolRenderer(limite_municipal())
        rot = rotulo_de_poligono('upper("nome")', 3.0, 'mini1')
        rot.setFormat(formato(3.0, True, '#ffffff', 0.18))
        # nomes de município não se sobrepõem: o QGIS procura outro lugar dentro do polígono
        rot.placement = Qgis.LabelPlacement.Horizontal
        rot.placementSettings().setOverlapHandling(Qgis.LabelOverlapHandling.PreventOverlap)
    elif bloco == 'ESTADOS':
        r = QgsSingleSymbolRenderer(preenchimento(None, 0, '#111111', 0.7))
        rot = rotulo_de_poligono('"sigla"', 4.0, 'mini2')
        rot.setFormat(formato(4.0, True, '#ffffff', 0.2))
    elif bloco == 'FOLHAS':
        # bloco TRECHOS: o retângulo tracejado e o "TRECHO n" de cada detalhe, só na folha geral
        regra_trecho = "\"detalhe\" AND NOT coalesce(attribute(@atlas_feature,'detalhe'), false)"
        raiz = QgsRuleBasedRenderer.Rule(None)
        trecho = QgsRuleBasedRenderer.Rule(tracejado_branco(), 0, 0, regra_trecho, 'TRECHO')
        raiz.appendChild(trecho)
        r = QgsRuleBasedRenderer(raiz)
        p = rotulo("'TRECHO ' || \"folha\"", 2.6, True, 0.15)
        p.placement = Qgis.LabelPlacement.OutsidePolygons
        p.placementSettings().setOverlapHandling(Qgis.LabelOverlapHandling.AllowOverlapIfRequired)
        raiz_r = QgsRuleBasedLabeling.Rule(None)
        regra = QgsRuleBasedLabeling.Rule(p, 0, 0, regra_trecho, 'TRECHO')
        raiz_r.appendChild(regra)
        lyr.setLabeling(QgsRuleBasedLabeling(raiz_r))
        lyr.setLabelsEnabled(True)
    elif bloco == 'ETIQUETAS':
        r = QgsNullSymbolRenderer()
        rot = etiqueta()
    else:
        r = None
    if r is not None:
        lyr.setRenderer(r)
    if rot is not None:
        lyr.setLabeling(QgsVectorLayerSimpleLabeling(rot))
        lyr.setLabelsEnabled(True)


# ---------- itens do layout ----------

class Folha:
    def __init__(self, layout):
        self.l = layout
        self.n = 0

    def _poe(self, item, ident=None):
        self.n += 1
        item.setId(ident or 'item%03d' % self.n)
        self.l.addLayoutItem(item)
        return item

    def texto(self, txt, x, y, tam, ancora='start', negrito=False, hexa='#111111', largura=None, contorno=None, ident=None):
        """Texto com a linha de base em (x, y), como no SVG do rascunho; âncora start, middle ou end."""
        it = QgsLayoutItemLabel(self.l)
        it.setText(txt)
        it.setTextFormat(formato(tam, negrito, hexa, contorno))
        it.setMarginX(0)
        it.setMarginY(0)
        it.setVAlign(Qt.AlignmentFlag.AlignTop)
        w = largura if largura is not None else max(4.0, len(txt) * tam * 0.62 + 2)
        h = tam * 1.3
        topo = y - tam * 0.905  # subida (ascent) do Arial
        if ancora == 'middle':
            it.setHAlign(Qt.AlignmentFlag.AlignHCenter)
            x0 = x - w / 2
        elif ancora == 'end':
            it.setHAlign(Qt.AlignmentFlag.AlignRight)
            x0 = x - w
        else:
            it.setHAlign(Qt.AlignmentFlag.AlignLeft)
            x0 = x
        it.attemptMove(QgsLayoutPoint(x0, topo, Qgis.LayoutUnit.Millimeters))
        it.attemptResize(QgsLayoutSize(w, h, Qgis.LayoutUnit.Millimeters))
        it.setFrameEnabled(False)
        it.setBackgroundEnabled(False)
        return self._poe(it, ident)

    def retangulo(self, x, y, w, h, borda=0.35, fundo=None, alfa=255, ident=None):
        it = QgsLayoutItemShape(self.l)
        it.setShapeType(QgsLayoutItemShape.Shape.Rectangle)
        it.attemptMove(QgsLayoutPoint(x, y, Qgis.LayoutUnit.Millimeters))
        it.attemptResize(QgsLayoutSize(w, h, Qgis.LayoutUnit.Millimeters))
        it.setSymbol(preenchimento(fundo, alfa, '#111111' if borda else None, borda or 0.3))
        return self._poe(it, ident)

    def linha(self, x1, y1, x2, y2, largura=0.3):
        it = QgsLayoutItemPolyline(QPolygonF([QPointF(x1, y1), QPointF(x2, y2)]), self.l)
        s = linha('#111111', largura)
        s.symbolLayer(0).setPenCapStyle(Qt.PenCapStyle.FlatCap)
        it.setSymbol(s)
        return self._poe(it)

    def poligono(self, pts, hexa):
        it = QgsLayoutItemPolygon(QPolygonF([QPointF(x, y) for x, y in pts]), self.l)
        it.setSymbol(preenchimento(hexa, 255, '#111111', 0.4 * 0.7))
        return self._poe(it)

    def norte(self, cx, cy, escala=1.0, letra=False):
        # rascunho: M0,-8 L5,8 L0,4 Z (branca) e M0,-8 L-5,8 L0,4 Z (preta)
        p = lambda dx, dy: (cx + dx * escala, cy + dy * escala)
        self.poligono([p(0, -8), p(5, 8), p(0, 4)], '#ffffff')
        self.poligono([p(0, -8), p(-5, 8), p(0, 4)], '#111111')
        if letra:
            self.texto('N', cx, cy - 10 * escala, 4, 'middle', True, '#ffffff', 6, 0.3)

    def imagem(self, caminho, x, y, w, h, ident):
        it = QgsLayoutItemPicture(self.l)
        it.setPicturePath(caminho, Qgis.PictureFormat.Raster)
        it.setResizeMode(QgsLayoutItemPicture.ResizeMode.Zoom)
        it.setPictureAnchor(QgsLayoutItem_Middle)
        it.attemptMove(QgsLayoutPoint(x, y, Qgis.LayoutUnit.Millimeters))
        it.attemptResize(QgsLayoutSize(w, h, Qgis.LayoutUnit.Millimeters))
        it.setFrameEnabled(False)
        return self._poe(it, ident)


from qgis.core import QgsLayoutItem  # noqa: E402
QgsLayoutItem_Middle = QgsLayoutItem.ReferencePoint.Middle


def mapa(layout, ident, x, y, w, h, camadas, extensao):
    m = QgsLayoutItemMap(layout)
    m.setId(ident)
    m.attemptMove(QgsLayoutPoint(x, y, Qgis.LayoutUnit.Millimeters))
    m.attemptResize(QgsLayoutSize(w, h, Qgis.LayoutUnit.Millimeters))
    m.setCrs(QgsCoordinateReferenceSystem('EPSG:31984'))
    m.setKeepLayerSet(True)
    m.setLayers(camadas)
    m.setExtent(QgsRectangle(*extensao))
    m.setFrameEnabled(True)
    m.setFrameStrokeWidth(QgsLayoutMeasurement(0.7, Qgis.LayoutUnit.Millimeters))
    m.setFrameStrokeColor(QColor('#111111'))
    m.setBackgroundEnabled(False)
    layout.addLayoutItem(m)
    return m


def expressoes_de_extensao(m, xmin, ymin, xmax, ymax):
    dd = m.dataDefinedProperties()
    for prop, expr in ((QgsLayoutObject.MapXMin, xmin), (QgsLayoutObject.MapYMin, ymin),
                       (QgsLayoutObject.MapXMax, xmax), (QgsLayoutObject.MapYMax, ymax)):
        dd.setProperty(prop, QgsProperty.fromExpression(expr))
    m.setDataDefinedProperties(dd)


def grade(m):
    g = QgsLayoutItemMapGrid('GRADE UTM', m)
    m.grids().addGrid(g)
    g.setEnabled(True)
    g.setUnits(QgsLayoutItemMapGrid.GridUnit.MapUnit)
    g.setIntervalX(500)
    g.setIntervalY(500)
    g.setStyle(QgsLayoutItemMapGrid.GridStyle.Solid)
    g.setLineSymbol(linha('#ffffff', 0.3, 140))
    g.setFrameStyle(QgsLayoutItemMapGrid.FrameStyle.NoFrame)
    g.setAnnotationEnabled(True)
    g.setAnnotationFormat(QgsLayoutItemMapGrid.AnnotationFormat.Decimal)
    g.setAnnotationPrecision(0)
    g.setAnnotationTextFormat(formato(2.6))
    g.setAnnotationFrameDistance(1.0)
    B = QgsLayoutItemMapGrid.BorderSide
    D = QgsLayoutItemMapGrid.AnnotationDirection
    S = QgsLayoutItemMapGrid.DisplayMode
    for lado, direcao, mostra in ((B.Top, D.Horizontal, S.LongitudeOnly), (B.Bottom, D.Horizontal, S.LongitudeOnly),
                                  (B.Left, D.Vertical, S.LatitudeOnly), (B.Right, D.VerticalDescending, S.LatitudeOnly)):
        g.setAnnotationDisplay(mostra, lado)
        g.setAnnotationPosition(QgsLayoutItemMapGrid.AnnotationPosition.OutsideMapFrame, lado)
        g.setAnnotationDirection(direcao, lado)
    dd = g.dataDefinedProperties()
    for prop in (QgsLayoutObject.MapGridIntervalX, QgsLayoutObject.MapGridIntervalY):
        dd.setProperty(prop, QgsProperty.fromExpression("coalesce(attribute(@atlas_feature,'grade'), attribute(%s,'grade'))" % FOLHA1))
    g.setDataDefinedProperties(dd)


def imagens_inventadas(pasta):
    """Logos e assinatura inventados, só para o modelo e a prova (as de verdade o site põe no pacote)."""
    def grava(nome, w, h, desenho):
        img = QImage(w, h, QImage.Format.Format_ARGB32)
        img.fill(QColor(255, 255, 255, 0))
        p = QPainter(img)
        p.setRenderHint(QPainter.RenderHint.Antialiasing)
        desenho(p)
        p.end()
        img.save(os.path.join(pasta, nome))

    def logo(texto):
        def d(p):
            p.setPen(QPen(QColor('#111111'), 6))
            p.drawRect(3, 3, 794, 214)
            q = QFont(FONTE)
            q.setPixelSize(70)
            q.setBold(True)
            p.setFont(q)
            p.drawText(0, 0, 800, 220, int(Qt.AlignmentFlag.AlignCenter), texto)
        return d

    def assinatura(p):
        p.setPen(QPen(QColor('#112233'), 8))
        pts = [QPointF(20 + i * 22, 120 + (40 if i % 2 else -40) * (1 - i / 40)) for i in range(36)]
        p.drawPolyline(QPolygonF(pts))

    grava('logo-empresa.png', 800, 220, logo('EMPRESA EXEMPLO'))
    grava('logo-enel.png', 800, 220, logo('LOGO DA ENEL'))
    grava('assinatura.png', 840, 240, assinatura)


def caixa_no_quadro(c, w, h):
    """Alarga a caixa no lado curto para ter a proporção do quadro (w x h mm), centrada."""
    cx, cy = (c[0] + c[2]) / 2, (c[1] + c[3]) / 2
    lx, ly = c[2] - c[0], c[3] - c[1]
    lx, ly = max(lx, ly * w / h), max(ly, lx * h / w)
    return [cx - lx / 2, cy - ly / 2, cx + lx / 2, cy + ly / 2]


def caixa_do_ceara(estados):
    """Extensão fixa do mapinha de baixo: o Ceará com folga, em UTM 24S, arredondada ao km."""
    ce = next(f for f in estados.getFeatures() if f['sigla'] == 'CE')
    t = QgsCoordinateTransform(estados.crs(), QgsCoordinateReferenceSystem('EPSG:31984'), QgsProject.instance())
    r = t.transformBoundingBox(ce.geometry().boundingBox())
    folga = 0.12 * max(r.width(), r.height())
    c = caixa_no_quadro([r.xMinimum() - folga, r.yMinimum() - folga, r.xMaximum() + folga, r.yMaximum() + folga], 73, 114)
    return [round(v / 1000) * 1000 for v in c]


def expressao_mini1():
    # a caixa do mapinha de cima ({{MINI1_*}}, do site) alargada para a proporção do quadro (73 x 113 mm)
    x0, y0, x1, y1 = '{{MINI1_X0}}', '{{MINI1_Y0}}', '{{MINI1_X1}}', '{{MINI1_Y1}}'
    meia_l = 'max(%s - %s, (%s - %s) * 73 / 113) / 2' % (x1, x0, y1, y0)
    meia_a = 'max(%s - %s, (%s - %s) * 113 / 73) / 2' % (y1, y0, x1, x0)
    cx = '(%s + %s) / 2' % (x0, x1)
    cy = '(%s + %s) / 2' % (y0, y1)
    return ('%s - %s' % (cx, meia_l), '%s - %s' % (cy, meia_a), '%s + %s' % (cx, meia_l), '%s + %s' % (cy, meia_a))


def montar(pasta):
    dados = json.load(open(os.path.join(pasta, 'dados.json'), encoding='utf-8'))
    R = dados['rotulos']
    arquivos = {}
    for b in dados['blocos']:
        chave = 'AREA' if b['bloco'].startswith('AREA_') else b['bloco']
        if chave == 'AREA' and 'AREA' in arquivos:
            continue  # o modelo leva uma área só (kit_area_0); o site repete o bloco
        arquivos[chave] = b['arquivo']
    for b in OPCIONAIS + ['MUNICIPIOS', 'ESTADOS', 'FOLHAS', 'ETIQUETAS', 'QUADRO']:
        if b not in arquivos:
            raise SystemExit('os dados inventados não têm a camada %s: o modelo precisa de todas' % b)
    imagens_inventadas(pasta)

    proj = QgsProject.instance()
    proj.clear()
    proj.setCrs(QgsCoordinateReferenceSystem('EPSG:31984'))
    proj.setTitle('{{OS}} PLANTA')
    QgsExpressionContextUtils.setProjectVariable(proj, 'kit_folha_etiquetas', 1)
    proj.setFilePathStorage(Qgis.FilePathType.Relative)
    proj.setFileName(os.path.join(pasta, 'bruto.qgs'))

    # nomes na legenda (os de legendaDaPlanta); a área e o município levam marcador
    nomes = {
        'MT': '%s %s' % (R['construir'], R['nomeTipo']['MT']), 'BT': '%s %s' % (R['construir'], R['nomeTipo']['BT']),
        'CONJ': '%s %s' % (R['construir'], R['nomeTipo']['CONJ']), 'POSTES': R['posteNovo'], 'FAIXA': R['faixa'],
        'APP': R['app'], 'AGUA': R['agua'], 'AREA': '{{AREA_NOME}}', 'LIMPEZA': R['limpeza'], 'PODA': R['poda'],
        'SUPRESSAO': R['supressao'], 'UC': R['uc'], 'MUNICIPIO': '%s {{MUNICIPIO}}' % R['municipio'],
        'MUNICIPIOS': R['limiteMunicipal'], 'ESTADOS': R['limiteEstadual'], 'FOLHAS': 'FOLHAS', 'ETIQUETAS': 'ETIQUETAS',
        'QUADRO': 'QUADRO',
    }
    camadas = {}
    for bloco in DESENHO + ['QUADRO']:
        lyr = camada_vetor(pasta, bloco, arquivos[bloco], nomes[bloco])
        estilizar(lyr, bloco)
        camadas[bloco] = lyr
    foto = QgsRasterLayer(ESRI, 'FOTO DE SATÉLITE (Esri World Imagery)', 'wms')
    foto.setId(id_do('FOTO'))
    perfil_fixo(foto)
    camadas['FOTO'] = foto
    foto_zoom = QgsRasterLayer(ESRI_ZOOM, 'FOTO DE SATÉLITE, ZOOM MAIOR (Esri World Imagery)', 'wms')
    foto_zoom.setId(id_do('FOTO_ZOOM'))
    perfil_fixo(foto_zoom)
    camadas['FOTO_ZOOM'] = foto_zoom
    fotos = [foto_zoom, foto]  # de cima para baixo

    # árvore: de cima para baixo (a de cima desenha por último); o quadro é tabela, fica no fim
    raiz = proj.layerTreeRoot()
    for bloco in list(reversed(DESENHO)) + ['QUADRO', 'FOTO_ZOOM', 'FOTO']:
        proj.addMapLayer(camadas[bloco], False)
        raiz.addLayer(camadas[bloco])

    # ---------- layout ----------
    layout = QgsPrintLayout(proj)
    layout.initializeDefaults()
    layout.setName('PLANTA')
    layout.pageCollection().page(0).setPageSize('A3', QgsLayoutItemPage.Orientation.Portrait)
    layout.renderContext().setDpi(300)
    for chave, valor in (('singleFile', True), ('atlasRasterFormat', 'png'), ('pdfTextFormat', 1), ('forceVector', False),
                         ('rasterize', False), ('pdfIncludeMetadata', True), ('pdfAppendGeoreference', True),
                         ('pdfSimplify', True), ('pdfDisableRasterTiles', False), ('imageCropToContents', False),
                         ('exportWorldFile', False)):
        layout.setCustomProperty(chave, valor)
    proj.layoutManager().addLayout(layout)
    F = Folha(layout)

    atlas = layout.atlas()
    atlas.setCoverageLayer(camadas['FOLHAS'])
    atlas.setEnabled(True)
    atlas.setHideCoverage(False)
    atlas.setSortFeatures(True)
    atlas.setSortExpression('"folha"')
    atlas.setSortAscending(True)
    atlas.setFilenameExpression('"arquivo"')
    atlas.setPageNameExpression('"folha"')

    folha1 = dados['folhas'][0]['caixa']
    # moldura e título
    F.retangulo(8, 8, 281, 404, 0.6)
    F.texto('[% "titulo" %]', 148.5, 30, 6.2, 'middle', True, largura=270, ident='titulo')

    # mapa principal: a caixa da folha do atlas
    principal = mapa(layout, 'mapa', 15, 40, 190, 232, [camadas[b] for b in MAPA_PRINCIPAL] + fotos, folha1)
    # sem folha do atlas (o projeto acabou de abrir), a folha 1: sem isso a extensão vira NaN ao abrir e o
    # QGIS guarda essa proporção NaN, e o mapa sai em branco em todas as folhas
    # (ao abrir, @atlas_geometry é uma geometria vazia, não nula: por isso is_empty_or_null e não coalesce)
    g = 'if(is_empty_or_null(@atlas_geometry), geometry(%s), @atlas_geometry)' % FOLHA1
    expressoes_de_extensao(principal, 'x_min(%s)' % g, 'y_min(%s)' % g, 'x_max(%s)' % g, 'y_max(%s)' % g)
    grade(principal)
    F.norte(26, 60, 1.0, True)  # o N fica dentro do mapa (y 50), longe da borda e dos números da grade
    # escala gráfica: 2 segmentos; no 3.44 o mínimo e o máximo do "ajuste" valem para a barra inteira (medido)
    F.retangulo(145, 245, 58, 17, 0, '#ffffff', 217, ident='fundo_escala')
    sb = QgsLayoutItemScaleBar(layout)
    sb.setId('escala_grafica')
    sb.setStyle('Single Box')
    sb.setLinkedMap(principal)
    sb.setUnits(Qgis.DistanceUnit.Meters)
    sb.setMapUnitsPerScaleBarUnit(1)
    sb.setUnitLabel('m')
    sb.setNumberOfSegments(2)
    sb.setNumberOfSegmentsLeft(0)
    sb.setSegmentSizeMode(Qgis.ScaleBarSegmentSizeMode.FitWidth)
    sb.setMinimumBarWidth(30)
    sb.setMaximumBarWidth(50)
    sb.setUnitsPerSegment(100)
    sb.setHeight(2.2)
    sb.setTextFormat(formato(2.6))
    sb.setLabelBarSpace(0.6)
    sb.setBoxContentSpace(0.5)
    sb.setBackgroundEnabled(False)
    sb.setFrameEnabled(False)
    sb.setReferencePoint(QgsLayoutItem.ReferencePoint.UpperMiddle)
    layout.addLayoutItem(sb)
    sb.attemptMove(QgsLayoutPoint(174, 246.5, Qgis.LayoutUnit.Millimeters))
    F.texto('ESCALA 1:[% format_number("escala",0,\'pt\') %]', 174, 259.6, 2.4, 'middle', largura=50, ident='escala_texto')
    F.texto(CREDITO, 203, 270.5, 1.9, 'end', hexa='#ffffff', largura=186, contorno=0.25, ident='credito')

    # mapinha 1: o município da obra entre os vizinhos ({{MINI1_*}})
    mini = dados['marcadores']
    c1 = caixa_no_quadro([float(mini['MINI1_X0']), float(mini['MINI1_Y0']), float(mini['MINI1_X1']), float(mini['MINI1_Y1'])], 73, 113)
    m1 = mapa(layout, 'mini1', 210, 40, 73, 113, [camadas[b] for b in MINI1] + fotos, c1)
    expressoes_de_extensao(m1, *expressao_mini1())
    F.norte(275, 50, 0.7)
    # mapinha 2: o Ceará entre os estados, extensão fixa
    m2 = mapa(layout, 'mini2', 210, 158, 73, 114, [camadas[b] for b in MINI2] + fotos, caixa_do_ceara(camadas['ESTADOS']))
    F.norte(275, 168, 0.7)

    # ---------- parte de baixo ----------
    F.retangulo(15, 280, 268, 126, 0.35)
    F.linha(148, 280, 148, 406, 0.35)
    # legenda (só os blocos que o site deixar; ordem de legendaDaPlanta)
    F.texto('LEGENDA', 81.5, 284.5, 2.6, 'middle', largura=60)
    F.linha(15, 286, 148, 286)
    leg = QgsLayoutItemLegend(layout)
    leg.setId('legenda')
    leg.setTitle('')
    leg.setAutoUpdateModel(False)
    arvore = leg.model().rootGroup()
    arvore.removeAllChildren()
    for bloco in LEGENDA:
        no = arvore.addLayer(camadas[bloco])
        no.setName(nomes[bloco])
        no.setUseLayerName(False)
        if bloco == 'MUNICIPIO':
            # a cor do mapa é data-defined (transparente no mapa principal) e a legenda desenhava a amostra
            # transparente: a legenda leva o seu próprio símbolo, magenta como no rascunho
            QgsMapLayerLegendUtils.setLegendNodeCustomSymbol(no, 0, preenchimento(COR['MUNICIPIO'], 255))
        if bloco in LEGENDA_SO_POLIGONO:
            # uma linha só, como as outras: só o símbolo do polígono, com o nome da legenda e sem o título da camada
            QgsMapLayerLegendUtils.setLegendNodeOrder(no, [0])
            QgsMapLayerLegendUtils.setLegendNodeUserLabel(no, 0, nomes[bloco])
            QgsLegendRenderer.setNodeLegendStyle(no, QgsLegendStyle.Style.Hidden)
    leg.setColumnCount(2)
    leg.setEqualColumnWidth(True)
    leg.setSplitLayer(False)
    leg.setSymbolWidth(14)
    leg.setSymbolHeight(2.4)
    leg.setColumnSpace(4)
    leg.setBoxSpace(1.2)
    leg.setResizeToContents(False)
    leg.rstyle(QgsLegendStyle.Style.SymbolLabel).setTextFormat(formato(2.2))
    # 15 itens no máximo: 8 linhas de 2 colunas cabem nos 33 mm entre LEGENDA e OBSERVAÇÕES
    leg.rstyle(QgsLegendStyle.Style.Symbol).setMargin(QgsLegendStyle.Side.Top, 0.9)
    leg.rstyle(QgsLegendStyle.Style.SymbolLabel).setMargin(QgsLegendStyle.Side.Top, 0.9)
    leg.rstyle(QgsLegendStyle.Style.Subgroup).setTextFormat(formato(2.2))
    leg.setFrameEnabled(False)
    leg.setBackgroundEnabled(False)
    layout.addLayoutItem(leg)
    leg.attemptMove(QgsLayoutPoint(15.5, 286.3, Qgis.LayoutUnit.Millimeters))
    leg.attemptResize(QgsLayoutSize(132, 33.4, Qgis.LayoutUnit.Millimeters))

    # observações
    F.linha(15, 320, 148, 320)
    F.texto('OBSERVAÇÕES', 81.5, 324, 2.6, 'middle', largura=60)
    F.linha(15, 325.5, 148, 325.5)
    F.texto('DP   DOMÍNIO PÚBLICO', 19, 331, 2.3, largura=80)
    # quadro: características ambientais
    F.linha(15, 335, 148, 335)
    F.linha(113, 335, 113, 346)
    F.texto('CARACTERÍSTICAS AMBIENTAIS', 64, 342.5, 3.4, 'middle', largura=96)
    F.texto('MEDIDA', 130.5, 340.5, 3, 'middle', largura=34)
    F.texto('(m e ha)', 130.5, 344.5, 3, 'middle', largura=34)
    tabela = QgsLayoutItemAttributeTable.create(layout)
    tabela.setVectorLayer(camadas['QUADRO'])
    tabela.setSource(QgsLayoutItemAttributeTable.ContentSource.LayerAttributes)
    margem = 1.5
    grade_tabela = 0.3
    colunas = []
    for atributo, largura, alinha in (('texto', 98, Qt.AlignmentFlag.AlignLeft), ('medida', 35, Qt.AlignmentFlag.AlignLeft)):
        c = QgsLayoutTableColumn()
        c.setAttribute(atributo)
        c.setHeading('')
        c.setWidth(largura - 2 * margem - 1.5 * grade_tabela)  # a coluna inteira (margens e linhas) mede 98 e 35 mm
        c.setHAlignment(alinha)
        c.setVAlignment(Qt.AlignmentFlag.AlignVCenter)
        colunas.append(c)
    tabela.setColumns(colunas)
    ordem = QgsLayoutTableColumn()
    ordem.setAttribute('ordem')
    ordem.setSortOrder(Qt.SortOrder.AscendingOrder)
    tabela.setSortColumns([ordem])
    tabela.setFilterFeatures(True)
    tabela.setFeatureFilter("\"folha\" = attribute(@atlas_feature,'folha')")
    tabela.setMaximumNumberOfFeatures(200)
    tabela.setHeaderMode(QgsLayoutTable.HeaderMode.NoHeaders)
    tabela.setContentTextFormat(formato(2.4))
    tabela.setWrapBehavior(QgsLayoutTable.WrapBehavior.WrapText)
    tabela.setCellMargin(margem)
    tabela.setShowGrid(True)
    tabela.setHorizontalGrid(True)
    tabela.setVerticalGrid(True)
    tabela.setGridStrokeWidth(grade_tabela)
    tabela.setGridColor(QColor('#111111'))
    tabela.setBackgroundColor(QColor(255, 255, 255, 0))
    tabela.setEmptyTableBehavior(QgsLayoutTable.EmptyTableMode.HideTable)
    tabela.setResizeMode(QgsLayoutMultiFrame.ResizeMode.UseExistingFrames)
    layout.addMultiFrame(tabela)
    quadro = QgsLayoutFrame(layout, tabela)
    quadro.setId('quadro')
    quadro.attemptMove(QgsLayoutPoint(15, 346, Qgis.LayoutUnit.Millimeters))
    quadro.attemptResize(QgsLayoutSize(133, 60, Qgis.LayoutUnit.Millimeters))
    quadro.setFrameEnabled(False)
    tabela.addFrame(quadro)

    # ---------- carimbo ----------
    for x1, y1, x2, y2 in ((148, 296, 283, 296), (182, 296, 182, 334), (148, 309, 182, 309), (148, 322, 182, 322),
                           (148, 334, 283, 334), (148, 361, 283, 361), (148, 373, 283, 373), (148, 385, 283, 385),
                           (148, 392, 283, 392), (155, 385, 155, 406), (226, 385, 226, 406), (248, 385, 248, 406)):
        F.linha(x1, y1, x2, y2)
    F.imagem(os.path.join(pasta, 'logo-empresa.png'), 151, 283, 40, 11, 'logo_empresa')
    for k, txt in enumerate(('{{EMPRESA}}', '{{EMPRESA_ENDERECO}}', 'CNPJ {{EMPRESA_CNPJ}}', '{{EMPRESA_EMAIL}}')):
        F.texto(txt, 236, 285 + 3 * k, 1.9, largura=46)
    F.texto('DATA:', 150, 299.5, 2.2, largura=20)
    F.texto('PROJETO:', 184, 299.5, 2.2, largura=20)
    F.texto('REVISÃO:', 150, 312.5, 2.2, largura=20)
    F.texto('ESCALA:', 150, 325.5, 2.2, largura=20)
    F.texto('{{DATA}}', 155, 305, 2.6, largura=26)
    F.texto('1:[% format_number("escala",0,\'pt\') %]', 157, 331, 2.6, largura=24, ident='escala_carimbo')
    F.imagem(os.path.join(pasta, 'assinatura.png'), 206, 300.5, 54, 15, 'assinatura')
    F.linha(196, 316, 270, 316, 0.25)
    F.texto('{{RT}}', 233, 320, 2.9, 'middle', True, largura=96)
    F.texto('Engenheiro Eletricista', 233, 324, 2.5, 'middle', largura=96)
    F.texto('CREA {{RT_REGISTRO}}', 233, 328, 2.5, 'middle', largura=96)
    F.texto('{{RT_EMAIL}}', 233, 331.6, 2.2, 'middle', largura=96)
    F.imagem(os.path.join(pasta, 'logo-enel.png'), 156, 339, 46, 18, 'logo_enel')
    F.texto('MV Operating Unit Brazil', 210, 346, 2.6, largura=72)
    F.texto('MV Operating Unit Ceará', 210, 350, 2.6, largura=72)
    F.texto('LINHA DE DISTRIBUIÇÃO DE MÉDIA E BAIXA TENSÃO:', 150, 364.5, 2.0, largura=130)
    F.texto('{{LINHA}}', 165, 370, 2.5, largura=116)
    F.texto('TÍTULO:', 150, 376.5, 2.0, largura=20)
    F.texto('PROJETO GEORREFERENCIADO', 155, 380, 2.3, largura=126)
    F.texto('COORDENADAS UTM / DATUM SIRGAS 2000 / ZONA 24S', 155, 383.4, 2.3, largura=126)
    for txt, x in (('REV', 151.5), ('DESCRIÇÃO DA REVISÃO', 190), ('DATA', 237), ('PROJETO', 265)):
        F.texto(txt, x, 389.6, 1.9, 'middle', largura=30 if x > 160 else 7)
    F.texto('00', 149.5, 400, 2.1, largura=6)
    F.texto('PROJETO INICIAL', 158, 400, 2.1, largura=66)
    F.texto('{{DATA}}', 229, 400, 2.1, largura=19)
    F.texto('{{RT}}', 250, 400, 2.1, largura=33)

    if not proj.write():
        raise SystemExit('não consegui gravar o projeto bruto')
    return os.path.join(pasta, 'bruto.qgs'), arquivos


# ---------- do projeto gravado ao modelo com marcadores ----------

def comentario(el, nome):
    """Põe <!--INI:nome--> antes e <!--FIM:nome--> depois do elemento, sem mexer no resto."""
    ini = etree.Comment('INI:%s' % nome)
    fim = etree.Comment('FIM:%s' % nome)
    pai = el.getparent()
    i = pai.index(el)
    rabo = el.tail
    pai.insert(i, ini)
    ini.tail = rabo
    pai.insert(i + 2, fim)
    el.tail = ''
    fim.tail = rabo


def citam(raiz, ident):
    """Os elementos que citam a camada: o <maplayer> inteiro e cada item de lista, árvore, legenda e mapa."""
    saida = []
    for el in raiz.iter():
        if not isinstance(el.tag, str):
            continue
        texto = (el.text or '').strip()
        tem_attr = any(v == ident for v in el.attrib.values())
        if el.tag == 'id' and texto == ident and el.getparent().tag == 'maplayer':
            saida.append(el.getparent())
        elif tem_attr or (texto == ident and len(el) == 0):
            saida.append(el)
    # o mais de fora só: um elemento dentro de outro que já entra no bloco não precisa de outro comentário
    fora = []
    for el in saida:
        if not any(o is not el and el in o.iter() for o in saida):
            fora.append(el)
    return fora


def ordenar_atributos(raiz):
    for el in raiz.iter():
        if isinstance(el.tag, str) and len(el.attrib) > 1:
            pares = sorted(el.attrib.items())
            el.attrib.clear()
            for k, v in pares:
                el.set(k, v)


def xml_em_ordem(texto):
    r = etree.fromstring(texto.encode('utf-8'))
    ordenar_atributos(r)
    for el in r.iter('Option'):
        v = el.get('value') or ''
        if v.startswith('<'):
            el.set('value', xml_em_ordem(v))
    return etree.tostring(r, encoding='unicode')


def transformar(bruto, arquivos):
    texto = open(bruto, encoding='utf-8').read()
    # o conjunto de camadas dos mapas grava o caminho inteiro do arquivo: vira relativo, como o resto
    pasta = os.path.dirname(bruto)
    for p in (pasta, pasta.replace('\\', '/')):
        for sep in ('\\', '/'):
            texto = texto.replace(p + sep, './')
    # o nome do arquivo da área vira marcador (fonte da camada, legenda e mapas)
    texto = texto.replace(arquivos['AREA'], '{{AREA_ARQUIVO}}')
    parser = etree.XMLParser(remove_blank_text=False)
    raiz = etree.fromstring(texto.encode('utf-8'), parser)

    # listas que o QGIS grava na ordem de um hash (muda a cada execução): ficam em ordem pelo id
    for pai in raiz.iter('individual-layer-settings'):
        filhos = sorted(pai, key=lambda e: e.get('id') or '')
        rabo = filhos[-1].tail if len(filhos) else None
        for e in filhos:
            pai.remove(e)
        for e in filhos:
            e.tail = pai.text
            pai.append(e)
        if len(filhos):
            filhos[-1].tail = rabo

    # dados pessoais e do PC
    for a in ('saveUser', 'saveUserFull', 'saveDateTime'):
        raiz.attrib.pop(a, None)
    for el in raiz.iter('homePath'):
        el.set('path', '')
    for meta in raiz.iter('projectMetadata'):
        for el in list(meta):
            if el.tag == 'creation':
                meta.remove(el)
            elif el.tag == 'author':
                el.text = ''
            elif el.tag == 'dates':
                for d in list(el):
                    el.remove(d)
    # o banco de estilos do projeto é um anexo sorteado a cada gravação, que o .qgs nem leva
    for el in raiz.iter('ProjectStyleSettings'):
        el.attrib.pop('projectStyleId', None)

    # mapinha 1: a extensão gravada também vira marcador (as expressões alargam para a proporção)
    for item in raiz.iter('LayoutItem'):
        if item.get('id') == 'mini1':
            ext = item.find('Extent')
            for attr, m in (('xmin', 'MINI1_X0'), ('ymin', 'MINI1_Y0'), ('xmax', 'MINI1_X1'), ('ymax', 'MINI1_Y1')):
                ext.set(attr, '{{%s}}' % m)
    # quadro: a letra é a de montarPlanta (fonteQuadro)
    achou_fonte = False
    for mf in raiz.iter('LayoutMultiFrame'):
        if mf.get('vectorLayer') == id_do('QUADRO') or mf.find('contentTextFormat') is not None:
            for ts in mf.iterfind('contentTextFormat/text-style'):
                ts.set('fontSize', '{{FONTE_QUADRO}}')
                achou_fonte = True
    if not achou_fonte:
        raise SystemExit('não achei a fonte do quadro no projeto')

    # blocos das camadas opcionais
    for bloco in OPCIONAIS:
        ident = id_do(bloco)
        els = citam(raiz, ident)
        if not els:
            raise SystemExit('nada cita %s' % ident)
        for el in els:
            comentario(el, bloco)
    # imagens do carimbo
    for item in raiz.iter('LayoutItem'):
        nome = {'logo_empresa': 'LOGO_EMPRESA', 'logo_enel': 'LOGO_ENEL', 'assinatura': 'ASSINATURA'}.get(item.get('id'))
        if nome:
            comentario(item, nome)
    # TRECHOS: a regra do retângulo e a do rótulo na camada FOLHAS
    for ml in raiz.iter('maplayer'):
        if ml.findtext('id') == id_do('FOLHAS'):
            regras = [r for r in ml.iter('rule') if r.get('description') == 'TRECHO' or r.get('label') == 'TRECHO']
            if len(regras) != 2:
                raise SystemExit('esperava 2 regras TRECHO na camada FOLHAS, achei %d' % len(regras))
            for r in regras:
                comentario(r, 'TRECHOS')

    # o Qt grava os atributos numa ordem que muda a cada execução: ficam em ordem alfabética,
    # também nos símbolos gravados como texto dentro de um atributo (ex.: a linha da chamada)
    ordenar_atributos(raiz)
    for el in raiz.iter('Option'):
        v = el.get('value') or ''
        if v.startswith('<'):
            el.set('value', xml_em_ordem(v))
    saida = etree.tostring(raiz, encoding='unicode')
    # ids aleatórios do QGIS (símbolos, itens do layout) viram uma sequência fixa, na ordem em que aparecem
    vistos = {}

    def troca(m):
        u = m.group(0).lower()
        if u not in vistos:
            vistos[u] = '{00000000-0000-0000-0000-%012d}' % (len(vistos) + 1)
        return vistos[u]
    saida = re.sub(r'\{[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\}', troca, saida)
    # a camada de anotações leva o mesmo tipo de id, com sublinhado
    saida = re.sub(r'Annotations_[0-9a-fA-F]{8}(_[0-9a-fA-F]{4}){3}_[0-9a-fA-F]{12}', 'Annotations_planta', saida)
    return "<!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>\n" + saida + '\n'


def main():
    if len(sys.argv) < 2:
        raise SystemExit('Uso: modelo-planta.py <pasta com dados.json e as camadas>')
    pasta = os.path.abspath(sys.argv[1])
    app = QgsApplication([], False)
    app.initQgis()
    try:
        bruto, arquivos = montar(pasta)
        modelo = transformar(bruto, arquivos)
        os.makedirs(os.path.dirname(SAIDA), exist_ok=True)
        with open(SAIDA, 'w', encoding='utf-8', newline='\n') as f:
            f.write(modelo)
        print('modelo gravado: %s (%d bytes)' % (SAIDA, len(modelo.encode('utf-8'))))
    finally:
        QgsProject.instance().clear()
        app.exitQgis()


if __name__ == '__main__':
    main()
