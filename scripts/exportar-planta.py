# Abre o projeto .qgz de uma pasta e exporta a planta com as opções gravadas no layout PLANTA:
# o PDF (todas as folhas num arquivo só) e uma imagem por folha, com o nome que o atlas dá ("arquivo" de FOLHAS).
# Imprime se cada camada ficou válida.
#
# Uso: "C:\Program Files\QGIS 3.44.15\bin\python-qgis-ltr.bat" scripts/exportar-planta.py <pasta> [--sem-foto]
#   --sem-foto  tira as camadas da foto da Esri antes de exportar (os testes não usam a internet)
import glob
import os
import sys

from qgis.core import Qgis, QgsApplication, QgsLayoutExporter, QgsProject


def opcao(layout, chave, padrao):
    v = layout.customProperty(chave, padrao)
    if isinstance(padrao, bool):
        return v in (True, 'true', '1', 1)
    if isinstance(padrao, int):
        return int(v)
    return str(v)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    sem_foto = '--sem-foto' in sys.argv
    if len(args) != 1:
        raise SystemExit('Uso: exportar-planta.py <pasta> [--sem-foto]')
    pasta = os.path.abspath(args[0])
    projetos = sorted(glob.glob(os.path.join(pasta, '*.qgz')))
    if len(projetos) != 1:
        raise SystemExit('esperava um .qgz na pasta, achei %d' % len(projetos))
    caminho = projetos[0]
    # "<OS> PLANTA.qgz" vira "<OS> PLANTA GEORREFERENCIADA.pdf", o mesmo nome do DXF
    base = os.path.splitext(os.path.basename(caminho))[0]
    pdf = os.path.join(pasta, base + ' GEORREFERENCIADA.pdf')

    app = QgsApplication([], False)
    app.initQgis()
    codigo = 0
    try:
        proj = QgsProject.instance()
        if not proj.read(caminho):
            raise SystemExit('o QGIS não abriu o projeto: %s' % caminho)
        if sem_foto:
            for lyr in list(proj.mapLayers().values()):
                if lyr.id().startswith('kit_foto'):  # as duas camadas da Esri
                    proj.removeMapLayer(lyr.id())
        for ident in sorted(proj.mapLayers()):
            lyr = proj.mapLayer(ident)
            n = lyr.featureCount() if hasattr(lyr, 'featureCount') else ''
            print('camada %-16s %s %s' % (ident, 'válida' if lyr.isValid() else 'INVÁLIDA', n))
            if not lyr.isValid():
                codigo = 2

        layout = proj.layoutManager().layoutByName('PLANTA')
        if layout is None:
            raise SystemExit('o projeto não tem o layout PLANTA')
        atlas = layout.atlas()
        dpi = layout.renderContext().dpi()

        p = QgsLayoutExporter.PdfExportSettings()
        p.dpi = dpi
        p.rasterizeWholeImage = opcao(layout, 'rasterize', False)
        p.forceVectorOutput = opcao(layout, 'forceVector', False)
        p.exportMetadata = opcao(layout, 'pdfIncludeMetadata', True)
        p.appendGeoreference = opcao(layout, 'pdfAppendGeoreference', True)
        p.simplifyGeometries = opcao(layout, 'pdfSimplify', True)
        p.textRenderFormat = Qgis.TextRenderFormat(opcao(layout, 'pdfTextFormat', 0))
        if opcao(layout, 'pdfDisableRasterTiles', False):
            p.flags = p.flags | Qgis.LayoutRenderFlag.DisableTiledRasterLayerRenders
        if not opcao(layout, 'singleFile', True):
            raise SystemExit('o layout não está em "um arquivo só"; o pacote espera um PDF só')
        r, erro = QgsLayoutExporter.exportToPdf(atlas, pdf, p)
        print('pdf: %s (%s)' % (pdf, 'ok' if r == QgsLayoutExporter.ExportResult.Success else 'ERRO %s %s' % (r, erro)))
        if r != QgsLayoutExporter.ExportResult.Success:
            codigo = 1

        i = QgsLayoutExporter.ImageExportSettings()
        i.dpi = dpi
        i.cropToContents = opcao(layout, 'imageCropToContents', False)
        i.generateWorldFile = opcao(layout, 'exportWorldFile', False)
        formato = opcao(layout, 'atlasRasterFormat', 'png')
        r, erro = QgsLayoutExporter.exportToImage(atlas, os.path.join(pasta, 'folha'), formato, i)
        print('imagens: %s' % ('ok' if r == QgsLayoutExporter.ExportResult.Success else 'ERRO %s %s' % (r, erro)))
        if r != QgsLayoutExporter.ExportResult.Success:
            codigo = 1
        if atlas.beginRender():
            for k in range(atlas.count()):
                atlas.seekTo(k)
                print('imagem: %s.%s' % (atlas.currentFilename(), formato))
            atlas.endRender()
    finally:
        QgsProject.instance().clear()
        app.exitQgis()
    sys.exit(codigo)


if __name__ == '__main__':
    main()
