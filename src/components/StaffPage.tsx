/*
component-meta:
  name: StaffPage
  description: Page for managing school staff (directors, secretariat technicians, support)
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
import { FuncionarioEscola } from '../types'
import { TempoServicoReformaInfo } from './TempoServicoReformaInfo'
import { readThroughList } from '../offline'
import type { ReadSource } from '../offline/readThrough'
import { OfflineDataNotice, useOfflineWriteGuard } from './offline/OfflineDataNotice'
import {
    buildStaffInviteLink,
    formatStaffAccessSummary,
    getAllStaffCargoLabelVariants,
    getStaffAreaLabel,
    getStaffAreaModules,
    getStaffCargoLabel,
    getStaffDepartamentoDefault,
    getStaffSubcategoriasPorCategoria,
    normalizeStaffCargo,
    type StaffLoginCargo,
} from '../utils/staffAccess'
import { isHigherEdInstituicao } from '../utils/tipoInstituicao'
import { assertTrialAllowance, guardTrialCreate, TrialLimitError } from '../utils/trialMode'
import { HeaderConfig, loadHeaderConfig } from '../utils/headerConfigUtils'
import {
    exportPersonnelSheetPdf,
    sheetAtivo,
    sheetDate,
    sheetGenero,
    sheetText,
} from '../utils/personnelSheetPdf'
import { exportPersonnelSheetExcel } from '../utils/personnelSheetExcel'

interface StaffPageProps {
    onNavigate?: (page: string) => void
    searchQuery?: string
}

/** Perfis com acesso de login (role SECRETARIO) vs registo organizacional */
type TipoPerfilStaff =
    | 'DIRECTOR_PEDAGOGICO'
    | 'DIRECTOR_ADMINISTRATIVO'
    | 'TECNICO_SECRETARIA'
    | 'OUTRO'

type StaffSource = 'funcionario' | 'secretario'

interface UnifiedStaffItem {
    id: string
    source: StaffSource
    nome_completo: string
    email: string
    telefone: string
    numero_funcionario: string
    categoria: string
    subcategoria: string
    cargo: string
    departamento: string
    genero?: 'M' | 'F' | ''
    data_nascimento?: string
    nif?: string
    data_admissao?: string
    numero_filhos?: number | null
    ativo: boolean
    user_id?: string | null
    perfilLabel: string
    funcionarioId?: string
    secretarioId?: string
}

type PerfilOption = {
    value: TipoPerfilStaff
    label: string
    area?: string
    modules?: string[]
    hint: string
}

function buildPerfilOptions(configuracoes?: Record<string, unknown> | null): PerfilOption[] {
    return [
        {
            value: 'DIRECTOR_PEDAGOGICO',
            label: getStaffCargoLabel('DIRECTOR_PEDAGOGICO', configuracoes),
            area: getStaffAreaLabel('DIRECTOR_PEDAGOGICO', configuracoes),
            modules: getStaffAreaModules('DIRECTOR_PEDAGOGICO', configuracoes),
            hint: formatStaffAccessSummary('DIRECTOR_PEDAGOGICO', configuracoes),
        },
        {
            value: 'DIRECTOR_ADMINISTRATIVO',
            label: getStaffCargoLabel('DIRECTOR_ADMINISTRATIVO', configuracoes),
            area: getStaffAreaLabel('DIRECTOR_ADMINISTRATIVO', configuracoes),
            modules: getStaffAreaModules('DIRECTOR_ADMINISTRATIVO', configuracoes),
            hint: formatStaffAccessSummary('DIRECTOR_ADMINISTRATIVO', configuracoes),
        },
        {
            value: 'TECNICO_SECRETARIA',
            label: getStaffCargoLabel('TECNICO_SECRETARIA', configuracoes),
            area: getStaffAreaLabel('TECNICO_SECRETARIA', configuracoes),
            modules: getStaffAreaModules('TECNICO_SECRETARIA', configuracoes),
            hint: formatStaffAccessSummary('TECNICO_SECRETARIA', configuracoes),
        },
        {
            value: 'OUTRO',
            label: 'Outro funcionário',
            hint: 'Coordenação, administrativo auxiliar ou apoio (limpeza, segurança, etc.). Sem login.',
        },
    ]
}

function perfilFromSubcategoria(
    subcategoria: string,
    configuracoes?: Record<string, unknown> | null,
): string {
    if (
        subcategoria === 'DIRECTOR_PEDAGOGICO' ||
        subcategoria === 'DIRECTOR_ADMINISTRATIVO' ||
        subcategoria === 'TECNICO_SECRETARIA' ||
        subcategoria === 'SECRETARIO'
    ) {
        const role =
            subcategoria === 'SECRETARIO'
                ? 'TECNICO_SECRETARIA'
                : (subcategoria as StaffLoginCargo)
        return getStaffCargoLabel(role, configuracoes)
    }
    if (subcategoria === 'DIRECTOR_GERAL') {
        if (isHigherEdInstituicao(configuracoes)) {
            const tipo = String(
                (configuracoes as { tipo_instituicao?: string } | null | undefined)?.tipo_instituicao || '',
            ).toUpperCase()
            return tipo === 'CFP' ? 'Director(a) do Centro' : 'Reitor(a) / Director(a)-Geral'
        }
        return 'Subdirector Geral'
    }
    const catalog = getStaffSubcategoriasPorCategoria(configuracoes)
    for (const opts of Object.values(catalog)) {
        const found = opts.find((o) => o.value === subcategoria)
        if (found) return found.label
    }
    return subcategoria
}

/** Um único titular activo por escola para estes cargos de direcção */
const UNIQUE_DIRECTOR_ROLES = ['DIRECTOR_PEDAGOGICO', 'DIRECTOR_ADMINISTRATIVO'] as const
type UniqueDirectorRole = (typeof UNIQUE_DIRECTOR_ROLES)[number]

function isUniqueDirectorRole(role?: string | null): role is UniqueDirectorRole {
    return UNIQUE_DIRECTOR_ROLES.includes(role as UniqueDirectorRole)
}

function itemHoldsDirectorRole(
    item: UnifiedStaffItem,
    role: UniqueDirectorRole,
    configuracoes?: Record<string, unknown> | null,
): boolean {
    if (!item.ativo) return false
    if (item.subcategoria === role) return true
    if (
        item.cargo === role ||
        getAllStaffCargoLabelVariants(role).includes(item.cargo) ||
        item.cargo === getStaffCargoLabel(role, configuracoes)
    ) {
        return true
    }
    return false
}

function resolvePerfilConfig(
    tipo: TipoPerfilStaff,
    configuracoes?: Record<string, unknown> | null,
): {
    categoria: FuncionarioEscola['categoria']
    subcategoria: string
    cargoLabel: string
    cargoCode: string
    hasLoginAccess: boolean
    departamentoDefault: string
} {
    switch (tipo) {
        case 'DIRECTOR_PEDAGOGICO':
            return {
                categoria: 'DIRECAO',
                subcategoria: 'DIRECTOR_PEDAGOGICO',
                cargoLabel: getStaffCargoLabel('DIRECTOR_PEDAGOGICO', configuracoes),
                cargoCode: 'DIRECTOR_PEDAGOGICO',
                hasLoginAccess: true,
                departamentoDefault: getStaffDepartamentoDefault('DIRECTOR_PEDAGOGICO', configuracoes),
            }
        case 'DIRECTOR_ADMINISTRATIVO':
            return {
                categoria: 'DIRECAO',
                subcategoria: 'DIRECTOR_ADMINISTRATIVO',
                cargoLabel: getStaffCargoLabel('DIRECTOR_ADMINISTRATIVO', configuracoes),
                cargoCode: 'DIRECTOR_ADMINISTRATIVO',
                hasLoginAccess: true,
                departamentoDefault: getStaffDepartamentoDefault('DIRECTOR_ADMINISTRATIVO', configuracoes),
            }
        case 'TECNICO_SECRETARIA':
            return {
                categoria: 'ADMINISTRATIVO',
                subcategoria: 'TECNICO_SECRETARIA',
                cargoLabel: getStaffCargoLabel('TECNICO_SECRETARIA', configuracoes),
                cargoCode: 'TECNICO_SECRETARIA',
                hasLoginAccess: true,
                departamentoDefault: getStaffDepartamentoDefault('TECNICO_SECRETARIA', configuracoes),
            }
        default:
            return {
                categoria: 'APOIO',
                subcategoria: '',
                cargoLabel: '',
                cargoCode: '',
                hasLoginAccess: false,
                departamentoDefault: '',
            }
    }
}

