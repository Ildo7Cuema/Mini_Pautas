import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { Button } from '../../../components/ui/Button'
import { Icons } from '../../../components/ui/Icons'
import { translateError } from '../../../utils/translations'
import { labelEstudante, labelEstudantes, labelPeriodo } from '../../../utils/tipoInstituicao'
import {
    listAlunosDaEscola,
    listInscricoesPorPacote,
    matricularEInscreverPacote,
    type HeInscricaoPacoteComAluno,
} from '../api/inscricoes'
import type { HePacote, HePacoteItem } from '../types'

interface HeInscreverPacoteModalProps {
    isOpen: boolean
    escolaId: string
    pacote: HePacote | null
    itens: HePacoteItem[]
    ucLabel: string
    cfg?: Record<string, unknown> | null
    onClose: () => void
    onEnrolled?: (count: number) => void
}

export function HeInscreverPacoteModal({
    isOpen,
    escolaId,
    pacote,
    itens,
    ucLabel,
    cfg,
    onClose,
    onEnrolled,
}: HeInscreverPacoteModalProps) {
    const titleId = useId()
    const estudanteLabel = labelEstudante(cfg)
    const estudantesLabel = labelEstudantes(cfg)

    const [loading, setLoading] = useState(false)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [success, setSuccess] = useState<string | null>(null)
    const [search, setSearch] = useState('')
    const [alunos, setAlunos] = useState<
        Array<{ id: string; nome_completo: string; numero_processo: string }>
    >([])
    const [inscritos, setInscritos] = useState<HeInscricaoPacoteComAluno[]>([])
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
    const [tab, setTab] = useState<'inscrever' | 'inscritos'>('inscrever')

    const load = useCallback(async () => {
        if (!escolaId || !pacote) return
        setLoading(true)
        setError(null)
        try {
            const [a, insc] = await Promise.all([
                listAlunosDaEscola(escolaId),
                listInscricoesPorPacote(pacote.id),
            ])
            setAlunos(a)
            setInscritos(insc)
        } catch (err) {
            setError(translateError(err instanceof Error ? err.message : 'Erro ao carregar dados'))
        } finally {
            setLoading(false)
        }
    }, [escolaId, pacote])

    useEffect(() => {
        if (!isOpen) return
        setSearch('')
        setSelectedIds(new Set())
        setSuccess(null)
        setError(null)
        setTab('inscrever')
        void load()
    }, [isOpen, load])

    useEffect(() => {
        if (!isOpen) return
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !saving) onClose()
        }
        document.addEventListener('keydown', onKey)
        const prev = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        return () => {
            document.removeEventListener('keydown', onKey)
            document.body.style.overflow = prev
        }
    }, [isOpen, saving, onClose])

    const inscritosAlunoIds = useMemo(
        () =>
            new Set(
                inscritos
                    .map((i) => i.he_matriculas_curso?.aluno_id || i.he_matriculas_curso?.alunos?.id)
                    .filter(Boolean) as string[]
            ),
        [inscritos]
    )

    const disponiveis = useMemo(() => {
        const q = search.trim().toLowerCase()
        return alunos
            .filter((a) => !inscritosAlunoIds.has(a.id))
            .filter(
                (a) =>
                    !q ||
                    a.nome_completo.toLowerCase().includes(q) ||
                    a.numero_processo.toLowerCase().includes(q)
            )
    }, [alunos, inscritosAlunoIds, search])

    const toggleAluno = (id: string) => {
        setSelectedIds((prev) => {
            const next = new Set(prev)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })
    }

    const toggleAllVisible = () => {
        const ids = disponiveis.map((a) => a.id)
        setSelectedIds((prev) => {
            const allSelected = ids.length > 0 && ids.every((id) => prev.has(id))
            if (allSelected) {
                const next = new Set(prev)
                ids.forEach((id) => next.delete(id))
                return next
            }
            const next = new Set(prev)
            ids.forEach((id) => next.add(id))
            return next
        })
    }

    const handleInscrever = async () => {
        if (!pacote || selectedIds.size === 0) return
        setSaving(true)
        setError(null)
        setSuccess(null)
        let ok = 0
        const falhas: string[] = []
        try {
            for (const alunoId of selectedIds) {
                const aluno = alunos.find((a) => a.id === alunoId)
                try {
                    await matricularEInscreverPacote({
                        escola_id: escolaId,
                        curso_id: pacote.curso_id,
                        aluno_id: alunoId,
                        ano_ingresso: pacote.ano_lectivo,
                        pacote_id: pacote.id,
                    })
                    ok += 1
                } catch (err) {
                    const msg = err instanceof Error ? err.message : 'erro'
                    falhas.push(
                        `${aluno?.nome_completo || alunoId}: ${
                            /unique|duplicate|já/i.test(msg)
                                ? 'já inscrito'
                                : translateError(msg)
                        }`
                    )
                }
            }
            await load()
            setSelectedIds(new Set())
            if (ok > 0) {
                setSuccess(
                    ok === 1
                        ? `1 ${estudanteLabel.toLowerCase()} inscrito`
                        : `${ok} ${estudantesLabel.toLowerCase()} inscritos`
                )
                onEnrolled?.(ok)
                setTab('inscritos')
            }
            if (falhas.length) {
                setError(
                    falhas.length === 1
                        ? falhas[0]
                        : `${falhas.length} não inscritos — ${falhas.slice(0, 2).join('; ')}${
                              falhas.length > 2 ? '…' : ''
                          }`
                )
            }
        } finally {
            setSaving(false)
        }
    }

    if (!isOpen || !pacote) return null

    const allVisibleSelected =
        disponiveis.length > 0 && disponiveis.every((a) => selectedIds.has(a.id))

    const ucPlural =
        itens.length === 1
            ? ucLabel.toLowerCase()
            : ucLabel === 'Unidade Curricular'
              ? 'unidades curriculares'
              : ucLabel === 'Módulo'
                ? 'módulos'
                : `${ucLabel.toLowerCase()}s`
    const ucSummary =
        itens.length === 0
            ? null
            : `${itens.length} ${ucPlural}: ${itens.map((i) => i.codigo_uc).join(', ')}`

    return (
        <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            onClick={(e) => {
                if (e.target === e.currentTarget && !saving) onClose()
            }}
        >
            <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]" aria-hidden="true" />

            <div
                className="relative w-full sm:max-w-sm bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl shadow-slate-900/15 border border-slate-200/80 overflow-hidden animate-modal-in max-h-[min(82vh,28rem)] flex flex-col"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="sm:hidden flex justify-center pt-2.5" aria-hidden="true">
                    <span className="h-1 w-9 rounded-full bg-slate-200" />
                </div>

                <div className="px-4 pt-3 pb-2.5 border-b border-slate-100 shrink-0">
                    <div className="flex items-start gap-2.5">
                        <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-primary-500 to-primary-700 flex items-center justify-center shadow-sm shrink-0">
                            <Icons.Users className="w-4 h-4 text-white" />
                        </div>
                        <div className="min-w-0 flex-1">
                            <h2
                                id={titleId}
                                className="text-base font-semibold text-slate-900 tracking-tight leading-tight"
                            >
                                Inscrever {estudantesLabel.toLowerCase()}
                            </h2>
                            <p className="text-xs text-slate-500 mt-0.5 truncate leading-snug">
                                {pacote.nome}
                            </p>
                            <p className="text-[11px] text-slate-400 mt-0.5 truncate leading-snug">
                                {pacote.he_cursos?.nome || 'Curso'} · {pacote.ano_lectivo} ·{' '}
                                {labelPeriodo(pacote.periodo, cfg)}
                            </p>
                            {ucSummary && (
                                <p
                                    className="text-[11px] text-slate-500 mt-1 truncate"
                                    title={itens.map((i) => `${i.codigo_uc} ${i.nome}`).join(' · ')}
                                >
                                    {ucSummary}
                                </p>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={saving}
                            className="p-1.5 -mr-0.5 -mt-0.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors disabled:opacity-40 min-h-[36px] min-w-[36px] flex items-center justify-center"
                            aria-label="Fechar diálogo"
                        >
                            <Icons.X className="w-4 h-4" />
                        </button>
                    </div>
                </div>

                <div className="px-4 pt-2.5 shrink-0">
                    <div className="flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
                        <button
                            type="button"
                            onClick={() => setTab('inscrever')}
                            className={`flex-1 min-h-[34px] rounded-md text-xs font-medium transition-colors ${
                                tab === 'inscrever'
                                    ? 'bg-white text-slate-900 shadow-sm'
                                    : 'text-slate-500 hover:text-slate-700'
                            }`}
                        >
                            Seleccionar
                        </button>
                        <button
                            type="button"
                            onClick={() => setTab('inscritos')}
                            className={`flex-1 min-h-[34px] rounded-md text-xs font-medium transition-colors ${
                                tab === 'inscritos'
                                    ? 'bg-white text-slate-900 shadow-sm'
                                    : 'text-slate-500 hover:text-slate-700'
                            }`}
                        >
                            Inscritos ({inscritos.length})
                        </button>
                    </div>
                </div>

                <div className="px-4 py-2.5 flex-1 min-h-0 overflow-y-auto space-y-2">
                    {error && (
                        <div className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-xs text-red-700">
                            {error}
                        </div>
                    )}
                    {success && (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs text-emerald-700">
                            {success}
                        </div>
                    )}

                    {loading ? (
                        <div className="space-y-1.5 py-1">
                            {[1, 2, 3].map((i) => (
                                <div key={i} className="h-10 rounded-lg bg-slate-100 animate-pulse" />
                            ))}
                        </div>
                    ) : tab === 'inscrever' ? (
                        <>
                            <div className="relative">
                                <Icons.Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                <input
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder={`Pesquisar ${estudanteLabel.toLowerCase()}…`}
                                    className="w-full h-9 pl-8 pr-2.5 border border-slate-300 rounded-lg text-sm"
                                    aria-label={`Pesquisar ${estudanteLabel}`}
                                />
                            </div>

                            {disponiveis.length === 0 ? (
                                <div className="rounded-lg border border-dashed border-slate-200 px-3 py-5 text-center">
                                    <p className="text-xs text-slate-500 leading-relaxed">
                                        {alunos.length === 0
                                            ? `Não há ${estudantesLabel.toLowerCase()} nas turmas.`
                                            : inscritosAlunoIds.size === alunos.length
                                              ? `Todos já estão inscritos neste pacote.`
                                              : 'Nenhum resultado para a pesquisa.'}
                                    </p>
                                </div>
                            ) : (
                                <>
                                    <div className="flex items-center justify-between gap-2 px-0.5">
                                        <button
                                            type="button"
                                            onClick={toggleAllVisible}
                                            className="text-[11px] font-medium text-primary-700 hover:text-primary-800 min-h-[28px]"
                                        >
                                            {allVisibleSelected
                                                ? 'Limpar'
                                                : `Todos (${disponiveis.length})`}
                                        </button>
                                        <span className="text-[11px] text-slate-500">
                                            {selectedIds.size} sel.
                                        </span>
                                    </div>
                                    <ul className="space-y-1" role="listbox" aria-multiselectable="true">
                                        {disponiveis.map((a) => {
                                            const checked = selectedIds.has(a.id)
                                            return (
                                                <li key={a.id}>
                                                    <button
                                                        type="button"
                                                        role="option"
                                                        aria-selected={checked}
                                                        onClick={() => toggleAluno(a.id)}
                                                        className={`w-full flex items-center gap-2.5 rounded-lg border px-2.5 py-1.5 text-left min-h-[40px] transition-colors ${
                                                            checked
                                                                ? 'border-primary-300 bg-primary-50'
                                                                : 'border-slate-200 bg-white hover:bg-slate-50'
                                                        }`}
                                                    >
                                                        <span
                                                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                                                checked
                                                                    ? 'bg-primary-600 border-primary-600 text-white'
                                                                    : 'border-slate-300 bg-white'
                                                            }`}
                                                            aria-hidden="true"
                                                        >
                                                            {checked && (
                                                                <Icons.Check className="w-3 h-3" />
                                                            )}
                                                        </span>
                                                        <span className="min-w-0 flex-1">
                                                            <span className="block text-sm font-medium text-slate-900 truncate leading-tight">
                                                                {a.nome_completo}
                                                            </span>
                                                            <span className="block text-[11px] text-slate-500 leading-tight">
                                                                {a.numero_processo}
                                                            </span>
                                                        </span>
                                                    </button>
                                                </li>
                                            )
                                        })}
                                    </ul>
                                </>
                            )}
                        </>
                    ) : inscritos.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-slate-200 px-3 py-5 text-center text-xs text-slate-500">
                            Ainda sem inscritos neste pacote.
                        </div>
                    ) : (
                        <ul className="space-y-1">
                            {inscritos.map((i) => {
                                const aluno = i.he_matriculas_curso?.alunos
                                return (
                                    <li
                                        key={i.id}
                                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 flex items-center gap-2.5 min-h-[40px]"
                                    >
                                        <span className="w-6 h-6 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                                            <Icons.Check className="w-3.5 h-3.5" />
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block text-sm font-medium text-slate-900 truncate leading-tight">
                                                {aluno?.nome_completo || 'Estudante'}
                                            </span>
                                            <span className="block text-[11px] text-slate-500 leading-tight">
                                                {aluno?.numero_processo || '—'}
                                            </span>
                                        </span>
                                    </li>
                                )
                            })}
                        </ul>
                    )}
                </div>

                <div className="px-4 py-3 border-t border-slate-100 bg-white flex gap-2 shrink-0">
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="flex-1 min-h-[40px]"
                        onClick={onClose}
                        disabled={saving}
                    >
                        Fechar
                    </Button>
                    {tab === 'inscrever' && (
                        <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            className="flex-1 min-h-[40px]"
                            loading={saving}
                            disabled={selectedIds.size === 0 || loading}
                            onClick={() => {
                                void handleInscrever()
                            }}
                        >
                            {selectedIds.size === 0 ? 'Inscrever' : `Inscrever ${selectedIds.size}`}
                        </Button>
                    )}
                </div>
            </div>
        </div>
    )
}

export default HeInscreverPacoteModal
