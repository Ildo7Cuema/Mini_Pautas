import type { ReactNode } from 'react'
import type { HePacoteEstado } from '../types'

export const HE_PACOTE_ESTADO_LABELS: Record<HePacoteEstado, string> = {
    RASCUNHO: 'Rascunho',
    PUBLICADO: 'Publicado',
    FECHADO: 'Fechado',
}

export const HE_MATRICULA_ESTADO_LABELS: Record<string, string> = {
    ACTIVA: 'Activa',
    CONCLUIDA: 'Concluída',
    CANCELADA: 'Cancelada',
    SUSPENSA: 'Suspensa',
}

type HeStepId = 'cursos' | 'avaliacao' | 'pacotes' | 'inscricoes' | 'trabalhos'

const STEPS_IES: Array<{ id: HeStepId; label: string; page: string }> = [
    { id: 'cursos', label: '1. Cursos', page: 'he-cursos' },
    { id: 'avaliacao', label: '2. Avaliação', page: 'he-avaliacao' },
    { id: 'pacotes', label: '3. Pacotes', page: 'he-pacotes' },
    { id: 'inscricoes', label: '4. Inscrições', page: 'he-inscricoes' },
    { id: 'trabalhos', label: '5. Trabalhos', page: 'he-trabalhos-finais' },
]

const STEPS_CFP: Array<{ id: HeStepId; label: string; page: string }> = [
    { id: 'cursos', label: '1. Cursos', page: 'he-cursos' },
    { id: 'avaliacao', label: '2. Avaliação', page: 'he-avaliacao' },
    { id: 'pacotes', label: '3. Pacotes', page: 'he-pacotes' },
    { id: 'inscricoes', label: '4. Inscrições', page: 'he-inscricoes' },
]

interface HeWorkflowGuideProps {
    current: HeStepId
    isIes?: boolean
    onNavigate?: (page: string) => void
}

/** Barra de progresso do fluxo académico IES/CFP. */
export function HeWorkflowGuide({ current, isIes = false, onNavigate }: HeWorkflowGuideProps) {
    const steps = isIes ? STEPS_IES : STEPS_CFP
    const currentIdx = steps.findIndex((s) => s.id === current)

    return (
        <nav
            aria-label="Fluxo académico"
            className="rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2.5 overflow-x-auto"
        >
            <ol className="flex items-center gap-1 min-w-max">
                {steps.map((step, idx) => {
                    const active = step.id === current
                    const done = idx < currentIdx
                    const clickable = Boolean(onNavigate)
                    return (
                        <li key={step.id} className="flex items-center gap-1">
                            {idx > 0 && (
                                <span className="text-slate-300 px-0.5" aria-hidden>
                                    →
                                </span>
                            )}
                            <button
                                type="button"
                                disabled={!clickable}
                                onClick={() => onNavigate?.(step.page)}
                                className={`text-xs sm:text-sm font-medium px-2.5 py-1.5 rounded-lg min-h-[36px] transition-colors ${
                                    active
                                        ? 'bg-primary-600 text-white'
                                        : done
                                          ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                          : 'text-slate-500 hover:bg-white'
                                } ${clickable ? 'cursor-pointer' : 'cursor-default'}`}
                            >
                                {step.label}
                            </button>
                        </li>
                    )
                })}
            </ol>
        </nav>
    )
}

interface HeStatusBadgeProps {
    estado: string
    labels?: Record<string, string>
}

export function HeStatusBadge({ estado, labels = HE_PACOTE_ESTADO_LABELS }: HeStatusBadgeProps) {
    const label = labels[estado] || estado
    const tone =
        estado === 'PUBLICADO' || estado === 'ACTIVA' || estado === 'APROVADO'
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
            : estado === 'RASCUNHO'
              ? 'bg-amber-50 text-amber-800 border-amber-200'
              : estado === 'CANCELADA' || estado === 'ANULADA' || estado === 'REPROVADO' || estado === 'FECHADO'
                ? 'bg-slate-100 text-slate-600 border-slate-200'
                : 'bg-primary-50 text-primary-700 border-primary-100'

    return (
        <span className={`inline-flex text-[11px] font-semibold px-2 py-0.5 rounded-full border ${tone}`}>
            {label}
        </span>
    )
}

interface HeHintProps {
    children: ReactNode
    tone?: 'info' | 'warn' | 'ok'
}

export function HeHint({ children, tone = 'info' }: HeHintProps) {
    const styles =
        tone === 'warn'
            ? 'border-amber-200 bg-amber-50 text-amber-900'
            : tone === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-slate-200 bg-slate-50 text-slate-700'
    return (
        <div className={`rounded-xl border px-4 py-3 text-sm ${styles}`}>{children}</div>
    )
}
