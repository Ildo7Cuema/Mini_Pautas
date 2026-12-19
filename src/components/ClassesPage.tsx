/*
component-meta:
  name: ClassesPage
  description: Page for managing classes/turmas
  tokens: [--color-primary, --fs-md, min-h-touch]
  responsive: true
  tested-on: [360x800, 768x1024, 1440x900]
*/

import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabaseClient'
import { Card, CardBody, CardHeader } from './ui/Card'
import { Button } from './ui/Button'
import { Input } from './ui/Input'
import { Icons } from './ui/Icons'
import {
    EntityViewToggle,
    NativeAvatar,
    NativeIconButton,
    NativeListRow,
    nativeEntityCardClass,
    nativeEntityGridClass,
    nativeEntityListClass,
    useEntityViewMode,
} from './ui/NativeListRow'
import { translateError } from '../utils/translations'
import { ConfirmModal } from './ui/ConfirmModal'
import { useAuth } from '../contexts/AuthContext'
import type { DisciplinaTemplate } from '../types'
import { HeaderConfig, loadHeaderConfig } from '../utils/headerConfigUtils'
import { generateTurmasListasPDF } from '../utils/turmaListasPdf'
import {
    defaultNivelEnsino,
    isHigherEdInstituicao,
    labelDocente,
    labelDocentes,
    labelEstudantes,
    labelPeriodo,
    labelPeriodoLectivo,
    niveisEnsinoOptions,
    placeholderNomeTurma,
} from '../utils/tipoInstituicao'
import { MODULOS_EDUCACAO_ADULTOS } from '../modules/censo_escolar/utils/escolaModalidade'
import { turmaNomeCorrespondeAClasse } from '../modules/censo_escolar/utils/classeFromTurma'
import { parseModuloAdultosIndex } from '../utils/medCurriculumCatalog'
import { listEntities, mutateEntity, readThroughList } from '../offline'
import type { ReadSource } from '../offline/readThrough'
import { OfflineDataNotice, useOfflineWriteGuard } from './offline/OfflineDataNotice'

interface Turma {
    id: string
    nome: string
    ano_lectivo: string
    trimestre: number
    nivel_ensino?: string
    professor_id?: string | null
    total_alunos?: number
}

interface ProfessorOption {
    id: string
    nome_completo: string
    especialidade: string | null
}

interface ClassesPageProps {
    onNavigate?: (page: string, params?: { turmaId?: string }) => void
    searchQuery?: string
}

