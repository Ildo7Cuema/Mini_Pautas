/*
component-meta:
  name: GradesPage
  description: Enhanced grade entry page with filters, search, validation, statistics, and import/export
  tokens: [--color-primary, --fs-md, min-h-touch]
  responsive: true
  tested-on: [360x800, 768x1024, 1440x900]
*/

import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabaseClient'
import { Card, CardBody, CardHeader } from './ui/Card'
import { Button } from './ui/Button'
import { Icons } from './ui/Icons'
import { BottomSheet } from './ui/BottomSheet'
import { translateError } from '../utils/translations'
import { GradeStatsCard } from './GradeStatsCard'
import { GradeImportModal } from './GradeImportModal'
import { useAuth } from '../contexts/AuthContext'
import {
    getConnectivitySnapshot,
    listEntities,
    putEntities,
    readThroughList,
    refreshConnectivity,
    saveNotasMutation,
    useOfflineOptional,
} from '../offline'
import { notaMirrorId } from '../offline/conflicts'
import { ensureTurmaNotasMirrored } from '../offline/reportReads'
import { OfflineDataNotice } from './offline/OfflineDataNotice'
import {
    calculateGradeStats,
    validateGradeValue,
    exportGradesToCSV,
    downloadCSV,
    generateCSVTemplate,
    getGradeColor,
    getGradeBgColor,
    isManualGradeEntryComponent,
    GradeData
} from '../utils/gradeUtils'
import type { Aluno, ComponenteAvaliacao, Disciplina } from '../types'
import {
    EscolaNatureza,
    getEffectiveGradeScale,
    getEscolaNaturezaFromConfig,
    validateGradeAgainstPolicy,
} from '../utils/angolaGradeScale'
import {
    TrialLimitError,
    getTrialQuota,
    isTrialActive,
    TRIAL_MAX_ALUNOS_COM_NOTAS,
} from '../utils/trialMode'
import { useTrialUiStore } from '../stores/trialUiStore'
import {
    labelEstudante,
    labelEstudantes,
    labelPeriodo,
    labelPeriodoLectivo,
    labelUnidadeCurricular,
} from '../utils/tipoInstituicao'

interface Turma {
    id: string
    nome: string
    codigo_turma: string
    trimestre: number
    nivel_ensino?: string
}

/** Supabase tipa joins !inner como array; em runtime many-to-one vem objecto. */
function entityFromJoin<T extends { id: string }>(raw: T | T[] | null | undefined): T | null {
    if (!raw) return null
    const entity = Array.isArray(raw) ? raw[0] : raw
    return entity?.id ? entity : null
}

interface GradesPageProps {
    searchQuery?: string
}

