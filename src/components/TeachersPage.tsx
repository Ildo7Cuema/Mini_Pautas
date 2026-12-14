/*
component-meta:
  name: TeachersPage
  description: Page for managing teachers/professores
  tokens: [--color-primary, --fs-md, min-h-touch]
  responsive: true
  tested-on: [360x800, 768x1024, 1440x900]
*/

import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabaseClient'
import { Card, CardBody } from './ui/Card'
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
import { FormModal } from './ui/FormModal'
import {
    PersonnelListTools,
    type PersonnelExportFormat,
    type PersonnelSheetColumn,
} from './ui/PersonnelListTools'
import { useAuth } from '../contexts/AuthContext'
import { Professor } from '../types'
import { TempoServicoReformaInfo } from './TempoServicoReformaInfo'
import {
    isHigherEdInstituicao,
    labelDocente,
    labelDocentes,
    labelInstituicao,
    labelUnidadeCurricular,
} from '../utils/tipoInstituicao'
import { readThroughList } from '../offline'
import type { ReadSource } from '../offline/readThrough'
import { OfflineDataNotice, useOfflineWriteGuard } from './offline/OfflineDataNotice'
import { assertTrialAllowance, guardTrialCreate, TrialLimitError } from '../utils/trialMode'
import { HeaderConfig, loadHeaderConfig } from '../utils/headerConfigUtils'
import {
    exportPersonnelSheetPdf,
    sheetAtivo,
    sheetBool,
    sheetDate,
    sheetGenero,
    sheetText,
} from '../utils/personnelSheetPdf'
import { exportPersonnelSheetExcel } from '../utils/personnelSheetExcel'

type TeacherSheetColumn = PersonnelSheetColumn & { get: (prof: Professor) => string }

const TEACHER_SHEET_COLUMNS: TeacherSheetColumn[] = [
    { id: 'nome', label: 'Nome completo', group: 'Pessoal', defaultSelected: true, get: (p) => sheetText(p.nome_completo) },
    { id: 'genero', label: 'Género', group: 'Pessoal', defaultSelected: true, get: (p) => sheetGenero(p.genero) },
    { id: 'nascimento', label: 'Data de nascimento', group: 'Pessoal', get: (p) => sheetDate(p.data_nascimento) },
    { id: 'estado_civil', label: 'Estado civil', group: 'Pessoal', get: (p) => sheetText(p.estado_civil) },
    { id: 'bi', label: 'Nº do BI', group: 'Pessoal', get: (p) => sheetText(p.numero_bi) },
    { id: 'nacionalidade', label: 'Nacionalidade', group: 'Pessoal', get: (p) => sheetText(p.nacionalidade) },
    { id: 'naturalidade', label: 'Naturalidade', group: 'Pessoal', get: (p) => sheetText(p.naturalidade) },
    { id: 'pai', label: 'Nome do pai', group: 'Pessoal', get: (p) => sheetText(p.nome_pai) },
    { id: 'mae', label: 'Nome da mãe', group: 'Pessoal', get: (p) => sheetText(p.nome_mae) },
    { id: 'filhos', label: 'Nº de filhos', group: 'Pessoal', get: (p) => (p.numero_filhos == null ? '' : String(p.numero_filhos)) },
    { id: 'email', label: 'Email', group: 'Contacto', defaultSelected: true, get: (p) => sheetText(p.email) },
    { id: 'telefone', label: 'Telefone', group: 'Contacto', defaultSelected: true, get: (p) => sheetText(p.telefone) },
    { id: 'agente', label: 'Nº de agente', group: 'Profissional', defaultSelected: true, get: (p) => sheetText(p.numero_agente) },
    { id: 'especialidade', label: 'Especialidade', group: 'Profissional', defaultSelected: true, get: (p) => sheetText(p.especialidade) },
    { id: 'grau', label: 'Grau académico', group: 'Profissional', get: (p) => sheetText(p.grau_academico) },
    { id: 'area', label: 'Área de formação', group: 'Profissional', get: (p) => sheetText(p.area_formacao) },
    { id: 'categoria_docente', label: 'Categoria docente', group: 'Profissional', get: (p) => sheetText(p.categoria_docente).replace(/_/g, ' ') },
    { id: 'categoria_laboral', label: 'Categoria laboral', group: 'Profissional', get: (p) => sheetText(p.categoria_laboral) },
    { id: 'inicio', label: 'Início de funções', group: 'Profissional', get: (p) => sheetDate(p.data_inicio_funcoes) },
    { id: 'inss', label: 'Nº segurança social', group: 'Profissional', get: (p) => sheetText(p.numero_seguranca_social) },
    { id: 'formacao_ped', label: 'Formação pedagógica', group: 'Profissional', get: (p) => sheetBool(p.formacao_pedagogica) },
    { id: 'nac_censo', label: 'Nacionalidade (censo)', group: 'Profissional', get: (p) => sheetText(p.nacionalidade_censo) },
    { id: 'interprete', label: 'Intérprete de língua gestual', group: 'Profissional', get: (p) => sheetBool(p.interprete_lingua_gestual) },
    { id: 'sala_dif', label: 'Formação diferenciada', group: 'Profissional', get: (p) => sheetBool(p.formacao_diferenciada_sala) },
    { id: 'dpc', label: 'DPC nos últimos 12 meses', group: 'Profissional', get: (p) => sheetBool(p.participou_dpc_12_meses) },
    { id: 'diploma', label: 'Nº do diploma', group: 'Profissional', get: (p) => sheetText(p.numero_diploma) },
    { id: 'instituicao', label: 'Instituição de formação', group: 'Profissional', get: (p) => sheetText(p.instituicao_formacao) },
    { id: 'ano_conclusao', label: 'Ano de conclusão', group: 'Profissional', get: (p) => (p.ano_conclusao == null ? '' : String(p.ano_conclusao)) },
    { id: 'funcoes', label: 'Funções', group: 'Profissional', get: (p) => (p.funcoes || []).join(', ') },
    { id: 'provincia', label: 'Província', group: 'Endereço e banco', get: (p) => sheetText(p.provincia_residencia) },
    { id: 'municipio', label: 'Município', group: 'Endereço e banco', get: (p) => sheetText(p.municipio_residencia) },
    { id: 'bairro', label: 'Bairro', group: 'Endereço e banco', get: (p) => sheetText(p.bairro_residencia) },
    { id: 'endereco', label: 'Endereço', group: 'Endereço e banco', get: (p) => sheetText(p.endereco_completo) },
    { id: 'iban', label: 'IBAN', group: 'Endereço e banco', get: (p) => sheetText(p.iban) },
    { id: 'banco', label: 'Banco', group: 'Endereço e banco', get: (p) => sheetText(p.banco) },
    { id: 'activo', label: 'Estado', group: 'Situação', defaultSelected: true, get: (p) => sheetAtivo(p.ativo) },
    { id: 'acesso', label: 'Acesso ao sistema', group: 'Situação', get: (p) => (p.user_id ? 'Registado' : 'Pendente') },
]


