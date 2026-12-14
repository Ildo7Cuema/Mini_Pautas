import * as XLSX from 'xlsx'

export interface PersonnelSheetExcelOptions {
    /** Nome da folha dentro do ficheiro (máx. 31 caracteres). */
    sheetName: string
    filename: string
    /** Rótulos das colunas escolhidas, por esta ordem. A coluna Nº é acrescentada. */
    columns: string[]
    rows: string[][]
}

/**
 * Lista em Excel no mesmo formato de grelha da impressão PDF:
 * Nº + colunas seleccionadas, uma linha por registo.
 */
export function exportPersonnelSheetExcel(options: PersonnelSheetExcelOptions): void {
    const { sheetName, filename, columns, rows } = options

    if (!columns.length) {
        throw new Error('Seleccione pelo menos um campo para exportar.')
    }

    const data = rows.map((row, index) => {
        const record: Record<string, string | number> = { 'Nº': index + 1 }
        columns.forEach((label, colIndex) => {
            record[label] = row[colIndex] || ''
        })
        return record
    })

    const workbook = XLSX.utils.book_new()
    const sheet = XLSX.utils.json_to_sheet(
        data.length
            ? data
            : [
                  columns.reduce<Record<string, string | number>>(
                      (acc, label) => {
                          acc[label] = ''
                          return acc
                      },
                      { 'Nº': '' },
                  ),
              ],
    )

    const colWidths = [
        { wch: 6 },
        ...columns.map((label) => ({
            wch: Math.min(40, Math.max(12, label.length + 2)),
        })),
    ]
    sheet['!cols'] = colWidths

    const safeName = sheetName.replace(/[\\/?*[\]]/g, ' ').trim().slice(0, 31) || 'Lista'
    XLSX.utils.book_append_sheet(workbook, sheet, safeName)
    XLSX.writeFile(workbook, filename)
}