type StaffSheetColumn = PersonnelSheetColumn & { get: (item: UnifiedStaffItem) => string }

function staffHasLogin(item: UnifiedStaffItem): boolean {
    return (
        item.subcategoria === 'TECNICO_SECRETARIA' ||
        item.subcategoria === 'SECRETARIO' ||
        item.subcategoria === 'DIRECTOR_PEDAGOGICO' ||
        item.subcategoria === 'DIRECTOR_ADMINISTRATIVO'
    )
}

const STAFF_SHEET_COLUMNS: StaffSheetColumn[] = [
    { id: 'nome', label: 'Nome completo', group: 'Pessoal', defaultSelected: true, get: (p) => sheetText(p.nome_completo) },
    { id: 'genero', label: 'Género', group: 'Pessoal', get: (p) => sheetGenero(p.genero) },
    { id: 'nascimento', label: 'Data de nascimento', group: 'Pessoal', get: (p) => sheetDate(p.data_nascimento) },
    { id: 'nif', label: 'NIF', group: 'Pessoal', get: (p) => sheetText(p.nif) },
    { id: 'filhos', label: 'Nº de filhos', group: 'Pessoal', get: (p) => (p.numero_filhos == null ? '' : String(p.numero_filhos)) },
    { id: 'email', label: 'Email', group: 'Contacto', defaultSelected: true, get: (p) => sheetText(p.email) },
    { id: 'telefone', label: 'Telefone', group: 'Contacto', defaultSelected: true, get: (p) => sheetText(p.telefone) },
    { id: 'perfil', label: 'Perfil', group: 'Profissional', defaultSelected: true, get: (p) => sheetText(p.perfilLabel) },
    { id: 'categoria', label: 'Categoria', group: 'Profissional', defaultSelected: true, get: (p) => sheetText(p.categoria) },
    { id: 'cargo', label: 'Cargo', group: 'Profissional', get: (p) => sheetText(p.cargo) },
    { id: 'departamento', label: 'Departamento', group: 'Profissional', get: (p) => sheetText(p.departamento) },
    { id: 'numero', label: 'Nº de funcionário', group: 'Profissional', defaultSelected: true, get: (p) => sheetText(p.numero_funcionario) },
    { id: 'admissao', label: 'Data de admissão', group: 'Profissional', get: (p) => sheetDate(p.data_admissao) },
    { id: 'activo', label: 'Estado', group: 'Situação', defaultSelected: true, get: (p) => sheetAtivo(p.ativo) },
    { id: 'acesso', label: 'Acesso ao sistema', group: 'Situação', get: (p) => (p.user_id ? 'Registado' : 'Pendente') },
    { id: 'login', label: 'Perfil com login', group: 'Situação', get: (p) => (staffHasLogin(p) ? 'Sim' : 'Não') },
]

