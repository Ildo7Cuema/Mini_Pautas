/**
 * PDFs mínimos para Relatórios IES / CFP (sem alterar geradores MED).
 */

import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { applyStandardPdfFooters } from './pdfFooter'
import type { HeaderConfig } from './headerConfigUtils'

export interface HeUcRow {
    codigo?: string
    nome: string
    periodo?: string
    nota: number | null
    situacao: string
    carga_horaria?: string
}

export interface HeHistoricoData {
    titulo?: string
    instituicao: {
        nome: string
        provincia?: string
        municipio?: string
    }
    estudante: {
        nome: string
        numero_processo?: string
        curso?: string
        turma?: string
        ano_lectivo?: number | string
    }
    linhas: HeUcRow[]
    media?: number | null
    observacoes?: string
}

export interface HeDeclaracaoData extends HeHistoricoData {
    finalidade?: string
}

export interface HeRelatorioCursoData {
    instituicao: {
        nome: string
        provincia?: string
        municipio?: string
    }
    curso: {
        nome: string
        edicao?: string
        ano_lectivo?: number | string
        periodo?: string
    }
    estatisticas: {
        total: number
        aprovados: number
        reprovados: number
        sem_nota: number
        taxa_aprovacao: number
        media?: number | null
    }
    formandos: Array<{
        numero_processo?: string
        nome: string
        nota: number | null
        resultado: 'Apto' | 'Não apto' | 'Sem classificação'
    }>
}

export interface HeCertificadoFormacaoData {
    instituicao: {
        nome: string
        provincia?: string
        municipio?: string
    }
    formando: {
        nome: string
        numero_processo?: string
    }
    curso: {
        nome: string
        carga_horaria?: string
        inicio?: string
        fim?: string
        classificacao_final?: number | null
        modulos?: string[]
    }
    local_data?: string
}

function drawSimpleHeader(
    doc: jsPDF,
    title: string,
    instituicao: { nome: string; provincia?: string; municipio?: string },
    _headerConfig: HeaderConfig | null | undefined,
    pageWidth: number
): number {
    let y = 14
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(11)
    doc.text('REPÚBLICA DE ANGOLA', pageWidth / 2, y, { align: 'center' })
    y += 6
    doc.setFontSize(10)
    doc.text(instituicao.nome || 'Instituição', pageWidth / 2, y, { align: 'center' })
    y += 5
    if (instituicao.municipio || instituicao.provincia) {
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(8)
        doc.text(
            [instituicao.municipio, instituicao.provincia].filter(Boolean).join(' · '),
            pageWidth / 2,
            y,
            { align: 'center' }
        )
        y += 5
    }
    y += 2
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.text(title, pageWidth / 2, y, { align: 'center' })
    y += 8
    return y
}

function saveWithFooter(doc: jsPDF, filename: string) {
    applyStandardPdfFooters(doc, { dateOnly: true, dateLocale: 'pt-AO' })
    doc.save(filename)
}

export async function generateHistoricoAcademicoPDF(
    data: HeHistoricoData,
    headerConfig?: HeaderConfig | null
): Promise<void> {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
    const pageWidth = doc.internal.pageSize.getWidth()
    let y = drawSimpleHeader(
        doc,
        data.titulo || 'HISTÓRICO ACADÉMICO',
        data.instituicao,
        headerConfig,
        pageWidth
    )

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    const info = [
        `Estudante: ${data.estudante.nome}`,
        data.estudante.numero_processo ? `Nº processo: ${data.estudante.numero_processo}` : null,
        data.estudante.curso ? `Curso: ${data.estudante.curso}` : null,
        data.estudante.turma ? `Turma: ${data.estudante.turma}` : null,
        data.estudante.ano_lectivo ? `Ano lectivo: ${data.estudante.ano_lectivo}` : null,
    ].filter(Boolean) as string[]
    info.forEach((line) => {
        doc.text(line, 14, y)
        y += 5
    })
    y += 2

    autoTable(doc, {
        startY: y,
        head: [['Código', 'Unidade curricular / Módulo', 'Período', 'Nota', 'Situação']],
        body: data.linhas.map((r) => [
            r.codigo || '—',
            r.nome,
            r.periodo || '—',
            r.nota != null ? r.nota.toFixed(1) : '—',
            r.situacao,
        ]),
        styles: { fontSize: 8, cellPadding: 1.5 },
        headStyles: { fillColor: [15, 118, 110], textColor: 255 },
        margin: { left: 14, right: 14 },
    })

    y = (doc as any).lastAutoTable.finalY + 8
    if (data.media != null) {
        doc.setFont('helvetica', 'bold')
        doc.text(`Média: ${data.media.toFixed(1)}`, 14, y)
        y += 6
    }
    if (data.observacoes) {
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(8)
        doc.text(`Observações: ${data.observacoes}`, 14, y, { maxWidth: pageWidth - 28 })
    }

    saveWithFooter(
        doc,
        `historico_${(data.estudante.nome || 'estudante').replace(/\s+/g, '_')}.pdf`
    )
}