export const ClassesPage: React.FC<ClassesPageProps> = ({ onNavigate, searchQuery = '' }) => {
    const { isProfessor, isEscola, escolaProfile, professorProfile, secretarioProfile } = useAuth()
    const { isOffline, blockWrite } = useOfflineWriteGuard()
    const escolaCfg = (escolaProfile?.configuracoes || {}) as Record<string, unknown>
    const isHigherEd = isHigherEdInstituicao(escolaCfg)
    const estudantePlural = labelEstudantes(escolaCfg)
    const docenteLabel = labelDocente(escolaCfg)
    const docentesLabel = labelDocentes(escolaCfg)
    const nivelOptions = niveisEnsinoOptions(escolaCfg)
    const [turmas, setTurmas] = useState<Turma[]>([])
    const [dataSource, setDataSource] = useState<ReadSource | null>(null)
    const [loading, setLoading] = useState(true)
    const [showModal, setShowModal] = useState(false)
    const [showConfirmDelete, setShowConfirmDelete] = useState(false)
    const [editMode, setEditMode] = useState(false)
    const [selectedTurmaId, setSelectedTurmaId] = useState<string | null>(null)
    const [turmaToDelete, setTurmaToDelete] = useState<string | null>(null)
    const [printingListas, setPrintingListas] = useState(false)
    const [headerConfig, setHeaderConfig] = useState<HeaderConfig | null>(null)
    const [formData, setFormData] = useState({
        nome: '',
        ano_lectivo: String(new Date().getFullYear()),
        trimestre: 1,
        nivel_ensino: defaultNivelEnsino(escolaCfg),
        classe: '',
        professor_id: '',
        professor_ids: [] as string[],
    })
    const [error, setError] = useState<string | null>(null)
    const [success, setSuccess] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)
    const [availableTemplates, setAvailableTemplates] = useState<DisciplinaTemplate[]>([])
    const [loadingTemplates, setLoadingTemplates] = useState(false)
    const [applyTemplates, setApplyTemplates] = useState(true)

    // Professors list for school-managed turma create/edit
    const [professores, setProfessores] = useState<ProfessorOption[]>([])
    const [loadingProfessores, setLoadingProfessores] = useState(false)
    const [loadingTurmaProfessores, setLoadingTurmaProfessores] = useState(false)
    const [viewMode, setViewMode] = useEntityViewMode('edugest-view-classes')
    const [listFilter, setListFilter] = useState('')

    // Classes / módulos based on nivel_ensino (ensino regular + Educação de Adultos)
    const getClassesForNivel = (nivel: string): string[] => {
        switch (nivel) {
            case 'Ensino Primário':
                return ['1ª Classe', '2ª Classe', '3ª Classe', '4ª Classe', '5ª Classe', '6ª Classe']
            case 'Ensino Secundário':
                return ['7ª Classe', '8ª Classe', '9ª Classe', '10ª Classe', '11ª Classe', '12ª Classe', '13ª Classe']
            case 'Educação de Adultos':
                return [...MODULOS_EDUCACAO_ADULTOS]
            default:
                return []
        }
    }

    /**
     * Determines the docência regime based on nivel_ensino and classe.
     * Angola's education system (Decreto Presidencial 162/23 + Dec. Exec. 169/24):
     * - Ensino Primário 1ª-4ª: monodocência pura (1 teacher for all subjects)
     * - Ensino Primário 5ª-6ª: monodocência coadjuvada (1 main teacher, possible assistants)
     * - Ensino Secundário 7ª-12ª: pluridocência (specialist teacher per subject)
     * - Educação de Adultos: Módulos I–III monodocência; IV–V pluridocência
     */
    const getDocenciaRegime = (nivel: string, classe: string): 'monodocencia' | 'monodocencia_coadjuvada' | 'pluridocencia' | null => {
        if (nivel === 'Ensino Primário') {
            const classeNum = parseInt(classe.replace(/\D/g, ''))
            if (classeNum >= 1 && classeNum <= 4) return 'monodocencia'
            if (classeNum >= 5 && classeNum <= 6) return 'monodocencia_coadjuvada'
        }
        if (nivel === 'Ensino Secundário') return 'pluridocencia'
        if (nivel === 'Educação de Adultos') {
            const modulo = parseModuloAdultosIndex(classe)
            if (modulo != null && modulo <= 3) return 'monodocencia'
            if (modulo != null && modulo >= 4) return 'pluridocencia'
        }
        return null
    }

    const regime = getDocenciaRegime(formData.nivel_ensino, formData.classe)

    const escolaId = escolaProfile?.id || professorProfile?.escola_id || secretarioProfile?.escola_id || ''

    useEffect(() => {
        loadTurmas()
    }, [])

    useEffect(() => {
        if (!escolaId) {
            setHeaderConfig(null)
            return
        }
        let cancelled = false
        ;(async () => {
            const config = await loadHeaderConfig(escolaId)
            if (!cancelled) setHeaderConfig(config)
        })()
        return () => { cancelled = true }
    }, [escolaId])

    // Load professors when escola opens create/edit modal
    useEffect(() => {
        if (showModal && isEscola && escolaProfile) {
            loadProfessores()
        }
    }, [showModal, isEscola, escolaProfile])

    // Load templates when class is selected (criar e editar)
    useEffect(() => {
        if (formData.classe && showModal) {
            loadTemplatesForClass(formData.classe)
        } else {
            setAvailableTemplates([])
        }
    }, [formData.classe, showModal])

    const loadProfessores = async () => {
        if (!escolaProfile?.id) return
        try {
            setLoadingProfessores(true)
            const { data } = await readThroughList<ProfessorOption>({
                escolaId: escolaProfile.id,
                table: 'professores',
                fetchOnline: async () => {
                    const { data, error } = await supabase
                        .from('professores')
                        .select('id, nome_completo, especialidade')
                        .eq('escola_id', escolaProfile.id)
                        .eq('ativo', true)
                        .order('nome_completo')
                    if (error) throw error
                    return (data || []) as ProfessorOption[]
                },
            })
            setProfessores(data.filter((p) => p.id))
        } catch (err) {
            console.error('Erro ao carregar professores:', err)
        } finally {
            setLoadingProfessores(false)
        }
    }

    const loadTurmaProfessorIds = async (turmaId: string, fallbackProfessorId?: string | null) => {
        try {
            setLoadingTurmaProfessores(true)
            const ids = new Set<string>()
            if (fallbackProfessorId) ids.add(fallbackProfessorId)

            const { data: disciplinas, error: discErr } = await supabase
                .from('disciplinas')
                .select('professor_id')
                .eq('turma_id', turmaId)
            if (discErr) throw discErr
            for (const row of disciplinas || []) {
                if (row.professor_id) ids.add(row.professor_id)
            }

            const { data: links, error: linkErr } = await supabase
                .from('turma_professores')
                .select('professor_id')
                .eq('turma_id', turmaId)
            if (!linkErr) {
                for (const row of links || []) {
                    if (row.professor_id) ids.add(row.professor_id)
                }
            }

            const professorIds = Array.from(ids)
            setFormData((prev) => ({
                ...prev,
                professor_ids: professorIds,
                professor_id: professorIds[0] || fallbackProfessorId || '',
            }))
        } catch (err) {
            console.error('Erro ao carregar professores da turma:', err)
            if (fallbackProfessorId) {
                setFormData((prev) => ({
                    ...prev,
                    professor_ids: [fallbackProfessorId],
                    professor_id: fallbackProfessorId,
                }))
            }
        } finally {
            setLoadingTurmaProfessores(false)
        }
    }

    const toggleProfessorSelection = (professorId: string) => {
        setFormData((prev) => {
            const exists = prev.professor_ids.includes(professorId)
            const professor_ids = exists
                ? prev.professor_ids.filter((id) => id !== professorId)
                : [...prev.professor_ids, professorId]
            return {
                ...prev,
                professor_ids,
                professor_id: professor_ids[0] || '',
            }
        })
    }

    /** Sync turmas.professor_id + disciplinas + turma_professores when school edits assigned teachers */
    const syncTurmaProfessores = async (turmaId: string, professorIds: string[]) => {
        if (professorIds.length === 0) {
            throw new Error(`Seleccione pelo menos um ${docenteLabel.toLowerCase()} para a turma.`)
        }

        const primaryId = professorIds[0]
        const selected = new Set(professorIds)

        const { error: turmaErr } = await supabase
            .from('turmas')
            .update({ professor_id: primaryId })
            .eq('id', turmaId)
        if (turmaErr) throw turmaErr

        const { data: disciplinas, error: discErr } = await supabase
            .from('disciplinas')
            .select('id, professor_id')
            .eq('turma_id', turmaId)
        if (discErr) throw discErr

        for (let i = 0; i < (disciplinas || []).length; i++) {
            const disc = (disciplinas || [])[i]
            const current = disc.professor_id as string | null
            // Com vários docentes: mantém o actual se ainda seleccionado; senão distribui em round-robin
            const nextId =
                professorIds.length === 1
                    ? primaryId
                    : current && selected.has(current)
                      ? current
                      : professorIds[i % professorIds.length]

            if (current === nextId) continue

            const { error: updErr } = await supabase
                .from('disciplinas')
                .update({ professor_id: nextId })
                .eq('id', disc.id)
            if (updErr) throw updErr
            disc.professor_id = nextId
        }

        // Manter turma_professores alinhado: só disciplina(s) de cada docente
        const { data: existingLinks, error: linksErr } = await supabase
            .from('turma_professores')
            .select('id, professor_id, disciplina_id')
            .eq('turma_id', turmaId)
        if (linksErr) throw linksErr

        const existingKey = new Set(
            (existingLinks || []).map((l) => `${l.professor_id}:${l.disciplina_id}`),
        )
        const discOwner = new Map((disciplinas || []).map((d) => [d.id, d.professor_id as string | null]))

        for (const professorId of professorIds) {
            const ownDiscs = (disciplinas || []).filter((d) => d.professor_id === professorId)
            for (const disc of ownDiscs) {
                const key = `${professorId}:${disc.id}`
                if (existingKey.has(key)) continue
                const { error: linkErr } = await supabase.from('turma_professores').insert({
                    turma_id: turmaId,
                    professor_id: professorId,
                    disciplina_id: disc.id,
                })
                if (linkErr && !String(linkErr.message).includes('duplicate')) throw linkErr
            }
        }

        // Remover: docentes desmarcados OU vínculos a disciplinas que não são dele
        const toRemove = (existingLinks || []).filter((l) => {
            if (!selected.has(l.professor_id)) return true
            const owner = discOwner.get(l.disciplina_id)
            return owner != null && owner !== l.professor_id
        })
        if (toRemove.length > 0) {
            const { error: delErr } = await supabase
                .from('turma_professores')
                .delete()
                .in(
                    'id',
                    toRemove.map((l) => l.id),
                )
            if (delErr) throw delErr
        }
    }

    const loadTemplatesForClass = async (classe: string) => {
        if (!escolaProfile?.id) return

        try {
            setLoadingTemplates(true)
            const { data } = await readThroughList<DisciplinaTemplate & { id: string; classe?: string }>({
                escolaId: escolaProfile.id,
                table: 'disciplinas_template',
                fetchOnline: async () => {
                    const { data, error } = await supabase
                        .from('disciplinas_template')
                        .select('*')
                        .eq('escola_id', escolaProfile.id)
                        .eq('classe', classe)
                        .order('ordem', { ascending: true })
                    if (error) throw error
                    return (data || []) as Array<DisciplinaTemplate & { id: string; classe?: string }>
                },
            })
            setAvailableTemplates(data.filter((t) => !t.classe || t.classe === classe))
        } catch (err) {
            console.error('Erro ao carregar templates:', err)
            setAvailableTemplates([])
        } finally {
            setLoadingTemplates(false)
        }
    }

    const loadTurmas = async () => {
        try {
            setLoading(true)
            setError(null)
            const escolaId =
                escolaProfile?.id || professorProfile?.escola_id || secretarioProfile?.escola_id || ''
            if (!escolaId) {
                setTurmas([])
                return
            }

            const { data, source } = await readThroughList<
                Turma & { alunos?: Array<{ count: number }>; created_at?: string }
            >({
                escolaId,
                table: 'turmas',
                fetchOnline: async () => {
                    const { data, error } = await supabase
                        .from('turmas')
                        .select(
                            `
          id,
          nome,
          ano_lectivo,
          trimestre,
          nivel_ensino,
          professor_id,
          alunos(count),
          created_at
        `,
                        )
                        .order('created_at', { ascending: false })
                    if (error) throw error
                    return (data || []) as Array<Turma & { alunos?: Array<{ count: number }>; created_at?: string }>
                },
            })
            setDataSource(source)

            let turmasWithCount = data.map((turma) => ({
                id: turma.id,
                nome: turma.nome,
                ano_lectivo: turma.ano_lectivo,
                trimestre: turma.trimestre,
                nivel_ensino: turma.nivel_ensino,
                professor_id: turma.professor_id,
                total_alunos: turma.alunos?.[0]?.count || turma.total_alunos || 0,
            }))

            if (source === 'local') {
                const alunos = await listEntities<{ turma_id?: string }>(escolaId, 'alunos')
                const counts = new Map<string, number>()
                for (const a of alunos) {
                    const tid = String(a.turma_id || '')
                    if (!tid) continue
                    counts.set(tid, (counts.get(tid) || 0) + 1)
                }
                turmasWithCount = turmasWithCount.map((t) => ({
                    ...t,
                    total_alunos: counts.get(t.id) || 0,
                }))
            }

            setTurmas(turmasWithCount)
        } catch (err) {
            const errorMessage = err instanceof Error ? err.message : 'Erro ao carregar turmas'
            setError(translateError(errorMessage))
            setTurmas([])
        } finally {
            setLoading(false)
        }
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        setError(null)
        setSuccess(null)
        setSubmitting(true)
        console.log('🔄 Iniciando criação de turma...', formData)

        try {
            const escolaIdForMut =
                escolaProfile?.id || professorProfile?.escola_id || secretarioProfile?.escola_id || ''

            // Offline-first path for create/update (sync queue)
            if (isOffline && escolaIdForMut) {
                if (editMode && selectedTurmaId) {
                    const offlineProfessorId =
                        formData.professor_ids[0] || formData.professor_id || undefined
                    const result = await mutateEntity({
                        escolaId: escolaIdForMut,
                        table: 'turmas',
                        operation: 'update',
                        entityId: selectedTurmaId,
                        data: {
                            nome: formData.nome,
                            ano_lectivo: formData.ano_lectivo,
                            trimestre: formData.trimestre,
                            nivel_ensino: formData.nivel_ensino,
                            ...(offlineProfessorId ? { professor_id: offlineProfessorId } : {}),
                        },
                    })
                    setSuccess(result.message)
                } else {
                    const result = await mutateEntity({
                        escolaId: escolaIdForMut,
                        table: 'turmas',
                        operation: 'insert',
                        data: {
                            escola_id: escolaIdForMut,
                            nome: formData.nome,
                            ano_lectivo: formData.ano_lectivo,
                            trimestre: formData.trimestre,
                            nivel_ensino: formData.nivel_ensino,
                            codigo_turma: formData.nome?.slice(0, 12) || 'TURMA',
                        },
                    })
                    setSuccess(result.message)
                }
                setShowModal(false)
                loadTurmas()
                return
            }

            if (editMode && selectedTurmaId) {
                // Update existing turma
                const { error: updateError } = await supabase
                    .from('turmas')
                    .update({
                        nome: formData.nome,
                        ano_lectivo: formData.ano_lectivo,
                        trimestre: formData.trimestre,
                        nivel_ensino: formData.nivel_ensino,
                    })
                    .eq('id', selectedTurmaId)

                if (updateError) throw updateError

                if (isEscola) {
                    const selectedIds =
                        formData.professor_ids.length > 0
                            ? formData.professor_ids
                            : formData.professor_id
                              ? [formData.professor_id]
                              : []
                    await syncTurmaProfessores(selectedTurmaId, selectedIds)
                }

                const professorParaTemplates = formData.professor_ids[0] || formData.professor_id
                if (
                    isEscola &&
                    !isHigherEd &&
                    applyTemplates &&
                    formData.classe &&
                    availableTemplates.length > 0 &&
                    professorParaTemplates
                ) {
                    const { data: appliedCount, error: templateError } = await supabase.rpc(
                        'apply_all_class_templates_to_turma',
                        {
                            p_turma_id: selectedTurmaId,
                            p_classe: formData.classe,
                            p_professor_id: professorParaTemplates,
                        },
                    )
                    if (templateError) {
                        setSuccess(
                            `Turma actualizada. Aviso: não foi possível aplicar os templates. (${templateError.message})`,
                        )
                    } else {
                        const adicionadas = typeof appliedCount === 'number' ? appliedCount : 0
                        setSuccess(
                            adicionadas > 0
                                ? `Turma actualizada. ${adicionadas} disciplina(s) adicionada(s) a partir dos templates.`
                                : 'Turma actualizada. As disciplinas desta classe já estavam aplicadas.',
                        )
                    }
                } else {
                    setSuccess('Turma atualizada com sucesso!')
                }
            } else {
                // Get current user
                const { data: { user } } = await supabase.auth.getUser()
                console.log('🔍 DEBUG - User:', user)
                if (!user) throw new Error('Usuário não autenticado')

                // Determine professor_id and escola_id based on user type
                let professorId: string | null = null
                let escolaId: string | null = null

                if (isEscola && escolaProfile) {
                    escolaId = escolaProfile.id
                    console.log('🔍 DEBUG - Escola criando turma, escola_id:', escolaId)

                    const selectedIds =
                        formData.professor_ids.length > 0
                            ? formData.professor_ids
                            : formData.professor_id
                              ? [formData.professor_id]
                              : []
                    if (selectedIds.length === 0) {
                        throw new Error(`É necessário seleccionar pelo menos um ${docenteLabel.toLowerCase()} responsável pela turma.`)
                    }
                    professorId = selectedIds[0]
                    console.log('🔍 DEBUG - Professores seleccionados:', selectedIds)
                } else if (isProfessor && professorProfile) {
                    // Professor creating turma - use their own profile
                    professorId = professorProfile.id
                    escolaId = professorProfile.escola_id
                    console.log('🔍 DEBUG - Professor criando turma:', { professorId, escolaId })
                } else {
                    // Fallback: try to get professor profile from database
                    console.log('🔍 DEBUG - Buscando professor com user_id:', user.id)
                    const { data: professor, error: profError } = await supabase
                        .from('professores')
                        .select('id, escola_id')
                        .eq('user_id', user.id)
                        .maybeSingle()

                    console.log('🔍 DEBUG - Resposta professor:', { professor, profError })

                    if (profError) {
                        console.error('❌ ERRO ao buscar professor:', profError)
                        throw profError
                    }

                    if (!professor) {
                        throw new Error('Perfil não encontrado. Por favor, complete seu perfil nas configurações.')
                    }

                    professorId = professor.id
                    escolaId = professor.escola_id
                }


                // Auto-generate codigo_turma escopado por escola para evitar colisões
                // entre escolas diferentes e entre turmas de nomes similares na mesma escola.
                // Formato: "<4 chars escola>-<nome>-<ano>-T<trimestre>"
                const escolaPrefix = (escolaId ?? '').replace(/-/g, '').substring(0, 4).toUpperCase()
                const nomeSimplificado = formData.nome.replace(/[^a-zA-Z0-9]/g, '').substring(0, 10)
                const anoSimplificado = formData.ano_lectivo.replace('/', '-')
                const codigo_turma = `${escolaPrefix}-${nomeSimplificado}-${anoSimplificado}-T${formData.trimestre}`

                // Create turma and get the ID back
                const { data: newTurma, error: insertError } = await supabase
                    .from('turmas')
                    .insert({
                        nome: formData.nome,
                        ano_lectivo: formData.ano_lectivo,
                        trimestre: formData.trimestre,
                        nivel_ensino: formData.nivel_ensino,
                        codigo_turma: codigo_turma,
                        professor_id: professorId,
                        escola_id: escolaId,
                        capacidade_maxima: 40,
                    })
                    .select('id')
                    .single()

                if (insertError) throw insertError

                // Apply templates if enabled and class is selected
                if (applyTemplates && formData.classe && availableTemplates.length > 0 && newTurma?.id) {
                    console.log('📚 Aplicando templates para classe:', formData.classe)

                    // Apply all templates for this class
                    const { error: templateError } = await supabase.rpc('apply_all_class_templates_to_turma', {
                        p_turma_id: newTurma.id,
                        p_classe: formData.classe,
                        p_professor_id: professorId
                    })

                    if (templateError) {
                        console.error('⚠️ Erro ao aplicar templates (turma criada sem templates):', templateError)
                        setSuccess(`Turma criada com sucesso! Aviso: Não foi possível aplicar templates automáticamente. (${templateError.message})`)
                    } else {
                        setSuccess(`Turma criada com sucesso! ${availableTemplates.length} disciplina(s) adicionada(s) automaticamente.`)
                    }
                } else {
                    setSuccess('Turma criada com sucesso!')
                }

                // Se a escola seleccionou vários professores na criação, sincronizar disciplinas
                if (isEscola && newTurma?.id) {
                    const selectedIds =
                        formData.professor_ids.length > 0
                            ? formData.professor_ids
                            : professorId
                              ? [professorId]
                              : []
                    if (selectedIds.length > 0) {
                        await syncTurmaProfessores(newTurma.id, selectedIds)
                    }
                }
            }

            setShowModal(false)
            setEditMode(false)
            setSelectedTurmaId(null)
            setFormData({
                nome: '',
                ano_lectivo: String(new Date().getFullYear()),
                trimestre: 1,
                nivel_ensino: defaultNivelEnsino(escolaCfg),
                classe: '',
                professor_id: '',
                professor_ids: [],
            })
            setApplyTemplates(true)
            setAvailableTemplates([])
            loadTurmas()
        } catch (err) {
            console.error('❌ Erro ao criar/atualizar turma:', err)

            // Extrair código e mensagem do PostgrestError (Supabase) ou Error genérico
            const pgCode = (err as { code?: string }).code ?? ''
            const pgMessage = (err as { message?: string }).message ?? ''

            let errorMessage: string
            if (pgCode === '23505' || pgMessage.includes('duplicate key') || pgMessage.includes('23505')) {
                if (pgMessage.includes('unique_turma_periodo') || pgMessage.includes('codigo_turma')) {
                    errorMessage = `Já existe uma turma com o nome "${formData.nome}" para o ${labelPeriodo(formData.trimestre, escolaCfg)} do ano lectivo ${formData.ano_lectivo}. Escolha outro nome ou período.`
                } else {
                    errorMessage = pgMessage || (editMode ? 'Erro ao atualizar turma' : 'Erro ao criar turma')
                }
            } else {
                errorMessage = pgMessage || (err instanceof Error ? err.message : '') || (editMode ? 'Erro ao atualizar turma' : 'Erro ao criar turma')
            }

            setError(translateError(errorMessage))
            // Keep modal open so user can see the error
            // setShowModal(false) - removed to keep modal open on error
        } finally {
            setSubmitting(false)
        }
    }

    const handleEdit = (turma: Turma) => {
        setEditMode(true)
        setSelectedTurmaId(turma.id)
        const initialProfessorId = turma.professor_id || ''
        const nivel = turma.nivel_ensino || defaultNivelEnsino(escolaCfg)
        const classeInferida =
            getClassesForNivel(nivel).find((classe) => turmaNomeCorrespondeAClasse(turma.nome, classe)) || ''
        setFormData({
            nome: turma.nome,
            ano_lectivo: turma.ano_lectivo,
            trimestre: turma.trimestre,
            nivel_ensino: nivel,
            classe: classeInferida,
            professor_id: initialProfessorId,
            professor_ids: initialProfessorId ? [initialProfessorId] : [],
        })
        setApplyTemplates(Boolean(classeInferida) && !isHigherEd)
        setShowModal(true)
        if (isEscola) {
            void loadTurmaProfessorIds(turma.id, turma.professor_id)
        }
    }

    const handleDeleteClick = (id: string) => {
        setTurmaToDelete(id)
        setShowConfirmDelete(true)
    }

    const handleConfirmDelete = async () => {
        if (!turmaToDelete) return

        try {
            const { error } = await supabase
                .from('turmas')
                .delete()
                .eq('id', turmaToDelete)

            if (error) throw error

            setSuccess('Turma excluída com sucesso!')
            setShowConfirmDelete(false)
            setTurmaToDelete(null)
            loadTurmas()
        } catch (err) {
            const errorMessage = err instanceof Error ? err.message : 'Erro ao excluir turma'
            setError(translateError(errorMessage))
            setShowConfirmDelete(false)
            setTurmaToDelete(null)
        }
    }

    const handleViewDetails = (turmaId: string) => {
        if (onNavigate) {
            onNavigate('class-details', { turmaId })
        }
    }

    const handleNewTurma = () => {
        setEditMode(false)
        setSelectedTurmaId(null)
        setFormData({
            nome: '',
            ano_lectivo: String(new Date().getFullYear()),
            trimestre: 1,
            nivel_ensino: defaultNivelEnsino(escolaCfg),
            classe: '',
            professor_id: '',
            professor_ids: [],
        })
        setApplyTemplates(!isHigherEd)
        setAvailableTemplates([])
        setShowModal(true)
    }

    const matchesTurmaQuery = (turma: Turma, query: string) => {
        if (!query) return true
        const q = query.toLowerCase()
        const haystack = [
            turma.nome,
            turma.ano_lectivo,
            turma.nivel_ensino,
            `${turma.trimestre}º trim`,
            `trimestre ${turma.trimestre}`,
            labelPeriodo(turma.trimestre, escolaCfg),
        ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
        return haystack.includes(q)
    }

    const searchFilteredTurmas = turmas.filter((turma) =>
        matchesTurmaQuery(turma, searchQuery.trim()),
    )
    const filteredTurmas = searchFilteredTurmas.filter((turma) =>
        matchesTurmaQuery(turma, listFilter.trim()),
    )
    const hasActiveFilter = Boolean(searchQuery.trim() || listFilter.trim())

    const handlePrintAllListas = async () => {
        if (filteredTurmas.length === 0) {
            setError('Não há turmas para imprimir')
            return
        }

        setPrintingListas(true)
        setError(null)
        setSuccess(null)

        try {
            const turmaIds = filteredTurmas.map((t) => t.id)
            const { data: alunos, error: alunosError } = await supabase
                .from('alunos')
                .select('id, nome_completo, genero, numero_processo, turma_id')
                .in('turma_id', turmaIds)
                .order('nome_completo')

            if (alunosError) throw alunosError

            const grupos = filteredTurmas.map((turma) => ({
                id: turma.id,
                nome: turma.nome,
                ano_lectivo: turma.ano_lectivo,
                alunos: (alunos || [])
                    .filter((a) => a.turma_id === turma.id)
                    .map((a) => ({
                        nome_completo: a.nome_completo,
                        genero: a.genero,
                        numero_processo: a.numero_processo,
                    })),
            }))

            const result = await generateTurmasListasPDF({
                turmas: grupos,
                headerConfig,
                escolaNomeFallback: escolaProfile?.nome || headerConfig?.nome_escola,
            })

            setSuccess(
                `Listas geradas: ${result.turmasComAlunos} turma(s), ${result.totalAlunos} aluno(s).`
            )
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Erro ao gerar listas das turmas'
            setError(translateError(message))
        } finally {
            setPrintingListas(false)
        }
    }

    if (loading) {
        return (
            <div className="space-y-5 md:space-y-8 animate-fade-in">
                {/* Header Skeleton */}
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-4">
                    <div className="min-w-0">
                        <div className="skeleton h-7 w-36 mb-2 rounded-lg"></div>
                        <div className="skeleton h-4 w-48 max-w-full rounded"></div>
                    </div>
                    <div className="flex gap-2 w-full md:w-auto">
                        <div className="skeleton h-10 flex-1 md:w-32 rounded-xl"></div>
                        <div className="skeleton h-10 flex-1 md:w-32 rounded-xl"></div>
                    </div>
                </div>
                {/* Grid Skeleton — 1 col no telemóvel (sm=375px neste projecto) */}
                <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-2.5 lg:gap-6">
                    {[1, 2, 3, 4, 5, 6].map((i) => (
                        <div key={i} className="card p-3.5 lg:p-6 overflow-hidden">
                            <div className="flex items-center gap-3 lg:hidden">
                                <div className="skeleton w-11 h-11 rounded-2xl shrink-0"></div>
                                <div className="flex-1 min-w-0">
                                    <div className="skeleton h-4 w-28 mb-2 rounded"></div>
                                    <div className="skeleton h-3 w-20 rounded"></div>
                                </div>
                                <div className="skeleton h-8 w-16 rounded-lg shrink-0"></div>
                            </div>
                            <div className="hidden lg:block">
                                <div className="flex items-start justify-between gap-2 mb-4">
                                    <div className="skeleton w-12 h-12 rounded-xl shrink-0"></div>
                                    <div className="skeleton h-5 w-16 rounded-lg shrink-0"></div>
                                </div>
                                <div className="mb-6 min-w-0">
                                    <div className="skeleton h-5 w-28 mb-2 rounded"></div>
                                    <div className="skeleton h-4 w-20 rounded"></div>
                                </div>
                                <div className="skeleton h-9 w-full rounded-lg mb-3"></div>
                                <div className="flex gap-2">
                                    <div className="skeleton h-10 flex-1 rounded-lg"></div>
                                    <div className="skeleton h-10 w-10 rounded-lg shrink-0"></div>
                                    <div className="skeleton h-10 w-10 rounded-lg shrink-0"></div>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        )
    }

    return (
        <div className="space-y-5 md:space-y-8 pb-8 animate-fade-in">
            {/* Header — compacto e enquadrado em mobile */}
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-4">
                <div className="min-w-0">
                    <h2 className="text-xl md:text-2xl lg:text-3xl font-bold text-slate-900 tracking-tight truncate">
                        {isHigherEd ? 'Turmas / Cadastro' : 'Minhas Turmas'}
                    </h2>
                    <p className="text-sm text-slate-500 mt-0.5 md:mt-1 leading-snug">
                        {isHigherEd
                            ? `Gira turmas de cadastro e ${estudantePlural.toLowerCase()} antes das inscrições académicas.`
                            : 'Gerencie suas turmas, alunos e pautas.'}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                    <EntityViewToggle value={viewMode} onChange={setViewMode} />
                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={handlePrintAllListas}
                        loading={printingListas}
                        disabled={printingListas || filteredTurmas.length === 0}
                        className="!w-auto flex-1 sm:flex-none !min-h-[40px] h-10 px-3 text-sm shadow-none"
                        icon={
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                            </svg>
                        }
                    >
                        <span className="md:hidden truncate">Imprimir</span>
                        <span className="hidden md:inline">Imprimir Listas</span>
                    </Button>
                    <Button
                        variant="primary"
                        size="sm"
                        icon={<Icons.UserPlus className="!w-4 !h-4" />}
                        onClick={() => {
                            const blocked = blockWrite('criar turmas')
                            if (blocked) {
                                setError(blocked)
                                return
                            }
                            handleNewTurma()
                        }}
                        className="!w-auto flex-1 sm:flex-none !min-h-[40px] h-10 px-3 text-sm btn-premium shadow-md shadow-primary-500/15"
                    >
                        Nova Turma
                    </Button>
                </div>
            </div>

            <OfflineDataNotice
                source={dataSource}
                entityLabel="turmas"
                emptyLocal={Boolean(dataSource === 'local' && turmas.length === 0)}
            />

            {/* Messages */}
            {success && (
                <div className="bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded-xl flex items-center shadow-sm animate-slide-down">
                    <Icons.Check />
                    <span className="ml-2 font-medium">{success}</span>
                </div>
            )}

            {turmas.length > 0 && (
                <div className="space-y-1.5">
                    <div className="relative">
                        <Icons.Search className="absolute left-3 top-1/2 -translate-y-1/2 !w-4 !h-4 text-slate-400 pointer-events-none" />
                        <input
                            type="search"
                            value={listFilter}
                            onChange={(event) => setListFilter(event.target.value)}
                            placeholder={`Filtrar turmas por nome, ano lectivo ou ${labelPeriodoLectivo(escolaCfg).toLowerCase()}…`}
                            aria-label="Filtrar turmas"
                            className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-300"
                        />
                    </div>
                    <p className="text-xs text-slate-500">
                        {filteredTurmas.length === 1
                            ? '1 turma na lista'
                            : `${filteredTurmas.length} turmas na lista`}
                    </p>
                </div>
            )}

            {/* Turmas */}
            {error ? (
                <Card className="border-red-100 shadow-red-100/50">
                    <CardBody className="text-center py-12">
                        <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-4">
                            <svg className="w-8 h-8 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                        </div>
                        <h3 className="text-lg font-bold text-slate-900 mb-2">Erro ao carregar turmas</h3>
                        <p className="text-slate-500 mb-6 max-w-md mx-auto">{error}</p>
                        <Button variant="primary" size="sm" onClick={loadTurmas} className="w-full md:w-auto !min-h-[40px] h-10">
                            Tentar Novamente
                        </Button>
                    </CardBody>
                </Card>
            ) : filteredTurmas.length === 0 ? (
                <Card className="border-dashed border-2 border-slate-200 bg-slate-50/50 overflow-hidden">
                    <CardBody className="text-center py-10 md:py-16 px-4 md:px-6">
                        <div className="w-14 h-14 md:w-20 md:h-20 bg-white rounded-2xl shadow-sm flex items-center justify-center mx-auto mb-4 md:mb-6 relative">
                            <div className="absolute inset-0 bg-gradient-to-tr from-indigo-50 to-purple-50 rounded-2xl opacity-50"></div>
                            <svg className="w-7 h-7 md:w-10 md:h-10 text-indigo-300 relative z-10" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                            </svg>
                        </div>
                        <h3 className="text-lg md:text-xl font-bold text-slate-900 mb-2">
                            {hasActiveFilter ? 'Nenhuma turma encontrada' : 'Nenhuma turma criada'}
                        </h3>
                        <p className="text-sm text-slate-500 mb-6 md:mb-8 max-w-sm mx-auto leading-relaxed">
                            {hasActiveFilter
                                ? 'Tente ajustar o filtro ou os termos de pesquisa para encontrar o que procura.'
                                : isHigherEd
                                  ? `Comece criando uma turma de cadastro para registar ${estudantePlural.toLowerCase()}.`
                                  : 'Comece criando sua primeira turma para gerenciar alunos e lançar notas.'}
                        </p>
                        {!hasActiveFilter && (
                            <Button
                                variant="primary"
                                size="sm"
                                onClick={handleNewTurma}
                                className="w-full max-w-xs !min-h-[40px] h-10 btn-premium shadow-md shadow-primary-500/15"
                            >
                                <Icons.UserPlus className="mr-2" />
                                Criar Primeira Turma
                            </Button>
                        )}
                    </CardBody>
                </Card>
            ) : viewMode === 'list' ? (
                <div className={`${nativeEntityListClass} animate-slide-up`}>
                    <div className="md:hidden divide-y divide-slate-100">
                        {filteredTurmas.map((turma) => (
                            <div key={turma.id} className="px-3.5 py-3">
                                <NativeListRow
                                    avatar={
                                        <NativeAvatar tone="primary">
                                            {turma.nome.substring(0, 2).toUpperCase()}
                                        </NativeAvatar>
                                    }
                                    title={turma.nome}
                                    subtitle={
                                        <>
                                            <span>{labelPeriodo(turma.trimestre, escolaCfg)}</span>
                                            <span className="text-slate-300 mx-1">·</span>
                                            <span>{turma.ano_lectivo}</span>
                                            <span className="text-slate-300 mx-1">·</span>
                                            <span className="tabular-nums">{turma.total_alunos ?? 0}</span>
                                            <span> {estudantePlural.toLowerCase()}</span>
                                        </>
                                    }
                                    onOpen={() => handleViewDetails(turma.id)}
                                    openLabel={`Abrir detalhes de ${turma.nome}`}
                                    actions={
                                        !isProfessor ? (
                                            <>
                                                <NativeIconButton
                                                    onClick={() => handleEdit(turma)}
                                                    label="Editar Turma"
                                                >
                                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                                    </svg>
                                                </NativeIconButton>
                                                <NativeIconButton
                                                    onClick={() => handleDeleteClick(turma.id)}
                                                    label="Excluir Turma"
                                                    variant="danger"
                                                >
                                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                                    </svg>
                                                </NativeIconButton>
                                            </>
                                        ) : undefined
                                    }
                                />
                            </div>
                        ))}
                    </div>
                    <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-sm text-left">
                            <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-slate-500 border-b border-slate-100">
                                <tr>
                                    <th className="px-4 py-3 font-semibold">Turma</th>
                                    <th className="px-4 py-3 font-semibold">{labelPeriodoLectivo(escolaCfg)}</th>
                                    <th className="px-4 py-3 font-semibold">Ano Lectivo</th>
                                    <th className="px-4 py-3 font-semibold">{estudantePlural}</th>
                                    <th className="px-4 py-3 font-semibold text-right">Acções</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filteredTurmas.map((turma) => (
                                    <tr key={turma.id} className="hover:bg-slate-50/70">
                                        <td className="px-4 py-3">
                                            <button
                                                type="button"
                                                onClick={() => handleViewDetails(turma.id)}
                                                className="flex items-center gap-3 min-w-0 text-left touch-feedback rounded-xl"
                                            >
                                                <NativeAvatar tone="primary">
                                                    {turma.nome.substring(0, 2).toUpperCase()}
                                                </NativeAvatar>
                                                <div className="min-w-0">
                                                    <span className="font-semibold text-slate-900 truncate block">{turma.nome}</span>
                                                    {turma.nivel_ensino ? (
                                                        <span className="text-xs text-slate-400 truncate block">{turma.nivel_ensino}</span>
                                                    ) : null}
                                                </div>
                                            </button>
                                        </td>
                                        <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                                            {labelPeriodo(turma.trimestre, escolaCfg)}
                                        </td>
                                        <td className="px-4 py-3 text-slate-600 tabular-nums whitespace-nowrap">
                                            {turma.ano_lectivo}
                                        </td>
                                        <td className="px-4 py-3 text-slate-600 tabular-nums whitespace-nowrap">
                                            {turma.total_alunos ?? 0}
                                        </td>
                                        <td className="px-4 py-3">
                                            <div className="flex items-center justify-end">
                                                <NativeIconButton
                                                    onClick={() => handleViewDetails(turma.id)}
                                                    label="Ver detalhes"
                                                    variant="primary"
                                                >
                                                    <Icons.ChevronRight className="w-4 h-4" />
                                                </NativeIconButton>
                                                {!isProfessor && (
                                                    <>
                                                        <NativeIconButton
                                                            onClick={() => handleEdit(turma)}
                                                            label="Editar Turma"
                                                        >
                                                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                                            </svg>
                                                        </NativeIconButton>
                                                        <NativeIconButton
                                                            onClick={() => handleDeleteClick(turma.id)}
                                                            label="Excluir Turma"
                                                            variant="danger"
                                                        >
                                                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                                            </svg>
                                                        </NativeIconButton>
                                                    </>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            ) : (
                <div className={`${nativeEntityGridClass} lg:gap-6 animate-slide-up`}>
                    {filteredTurmas.map((turma, index) => (
                        <Card
                            key={turma.id}
                            className={`group ${nativeEntityCardClass} lg:border-0 lg:shadow-md hover:shadow-xl hover:shadow-slate-300/30 relative`}
                            style={{ animationDelay: `${index * 50}ms` }}
                        >
                            {/* Decorative Gradient Background (desktop) */}
                            <div className="hidden lg:block absolute top-0 right-0 w-32 h-32 bg-gradient-to-br from-indigo-50 to-purple-50 rounded-bl-[100px] -mr-8 -mt-8 transition-transform duration-500 group-hover:scale-110 opacity-60 pointer-events-none" />

                            <CardBody className="p-3.5 lg:p-6 relative z-10 min-w-0">
                                {/* ——— Mobile / tablet: list row nativa ——— */}
                                <div className="lg:hidden">
                                    <NativeListRow
                                        avatar={
                                            <NativeAvatar tone="primary">
                                                {turma.nome.substring(0, 2).toUpperCase()}
                                            </NativeAvatar>
                                        }
                                        title={turma.nome}
                                        subtitle={
                                            <>
                                                <span>{labelPeriodo(turma.trimestre, escolaCfg)}</span>
                                                <span className="text-slate-300 mx-1">·</span>
                                                <span>{turma.ano_lectivo}</span>
                                                <span className="text-slate-300 mx-1">·</span>
                                                <span className="tabular-nums">{turma.total_alunos ?? 0}</span>
                                                <span> {estudantePlural.toLowerCase()}</span>
                                            </>
                                        }
                                        onOpen={() => handleViewDetails(turma.id)}
                                        openLabel={`Abrir detalhes de ${turma.nome}`}
                                        actions={
                                            !isProfessor ? (
                                                <>
                                                    <NativeIconButton
                                                        onClick={() => handleEdit(turma)}
                                                        label="Editar Turma"
                                                    >
                                                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                                        </svg>
                                                    </NativeIconButton>
                                                    <NativeIconButton
                                                        onClick={() => handleDeleteClick(turma.id)}
                                                        label="Excluir Turma"
                                                        variant="danger"
                                                    >
                                                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                                        </svg>
                                                    </NativeIconButton>
                                                </>
                                            ) : undefined
                                        }
                                    />
                                </div>

                                {/* ——— Desktop: card clássico ——— */}
                                <div className="hidden lg:block min-w-0">
                                    <div className="flex items-start justify-between gap-2 mb-4">
                                        <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-indigo-500 to-primary-600 text-white flex items-center justify-center text-lg font-bold shadow-lg shadow-indigo-500/20 group-hover:scale-110 transition-transform duration-300 shrink-0">
                                            {turma.nome.substring(0, 2).toUpperCase()}
                                        </div>
                                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-bold bg-white shadow-sm text-slate-600 border border-slate-100 shrink-0 max-w-[50%] truncate">
                                            {labelPeriodo(turma.trimestre, escolaCfg)}
                                        </span>
                                    </div>

                                    <div className="mb-5 min-w-0">
                                        <h3 className="text-xl font-bold text-slate-900 mb-1 group-hover:text-primary-600 transition-colors truncate" title={turma.nome}>
                                            {turma.nome}
                                        </h3>
                                        <p className="text-sm text-slate-500 font-medium">Ano Lectivo: {turma.ano_lectivo}</p>
                                    </div>

                                    <div className="flex items-center gap-3 text-sm text-slate-600 mb-5 bg-slate-50/80 p-3 rounded-lg border border-slate-100/50 min-w-0">
                                        <div className="flex items-center gap-2 min-w-0">
                                            <svg className="w-4 h-4 text-slate-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
                                            </svg>
                                            <span className="font-semibold tabular-nums">{turma.total_alunos}</span>{' '}
                                            <span className="text-slate-400 truncate">{estudantePlural.toLowerCase()}</span>
                                        </div>
                                        <div className="w-px h-4 bg-slate-200 shrink-0"></div>
                                        <div className="flex items-center gap-2 shrink-0">
                                            <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                            </svg>
                                            <span className="font-semibold text-slate-400">--</span> <span className="text-slate-400">média</span>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2 min-w-0">
                                        <Button
                                            variant="primary"
                                            onClick={() => handleViewDetails(turma.id)}
                                            className="flex-1 shadow-md shadow-primary-500/10 group-hover:shadow-primary-500/20"
                                        >
                                            Ver Detalhes
                                        </Button>
                                        {!isProfessor && (
                                            <>
                                                <Button
                                                    variant="ghost"
                                                    onClick={() => handleEdit(turma)}
                                                    className="!w-11 !min-w-[44px] px-3 hover:bg-slate-100 text-slate-400 hover:text-slate-600"
                                                    title="Editar Turma"
                                                    aria-label="Editar Turma"
                                                >
                                                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                                    </svg>
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    onClick={() => handleDeleteClick(turma.id)}
                                                    className="!w-11 !min-w-[44px] px-3 hover:bg-red-50 text-slate-400 hover:text-red-500"
                                                    title="Excluir Turma"
                                                    aria-label="Excluir Turma"
                                                >
                                                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                                    </svg>
                                                </Button>
                                            </>
                                        )}
                                    </div>
                                </div>
                            </CardBody>
                        </Card>
                    ))}
                </div>
            )}

            {/* Modal */}
            {showModal && (
                <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-end md:items-center justify-center p-4 z-50 animate-fade-in">
                    <Card className="w-full md:max-w-md bg-white shadow-2xl ring-1 ring-black/5 rounded-t-2xl md:rounded-2xl animate-slide-up max-h-[90vh] overflow-y-auto">
                        <CardHeader className="border-b border-slate-100 p-5 bg-slate-50/50">
                            <div className="flex items-center justify-between">
                                <h3 className="text-lg font-bold text-slate-900">{editMode ? 'Editar Turma' : 'Nova Turma'}</h3>
                                <button
                                    onClick={() => {
                                        setShowModal(false)
                                        setEditMode(false)
                                        setSelectedTurmaId(null)
                                        setError(null)
                                    }}
                                    className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
                                >
                                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                                    </svg>
                                </button>
                            </div>
                        </CardHeader>
                        <CardBody className="p-6 space-y-6">
                            {/* Error Message */}
                            {error && (
                                <div className="bg-red-50 border border-red-200 rounded-xl p-4 animate-slide-down">
                                    <div className="flex items-start gap-3">
                                        <div className="flex-shrink-0 w-5 h-5 mt-0.5 text-red-500">
                                            <svg className="w-full h-full" fill="currentColor" viewBox="0 0 20 20">
                                                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
                                            </svg>
                                        </div>
                                        <div className="flex-1">
                                            <h4 className="text-sm font-semibold text-red-800 mb-1">Erro ao criar turma</h4>
                                            <p className="text-sm text-red-700">{error}</p>
                                            {error.includes('professor') && (
                                                <div className="mt-3 pt-3 border-t border-red-200">
                                                    <p className="text-sm text-red-600 mb-2">
                                                        <strong>O que fazer:</strong>
                                                    </p>
                                                    <ol className="text-sm text-red-700 space-y-1 ml-4 list-decimal">
                                                        <li>Cadastre pelo menos um professor</li>
                                                        <li>Depois volte aqui para criar a turma</li>
                                                    </ol>
                                                    {onNavigate && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setShowModal(false)
                                                                setError(null)
                                                                onNavigate('teachers')
                                                            }}
                                                            className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-red-700 hover:text-red-800 hover:underline"
                                                        >
                                                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                                                            </svg>
                                                            Ir para {docentesLabel} agora
                                                        </button>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )}

                            <form onSubmit={handleSubmit} className="space-y-5">
                                <div className="space-y-4">
                                    <div className="input-glow rounded-xl">
                                        <Input
                                            label="Nome da Turma"
                                            type="text"
                                            value={formData.nome}
                                            onChange={(e) => setFormData({ ...formData, nome: e.target.value })}
                                            placeholder={placeholderNomeTurma(escolaCfg)}
                                            required
                                        />
                                    </div>

                                    <div className="input-glow rounded-xl">
                                        <Input
                                            label="Ano Lectivo"
                                            type="text"
                                            value={formData.ano_lectivo}
                                            onChange={(e) => setFormData({ ...formData, ano_lectivo: e.target.value })}
                                            placeholder="Ex: 2026 ou 2026/2027"
                                            required
                                            helpText={
                                                isHigherEd
                                                    ? 'Ano académico (ex.: 2026/2027)'
                                                    : 'Ano ou período lectivo (ex: 2025 ou 2025/2026)'
                                            }
                                        />
                                    </div>

                                    <div>
                                        <label className="form-label block text-sm font-medium text-slate-700 mb-1.5">
                                            {isHigherEd ? 'Nível / Ciclo' : 'Nível de Ensino'}
                                        </label>
                                        <div className="relative">
                                            <select
                                                value={formData.nivel_ensino}
                                                onChange={(e) => setFormData({ ...formData, nivel_ensino: e.target.value, classe: '' })}
                                                className="w-full appearance-none bg-white border border-slate-300 text-slate-900 text-sm rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-primary-500 block p-3 pr-10 shadow-sm transition-all hover:border-slate-400"
                                                required
                                            >
                                                {nivelOptions.map((opt) => (
                                                    <option key={opt.value} value={opt.value}>
                                                        {opt.label}
                                                    </option>
                                                ))}
                                            </select>
                                            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-slate-500">
                                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                                </svg>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Class / Module Selection — MED only (classes oficiais + módulos adultos + templates) */}
                                    {isEscola && !isHigherEd && (
                                        <div>
                                            <label className="form-label block text-sm font-medium text-slate-700 mb-1.5">
                                                {formData.nivel_ensino === 'Educação de Adultos' ? 'Módulo' : 'Classe'}
                                                <span className="text-slate-400 font-normal ml-1">(opcional)</span>
                                            </label>
                                            <div className="relative">
                                                <select
                                                    value={formData.classe}
                                                    onChange={(e) => setFormData({ ...formData, classe: e.target.value })}
                                                    className="w-full appearance-none bg-white border border-slate-300 text-slate-900 text-sm rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-primary-500 block p-3 pr-10 shadow-sm transition-all hover:border-slate-400"
                                                >
                                                    <option value="">
                                                        {formData.nivel_ensino === 'Educação de Adultos'
                                                            ? 'Seleccionar módulo...'
                                                            : 'Seleccionar classe...'}
                                                    </option>
                                                    {getClassesForNivel(formData.nivel_ensino).map(classe => (
                                                        <option key={classe} value={classe}>{classe}</option>
                                                    ))}
                                                </select>
                                                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-slate-500">
                                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                                    </svg>
                                                </div>
                                            </div>
                                            <p className="text-xs text-slate-500 mt-1.5">
                                                {editMode
                                                    ? 'A classe define os templates de disciplinas desta turma.'
                                                    : 'Seleccione a classe para aplicar disciplinas automaticamente'}
                                            </p>
                                        </div>
                                    )}

                                    {/* Docência Regime Badge — MED only */}
                                    {isEscola && !isHigherEd && formData.classe && regime && (
                                        <div className={`rounded-xl p-3 border flex items-start gap-3 ${
                                            regime === 'monodocencia'
                                                ? 'bg-blue-50 border-blue-200'
                                                : regime === 'monodocencia_coadjuvada'
                                                ? 'bg-amber-50 border-amber-200'
                                                : 'bg-violet-50 border-violet-200'
                                        }`}>
                                            <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${
                                                regime === 'monodocencia'
                                                    ? 'bg-blue-100 text-blue-600'
                                                    : regime === 'monodocencia_coadjuvada'
                                                    ? 'bg-amber-100 text-amber-600'
                                                    : 'bg-violet-100 text-violet-600'
                                            }`}>
                                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                                                </svg>
                                            </div>
                                            <div>
                                                <p className={`text-xs font-bold uppercase tracking-wide ${
                                                    regime === 'monodocencia' ? 'text-blue-700'
                                                    : regime === 'monodocencia_coadjuvada' ? 'text-amber-700'
                                                    : 'text-violet-700'
                                                }`}>
                                                    {regime === 'monodocencia' && 'Monodocência — Dec. Pres. 162/23'}
                                                    {regime === 'monodocencia_coadjuvada' && 'Monodocência Coadjuvada — Dec. Exec. 169/24'}
                                                    {regime === 'pluridocencia' && 'Pluridocência — Dec. Pres. 162/23'}
                                                </p>
                                                <p className={`text-xs mt-0.5 ${
                                                    regime === 'monodocencia' ? 'text-blue-600'
                                                    : regime === 'monodocencia_coadjuvada' ? 'text-amber-600'
                                                    : 'text-violet-600'
                                                }`}>
                                                    {regime === 'monodocencia' && 'Um professor lecciona todas as disciplinas desta turma.'}
                                                    {regime === 'monodocencia_coadjuvada' && 'Um professor titular com possibilidade de coadjuvante por disciplina (atribuição posterior).'}
                                                    {regime === 'pluridocencia' && 'Cada disciplina terá um professor especialista. Atribua-os após criar a turma.'}
                                                </p>
                                            </div>
                                        </div>
                                    )}

                                    {/* Multi-select de professores — Nova Turma e Editar Turma */}
                                    {isEscola && (
                                        <div>
                                            <label className="form-label block text-sm font-medium text-slate-700 mb-1.5">
                                                {editMode
                                                    ? `${docentesLabel} da turma`
                                                    : isHigherEd
                                                      ? `${docenteLabel} / ${docentesLabel} responsável`
                                                      : regime === 'pluridocencia'
                                                        ? `${docentesLabel} da turma`
                                                        : regime === 'monodocencia_coadjuvada'
                                                          ? 'Professor de Classe e coadjuvantes'
                                                          : 'Professor de Classe'}
                                                <span className="text-red-500 ml-1">*</span>
                                            </label>

                                            {loadingProfessores || (editMode && loadingTurmaProfessores) ? (
                                                <div className="w-full border border-slate-300 rounded-xl p-3 text-sm text-slate-400 bg-slate-50 flex items-center gap-2">
                                                    <svg className="animate-spin h-4 w-4 text-slate-400" fill="none" viewBox="0 0 24 24">
                                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                                    </svg>
                                                    A carregar {docentesLabel.toLowerCase()}...
                                                </div>
                                            ) : professores.length === 0 ? (
                                                <div className="w-full border border-red-200 bg-red-50 rounded-xl p-3 text-sm text-red-600 flex items-center gap-2">
                                                    <svg className="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                                    </svg>
                                                    Nenhum {docenteLabel.toLowerCase()} activo. Cadastre primeiro em {docentesLabel}.
                                                </div>
                                            ) : (
                                                <div className="border border-slate-300 rounded-xl bg-white shadow-sm overflow-hidden">
                                                    {formData.professor_ids.length > 0 && (
                                                        <div className="flex flex-wrap gap-1.5 p-3 border-b border-slate-100 bg-slate-50/80">
                                                            {formData.professor_ids.map((id, index) => {
                                                                const prof = professores.find((p) => p.id === id)
                                                                if (!prof) return null
                                                                return (
                                                                    <span
                                                                        key={id}
                                                                        className="inline-flex items-center gap-1 max-w-full rounded-lg bg-primary-50 text-primary-800 border border-primary-100 px-2 py-1 text-xs font-medium"
                                                                    >
                                                                        <span className="truncate">
                                                                            {index === 0 ? '★ ' : ''}
                                                                            {prof.nome_completo}
                                                                        </span>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => toggleProfessorSelection(id)}
                                                                            className="shrink-0 text-primary-500 hover:text-primary-700"
                                                                            aria-label={`Remover ${prof.nome_completo}`}
                                                                        >
                                                                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                                                            </svg>
                                                                        </button>
                                                                    </span>
                                                                )
                                                            })}
                                                        </div>
                                                    )}
                                                    <div
                                                        className="max-h-48 overflow-y-auto divide-y divide-slate-100"
                                                        role="listbox"
                                                        aria-multiselectable="true"
                                                        aria-label={`${docentesLabel} da turma`}
                                                    >
                                                        {professores.map((prof) => {
                                                            const checked = formData.professor_ids.includes(prof.id)
                                                            const isPrimary = formData.professor_ids[0] === prof.id
                                                            return (
                                                                <label
                                                                    key={prof.id}
                                                                    className={`flex items-start gap-3 px-3 py-2.5 cursor-pointer transition-colors ${
                                                                        checked ? 'bg-primary-50/40' : 'hover:bg-slate-50'
                                                                    }`}
                                                                >
                                                                    <input
                                                                        type="checkbox"
                                                                        className="mt-1 w-4 h-4 rounded border-slate-300 text-primary-600 focus:ring-primary-500"
                                                                        checked={checked}
                                                                        onChange={() => toggleProfessorSelection(prof.id)}
                                                                    />
                                                                    <span className="min-w-0 flex-1">
                                                                        <span className="block text-sm font-medium text-slate-800 truncate">
                                                                            {prof.nome_completo}
                                                                            {isPrimary && (
                                                                                <span className="ml-1.5 text-[10px] uppercase tracking-wide text-primary-600 font-semibold">
                                                                                    responsável
                                                                                </span>
                                                                            )}
                                                                        </span>
                                                                        {prof.especialidade && (
                                                                            <span className="block text-xs text-slate-500 truncate">
                                                                                {prof.especialidade}
                                                                            </span>
                                                                        )}
                                                                    </span>
                                                                </label>
                                                            )
                                                        })}
                                                    </div>
                                                </div>
                                            )}

                                            <p className="text-xs text-slate-500 mt-1.5">
                                                {isHigherEd
                                                    ? `Seleccione um ou vários ${docentesLabel.toLowerCase()}. O primeiro fica como responsável administrativo da turma.`
                                                    : regime === 'pluridocencia'
                                                      ? `Seleccione o director e os ${docentesLabel.toLowerCase()} da turma. O primeiro fica como director; a atribuição por disciplina pode afinar-se depois em Detalhes → Disciplinas.`
                                                      : regime === 'monodocencia_coadjuvada'
                                                        ? 'Seleccione o professor titular (primeiro) e, se houver, os coadjuvantes.'
                                                        : `Pode seleccionar um ou vários ${docentesLabel.toLowerCase()}. O primeiro fica como responsável; se seleccionar só um, ele fica em todas as disciplinas.`}
                                            </p>
                                            {formData.professor_ids.length === 0 && !loadingProfessores && !(editMode && loadingTurmaProfessores) && (
                                                <p className="text-xs text-amber-600 mt-1">
                                                    Seleccione pelo menos um {docenteLabel.toLowerCase()}.
                                                </p>
                                            )}
                                        </div>
                                    )}

                                    {/* Templates Preview — MED only */}
                                    {isEscola && !isHigherEd && formData.classe && (
                                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                                            <div className="flex items-center justify-between mb-3">
                                                <div className="flex items-center gap-2">
                                                    <svg className="w-5 h-5 text-primary-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6z" />
                                                    </svg>
                                                    <span className="text-sm font-semibold text-slate-700">Templates de Disciplinas</span>
                                                </div>
                                                <label className="flex items-center gap-2 cursor-pointer">
                                                    <input
                                                        type="checkbox"
                                                        checked={applyTemplates}
                                                        onChange={(e) => setApplyTemplates(e.target.checked)}
                                                        className="w-4 h-4 rounded border-slate-300 text-primary-600 focus:ring-primary-500"
                                                    />
                                                    <span className="text-xs font-medium text-slate-600">Aplicar</span>
                                                </label>
                                            </div>

                                            {loadingTemplates ? (
                                                <div className="flex items-center justify-center py-4">
                                                    <svg className="animate-spin h-5 w-5 text-primary-500" fill="none" viewBox="0 0 24 24">
                                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                                    </svg>
                                                    <span className="ml-2 text-sm text-slate-500">Carregando templates...</span>
                                                </div>
                                            ) : availableTemplates.length > 0 ? (
                                                <div className="space-y-2">
                                                    <p className="text-xs text-slate-500 mb-2">
                                                        {editMode
                                                            ? `${availableTemplates.length} disciplina(s) desta classe. As que ainda não estão na turma serão adicionadas:`
                                                            : `${availableTemplates.length} disciplina(s) serão adicionadas automaticamente:`}
                                                    </p>
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {availableTemplates.slice(0, 8).map(t => (
                                                            <span
                                                                key={t.id}
                                                                className="inline-flex items-center px-2 py-1 rounded-md text-xs font-medium bg-white border border-slate-200 text-slate-600"
                                                            >
                                                                {t.nome}
                                                            </span>
                                                        ))}
                                                        {availableTemplates.length > 8 && (
                                                            <span className="inline-flex items-center px-2 py-1 rounded-md text-xs font-medium bg-slate-100 text-slate-500">
                                                                +{availableTemplates.length - 8} mais
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            ) : (
                                                <div className="text-center py-3">
                                                    <p className="text-sm text-slate-500">
                                                        Nenhum template configurado para {formData.classe}
                                                    </p>
                                                    {onNavigate && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setShowModal(false)
                                                                onNavigate('templates')
                                                            }}
                                                            className="text-xs text-primary-600 hover:text-primary-700 font-medium mt-1 hover:underline"
                                                        >
                                                            Configurar templates agora →
                                                        </button>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>

                                <div className="flex gap-3 pt-2">
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="lg"
                                        onClick={() => {
                                            setShowModal(false)
                                            setEditMode(false)
                                            setSelectedTurmaId(null)
                                            setError(null)
                                        }}
                                        className="flex-1"
                                    >
                                        Cancelar
                                    </Button>
                                    <Button
                                        type="submit"
                                        variant="primary"
                                        size="lg"
                                        loading={submitting}
                                        disabled={
                                            isEscola &&
                                            !(editMode && loadingTurmaProfessores) &&
                                            !loadingProfessores &&
                                            formData.professor_ids.length === 0 &&
                                            professores.length > 0
                                        }
                                        className="flex-1 btn-premium shadow-lg shadow-primary-500/20"
                                    >
                                        {editMode ? 'Salvar Alterações' : 'Criar Turma'}
                                    </Button>
                                </div>
                            </form>
                        </CardBody>
                    </Card>
                </div>
            )}

            {/* Confirm Delete Modal */}
            <ConfirmModal
                isOpen={showConfirmDelete}
                onClose={() => {
                    setShowConfirmDelete(false)
                    setTurmaToDelete(null)
                }}
                onConfirm={handleConfirmDelete}
                title="Excluir Turma"
                message={`Tem certeza que deseja excluir esta turma? Todos os ${estudantePlural.toLowerCase()}, notas e dados associados serão removidos permanentemente.`}
                confirmText="Sim, Excluir Turma"
                cancelText="Cancelar"
                variant="danger"
            />
        </div>
    )
}
