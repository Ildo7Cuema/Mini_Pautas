import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { useAuth } from '../../../contexts/AuthContext'
import { Button } from '../../../components/ui/Button'
import { Card, CardBody } from '../../../components/ui/Card'
import { Icons } from '../../../components/ui/Icons'
import { safeEvalMath } from '../../../utils/safeMathEval'
import { translateError } from '../../../utils/translations'
import {
    getTipoInstituicao,
    labelPeriodoLectivo,
    labelUnidadeCurricular,
} from '../../../utils/tipoInstituicao'
import {
    createHeComponenteCatalogo,
    deleteHeComponenteCatalogo,
    listHeComponentesCatalogo,
    restoreHeComponentesCatalogoNormativo,
    sumPesosLancaveis,
    updateHeComponenteCatalogo,
} from '../api/avaliacao'
import type { HeComponenteCatalogo } from '../types'
import { HeHint, HeWorkflowGuide } from './HeShared'

interface HeAvaliacaoPageProps {
    onNavigate?: (page: string) => void
}

type FormState = {
    nome: string
    codigo: string
    peso: string
    escalaMin: string
    escalaMax: string
    obrigatorio: boolean
    isCalculated: boolean
    formula: string
    ativo: boolean
}

const EMPTY_FORM: FormState = {
    nome: '',
    codigo: '',
    peso: '0',
    escalaMin: '0',
    escalaMax: '20',
    obrigatorio: true,
    isCalculated: false,
    formula: '',
    ativo: true,
}

function validateFormula(formula: string, codes: string[]): string | null {
    const trimmed = formula.trim()
    if (!trimmed) return 'Indique a fórmula'
    let expr = trimmed
    const sorted = [...codes].sort((a, b) => b.length - a.length)
    for (const code of sorted) {
        expr = expr.replace(new RegExp(`\\b${code}\\b`, 'gi'), '10')
    }
    if (/[A-Za-z_]/.test(expr)) {
        return 'A fórmula só pode usar códigos do catálogo e operadores + - * / ( )'
    }
    try {
        safeEvalMath(expr)
        return null
    } catch (err) {
        return err instanceof Error ? err.message : 'Fórmula inválida'
    }
}

