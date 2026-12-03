/*
component-meta:
  name: GradesPage
  description: Enhanced grade entry page with filters, search, validation, statistics, and import/export
  tokens: [--color-primary, --fs-md, min-h-touch]
  responsive: true
  tested-on: [360x800, 768x1024, 1440x900]
*/

import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabaseClient'
import { Card, CardBody, CardHeader } from './ui/Card'
import { Button } from './ui/Button'
import { Icons } from './ui/Icons'
import { Input } from './ui/Input'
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

interface GradesPageProps {
    searchQuery?: string
}

export const GradesPage: React.FC<GradesPageProps> = ({ searchQuery: topbarSearchQuery = '' }) => {
    const { isProfessor, professorProfile, escolaProfile, secretarioProfile } = useAuth()
    const offlineCtx = useOfflineOptional()
    const isOffline = Boolean(offlineCtx?.isOffline)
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
    const [hasChanges, setHasChanges] = useState(false)

    // Auto-save timer
    const [autoSaveTimer, setAutoSaveTimer] = useState<NodeJS.Timeout | null>(null)

    useEffect(() => {
        loadTurmas()
        loadEscolaNatureza()
    }, [])

    useEffect(() => {
        setEscolaNatureza(getEscolaNaturezaFromConfig(escolaProfile?.configuracoes as Record<string, unknown>))
    }, [escolaProfile?.configuracoes])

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

    const loadTurmas = async () => {
        try {
            // Check if user is authenticated
            const { data: { session } } = await supabase.auth.getSession()
            if (!session) {
                console.warn('No active session when loading turmas')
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

                let turmasData: any[] = []

                if (!turmaProfsError && turmaProfsData && turmaProfsData.length > 0) {
                    // NEW MODEL: Extract unique turmas from turma_professores
                    console.log('✅ GradesPage: Using NEW model (turma_professores)')
                    const turmasMap = new Map()
                    turmaProfsData.forEach(tp => {
                        const turma = tp.turmas as any
                        if (!turmasMap.has(turma.id)) {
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
                    const turmasMap = new Map()
                    data?.forEach(disc => {
                        const turma = disc.turmas as any
                        if (!turmasMap.has(turma.id)) {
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
                const escolaId = escolaProfile?.id || secretarioProfile?.escola_id || ''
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
            // Offline fallback for professor: turmas linked in local turma_professores mirror
            if (isProfessor && professorProfile?.escola_id) {
                try {
                    const localTp = await listEntities<{ turma_id: string; professor_id: string }>(
                        professorProfile.escola_id,
                        'turma_professores',
                    )
                    const localTurmas = await listEntities<Turma>(professorProfile.escola_id, 'turmas')
                    const allowed = new Set(
                        localTp
                            .filter((tp) => tp.professor_id === professorProfile.id)
                            .map((tp) => tp.turma_id),
                    )
                    const offlineTurmas = localTurmas.filter((t) => allowed.has(t.id))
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

    const loadDisciplinas = async () => {
        try {
            // Check if user is authenticated
            const { data: { session } } = await supabase.auth.getSession()
            if (!session) {
                console.warn('No active session when loading disciplinas')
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

                let disciplinasData: any[] = []

                if (!turmaProfsError && turmaProfsData && turmaProfsData.length > 0) {
                    // NEW MODEL: Extract disciplinas from turma_professores
                    console.log('✅ GradesPage: Using NEW model (turma_professores)')
                    disciplinasData = turmaProfsData.map(tp => tp.disciplinas)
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
                    disciplinasData = data || []

                    console.log('📊 GradesPage: Old model disciplinas query result:', {
                        count: disciplinasData.length
                    })
                }

                setDisciplinas(disciplinasData)
                console.log('✅ GradesPage: Loaded', disciplinasData.length, 'disciplinas')
            } else {
                // For escola: load all disciplinas for the turma (mirror-aware)
                const escolaId = escolaProfile?.id || secretarioProfile?.escola_id || ''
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
            const escolaId =
                escolaProfile?.id || secretarioProfile?.escola_id || professorProfile?.escola_id || ''
            if (escolaId && selectedTurma) {
                try {
                    const local = await listEntities<Disciplina>(escolaId, 'disciplinas')
                    const filtered = local.filter((d) => d.turma_id === selectedTurma)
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

    const loadComponentes = async () => {
        try {
            const escolaId =
                escolaProfile?.id || secretarioProfile?.escola_id || professorProfile?.escola_id || ''
            if (!escolaId || !selectedDisciplina) return

            console.log('📊 Carregando componentes:', {
                disciplina_id: selectedDisciplina,
                trimestre: trimestre,
            })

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

            const forDisciplina = data.filter(
                (c) => String((c as { disciplina_id?: string }).disciplina_id || '') === String(selectedDisciplina),
            )
            const withTrimestre = forDisciplina.filter((c) => {
                const t = (c as { trimestre?: number | null }).trimestre
                return t == null || Number(t) === Number(trimestre)
            })
            const entryComponents = (withTrimestre.length ? withTrimestre : forDisciplina).filter(
                isManualGradeEntryComponent,
            )
            setComponentes(entryComponents)
            setSelectedComponente('')
        } catch (err) {
            const errorMessage = err instanceof Error ? err.message : 'Erro ao carregar componentes'
            console.error('❌ Erro ao carregar componentes:', err)
            setError(translateError(errorMessage))
        }
    }

    const loadAlunos = async () => {
        try {
            setLoading(true)
            const escolaId =
                escolaProfile?.id || secretarioProfile?.escola_id || professorProfile?.escola_id || ''
            if (!escolaId || !selectedTurma) return

            const { data } = await readThroughList<{
                id: string
                turma_id: string
                nome_completo: string
                numero_processo: string
                ativo?: boolean
                created_at?: string
                updated_at?: string
            }>({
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

            setAlunos(
                data.filter(
                    (a) =>
                        a.turma_id === selectedTurma &&
                        (a.ativo === undefined || a.ativo === true),
                ) as unknown as Aluno[],
            )
        } catch (err) {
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
            const canOnline = probe.browserOnline && probe.serverReachable

            // Offline-first: always use local mirror (must have been downloaded / viewed online before)
            if (escolaId && !canOnline) {
                const local = await loadNotasFromLocal(escolaId)
                applyNotasMap(local.notasMap, 'local')
                return
            }

            const notasMap: Record<string, number> = {}

            if (escolaId) {
                try {
                    const { data: { session } } = await supabase.auth.getSession()
                    if (!session) {
                        const local = await loadNotasFromLocal(escolaId)
                        applyNotasMap(local.notasMap, 'local')
                        return
                    }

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
            const errorMessage = err instanceof Error ? err.message : 'Erro ao salvar notas'
            console.error('❌ SAVE GRADES ERROR:', err)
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

    return (
        <div className="space-y-4 md:space-y-6">
            {/* Header */}
            <div>
                <h2 className="text-xl md:text-2xl font-bold text-slate-900">Lançamento de Notas</h2>
                <p className="text-sm md:text-base text-slate-600 mt-1">Registre as notas dos alunos por componente</p>
            </div>

            {/* Messages */}
            {error && (
                <div className="alert alert-error animate-slide-down">
                    <span className="text-sm">{error}</span>
                    <button onClick={() => setError(null)} className="ml-auto">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>
            )}
            {success && (
                <div className="alert alert-success animate-slide-down">
                    <Icons.Check />
                    <span className="ml-2 text-sm">{success}</span>
                </div>
            )}
            {hasChanges && (
                <div className="alert bg-amber-50 border-amber-200 text-amber-800 animate-slide-down">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span className="ml-2 text-sm">Você tem alterações não salvas. Salvamento automático em 30s...</span>
                </div>
            )}

            {/* Filters */}
            <Card>
                <CardBody className="p-3 md:p-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
                        <div>
                            <label className="form-label">Turma</label>
                            <select
                                value={selectedTurma}
                                onChange={(e) => setSelectedTurma(e.target.value)}
                                className="form-input min-h-touch"
                            >
                                <option value="">Selecione uma turma</option>
                                {turmas.map((turma) => (
                                    <option key={turma.id} value={turma.id}>
                                        {turma.nome}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label className="form-label">{ucLabel}</label>
                            <select
                                value={selectedDisciplina}
                                onChange={(e) => setSelectedDisciplina(e.target.value)}
                                className="form-input min-h-touch"
                                disabled={!selectedTurma}
                            >
                                <option value="">Selecione uma disciplina</option>
                                {disciplinas.map((disciplina) => {
                                    const professorName = (disciplina as any).professores?.nome_completo
                                    return (
                                        <option key={disciplina.id} value={disciplina.id}>
                                            {disciplina.nome}{professorName ? ` (Prof. ${professorName})` : ''}
                                        </option>
                                    )
                                })}
                            </select>
                            {selectedTurma && disciplinas.length === 0 && (
                                <div className="mt-2 p-3 bg-amber-50 border border-amber-200 rounded-lg">
                                    <div className="flex gap-2">
                                        <svg className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                        </svg>
                                        <div className="text-sm text-amber-800">
                                            <p className="font-medium mb-1">Nenhuma {ucLabel.toLowerCase()} cadastrada</p>
                                            <p>Para lançar notas, primeiro cadastre disciplinas na página de detalhes da turma.</p>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>

                        <div>
                            <label className="form-label">Componente</label>
                            <select
                                value={selectedComponente}
                                onChange={(e) => setSelectedComponente(e.target.value)}
                                className="form-input min-h-touch"
                                disabled={!selectedDisciplina}
                            >
                                <option value="">Selecione um componente</option>
                                {componentes.map((comp) => (
                                    <option key={comp.id} value={comp.id}>
                                        {comp.nome} ({comp.peso_percentual}%)
                                    </option>
                                ))}
                            </select>
                            {selectedDisciplina && componentes.length === 0 && (
                                <div className="mt-2 p-3 bg-amber-50 border border-amber-200 rounded-lg">
                                    <div className="flex gap-2">
                                        <svg className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                        </svg>
                                        <div className="text-sm text-amber-800">
                                            <p className="font-medium mb-1">Nenhum componente de avaliação cadastrado</p>
                                            <p>Para lançar notas, primeiro configure os componentes de avaliação (ex: MAC, CPP, PPT) na página de gestão de disciplinas.</p>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>

                        <div>
                            <label className="form-label">{periodoLectivoLabel}</label>
                            <select
                                value={trimestre}
                                onChange={(e) => setTrimestre(parseInt(e.target.value))}
                                className="form-input min-h-touch"
                            >
                                <option value={1}>{labelPeriodo(1, escolaCfg)}</option>
                                <option value={2}>{labelPeriodo(2, escolaCfg)}</option>
                                <option value={3}>{labelPeriodo(3, escolaCfg)}</option>
                            </select>
                        </div>
                    </div>
                </CardBody>
            </Card>

            {selectedComponente && (
                <div className="space-y-2">
                    <OfflineDataNotice
                        source={notasSource === 'local' ? 'local' : isOffline ? 'local' : notasSource}
                        entityLabel="notas"
                        emptyLocal={Boolean(isOffline && localNotasCount === 0)}
                    />
                    {isOffline && localNotasCount > 0 && (
                        <div
                            role="status"
                            className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950"
                        >
                            <p className="font-semibold">Notas locais carregadas com segurança</p>
                            <p className="mt-1 text-emerald-900/90">
                                {localNotasCount} nota(s) deste componente estão neste dispositivo (última
                                descarga ou consulta online). Confirme os valores antes de alterar.
                            </p>
                        </div>
                    )}
                    {gradesEditBlocked && (
                        <div
                            role="alert"
                            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-950"
                        >
                            <p className="font-semibold">Lançamento bloqueado em modo offline</p>
                            <p className="mt-1 text-red-900/90">
                                Não há notas deste componente guardadas no dispositivo. Editar agora poderia
                                criar confusão ou sobrescrever notas já lançadas no servidor. Com Internet:
                                abra este componente (para espelhar) ou use <strong>Descarregar dados offline</strong>,
                                e só depois lance offline.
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
                <Card>
                    <CardHeader>
                        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                            <div>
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

                            {/* Search and Filters */}
                            <div className="flex flex-col sm:flex-row gap-2">
                                <div className="relative flex-1 sm:min-w-[200px]">
                                    <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                                    </svg>
                                    <input
                                        type="text"
                                        placeholder={`Buscar ${estudanteLabel.toLowerCase()}...`}
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-primary-500 focus:border-transparent min-h-touch"
                                    />
                                </div>

                                <select
                                    value={sortBy}
                                    onChange={(e) => setSortBy(e.target.value as any)}
                                    className="form-input text-sm min-h-touch"
                                >
                                    <option value="numero">Ordenar por Nº</option>
                                    <option value="nome">Ordenar por Nome</option>
                                    <option value="nota">Ordenar por Nota</option>
                                </select>

                                <select
                                    value={filterStatus}
                                    onChange={(e) => setFilterStatus(e.target.value as any)}
                                    className="form-input text-sm min-h-touch"
                                >
                                    <option value="all">Todos</option>
                                    <option value="filled">Lançadas</option>
                                    <option value="pending">Pendentes</option>
                                </select>
                            </div>
                        </div>
                    </CardHeader>
                    <CardBody className="p-0">
                        {loading ? (
                            <div className="p-4 space-y-3">
                                {[1, 2, 3, 4, 5].map((i) => (
                                    <div key={i} className="flex items-center gap-4 p-3 bg-slate-50 rounded-xl animate-fade-in">
                                        <div className="skeleton w-10 h-10 rounded-xl"></div>
                                        <div className="flex-1">
                                            <div className="skeleton h-4 w-40 mb-2 rounded"></div>
                                            <div className="skeleton h-3 w-24 rounded"></div>
                                        </div>
                                        <div className="skeleton w-24 h-12 rounded-xl"></div>
                                        <div className="skeleton w-16 h-6 rounded-lg"></div>
                                    </div>
                                ))}
                            </div>
                        ) : alunos.length === 0 ? (
                            <div className="text-center py-16">
                                <div className="w-16 h-16 bg-gradient-to-br from-slate-100 to-slate-200 rounded-2xl flex items-center justify-center mx-auto mb-4">
                                    <svg className="w-8 h-8 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
                                    </svg>
                                </div>
                                <p className="text-slate-600 font-medium">Nenhum aluno encontrado nesta turma</p>
                            </div>
                        ) : filteredAndSortedAlunos.length === 0 ? (
                            <div className="text-center py-16">
                                <div className="w-16 h-16 bg-gradient-to-br from-amber-100 to-orange-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
                                    <svg className="w-8 h-8 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                                    </svg>
                                </div>
                                <p className="text-slate-600 font-medium">Nenhum aluno corresponde aos filtros</p>
                            </div>
                        ) : (
                            <>
                                {/* Mobile Card Layout */}
                                <div className="md:hidden divide-y divide-slate-200">
                                    {filteredAndSortedAlunos.map((aluno, index) => {
                                        const hasError = errors[aluno.id]
                                        const nota = notas[aluno.id]
                                        const hasNota = nota !== undefined

                                        return (
                                            <div
                                                key={aluno.id}
                                                className={`p-4 ${hasNota ? getGradeBgColor(nota, turmaNivelEnsino) : ''}`}
                                            >
                                                <div className="flex items-start gap-3">
                                                    {/* Number Badge */}
                                                    <div className="flex-shrink-0 w-10 h-10 bg-gradient-to-br from-slate-100 to-slate-200 rounded-xl flex items-center justify-center text-sm font-bold text-slate-600">
                                                        {index + 1}
                                                    </div>

                                                    {/* Student Info */}
                                                    <div className="flex-1 min-w-0">
                                                        <h4 className="font-bold text-slate-900 text-base leading-tight">
                                                            {aluno.nome_completo}
                                                        </h4>
                                                        <p className="text-sm text-slate-500 mt-0.5">
                                                            Nº {aluno.numero_processo}
                                                        </p>

                                                        {/* Status Badge */}
                                                        <div className="mt-2">
                                                            {hasNota ? (
                                                                <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-bold bg-green-100 text-green-700">
                                                                    <svg className="w-3.5 h-3.5 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                                                                    </svg>
                                                                    Lançada
                                                                </span>
                                                            ) : (
                                                                <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-100 text-slate-600">
                                                                    Pendente
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {/* Grade Input */}
                                                    <div className="flex-shrink-0 w-24">
                                                        <label className="text-xs font-medium text-slate-500 block mb-1 text-center">{selectedComponenteData?.codigo_componente || 'Nota'}</label>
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
                                                            className={`w-full h-12 text-center text-lg font-bold rounded-xl border-2 transition-all focus:ring-2 focus:ring-primary-500 focus:border-primary-500
                                                                ${gradesEditBlocked ? 'opacity-60 cursor-not-allowed bg-slate-100' : ''}
                                                                ${hasError
                                                                    ? 'border-red-500 bg-red-50 text-red-700'
                                                                    : hasNota
                                                                        ? `border-slate-200 ${getGradeColor(nota, turmaNivelEnsino)}`
                                                                        : 'border-slate-200 bg-white'
                                                                }`}
                                                            placeholder="0"
                                                        />
                                                        {hasError && (
                                                            <span className="text-xs text-red-600 block mt-1 text-center">{hasError}</span>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        )
                                    })}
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

                                <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 text-sm text-slate-600">
                                    Mostrando {filteredAndSortedAlunos.length} de {alunos.length} {estudantesLabel.toLowerCase()}
                                </div>
                            </>
                        )}
                    </CardBody>
                </Card>
            )}

            {/* Actions */}
            {selectedComponente && alunos.length > 0 && (
                <Card>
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