export async function generateDeclaracaoNotasPDF(
    data: HeDeclaracaoData,
    headerConfig?: HeaderConfig | null
): Promise<void> {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
    const pageWidth = doc.internal.pageSize.getWidth()
    let y = drawSimpleHeader(doc, 'DECLARAÇÃO DE NOTAS', data.instituicao, headerConfig, pageWidth)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(10)
    const corpo =
        `Declaramos, para os devidos efeitos${data.finalidade ? ` (${data.finalidade})` : ''}, que ` +
        `${data.estudante.nome}` +
        (data.estudante.numero_processo ? ` (nº ${data.estudante.numero_processo})` : '') +
        (data.estudante.curso ? `, estudante do curso de ${data.estudante.curso}` : '') +
        (data.estudante.turma ? `, turma ${data.estudante.turma}` : '') +
        `, obteve as seguintes classificações:`
    const lines = doc.splitTextToSize(corpo, pageWidth - 28)
    doc.text(lines, 14, y)
    y += lines.length * 5 + 4

    autoTable(doc, {
        startY: y,
        head: [['Unidade curricular / Módulo', 'Período', 'Classificação', 'Situação']],
        body: data.linhas.map((r) => [
            r.nome,
            r.periodo || '—',
            r.nota != null ? r.nota.toFixed(1) : '—',
            r.situacao,
        ]),
        styles: { fontSize: 8, cellPadding: 1.5 },
        headStyles: { fillColor: [79, 70, 229], textColor: 255 },
        margin: { left: 14, right: 14 },
    })

    y = (doc as any).lastAutoTable.finalY + 10
    if (data.media != null) {
        doc.setFont('helvetica', 'bold')
        doc.text(`Média aritmética: ${data.media.toFixed(1)} valores`, 14, y)
        y += 10
    }
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.text('Por ser verdade, passa-se a presente declaração.', 14, y)
    y += 16
    doc.text('________________________________', pageWidth - 14, y, { align: 'right' })
    y += 5
    doc.setFontSize(8)
    doc.text('Serviços Académicos / Secretaria', pageWidth - 14, y, { align: 'right' })

    saveWithFooter(
        doc,
        `declaracao_notas_${(data.estudante.nome || 'estudante').replace(/\s+/g, '_')}.pdf`
    )
}

export async function generateRelatorioCursoPdf(
    data: HeRelatorioCursoData,
    headerConfig?: HeaderConfig | null
): Promise<void> {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
    const pageWidth = doc.internal.pageSize.getWidth()
    let y = drawSimpleHeader(
        doc,
        'RELATÓRIO FINAL DO CURSO / EDIÇÃO',
        data.instituicao,
        headerConfig,
        pageWidth
    )

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    ;[
        `Curso: ${data.curso.nome}`,
        data.curso.edicao ? `Edição / turma: ${data.curso.edicao}` : null,
        data.curso.ano_lectivo ? `Ano lectivo: ${data.curso.ano_lectivo}` : null,
        data.curso.periodo ? `Período: ${data.curso.periodo}` : null,
    ]
        .filter(Boolean)
        .forEach((line) => {
            doc.text(String(line), 14, y)
            y += 5
        })
    y += 2

    const e = data.estatisticas
    autoTable(doc, {
        startY: y,
        head: [['Indicador', 'Valor']],
        body: [
            ['Total de formandos', String(e.total)],
            ['Aprovados (aptos)', String(e.aprovados)],
            ['Não aprovados', String(e.reprovados)],
            ['Sem classificação', String(e.sem_nota)],
            ['Taxa de aprovação', `${e.taxa_aprovacao.toFixed(1)}%`],
            ['Média', e.media != null ? e.media.toFixed(1) : '—'],
        ],
        styles: { fontSize: 9, cellPadding: 2 },
        headStyles: { fillColor: [124, 58, 237], textColor: 255 },
        columnStyles: { 0: { cellWidth: 70 }, 1: { cellWidth: 40 } },
        margin: { left: 14, right: 14 },
    })

    y = (doc as any).lastAutoTable.finalY + 8
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10)
    doc.text('Pauta consolidada (apto / não apto)', 14, y)
    y += 3

    autoTable(doc, {
        startY: y,
        head: [['Nº', 'Nome', 'Nota', 'Resultado']],
        body: data.formandos.map((f) => [
            f.numero_processo || '—',
            f.nome,
            f.nota != null ? f.nota.toFixed(1) : '—',
            f.resultado,
        ]),
        styles: { fontSize: 8, cellPadding: 1.5 },
        headStyles: { fillColor: [91, 33, 182], textColor: 255 },
        margin: { left: 14, right: 14 },
    })

    saveWithFooter(doc, `relatorio_curso_${(data.curso.nome || 'curso').replace(/\s+/g, '_')}.pdf`)
}