export function HeAvaliacaoPage({ onNavigate }: HeAvaliacaoPageProps) {
    const { escolaProfile } = useAuth()
    const escolaId = escolaProfile?.id || ''
    const cfg = escolaProfile?.configuracoes as Record<string, unknown> | undefined
    const tipo = getTipoInstituicao(cfg)
    const periodoLabel = labelPeriodoLectivo(cfg)
    const ucLabel = labelUnidadeCurricular(cfg)
    const titleId = useId()

    const [rows, setRows] = useState<HeComponenteCatalogo[]>([])
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [success, setSuccess] = useState<string | null>(null)
    const [showForm, setShowForm] = useState(false)
    const [editing, setEditing] = useState<HeComponenteCatalogo | null>(null)
    const [form, setForm] = useState<FormState>(EMPTY_FORM)
    const [showRestore, setShowRestore] = useState(false)

    const load = useCallback(async () => {
        if (!escolaId) return
        setLoading(true)
        setError(null)
        try {
            setRows(await listHeComponentesCatalogo(escolaId))
        } catch (err) {
            setError(translateError(err instanceof Error ? err.message : 'Erro ao carregar catálogo'))
        } finally {
            setLoading(false)
        }
    }, [escolaId])

    useEffect(() => {
        void load()
    }, [load])

    const pesosLancaveis = useMemo(() => sumPesosLancaveis(rows), [rows])
    const codigosLancaveis = useMemo(
        () => rows.filter((r) => !r.is_calculated).map((r) => r.codigo_componente),
        [rows]
    )

    const openCreate = () => {
        setEditing(null)
        setForm(EMPTY_FORM)
        setShowForm(true)
        setError(null)
        setSuccess(null)
    }

    const openEdit = (row: HeComponenteCatalogo) => {
        setEditing(row)
        setForm({
            nome: row.nome,
            codigo: row.codigo_componente,
            peso: String(row.peso_percentual),
            escalaMin: String(row.escala_minima),
            escalaMax: String(row.escala_maxima),
            obrigatorio: row.obrigatorio,
            isCalculated: row.is_calculated,
            formula: row.formula_expression || '',
            ativo: row.ativo,
        })
        setShowForm(true)
        setError(null)
        setSuccess(null)
    }

    const handleSave = async () => {
        if (!escolaId) return
        if (!form.nome.trim() || !form.codigo.trim()) {
            setError('Nome e código são obrigatórios')
            return
        }
        if (form.isCalculated) {
            const formulaErr = validateFormula(form.formula, codigosLancaveis)
            if (formulaErr) {
                setError(formulaErr)
                return
            }
        }

        setSaving(true)
        setError(null)
        setSuccess(null)
        try {
            const payload = {
                nome: form.nome,
                codigo_componente: form.codigo,
                peso_percentual: Number(form.peso) || 0,
                escala_minima: Number(form.escalaMin) || 0,
                escala_maxima: Number(form.escalaMax) || 20,
                obrigatorio: form.obrigatorio,
                is_calculated: form.isCalculated,
                formula_expression: form.isCalculated ? form.formula.trim() : null,
                tipo_calculo: 'trimestral' as const,
                ativo: form.ativo,
            }
            if (editing) {
                await updateHeComponenteCatalogo(editing.id, payload)
                setSuccess('Componente actualizado')
            } else {
                await createHeComponenteCatalogo(escolaId, payload)
                setSuccess('Componente criado')
            }
            setShowForm(false)
            setEditing(null)
            await load()
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Erro ao guardar'
            if (/unique|duplicate/i.test(msg)) {
                setError('Já existe um componente com este código')
            } else {
                setError(translateError(msg))
            }
        } finally {
            setSaving(false)
        }
    }

    const handleDelete = async (row: HeComponenteCatalogo) => {
        if (!window.confirm(`Apagar «${row.nome}» (${row.codigo_componente}) do catálogo?`)) return
        setSaving(true)
        setError(null)
        try {
            await deleteHeComponenteCatalogo(row.id)
            setSuccess('Componente removido do catálogo')
            await load()
        } catch (err) {
            setError(translateError(err instanceof Error ? err.message : 'Erro ao apagar'))
        } finally {
            setSaving(false)
        }
    }

    const handleRestore = async () => {
        if (!escolaId) return
        setSaving(true)
        setError(null)
        try {
            await restoreHeComponentesCatalogoNormativo(escolaId)
            setShowRestore(false)
            setSuccess('Catálogo normativo restaurado (AC / EX / NF)')
            await load()
        } catch (err) {
            setError(translateError(err instanceof Error ? err.message : 'Erro ao restaurar'))
        } finally {
            setSaving(false)
        }
    }

    if (tipo === 'MED') {
        return (
            <div className="p-4 md:p-6">
                <Card>
                    <CardBody className="p-6 text-sm text-slate-600">
                        O catálogo de avaliação HE está disponível apenas para IES e CFP. No ensino
                        geral use Templates.
                    </CardBody>
                </Card>
            </div>
        )
    }

    return (
        <div className="p-4 md:p-6 space-y-4 max-w-5xl mx-auto">
            <HeWorkflowGuide
                current="avaliacao"
                isIes={tipo === 'IES'}
                onNavigate={onNavigate}
            />

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                    <h1 className="text-xl md:text-2xl font-bold text-slate-900">Avaliação</h1>
                    <p className="text-sm text-slate-500 mt-1">
                        Componentes por {periodoLabel.toLowerCase()} aplicados às unidades curriculares
                        ao publicar pacotes.
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <Button
                        variant="secondary"
                        size="sm"
                        className="min-h-[40px]"
                        onClick={() => setShowRestore(true)}
                        disabled={saving}
                    >
                        Restaurar normativo
                    </Button>
                    <Button variant="primary" className="min-h-[44px]" onClick={openCreate}>
                        Novo componente
                    </Button>
                </div>
            </div>

            <HeHint tone="info">
                Modelo de referência: Avaliação Contínua 40% + Exame 60% = Nota Final (escala 0–20).
                Alterações afectam <strong>novos</strong> pacotes publicados; turmas já publicadas
                mantêm os componentes existentes.
            </HeHint>

            {Math.abs(pesosLancaveis - 100) > 0.01 && (
                <HeHint tone="warn">
                    Os pesos dos componentes lançáveis somam {pesosLancaveis.toFixed(0)}% (recomendado:
                    100%).
                </HeHint>
            )}

            {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                    {error}
                </div>
            )}
            {success && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
                    {success}
                </div>
            )}

            {loading ? (
                <div className="space-y-2">
                    {[1, 2, 3].map((i) => (
                        <div key={i} className="h-14 rounded-xl bg-slate-100 animate-pulse" />
                    ))}
                </div>
            ) : (
                <div className="space-y-2">
                    {rows.map((row) => (
                        <Card key={row.id}>
                            <CardBody className="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <p className="font-semibold text-slate-900">
                                            {row.ordem}. {row.nome}
                                        </p>
                                        <span className="text-xs font-mono px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                                            {row.codigo_componente}
                                        </span>
                                        {row.is_calculated ? (
                                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-violet-50 text-violet-700">
                                                Calculado
                                            </span>
                                        ) : (
                                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-sky-50 text-sky-700">
                                                Lançável · {row.peso_percentual}%
                                            </span>
                                        )}
                                        {!row.ativo && (
                                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
                                                Inactivo
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-xs text-slate-500 mt-1">
                                        Escala {row.escala_minima}–{row.escala_maxima}
                                        {row.is_calculated && row.formula_expression
                                            ? ` · ${row.formula_expression}`
                                            : ''}
                                        {row.obrigatorio ? ' · Obrigatório' : ''}
                                    </p>
                                </div>
                                <div className="flex gap-2 shrink-0">
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        className="min-h-[36px]"
                                        onClick={() => openEdit(row)}
                                    >
                                        Editar
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        className="min-h-[36px] text-red-600"
                                        disabled={saving}
                                        onClick={() => {
                                            void handleDelete(row)
                                        }}
                                    >
                                        Apagar
                                    </Button>
                                </div>
                            </CardBody>
                        </Card>
                    ))}
                </div>
            )}

            {showForm && (
                <div
                    className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby={titleId}
                    onClick={(e) => {
                        if (e.target === e.currentTarget && !saving) setShowForm(false)
                    }}
                >
                    <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]" aria-hidden />
                    <div
                        className="relative w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[min(88vh,34rem)] flex flex-col"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="px-4 pt-3 pb-2.5 border-b border-slate-100 flex items-start justify-between gap-2">
                            <div>
                                <h2 id={titleId} className="text-base font-semibold text-slate-900">
                                    {editing ? 'Editar componente' : 'Novo componente'}
                                </h2>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Catálogo da instituição · {tipo}
                                </p>
                            </div>
                            <button
                                type="button"
                                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
                                onClick={() => setShowForm(false)}
                                aria-label="Fechar"
                            >
                                <Icons.X className="w-4 h-4" />
                            </button>
                        </div>
                        <div className="px-4 py-3 space-y-3 overflow-y-auto flex-1">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <div className="sm:col-span-2">
                                    <label className="block text-xs font-medium text-slate-700 mb-1">
                                        Nome *
                                    </label>
                                    <input
                                        value={form.nome}
                                        onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))}
                                        className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-slate-700 mb-1">
                                        Código *
                                    </label>
                                    <input
                                        value={form.codigo}
                                        onChange={(e) =>
                                            setForm((f) => ({
                                                ...f,
                                                codigo: e.target.value.toUpperCase(),
                                            }))
                                        }
                                        className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm font-mono"
                                        placeholder="AC"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-slate-700 mb-1">
                                        Peso %
                                    </label>
                                    <input
                                        type="number"
                                        min={0}
                                        max={100}
                                        value={form.peso}
                                        onChange={(e) => setForm((f) => ({ ...f, peso: e.target.value }))}
                                        className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
                                        disabled={form.isCalculated}
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-slate-700 mb-1">
                                        Escala mín.
                                    </label>
                                    <input
                                        type="number"
                                        value={form.escalaMin}
                                        onChange={(e) =>
                                            setForm((f) => ({ ...f, escalaMin: e.target.value }))
                                        }
                                        className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-slate-700 mb-1">
                                        Escala máx.
                                    </label>
                                    <input
                                        type="number"
                                        value={form.escalaMax}
                                        onChange={(e) =>
                                            setForm((f) => ({ ...f, escalaMax: e.target.value }))
                                        }
                                        className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
                                    />
                                </div>
                            </div>

                            <label className="flex items-center gap-2 text-sm text-slate-700 min-h-[36px]">
                                <input
                                    type="checkbox"
                                    checked={form.isCalculated}
                                    onChange={(e) =>
                                        setForm((f) => ({
                                            ...f,
                                            isCalculated: e.target.checked,
                                            peso: e.target.checked ? '100' : f.peso,
                                        }))
                                    }
                                />
                                Componente calculado (fórmula)
                            </label>

                            {form.isCalculated && (
                                <div>
                                    <label className="block text-xs font-medium text-slate-700 mb-1">
                                        Fórmula *
                                    </label>
                                    <input
                                        value={form.formula}
                                        onChange={(e) =>
                                            setForm((f) => ({ ...f, formula: e.target.value }))
                                        }
                                        className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm font-mono"
                                        placeholder="(AC * 0.4) + (EX * 0.6)"
                                    />
                                    <p className="text-[11px] text-slate-500 mt-1">
                                        Códigos disponíveis:{' '}
                                        {codigosLancaveis.length
                                            ? codigosLancaveis.join(', ')
                                            : 'nenhum lançável'}
                                    </p>
                                </div>
                            )}

                            <div className="flex flex-wrap gap-4">
                                <label className="flex items-center gap-2 text-sm text-slate-700">
                                    <input
                                        type="checkbox"
                                        checked={form.obrigatorio}
                                        onChange={(e) =>
                                            setForm((f) => ({ ...f, obrigatorio: e.target.checked }))
                                        }
                                    />
                                    Obrigatório
                                </label>
                                <label className="flex items-center gap-2 text-sm text-slate-700">
                                    <input
                                        type="checkbox"
                                        checked={form.ativo}
                                        onChange={(e) =>
                                            setForm((f) => ({ ...f, ativo: e.target.checked }))
                                        }
                                    />
                                    Activo
                                </label>
                            </div>
                        </div>
                        <div className="px-4 py-3 border-t border-slate-100 flex gap-2">
                            <Button
                                variant="secondary"
                                size="sm"
                                className="flex-1 min-h-[40px]"
                                onClick={() => setShowForm(false)}
                                disabled={saving}
                            >
                                Cancelar
                            </Button>
                            <Button
                                variant="primary"
                                size="sm"
                                className="flex-1 min-h-[40px]"
                                loading={saving}
                                onClick={() => {
                                    void handleSave()
                                }}
                            >
                                Guardar
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {showRestore && (
                <div
                    className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
                    role="dialog"
                    aria-modal="true"
                    onClick={(e) => {
                        if (e.target === e.currentTarget && !saving) setShowRestore(false)
                    }}
                >
                    <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]" aria-hidden />
                    <div
                        className="relative w-full sm:max-w-sm bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 p-4 space-y-3"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <h2 className="text-base font-semibold text-slate-900">Restaurar normativo?</h2>
                        <p className="text-sm text-slate-600 leading-snug">
                            Substitui o catálogo actual por AC 40% + EX 60% + NF calculada. Não altera
                            componentes já materializados em turmas publicadas.
                        </p>
                        <div className="flex gap-2 pt-1">
                            <Button
                                variant="secondary"
                                size="sm"
                                className="flex-1 min-h-[40px]"
                                onClick={() => setShowRestore(false)}
                                disabled={saving}
                            >
                                Cancelar
                            </Button>
                            <Button
                                variant="danger"
                                size="sm"
                                className="flex-1 min-h-[40px]"
                                loading={saving}
                                onClick={() => {
                                    void handleRestore()
                                }}
                            >
                                Restaurar
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}

export default HeAvaliacaoPage
