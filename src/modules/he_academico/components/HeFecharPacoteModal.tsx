import { useEffect, useId } from 'react'
import { Button } from '../../../components/ui/Button'
import { Icons } from '../../../components/ui/Icons'
import { labelPeriodo } from '../../../utils/tipoInstituicao'
import type { HePacote } from '../types'

interface HeFecharPacoteModalProps {
    isOpen: boolean
    pacote: HePacote | null
    itensCount: number
    ucLabel: string
    cfg?: Record<string, unknown> | null
    loading?: boolean
    onClose: () => void
    onConfirm: () => void
}

export function HeFecharPacoteModal({
    isOpen,
    pacote,
    itensCount,
    ucLabel,
    cfg,
    loading = false,
    onClose,
    onConfirm,
}: HeFecharPacoteModalProps) {
    const titleId = useId()
    const descId = useId()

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

    if (!isOpen || !pacote) return null

    return (
        <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6 animate-fade-in"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descId}
            onClick={(e) => {
                if (e.target === e.currentTarget && !loading) onClose()
            }}
        >
            <div className="absolute inset-0 bg-slate-900/55 backdrop-blur-[2px]" aria-hidden="true" />

            <div
                className="relative w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl shadow-slate-900/20 border border-slate-200/80 overflow-hidden animate-modal-in max-h-[min(92vh,36rem)] flex flex-col"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="sm:hidden flex justify-center pt-3 pb-1" aria-hidden="true">
                    <span className="h-1 w-10 rounded-full bg-slate-200" />
                </div>

                <div className="px-5 pt-4 pb-4 border-b border-slate-100 bg-gradient-to-b from-slate-50 to-white">
                    <div className="flex items-start gap-3.5">
                        <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-slate-700 to-slate-900 flex items-center justify-center shadow-md shadow-slate-900/25 shrink-0">
                            <Icons.Lock className="w-5 h-5 text-white" />
                        </div>
                        <div className="min-w-0 flex-1 pt-0.5">
                            <h2
                                id={titleId}
                                className="text-lg font-semibold text-slate-900 tracking-tight"
                            >
                                Fechar pacote curricular
                            </h2>
                            <p id={descId} className="text-sm text-slate-500 mt-0.5 leading-snug">
                                Encerra o período de novas inscrições neste pacote.
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={loading}
                            className="p-2 -mr-1 -mt-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors disabled:opacity-40 min-h-[40px] min-w-[40px] flex items-center justify-center"
                            aria-label="Fechar diálogo"
                        >
                            <Icons.X className="w-5 h-5" />
                        </button>
                    </div>
                </div>

                <div className="px-5 py-4 space-y-4 overflow-y-auto flex-1">
                    <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3">
                        <p className="text-xs font-medium uppercase tracking-wide text-slate-500 mb-1">
                            Pacote seleccionado
                        </p>
                        <p className="font-semibold text-slate-900 leading-snug">{pacote.nome}</p>
                        <dl className="mt-2.5 grid grid-cols-1 gap-1.5 text-sm text-slate-600">
                            <div className="flex justify-between gap-3">
                                <dt className="text-slate-500 shrink-0">Curso</dt>
                                <dd className="text-right font-medium text-slate-800 truncate">
                                    {pacote.he_cursos?.nome || '—'}
                                </dd>
                            </div>
                            <div className="flex justify-between gap-3">
                                <dt className="text-slate-500 shrink-0">Ano / período</dt>
                                <dd className="text-right font-medium text-slate-800">
                                    {pacote.ano_lectivo} · {labelPeriodo(pacote.periodo, cfg)}
                                </dd>
                            </div>
                            <div className="flex justify-between gap-3">
                                <dt className="text-slate-500 shrink-0">{ucLabel}s</dt>
                                <dd className="text-right font-medium text-slate-800">
                                    {itensCount}
                                </dd>
                            </div>
                        </dl>
                    </div>

                    <div>
                        <p className="text-sm font-medium text-slate-800 mb-2">O que acontece ao fechar</p>
                        <ul className="space-y-2">
                            {[
                                'Deixa de aceitar novas inscrições neste pacote',
                                'Turma, notas e registos existentes mantêm-se intactos',
                                'O estado passa a Fechado e deixa de aparecer como oferta activa',
                            ].map((item) => (
                                <li key={item} className="flex gap-2.5 text-sm text-slate-600 leading-snug">
                                    <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-slate-400 shrink-0" />
                                    <span>{item}</span>
                                </li>
                            ))}
                        </ul>
                    </div>

                    <div className="flex gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50 px-3.5 py-3">
                        <Icons.AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                        <p className="text-sm text-amber-900/90 leading-snug">
                            Confirme apenas quando as matrículas deste período estiverem concluídas.
                            Pode continuar a gerir notas na turma associada.
                        </p>
                    </div>
                </div>

                <div className="px-5 py-4 border-t border-slate-100 bg-white flex flex-col-reverse sm:flex-row gap-2.5">
                    <Button
                        type="button"
                        variant="secondary"
                        className="flex-1 min-h-[44px]"
                        onClick={onClose}
                        disabled={loading}
                    >
                        Manter aberto
                    </Button>
                    <Button
                        type="button"
                        variant="primary"
                        className="flex-1 min-h-[44px] !bg-slate-800 hover:!bg-slate-900"
                        loading={loading}
                        onClick={onConfirm}
                        icon={<Icons.Lock className="w-4 h-4" />}
                    >
                        Fechar pacote
                    </Button>
                </div>
            </div>
        </div>
    )
}

export default HeFecharPacoteModal