interface TeachersPageProps {
    onNavigate?: (page: string) => void
    searchQuery?: string
}
export const TeachersPage: React.FC<TeachersPageProps> = ({ onNavigate: _onNavigate, searchQuery = '' }) => {

    const { escolaProfile, secretarioProfile } = useAuth()
    const { isOffline, blockWrite } = useOfflineWriteGuard()
    const escolaId = escolaProfile?.id || secretarioProfile?.escola_id || ''
    const escolaCfg = (escolaProfile?.configuracoes || {}) as Record<string, unknown>
    const isHigherEd = isHigherEdInstituicao(escolaCfg)
    const docenteLabel = labelDocente(escolaCfg)
    const docentesLabel = labelDocentes(escolaCfg)
    const instituicaoLabel = labelInstituicao(escolaCfg)
    const ucLabel = labelUnidadeCurricular(escolaCfg)
    const [professores, setProfessores] = useState<Professor[]>([])
    const [dataSource, setDataSource] = useState<ReadSource | null>(null)
    const [loading, setLoading] = useState(true)
    const [showModal, setShowModal] = useState(false)
    const [showConfirmDelete, setShowConfirmDelete] = useState(false)
    const [editMode, setEditMode] = useState(false)
    const [selectedProfessorId, setSelectedProfessorId] = useState<string | null>(null)
    const [professorToDelete, setProfessorToDelete] = useState<string | null>(null)

    const [activeTab, setActiveTab] = useState<'pessoal' | 'profissional' | 'endereco'>('pessoal')
    const [viewMode, setViewMode] = useEntityViewMode('edugest-view-teachers')
    const [listFilter, setListFilter] = useState('')
    const [headerConfig, setHeaderConfig] = useState<HeaderConfig | null>(null)

    // Form data
    const [formData, setFormData] = useState({
        // Pessoal
        nome_completo: '',
        data_nascimento: '',
        genero: '' as '' | 'M' | 'F',
        estado_civil: '',
        numero_bi: '',
        nome_pai: '',
        nome_mae: '',
        nacionalidade: 'Angolana',
        naturalidade: '',
        numero_filhos: '',

        // Profissional
        email: '',
        telefone: '',
        numero_agente: '',
        categoria_docente: '',
        grau_academico: '',
        formacao_pedagogica: '' as '' | 'sim' | 'nao',
        nacionalidade_censo: '' as '' | 'nacional' | 'estrangeiro',
        formacao_diferenciada_sala: '' as '' | 'sim' | 'nao',
        interprete_lingua_gestual: '' as '' | 'sim' | 'nao',
        participou_dpc_12_meses: '' as '' | 'sim' | 'nao',
        area_formacao: '',
        especialidade: '',
        data_inicio_funcoes: '',
        categoria_laboral: '',
        numero_seguranca_social: '',

        // Endereço e Bancários
        provincia_residencia: '',
        municipio_residencia: '',
        bairro_residencia: '',
        endereco_completo: '',
        iban: '',
        banco: '',
    })

    const [error, setError] = useState<string | null>(null)
    const [success, setSuccess] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)

    useEffect(() => {
        if (escolaId) {
            loadProfessores()
            loadHeaderConfig(escolaId).then(setHeaderConfig).catch(() => setHeaderConfig(null))
        }
    }, [escolaId])

    const optionalTextOrNull = (value: string) => {
        const trimmed = value.trim()
        return trimmed.length ? trimmed : null
    }

    const handleCopyInvite = (professor: Professor) => {
        const origin = window.location.origin
        const inviteLink = `${origin}/register-professor?email=${encodeURIComponent(professor.email)}`

        navigator.clipboard.writeText(inviteLink).then(() => {
            setSuccess('Link de convite copiado para a área de transferência!')
            setTimeout(() => setSuccess(null), 3000)
        }).catch(() => {
            setError('Erro ao copiar link. Tente manualmente.')
        })
    }

    const loadProfessores = async () => {
        if (!escolaId) return

        try {
            setLoading(true)
            setError(null)

            const { data, source } = await readThroughList<Professor>({
                escolaId,
                table: 'professores',
                fetchOnline: async () => {
                    const { data, error } = await supabase
                        .from('professores')
                        .select('*')
                        .eq('escola_id', escolaId)
                        .order('nome_completo', { ascending: true })
                    if (error) throw error
                    return data || []
                },
            })

            setDataSource(source)
            setProfessores(data)
        } catch (err) {
            const errorMessage = err instanceof Error ? err.message : 'Erro ao carregar professores'
            setError(translateError(errorMessage))
        } finally {
            setLoading(false)
        }
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!escolaId) return

        setError(null)
        setSuccess(null)
        setSubmitting(true)

        try {
            // Validate required fields
            if (!formData.nome_completo) {
                throw new Error('Nome é obrigatório')
            }

            const professorData = {
                // Pessoal
                nome_completo: formData.nome_completo.trim(),
                data_nascimento: optionalTextOrNull(formData.data_nascimento),
                genero: optionalTextOrNull(formData.genero),
                estado_civil: optionalTextOrNull(formData.estado_civil),
                numero_bi: optionalTextOrNull(formData.numero_bi),
                nome_pai: optionalTextOrNull(formData.nome_pai),
                nome_mae: optionalTextOrNull(formData.nome_mae),
                nacionalidade: optionalTextOrNull(formData.nacionalidade),
                naturalidade: optionalTextOrNull(formData.naturalidade),
                numero_filhos: formData.numero_filhos === ''
                    ? 0
                    : Math.max(0, Math.min(20, parseInt(formData.numero_filhos, 10) || 0)),

                // Profissional
                email: formData.email.trim(),
                telefone: optionalTextOrNull(formData.telefone),
                numero_agente: optionalTextOrNull(formData.numero_agente),
                categoria_docente: optionalTextOrNull(formData.categoria_docente),
                grau_academico: optionalTextOrNull(formData.grau_academico),
                formacao_pedagogica:
                    formData.formacao_pedagogica === 'sim' ? true
                        : formData.formacao_pedagogica === 'nao' ? false
                            : null,
                nacionalidade_censo: optionalTextOrNull(formData.nacionalidade_censo),
                formacao_diferenciada_sala:
                    formData.formacao_diferenciada_sala === 'sim' ? true
                        : formData.formacao_diferenciada_sala === 'nao' ? false
                            : null,
                interprete_lingua_gestual:
                    formData.interprete_lingua_gestual === 'sim' ? true
                        : formData.interprete_lingua_gestual === 'nao' ? false
                            : null,
                // participou_dpc_12_meses omitted until column exists in remote schema
                area_formacao: optionalTextOrNull(formData.area_formacao),
                especialidade: optionalTextOrNull(formData.especialidade),
                data_inicio_funcoes: optionalTextOrNull(formData.data_inicio_funcoes),
                categoria_laboral: optionalTextOrNull(formData.categoria_laboral),
                numero_seguranca_social: optionalTextOrNull(formData.numero_seguranca_social),

                // Endereço e Bancários
                provincia_residencia: optionalTextOrNull(formData.provincia_residencia),
                municipio_residencia: optionalTextOrNull(formData.municipio_residencia),
                bairro_residencia: optionalTextOrNull(formData.bairro_residencia),
                endereco_completo: optionalTextOrNull(formData.endereco_completo),
                iban: optionalTextOrNull(formData.iban),
                banco: optionalTextOrNull(formData.banco),
            }

            if (editMode && selectedProfessorId) {
                // Update existing professor
                const { error: updateError } = await supabase
                    .from('professores')
                    .update(professorData)
                    .eq('id', selectedProfessorId)

                if (updateError) throw updateError
                setSuccess('Professor atualizado com sucesso!')
            } else {
                await assertTrialAllowance({
                    escolaId,
                    kind: 'professor',
                    configuracoes: escolaCfg,
                })
                // Create new professor
                const { error: insertError } = await supabase
                    .from('professores')
                    .insert({
                        escola_id: escolaId,
                        ativo: true,
                        funcoes: ['Docente'],
                        ...professorData
                    })

                if (insertError) {
                    throw insertError
                }

                setSuccess('Professor cadastrado com sucesso!')
            }

            setShowModal(false)
            resetForm()
            loadProfessores()
        } catch (err) {
            console.error('Erro ao salvar professor:', err)
            if (err instanceof TrialLimitError) {
                setError(err.message)
            } else {
                const errorMessage = err instanceof Error ? err.message : 'Erro ao salvar professor'
                setError(translateError(errorMessage))
            }
        } finally {
            setSubmitting(false)
        }
    }

    const resetForm = () => {
        setEditMode(false)
        setSelectedProfessorId(null)
        setActiveTab('pessoal')
        setFormData({
            nome_completo: '',
            data_nascimento: '',
            genero: '',
            estado_civil: '',
            numero_bi: '',
            nome_pai: '',
            nome_mae: '',
            nacionalidade: 'Angolana',
            naturalidade: '',
            numero_filhos: '',
            email: '',
            telefone: '',
            numero_agente: '',
            categoria_docente: '',
            grau_academico: '',
            formacao_pedagogica: '',
            nacionalidade_censo: '',
            formacao_diferenciada_sala: '',
            interprete_lingua_gestual: '',
            participou_dpc_12_meses: '',
            area_formacao: '',
            especialidade: '',
            data_inicio_funcoes: '',
            categoria_laboral: '',
            numero_seguranca_social: '',
            provincia_residencia: '',
            municipio_residencia: '',
            bairro_residencia: '',
            endereco_completo: '',
            iban: '',
            banco: '',
        })
    }

    const handleEdit = (professor: Professor) => {
        setEditMode(true)
        setSelectedProfessorId(professor.id)
        setFormData({
            nome_completo: professor.nome_completo,
            data_nascimento: professor.data_nascimento || '',
            genero: professor.genero || '',
            estado_civil: professor.estado_civil || '',
            numero_bi: professor.numero_bi || '',
            nome_pai: professor.nome_pai || '',
            nome_mae: professor.nome_mae || '',
            nacionalidade: professor.nacionalidade || 'Angolana',
            naturalidade: professor.naturalidade || '',
            numero_filhos: professor.numero_filhos != null ? String(professor.numero_filhos) : '',
            email: professor.email,
            telefone: professor.telefone || '',
            numero_agente: professor.numero_agente || '',
            categoria_docente: professor.categoria_docente || '',
            grau_academico: professor.grau_academico || '',
            formacao_pedagogica:
                professor.formacao_pedagogica === true ? 'sim'
                    : professor.formacao_pedagogica === false ? 'nao'
                        : '',
            nacionalidade_censo: professor.nacionalidade_censo || '',
            formacao_diferenciada_sala:
                professor.formacao_diferenciada_sala === true ? 'sim'
                    : professor.formacao_diferenciada_sala === false ? 'nao'
                        : '',
            interprete_lingua_gestual:
                professor.interprete_lingua_gestual === true ? 'sim'
                    : professor.interprete_lingua_gestual === false ? 'nao'
                        : '',
            participou_dpc_12_meses:
                professor.participou_dpc_12_meses === true ? 'sim'
                    : professor.participou_dpc_12_meses === false ? 'nao'
                        : '',
            area_formacao: professor.area_formacao || '',
            especialidade: professor.especialidade || '',
            data_inicio_funcoes: professor.data_inicio_funcoes || '',
            categoria_laboral: professor.categoria_laboral || '',
            numero_seguranca_social: professor.numero_seguranca_social || '',
            provincia_residencia: professor.provincia_residencia || '',
            municipio_residencia: professor.municipio_residencia || '',
            bairro_residencia: professor.bairro_residencia || '',
            endereco_completo: professor.endereco_completo || '',
            iban: professor.iban || '',
            banco: professor.banco || '',
        })
        setShowModal(true)
    }

    const handleDeleteClick = (id: string) => {
        setProfessorToDelete(id)
        setShowConfirmDelete(true)
    }

    const handleConfirmDelete = async () => {
        if (!professorToDelete) return

        try {
            const { error } = await supabase
                .from('professores')
                .delete()
                .eq('id', professorToDelete)

            if (error) throw error

            setSuccess('Professor removido com sucesso!')
            setShowConfirmDelete(false)
            setProfessorToDelete(null)
            loadProfessores()
        } catch (err) {
            const errorMessage = err instanceof Error ? err.message : 'Erro ao remover professor'
            setError(translateError(errorMessage))
            setShowConfirmDelete(false)
            setProfessorToDelete(null)
        }
    }

    const matchesTeacherQuery = (prof: Professor, query: string) => {
        if (!query) return true
        const haystack = [
            prof.nome_completo,
            prof.email,
            prof.telefone,
            prof.especialidade,
            prof.numero_agente,
            prof.categoria_docente,
            prof.area_formacao,
            prof.grau_academico,
            prof.numero_bi,
            prof.categoria_laboral,
        ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
        return haystack.includes(query)
    }

    const searchFilteredProfessores = professores.filter((prof) =>
        matchesTeacherQuery(prof, searchQuery.trim().toLowerCase()),
    )
    const filteredProfessores =
        viewMode === 'list'
            ? searchFilteredProfessores.filter((prof) =>
                  matchesTeacherQuery(prof, listFilter.trim().toLowerCase()),
              )
            : searchFilteredProfessores

    const handlePrintTeacherList = async (columnIds: string[], format: PersonnelExportFormat) => {
        const cols = TEACHER_SHEET_COLUMNS.filter((column) => columnIds.includes(column.id))
        const nomeIndex = Math.max(0, cols.findIndex((column) => column.id === 'nome'))
        const bits = [`${filteredProfessores.length} ${docentesLabel.toLowerCase()}`]
        if (listFilter.trim()) bits.push(`Filtro: ${listFilter.trim()}`)
        if (searchQuery.trim()) bits.push(`Pesquisa: ${searchQuery.trim()}`)
        const date = new Date().toISOString().slice(0, 10)
        const slug = docentesLabel.toLowerCase().replace(/\s+/g, '-')
        const columns = cols.map((column) => column.label)
        const rows = filteredProfessores.map((prof) => cols.map((column) => column.get(prof)))

        if (format === 'excel') {
            exportPersonnelSheetExcel({
                sheetName: `Lista ${docentesLabel}`,
                filename: `lista-${slug}_${date}.xlsx`,
                columns,
                rows,
            })
            setSuccess('Lista exportada em Excel.')
        } else {
            await exportPersonnelSheetPdf({
                title: `LISTA DE ${docentesLabel.toUpperCase()}`,
                filename: `lista-${slug}_${date}.pdf`,
                columns,
                rows,
                headerConfig,
                escola: escolaProfile
                    ? {
                          nome: escolaProfile.nome,
                          provincia: escolaProfile.provincia,
                          municipio: escolaProfile.municipio,
                      }
                    : undefined,
                subtitle: bits.join('  ·  '),
                repeatDataColumn: nomeIndex,
            })
            setSuccess('Lista exportada em PDF.')
        }
        setTimeout(() => setSuccess(null), 3000)
    }

    if (loading) {
        return (
            <div className="space-y-6 animate-fade-in pb-24 md:pb-6">
                {/* Header Skeleton */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <div className="skeleton w-12 h-12 rounded-xl"></div>
                        <div>
                            <div className="skeleton h-7 w-32 mb-2 rounded-lg"></div>
                            <div className="skeleton h-4 w-48 rounded"></div>
                        </div>
                    </div>
                    <div className="skeleton h-10 w-36 rounded-xl"></div>
                </div>
                {/* Grid Skeleton */}
                <div className={nativeEntityGridClass}>
                    {[1, 2, 3, 4, 5, 6].map((i) => (
                        <div key={i} className="card p-3.5 lg:p-4 overflow-hidden">
                            <div className="flex items-center gap-3 lg:hidden">
                                <div className="skeleton w-11 h-11 rounded-2xl shrink-0"></div>
                                <div className="flex-1 min-w-0">
                                    <div className="skeleton h-4 w-28 mb-2 rounded"></div>
                                    <div className="skeleton h-3 w-36 rounded"></div>
                                </div>
                                <div className="skeleton h-8 w-16 rounded-lg shrink-0"></div>
                            </div>
                            <div className="hidden lg:block">
                                <div className="flex items-start gap-3 mb-4">
                                    <div className="skeleton w-12 h-12 rounded-xl"></div>
                                    <div className="flex-1">
                                        <div className="skeleton h-5 w-32 mb-2 rounded"></div>
                                        <div className="skeleton h-3 w-40 rounded"></div>
                                    </div>
                                </div>
                                <div className="space-y-2 mb-4">
                                    <div className="skeleton h-10 w-full rounded-lg"></div>
                                    <div className="skeleton h-10 w-full rounded-lg"></div>
                                </div>
                                <div className="flex gap-2">
                                    <div className="skeleton h-10 flex-1 rounded-xl"></div>
                                    <div className="skeleton h-10 w-10 rounded-xl"></div>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        )
    }

    return (
        <div className="space-y-4 md:space-y-6 pb-24 md:pb-6">
            {/* Header */}
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-4">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 md:w-12 md:h-12 bg-gradient-to-br from-blue-500 to-blue-600 rounded-xl flex items-center justify-center shadow-md shadow-blue-500/25 shrink-0">
                        <Icons.User className="w-5 h-5 md:w-6 md:h-6 text-white" />
                    </div>
                    <div className="min-w-0">
                        <h2 className="text-xl md:text-2xl font-bold text-slate-900 truncate">{docentesLabel}</h2>
                        <p className="text-sm text-slate-500 leading-snug">
                            {isHigherEd
                                ? `Gira o corpo de ${docentesLabel.toLowerCase()} d${instituicaoLabel === 'Instituição' ? 'a' : 'o'} ${instituicaoLabel.toLowerCase()}`
                                : 'Gerencie o corpo docente da escola'}
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-2 w-full md:w-auto">
                    <EntityViewToggle value={viewMode} onChange={setViewMode} />
                    <button
                        onClick={() => {
                            void (async () => {
                                const blocked = blockWrite('adicionar professores')
                                if (blocked) {
                                    setError(blocked)
                                    return
                                }
                                if (escolaId) {
                                    const allowed = await guardTrialCreate(escolaId, 'professor', escolaCfg)
                                    if (!allowed) {
                                        setError(
                                            'Limite do modo teste: não pode cadastrar mais professores. Adquira uma assinatura.',
                                        )
                                        return
                                    }
                                }
                                resetForm()
                                setShowModal(true)
                            })()
                        }}
                        title={isOffline ? 'Disponível apenas com Internet' : undefined}
                        className="flex items-center justify-center gap-2 px-4 h-10 md:px-5 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-medium rounded-xl transition-all duration-200 shadow-md shadow-blue-500/25 touch-feedback flex-1 md:flex-none md:w-auto"
                    >
                        <Icons.UserPlus className="!w-4 !h-4" />
                        <span>Novo {docenteLabel}</span>
                    </button>
                </div>
            </div>

            <OfflineDataNotice
                source={dataSource}
                entityLabel="professores"
                emptyLocal={Boolean(dataSource === 'local' && professores.length === 0)}
            />

            {/* Messages */}
            {success && (
                <div className="alert alert-success animate-slide-down">
                    <Icons.Check />
                    <span className="ml-2 text-sm">{success}</span>
                </div>
            )}

            {error && (
                <div className="alert alert-error animate-slide-down">
                    <span className="ml-2 text-sm">{error}</span>
                </div>
            )}

            {viewMode === 'list' && professores.length > 0 && (
                <PersonnelListTools
                    filter={listFilter}
                    onFilterChange={setListFilter}
                    placeholder={`Filtrar ${docentesLabel.toLowerCase()} por nome, contacto, especialidade…`}
                    resultCount={filteredProfessores.length}
                    columns={TEACHER_SHEET_COLUMNS}
                    storageKey="edugest-print-teachers"
                    accent="blue"
                    onExport={handlePrintTeacherList}
                />
            )}

            {/* Empty State */}
            {!loading && filteredProfessores.length === 0 && !error ? (
                <Card>
                    <CardBody className="text-center py-12 md:py-16 px-6">
                        <div className="w-20 h-20 bg-gradient-to-br from-slate-100 to-slate-200 rounded-2xl flex items-center justify-center mx-auto mb-6">
                            <Icons.User className="w-10 h-10 text-slate-400" />
                        </div>
                        <h3 className="text-lg md:text-xl font-semibold text-slate-900 mb-2">
                            {searchQuery || (viewMode === 'list' && listFilter) ? 'Nenhum professor encontrado' : 'Nenhum professor cadastrado'}
                        </h3>
                        <p className="text-sm text-slate-500 mb-6 max-w-sm mx-auto">
                            {searchQuery || (viewMode === 'list' && listFilter) ? 'Tente pesquisar com outros termos' : 'Cadastre os professores para vinculá-los às turmas e disciplinas'}
                        </p>
                        {!searchQuery && !(viewMode === 'list' && listFilter) && (
                            <button
                                onClick={() => {
                                    void (async () => {
                                        if (escolaId) {
                                            const allowed = await guardTrialCreate(
                                                escolaId,
                                                'professor',
                                                escolaCfg,
                                            )
                                            if (!allowed) {
                                                setError(
                                                    'Limite do modo teste: não pode cadastrar mais professores. Adquira uma assinatura.',
                                                )
                                                return
                                            }
                                        }
                                        setShowModal(true)
                                    })()
                                }}
                                className="inline-flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white font-medium rounded-xl transition-all duration-200 shadow-md shadow-blue-500/25 min-h-touch touch-feedback"
                            >
                                <Icons.UserPlus className="w-5 h-5" />
                                Cadastrar Professor
                            </button>
                        )}
                    </CardBody>
                </Card>
            ) : viewMode === 'list' ? (
                <div className={nativeEntityListClass}>
                    <div className="md:hidden divide-y divide-slate-100">
                        {filteredProfessores.map((prof) => (
                            <div key={prof.id} className="px-3.5 py-3">
                                <NativeListRow
                                    avatar={
                                        <NativeAvatar tone="slate">
                                            {prof.nome_completo.charAt(0).toUpperCase()}
                                        </NativeAvatar>
                                    }
                                    title={prof.nome_completo}
                                    subtitle={
                                        <>
                                            <span className={prof.ativo ? 'text-green-600' : 'text-red-600'}>
                                                {prof.ativo ? 'Ativo' : 'Inativo'}
                                            </span>
                                            <span className="text-slate-300 mx-1">·</span>
                                            <span>{prof.user_id ? 'Registado' : 'Pendente'}</span>
                                            {prof.especialidade ? (
                                                <>
                                                    <span className="text-slate-300 mx-1">·</span>
                                                    <span>{prof.especialidade}</span>
                                                </>
                                            ) : null}
                                        </>
                                    }
                                    onOpen={() => handleEdit(prof)}
                                    openLabel={`Editar ${prof.nome_completo}`}
                                    actions={
                                        <>
                                            {!prof.user_id && (
                                                <NativeIconButton
                                                    onClick={() => handleCopyInvite(prof)}
                                                    label="Copiar link de convite"
                                                    variant="primary"
                                                >
                                                    <Icons.Link className="w-4 h-4" />
                                                </NativeIconButton>
                                            )}
                                            <NativeIconButton
                                                onClick={() => handleDeleteClick(prof.id)}
                                                label="Excluir"
                                                variant="danger"
                                            >
                                                <Icons.Trash className="w-4 h-4" />
                                            </NativeIconButton>
                                        </>
                                    }
                                />
                            </div>
                        ))}
                    </div>
                    <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-sm text-left">
                            <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-slate-500 border-b border-slate-100">
                                <tr>
                                    <th className="px-4 py-3 font-semibold">Nome</th>
                                    <th className="px-4 py-3 font-semibold">Contacto</th>
                                    <th className="px-4 py-3 font-semibold">Estado</th>
                                    <th className="px-4 py-3 font-semibold">Especialidade</th>
                                    <th className="px-4 py-3 font-semibold text-right">Acções</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filteredProfessores.map((prof) => (
                                    <tr key={prof.id} className="hover:bg-slate-50/70">
                                        <td className="px-4 py-3">
                                            <button
                                                type="button"
                                                onClick={() => handleEdit(prof)}
                                                className="flex items-center gap-3 min-w-0 text-left touch-feedback rounded-xl"
                                            >
                                                <NativeAvatar tone="slate">
                                                    {prof.nome_completo.charAt(0).toUpperCase()}
                                                </NativeAvatar>
                                                <span className="font-semibold text-slate-900 truncate">{prof.nome_completo}</span>
                                            </button>
                                        </td>
                                        <td className="px-4 py-3 text-slate-600">
                                            <div className="truncate max-w-[16rem]">{prof.email || '—'}</div>
                                            {prof.telefone ? (
                                                <div className="text-xs text-slate-400 mt-0.5">{prof.telefone}</div>
                                            ) : null}
                                        </td>
                                        <td className="px-4 py-3">
                                            <div className="flex flex-wrap gap-1">
                                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${prof.ativo ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                                                    {prof.ativo ? 'Ativo' : 'Inativo'}
                                                </span>
                                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${prof.user_id ? 'bg-blue-100 text-blue-700' : 'bg-amber-100 text-amber-700'}`}>
                                                    {prof.user_id ? 'Registado' : 'Pendente'}
                                                </span>
                                            </div>
                                        </td>
                                        <td className="px-4 py-3 text-slate-600 truncate max-w-[12rem]">
                                            {prof.especialidade || '—'}
                                        </td>
                                        <td className="px-4 py-3">
                                            <div className="flex items-center justify-end">
                                                {!prof.user_id && (
                                                    <NativeIconButton
                                                        onClick={() => handleCopyInvite(prof)}
                                                        label="Copiar link de convite"
                                                        variant="primary"
                                                    >
                                                        <Icons.Link className="w-4 h-4" />
                                                    </NativeIconButton>
                                                )}
                                                <NativeIconButton
                                                    onClick={() => handleEdit(prof)}
                                                    label="Editar"
                                                >
                                                    <Icons.Edit className="w-4 h-4" />
                                                </NativeIconButton>
                                                <NativeIconButton
                                                    onClick={() => handleDeleteClick(prof.id)}
                                                    label="Excluir"
                                                    variant="danger"
                                                >
                                                    <Icons.Trash className="w-4 h-4" />
                                                </NativeIconButton>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            ) : (
                <div className={nativeEntityGridClass}>
                    {filteredProfessores.map((prof) => (
                        <Card key={prof.id} className={nativeEntityCardClass}>
                            <CardBody className="p-3.5 lg:p-4 min-w-0">
                                {/* Mobile / tablet — list row nativa */}
                                <div className="lg:hidden">
                                    <NativeListRow
                                        avatar={
                                            <NativeAvatar tone="slate">
                                                {prof.nome_completo.charAt(0).toUpperCase()}
                                            </NativeAvatar>
                                        }
                                        title={prof.nome_completo}
                                        subtitle={
                                            <>
                                                <span className={prof.ativo ? 'text-green-600' : 'text-red-600'}>
                                                    {prof.ativo ? 'Ativo' : 'Inativo'}
                                                </span>
                                                <span className="text-slate-300 mx-1">·</span>
                                                <span>{prof.user_id ? 'Registado' : 'Pendente'}</span>
                                                {prof.especialidade ? (
                                                    <>
                                                        <span className="text-slate-300 mx-1">·</span>
                                                        <span>{prof.especialidade}</span>
                                                    </>
                                                ) : null}
                                            </>
                                        }
                                        onOpen={() => handleEdit(prof)}
                                        openLabel={`Editar ${prof.nome_completo}`}
                                        actions={
                                            <>
                                                {!prof.user_id && (
                                                    <NativeIconButton
                                                        onClick={() => handleCopyInvite(prof)}
                                                        label="Copiar link de convite"
                                                        variant="primary"
                                                    >
                                                        <Icons.Link className="w-4 h-4" />
                                                    </NativeIconButton>
                                                )}
                                                <NativeIconButton
                                                    onClick={() => handleDeleteClick(prof.id)}
                                                    label="Excluir"
                                                    variant="danger"
                                                >
                                                    <Icons.Trash className="w-4 h-4" />
                                                </NativeIconButton>
                                            </>
                                        }
                                    />
                                </div>

                                {/* Desktop — card clássico */}
                                <div className="hidden lg:block">
                                    <div className="flex items-start gap-3 mb-4">
                                        <div className="w-12 h-12 bg-gradient-to-br from-slate-100 to-slate-200 rounded-xl flex items-center justify-center text-lg font-bold text-slate-600 flex-shrink-0">
                                            {prof.nome_completo.charAt(0).toUpperCase()}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <h3 className="text-base font-semibold text-slate-900 truncate">{prof.nome_completo}</h3>
                                            <p className="text-xs text-slate-500 truncate">{prof.email}</p>
                                            <div className="flex items-center gap-1.5 mt-1.5">
                                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${prof.ativo ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                                                    {prof.ativo ? 'Ativo' : 'Inativo'}
                                                </span>
                                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${prof.user_id ? 'bg-blue-100 text-blue-700' : 'bg-amber-100 text-amber-700'}`}>
                                                    {prof.user_id ? 'Registado' : 'Pendente'}
                                                </span>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="space-y-2 mb-4">
                                        {prof.categoria_docente && (
                                            <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 rounded-lg">
                                                <Icons.Award className="w-4 h-4 text-amber-500 flex-shrink-0" />
                                                <span className="text-sm text-slate-700 truncate">{prof.categoria_docente.replace(/_/g, ' ')}</span>
                                            </div>
                                        )}
                                        {prof.especialidade && (
                                            <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 rounded-lg">
                                                <svg className="w-4 h-4 text-purple-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                                                </svg>
                                                <span className="text-sm text-slate-700 truncate">{prof.especialidade}</span>
                                            </div>
                                        )}
                                        {prof.telefone && (
                                            <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 rounded-lg">
                                                <Icons.Phone className="w-4 h-4 text-blue-500 flex-shrink-0" />
                                                <span className="text-sm text-slate-700">{prof.telefone}</span>
                                            </div>
                                        )}
                                        {prof.numero_agente && (
                                            <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 rounded-lg">
                                                <svg className="w-4 h-4 text-green-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V8a2 2 0 00-2-2h-5m-4 0V5a2 2 0 114 0v1m-4 0a2 2 0 104 0m-5 8a2 2 0 100-4 2 2 0 000 4zm0 0c1.306 0 2.417.835 2.83 2M9 14a3.001 3.001 0 00-2.83 2M15 11h3m-3 4h2" />
                                                </svg>
                                                <span className="text-sm text-slate-700">Nº {prof.numero_agente}</span>
                                            </div>
                                        )}
                                        <TempoServicoReformaInfo
                                            dataNascimento={prof.data_nascimento}
                                            dataInicioServico={prof.data_inicio_funcoes}
                                            genero={prof.genero}
                                            numeroFilhos={prof.numero_filhos}
                                            variant="compact"
                                        />
                                    </div>

                                    <div className="flex gap-2 pt-3 border-t border-slate-100">
                                        <button
                                            onClick={() => handleEdit(prof)}
                                            className="flex-1 flex items-center justify-center gap-2 px-3 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium rounded-xl transition-all duration-200 touch-feedback min-h-touch"
                                        >
                                            <Icons.Edit className="w-4 h-4" />
                                            <span>Editar</span>
                                        </button>

                                        {!prof.user_id && (
                                            <button
                                                onClick={() => handleCopyInvite(prof)}
                                                className="flex items-center justify-center px-3 py-2.5 bg-blue-100 hover:bg-blue-200 text-blue-700 rounded-xl transition-all duration-200 touch-feedback min-h-touch"
                                                title="Copiar link de convite"
                                            >
                                                <Icons.Link className="w-4 h-4" />
                                            </button>
                                        )}

                                        <button
                                            onClick={() => handleDeleteClick(prof.id)}
                                            className="flex items-center justify-center px-3 py-2.5 bg-red-100 hover:bg-red-200 text-red-700 rounded-xl transition-all duration-200 touch-feedback min-h-touch"
                                        >
                                            <Icons.Trash className="w-4 h-4" />
                                        </button>
                                    </div>
                                </div>
                            </CardBody>
                        </Card>
                    ))}
                </div>
            )}

            <FormModal
                isOpen={showModal}
                onClose={() => {
                    setShowModal(false)
                    resetForm()
                }}
                title={editMode ? `Editar ${docenteLabel}` : `Novo ${docenteLabel}`}
                subtitle={editMode ? 'Actualize os dados do docente' : 'Preencha os dados para cadastrar'}
                icon={editMode ? <Icons.Edit /> : <Icons.UserPlus />}
                accent="blue"
                size="lg"
                busy={submitting}
            >
                            <div className="flex border-b border-slate-100 px-1">
                                <button
                                    type="button"
                                    className={`flex-1 py-2.5 text-sm font-medium border-b-2 transition-colors ${activeTab === 'pessoal' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
                                    onClick={() => setActiveTab('pessoal')}
                                >
                                    Pessoal
                                </button>
                                <button
                                    type="button"
                                    className={`flex-1 py-2.5 text-sm font-medium border-b-2 transition-colors ${activeTab === 'profissional' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
                                    onClick={() => setActiveTab('profissional')}
                                >
                                    Profissional
                                </button>
                                <button
                                    type="button"
                                    className={`flex-1 py-2.5 text-sm font-medium border-b-2 transition-colors ${activeTab === 'endereco' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
                                    onClick={() => setActiveTab('endereco')}
                                >
                                    Endereço
                                </button>
                            </div>

                            <form onSubmit={handleSubmit} className="px-5 py-4 space-y-3.5">
                                {activeTab === 'pessoal' && (
                                    <div className="space-y-4 animate-fade-in">
                                        <Input
                                            label="Nome Completo *"
                                            type="text"
                                            value={formData.nome_completo}
                                            onChange={(e) => setFormData({ ...formData, nome_completo: e.target.value })}
                                            placeholder="Ex: João da Silva"
                                            required
                                        />

                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <Input
                                                label="Data de Nascimento"
                                                type="date"
                                                value={formData.data_nascimento}
                                                onChange={(e) => setFormData({ ...formData, data_nascimento: e.target.value })}
                                            />
                                            <div>
                                                <label className="form-label">Género *</label>
                                                <select
                                                    value={formData.genero}
                                                    onChange={(e) => setFormData({ ...formData, genero: e.target.value as '' | 'M' | 'F' })}
                                                    className="form-input min-h-touch"
                                                    required
                                                >
                                                    <option value="">Selecione</option>
                                                    <option value="M">Masculino</option>
                                                    <option value="F">Feminino</option>
                                                </select>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <Input
                                                label="Número do BI"
                                                type="text"
                                                value={formData.numero_bi}
                                                onChange={(e) => setFormData({ ...formData, numero_bi: e.target.value })}
                                                placeholder="000000000PO000"
                                            />
                                            <div>
                                                <label className="form-label">Estado Civil</label>
                                                <select
                                                    value={formData.estado_civil}
                                                    onChange={(e) => setFormData({ ...formData, estado_civil: e.target.value })}
                                                    className="form-input min-h-touch"
                                                >
                                                    <option value="">Selecione</option>
                                                    <option value="Solteiro">Solteiro(a)</option>
                                                    <option value="Casado">Casado(a)</option>
                                                    <option value="Divorciado">Divorciado(a)</option>
                                                    <option value="Viúvo">Viúvo(a)</option>
                                                    <option value="União de Facto">União de Facto</option>
                                                </select>
                                            </div>
                                        </div>

                                        <Input
                                            label="Nome do Pai"
                                            type="text"
                                            value={formData.nome_pai}
                                            onChange={(e) => setFormData({ ...formData, nome_pai: e.target.value })}
                                            placeholder="Nome completo do pai"
                                        />
                                        <Input
                                            label="Nome da Mãe"
                                            type="text"
                                            value={formData.nome_mae}
                                            onChange={(e) => setFormData({ ...formData, nome_mae: e.target.value })}
                                            placeholder="Nome completo da mãe"
                                        />

                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <Input
                                                label="Nacionalidade"
                                                type="text"
                                                value={formData.nacionalidade}
                                                onChange={(e) => setFormData({ ...formData, nacionalidade: e.target.value })}
                                            />
                                            <Input
                                                label="Naturalidade"
                                                type="text"
                                                value={formData.naturalidade}
                                                onChange={(e) => setFormData({ ...formData, naturalidade: e.target.value })}
                                                placeholder="Província de nascimento"
                                            />
                                        </div>

                                        {formData.genero === 'F' && (
                                            <Input
                                                label="N.º de filhos (redução idade reforma — DP 299/20)"
                                                type="number"
                                                min={0}
                                                max={20}
                                                value={formData.numero_filhos}
                                                onChange={(e) => setFormData({ ...formData, numero_filhos: e.target.value })}
                                                placeholder="0"
                                            />
                                        )}

                                        <TempoServicoReformaInfo
                                            dataNascimento={formData.data_nascimento}
                                            dataInicioServico={formData.data_inicio_funcoes}
                                            genero={formData.genero}
                                            numeroFilhos={formData.numero_filhos === '' ? 0 : parseInt(formData.numero_filhos, 10) || 0}
                                            variant="detail"
                                        />
                                    </div>
                                )}

                                {activeTab === 'profissional' && (
                                    <div className="space-y-4 animate-fade-in">
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <div>
                                                <label className="form-label">Categoria Docente</label>
                                                <select
                                                    value={formData.categoria_docente}
                                                    onChange={(e) => setFormData({ ...formData, categoria_docente: e.target.value })}
                                                    className="form-input min-h-touch"
                                                >
                                                    <option value="">Selecione</option>
                                                    <option value="PROFESSOR_TITULAR">Professor Titular</option>
                                                    <option value="PROFESSOR_AUXILIAR">Professor Auxiliar</option>
                                                    <option value="PROFESSOR_ESTAGIARIO">Professor Estagiário</option>
                                                    <option value="PROFESSOR_CONTRATADO">Professor Contratado</option>
                                                    <option value="MONITOR">Monitor</option>
                                                </select>
                                            </div>
                                            <div>
                                                <label className="form-label">Categoria Laboral</label>
                                                <select
                                                    value={formData.categoria_laboral}
                                                    onChange={(e) => setFormData({ ...formData, categoria_laboral: e.target.value })}
                                                    className="form-input min-h-touch"
                                                >
                                                    <option value="">Selecione</option>
                                                    <option value="Quadro Definitivo">Quadro Definitivo</option>
                                                    <option value="Contratado">Contratado</option>
                                                    <option value="Colaborador">Colaborador</option>
                                                </select>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <Input
                                                label="Número de Agente"
                                                type="text"
                                                value={formData.numero_agente}
                                                onChange={(e) => setFormData({ ...formData, numero_agente: e.target.value })}
                                                placeholder="Nº Agente"
                                            />
                                            <Input
                                                label="Número INSS"
                                                type="text"
                                                value={formData.numero_seguranca_social}
                                                onChange={(e) => setFormData({ ...formData, numero_seguranca_social: e.target.value })}
                                                placeholder="Nº Segurança Social"
                                            />
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <Input
                                                label="Email"
                                                type="email"
                                                value={formData.email}
                                                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                                placeholder="email@exemplo.com"
                                                required
                                            />
                                            <Input
                                                label="Telefone"
                                                type="tel"
                                                value={formData.telefone}
                                                onChange={(e) => setFormData({ ...formData, telefone: e.target.value })}
                                                placeholder="+244 9..."
                                            />
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <div>
                                                <label className="form-label">Grau Académico</label>
                                                <select
                                                    value={formData.grau_academico}
                                                    onChange={(e) => setFormData({ ...formData, grau_academico: e.target.value })}
                                                    className="form-input min-h-touch"
                                                >
                                                    <option value="">Selecione</option>
                                                    <option value="DOUTORADO">Doutoramento</option>
                                                    <option value="MESTRADO">Mestrado</option>
                                                    <option value="LICENCIATURA">Licenciatura</option>
                                                    <option value="BACHARELATO">Bacharelato</option>
                                                    <option value="TECNICO_MEDIO">Técnico Médio</option>
                                                    <option value="TECNICO_BASICO">Técnico Básico</option>
                                                    <option value="SEM_FORMACAO">Sem Formação Superior</option>
                                                </select>
                                            </div>
                                            <Input
                                                label="Data Início Funções"
                                                type="date"
                                                value={formData.data_inicio_funcoes}
                                                onChange={(e) => setFormData({ ...formData, data_inicio_funcoes: e.target.value })}
                                            />
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <div>
                                                <label className="form-label">Formação pedagógica (Censo)</label>
                                                <select
                                                    value={formData.formacao_pedagogica}
                                                    onChange={(e) => setFormData({
                                                        ...formData,
                                                        formacao_pedagogica: e.target.value as '' | 'sim' | 'nao',
                                                    })}
                                                    className="form-input min-h-touch"
                                                >
                                                    <option value="">Não indicado</option>
                                                    <option value="sim">Com formação pedagógica</option>
                                                    <option value="nao">Sem formação pedagógica</option>
                                                </select>
                                            </div>
                                            <div>
                                                <label className="form-label">Nacionalidade (Censo)</label>
                                                <select
                                                    value={formData.nacionalidade_censo}
                                                    onChange={(e) => setFormData({
                                                        ...formData,
                                                        nacionalidade_censo: e.target.value as '' | 'nacional' | 'estrangeiro',
                                                    })}
                                                    className="form-input min-h-touch"
                                                >
                                                    <option value="">Não indicado</option>
                                                    <option value="nacional">Nacional</option>
                                                    <option value="estrangeiro">Estrangeiro</option>
                                                </select>
                                            </div>
                                            <div>
                                                <label className="form-label">Formação diferenciada em sala (Censo)</label>
                                                <select
                                                    value={formData.formacao_diferenciada_sala}
                                                    onChange={(e) => setFormData({
                                                        ...formData,
                                                        formacao_diferenciada_sala: e.target.value as '' | 'sim' | 'nao',
                                                    })}
                                                    className="form-input min-h-touch"
                                                >
                                                    <option value="">Não indicado</option>
                                                    <option value="sim">Sim</option>
                                                    <option value="nao">Não</option>
                                                </select>
                                            </div>
                                            <div>
                                                <label className="form-label">Intérprete de Língua Gestual Angolana (Censo)</label>
                                                <select
                                                    value={formData.interprete_lingua_gestual}
                                                    onChange={(e) => setFormData({
                                                        ...formData,
                                                        interprete_lingua_gestual: e.target.value as '' | 'sim' | 'nao',
                                                    })}
                                                    className="form-input min-h-touch"
                                                >
                                                    <option value="">Não indicado</option>
                                                    <option value="sim">Sim</option>
                                                    <option value="nao">Não</option>
                                                </select>
                                            </div>
                                            <div>
                                                <label className="form-label">DPC nos últimos 12 meses (Censo)</label>
                                                <select
                                                    value={formData.participou_dpc_12_meses}
                                                    onChange={(e) => setFormData({
                                                        ...formData,
                                                        participou_dpc_12_meses: e.target.value as '' | 'sim' | 'nao',
                                                    })}
                                                    className="form-input min-h-touch"
                                                >
                                                    <option value="">Não indicado</option>
                                                    <option value="sim">Sim</option>
                                                    <option value="nao">Não</option>
                                                </select>
                                            </div>
                                        </div>

                                        <Input
                                            label="Área de Formação"
                                            type="text"
                                            value={formData.area_formacao}
                                            onChange={(e) => setFormData({ ...formData, area_formacao: e.target.value })}
                                            placeholder="Ex: Matemática"
                                            list="areas-formacao-list"
                                        />
                                        <Input
                                            label={`Especialidade (${ucLabel}s)`}
                                            type="text"
                                            value={formData.especialidade}
                                            onChange={(e) => setFormData({ ...formData, especialidade: e.target.value })}
                                            placeholder="Ex: Matemática, Física"
                                        />
                                    </div>
                                )}

                                {activeTab === 'endereco' && (
                                    <div className="space-y-4 animate-fade-in">
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <Input
                                                label="Província"
                                                type="text"
                                                value={formData.provincia_residencia}
                                                onChange={(e) => setFormData({ ...formData, provincia_residencia: e.target.value })}
                                            />
                                            <Input
                                                label="Município"
                                                type="text"
                                                value={formData.municipio_residencia}
                                                onChange={(e) => setFormData({ ...formData, municipio_residencia: e.target.value })}
                                            />
                                        </div>
                                        <Input
                                            label="Bairro"
                                            type="text"
                                            value={formData.bairro_residencia}
                                            onChange={(e) => setFormData({ ...formData, bairro_residencia: e.target.value })}
                                        />
                                        <Input
                                            label="Endereço Completo"
                                            type="text"
                                            value={formData.endereco_completo}
                                            onChange={(e) => setFormData({ ...formData, endereco_completo: e.target.value })}
                                            placeholder="Rua, Nº Casa, Ponto de ref."
                                        />

                                        <div className="border-t border-slate-100 pt-4 mt-2">
                                            <h4 className="text-sm font-medium text-slate-900 mb-3">Dados Bancários</h4>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                <Input
                                                    label="Banco"
                                                    type="text"
                                                    value={formData.banco}
                                                    onChange={(e) => setFormData({ ...formData, banco: e.target.value })}
                                                    placeholder="Nome do Banco"
                                                />
                                                <Input
                                                    label="IBAN"
                                                    type="text"
                                                    value={formData.iban}
                                                    onChange={(e) => setFormData({ ...formData, iban: e.target.value })}
                                                    placeholder="AO06..."
                                                />
                                            </div>
                                        </div>
                                    </div>
                                )}

                                <div className="flex gap-2.5 pt-4 border-t border-slate-100 mt-2">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setShowModal(false)
                                            resetForm()
                                        }}
                                        className="flex-1 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium rounded-xl transition-all duration-200 touch-feedback min-h-touch"
                                    >
                                        Cancelar
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={submitting}
                                        className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white font-medium rounded-xl transition-all duration-200 shadow-md shadow-blue-500/25 disabled:opacity-50 touch-feedback min-h-touch"
                                    >
                                        {submitting ? (
                                            <>
                                                <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                                </svg>
                                                A guardar...
                                            </>
                                        ) : (
                                            editMode ? 'Salvar' : 'Cadastrar'
                                        )}
                                    </button>
                                </div>
                            </form>
            </FormModal>

            {/* Confirm Delete Modal */}
            <ConfirmModal
                isOpen={showConfirmDelete}
                onClose={() => {
                    setShowConfirmDelete(false)
                    setProfessorToDelete(null)
                }}
                onConfirm={handleConfirmDelete}
                title="Remover Professor?"
                message="Tem certeza que deseja remover este professor? Isso pode afetar turmas e histórico."
                confirmText="Sim, Remover"
                cancelText="Cancelar"
                variant="danger"
            />
        </div>
    )
}
