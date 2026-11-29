# Gera tests/dados/gom-ficticio.xls (Excel 97-2003) com dados inventados, no formato do Relatório de Gestão da Obra.
# Uso: powershell -File scripts/gom-ficticio.ps1
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$saida = Join-Path $raiz 'tests\dados\gom-ficticio.xls'
New-Item -ItemType Directory -Force (Split-Path $saida) | Out-Null
if (Test-Path $saida) { Remove-Item $saida -Force }

$linhas = @(
  ,@('Relatório de Gestão da Obra')
  ,@('Orçamento :', '0000000001 RUA FICTICIA 0 CIDADE')
  ,@()
  ,@('::Apartados')
  ,@('Apartado', 'Descrição')
  ,@('1', 'IMPLANTAR FICTICIO')
  ,@('3', 'RETIRAR FICTICIO')
  ,@('4', 'OUTRO FICTICIO')
  ,@()
  ,@('::Unidade')
  ,@('Apartado', 'Seq.', 'Unidades ', '', 'Qtde.', 'Enc.', 'Preço', 'Total')
  ,@('1', '1', 'MB1CAA1/0S_S', 'TANG 2F FICTICIA', 3, '', 10, 30)
  ,@('3', '2', 'S2N_E', 'ESTRUTURA FICTICIA', 2, '', 10, 20)
  ,@()
  ,@('::Materiais')
  ,@('Apartado', 'Seq.', 'Materiais', '', 'Qtde.', 'Und. Med.', 'Preço', 'Total')
  ,@('1', '1', '231233', 'POSTE,CONC,DT, 600/12M,GSS002', 6, 'UN', 10, 60)
  ,@('1', '2', '310605', 'CABO,AL NU,CAA, 1/0AWG,GSC003', 217.27, 'KG', 10, 2172.7)
  ,@('3', '3', '231605', 'POSTE,SUCATA,CONC, 300/ 9B', 2, 'UN', 10, 20)
  ,@('4', '4', '999999', 'MATERIAL FICTICIO', 1, 'UN', 10, 10)
  ,@()
  ,@('::Mão de Obra')
  ,@('Apartado', 'Seq.', 'Mão de Obra', '', 'Qtde.', 'Enc.', 'Preço', 'Total')
  ,@('1', '1', 'MO0001', 'SERVICO FICTICIO', 1, '', 10, 10)
)

$xl = New-Object -ComObject Excel.Application
$nomeOriginal = $xl.UserName
$xl.Visible = $false
$xl.DisplayAlerts = $false
try {
  $xl.UserName = 'kit-ambiental'
  $wb = $xl.Workbooks.Add()
  $ws = $wb.Worksheets.Item(1)
  $ws.Cells.NumberFormat = '@'
  $l = 1
  foreach ($linha in $linhas) {
    for ($c = 0; $c -lt $linha.Count; $c++) {
      $v = $linha[$c]
      $cel = $ws.Cells.Item($l, $c + 1)
      if ($v -is [string]) { if ($v -ne '') { $cel.Value2 = $v } }
      else { $cel.NumberFormat = '0.00'; $cel.Value2 = [double]$v }
    }
    $l++
  }
  # As propriedades do documento só abrem por reflexão no PowerShell; limpa autor e afins.
  $props = $wb.BuiltinDocumentProperties
  $tipo = [System.__ComObject]
  foreach ($nome in 'Author', 'Last Author', 'Company', 'Manager', 'Title', 'Subject', 'Comments', 'Keywords', 'Category') {
    try {
      $item = $tipo.InvokeMember('Item', 'GetProperty', $null, $props, @($nome))
      $tipo.InvokeMember('Value', 'SetProperty', $null, $item, @('kit-ambiental')) | Out-Null
    } catch { }
  }
  $wb.SaveAs($saida, 56)
  $wb.Close($false)
} finally {
  try { $xl.UserName = $nomeOriginal } catch { }
  $xl.Quit()
  [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($xl)
}
# O Excel regrava o "último autor" com o nome da conta ao salvar. Troca, por texto neutro de mesmo tamanho,
# exatamente os nomes que a própria máquina informa (nome do Excel e usuário do Windows), em 8 e em 16 bits.
$bytes = [System.IO.File]::ReadAllBytes($saida)
foreach ($nome in @($nomeOriginal, $env:USERNAME)) {
  if ([string]::IsNullOrWhiteSpace($nome)) { continue }
  $neutro = 'kit-ambiental'.PadRight($nome.Length, 'x').Substring(0, $nome.Length)
  foreach ($cod in @([System.Text.Encoding]::GetEncoding(28591), [System.Text.Encoding]::Unicode)) {
    $texto = $cod.GetString($bytes)
    $passo = $cod.GetByteCount('a')
    foreach ($m in [regex]::Matches($texto, [regex]::Escape($nome), 'IgnoreCase')) {
      $novo = $cod.GetBytes($neutro)
      [Array]::Copy($novo, 0, $bytes, $m.Index * $passo, $novo.Length)
    }
  }
}
[System.IO.File]::WriteAllBytes($saida, $bytes)
Write-Host "Gerado: $saida"