export async function generateCertificadoFormacaoPdf(
    data: HeCertificadoFormacaoData,
    headerConfig?: HeaderConfig | null
): Promise<void> {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
    const pageWidth = doc.internal.pageSize.getWidth()
    const pageHeight = doc.internal.pageSize.getHeight()

    doc.setDrawColor(15, 118, 110)
    doc.setLineWidth(0.8)
    doc.rect(10, 10, pageWidth - 20, pageHeight - 20)

    let y = 28
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.text('REPÚBLICA DE ANGOLA', pageWidth / 2, y, { align: 'center' })
    y += 7
    doc.setFontSize(11)
    doc.text(data.instituicao.nome, pageWidth / 2, y, { align: 'center' })
    y += 10
    doc.setFontSize(16)
    doc.text('CERTIFICADO DE FORMAÇÃO PROFISSIONAL', pageWidth / 2, y, { align: 'center' })
    y += 12

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(11)
    const texto =
        `Certifica-se que ${data.formando.nome}` +
        (data.formando.numero_processo ? ` (nº ${data.formando.numero_processo})` : '') +
        ` concluiu com aproveitamento o curso de ${data.curso.nome}` +
        (data.curso.carga_horaria ? `, com a carga horária de ${data.curso.carga_horaria}` : '') +
        (data.curso.inicio || data.curso.fim
            ? `, no período de ${[data.curso.inicio, data.curso.fim].filter(Boolean).join(' a ')}`
            : '') +
        (data.curso.classificacao_final != null
            ? `, com classificação final de ${data.curso.classificacao_final.toFixed(1)} valores`
            : '') +
        '.'
    const wrapped = doc.splitTextToSize(texto, pageWidth - 40)
    doc.text(wrapped, pageWidth / 2, y, { align: 'center' })
    y += wrapped.length * 6 + 6

    if (data.curso.modulos && data.curso.modulos.length > 0) {
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(9)
        doc.text('Conteúdos / módulos:', pageWidth / 2, y, { align: 'center' })
        y += 5
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(8)
        const mods = doc.splitTextToSize(data.curso.modulos.join(' · '), pageWidth - 50)
        doc.text(mods, pageWidth / 2, y, { align: 'center' })
        y += mods.length * 4 + 8
    }

    doc.setFontSize(8)
    doc.setTextColor(80)
    doc.text(
        'Minuta para arquivo institucional. A validade oficial depende da homologação pelo INEFOP (D.E. 513/21).',
        pageWidth / 2,
        y,
        { align: 'center' }
    )
    doc.setTextColor(0)
    y = pageHeight - 36
    doc.setFontSize(9)
    doc.text(data.local_data || '____/____/________', 40, y)
    doc.text('______________________________', pageWidth - 40, y, { align: 'right' })
    y += 5
    doc.setFontSize(8)
    doc.text('Local e data', 40, y)
    doc.text('Direcção / Coordenação pedagógica', pageWidth - 40, y, { align: 'right' })

    applyStandardPdfFooters(doc, { dateOnly: true, dateLocale: 'pt-AO' })
    doc.save(`certificado_${(data.formando.nome || 'formando').replace(/\s+/g, '_')}.pdf`)
}
