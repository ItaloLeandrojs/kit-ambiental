# Gera os formulários vazios da relação dos postes e do quadro de distribuição da SOP
# a partir dos arquivos enviados numa obra (nunca no repositório): apaga todo dado de obra.
# Uso: python scripts/modelos-sop.py <RELAÇÃO DOS POSTES.xlsx> <QUADRO DE DISTRIBUIÇÃO DE REDE.xls> [pasta de saída]
import sys, copy
import openpyxl, xlrd
from openpyxl.styles import Font, Alignment, Border, Side, PatternFill
from openpyxl.utils import get_column_letter

if len(sys.argv) < 3:
    sys.exit(__doc__)
rel_ent, quadro_ent = sys.argv[1], sys.argv[2]
saida = sys.argv[3] if len(sys.argv) > 3 else 'public/modelos'

# ---- relação: fica o título (linha 1) e o cabeçalho (linha 2); linha 3 vazia só com o estilo de dado
wb = openpyxl.load_workbook(rel_ent)
for nome in wb.sheetnames[1:]:
    del wb[nome]
ws = wb.active
for m in list(ws.merged_cells.ranges):
    if m.min_row > 2:
        ws.unmerge_cells(str(m))
for linha in ws.iter_rows(min_row=3, max_row=ws.max_row):
    for c in linha:
        c.value = None
if ws.max_row > 3:
    ws.delete_rows(4, ws.max_row - 3)
wb.save(saida + '/sop-relacao-postes.xlsx')

# ---- quadro: .xls -> .xlsx; fica o cabeçalho (linhas 1 a 5) e a linha 6 vazia com o estilo de dado
b = xlrd.open_workbook(quadro_ent, formatting_info=True)
s = b.sheet_by_index(0)
novo = openpyxl.Workbook()
w = novo.active
w.title = 'Plan1'
LADO = {0: None, 1: 'thin', 2: 'medium', 3: 'dashed', 4: 'dotted', 5: 'thick', 6: 'double', 7: 'hair'}
def borda(x):
    f = lambda c: Side(style=LADO.get(c, 'thin')) if c else Side()
    return Border(left=f(x.border.left_line_style), right=f(x.border.right_line_style),
                  top=f(x.border.top_line_style), bottom=f(x.border.bottom_line_style))
H = {0: None, 1: 'left', 2: 'center', 3: 'right', 5: 'justify'}
V = {0: 'top', 1: 'center', 2: 'bottom'}
def cor(i):
    c = b.colour_map.get(i)
    return None if not c else '%02X%02X%02X' % c
LINHAS = 6
for r in range(LINHAS):
    for c in range(s.ncols):
        cel = w.cell(row=r + 1, column=c + 1)
        v = s.cell_value(r, c)
        if r < 5 and v != '':
            cel.value = v
        x = b.xf_list[s.cell_xf_index(r, c)]
        f = b.font_list[x.font_index]
        cel.font = Font(name=f.name, size=f.height / 20, bold=bool(f.bold), italic=bool(f.italic))
        cel.alignment = Alignment(horizontal=H.get(x.alignment.hor_align), vertical=V.get(x.alignment.vert_align),
                                  wrap_text=bool(x.alignment.text_wrapped))
        cel.border = borda(x)
        if x.background.fill_pattern == 1:
            k = cor(x.background.pattern_colour_index)
            if k:
                cel.fill = PatternFill('solid', fgColor=k)
for (r1, r2, c1, c2) in s.merged_cells:
    if r2 <= LINHAS:
        w.merge_cells(start_row=r1 + 1, end_row=r2, start_column=c1 + 1, end_column=c2)
for c, info in s.colinfo_map.items():
    w.column_dimensions[get_column_letter(c + 1)].width = info.width / 256
for r, info in s.rowinfo_map.items():
    if r < LINHAS and info.height:
        w.row_dimensions[r + 1].height = info.height / 20
novo.save(saida + '/sop-quadro.xlsx')