export const StaffPage: React.FC<StaffPageProps> = ({ onNavigate: _onNavigate, searchQuery = '' }) => {
    const { escolaProfile } = useAuth()
    const escolaCfg = (escolaProfile?.configuracoes || {}) as Record<string, unknown>
    const perfilOptions = buildPerfilOptions(escolaCfg)
    const subcategoriasPorCategoria = getStaffSubcategoriasPorCategoria(escolaCfg)
    const isHigherEd = isHigherEdInstituicao(escolaCfg)
    const { isOffline, blockWrite } = useOfflineWriteGuard()
    const [staff, setStaff] = useState<UnifiedStaffItem[]>([])
    const [dataSource, setDataSource] = useState<ReadSource | null>(null)
    const [loading, setLoading] = useState(true)
    const [showModal, setShowModal] = useState(false)
    const [showConfirmDelete, setShowConfirmDelete] = useState(false)
    const [editMode, setEditMode] = useState(false)
    const [selectedItem, setSelectedItem] = useState<UnifiedStaffItem | null>(null)
    const [itemToDelete, setItemToDelete] = useState<UnifiedStaffItem | null>(null)
    const [activeTab, setActiveTab] = useState<'pessoal' | 'profissional'>('pessoal')
    const [tipoPerfil, setTipoPerfil] = useState<TipoPerfilStaff>('TECNICO_SECRETARIA')
    const [viewMode, setViewMode] = useEntityViewMode('edugest-view-staff')
    const [listFilter, setListFilter] = useState('')
    const [headerConfig, setHeaderConfig] = useState<HeaderConfig | null>(null)

    const [formData, setFormData] = useState({
        nome_completo: '',
        email: '',
        telefone: '',
        genero: '' as '' | 'M' | 'F',
        data_nascimento: '',
        nif: '',
        numero_funcionario: '',
        categoria: '' as FuncionarioEscola['categoria'] | '',
        subcategoria: '',
        cargo: '',
        departamento: '',
        data_admissao: '',
        numero_filhos: '',
    })

    const parseNumeroFilhos = (value: string) =>
        value === '' ? 0 : Math.max(0, Math.min(20, parseInt(value, 10) || 0))

    const [error, setError] = useState<string | null>(null)
    const [success, setSuccess] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)

    useEffect(() => {
        if (escolaProfile) {
            loadStaff()
            loadHeaderConfig(escolaProfile.id).then(setHeaderConfig).catch(() => setHeaderConfig(null))
        }
    }, [escolaProfile])

    const loadStaff = async () => {
        if (!escolaProfile) return

        try {
            setLoading(true)
            setError(null)

            const [funcRes, secRes] = await Promise.all([
                readThroughList<Record<string, any> & { id: string }>({
                    escolaId: escolaProfile.id,
                    table: 'funcionarios_escola',
                    fetchOnline: async () => {
                        const { data, error } = await supabase
                            .from('funcionarios_escola')
                            .select('*')
                            .eq('escola_id', escolaProfile.id)
                            .order('nome_completo', { ascending: true })
                        if (error) throw error
                        return (data || []) as Array<Record<string, any> & { id: string }>
                    },
                }),
                readThroughList<Record<string, any> & { id: string }>({
                    escolaId: escolaProfile.id,
                    table: 'secretarios',
                    fetchOnline: async () => {
                        const { data, error } = await supabase
                            .from('secretarios')
                            .select('*')
                            .eq('escola_id', escolaProfile.id)
                            .order('nome_completo', { ascending: true })
                        if (error) throw error
                        return (data || []) as Array<Record<string, any> & { id: string }>
                    },
                }),
            ])

            setDataSource(
                funcRes.source === 'local' || secRes.source === 'local' ? 'local' : 'online',
            )

            const secByEmail = new Map(
                (secRes.data || [])
                    .filter((s) => s.email)
                    .map((s) => [String(s.email).toLowerCase(), s])
            )

            const funcionarios: UnifiedStaffItem[] = (funcRes.data || []).map((func) => {
                const linkedSec = func.email ? secByEmail.get(String(func.email).toLowerCase()) : undefined
                const subFromSec = linkedSec?.cargo as string | undefined
                const subcategoria =
                    func.subcategoria === 'SECRETARIO'
                        ? 'TECNICO_SECRETARIA'
                        : (func.subcategoria || subFromSec || 'TECNICO_SECRETARIA')
                return {
                    id: linkedSec?.id || func.id,
                    source: (linkedSec ? 'secretario' : 'funcionario') as StaffSource,
                    nome_completo: func.nome_completo,
                    email: func.email || linkedSec?.email || '',
                    telefone: func.telefone || linkedSec?.telefone || '',
                    numero_funcionario: func.numero_funcionario || linkedSec?.numero_funcionario || '',
                    categoria: func.categoria,
                    subcategoria,
                    cargo: func.cargo || perfilFromSubcategoria(subcategoria, escolaCfg),
                    departamento: func.departamento || '',
                    genero: func.genero || '',
                    data_nascimento: func.data_nascimento || '',
                    nif: func.nif || '',
                    data_admissao: func.data_admissao || '',
                    numero_filhos: func.numero_filhos ?? 0,
                    ativo: linkedSec?.ativo ?? func.ativo,
                    user_id: linkedSec?.user_id ?? func.user_id,
                    perfilLabel: perfilFromSubcategoria(subcategoria, escolaCfg),
                    funcionarioId: func.id,
                    secretarioId: linkedSec?.id,
                }
            })

            const emailsCovered = new Set(
                funcionarios.map((f) => f.email.toLowerCase()).filter(Boolean)
            )

            const secretariosOnly: UnifiedStaffItem[] = (secRes.data || [])
                .filter((sec) => !sec.email || !emailsCovered.has(sec.email.toLowerCase()))
                .map((sec) => {
                    const sub =
                        sec.cargo === 'DIRECTOR_PEDAGOGICO' ||
                        sec.cargo === 'DIRECTOR_ADMINISTRATIVO' ||
                        sec.cargo === 'TECNICO_SECRETARIA'
                            ? sec.cargo
                            : 'TECNICO_SECRETARIA'
                    return {
                        id: sec.id,
                        source: 'secretario' as const,
                        nome_completo: sec.nome_completo,
                        email: sec.email || '',
                        telefone: sec.telefone || '',
                        numero_funcionario: sec.numero_funcionario || '',
                        categoria: sub === 'TECNICO_SECRETARIA' ? 'ADMINISTRATIVO' : 'DIRECAO',
                        subcategoria: sub,
                        cargo: perfilFromSubcategoria(sub, escolaCfg),
                        departamento: '',
                        ativo: sec.ativo,
                        user_id: sec.user_id,
                        perfilLabel: perfilFromSubcategoria(sub, escolaCfg),
                        secretarioId: sec.id,
                    }
                })

            const merged = [...funcionarios, ...secretariosOnly].sort((a, b) =>
                a.nome_completo.localeCompare(b.nome_completo, 'pt')
            )
            setStaff(merged)
        } catch (err) {
            const errorMessage = err instanceof Error ? err.message : 'Erro ao carregar funcionários'
            setError(translateError(errorMessage))
        } finally {
            setLoading(false)
        }
    }

    const applyTipoPerfilToForm = (tipo: TipoPerfilStaff) => {
        setTipoPerfil(tipo)
        if (tipo === 'OUTRO') return
        const cfg = resolvePerfilConfig(tipo, escolaCfg)
        setFormData((prev) => ({
            ...prev,
            categoria: cfg.categoria,
            subcategoria: cfg.subcategoria,
            cargo: cfg.cargoLabel,
            departamento: cfg.departamentoDefault || prev.departamento,
        }))
    }

    /** True se já existe outro titular activo deste cargo (exclui o registo em edição). */
    const isDirectorRoleTaken = (role: UniqueDirectorRole, excludeItem?: UnifiedStaffItem | null): boolean => {
        return staff.some((item) => {
            if (!itemHoldsDirectorRole(item, role, escolaCfg)) return false
            if (!excludeItem) return true
            if (item.id === excludeItem.id) return false
            if (excludeItem.funcionarioId && (item.id === excludeItem.funcionarioId || item.funcionarioId === excludeItem.funcionarioId)) {
                return false
            }
            if (excludeItem.secretarioId && (item.id === excludeItem.secretarioId || item.secretarioId === excludeItem.secretarioId)) {
                return false
            }
            return true
        })
    }

    const assertUniqueDirectorAvailable = async (
        role: string,
        excludeItem?: UnifiedStaffItem | null,
    ) => {
        if (!escolaProfile || !isUniqueDirectorRole(role)) return

        const label = getStaffCargoLabel(role, escolaCfg)

        if (isDirectorRoleTaken(role, excludeItem)) {
            throw new Error(
                `Já existe um ${label} activo nesta escola. Não é permitido cadastro duplicado deste cargo.`,
            )
        }

        // Confirmação na BD (lista local pode estar desactualizada)
        const excludeFuncId = excludeItem?.funcionarioId || (excludeItem?.source === 'funcionario' ? excludeItem.id : null)
        const excludeSecId = excludeItem?.secretarioId || (excludeItem?.source === 'secretario' ? excludeItem.id : null)

        const { data: funcs, error: funcErr } = await supabase
            .from('funcionarios_escola')
            .select('id, nome_completo')
            .eq('escola_id', escolaProfile.id)
            .eq('subcategoria', role)
            .eq('ativo', true)
            .limit(10)
        if (funcErr) throw funcErr
        const conflictingFunc = (funcs || []).find((f) => f.id !== excludeFuncId)
        if (conflictingFunc) {
            throw new Error(
                `Já existe um ${label} activo nesta escola (${conflictingFunc.nome_completo}). Não é permitido cadastro duplicado deste cargo.`,
            )
        }

        const { data: secs, error: secErr } = await supabase
            .from('secretarios')
            .select('id, nome_completo, cargo')
            .eq('escola_id', escolaProfile.id)
            .eq('ativo', true)
            .limit(20)
        // Se a coluna cargo ainda não existir, ignora esta verificação extra
        if (!secErr) {
            const conflictingSec = (secs || []).find(
                (s) => s.cargo === role && s.id !== excludeSecId,
            )
            if (conflictingSec) {
                throw new Error(
                    `Já existe um ${label} activo nesta escola (${conflictingSec.nome_completo}). Não é permitido cadastro duplicado deste cargo.`,
                )
            }
        } else if (!/cargo/i.test(secErr.message)) {
            throw secErr
        }
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!escolaProfile) return

        setError(null)
        setSuccess(null)
        const blocked = blockWrite(editMode ? 'editar funcionários' : 'adicionar funcionários')
        if (blocked) {
            setError(blocked)
            return
        }
        setSubmitting(true)

        try {
            if (!editMode) {
                await assertTrialAllowance({
                    escolaId: escolaProfile.id,
                    kind: 'funcionario',
                    configuracoes: escolaCfg,
                })
            }

            const cfg = resolvePerfilConfig(tipoPerfil, escolaCfg)
            const isLoginStaff =
                (editMode && (
                    selectedItem?.source === 'secretario' ||
                    selectedItem?.subcategoria === 'DIRECTOR_PEDAGOGICO' ||
                    selectedItem?.subcategoria === 'DIRECTOR_ADMINISTRATIVO' ||
                    selectedItem?.subcategoria === 'TECNICO_SECRETARIA' ||
                    selectedItem?.subcategoria === 'SECRETARIO'
                )) ||
                (!editMode && cfg.hasLoginAccess)

            const categoria = tipoPerfil === 'OUTRO' ? formData.categoria : cfg.categoria
            const subcategoria = tipoPerfil === 'OUTRO' ? formData.subcategoria : cfg.subcategoria
            const cargoLabel = formData.cargo || (tipoPerfil === 'OUTRO' ? '' : cfg.cargoLabel)
            const cargoCode = cfg.cargoCode || (
                subcategoria === 'DIRECTOR_PEDAGOGICO' ||
                subcategoria === 'DIRECTOR_ADMINISTRATIVO' ||
                subcategoria === 'TECNICO_SECRETARIA'
                    ? subcategoria
                    : 'TECNICO_SECRETARIA'
            )

            if (!formData.nome_completo) {
                throw new Error('Nome completo é obrigatório')
            }

            // Unicidade: Director Pedagógico / Administrativo — um por escola
            const roleToGuard = isUniqueDirectorRole(subcategoria)
                ? subcategoria
                : isUniqueDirectorRole(cargoCode)
                    ? cargoCode
                    : null
            if (roleToGuard) {
                await assertUniqueDirectorAvailable(roleToGuard, editMode ? selectedItem : null)
            }

            if (isLoginStaff) {
                if (!formData.email) {
                    throw new Error('Email é obrigatório para perfis com acesso de login')
                }

                const secretarioPayloadBase = {
                    nome_completo: formData.nome_completo,
                    email: formData.email,
                    telefone: formData.telefone,
                    numero_funcionario: formData.numero_funcionario,
                }
                // cargo column may exist after migration; try with, fallback without
                const secretarioPayloadWithCargo = { ...secretarioPayloadBase, cargo: cargoCode }

                const funcionarioPayload = {
                    nome_completo: formData.nome_completo,
                    email: formData.email,
                    telefone: formData.telefone,
                    numero_funcionario: formData.numero_funcionario || null,
                    categoria: categoria || cfg.categoria,
                    subcategoria: subcategoria || cfg.subcategoria,
                    cargo: cargoLabel || cfg.cargoLabel,
                    departamento: formData.departamento || cfg.departamentoDefault || null,
                    genero: formData.genero || null,
                    data_nascimento: formData.data_nascimento || null,
                    nif: formData.nif || null,
                    data_admissao: formData.data_admissao || null,
                    numero_filhos: parseNumeroFilhos(formData.numero_filhos),
                }

                const upsertSecretario = async (secId: string | null) => {
                    if (secId) {
                        let { error: updateError } = await supabase
                            .from('secretarios')
                            .update(secretarioPayloadWithCargo)
                            .eq('id', secId)
                        if (updateError && /cargo/i.test(updateError.message)) {
                            const retry = await supabase
                                .from('secretarios')
                                .update(secretarioPayloadBase)
                                .eq('id', secId)
                            updateError = retry.error
                        }
                        if (updateError) throw updateError
                    } else {
                        let { error: insertError } = await supabase.from('secretarios').insert({
                            escola_id: escolaProfile.id,
                            ativo: true,
                            ...secretarioPayloadWithCargo,
                        })
                        if (insertError && /cargo/i.test(insertError.message)) {
                            const retry = await supabase.from('secretarios').insert({
                                escola_id: escolaProfile.id,
                                ativo: true,
                                ...secretarioPayloadBase,
                            })
                            insertError = retry.error
                        }
                        if (insertError) throw insertError
                    }
                }

                if (editMode && selectedItem) {
                    const secId = selectedItem.secretarioId || (selectedItem.source === 'secretario' ? selectedItem.id : null)
                    const funcId = selectedItem.funcionarioId || (selectedItem.source === 'funcionario' ? selectedItem.id : null)

                    await upsertSecretario(secId)

                    if (funcId) {
                        const { error: updateError } = await supabase
                            .from('funcionarios_escola')
                            .update(funcionarioPayload)
                            .eq('id', funcId)
                        if (updateError) throw updateError
                    } else if (!secId) {
                        // created new secretario above without HR mirror on edit of orphan
                    } else if (!funcId) {
                        const { error: insertFuncError } = await supabase.from('funcionarios_escola').insert({
                            escola_id: escolaProfile.id,
                            ativo: true,
                            ...funcionarioPayload,
                        })
                        if (insertFuncError) throw insertFuncError
                    }

                    setSuccess(`${cargoLabel || 'Funcionário'} atualizado com sucesso!`)
                } else {
                    await upsertSecretario(null)

                    const { error: insertFuncError } = await supabase.from('funcionarios_escola').insert({
                        escola_id: escolaProfile.id,
                        ativo: true,
                        ...funcionarioPayload,
                    })
                    if (insertFuncError) throw insertFuncError

                    setSuccess(`${cargoLabel || 'Funcionário'} cadastrado! Copie o link de convite para criar a conta de acesso.`)
                }
            } else {
                if (!categoria || !subcategoria) {
                    throw new Error('Categoria e subcategoria / perfil são obrigatórios')
                }

                const funcionarioData = {
                    nome_completo: formData.nome_completo,
                    email: formData.email || null,
                    telefone: formData.telefone || null,
                    genero: formData.genero || null,
                    data_nascimento: formData.data_nascimento || null,
                    nif: formData.nif || null,
                    numero_funcionario: formData.numero_funcionario || null,
                    categoria,
                    subcategoria,
                    cargo: formData.cargo || null,
                    departamento: formData.departamento || null,
                    data_admissao: formData.data_admissao || null,
                    numero_filhos: parseNumeroFilhos(formData.numero_filhos),
                }

                if (editMode && selectedItem) {
                    const funcId = selectedItem.funcionarioId || selectedItem.id
                    if (selectedItem.source === 'secretario' && !selectedItem.funcionarioId) {
                        throw new Error('Este registo tem acesso de secretaria. Edite-o como Técnico de Secretaria.')
                    }
                    const { error: updateError } = await supabase
                        .from('funcionarios_escola')
                        .update(funcionarioData)
                        .eq('id', funcId)
                    if (updateError) throw updateError
                    setSuccess('Funcionário atualizado com sucesso!')
                } else {
                    const { error: insertError } = await supabase.from('funcionarios_escola').insert({
                        escola_id: escolaProfile.id,
                        ativo: true,
                        ...funcionarioData,
                    })
                    if (insertError) throw insertError
                    setSuccess('Funcionário cadastrado com sucesso!')
                }
            }

            setShowModal(false)
            resetForm()
            loadStaff()
        } catch (err) {
            console.error('Erro ao salvar funcionário:', err)
            if (err instanceof TrialLimitError) {
                setError(err.message)
            } else {
                const errorMessage = err instanceof Error ? err.message : 'Erro ao salvar funcionário'
                setError(translateError(errorMessage))
            }
        } finally {
            setSubmitting(false)
        }
    }

    const resetForm = () => {
        setEditMode(false)
        setSelectedItem(null)
        setActiveTab('pessoal')
        setTipoPerfil('TECNICO_SECRETARIA')
        setFormData({
            nome_completo: '',
            email: '',
            telefone: '',
            genero: '',
            data_nascimento: '',
            nif: '',
            numero_funcionario: '',
            categoria: 'ADMINISTRATIVO',
            subcategoria: 'TECNICO_SECRETARIA',
            cargo: 'Técnico de Secretaria',
            departamento: 'Secretaria',
            data_admissao: '',
            numero_filhos: '',
        })
    }

    const detectTipoPerfil = (item: UnifiedStaffItem): TipoPerfilStaff => {
        if (item.subcategoria === 'DIRECTOR_PEDAGOGICO') return 'DIRECTOR_PEDAGOGICO'
        if (item.subcategoria === 'DIRECTOR_ADMINISTRATIVO') return 'DIRECTOR_ADMINISTRATIVO'
        if (item.subcategoria === 'TECNICO_SECRETARIA' || item.subcategoria === 'SECRETARIO') {
            return 'TECNICO_SECRETARIA'
        }
        const fromCargo = normalizeStaffCargo(
            item.cargo === 'DIRECTOR_PEDAGOGICO' ||
                item.cargo === 'DIRECTOR_ADMINISTRATIVO' ||
                item.cargo === 'TECNICO_SECRETARIA'
                ? item.cargo
                : null,
        )
        const isPedLabel = getAllStaffCargoLabelVariants('DIRECTOR_PEDAGOGICO').includes(item.cargo)
        const isAdmLabel = getAllStaffCargoLabelVariants('DIRECTOR_ADMINISTRATIVO').includes(item.cargo)
        if (
            item.source === 'secretario' ||
            isPedLabel ||
            isAdmLabel ||
            getAllStaffCargoLabelVariants('TECNICO_SECRETARIA').includes(item.cargo)
        ) {
            if (isPedLabel || fromCargo === 'DIRECTOR_PEDAGOGICO') {
                return 'DIRECTOR_PEDAGOGICO'
            }
            if (isAdmLabel || fromCargo === 'DIRECTOR_ADMINISTRATIVO') {
                return 'DIRECTOR_ADMINISTRATIVO'
            }
            return 'TECNICO_SECRETARIA'
        }
        return 'OUTRO'
    }

    const handleEdit = (item: UnifiedStaffItem) => {
        setEditMode(true)
        setSelectedItem(item)
        const tipo = detectTipoPerfil(item)
        setTipoPerfil(tipo)
        setFormData({
            nome_completo: item.nome_completo,
            email: item.email || '',
            telefone: item.telefone || '',
            genero: (item.genero as '' | 'M' | 'F') || '',
            data_nascimento: item.data_nascimento || '',
            nif: item.nif || '',
            numero_funcionario: item.numero_funcionario || '',
            categoria: (item.categoria as FuncionarioEscola['categoria']) || '',
            subcategoria: item.subcategoria,
            cargo: item.cargo || '',
            departamento: item.departamento || '',
            data_admissao: item.data_admissao || '',
            numero_filhos: item.numero_filhos != null ? String(item.numero_filhos) : '',
        })
        setShowModal(true)
    }

    const ensureLoginAccountAndCopyInvite = async (item: UnifiedStaffItem) => {
        if (!escolaProfile) return
        if (!item.email) {
            setError('Este funcionário não tem email para gerar o convite.')
            return
        }

        try {
            if (!item.secretarioId && item.source !== 'secretario') {
                const cargoCode =
                    item.subcategoria === 'DIRECTOR_PEDAGOGICO' ||
                    item.subcategoria === 'DIRECTOR_ADMINISTRATIVO' ||
                    item.subcategoria === 'TECNICO_SECRETARIA'
                        ? item.subcategoria
                        : 'TECNICO_SECRETARIA'
                const payload = {
                    escola_id: escolaProfile.id,
                    ativo: true,
                    nome_completo: item.nome_completo,
                    email: item.email,
                    telefone: item.telefone || null,
                    numero_funcionario: item.numero_funcionario || null,
                    cargo: cargoCode,
                }
                let { error: insertError } = await supabase.from('secretarios').insert(payload)
                if (insertError && /cargo/i.test(insertError.message)) {
                    const { cargo: _c, ...withoutCargo } = payload
                    const retry = await supabase.from('secretarios').insert(withoutCargo)
                    insertError = retry.error
                }
                if (insertError) throw insertError
                await loadStaff()
            }

            const cargoForInvite =
                item.subcategoria === 'DIRECTOR_PEDAGOGICO' ||
                item.subcategoria === 'DIRECTOR_ADMINISTRATIVO' ||
                item.subcategoria === 'TECNICO_SECRETARIA' ||
                item.subcategoria === 'SECRETARIO'
                    ? (item.subcategoria === 'SECRETARIO' ? 'TECNICO_SECRETARIA' : item.subcategoria)
                    : normalizeStaffCargo(
                        item.cargo === 'DIRECTOR_PEDAGOGICO' ||
                            item.cargo === 'DIRECTOR_ADMINISTRATIVO' ||
                            item.cargo === 'TECNICO_SECRETARIA'
                            ? item.cargo
                            : null,
                    )
            const inviteLink = buildStaffInviteLink(window.location.origin, item.email, cargoForInvite)
            await navigator.clipboard.writeText(inviteLink)
            setSuccess('Link de convite copiado para a área de transferência!')
            setTimeout(() => setSuccess(null), 3000)
        } catch (err) {
            const errorMessage = err instanceof Error ? err.message : 'Erro ao preparar convite'
            setError(translateError(errorMessage))
        }
    }

    const handleDeleteClick = (item: UnifiedStaffItem) => {
        setItemToDelete(item)
        setShowConfirmDelete(true)
    }

    const handleConfirmDelete = async () => {
        if (!itemToDelete || !escolaProfile) return
        const blocked = blockWrite('eliminar funcionários')
        if (blocked) {
            setError(blocked)
            setShowConfirmDelete(false)
            return
        }

        try {
            const secId = itemToDelete.secretarioId || (itemToDelete.source === 'secretario' ? itemToDelete.id : null)
            const funcId = itemToDelete.funcionarioId || (itemToDelete.source === 'funcionario' ? itemToDelete.id : null)

            if (secId) {
                const { error: delSec } = await supabase.from('secretarios').delete().eq('id', secId)
                if (delSec) throw delSec
            } else if (itemToDelete.email) {
                await supabase
                    .from('secretarios')
                    .delete()
                    .eq('escola_id', escolaProfile.id)
                    .eq('email', itemToDelete.email)
            }

            if (funcId) {
                const { error: delFunc } = await supabase.from('funcionarios_escola').delete().eq('id', funcId)
                if (delFunc) throw delFunc
            } else if (itemToDelete.email) {
                await supabase
                    .from('funcionarios_escola')
                    .delete()
                    .eq('escola_id', escolaProfile.id)
                    .eq('email', itemToDelete.email)
                    .in('subcategoria', [
                        'TECNICO_SECRETARIA',
                        'SECRETARIO',
                        'DIRECTOR_PEDAGOGICO',
                        'DIRECTOR_ADMINISTRATIVO',
                    ])
            }

            setSuccess('Funcionário removido com sucesso!')
            setShowConfirmDelete(false)
            setItemToDelete(null)
            loadStaff()
        } catch (err) {
            const errorMessage = err instanceof Error ? err.message : 'Erro ao remover funcionário'
            setError(translateError(errorMessage))
            setShowConfirmDelete(false)
            setItemToDelete(null)
        }
    }

    const matchesStaffQuery = (item: UnifiedStaffItem, query: string) => {
        if (!query) return true
        const haystack = [
            item.nome_completo,
            item.email,
            item.telefone,
            item.cargo,
            item.perfilLabel,
            item.categoria,
            item.departamento,
            item.numero_funcionario,
            item.nif,
            item.subcategoria,
        ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
        return haystack.includes(query)
    }

    const searchFilteredStaff = staff.filter((item) =>
        matchesStaffQuery(item, searchQuery.trim().toLowerCase()),
    )
    const filteredStaff =
        viewMode === 'list'
            ? searchFilteredStaff.filter((item) => matchesStaffQuery(item, listFilter.trim().toLowerCase()))
            : searchFilteredStaff

    const handlePrintStaffList = async (columnIds: string[], format: PersonnelExportFormat) => {
        const cols = STAFF_SHEET_COLUMNS.filter((column) => columnIds.includes(column.id))
        const nomeIndex = Math.max(0, cols.findIndex((column) => column.id === 'nome'))
        const bits = [`${filteredStaff.length} funcionários`]
        if (listFilter.trim()) bits.push(`Filtro: ${listFilter.trim()}`)
        if (searchQuery.trim()) bits.push(`Pesquisa: ${searchQuery.trim()}`)
        const date = new Date().toISOString().slice(0, 10)
        const columns = cols.map((column) => column.label)
        const rows = filteredStaff.map((item) => cols.map((column) => column.get(item)))

        if (format === 'excel') {
            exportPersonnelSheetExcel({
                sheetName: 'Lista Funcionários',
                filename: `lista-funcionarios_${date}.xlsx`,
                columns,
                rows,
            })
            setSuccess('Lista exportada em Excel.')
        } else {
            await exportPersonnelSheetPdf({
                title: 'LISTA DE FUNCIONÁRIOS',
                filename: `lista-funcionarios_${date}.pdf`,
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

    const isLoginForm =
        tipoPerfil === 'TECNICO_SECRETARIA' ||
        tipoPerfil === 'DIRECTOR_PEDAGOGICO' ||
        tipoPerfil === 'DIRECTOR_ADMINISTRATIVO' ||
        (editMode && selectedItem?.source === 'secretario')

    const subcategoriaOptions =
        formData.categoria && subcategoriasPorCategoria[formData.categoria]
            ? subcategoriasPorCategoria[formData.categoria]
            : []

    const perfilOptionDisabled = (optValue: TipoPerfilStaff): boolean => {
        if (!isUniqueDirectorRole(optValue)) return false
        // Em edição do próprio titular, o perfil continua seleccionado
        if (editMode && selectedItem && itemHoldsDirectorRole(selectedItem, optValue, escolaCfg)) return false
        return isDirectorRoleTaken(optValue, editMode ? selectedItem : null)
    }

    const subcategoriaOptionDisabled = (value: string): boolean => {
        if (!isUniqueDirectorRole(value)) return false
        if (editMode && selectedItem && itemHoldsDirectorRole(selectedItem, value, escolaCfg)) return false
        return isDirectorRoleTaken(value, editMode ? selectedItem : null)
    }

    if (loading) {
        return (
            <div className="space-y-6 animate-fade-in pb-24 md:pb-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <div className="skeleton w-12 h-12 rounded-xl"></div>
                        <div>
                            <div className="skeleton h-7 w-32 mb-2 rounded-lg"></div>
                            <div className="skeleton h-4 w-48 rounded"></div>
                        </div>
                    </div>
                </div>
            </div>
        )
    }

    return (
        <div className="space-y-4 md:space-y-6 pb-24 md:pb-6">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-4">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 md:w-12 md:h-12 bg-gradient-to-br from-indigo-500 to-indigo-600 rounded-xl flex items-center justify-center shadow-md shadow-indigo-500/25 shrink-0">
                        <Icons.Users className="w-5 h-5 md:w-6 md:h-6 text-white" />
                    </div>
                    <div className="min-w-0">
                        <h2 className="text-xl md:text-2xl font-bold text-slate-900 truncate">Funcionários</h2>
                        <p className="text-sm text-slate-500 leading-snug">
                            {isHigherEd
                                ? 'Direcção académica/administrativa e secretaria — com acesso de login por área'
                                : 'Direcção Pedagógica/Administrativa e Secretaria — com acesso de login por área'}
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-2 w-full md:w-auto">
                    <EntityViewToggle value={viewMode} onChange={setViewMode} />
                    <button
                        onClick={() => {
                            void (async () => {
                                const blocked = blockWrite('adicionar funcionários')
                                if (blocked) {
                                    setError(blocked)
                                    return
                                }
                                if (escolaProfile?.id) {
                                    const allowed = await guardTrialCreate(
                                        escolaProfile.id,
                                        'funcionario',
                                        escolaCfg,
                                    )
                                    if (!allowed) {
                                        setError(
                                            'Limite do modo teste: não pode cadastrar mais funcionários. Adquira uma assinatura.',
                                        )
                                        return
                                    }
                                }
                                resetForm()
                                setShowModal(true)
                            })()
                        }}
                        className="flex items-center justify-center gap-2 px-4 h-10 md:px-5 bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-700 hover:to-indigo-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-medium rounded-xl transition-all duration-200 shadow-md shadow-indigo-500/25 touch-feedback flex-1 md:flex-none md:w-auto"
                    >
                        <Icons.UserPlus className="!w-4 !h-4" />
                        <span>Novo Funcionário</span>
                    </button>
                </div>
            </div>

            <OfflineDataNotice
                source={dataSource}
                entityLabel="funcionários"
                emptyLocal={Boolean(dataSource === 'local' && staff.length === 0)}
            />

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

            {viewMode === 'list' && staff.length > 0 && (
                <PersonnelListTools
                    filter={listFilter}
                    onFilterChange={setListFilter}
                    placeholder="Filtrar funcionários por nome, perfil, contacto…"
                    resultCount={filteredStaff.length}
                    columns={STAFF_SHEET_COLUMNS}
                    storageKey="edugest-print-staff"
                    accent="indigo"
                    onExport={handlePrintStaffList}
                />
            )}

            {!loading && filteredStaff.length === 0 && !error ? (
                <Card>
                    <CardBody className="text-center py-12 md:py-16 px-6">
                        <div className="w-20 h-20 bg-gradient-to-br from-slate-100 to-slate-200 rounded-2xl flex items-center justify-center mx-auto mb-6">
                            <Icons.Users className="w-10 h-10 text-slate-400" />
                        </div>
                        <h3 className="text-lg md:text-xl font-semibold text-slate-900 mb-2">
                            {searchQuery || (viewMode === 'list' && listFilter) ? 'Nenhum funcionário encontrado' : 'Nenhum funcionário cadastrado'}
                        </h3>
                        <p className="text-sm text-slate-500 mb-6 max-w-sm mx-auto">
                            {searchQuery || (viewMode === 'list' && listFilter)
                                ? 'Tente filtrar com outros termos.'
                                : `Cadastre perfis como ${getStaffCargoLabel('DIRECTOR_PEDAGOGICO', escolaCfg)}, ${getStaffCargoLabel('DIRECTOR_ADMINISTRATIVO', escolaCfg)}, ${getStaffCargoLabel('TECNICO_SECRETARIA', escolaCfg)} e outros funcionários.`}
                        </p>
                    </CardBody>
                </Card>
            ) : viewMode === 'list' ? (
                <div className={nativeEntityListClass}>
                    <div className="md:hidden divide-y divide-slate-100">
                        {filteredStaff.map((item) => {
                            const isLoginProfile =
                                item.subcategoria === 'TECNICO_SECRETARIA' ||
                                item.subcategoria === 'SECRETARIO' ||
                                item.subcategoria === 'DIRECTOR_PEDAGOGICO' ||
                                item.subcategoria === 'DIRECTOR_ADMINISTRATIVO'
                            const hasSystemAccess = item.source === 'secretario' || !!item.secretarioId
                            return (
                                <div key={`${item.source}-${item.id}`} className="px-3.5 py-3">
                                    <NativeListRow
                                        avatar={
                                            <NativeAvatar tone={hasSystemAccess ? 'emerald' : 'slate'}>
                                                {item.nome_completo.charAt(0).toUpperCase()}
                                            </NativeAvatar>
                                        }
                                        title={item.nome_completo}
                                        subtitle={
                                            <>
                                                <span>{item.perfilLabel}</span>
                                                {hasSystemAccess && (
                                                    <>
                                                        <span className="text-slate-300 mx-1">·</span>
                                                        <span className={item.ativo ? 'text-green-600' : 'text-red-600'}>
                                                            {item.ativo ? 'Ativo' : 'Inativo'}
                                                        </span>
                                                    </>
                                                )}
                                                {isLoginProfile && (
                                                    <>
                                                        <span className="text-slate-300 mx-1">·</span>
                                                        <span className="text-indigo-600">Login</span>
                                                    </>
                                                )}
                                            </>
                                        }
                                        onOpen={() => handleEdit(item)}
                                        openLabel={`Editar ${item.nome_completo}`}
                                        actions={
                                            <>
                                                {isLoginProfile && !item.user_id && item.email && (
                                                    <NativeIconButton
                                                        onClick={() => ensureLoginAccountAndCopyInvite(item)}
                                                        label="Copiar link de convite"
                                                        variant="success"
                                                    >
                                                        <Icons.Link className="w-4 h-4" />
                                                    </NativeIconButton>
                                                )}
                                                <NativeIconButton
                                                    onClick={() => handleDeleteClick(item)}
                                                    label="Excluir"
                                                    variant="danger"
                                                >
                                                    <Icons.Trash className="w-4 h-4" />
                                                </NativeIconButton>
                                            </>
                                        }
                                    />
                                </div>
                            )
                        })}
                    </div>
                    <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-sm text-left">
                            <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-slate-500 border-b border-slate-100">
                                <tr>
                                    <th className="px-4 py-3 font-semibold">Nome</th>
                                    <th className="px-4 py-3 font-semibold">Perfil</th>
                                    <th className="px-4 py-3 font-semibold">Contacto</th>
                                    <th className="px-4 py-3 font-semibold">Estado</th>
                                    <th className="px-4 py-3 font-semibold text-right">Acções</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filteredStaff.map((item) => {
                                    const isLoginProfile =
                                        item.subcategoria === 'TECNICO_SECRETARIA' ||
                                        item.subcategoria === 'SECRETARIO' ||
                                        item.subcategoria === 'DIRECTOR_PEDAGOGICO' ||
                                        item.subcategoria === 'DIRECTOR_ADMINISTRATIVO'
                                    const hasSystemAccess = item.source === 'secretario' || !!item.secretarioId
                                    return (
                                        <tr key={`${item.source}-${item.id}`} className="hover:bg-slate-50/70">
                                            <td className="px-4 py-3">
                                                <button
                                                    type="button"
                                                    onClick={() => handleEdit(item)}
                                                    className="flex items-center gap-3 min-w-0 text-left touch-feedback rounded-xl"
                                                >
                                                    <NativeAvatar tone={hasSystemAccess ? 'emerald' : 'slate'}>
                                                        {item.nome_completo.charAt(0).toUpperCase()}
                                                    </NativeAvatar>
                                                    <span className="font-semibold text-slate-900 truncate">{item.nome_completo}</span>
                                                </button>
                                            </td>
                                            <td className="px-4 py-3 text-slate-600">
                                                <div className="truncate max-w-[14rem]">{item.perfilLabel}</div>
                                                <div className="text-xs text-slate-400 mt-0.5">{item.categoria}</div>
                                            </td>
                                            <td className="px-4 py-3 text-slate-600">
                                                <div className="truncate max-w-[16rem]">{item.email || '—'}</div>
                                                {item.telefone ? (
                                                    <div className="text-xs text-slate-400 mt-0.5">{item.telefone}</div>
                                                ) : null}
                                            </td>
                                            <td className="px-4 py-3">
                                                <div className="flex flex-wrap gap-1">
                                                    {isLoginProfile && (
                                                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700">
                                                            Login
                                                        </span>
                                                    )}
                                                    {hasSystemAccess && (
                                                        <>
                                                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${item.ativo ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                                                                {item.ativo ? 'Ativo' : 'Inativo'}
                                                            </span>
                                                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${item.user_id ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                                                                {item.user_id ? 'Registado' : 'Pendente'}
                                                            </span>
                                                        </>
                                                    )}
                                                    {!hasSystemAccess && !isLoginProfile && (
                                                        <span className="text-xs text-slate-400">—</span>
                                                    )}
                                                </div>
                                            </td>
                                            <td className="px-4 py-3">
                                                <div className="flex items-center justify-end">
                                                    {isLoginProfile && !item.user_id && item.email && (
                                                        <NativeIconButton
                                                            onClick={() => ensureLoginAccountAndCopyInvite(item)}
                                                            label="Copiar link de convite"
                                                            variant="success"
                                                        >
                                                            <Icons.Link className="w-4 h-4" />
                                                        </NativeIconButton>
                                                    )}
                                                    <NativeIconButton
                                                        onClick={() => handleEdit(item)}
                                                        label="Editar"
                                                    >
                                                        <Icons.Edit className="w-4 h-4" />
                                                    </NativeIconButton>
                                                    <NativeIconButton
                                                        onClick={() => handleDeleteClick(item)}
                                                        label="Excluir"
                                                        variant="danger"
                                                    >
                                                        <Icons.Trash className="w-4 h-4" />
                                                    </NativeIconButton>
                                                </div>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            ) : (
                <div className={nativeEntityGridClass}>
                    {filteredStaff.map((item) => {
                        const isLoginProfile =
                            item.subcategoria === 'TECNICO_SECRETARIA' ||
                            item.subcategoria === 'SECRETARIO' ||
                            item.subcategoria === 'DIRECTOR_PEDAGOGICO' ||
                            item.subcategoria === 'DIRECTOR_ADMINISTRATIVO'
                        const hasSystemAccess = item.source === 'secretario' || !!item.secretarioId
                        return (
                            <Card key={`${item.source}-${item.id}`} className={nativeEntityCardClass}>
                                <CardBody className="p-3.5 lg:p-4 min-w-0">
                                    <div className="lg:hidden">
                                        <NativeListRow
                                            avatar={
                                                <NativeAvatar tone={hasSystemAccess ? 'emerald' : 'slate'}>
                                                    {item.nome_completo.charAt(0).toUpperCase()}
                                                </NativeAvatar>
                                            }
                                            title={item.nome_completo}
                                            subtitle={
                                                <>
                                                    <span>{item.perfilLabel}</span>
                                                    {hasSystemAccess && (
                                                        <>
                                                            <span className="text-slate-300 mx-1">·</span>
                                                            <span className={item.ativo ? 'text-green-600' : 'text-red-600'}>
                                                                {item.ativo ? 'Ativo' : 'Inativo'}
                                                            </span>
                                                        </>
                                                    )}
                                                    {isLoginProfile && (
                                                        <>
                                                            <span className="text-slate-300 mx-1">·</span>
                                                            <span className="text-indigo-600">Login</span>
                                                        </>
                                                    )}
                                                </>
                                            }
                                            onOpen={() => handleEdit(item)}
                                            openLabel={`Editar ${item.nome_completo}`}
                                            actions={
                                                <>
                                                    {isLoginProfile && !item.user_id && item.email && (
                                                        <NativeIconButton
                                                            onClick={() => ensureLoginAccountAndCopyInvite(item)}
                                                            label="Copiar link de convite"
                                                            variant="success"
                                                        >
                                                            <Icons.Link className="w-4 h-4" />
                                                        </NativeIconButton>
                                                    )}
                                                    <NativeIconButton
                                                        onClick={() => handleDeleteClick(item)}
                                                        label="Excluir"
                                                        variant="danger"
                                                    >
                                                        <Icons.Trash className="w-4 h-4" />
                                                    </NativeIconButton>
                                                </>
                                            }
                                        />
                                    </div>

                                    <div className="hidden lg:block">
                                        <div className="flex items-start gap-3 mb-4">
                                            <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-lg font-bold flex-shrink-0 ${
                                                hasSystemAccess
                                                    ? 'bg-gradient-to-br from-emerald-100 to-teal-200 text-emerald-700'
                                                    : 'bg-gradient-to-br from-slate-100 to-slate-200 text-slate-600'
                                            }`}>
                                                {item.nome_completo.charAt(0).toUpperCase()}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <h3 className="text-base font-semibold text-slate-900 truncate">{item.nome_completo}</h3>
                                                <p className="text-xs text-slate-500 truncate">{item.perfilLabel}</p>
                                                {isLoginProfile && (
                                                    <p className="text-[11px] text-indigo-600 font-medium truncate mt-0.5">
                                                        {getStaffAreaLabel(normalizeStaffCargo(item.subcategoria), escolaCfg)}
                                                    </p>
                                                )}
                                                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-700">
                                                        {item.categoria}
                                                    </span>
                                                    {isLoginProfile && (
                                                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700">
                                                            Login
                                                        </span>
                                                    )}
                                                    {hasSystemAccess && (
                                                        <>
                                                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${item.ativo ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                                                                {item.ativo ? 'Ativo' : 'Inativo'}
                                                            </span>
                                                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${item.user_id ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                                                                {item.user_id ? 'Registado' : 'Pendente'}
                                                            </span>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        <div className="space-y-2 mb-4">
                                            {item.email && (
                                                <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 rounded-lg">
                                                    <Icons.Email className="w-4 h-4 text-slate-500 flex-shrink-0" />
                                                    <span className="text-sm text-slate-700 truncate">{item.email}</span>
                                                </div>
                                            )}
                                            {item.telefone && (
                                                <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 rounded-lg">
                                                    <Icons.Phone className="w-4 h-4 text-slate-500 flex-shrink-0" />
                                                    <span className="text-sm text-slate-700">{item.telefone}</span>
                                                </div>
                                            )}
                                            {item.numero_funcionario && (
                                                <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 rounded-lg">
                                                    <Icons.Briefcase className="w-4 h-4 text-slate-500 flex-shrink-0" />
                                                    <span className="text-sm text-slate-700">Nº {item.numero_funcionario}</span>
                                                </div>
                                            )}
                                            <TempoServicoReformaInfo
                                                dataNascimento={item.data_nascimento}
                                                dataInicioServico={item.data_admissao}
                                                genero={item.genero}
                                                numeroFilhos={item.numero_filhos}
                                                variant="compact"
                                            />
                                        </div>

                                        <div className="flex gap-2 pt-3 border-t border-slate-100">
                                            <button
                                                onClick={() => handleEdit(item)}
                                                className="flex-1 flex items-center justify-center gap-2 px-3 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium rounded-xl transition-all duration-200 touch-feedback min-h-touch"
                                            >
                                                <Icons.Edit className="w-4 h-4" />
                                                <span>Editar</span>
                                            </button>
                                            {isLoginProfile && !item.user_id && item.email && (
                                                <button
                                                    onClick={() => ensureLoginAccountAndCopyInvite(item)}
                                                    className="flex items-center justify-center px-3 py-2.5 bg-emerald-100 hover:bg-emerald-200 text-emerald-700 rounded-xl transition-all duration-200 touch-feedback min-h-touch"
                                                    title="Copiar link de convite"
                                                >
                                                    <Icons.Link className="w-4 h-4" />
                                                </button>
                                            )}
                                            <button
                                                onClick={() => handleDeleteClick(item)}
                                                className="flex items-center justify-center px-3 py-2.5 bg-red-100 hover:bg-red-200 text-red-700 rounded-xl transition-all duration-200 touch-feedback min-h-touch"
                                            >
                                                <Icons.Trash className="w-4 h-4" />
                                            </button>
                                        </div>
                                    </div>
                                </CardBody>
                            </Card>
                        )
                    })}
                </div>
            )}

            <FormModal
                isOpen={showModal}
                onClose={() => {
                    setShowModal(false)
                    resetForm()
                }}
                title={editMode ? 'Editar Funcionário' : 'Novo Funcionário'}
                subtitle={editMode ? 'Actualize os dados do colaborador' : 'Preencha os dados para cadastrar'}
                icon={editMode ? <Icons.Edit /> : <Icons.UserPlus />}
                accent="indigo"
                size="lg"
                busy={submitting}
            >
                            <div className="px-4 sm:px-5 pt-3">
                                <label className="form-label">Perfil *</label>
                                <select
                                    value={tipoPerfil}
                                    onChange={(e) => applyTipoPerfilToForm(e.target.value as TipoPerfilStaff)}
                                    className="form-input min-h-touch"
                                    disabled={editMode && selectedItem?.source === 'secretario'}
                                >
                                    {perfilOptions.map((opt) => {
                                        const taken = perfilOptionDisabled(opt.value)
                                        return (
                                            <option key={opt.value} value={opt.value} disabled={taken}>
                                                {opt.area ? `${opt.label} — ${opt.area}` : opt.label}
                                                {taken ? ' (já cadastrado)' : ''}
                                            </option>
                                        )
                                    })}
                                </select>
                                {(tipoPerfil === 'DIRECTOR_PEDAGOGICO' || tipoPerfil === 'DIRECTOR_ADMINISTRATIVO') &&
                                    perfilOptionDisabled(tipoPerfil) && (
                                    <p className="mt-1.5 text-xs text-amber-700">
                                        Já existe um {getStaffCargoLabel(tipoPerfil, escolaCfg)} activo. Escolha outro perfil ou edite o registo existente.
                                    </p>
                                )}
                                {(() => {
                                    const opt = perfilOptions.find((o) => o.value === tipoPerfil)
                                    if (!opt) return null
                                    if (opt.area && opt.modules) {
                                        return (
                                            <div className="mt-2 rounded-xl border border-indigo-100 bg-indigo-50/70 px-3 py-2.5">
                                                <p className="text-xs font-semibold text-indigo-800">
                                                    Ao iniciar sessão acede à {opt.area}
                                                </p>
                                                <div className="mt-1.5 flex flex-wrap gap-1.5">
                                                    {opt.modules.map((mod) => (
                                                        <span
                                                            key={mod}
                                                            className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-white text-indigo-700 ring-1 ring-indigo-100"
                                                        >
                                                            {mod}
                                                        </span>
                                                    ))}
                                                </div>
                                            </div>
                                        )
                                    }
                                    return <p className="mt-1.5 text-xs text-slate-500">{opt.hint}</p>
                                })()}
                            </div>

                            <div className="flex border-b border-slate-100 mt-4 px-1">
                                <button
                                    type="button"
                                    className={`flex-1 py-2.5 text-sm font-medium border-b-2 transition-colors ${activeTab === 'pessoal' ? 'border-indigo-600 text-indigo-600' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
                                    onClick={() => setActiveTab('pessoal')}
                                >
                                    Pessoal
                                </button>
                                <button
                                    type="button"
                                    className={`flex-1 py-2.5 text-sm font-medium border-b-2 transition-colors ${activeTab === 'profissional' ? 'border-indigo-600 text-indigo-600' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
                                    onClick={() => setActiveTab('profissional')}
                                >
                                    Profissional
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
                                            placeholder="Ex: Maria José"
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
                                                <label className="form-label">Género</label>
                                                <select
                                                    value={formData.genero}
                                                    onChange={(e) => setFormData({ ...formData, genero: e.target.value as '' | 'M' | 'F' })}
                                                    className="form-input min-h-touch"
                                                >
                                                    <option value="">Selecione</option>
                                                    <option value="M">Masculino</option>
                                                    <option value="F">Feminino</option>
                                                </select>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <Input
                                                label={isLoginForm ? 'Email *' : 'Email'}
                                                type="email"
                                                value={formData.email}
                                                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                                placeholder="email@escola.com"
                                                required={isLoginForm}
                                            />
                                            <Input
                                                label="Telefone"
                                                type="tel"
                                                value={formData.telefone}
                                                onChange={(e) => setFormData({ ...formData, telefone: e.target.value })}
                                                placeholder="+244 9..."
                                            />
                                        </div>

                                        <Input
                                            label="NIF"
                                            type="text"
                                            value={formData.nif}
                                            onChange={(e) => setFormData({ ...formData, nif: e.target.value })}
                                            placeholder="Nº Identificação Fiscal"
                                        />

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
                                            dataInicioServico={formData.data_admissao}
                                            genero={formData.genero}
                                            numeroFilhos={parseNumeroFilhos(formData.numero_filhos)}
                                            variant="detail"
                                        />
                                    </div>
                                )}

                                {activeTab === 'profissional' && (
                                    <div className="space-y-4 animate-fade-in">
                                        {tipoPerfil === 'OUTRO' ? (
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                <div>
                                                    <label className="form-label">Categoria *</label>
                                                    <select
                                                        value={formData.categoria}
                                                        onChange={(e) => setFormData({
                                                            ...formData,
                                                            categoria: e.target.value as FuncionarioEscola['categoria'],
                                                            subcategoria: '',
                                                        })}
                                                        className="form-input min-h-touch"
                                                        required
                                                    >
                                                        <option value="">Selecione</option>
                                                        <option value="DIRECAO">Direção</option>
                                                        <option value="COORDENACAO">Coordenação</option>
                                                        <option value="ADMINISTRATIVO">Administrativo</option>
                                                        <option value="APOIO">Apoio (Limpeza/Segurança)</option>
                                                    </select>
                                                </div>
                                                <div>
                                                    <label className="form-label">Subcategoria *</label>
                                                    <select
                                                        value={formData.subcategoria}
                                                        onChange={(e) => setFormData({ ...formData, subcategoria: e.target.value })}
                                                        className="form-input min-h-touch"
                                                        required
                                                    >
                                                        <option value="">Selecione</option>
                                                        {subcategoriaOptions.map((opt) => {
                                                            const taken = subcategoriaOptionDisabled(opt.value)
                                                            return (
                                                                <option key={opt.value} value={opt.value} disabled={taken}>
                                                                    {opt.label}{taken ? ' (já cadastrado)' : ''}
                                                                </option>
                                                            )
                                                        })}
                                                    </select>
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="px-3 py-2.5 bg-slate-50 rounded-xl text-sm text-slate-700">
                                                <span className="font-medium">{perfilOptions.find((o) => o.value === tipoPerfil)?.label}</span>
                                                <span className="text-slate-400"> · </span>
                                                <span>{formData.categoria} / {formData.subcategoria}</span>
                                            </div>
                                        )}

                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <Input
                                                label="Cargo"
                                                type="text"
                                                value={formData.cargo}
                                                onChange={(e) => setFormData({ ...formData, cargo: e.target.value })}
                                                placeholder={`Ex: ${getStaffCargoLabel('DIRECTOR_PEDAGOGICO', escolaCfg)}`}
                                            />
                                            <Input
                                                label="Departamento"
                                                type="text"
                                                value={formData.departamento}
                                                onChange={(e) => setFormData({ ...formData, departamento: e.target.value })}
                                                placeholder={`Ex: ${getStaffDepartamentoDefault('DIRECTOR_PEDAGOGICO', escolaCfg)}`}
                                            />
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <Input
                                                label="Nº Funcionário"
                                                type="text"
                                                value={formData.numero_funcionario}
                                                onChange={(e) => setFormData({ ...formData, numero_funcionario: e.target.value })}
                                            />
                                            <Input
                                                label="Data Admissão"
                                                type="date"
                                                value={formData.data_admissao}
                                                onChange={(e) => setFormData({ ...formData, data_admissao: e.target.value })}
                                            />
                                        </div>

                                        {isLoginForm && tipoPerfil !== 'OUTRO' && (
                                            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-800 space-y-1.5">
                                                <p>
                                                    Este perfil recebe <strong>acesso de login</strong> à{' '}
                                                    <strong>{getStaffAreaLabel(tipoPerfil as StaffLoginCargo, escolaCfg)}</strong>.
                                                </p>
                                                <p className="text-emerald-700">
                                                    Módulos: {getStaffAreaModules(tipoPerfil as StaffLoginCargo, escolaCfg).join(' · ')}
                                                </p>
                                                <p className="text-emerald-700/90">
                                                    Após cadastrar, use o botão de convite no cartão para criar a conta.
                                                </p>
                                            </div>
                                        )}
                                    </div>
                                )}

                                <div className="flex gap-2.5 pt-4 border-t border-slate-100 mt-2 sticky bottom-0 bg-white pb-0.5">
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
                                        className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-700 hover:to-indigo-800 text-white font-medium rounded-xl transition-all duration-200 shadow-md shadow-indigo-500/25 disabled:opacity-50 touch-feedback min-h-touch"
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

            <ConfirmModal
                isOpen={showConfirmDelete}
                onClose={() => {
                    setShowConfirmDelete(false)
                    setItemToDelete(null)
                }}
                onConfirm={handleConfirmDelete}
                title="Remover Funcionário?"
                message="Tem certeza que deseja remover este funcionário? Esta ação não pode ser desfeita."
                confirmText="Sim, Remover"
                cancelText="Cancelar"
                variant="danger"
            />
        </div>
    )
}
