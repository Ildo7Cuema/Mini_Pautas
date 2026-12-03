import { useEffect, useId } from 'react'
import { Button } from '../../../components/ui/Button'
import { Icons } from '../../../components/ui/Icons'
import { labelEstudante } from '../../../utils/tipoInstituicao'
import type { HeMatriculaCurso } from '../api/inscricoes'

interface HeCancelarMatriculaModalProps {
    isOpen: boolean
    matricula: HeMatriculaCurso | null
    inscricoesActivas?: number
    cfg?: Record<string, unknown> | null
    loading?: boolean
    onClose: () => void
    onConfirm: () => void
}

export function HeCancelarMatriculaModal({
    isOpen,
    matricula,
    inscricoesActivas = 0,
    cfg,
    loading = false,
    onClose,
    onConfirm,
}: HeCancelarMatriculaModalProps) {
    const titleId = useId()
    const descId = useId()
    const estudanteLabel = labelEstudante(cfg)

    useEffect(() => {
        if (!isOpen) return
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !loading) onClose()
        }
        document.addEventListener('keydown', onKey)
        const prev = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        return () => {
            document.removeEventListener('keydown', onKey)
            document.body.style.overflow = prev
        }
    }, [isOpen, loading, onClose])

    if (!isOpen || !matricula) return null

    const nome = matricula.alunos?.nome_completo || estudanteLabel
    const processo = matricula.alunos?.numero_processo

    return (
        <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descId}
            onClick={(e) => {
                if (e.target === e.currentTarget && !loading) onClose()
            }}
        >
            <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]" aria-hidden="true" />

            <div
                className="relative w-full sm:max-w-sm bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl shadow-slate-900/15 border border-slate-200/80 overflow-hidden animate-modal-in max-h-[min(82vh,26rem)] flex flex-col"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="sm:hidden flex justify-center pt-2.5" aria-hidden="true">
                    <span className="h-1 w-9 rounded-full bg-slate-200" />
                </div>

                <div className="px-4 pt-3 pb-2.5 border-b border-slate-100 shrink-0">
                    <div className="flex items-start gap-2.5">
                        <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-red-500 to-red-700 flex items-center justify-center shadow-sm shadow-red-600/20 shrink-0">
                            <Icons.AlertCircle className="w-4 h-4 text-white" />
                        </div>
                        <div className="min-w-0 flex-1">
                            <h2
                                id={titleId}
                                className="text-base font-semibold text-slate-900 tracking-tight leading-tight"
                            >
                                Cancelar matrícula
                            </h2>
                            <p id={descId} className="text-xs text-slate-500 mt-0.5 leading-snug">
                                A matrícula no curso deixa de ficar activa.
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={loading}
                            className="p-1.5 -mr-0.5 -mt-0.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors disabled:opacity-40 min-h-[36px] min-w-[36px] flex items-center justify-center"
                            aria-label="Fechar diálogo"
                        >
                            <Icons.X className="w-4 h-4" />
                        </button>
                    </div>
                </div>

                <div className="px-4 py-3 space-y-3 overflow-y-auto flex-1">
                    <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2.5">
                        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500 mb-1">
                            {estudanteLabel}
                        </p>
                        <p className="text-sm font-semibold text-slate-900 leading-snug truncate">
                            {nome}
                        </p>
                        <dl className="mt-2 space-y-1 text-xs text-slate-600">
                            {processo && (
                                <div className="flex justify-between gap-3">
                                    <dt className="text-slate-500">N.º processo</dt>
                                    <dd className="font-medium text-slate-800">{processo}</dd>
                                </div>
                            )}
                            <div className="flex justify-between gap-3">
                                <dt className="text-slate-500 shrink-0">Curso</dt>
                                <dd className="font-medium text-slate-800 truncate text-right">
                                    {matricula.he_cursos?.nome || '—'}
                                </dd>
                            </div>
                            <div className="flex justify-between gap-3">
                                <dt className="text-slate-500">Ano ingresso</dt>
                                <dd className="font-medium text-slate-800">{matricula.ano_ingresso}</dd>
                            </div>
                            {inscricoesActivas > 0 && (
                                <div className="flex justify-between gap-3">
                                    <dt className="text-slate-500">Pacotes activos</dt>
                                    <dd className="font-medium text-slate-800">{inscricoesActivas}</dd>
                                </div>
                            )}
                        </dl>
                    </div>

                    <ul className="space-y-1.5">
                        {[
                            'A matrícula passa ao estado Cancelada',
                            'Deixa de poder inscrever-se em novos pacotes deste curso',
                            'Registos académicos já lançados não são apagados',
                        ].map((item) => (
                            <li key={item} className="flex gap-2 text-xs text-slate-600 leading-snug">
                                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-slate-400 shrink-0" />
                                <span>{item}</span>
                            </li>
                        ))}
                    </ul>

                    <div className="flex gap-2 rounded-lg border border-red-200/80 bg-red-50 px-2.5 py-2">
                        <Icons.AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                        <p className="text-xs text-red-900/90 leading-snug">
                            Confirme apenas se a matrícula foi criada por engano ou se o{' '}
                            {estudanteLabel.toLowerCase()} desistiu do curso.
                        </p>
                    </div>
                </div>

                <div className="px-4 py-3 border-t border-slate-100 bg-white flex gap-2 shrink-0">
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="flex-1 min-h-[40px]"
                        onClick={onClose}
                        disabled={loading}
                    >
                        Manter activa
                    </Button>
                    <Button
                        type="button"
                        variant="danger"
                        size="sm"
                        className="flex-1 min-h-[40px]"
                        loading={loading}
                        onClick={onConfirm}
                    >
                        Cancelar matrícula
                    </Button>
                </div>
            </div>
        </div>
    )
}

export default HeCancelarMatriculaModal