export const GradesPage: React.FC<GradesPageProps> = ({ searchQuery: topbarSearchQuery = '' }) => {
    const { isProfessor, professorProfile, escolaProfile, secretarioProfile, isOfflineResume } = useAuth()
    const offlineCtx = useOfflineOptional()
    const isOffline = Boolean(offlineCtx?.isOffline)
    const resolveEscolaId = () =>
        escolaProfile?.id || secretarioProfile?.escola_id || professorProfile?.escola_id || ''
    const escolaCfg = (escolaProfile?.configuracoes || {}) as Record<string, unknown>
    const estudanteLabel = labelEstudante(escolaCfg)
    const estudantesLabel = labelEstudantes(escolaCfg)
    const periodoLectivoLabel = labelPeriodoLectivo(escolaCfg)
    const ucLabel = labelUnidadeCurricular(escolaCfg)
    // Selection state
    const [turmas, setTurmas] = useState<Turma[]>([])
    const [selectedTurma, setSelectedTurma] = useState<string>('')
    const [disciplinas, setDisciplinas] = useState<Disciplina[]>([])
    const [selectedDisciplina, setSelectedDisciplina] = useState<string>('')
    const [componentes, setComponentes] = useState<ComponenteAvaliacao[]>([])
    const [selectedComponente, setSelectedComponente] = useState<string>('')
    const [trimestre, setTrimestre] = useState(1)
    const [escolaNatureza, setEscolaNatureza] = useState<EscolaNatureza | null>(
        () => getEscolaNaturezaFromConfig(escolaProfile?.configuracoes as Record<string, unknown>)
    )

    // Data state
    const [alunos, setAlunos] = useState<Aluno[]>([])
    const [notas, setNotas] = useState<Record<string, number>>({})
    const [originalNotas, setOriginalNotas] = useState<Record<string, number>>({})
    const [errors, setErrors] = useState<Record<string, string>>({})
    const [notasSource, setNotasSource] = useState<'online' | 'local' | null>(null)
    const [localNotasCount, setLocalNotasCount] = useState(0)

    // UI state
    const [loading, setLoading] = useState(false)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [success, setSuccess] = useState<string | null>(null)
    // Local search query state for the in-page search input
    const [searchQuery, setSearchQuery] = useState('')
    const [sortBy, setSortBy] = useState<'nome' | 'numero' | 'nota'>('numero')
    const [filterStatus, setFilterStatus] = useState<'all' | 'filled' | 'pending'>('all')
    const [showImportModal, setShowImportModal] = useState(false)
    const [showActionsSheet, setShowActionsSheet] = useState(false)
    const [filtersExpanded, setFiltersExpanded] = useState(true)
    const [hasChanges, setHasChanges] = useState(false)
    /** Alunos já com notas na escola (modo teste) — limite global a todas as turmas */
    const [trialGradedAlunoIds, setTrialGradedAlunoIds] = useState<Set<string> | null>(null)
    const [trialNotesQuota, setTrialNotesQuota] = useState<{
        active: boolean
        max: number
        remaining: number
        message: string
    } | null>(null)

    // Auto-save timer
    const [autoSaveTimer, setAutoSaveTimer] = useState<NodeJS.Timeout | null>(null)

    useEffect(() => {
        void loadTurmas()
        void loadEscolaNatureza()
        // Re-run when offline resume / connectivity changes so dropdowns refill from IndexedDB
    }, [
        isProfessor,
        professorProfile?.id,
        professorProfile?.escola_id,
        escolaProfile?.id,
        secretarioProfile?.escola_id,
        isOffline,
        isOfflineResume,
    ])

    useEffect(() => {
        setEscolaNatureza(getEscolaNaturezaFromConfig(escolaProfile?.configuracoes as Record<string, unknown>))
    }, [escolaProfile?.configuracoes])

    useEffect(() => {
        const escolaId = resolveEscolaId()
        if (!escolaId || !isTrialActive(escolaCfg)) {
            setTrialGradedAlunoIds(null)
            setTrialNotesQuota(null)
            return
        }
        void (async () => {
            try {
                const quota = await getTrialQuota(escolaId, 'nota', escolaCfg)
                setTrialNotesQuota({
                    active: quota.active,
                    max: quota.max === Number.POSITIVE_INFINITY ? TRIAL_MAX_ALUNOS_COM_NOTAS : quota.max,
                    remaining: quota.remaining === Number.POSITIVE_INFINITY ? TRIAL_MAX_ALUNOS_COM_NOTAS : quota.remaining,
                    message: quota.message,
                })
                const { data: turmasData } = await supabase
                    .from('turmas')
                    .select('id')
                    .eq('escola_id', escolaId)
                const turmaIds = (turmasData || []).map((t) => t.id)
                if (!turmaIds.length) {
                    setTrialGradedAlunoIds(new Set())
                    return
                }
                const { data: notasData } = await supabase
                    .from('notas')
                    .select('aluno_id')
                    .in('turma_id', turmaIds)
                setTrialGradedAlunoIds(
                    new Set((notasData || []).map((n) => String(n.aluno_id)).filter(Boolean)),
                )
            } catch (err) {
                console.warn('trial notes quota:', err)
            }
        })()
    }, [
        escolaProfile?.id,
        professorProfile?.escola_id,
        secretarioProfile?.escola_id,
        escolaProfile?.configuracoes,
        selectedTurma,
        selectedComponente,
    ])

    const loadEscolaNatureza = async () => {
        const fromProfile = getEscolaNaturezaFromConfig(escolaProfile?.configuracoes as Record<string, unknown>)
        if (fromProfile) {
            setEscolaNatureza(fromProfile)
            return
        }
        const escolaId =
            escolaProfile?.id ||
            professorProfile?.escola_id ||
            secretarioProfile?.escola_id
        if (!escolaId) return
        try {
            const { data } = await supabase
                .from('escolas')
                .select('configuracoes')
                .eq('id', escolaId)
                .maybeSingle()
            setEscolaNatureza(getEscolaNaturezaFromConfig(data?.configuracoes as Record<string, unknown>))
        } catch {
            /* ignore — validation falls back to official scales */
        }
    }

    useEffect(() => {
        if (selectedTurma) {
            loadDisciplinas()
            loadAlunos()
        }
    }, [selectedTurma])

    useEffect(() => {
        if (selectedDisciplina) {
            loadComponentes()
        }
    }, [selectedDisciplina, trimestre]) // Reload when trimestre changes

    useEffect(() => {
        if (selectedComponente && selectedTurma) {
            loadNotas()
        }
    }, [selectedComponente, selectedTurma, trimestre, isOffline, alunos.length])

    // Check for changes
    useEffect(() => {
        const changed = JSON.stringify(notas) !== JSON.stringify(originalNotas)
        setHasChanges(changed)
    }, [notas, originalNotas])

    // Auto-save every 30 seconds if there are changes
    useEffect(() => {
        if (hasChanges && Object.keys(errors).length === 0) {
            if (autoSaveTimer) clearTimeout(autoSaveTimer)

            const timer = setTimeout(() => {
                handleSaveNotas(true) // silent save
            }, 30000)

            setAutoSaveTimer(timer)
        }

        return () => {
            if (autoSaveTimer) clearTimeout(autoSaveTimer)
        }
    }, [hasChanges, errors])

    const loadTurmasFromLocal = async (escolaId: string): Promise<Turma[]> => {
        const localTurmas = await listEntities<Turma>(escolaId, 'turmas')

        if (isProfessor && professorProfile) {
            const localTp = await listEntities<{
                turma_id: string
                professor_id: string
                disciplina_id?: string
            }>(escolaId, 'turma_professores')
            const allowed = new Set(
                localTp
                    .filter((tp) => tp.professor_id === professorProfile.id)
                    .map((tp) => tp.turma_id),
            )

            if (allowed.size > 0) {
                return localTurmas.filter((t) => allowed.has(t.id))
            }

            // Legacy mirror: turmas via disciplinas.professor_id
            const localDisc = await listEntities<{ turma_id?: string; professor_id?: string }>(
                escolaId,
                'disciplinas',
            )
            const fromDisc = new Set(
                localDisc
                    .filter((d) => d.professor_id === professorProfile.id && d.turma_id)
                    .map((d) => String(d.turma_id)),
            )
            return localTurmas.filter((t) => fromDisc.has(t.id))
        }

        return localTurmas
    }

    const loadTurmas = async () => {
        try {
            const {
                data: { session },
            } = await supabase.auth.getSession()
            const escolaId = resolveEscolaId()
            const probe = getConnectivitySnapshot()
            const canOnline = Boolean(session) && probe.browserOnline && probe.serverReachable && !isOfflineResume

            // Soft-logout / offline resume / no network: IndexedDB only (no JWT required)
            if (!canOnline) {
                if (!escolaId) {
                    console.warn('GradesPage: sem sessão e sem escolaId local — turmas indisponíveis')
                    setTurmas([])
                    return
                }
                const local = await loadTurmasFromLocal(escolaId)
                setTurmas(local)
                console.log('✅ GradesPage: Turmas locais (offline/resume):', local.length)
                return
            }

            if (isProfessor && professorProfile) {
                console.log('📊 GradesPage: Loading turmas for professor:', professorProfile.id)

                // Try NEW MODEL first: Get turmas via turma_professores
                const { data: turmaProfsData, error: turmaProfsError } = await supabase
                    .from('turma_professores')
                    .select(`
                        turma_id,
                        turmas!inner (
                            id,
                            nome,
                            codigo_turma,
                            trimestre,
                            nivel_ensino
                        )
                    `)
                    .eq('professor_id', professorProfile.id)

                console.log('📊 GradesPage: Turma_professores query result:', {
                    count: turmaProfsData?.length || 0,
                    error: turmaProfsError
                })

                let turmasData: Turma[] = []

                if (!turmaProfsError && turmaProfsData && turmaProfsData.length > 0) {
                    // NEW MODEL: Extract unique turmas from turma_professores
                    console.log('✅ GradesPage: Using NEW model (turma_professores)')
                    const turmasMap = new Map<string, Turma>()
                    turmaProfsData.forEach((tp) => {
                        const turma = entityFromJoin(tp.turmas as Turma | Turma[])
                        if (turma && !turmasMap.has(turma.id)) {
                            turmasMap.set(turma.id, {
                                id: turma.id,
                                nome: turma.nome,
                                codigo_turma: turma.codigo_turma,
                                trimestre: turma.trimestre,
                                nivel_ensino: turma.nivel_ensino,
                            })
                        }
                    })
                    turmasData = Array.from(turmasMap.values())
                } else {
                    // OLD MODEL fallback: Get turmas via disciplinas
                    console.log('⚠️ GradesPage: Falling back to OLD model (disciplinas.professor_id)')

                    const { data, error } = await supabase
                        .from('disciplinas')
                        .select(`
                            turma_id,
                            turmas!inner (
                                id,
                                nome,
                                codigo_turma,
                                trimestre,
                                nivel_ensino
                            )
                        `)
                        .eq('professor_id', professorProfile.id)

                    if (error) throw error

                    // Extract unique turmas
                    const turmasMap = new Map<string, Turma>()
                    data?.forEach((disc) => {
                        const turma = entityFromJoin(disc.turmas as Turma | Turma[])
                        if (turma && !turmasMap.has(turma.id)) {
                            turmasMap.set(turma.id, {
                                id: turma.id,
                                nome: turma.nome,
                                codigo_turma: turma.codigo_turma,
                                trimestre: turma.trimestre,
                                nivel_ensino: turma.nivel_ensino,
                            })
                        }
                    })

                    turmasData = Array.from(turmasMap.values())

                    console.log('📊 GradesPage: Old model query result:', {
                        count: turmasData.length
                    })
                }

                setTurmas(turmasData)
                console.log('✅ GradesPage: Loaded', turmasData.length, 'turmas')
            } else {
                // For escola/secretario: load all turmas (online + mirror / offline local)
                if (!escolaId) {
                    const { data, error } = await supabase
                        .from('turmas')
                        .select('id, nome, codigo_turma, trimestre, nivel_ensino')
                        .order('nome')
                    if (error) throw error
                    setTurmas(data || [])
                    return
                }

                const { data } = await readThroughList<Turma>({
                    escolaId,
                    table: 'turmas',
                    fetchOnline: async () => {
                        const { data, error } = await supabase
                            .from('turmas')
                            .select('id, nome, codigo_turma, trimestre, nivel_ensino')
                            .eq('escola_id', escolaId)
                            .order('nome')
                        if (error) throw error
                        return (data || []) as Turma[]
                    },
                })
                setTurmas(data)
            }
        } catch (err) {
            // Offline fallback: turmas from IndexedDB catalog
            const escolaId = resolveEscolaId()
            if (escolaId) {
                try {
                    const offlineTurmas = await loadTurmasFromLocal(escolaId)
                    if (offlineTurmas.length > 0) {
                        setTurmas(offlineTurmas)
                        return
                    }
                } catch {
                    // fall through
                }
            }
            const errorMessage = err instanceof Error ? err.message : 'Erro ao carregar turmas'
            console.error('❌ GradesPage: Error loading turmas:', err)
            setError(translateError(errorMessage))
        }
    }

    const loadDisciplinasFromLocal = async (
        escolaId: string,
        turmaId: string,
    ): Promise<Disciplina[]> => {
        const local = await listEntities<Disciplina>(escolaId, 'disciplinas')
        const inTurma = local.filter((d) => d.turma_id === turmaId)

        if (isProfessor && professorProfile) {
            const localTp = await listEntities<{
                turma_id: string
                professor_id: string
                disciplina_id?: string
            }>(escolaId, 'turma_professores')
            const allowedDisc = new Set(
                localTp
                    .filter(
                        (tp) =>
                            tp.professor_id === professorProfile.id &&
                            tp.turma_id === turmaId &&
                            tp.disciplina_id,
                    )
                    .map((tp) => String(tp.disciplina_id)),
            )

            if (allowedDisc.size > 0) {
                return inTurma.filter((d) => allowedDisc.has(d.id))
            }

            return inTurma.filter((d) => d.professor_id === professorProfile.id)
        }

        return inTurma
    }

    const loadDisciplinas = async () => {
        try {
            if (!selectedTurma) return

            const {
                data: { session },
            } = await supabase.auth.getSession()
            const escolaId = resolveEscolaId()
            const probe = getConnectivitySnapshot()
            const canOnline = Boolean(session) && probe.browserOnline && probe.serverReachable && !isOfflineResume

            if (!canOnline) {
                if (!escolaId) {
                    console.warn('GradesPage: sem sessão — disciplinas locais indisponíveis')
                    setDisciplinas([])
                    return
                }
                const local = await loadDisciplinasFromLocal(escolaId, selectedTurma)
                setDisciplinas(local)
                setSelectedDisciplina('')
                setComponentes([])
                setSelectedComponente('')
                console.log('✅ GradesPage: Disciplinas locais (offline/resume):', local.length)
                return
            }

            if (isProfessor && professorProfile) {
                console.log('📊 GradesPage: Loading disciplinas for professor:', professorProfile.id, 'turma:', selectedTurma)

                // Try NEW MODEL first: Get disciplinas via turma_professores
                const { data: turmaProfsData, error: turmaProfsError } = await supabase
                    .from('turma_professores')
                    .select(`
                        disciplina_id,
                        disciplinas!inner (
                            id,
                            nome,
                            codigo_disciplina,
                            professor_id,
                            turma_id,
                            carga_horaria,
                            descricao,
                            created_at,
                            updated_at,
                            professores (
                                nome_completo
                            )
                        )
                    `)
                    .eq('professor_id', professorProfile.id)
                    .eq('turma_id', selectedTurma)

                console.log('📊 GradesPage: Turma_professores disciplinas query result:', {
                    count: turmaProfsData?.length || 0,
                    error: turmaProfsError
                })

                let disciplinasData: Disciplina[] = []

                if (!turmaProfsError && turmaProfsData && turmaProfsData.length > 0) {
                    // NEW MODEL: Extract disciplinas from turma_professores
                    console.log('✅ GradesPage: Using NEW model (turma_professores)')
                    disciplinasData = turmaProfsData
                        .map((tp) => entityFromJoin(tp.disciplinas as Disciplina | Disciplina[]))
                        .filter((d): d is Disciplina => d != null)
                } else {
                    // OLD MODEL fallback: Query disciplinas directly
                    console.log('⚠️ GradesPage: Falling back to OLD model (disciplinas.professor_id)')

                    const { data, error } = await supabase
                        .from('disciplinas')
                        .select(`
                            id,
                            nome,
                            codigo_disciplina,
                            professor_id,
                            turma_id,
                            carga_horaria,
                            descricao,
                            created_at,
                            updated_at,
                            professores (
                                nome_completo
                            )
                        `)
                        .eq('turma_id', selectedTurma)
                        .eq('professor_id', professorProfile.id)
                        .order('nome')

                    if (error) throw error
                    disciplinasData = (data || []) as Disciplina[]

                    console.log('📊 GradesPage: Old model disciplinas query result:', {
                        count: disciplinasData.length
                    })
                }

                setDisciplinas(disciplinasData)
                console.log('✅ GradesPage: Loaded', disciplinasData.length, 'disciplinas')
            } else {
                // For escola: load all disciplinas for the turma (mirror-aware)
                if (escolaId) {
                    const { data } = await readThroughList<Disciplina>({
                        escolaId,
                        table: 'disciplinas',
                        mirror: false, // pullSchoolCatalog owns full snapshot; avoid partial turma overwrites
                        fetchOnline: async () => {
                            const { data, error } = await supabase
                                .from('disciplinas')
                                .select(`
                        id,
                        nome,
                        codigo_disciplina,
                        professor_id,
                        turma_id,
                        carga_horaria,
                        descricao,
                        created_at,
                        updated_at,
                        professores (
                            nome_completo
                        )
                    `)
                                .eq('turma_id', selectedTurma)
                                .order('nome')
                            if (error) throw error
                            return (data || []) as Disciplina[]
                        },
                    })
                    // When source is local mirror, filter by selected turma
                    setDisciplinas(data.filter((d) => d.turma_id === selectedTurma || !selectedTurma))
                } else {
                    const { data, error } = await supabase
                        .from('disciplinas')
                        .select(`
                        id,
                        nome,
                        codigo_disciplina,
                        professor_id,
                        turma_id,
                        carga_horaria,
                        descricao,
                        created_at,
                        updated_at,
                        professores (
                            nome_completo
                        )
                    `)
                        .eq('turma_id', selectedTurma)
                        .order('nome')
                    if (error) throw error
                    setDisciplinas(data || [])
                }
            }

            setSelectedDisciplina('')
            setComponentes([])
            setSelectedComponente('')
        } catch (err) {
            const escolaId = resolveEscolaId()
            if (escolaId && selectedTurma) {
                try {
                    const filtered = await loadDisciplinasFromLocal(escolaId, selectedTurma)
                    if (filtered.length > 0) {
                        setDisciplinas(filtered)
                        setSelectedDisciplina('')
                        setComponentes([])
                        setSelectedComponente('')
                        return
                    }
                } catch {
                    // fall through
                }
            }
            const errorMessage = err instanceof Error ? err.message : 'Erro ao carregar disciplinas'
            console.error('❌ GradesPage: Error loading disciplinas:', err)
            setError(translateError(errorMessage))
        }
    }

    const filterComponentesForEntry = (
        data: Array<ComponenteAvaliacao & { id: string; disciplina_id?: string; trimestre?: number | null }>,
    ) => {
        const forDisciplina = data.filter(
            (c) => String(c.disciplina_id || '') === String(selectedDisciplina),
        )
        const withTrimestre = forDisciplina.filter((c) => {
            const t = c.trimestre
            return t == null || Number(t) === Number(trimestre)
        })
        return (withTrimestre.length ? withTrimestre : forDisciplina).filter(isManualGradeEntryComponent)
    }

    const loadComponentes = async () => {
        try {
            const escolaId = resolveEscolaId()
            if (!escolaId || !selectedDisciplina) return

            console.log('📊 Carregando componentes:', {
                disciplina_id: selectedDisciplina,
                trimestre: trimestre,
            })

            const {
                data: { session },
            } = await supabase.auth.getSession()
            const probe = getConnectivitySnapshot()
            const canOnline = Boolean(session) && probe.browserOnline && probe.serverReachable && !isOfflineResume

            if (!canOnline) {
                const local = await listEntities<ComponenteAvaliacao & { id: string }>(
                    escolaId,
                    'componentes_avaliacao',
                )
                setComponentes(filterComponentesForEntry(local))
                setSelectedComponente('')
                return
            }

            const { data } = await readThroughList<ComponenteAvaliacao & { id: string }>({
                escolaId,
                table: 'componentes_avaliacao',
                fetchOnline: async () => {
                    let { data, error } = await supabase
                        .from('componentes_avaliacao')
                        .select('*')
                        .eq('disciplina_id', selectedDisciplina)
                        .eq('trimestre', trimestre)
                        .order('ordem')

                    if (!error && (!data || data.length === 0)) {
                        const result = await supabase
                            .from('componentes_avaliacao')
                            .select('*')
                            .eq('disciplina_id', selectedDisciplina)
                            .order('ordem')
                        data = result.data
                        error = result.error
                    }
                    if (error) throw error
                    return (data || []) as Array<ComponenteAvaliacao & { id: string }>
                },
            })

            setComponentes(filterComponentesForEntry(data))
            setSelectedComponente('')
        } catch (err) {
            const escolaId = resolveEscolaId()
            if (escolaId && selectedDisciplina) {
                try {
                    const local = await listEntities<ComponenteAvaliacao & { id: string }>(
                        escolaId,
                        'componentes_avaliacao',
                    )
                    const entry = filterComponentesForEntry(local)
                    if (entry.length > 0) {
                        setComponentes(entry)
                        setSelectedComponente('')
                        return
                    }
                } catch {
                    // fall through
                }
            }
            const errorMessage = err instanceof Error ? err.message : 'Erro ao carregar componentes'
            console.error('❌ Erro ao carregar componentes:', err)
            setError(translateError(errorMessage))
        }
    }

    const loadAlunos = async () => {
        try {
            setLoading(true)
            const escolaId = resolveEscolaId()
            if (!escolaId || !selectedTurma) return

            const {
                data: { session },
            } = await supabase.auth.getSession()
            const probe = getConnectivitySnapshot()
            const canOnline = Boolean(session) && probe.browserOnline && probe.serverReachable && !isOfflineResume

            type AlunoRow = {
                id: string
                turma_id: string
                nome_completo: string
                numero_processo: string
                ativo?: boolean
                created_at?: string
                updated_at?: string
            }

            const applyAlunos = (rows: AlunoRow[]) => {
                setAlunos(
                    rows.filter(
                        (a) =>
                            a.turma_id === selectedTurma &&
                            (a.ativo === undefined || a.ativo === true),
                    ) as unknown as Aluno[],
                )
            }

            if (!canOnline) {
                const local = await listEntities<AlunoRow>(escolaId, 'alunos')
                applyAlunos(local)
                return
            }

            const { data } = await readThroughList<AlunoRow>({
                escolaId,
                table: 'alunos',
                fetchOnline: async () => {
                    const { data, error } = await supabase
                        .from('alunos')
                        .select(
                            'id, turma_id, nome_completo, numero_processo, ativo, created_at, updated_at',
                        )
                        .eq('turma_id', selectedTurma)
                        .eq('ativo', true)
                        .order('numero_processo')
                    if (error) throw error
                    return data || []
                },
            })

            applyAlunos(data)
        } catch (err) {
            const escolaId = resolveEscolaId()
            if (escolaId && selectedTurma) {
                try {
                    const local = await listEntities<{
                        id: string
                        turma_id: string
                        nome_completo: string
                        numero_processo: string
                        ativo?: boolean
                    }>(escolaId, 'alunos')
                    setAlunos(
                        local.filter(
                            (a) =>
                                a.turma_id === selectedTurma &&
                                (a.ativo === undefined || a.ativo === true),
                        ) as unknown as Aluno[],
                    )
                    return
                } catch {
                    // fall through
                }
            }
            const errorMessage = err instanceof Error ? err.message : 'Erro ao carregar alunos'
            setError(translateError(errorMessage))
        } finally {
            setLoading(false)
        }
    }

    const loadNotasFromLocal = async (escolaId: string) => {
        const local = await listEntities<{
            id?: string
            aluno_id?: string
            valor?: number | string | null
            componente_id?: string
            turma_id?: string
            trimestre?: number | string
            _pending_sync?: boolean
        }>(escolaId, 'notas')

        const alunoIdsInTurma = new Set(alunos.map((a) => String(a.id)))
        const notasMap: Record<string, number> = {}
        const pendingIds = new Set<string>()

        for (const n of local) {
            if (String(n.componente_id || '') !== String(selectedComponente)) continue
            if (Number(n.trimestre) !== Number(trimestre)) continue

            const alunoId = String(n.aluno_id || '')
            if (!alunoId) continue

            const turmaMatch = String(n.turma_id || '') === String(selectedTurma)
            const alunoInTurma = alunoIdsInTurma.size === 0 || alunoIdsInTurma.has(alunoId)
            // Accept by turma_id OR (legacy rows) aluno belonging to current turma
            if (!turmaMatch && !alunoInTurma) continue

            if (n.valor === null || n.valor === undefined || n.valor === '') continue
            const valor = Number(n.valor)
            if (Number.isNaN(valor)) continue

            notasMap[alunoId] = valor
            if (n._pending_sync) pendingIds.add(alunoId)
        }
        return { notasMap, pendingIds, scanned: local.length }
    }

    const mirrorNotasLocally = async (
        escolaId: string,
        rows: Array<{
            id?: string
            aluno_id: string
            componente_id: string
            turma_id: string
            trimestre: number
            valor: number
            lancado_por?: string
            data_lancamento?: string
            updated_at?: string
        }>,
    ) => {
        if (!escolaId || !rows.length) return
        await putEntities(
            escolaId,
            'notas',
            rows.map((r) => ({
                id: notaMirrorId(r),
                data: r as unknown as Record<string, unknown>,
                updatedAt: r.updated_at || r.data_lancamento || new Date().toISOString(),
            })),
        )
    }

    const applyNotasMap = (
        notasMap: Record<string, number>,
        source: 'online' | 'local',
    ) => {
        setNotas(notasMap)
        setOriginalNotas(notasMap)
        setNotasSource(source)
        setLocalNotasCount(Object.keys(notasMap).length)
        setErrors({})
    }

    const loadNotas = async () => {
        try {
            setLoading(true)
            setError(null)

            if (!selectedComponente || !selectedTurma) {
                setNotas({})
                setOriginalNotas({})
                setNotasSource(null)
                setLocalNotasCount(0)
                return
            }

            const escolaId =
                escolaProfile?.id || secretarioProfile?.escola_id || professorProfile?.escola_id || ''

            await refreshConnectivity()
            const probe = getConnectivitySnapshot()
            const {
                data: { session },
            } = await supabase.auth.getSession()
            const canOnline =
                Boolean(session) &&
                probe.browserOnline &&
                probe.serverReachable &&
                !isOfflineResume

            // Offline-first: always use local mirror (must have been downloaded / viewed online before)
            if (escolaId && !canOnline) {
                const local = await loadNotasFromLocal(escolaId)
                applyNotasMap(local.notasMap, 'local')
                return
            }

            const notasMap: Record<string, number> = {}

            if (escolaId) {
                try {
                    const { data, error } = await supabase
                        .from('notas')
                        .select(
                            'id, aluno_id, valor, componente_id, turma_id, trimestre, lancado_por, data_lancamento, updated_at',
                        )
                        .eq('componente_id', selectedComponente)
                        .eq('turma_id', selectedTurma)
                        .eq('trimestre', trimestre)
                    if (error) throw error

                    const remoteRows =
                        data
                            ?.filter((nota) => nota.valor !== null && nota.valor !== undefined)
                            .map((nota) => ({
                                id: nota.id,
                                aluno_id: nota.aluno_id,
                                componente_id: nota.componente_id || selectedComponente,
                                turma_id: nota.turma_id || selectedTurma,
                                trimestre: Number(nota.trimestre ?? trimestre),
                                valor: Number(nota.valor),
                                lancado_por: nota.lancado_por,
                                data_lancamento: nota.data_lancamento,
                                updated_at: nota.updated_at,
                            })) || []

                    remoteRows.forEach((nota) => {
                        notasMap[nota.aluno_id] = nota.valor
                    })

                    // Critical: cache what we just read so offline launch is safe
                    await mirrorNotasLocally(escolaId, remoteRows)
                    // Also mirror the full turma catalog (paged) once per session
                    void ensureTurmaNotasMirrored(escolaId, selectedTurma)

                    // Keep unsynced local edits visible over remote snapshot
                    const local = await loadNotasFromLocal(escolaId)
                    for (const alunoId of local.pendingIds) {
                        if (local.notasMap[alunoId] !== undefined) {
                            notasMap[alunoId] = local.notasMap[alunoId]
                        }
                    }
                    applyNotasMap(notasMap, 'online')
                    return
                } catch (err) {
                    console.warn('[grades] online notas failed, using local mirror', err)
                    const local = await loadNotasFromLocal(escolaId)
                    applyNotasMap(local.notasMap, 'local')
                    return
                }
            }

            const { data, error } = await supabase
                .from('notas')
                .select('aluno_id, valor')
                .eq('componente_id', selectedComponente)
                .eq('turma_id', selectedTurma)
                .eq('trimestre', trimestre)
            if (error) throw error
            data?.forEach((nota) => {
                if (nota.valor !== null && nota.valor !== undefined) {
                    notasMap[nota.aluno_id] = nota.valor
                }
            })
            applyNotasMap(notasMap, 'online')
        } catch (err) {
            const escolaId =
                escolaProfile?.id || secretarioProfile?.escola_id || professorProfile?.escola_id || ''
            if (escolaId) {
                try {
                    const local = await loadNotasFromLocal(escolaId)
                    applyNotasMap(local.notasMap, 'local')
                    return
                } catch {
                    // fall through
                }
            }
            const errorMessage = err instanceof Error ? err.message : 'Erro ao carregar notas'
            setError(translateError(errorMessage))
        } finally {
            setLoading(false)
        }
    }

    const getTurmaNivelEnsino = () =>
        turmas.find(t => t.id === selectedTurma)?.nivel_ensino ||
        turmas.find(t => t.id === selectedTurma)?.nome ||
        null

    const getActiveGradeScale = (componente?: ComponenteAvaliacao | null) =>
        getEffectiveGradeScale({
            natureza: escolaNatureza,
            nivelEnsino: getTurmaNivelEnsino(),
            componenteMin: componente?.escala_minima,
            componenteMax: componente?.escala_maxima,
        })

    // Offline without mirrored notes for this component → block edits (avoid overwriting unknown server values)
    const gradesEditBlocked =
        Boolean(selectedComponente) &&
        (isOffline || notasSource === 'local') &&
        localNotasCount === 0 &&
        isOffline

    const handleNotaChange = (alunoId: string, valor: string) => {
        if (gradesEditBlocked) {
            setError(
                'Sem notas locais deste componente. Com Internet, abra o componente (ou descarregue dados offline) antes de lançar — evita alterar valores que ainda não estão neste dispositivo.',
            )
            return
        }
        const numericValue = parseFloat(valor)
        const componente = componentes.find(c => c.id === selectedComponente)

        if (!componente) return

        if (valor === '' || isNaN(numericValue)) {
            const newNotas = { ...notas }
            delete newNotas[alunoId]
            setNotas(newNotas)

            const newErrors = { ...errors }
            delete newErrors[alunoId]
            setErrors(newErrors)
            return
        }

        // Modo teste: bloquear lançamento a novos alunos quando o máximo global já foi atingido
        if (trialNotesQuota?.active && trialGradedAlunoIds) {
            const alreadyGraded =
                trialGradedAlunoIds.has(alunoId) || originalNotas[alunoId] !== undefined
            if (!alreadyGraded && trialGradedAlunoIds.size >= trialNotesQuota.max) {
                const msg =
                    trialNotesQuota.message ||
                    `Limite do modo teste: já lançou notas para ${trialNotesQuota.max} alunos. Não pode lançar a mais alunos em nenhuma turma/classe.`
                useTrialUiStore.getState().openPlansModal(msg)
                setError(msg)
                return
            }
        }

        const policy = validateGradeAgainstPolicy(numericValue, {
            natureza: escolaNatureza,
            nivelEnsino: getTurmaNivelEnsino(),
            componenteMin: componente.escala_minima,
            componenteMax: componente.escala_maxima,
        })

        const validation = policy.valid
            ? { valid: true as const }
            : validateGradeValue(numericValue, policy.min, policy.max, {
                enforcedLabel: policy.message,
            })

        if (!validation.valid) {
            setErrors({ ...errors, [alunoId]: validation.message || policy.message || 'Valor inválido' })
        } else {
            const newErrors = { ...errors }
            delete newErrors[alunoId]
            setErrors(newErrors)
        }

        setNotas({ ...notas, [alunoId]: numericValue })
    }

    // Helper function to notify professor when escola posts grades
    const notifyProfessorGradesPosted = async (
        professorUserId: string,
        disciplinaId: string,
        turmaId: string,
        numNotas: number
    ) => {
        try {
            const disciplina = disciplinas.find(d => d.id === disciplinaId)
            const turma = turmas.find(t => t.id === turmaId)

            if (!disciplina || !turma) return

            await supabase
                .from('notificacoes')
                .insert({
                    destinatario_id: professorUserId,
                    tipo: 'nota_lancada_admin',
                    titulo: 'Notas lançadas pela direcção',
                    mensagem: `A direcção lançou ${numNotas} nota(s) de ${disciplina.nome} para a turma ${turma.nome} (${labelPeriodo(trimestre, escolaCfg)})`,
                    link: 'grades',
                    lida: false
                })

            console.log('✅ Notificação enviada ao professor')
        } catch (error) {
            console.error('❌ Erro ao notificar professor:', error)
            // Não falhar o fluxo por causa de notificação
        }
    }

    const handleSaveNotas = async (silent: boolean = false) => {
        if (Object.keys(errors).length > 0) {
            if (!silent) setError('Corrija os erros antes de salvar')
            return
        }

        try {
            setSaving(true)
            if (!silent) {
                setError(null)
                setSuccess(null)
            }

            if (gradesEditBlocked) {
                throw new Error(
                    'Não é seguro lançar notas offline sem dados locais deste componente. Descarregue os dados offline com Internet e volte a abrir o componente.',
                )
            }

            const { data: { session } } = await supabase.auth.getSession()
            if (!session?.user) throw new Error('Usuário não autenticado')

            const escolaId =
                escolaProfile?.id || secretarioProfile?.escola_id || professorProfile?.escola_id || ''
            if (!escolaId) throw new Error('Instituição não identificada para guardar notas')

            let lancadoPorId: string
            let professorDaDisciplina: { id: string; user_id: string; nome_completo: string } | null = null

            if (isProfessor && professorProfile) {
                // Professor logado: usar seu próprio ID
                lancadoPorId = professorProfile.id
                console.log('📊 Lançamento por professor:', professorProfile.nome_completo)
            } else {
                // Escola logada: buscar professor da disciplina selecionada
                const disciplina = disciplinas.find(d => d.id === selectedDisciplina)
                if (!disciplina) throw new Error('Disciplina não encontrada')

                console.log('📊 Escola lançando notas - buscando professor da disciplina:', disciplina.nome)

                try {
                    const { data: professor, error: profError } = await supabase
                        .from('professores')
                        .select('id, user_id, nome_completo')
                        .eq('id', disciplina.professor_id)
                        .single()

                    if (profError || !professor) throw profError || new Error('not found')
                    lancadoPorId = professor.id
                    professorDaDisciplina = professor
                } catch {
                    const localProf = await listEntities<{
                        id: string
                        user_id: string
                        nome_completo: string
                    }>(escolaId, 'professores')
                    const professor = localProf.find((p) => p.id === disciplina.professor_id)
                    if (!professor) {
                        throw new Error(
                            'Professor da disciplina não encontrado. Verifique se a disciplina tem um professor atribuído.',
                        )
                    }
                    lancadoPorId = professor.id
                    professorDaDisciplina = professor
                }
                console.log('✅ Professor da disciplina encontrado:', professorDaDisciplina.nome_completo)
            }

            const notasToSave = Object.entries(notas).map(([alunoId, valor]) => ({
                aluno_id: alunoId,
                componente_id: selectedComponente,
                turma_id: selectedTurma,
                trimestre,
                valor,
                lancado_por: lancadoPorId,
                data_lancamento: new Date().toISOString()
            }))

            const result = await saveNotasMutation({ escolaId, rows: notasToSave })

            console.log('✅ Grades saved:', result.message)
            setOriginalNotas({ ...notas })
            setHasChanges(false)

            // Notificar professor se escola lançou as notas (apenas online)
            if (!result.offline && !isProfessor && professorDaDisciplina) {
                await notifyProfessorGradesPosted(
                    professorDaDisciplina.user_id,
                    selectedDisciplina,
                    selectedTurma,
                    notasToSave.length
                )
            }

            if (!silent) {
                setSuccess(
                    result.offline
                        ? result.message
                        : `${notasToSave.length} ${notasToSave.length === 1 ? 'nota salva' : 'notas salvas'} com sucesso!`,
                )
                setTimeout(() => setSuccess(null), 4000)
            }
        } catch (err) {
            console.error('❌ SAVE GRADES ERROR:', err)
            if (err instanceof TrialLimitError) {
                if (!silent) setError(err.message)
                return
            }
            const errorMessage = err instanceof Error ? err.message : 'Erro ao salvar notas'
            if (!silent) setError(translateError(errorMessage))
        } finally {
            setSaving(false)
        }
    }

    const handleExportCSV = () => {
        const turma = turmas.find(t => t.id === selectedTurma)
        const componente = componentes.find(c => c.id === selectedComponente)

        if (!turma || !componente) return

        const csv = exportGradesToCSV(alunos, notas, componente.nome, turma.nome)
        const filename = `notas_${turma.codigo_turma}_${componente.codigo_componente}_${new Date().toISOString().split('T')[0]}.csv`
        downloadCSV(csv, filename)
        setSuccess('Notas exportadas com sucesso!')
        setTimeout(() => setSuccess(null), 3000)
    }

    const handleDownloadTemplate = () => {
        const turma = turmas.find(t => t.id === selectedTurma)
        const componente = componentes.find(c => c.id === selectedComponente)

        if (!turma || !componente) return

        const csv = generateCSVTemplate(alunos, componente.nome, turma.nome)
        const filename = `template_${turma.codigo_turma}_${componente.codigo_componente}.csv`
        downloadCSV(csv, filename)
        setSuccess('Template baixado com sucesso!')
        setTimeout(() => setSuccess(null), 3000)
    }

    const handleImport = (data: GradeData[]) => {
        const newNotas = { ...notas }
        data.forEach(item => {
            newNotas[item.alunoId] = item.valor
        })
        setNotas(newNotas)
        setSuccess(`${data.length} ${data.length === 1 ? 'nota importada' : 'notas importadas'} com sucesso!`)
        setTimeout(() => setSuccess(null), 3000)
    }

    const handleClearAll = () => {
        if (confirm('Tem certeza que deseja limpar todas as notas? Esta ação não pode ser desfeita.')) {
            setNotas({})
            setErrors({})
        }
    }

    // Filter and sort students
    const filteredAndSortedAlunos = alunos
        .filter(aluno => {
            // Search filter
            const matchesSearch = searchQuery === '' ||
                aluno.nome_completo.toLowerCase().includes(searchQuery.toLowerCase()) ||
                aluno.numero_processo.toLowerCase().includes(searchQuery.toLowerCase())

            // Status filter
            const hasNota = notas[aluno.id] !== undefined
            const matchesStatus = filterStatus === 'all' ||
                (filterStatus === 'filled' && hasNota) ||
                (filterStatus === 'pending' && !hasNota)

            return matchesSearch && matchesStatus
        })
        .sort((a, b) => {
            if (sortBy === 'nome') {
                return a.nome_completo.localeCompare(b.nome_completo)
            } else if (sortBy === 'numero') {
                return a.numero_processo.localeCompare(b.numero_processo)
            } else if (sortBy === 'nota') {
                const notaA = notas[a.id] ?? -1
                const notaB = notas[b.id] ?? -1
                return notaB - notaA
            }
            return 0
        })

    const selectedTurmaData = turmas.find(t => t.id === selectedTurma)
    const turmaNivelEnsino = getTurmaNivelEnsino()
    const stats = calculateGradeStats(notas, alunos, turmaNivelEnsino)
    const selectedComponenteData = componentes.find(c => c.id === selectedComponente)
    const activeGradeScale = getActiveGradeScale(selectedComponenteData)

    const showMobileSaveBar = Boolean(selectedComponente && alunos.length > 0)
    const filtersReady = Boolean(selectedTurma && selectedDisciplina && selectedComponente)
    const showFilterForm = !filtersReady || filtersExpanded
    const selectedDisciplinaData = disciplinas.find((d) => d.id === selectedDisciplina)
    const selectClass =
        'form-input !min-h-[40px] md:!min-h-touch !py-1.5 !px-2.5 text-sm !rounded-[4px]'
    const labelClass = 'block text-[10px] md:text-sm font-medium text-slate-500 md:text-slate-600 mb-0.5 md:mb-2 uppercase tracking-wide md:normal-case md:tracking-normal'
    const listFilterInputClass =
        'grades-list-filter w-full pl-8 pr-2 text-sm border border-slate-300 bg-white focus:ring-2 focus:ring-primary-500 focus:border-primary-500'
    const listFilterSelectClass =
        'grades-list-filter grades-list-filter-select border border-slate-300 bg-white focus:ring-2 focus:ring-primary-500 focus:border-primary-500'

    return (
        <div className={`space-y-2.5 md:space-y-6 ${showMobileSaveBar ? 'pb-24 md:pb-0' : ''}`}>
            {/* Mobile sticky header */}
            <div className="md:hidden sticky top-0 z-20 -mx-4 px-4 py-2 mb-0.5 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
                <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                        <h2 className="text-[15px] font-bold text-slate-900 leading-tight truncate">
                            Lançamento de Notas
                        </h2>
                        <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                            {selectedComponenteData
                                ? `${selectedTurmaData?.nome || 'Turma'} · ${selectedComponenteData.codigo_componente || selectedComponenteData.nome}`
                                : 'Selecione turma e componente'}
                        </p>
                    </div>
                    {hasChanges && (
                        <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide text-amber-700 bg-amber-50 border border-amber-200 px-2 py-1 rounded-full">
                            Não salvo
                        </span>
                    )}
                </div>
            </div>

            {/* Desktop header */}
            <div className="hidden md:block">
                <h2 className="text-xl md:text-2xl font-bold text-slate-900">Lançamento de Notas</h2>
                <p className="text-sm md:text-base text-slate-600 mt-1">Registre as notas dos alunos por componente</p>
            </div>

            {/* Messages */}
            {trialNotesQuota?.active && trialNotesQuota.remaining <= 0 && (
                <div className="alert bg-amber-50 border-amber-200 text-amber-900 animate-slide-down !py-2 md:!py-3">
                    <span className="text-xs md:text-sm">
                        Limite do modo teste: já lançou notas para {trialNotesQuota.max} alunos no total da escola.
                        Pode actualizar esses alunos, mas não lançar a novos em nenhuma turma/classe.
                    </span>
                </div>
            )}
            {trialNotesQuota?.active && trialNotesQuota.remaining > 0 && (
                <div className="alert bg-sky-50 border-sky-200 text-sky-900 animate-slide-down !py-2 md:!py-3">
                    <span className="text-xs md:text-sm">{trialNotesQuota.message}</span>
                </div>
            )}
            {error && (
                <div className="alert alert-error animate-slide-down !py-2 md:!py-3">
                    <span className="text-xs md:text-sm">{error}</span>
                    <button onClick={() => setError(null)} className="ml-auto min-w-touch min-h-touch flex items-center justify-center" aria-label="Fechar erro">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>
            )}
            {success && (
                <div className="alert alert-success animate-slide-down !py-2 md:!py-3">
                    <Icons.Check />
                    <span className="ml-2 text-xs md:text-sm">{success}</span>
                </div>
            )}
            {hasChanges && (
                <div className="hidden md:flex alert bg-amber-50 border-amber-200 text-amber-800 animate-slide-down">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span className="ml-2 text-sm">Você tem alterações não salvas. Salvamento automático em 30s...</span>
                </div>
            )}

            {/* Filters — mobile collapses to a summary chip once ready */}
            <Card className="overflow-visible shadow-sm">
                <CardBody className="!p-2 md:!p-4">
                    {filtersReady && (
                        <button
                            type="button"
                            onClick={() => setFiltersExpanded((v) => !v)}
                            className="md:hidden w-full flex items-center gap-2 rounded-xl bg-slate-50 border border-slate-200/80 px-2.5 py-2 text-left touch-feedback"
                            aria-expanded={filtersExpanded}
                        >
                            <div className="flex-1 min-w-0">
                                <p className="text-sm font-semibold text-slate-900 truncate leading-tight">
                                    {selectedTurmaData?.nome}
                                    <span className="text-slate-300 font-normal"> · </span>
                                    {selectedDisciplinaData?.nome}
                                </p>
                                <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                    {selectedComponenteData?.codigo_componente || selectedComponenteData?.nome}
                                    <span className="text-slate-300"> · </span>
                                    {labelPeriodo(trimestre, escolaCfg)}
                                </p>
                            </div>
                            <span className="shrink-0 text-[11px] font-semibold text-primary-600 px-2 py-1 rounded-lg bg-primary-50">
                                {filtersExpanded ? 'Fechar' : 'Alterar'}
                            </span>
                        </button>
                    )}

                    <div className={`${filtersReady ? (showFilterForm ? 'mt-2 md:mt-0' : 'hidden') : ''} ${filtersReady ? 'md:block' : ''}`}>
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-1.5 md:gap-4">
                            <div className="min-w-0">
                                <label className={labelClass}>Turma</label>
                                <select
                                    value={selectedTurma}
                                    onChange={(e) => {
                                        setSelectedTurma(e.target.value)
                                        setFiltersExpanded(true)
                                    }}
                                    className={selectClass}
                                >
                                    <option value="">Selecionar</option>
                                    {turmas.map((turma) => (
                                        <option key={turma.id} value={turma.id}>
                                            {turma.nome}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="min-w-0">
                                <label className={labelClass}>{ucLabel}</label>
                                <select
                                    value={selectedDisciplina}
                                    onChange={(e) => {
                                        setSelectedDisciplina(e.target.value)
                                        setFiltersExpanded(true)
                                    }}
                                    className={selectClass}
                                    disabled={!selectedTurma}
                                >
                                    <option value="">Selecionar</option>
                                    {disciplinas.map((disciplina) => {
                                        const professorName = (disciplina as any).professores?.nome_completo
                                        return (
                                            <option key={disciplina.id} value={disciplina.id}>
                                                {disciplina.nome}{professorName ? ` (Prof. ${professorName})` : ''}
                                            </option>
                                        )
                                    })}
                                </select>
                            </div>

                            <div className="min-w-0">
                                <label className={labelClass}>Componente</label>
                                <select
                                    value={selectedComponente}
                                    onChange={(e) => {
                                        setSelectedComponente(e.target.value)
                                        if (e.target.value) setFiltersExpanded(false)
                                    }}
                                    className={selectClass}
                                    disabled={!selectedDisciplina}
                                >
                                    <option value="">Selecionar</option>
                                    {componentes.map((comp) => (
                                        <option key={comp.id} value={comp.id}>
                                            {comp.nome} ({comp.peso_percentual}%)
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="min-w-0">
                                <label className={labelClass}>{periodoLectivoLabel}</label>
                                <select
                                    value={trimestre}
                                    onChange={(e) => setTrimestre(parseInt(e.target.value))}
                                    className={selectClass}
                                >
                                    <option value={1}>{labelPeriodo(1, escolaCfg)}</option>
                                    <option value={2}>{labelPeriodo(2, escolaCfg)}</option>
                                    <option value={3}>{labelPeriodo(3, escolaCfg)}</option>
                                </select>
                            </div>
                        </div>
                    </div>

                    {selectedTurma && disciplinas.length === 0 && (
                        <div className="mt-2 p-2 md:p-3 bg-amber-50 border border-amber-200 rounded-xl">
                            <p className="text-xs md:text-sm font-medium text-amber-800">
                                Nenhuma {ucLabel.toLowerCase()} cadastrada nesta turma.
                            </p>
                        </div>
                    )}
                    {selectedDisciplina && componentes.length === 0 && (
                        <div className="mt-2 p-2 md:p-3 bg-amber-50 border border-amber-200 rounded-xl">
                            <p className="text-xs md:text-sm font-medium text-amber-800">
                                Nenhum componente de avaliação cadastrado.
                            </p>
                        </div>
                    )}
                </CardBody>
            </Card>

            {selectedComponente && (
                <div className="space-y-1.5 md:space-y-2">
                    <OfflineDataNotice
                        source={notasSource === 'local' ? 'local' : isOffline ? 'local' : notasSource}
                        entityLabel="notas"
                        emptyLocal={Boolean(isOffline && localNotasCount === 0)}
                    />
                    {isOffline && localNotasCount > 0 && (
                        <div
                            role="status"
                            className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 md:px-4 md:py-3 text-xs md:text-sm text-emerald-950"
                        >
                            <p className="font-semibold">Notas locais carregadas</p>
                            <p className="mt-0.5 text-emerald-900/90 hidden md:block">
                                {localNotasCount} nota(s) deste componente estão neste dispositivo. Confirme os valores antes de alterar.
                            </p>
                        </div>
                    )}
                    {gradesEditBlocked && (
                        <div
                            role="alert"
                            className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 md:px-4 md:py-3 text-xs md:text-sm text-red-950"
                        >
                            <p className="font-semibold">Lançamento bloqueado offline</p>
                            <p className="mt-0.5 text-red-900/90">
                                <span className="md:hidden">Descarregue dados offline antes de editar.</span>
                                <span className="hidden md:inline">
                                    Não há notas deste componente guardadas no dispositivo. Editar agora poderia
                                    criar confusão ou sobrescrever notas já lançadas no servidor. Com Internet:
                                    abra este componente (para espelhar) ou use <strong>Descarregar dados offline</strong>,
                                    e só depois lance offline.
                                </span>
                            </p>
                        </div>
                    )}
                </div>
            )}

            {/* Statistics */}
            {selectedComponente && alunos.length > 0 && (
                <GradeStatsCard stats={stats} loading={loading} nivelEnsino={turmaNivelEnsino} />
            )}

            {/* Grades Table */}
            {selectedComponente && (
                <Card className="overflow-hidden">
                    <CardHeader className="!px-3 !py-2.5 md:!px-5 md:!py-3">
                        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 md:gap-3">
                            <div className="hidden md:block">
                                <h3 className="text-base md:text-lg font-semibold text-slate-900">
                                    {selectedTurmaData?.nome} - {selectedComponenteData?.nome}
                                </h3>
                                {selectedComponenteData && (
                                    <p className="text-sm text-slate-600 mt-1">
                                        Escala: {activeGradeScale.min} - {activeGradeScale.max}
                                        {activeGradeScale.enforced ? ' (oficial RAA)' : ''} •
                                        Peso: {selectedComponenteData.peso_percentual}%
                                    </p>
                                )}
                            </div>

                            {/* Mobile scale hint */}
                            {selectedComponenteData && (
                                <p className="md:hidden text-[11px] text-slate-500">
                                    Escala {activeGradeScale.min}–{activeGradeScale.max}
                                    {activeGradeScale.enforced ? ' · RAA' : ''} · Peso {selectedComponenteData.peso_percentual}%
                                </p>
                            )}

                            {/* Search and Filters */}
                            <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_5.25rem] md:flex md:flex-row gap-1 md:gap-2 w-full md:w-auto">
                                <div className="relative min-w-0 md:flex-1 md:min-w-[200px]">
                                    <svg className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 md:w-4 md:h-4 text-slate-400 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                                    </svg>
                                    <input
                                        type="text"
                                        placeholder={`Buscar...`}
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        className={`${listFilterInputClass} md:!min-h-touch`}
                                        aria-label={`Buscar ${estudanteLabel.toLowerCase()}`}
                                    />
                                </div>

                                <select
                                    value={sortBy}
                                    onChange={(e) => setSortBy(e.target.value as any)}
                                    className={`${listFilterSelectClass} w-full md:w-auto md:!min-h-touch`}
                                    aria-label="Ordenar"
                                >
                                    <option value="numero">Nº</option>
                                    <option value="nome">Nome</option>
                                    <option value="nota">Nota</option>
                                </select>

                                <select
                                    value={filterStatus}
                                    onChange={(e) => setFilterStatus(e.target.value as any)}
                                    className={`${listFilterSelectClass} w-full md:w-auto md:!min-h-touch`}
                                    aria-label="Filtrar estado"
                                >
                                    <option value="all">Todos</option>
                                    <option value="filled">OK</option>
                                    <option value="pending">Pend.</option>
                                </select>
                            </div>
                        </div>
                    </CardHeader>
                    <CardBody className="!p-0">
                        {loading ? (
                            <div className="p-3 md:p-4 space-y-2 md:space-y-3">
                                {[1, 2, 3, 4, 5].map((i) => (
                                    <div key={i} className="flex items-center gap-2.5 md:gap-4 p-2 md:p-3 bg-slate-50 rounded-xl animate-fade-in">
                                        <div className="skeleton w-7 h-7 md:w-10 md:h-10 rounded-lg md:rounded-xl"></div>
                                        <div className="flex-1">
                                            <div className="skeleton h-3.5 md:h-4 w-36 md:w-40 mb-1.5 rounded"></div>
                                            <div className="skeleton h-2.5 md:h-3 w-20 md:w-24 rounded"></div>
                                        </div>
                                        <div className="skeleton w-14 h-10 md:w-24 md:h-12 rounded-lg md:rounded-xl"></div>
                                    </div>
                                ))}
                            </div>
                        ) : alunos.length === 0 ? (
                            <div className="text-center py-10 md:py-16">
                                <div className="w-12 h-12 md:w-16 md:h-16 bg-gradient-to-br from-slate-100 to-slate-200 rounded-2xl flex items-center justify-center mx-auto mb-3 md:mb-4">
                                    <svg className="w-6 h-6 md:w-8 md:h-8 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
                                    </svg>
                                </div>
                                <p className="text-slate-600 font-medium text-sm md:text-base">Nenhum aluno encontrado nesta turma</p>
                            </div>
                        ) : filteredAndSortedAlunos.length === 0 ? (
                            <div className="text-center py-10 md:py-16">
                                <div className="w-12 h-12 md:w-16 md:h-16 bg-gradient-to-br from-amber-100 to-orange-100 rounded-2xl flex items-center justify-center mx-auto mb-3 md:mb-4">
                                    <svg className="w-6 h-6 md:w-8 md:h-8 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                                    </svg>
                                </div>
                                <p className="text-slate-600 font-medium text-sm md:text-base">Nenhum aluno corresponde aos filtros</p>
                            </div>
                        ) : (
                            <>
                                {/* Mobile compact list */}
                                <div className="md:hidden">
                                    <div className="flex items-center gap-2 px-2.5 py-1.5 border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                                        <span className="w-6 text-center">Nº</span>
                                        <span className="flex-1">{estudanteLabel}</span>
                                        <span className="w-[4.75rem] text-center truncate" title={selectedComponenteData?.nome}>
                                            {selectedComponenteData?.codigo_componente || selectedComponenteData?.nome || 'Nota'}
                                        </span>
                                    </div>
                                    <div className="divide-y divide-slate-100">
                                    {filteredAndSortedAlunos.map((aluno, index) => {
                                        const hasError = errors[aluno.id]
                                        const nota = notas[aluno.id]
                                        const hasNota = nota !== undefined
                                        const campoNota = selectedComponenteData?.codigo_componente || selectedComponenteData?.nome || 'Nota'

                                        return (
                                            <div
                                                key={aluno.id}
                                                className={`flex items-center gap-2 px-2.5 py-1.5 min-h-[48px] ${hasNota ? getGradeBgColor(nota, turmaNivelEnsino) : 'bg-white'}`}
                                            >
                                                <div
                                                    className={`flex-shrink-0 w-6 h-6 rounded flex items-center justify-center text-[10px] font-bold ${
                                                        hasNota
                                                            ? 'bg-emerald-100 text-emerald-700'
                                                            : 'bg-slate-100 text-slate-500'
                                                    }`}
                                                    aria-hidden
                                                >
                                                    {index + 1}
                                                </div>

                                                <div className="flex-1 min-w-0">
                                                    <p className="font-semibold text-slate-900 text-[13px] leading-tight truncate">
                                                        {aluno.nome_completo}
                                                    </p>
                                                    <p className="text-[10px] text-slate-500 mt-0.5 truncate">
                                                        {aluno.numero_processo}
                                                        <span className="mx-1 text-slate-300">·</span>
                                                        <span className={hasNota ? 'text-emerald-600 font-medium' : 'text-slate-400'}>
                                                            {hasNota ? 'OK' : 'Pend.'}
                                                        </span>
                                                    </p>
                                                    {hasError && (
                                                        <span className="text-[10px] text-red-600 block mt-0.5">{hasError}</span>
                                                    )}
                                                </div>

                                                <div className="flex-shrink-0 w-[4.75rem]">
                                                    <input
                                                        id={`nota-mobile-${aluno.id}`}
                                                        type="number"
                                                        inputMode="decimal"
                                                        step="0.5"
                                                        min={activeGradeScale.min}
                                                        max={activeGradeScale.max}
                                                        value={nota ?? ''}
                                                        disabled={gradesEditBlocked}
                                                        readOnly={gradesEditBlocked}
                                                        title={
                                                            gradesEditBlocked
                                                                ? 'Descarregue notas offline antes de editar'
                                                                : selectedComponenteData?.nome || campoNota
                                                        }
                                                        onChange={(e) => handleNotaChange(aluno.id, e.target.value)}
                                                        className={`grade-input-mobile border touch-feedback focus:ring-2 focus:ring-primary-500 focus:border-primary-500
                                                            ${gradesEditBlocked ? 'opacity-60 cursor-not-allowed bg-slate-100' : 'bg-white'}
                                                            ${hasError
                                                                ? 'border-red-500 bg-red-50 text-red-700'
                                                                : hasNota
                                                                    ? `border-slate-300 ${getGradeColor(nota, turmaNivelEnsino)}`
                                                                    : 'border-slate-300 text-slate-700'
                                                            }`}
                                                        placeholder="0.0"
                                                        aria-label={`${campoNota} — ${aluno.nome_completo}`}
                                                        aria-invalid={Boolean(hasError)}
                                                    />
                                                </div>
                                            </div>
                                        )
                                    })}
                                    </div>
                                </div>

                                {/* Desktop Table Layout */}
                                <div className="hidden md:block overflow-x-auto">
                                    <table className="table-excel">
                                        <thead>
                                            <tr>
                                                <th className="sticky left-0 bg-slate-50 z-10 w-16 text-center">Nº</th>
                                                <th className="sticky left-16 bg-slate-50 z-10 min-w-[200px] text-left">{estudanteLabel}</th>
                                                <th className="min-w-[120px] text-left">Nº Processo</th>
                                                <th className="text-center min-w-[120px]">{selectedComponenteData?.codigo_componente || 'Nota'}</th>
                                                <th className="text-center min-w-[100px]">Status</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {filteredAndSortedAlunos.map((aluno, index) => {
                                                const hasError = errors[aluno.id]
                                                const nota = notas[aluno.id]
                                                const hasNota = nota !== undefined

                                                return (
                                                    <tr key={aluno.id} className={hasNota ? getGradeBgColor(nota, turmaNivelEnsino) : ''}>
                                                        <td className="sticky left-0 bg-inherit font-medium text-center">{index + 1}</td>
                                                        <td className="sticky left-16 bg-inherit text-left">{aluno.nome_completo}</td>
                                                        <td className="text-slate-600 text-left">{aluno.numero_processo}</td>
                                                        <td className="text-center">
                                                            <div className="flex flex-col items-center gap-1">
                                                                <input
                                                                    type="number"
                                                                    step="0.5"
                                                                    min={activeGradeScale.min}
                                                                    max={activeGradeScale.max}
                                                                    value={nota ?? ''}
                                                                    disabled={gradesEditBlocked}
                                                                    readOnly={gradesEditBlocked}
                                                                    title={
                                                                        gradesEditBlocked
                                                                            ? 'Descarregue notas offline antes de editar'
                                                                            : undefined
                                                                    }
                                                                    onChange={(e) => handleNotaChange(aluno.id, e.target.value)}
                                                                    className={`table-excel-input ${gradesEditBlocked ? 'opacity-60 cursor-not-allowed bg-slate-100' : ''} ${hasError ? 'border-red-500 bg-red-50' : ''
                                                                        } ${hasNota ? getGradeColor(nota, turmaNivelEnsino) : ''}`}
                                                                    placeholder="0.0"
                                                                />
                                                                {hasError && (
                                                                    <span className="text-xs text-red-600">{hasError}</span>
                                                                )}
                                                            </div>
                                                        </td>
                                                        <td className="text-center">
                                                            {hasNota ? (
                                                                <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-green-100 text-green-800">
                                                                    ✓ Lançada
                                                                </span>
                                                            ) : (
                                                                <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-600">
                                                                    Pendente
                                                                </span>
                                                            )}
                                                        </td>
                                                    </tr>
                                                )
                                            })}
                                        </tbody>
                                    </table>
                                </div>

                                <div className="px-3 py-2 md:px-4 md:py-3 border-t border-slate-200 bg-slate-50 text-[11px] md:text-sm text-slate-600">
                                    {filteredAndSortedAlunos.length} de {alunos.length} {estudantesLabel.toLowerCase()}
                                </div>
                            </>
                        )}
                    </CardBody>
                </Card>
            )}

            {/* Desktop actions */}
            {selectedComponente && alunos.length > 0 && (
                <Card className="hidden md:block">
                    <CardBody className="p-3 md:p-4">
                        <div className="flex flex-col sm:flex-row gap-3">
                            <Button
                                variant="primary"
                                onClick={() => handleSaveNotas(false)}
                                loading={saving}
                                disabled={
                                    gradesEditBlocked ||
                                    Object.keys(errors).length > 0 ||
                                    !hasChanges
                                }
                                className="flex-1 sm:flex-none"
                            >
                                {saving ? 'Salvando...' : 'Salvar Notas'}
                            </Button>

                            {!isProfessor && (
                                <>
                                    <Button
                                        variant="secondary"
                                        onClick={handleExportCSV}
                                        disabled={Object.keys(notas).length === 0}
                                        className="flex-1 sm:flex-none"
                                    >
                                        <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                        </svg>
                                        Exportar CSV
                                    </Button>

                                    <Button
                                        variant="secondary"
                                        onClick={handleDownloadTemplate}
                                        className="flex-1 sm:flex-none"
                                    >
                                        <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                        </svg>
                                        Template
                                    </Button>

                                    <Button
                                        variant="secondary"
                                        onClick={() => setShowImportModal(true)}
                                        className="flex-1 sm:flex-none"
                                    >
                                        <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                                        </svg>
                                        Importar CSV
                                    </Button>
                                </>
                            )}

                            <Button
                                variant="ghost"
                                onClick={handleClearAll}
                                disabled={Object.keys(notas).length === 0}
                                className="flex-1 sm:flex-none ml-auto"
                            >
                                Limpar Tudo
                            </Button>
                        </div>
                    </CardBody>
                </Card>
            )}

            {/* Mobile fixed action bar (above bottom nav) */}
            {showMobileSaveBar && (
                <div
                    className="md:hidden fixed left-3 right-3 z-30 flex items-center gap-1.5 p-1.5 rounded-2xl bg-white/95 backdrop-blur-xl border border-slate-200/80 shadow-lg shadow-black/10"
                    style={{
                        bottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px) + var(--bottom-nav-height))',
                    }}
                >
                    <Button
                        variant="primary"
                        size="sm"
                        onClick={() => handleSaveNotas(false)}
                        loading={saving}
                        disabled={
                            gradesEditBlocked ||
                            Object.keys(errors).length > 0 ||
                            !hasChanges
                        }
                        className="flex-1 !min-h-[40px] !rounded-xl text-sm font-semibold"
                    >
                        {saving ? 'A guardar…' : 'Guardar'}
                    </Button>

                    <button
                        type="button"
                        onClick={handleClearAll}
                        disabled={Object.keys(notas).length === 0}
                        className="w-10 h-10 flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 disabled:opacity-40 touch-feedback"
                        aria-label="Limpar tudo"
                        title="Limpar tudo"
                    >
                        <svg className="w-4.5 h-4.5 w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                    </button>

                    {!isProfessor && (
                        <button
                            type="button"
                            onClick={() => setShowActionsSheet(true)}
                            className="w-10 h-10 flex items-center justify-center rounded-xl text-slate-600 bg-slate-100 hover:bg-slate-200 touch-feedback"
                            aria-label="Mais acções"
                            title="Mais acções"
                        >
                            <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z" />
                            </svg>
                        </button>
                    )}
                </div>
            )}

            <BottomSheet
                isOpen={showActionsSheet}
                onClose={() => setShowActionsSheet(false)}
                title="Acções"
                actions={[
                    {
                        label: 'Exportar CSV',
                        description: 'Descarregar notas lançadas',
                        onClick: () => {
                            setShowActionsSheet(false)
                            handleExportCSV()
                        },
                        icon: (
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                            </svg>
                        ),
                    },
                    {
                        label: 'Template CSV',
                        description: 'Modelo para preenchimento',
                        onClick: () => {
                            setShowActionsSheet(false)
                            handleDownloadTemplate()
                        },
                        icon: (
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                            </svg>
                        ),
                    },
                    {
                        label: 'Importar CSV',
                        description: 'Carregar notas a partir de ficheiro',
                        onClick: () => {
                            setShowActionsSheet(false)
                            setShowImportModal(true)
                        },
                        icon: (
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                            </svg>
                        ),
                    },
                ]}
            />

            {/* Import Modal */}
            {showImportModal && selectedComponenteData && (
                <GradeImportModal
                    alunos={alunos}
                    minScale={activeGradeScale.min}
                    maxScale={activeGradeScale.max}
                    componenteNome={selectedComponenteData.nome}
                    onImport={handleImport}
                    onClose={() => setShowImportModal(false)}
                />
            )}
        </div>
    )
}
