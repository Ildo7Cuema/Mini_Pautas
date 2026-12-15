import { createContext, useContext, useEffect, useState, useRef, ReactNode } from 'react'
import { User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabaseClient'
import { BlockedSchoolMessage } from '../components/BlockedSchoolMessage'
import {
    clearAuthProfileCache,
    readAuthProfileCache,
    writeAuthProfileCache,
} from '../utils/authProfileCache'
import {
    clearOfflineSession,
    listResumableOfflineUsers,
    readOfflineAuthSnapshot,
    softLogoutOffline,
    writeOfflineAuthSnapshot,
} from '../offline/authOffline'
import { getInstitutionLicenseBlockReason } from '../utils/license'
import { purgeTrialDemoDataIfNeeded } from '../utils/trialMode'
import type {
    AuthUser,
    UserProfile,
    EscolaProfile,
    ProfessorProfile,
    AlunoProfile,
    EncarregadoProfile,
    SecretarioProfile,
    DirecaoMunicipalProfile,
    TurmaProfessor,
    Escola,
    Professor,
    Aluno,
    Turma,
    Secretario,
    TipoInstituicaoAssinatura,
    DirecaoMunicipal,
    DirecaoProvincial,
    DirecaoProvincialProfile,
    PessoalDirecaoProvincial,
    PessoalDirecaoProvincialProfile,
    PessoalDirecaoMunicipal,
    PessoalDirecaoMunicipalProfile,
} from '../types'

interface AuthContextType {
    user: AuthUser | null
    loading: boolean
    isEscola: boolean
    isProfessor: boolean
    isAluno: boolean
    isEncarregado: boolean
    isSecretario: boolean
    isDirecaoMunicipal: boolean
    isDirecaoProvincial: boolean
    isFuncionarioProvincial: boolean
    isFuncionarioMunicipal: boolean
    escolaProfile: EscolaProfile | null
    professorProfile: ProfessorProfile | null
    alunoProfile: AlunoProfile | null
    encarregadoProfile: EncarregadoProfile | null
    secretarioProfile: SecretarioProfile | null
    direcaoMunicipalProfile: DirecaoMunicipalProfile | null
    direcaoProvincialProfile: DirecaoProvincialProfile | null
    pessoalDirecaoProvincialProfile: PessoalDirecaoProvincialProfile | null
    pessoalDirecaoMunicipalProfile: PessoalDirecaoMunicipalProfile | null
    profile: UserProfile | null  // Added for SUPERADMIN support
    /** True when UI session was restored from IndexedDB without a live Supabase JWT */
    isOfflineResume: boolean
    signOut: (options?: { mode?: 'soft' | 'hard' }) => Promise<void>
    /** Resume a soft-logged-out / JWT-less profile from IndexedDB (LoginScreen offline card). */
    resumeOfflineSession: (userId?: string) => Promise<boolean>
    refreshProfile: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export const useAuth = () => {
    const context = useContext(AuthContext)
    if (context === undefined) {
        throw new Error('useAuth must be used within an AuthProvider')
    }
    return context
}

interface AuthProviderProps {
    children: ReactNode
}

export const AuthProvider = ({ children }: AuthProviderProps) => {
    const [user, setUser] = useState<AuthUser | null>(null)
    const [loading, setLoading] = useState(true)
    const [isEscola, setIsEscola] = useState(false)
    const [isProfessor, setIsProfessor] = useState(false)
    const [isAluno, setIsAluno] = useState(false)
    const [isEncarregado, setIsEncarregado] = useState(false)
    const [isSecretario, setIsSecretario] = useState(false)
    const [isDirecaoMunicipal, setIsDirecaoMunicipal] = useState(false)
    const [isDirecaoProvincial, setIsDirecaoProvincial] = useState(false)
    const [isFuncionarioProvincial, setIsFuncionarioProvincial] = useState(false)
    const [isFuncionarioMunicipal, setIsFuncionarioMunicipal] = useState(false)
    const [escolaProfile, setEscolaProfile] = useState<EscolaProfile | null>(null)
    const [professorProfile, setProfessorProfile] = useState<ProfessorProfile | null>(null)
    const [alunoProfile, setAlunoProfile] = useState<AlunoProfile | null>(null)
    const [encarregadoProfile, setEncarregadoProfile] = useState<EncarregadoProfile | null>(null)
    const [secretarioProfile, setSecretarioProfile] = useState<SecretarioProfile | null>(null)
    const [direcaoMunicipalProfile, setDirecaoMunicipalProfile] = useState<DirecaoMunicipalProfile | null>(null)
    const [direcaoProvincialProfile, setDirecaoProvincialProfile] = useState<DirecaoProvincialProfile | null>(null)
    const [pessoalDirecaoProvincialProfile, setPessoalDirecaoProvincialProfile] = useState<PessoalDirecaoProvincialProfile | null>(null)
    const [pessoalDirecaoMunicipalProfile, setPessoalDirecaoMunicipalProfile] = useState<PessoalDirecaoMunicipalProfile | null>(null)
    const [isOfflineResume, setIsOfflineResume] = useState(false)

    // Blocked school modal state
    const [showBlockedModal, setShowBlockedModal] = useState(false)
    const [blockedModalData, setBlockedModalData] = useState<{
        reason?: string
        type: 'blocked' | 'inactive' | 'deleted'
        entityType?: 'escola' | 'direcao_municipal' | 'direcao_provincial'
        instituicaoId?: string
        instituicaoNome?: string
        instituicaoCodigo?: string
        tipoInstituicao?: TipoInstituicaoAssinatura
        canActivateSubscription?: boolean
        deferSignOut?: boolean
    }>({ type: 'blocked', entityType: 'escola' })

    // Flag to prevent race conditions between getSession and onAuthStateChange
    // Using useRef instead of useState for synchronous check
    const isLoadingProfileRef = useRef(false)
    /** While license activation modal is open, keep JWT but skip profile reload loops. */
    const licenseActivationPendingRef = useRef(false)

    const resetAuthUiState = () => {
        setUser(null)
        setIsOfflineResume(false)
        setIsEscola(false)
        setIsProfessor(false)
        setIsAluno(false)
        setIsEncarregado(false)
        setIsSecretario(false)
        setIsDirecaoMunicipal(false)
        setIsDirecaoProvincial(false)
        setIsFuncionarioProvincial(false)
        setIsFuncionarioMunicipal(false)
        setEscolaProfile(null)
        setProfessorProfile(null)
        setAlunoProfile(null)
        setEncarregadoProfile(null)
        setSecretarioProfile(null)
        setDirecaoMunicipalProfile(null)
        setDirecaoProvincialProfile(null)
        setPessoalDirecaoProvincialProfile(null)
        setPessoalDirecaoMunicipalProfile(null)
    }

    const finishBlocked = async (
        reason: string | undefined,
        type: 'blocked' | 'inactive' | 'deleted',
        entityType?: 'escola' | 'direcao_municipal' | 'direcao_provincial',
        extras?: {
            instituicaoId?: string
            instituicaoNome?: string
            instituicaoCodigo?: string
            tipoInstituicao?: TipoInstituicaoAssinatura
            canActivateSubscription?: boolean
            deferSignOut?: boolean
        },
    ) => {
        const deferSignOut = extras?.deferSignOut === true
        setBlockedModalData({
            reason,
            type,
            entityType,
            instituicaoId: extras?.instituicaoId,
            instituicaoNome: extras?.instituicaoNome,
            instituicaoCodigo: extras?.instituicaoCodigo,
            tipoInstituicao: extras?.tipoInstituicao,
            canActivateSubscription: extras?.canActivateSubscription === true,
            deferSignOut,
        })
        setShowBlockedModal(true)

        if (deferSignOut) {
            // Keep JWT so payment / manual subscription APIs work; hide app UI.
            licenseActivationPendingRef.current = true
            clearAuthProfileCache()
            resetAuthUiState()
            isLoadingProfileRef.current = false
            setLoading(false)
            return
        }

        licenseActivationPendingRef.current = false
        clearAuthProfileCache()
        void clearOfflineSession()
        await supabase.auth.signOut()
        resetAuthUiState()
        isLoadingProfileRef.current = false
        setLoading(false)
    }

    const handleCloseBlockedModal = async () => {
        const shouldSignOut = blockedModalData.deferSignOut === true
        setShowBlockedModal(false)
        licenseActivationPendingRef.current = false
        if (shouldSignOut) {
            clearAuthProfileCache()
            void clearOfflineSession()
            await supabase.auth.signOut()
            resetAuthUiState()
        }
    }

    /** Defense-in-depth: block login when institution has no valid license (even before cron sets `bloqueado`). */
    const denyIfLicenseInvalid = async (
        tipo: TipoInstituicaoAssinatura,
        instituicaoId: string,
        entityType: 'escola' | 'direcao_municipal' | 'direcao_provincial' = 'escola',
    ): Promise<boolean> => {
        const reason = await getInstitutionLicenseBlockReason(tipo, instituicaoId)
        if (!reason) return false
        console.error('🚫 AuthContext: Institution without valid license:', tipo, instituicaoId, reason)

        const meta = await resolveInstitutionModalMeta(tipo, instituicaoId)

        await finishBlocked(reason, 'blocked', entityType, {
            instituicaoId,
            instituicaoNome: meta.instituicaoNome,
            instituicaoCodigo: meta.instituicaoCodigo,
            tipoInstituicao: tipo,
            canActivateSubscription: meta.canActivateSubscription,
            deferSignOut: true,
        })
        return true
    }

    /** Resolve institution label + whether the signed-in user can buy a subscription. */
    const resolveInstitutionModalMeta = async (
        tipo: TipoInstituicaoAssinatura,
        instituicaoId: string,
    ): Promise<{
        instituicaoNome?: string
        instituicaoCodigo?: string
        canActivateSubscription: boolean
    }> => {
        let instituicaoNome: string | undefined
        let instituicaoCodigo: string | undefined
        let canActivateSubscription = false

        try {
            const { data: authData } = await supabase.auth.getUser()
            const uid = authData.user?.id

            const { data: profileRow } = uid
                ? await supabase
                      .from('user_profiles')
                      .select('tipo_perfil, escola_id')
                      .eq('user_id', uid)
                      .maybeSingle()
                : { data: null }

            if (tipo === 'ESCOLA') {
                const { data } = await supabase
                    .from('escolas')
                    .select('nome, codigo_escola, user_id')
                    .eq('id', instituicaoId)
                    .maybeSingle()
                instituicaoNome = data?.nome
                instituicaoCodigo = data?.codigo_escola
                canActivateSubscription = Boolean(
                    uid &&
                        (data?.user_id === uid ||
                            (profileRow?.tipo_perfil === 'ESCOLA' &&
                                profileRow?.escola_id === instituicaoId)),
                )
            } else if (tipo === 'DIRECAO_MUNICIPAL') {
                const { data } = await supabase
                    .from('direcoes_municipais')
                    .select('nome, municipio, user_id')
                    .eq('id', instituicaoId)
                    .maybeSingle()
                instituicaoNome = data?.nome
                instituicaoCodigo = data?.municipio
                    ? `DM-${String(data.municipio).slice(0, 8).toUpperCase()}`
                    : undefined
                canActivateSubscription = Boolean(
                    uid &&
                        (data?.user_id === uid ||
                            profileRow?.tipo_perfil === 'DIRECAO_MUNICIPAL'),
                )
            } else {
                const { data } = await supabase
                    .from('direcoes_provinciais')
                    .select('nome, provincia, user_id')
                    .eq('id', instituicaoId)
                    .maybeSingle()
                instituicaoNome = data?.nome
                instituicaoCodigo = data?.provincia
                    ? `DP-${String(data.provincia).slice(0, 8).toUpperCase()}`
                    : undefined
                canActivateSubscription = Boolean(
                    uid &&
                        (data?.user_id === uid ||
                            profileRow?.tipo_perfil === 'DIRECAO_PROVINCIAL'),
                )
            }
        } catch (err) {
            console.warn('AuthContext: failed to resolve institution meta for blocked modal', err)
        }

        return { instituicaoNome, instituicaoCodigo, canActivateSubscription }
    }

    /** If blocked due to missing/expired license, open activation modal; otherwise admin block. */
    const finishBlockedPreferLicense = async (
        tipo: TipoInstituicaoAssinatura,
        instituicaoId: string,
        entityType: 'escola' | 'direcao_municipal' | 'direcao_provincial',
        bloqueadoMotivo?: string,
    ): Promise<void> => {
        // Prefer subscription checkout whenever there is no valid license,
        // even if the stored block reason is administrative.
        if (await denyIfLicenseInvalid(tipo, instituicaoId, entityType)) return

        const meta = await resolveInstitutionModalMeta(tipo, instituicaoId)
        await finishBlocked(bloqueadoMotivo || undefined, 'blocked', entityType, {
            instituicaoId,
            instituicaoNome: meta.instituicaoNome,
            instituicaoCodigo: meta.instituicaoCodigo,
            tipoInstituicao: tipo,
            // Keep JWT so BlockedSchoolMessage can re-check license and offer plans.
            canActivateSubscription: meta.canActivateSubscription,
            deferSignOut: meta.canActivateSubscription,
        })
    }

    const tryApplyAuthBootstrap = async (authUser: User): Promise<boolean> => {
        // Opt-in until migration 20261105_perf_auth_bootstrap_and_rls.sql is applied:
        // set VITE_AUTH_BOOTSTRAP=true in .env (or session flag after a successful call).
        let enabled = import.meta.env.VITE_AUTH_BOOTSTRAP === 'true'
        try {
            const flag = sessionStorage.getItem('edugest_has_auth_bootstrap')
            if (flag === '0') return false
            if (flag === '1') enabled = true
        } catch {
            // ignore
        }
        if (!enabled) return false

        const { data, error } = await supabase.rpc('get_auth_bootstrap')
        if (error || !data) {
            const missing =
                error?.code === 'PGRST202' ||
                error?.code === '42883' ||
                /could not find|does not exist|not find the function/i.test(error?.message || '')
            if (missing) {
                try {
                    sessionStorage.setItem('edugest_has_auth_bootstrap', '0')
                } catch {
                    // ignore
                }
            }
            console.log('ℹ️ AuthContext: get_auth_bootstrap unavailable, using legacy path', error?.message)
            return false
        }

        try {
            sessionStorage.setItem('edugest_has_auth_bootstrap', '1')
        } catch {
            // ignore
        }

        const result = data as {
            success?: boolean
            error?: string
            profile?: UserProfile
            escola?: Escola
            professor?: Professor & { escola?: Escola | null }
            turmas_associadas?: TurmaProfessor[]
            secretario?: Secretario & { escola?: Escola | null }
            direcaoMunicipal?: DirecaoMunicipal
            direcaoProvincial?: DirecaoProvincial
            pessoal?: PessoalDirecaoProvincial
            pessoalMunicipal?: PessoalDirecaoMunicipal
            aluno?: Aluno & { turma?: Turma; escola?: Escola }
            alunos?: Array<Aluno & { turma?: Turma; escola?: Escola }>
        }

        if (!result.success || !result.profile) {
            // no_profile → fall through to legacy fallbacks (professor by email, etc.)
            return false
        }

        const profile = result.profile as UserProfile
        console.log('⚡ AuthContext: Bootstrap RPC success:', profile.tipo_perfil)

        setIsEscola(profile.tipo_perfil === 'ESCOLA')
        setIsProfessor(profile.tipo_perfil === 'PROFESSOR')
        setIsAluno(profile.tipo_perfil === 'ALUNO')
        setIsEncarregado(profile.tipo_perfil === 'ENCARREGADO')
        setIsSecretario(profile.tipo_perfil === 'SECRETARIO')
        setIsDirecaoMunicipal(profile.tipo_perfil === 'DIRECAO_MUNICIPAL')
        setIsDirecaoProvincial(profile.tipo_perfil === 'DIRECAO_PROVINCIAL')
        setIsFuncionarioProvincial(profile.tipo_perfil === 'FUNCIONARIO_PROVINCIAL')
        setIsFuncionarioMunicipal(profile.tipo_perfil === 'FUNCIONARIO_MUNICIPAL')

        if (profile.tipo_perfil === 'SUPERADMIN') {
            setUser({ id: authUser.id, email: authUser.email || '', profile })
            isLoadingProfileRef.current = false
            setLoading(false)
            return true
        }

        if (profile.tipo_perfil === 'ESCOLA') {
            const escola = result.escola
            if (!escola) {
                await finishBlocked('A escola associada à sua conta foi eliminada do sistema. Contacte o suporte para mais informações.', 'deleted')
                return true
            }
            if (escola.bloqueado) {
                await finishBlockedPreferLicense('ESCOLA', escola.id, 'escola', escola.bloqueado_motivo)
                return true
            }
            if (!escola.ativo) {
                await finishBlocked(undefined, 'inactive')
                return true
            }
            if (await denyIfLicenseInvalid('ESCOLA', escola.id)) return true
            const escolaProfile: EscolaProfile = { ...escola, user_profile: profile }
            setEscolaProfile(escolaProfile)
            setUser({ id: authUser.id, email: escola.email || '', profile, escola: escolaProfile })
            isLoadingProfileRef.current = false
            setLoading(false)
            return true
        }

        if (profile.tipo_perfil === 'PROFESSOR') {
            const professorRow = result.professor
            if (!professorRow) {
                setUser({ id: authUser.id, email: authUser.email || '', profile })
                isLoadingProfileRef.current = false
                setLoading(false)
                return true
            }
            const { escola, ...professor } = professorRow
            if (!escola) {
                await finishBlocked('A escola associada à sua conta de professor foi eliminada do sistema. Contacte o suporte para mais informações.', 'deleted')
                return true
            }
            if (escola.bloqueado) {
                await finishBlocked(escola.bloqueado_motivo || undefined, 'blocked')
                return true
            }
            if (!escola.ativo) {
                await finishBlocked(undefined, 'inactive')
                return true
            }
            if (await denyIfLicenseInvalid('ESCOLA', escola.id)) return true
            const professorProfile: ProfessorProfile = {
                ...(professor as Professor),
                user_profile: profile,
                turmas_associadas: result.turmas_associadas || [],
                escola,
            }
            setProfessorProfile(professorProfile)
            setUser({ id: authUser.id, email: professorProfile.email, profile, professor: professorProfile })
            isLoadingProfileRef.current = false
            setLoading(false)
            return true
        }

        if (profile.tipo_perfil === 'SECRETARIO') {
            const row = result.secretario
            if (!row) {
                setUser({ id: authUser.id, email: authUser.email || '', profile })
                isLoadingProfileRef.current = false
                setLoading(false)
                return true
            }
            const { escola, ...secretario } = row
            if (escola?.bloqueado) {
                await finishBlocked(escola.bloqueado_motivo || undefined, 'blocked')
                return true
            }
            if (escola && escola.ativo === false) {
                await finishBlocked(undefined, 'inactive')
                return true
            }
            if (escola?.id && (await denyIfLicenseInvalid('ESCOLA', escola.id))) return true
            const secretarioProfile: SecretarioProfile = {
                ...(secretario as Secretario),
                user_profile: profile,
                escola: escola || undefined,
            }
            setSecretarioProfile(secretarioProfile)
            setUser({ id: authUser.id, email: secretarioProfile.email, profile, secretario: secretarioProfile })
            isLoadingProfileRef.current = false
            setLoading(false)
            return true
        }

        if (profile.tipo_perfil === 'DIRECAO_MUNICIPAL') {
            const direcao = result.direcaoMunicipal
            if (!direcao) {
                await finishBlocked('O seu registo como Direção Municipal foi removido do sistema.', 'deleted', 'direcao_municipal')
                return true
            }
            if (direcao.bloqueado) {
                await finishBlockedPreferLicense(
                    'DIRECAO_MUNICIPAL',
                    direcao.id,
                    'direcao_municipal',
                    direcao.bloqueado_motivo || undefined,
                )
                return true
            }
            if (!direcao.ativo) {
                await finishBlocked('O seu registo como Direção Municipal está pendente ou inactivo.', 'inactive', 'direcao_municipal')
                return true
            }
            if (await denyIfLicenseInvalid('DIRECAO_MUNICIPAL', direcao.id, 'direcao_municipal')) return true
            const direcaoProfile: DirecaoMunicipalProfile = { ...direcao, user_profile: profile }
            setDirecaoMunicipalProfile(direcaoProfile)
            setUser({ id: authUser.id, email: direcao.email || '', profile, direcaoMunicipal: direcaoProfile })
            isLoadingProfileRef.current = false
            setLoading(false)
            return true
        }

        if (profile.tipo_perfil === 'DIRECAO_PROVINCIAL') {
            const direcao = result.direcaoProvincial
            if (!direcao) {
                await finishBlocked('O seu registo como Direção Provincial foi removido do sistema.', 'deleted', 'direcao_provincial')
                return true
            }
            if (direcao.bloqueado) {
                await finishBlockedPreferLicense(
                    'DIRECAO_PROVINCIAL',
                    direcao.id,
                    'direcao_provincial',
                    direcao.bloqueado_motivo || undefined,
                )
                return true
            }
            if (!direcao.ativo) {
                await finishBlocked(
                    'O seu registo como Direção Provincial está pendente de aprovação. Será notificado quando o acesso for activado.',
                    'inactive',
                    'direcao_provincial',
                )
                return true
            }
            if (await denyIfLicenseInvalid('DIRECAO_PROVINCIAL', direcao.id, 'direcao_provincial')) return true
            const direcaoProfile: DirecaoProvincialProfile = { ...direcao, user_profile: profile }
            setDirecaoProvincialProfile(direcaoProfile)
            setUser({ id: authUser.id, email: direcao.email || '', profile, direcaoProvincial: direcaoProfile })
            isLoadingProfileRef.current = false
            setLoading(false)
            return true
        }

        if (profile.tipo_perfil === 'FUNCIONARIO_PROVINCIAL') {
            const pessoal = result.pessoal
            const direcao = result.direcaoProvincial
            if (!pessoal || !direcao) {
                await finishBlocked('O seu registo de funcionário provincial foi removido do sistema.', 'deleted', 'direcao_provincial')
                return true
            }
            if (direcao.bloqueado || !direcao.ativo) {
                await finishBlocked(
                    direcao.bloqueado_motivo ||
                        'A Direção Provincial a que pertence está bloqueada ou inactiva. O acesso do pessoal só é permitido enquanto a Direção Provincial estiver activa.',
                    'blocked',
                    'direcao_provincial',
                )
                return true
            }
            if (await denyIfLicenseInvalid('DIRECAO_PROVINCIAL', direcao.id, 'direcao_provincial')) return true
            const pessoalProfile: PessoalDirecaoProvincialProfile = { ...pessoal, user_profile: profile }
            const direcaoProfile: DirecaoProvincialProfile = { ...direcao, user_profile: profile }
            setPessoalDirecaoProvincialProfile(pessoalProfile)
            setDirecaoProvincialProfile(direcaoProfile)
            setUser({
                id: authUser.id,
                email: pessoal.email || '',
                profile,
                direcaoProvincial: direcaoProfile,
                pessoalDirecaoProvincial: pessoalProfile,
            })
            isLoadingProfileRef.current = false
            setLoading(false)
            return true
        }

        if (profile.tipo_perfil === 'FUNCIONARIO_MUNICIPAL') {
            const pessoal = result.pessoalMunicipal
            const direcao = result.direcaoMunicipal
            if (!pessoal || !direcao) {
                await finishBlocked('O seu registo de funcionário municipal foi removido do sistema.', 'deleted', 'direcao_municipal')
                return true
            }
            if (direcao.bloqueado || !direcao.ativo) {
                await finishBlocked(
                    direcao.bloqueado_motivo ||
                        'A Direção Municipal a que pertence está bloqueada ou inactiva. O acesso do pessoal só é permitido enquanto a Direção Municipal estiver activa.',
                    'blocked',
                    'direcao_municipal',
                )
                return true
            }
            if (await denyIfLicenseInvalid('DIRECAO_MUNICIPAL', direcao.id, 'direcao_municipal')) return true
            const pessoalProfile: PessoalDirecaoMunicipalProfile = { ...pessoal, user_profile: profile }
            const direcaoProfile: DirecaoMunicipalProfile = { ...direcao, user_profile: profile }
            setPessoalDirecaoMunicipalProfile(pessoalProfile)
            setDirecaoMunicipalProfile(direcaoProfile)
            setUser({
                id: authUser.id,
                email: pessoal.email || '',
                profile,
                direcaoMunicipal: direcaoProfile,
                pessoalDirecaoMunicipal: pessoalProfile,
            })
            isLoadingProfileRef.current = false
            setLoading(false)
            return true
        }

        if (profile.tipo_perfil === 'ALUNO') {
            const aluno = result.aluno
            if (!aluno) {
                setUser({ id: authUser.id, email: authUser.email || '', profile })
                isLoadingProfileRef.current = false
                setLoading(false)
                return true
            }
            if (!aluno.escola) {
                await finishBlocked('A escola associada à sua conta de aluno foi eliminada do sistema. Contacte o suporte para mais informações.', 'deleted')
                return true
            }
            if (aluno.escola.bloqueado) {
                await finishBlocked(aluno.escola.bloqueado_motivo || undefined, 'blocked')
                return true
            }
            if (aluno.escola.ativo === false) {
                await finishBlocked(undefined, 'inactive')
                return true
            }
            if (await denyIfLicenseInvalid('ESCOLA', aluno.escola.id)) return true
            const alunoProfile: AlunoProfile = {
                ...aluno,
                turma: aluno.turma,
                escola: aluno.escola,
                user_profile: profile,
            }
            setAlunoProfile(alunoProfile)
            setUser({ id: authUser.id, email: authUser.email || '', profile, aluno: alunoProfile })
            isLoadingProfileRef.current = false
            setLoading(false)
            return true
        }

        if (profile.tipo_perfil === 'ENCARREGADO') {
            const alunos = result.alunos || []
            if (alunos.length === 0) {
                setUser({ id: authUser.id, email: authUser.email || '', profile })
                isLoadingProfileRef.current = false
                setLoading(false)
                return true
            }
            const escola = alunos[0]?.escola
            if (!escola) {
                await finishBlocked('A escola associada à conta do seu educando foi eliminada do sistema. Contacte o suporte para mais informações.', 'deleted')
                return true
            }
            if (escola.bloqueado) {
                await finishBlocked(escola.bloqueado_motivo || undefined, 'blocked')
                return true
            }
            if (escola.ativo === false) {
                await finishBlocked(undefined, 'inactive')
                return true
            }
            if (await denyIfLicenseInvalid('ESCOLA', escola.id)) return true
            const encarregadoProfile: EncarregadoProfile = {
                alunos_associados: alunos.map((aluno) => ({
                    ...aluno,
                    turma: aluno.turma,
                    escola: aluno.escola,
                    user_profile: profile,
                })),
                escola,
                user_profile: profile,
            }
            setEncarregadoProfile(encarregadoProfile)
            setUser({ id: authUser.id, email: authUser.email || '', profile, encarregado: encarregadoProfile })
            isLoadingProfileRef.current = false
            setLoading(false)
            return true
        }

        // Unknown role — let legacy path handle
        return false
    }

    const loadUserProfile = async (authUser: User) => {
        if (licenseActivationPendingRef.current) {
            console.log('⏳ AuthContext: License activation modal open — skipping profile reload')
            return
        }
        // Prevent multiple simultaneous calls (synchronous check)
        if (isLoadingProfileRef.current) {
            console.log('⏳ AuthContext: Profile already loading, skipping duplicate call')
            return
        }
        isLoadingProfileRef.current = true
        console.log('🔍 AuthContext: Loading user profile for:', authUser.id)
        console.log('🔍 AuthContext: Current loading state:', loading)
        try {
            // Prefer single-round-trip SECURITY DEFINER bootstrap when available
            const bootstrapped = await tryApplyAuthBootstrap(authUser)
            if (bootstrapped) {
                console.log('✅ AuthContext: Profile loaded via bootstrap RPC')
                return
            }

            // Get user profile (legacy multi-query path)
            console.log('📡 AuthContext: Querying user_profiles table...')

            const { data: profileData, error: profileError } = await supabase
                .from('user_profiles')
                .select('id, user_id, tipo_perfil, escola_id, ativo, created_at, updated_at')
                .eq('user_id', authUser.id)
                .eq('ativo', true)
                .maybeSingle()

            console.log('📊 AuthContext: Query result:', {
                data: profileData,
                error: profileError,
                errorDetails: profileError ? {
                    message: profileError.message,
                    details: profileError.details,
                    hint: profileError.hint,
                    code: profileError.code
                } : null
            })

            if (profileError) {
                console.error('❌ AuthContext: Error loading user profile:', profileError)
                setUser({
                    id: authUser.id,
                    email: authUser.email || '',
                    profile: null
                })
                isLoadingProfileRef.current = false
                setLoading(false)
                return
            }

            if (!profileData) {
                console.warn('⚠️ AuthContext: No user profile found for user:', authUser.id)
                console.log('🔍 AuthContext: Checking if user is a professor without user_profile...')

                // Try to find professor directly
                const { data: professorData, error: profError } = await supabase
                    .from('professores')
                    .select('*')
                    .eq('user_id', authUser.id)
                    .eq('ativo', true)
                    .maybeSingle()

                if (profError) {
                    console.error('❌ AuthContext: Error checking professor:', profError)
                }

                if (professorData) {
                    console.log('✅ AuthContext: Found professor record, creating minimal profile')
                    // User is a professor but doesn't have user_profile yet
                    setIsProfessor(true)
                    setIsEscola(false)

                    const professor = professorData as Professor
                    const professorProfile: ProfessorProfile = {
                        ...professor,
                        user_profile: null as any,
                        turmas_associadas: []
                    }

                    setProfessorProfile(professorProfile)
                    setUser({
                        id: authUser.id,
                        email: professor.email,
                        profile: null,
                        professor: professorProfile
                    })
                    isLoadingProfileRef.current = false
                    setLoading(false)
                    return
                }

                // Try to find professor by email (in case user_id wasn't linked yet)
                console.log('🔍 AuthContext: Checking professor by email:', authUser.email)
                const { data: professorByEmail, error: profEmailError } = await supabase
                    .from('professores')
                    .select('*')
                    .eq('email', authUser.email)
                    .eq('ativo', true)
                    .maybeSingle()

                if (profEmailError) {
                    console.error('❌ AuthContext: Error checking professor by email:', profEmailError)
                }

                if (professorByEmail) {
                    console.log('✅ AuthContext: Found professor by email, linking user_id...')

                    // Update professor with user_id
                    const { error: updateError } = await supabase
                        .from('professores')
                        .update({ user_id: authUser.id })
                        .eq('id', professorByEmail.id)

                    if (updateError) {
                        console.error('❌ AuthContext: Error linking user_id to professor:', updateError)
                    } else {
                        console.log('✅ AuthContext: Successfully linked user_id to professor')
                    }

                    // Set professor profile
                    setIsProfessor(true)
                    setIsEscola(false)

                    const professor = { ...professorByEmail, user_id: authUser.id } as Professor
                    const professorProfile: ProfessorProfile = {
                        ...professor,
                        user_profile: null as any,
                        turmas_associadas: []
                    }

                    setProfessorProfile(professorProfile)
                    setUser({
                        id: authUser.id,
                        email: professor.email,
                        profile: null,
                        professor: professorProfile
                    })
                    isLoadingProfileRef.current = false
                    setLoading(false)
                    return
                }

                // Try to find aluno directly
                console.log('🔍 AuthContext: Checking if user is an aluno...')
                const { data: alunoData, error: alunoError } = await supabase
                    .from('alunos')
                    .select('*, turmas(id, nome, escola_id, escolas(id, nome, codigo_escola, bloqueado, bloqueado_motivo, ativo))')
                    .eq('user_id', authUser.id)
                    .eq('ativo', true)
                    .maybeSingle()

                if (alunoError) {
                    console.error('❌ AuthContext: Error checking aluno:', alunoError)
                }

                if (alunoData) {
                    console.log('✅ AuthContext: Found aluno record, setting up aluno profile')
                    setIsAluno(true)
                    setIsEscola(false)
                    setIsProfessor(false)
                    setIsEncarregado(false)

                    // Extract escola from turma relation
                    const turmaData = alunoData.turmas as { id: string; nome: string; escola_id: string; escolas?: { id: string; nome: string; codigo_escola?: string; bloqueado?: boolean; bloqueado_motivo?: string; ativo?: boolean } } | null
                    const escolaData = turmaData?.escolas || null

                    // Check if escola was deleted (not found)
                    if (!escolaData) {
                        console.warn('🗑️ AuthContext: Escola not found for aluno - may have been deleted')
                        setBlockedModalData({
                            reason: 'A escola associada à sua conta de aluno foi eliminada do sistema. Contacte o suporte para mais informações.',
                            type: 'deleted'
                        })
                        setShowBlockedModal(true)
                        await supabase.auth.signOut()
                        setUser(null)
                        isLoadingProfileRef.current = false
                        setLoading(false)
                        return
                    }

                    // Check if escola is blocked or inactive
                    if (escolaData.bloqueado) {
                        console.error('🚫 AuthContext: Escola is blocked:', escolaData.bloqueado_motivo)
                        setBlockedModalData({
                            reason: escolaData.bloqueado_motivo || undefined,
                            type: 'blocked'
                        })
                        setShowBlockedModal(true)
                        await supabase.auth.signOut()
                        setUser(null)
                        isLoadingProfileRef.current = false
                        setLoading(false)
                        return
                    }

                    if (escolaData.ativo === false) {
                        console.warn('⚠️ AuthContext: Escola is inactive')
                        setBlockedModalData({
                            reason: undefined,
                            type: 'inactive'
                        })
                        setShowBlockedModal(true)
                        await supabase.auth.signOut()
                        setUser(null)
                        isLoadingProfileRef.current = false
                        setLoading(false)
                        return
                    }

                    if (escolaData.id && (await denyIfLicenseInvalid('ESCOLA', escolaData.id))) return

                    // Create inline aluno profile with escola
                    const alunoProfile = {
                        ...alunoData,
                        turma: turmaData ? { id: turmaData.id, nome: turmaData.nome, escola_id: turmaData.escola_id } : undefined,
                        escola: escolaData,
                        user_profile: null as any
                    }

                    setAlunoProfile(alunoProfile)
                    setUser({
                        id: authUser.id,
                        email: authUser.email || '',
                        profile: null,
                        aluno: alunoProfile
                    })
                    isLoadingProfileRef.current = false
                    setLoading(false)
                    return
                }

                // Try to find encarregado (user associated with a student as guardian)
                // NOTE: Check encarregado even if user is an aluno - they might be both!
                console.log('🔍 AuthContext: Checking if user is an encarregado...')
                const { data: encarregadoData, error: encarregadoError } = await supabase
                    .from('alunos')
                    .select('*, turmas(id, nome, escola_id, escolas(*))')
                    .eq('encarregado_user_id', authUser.id)
                    .eq('ativo', true)

                if (encarregadoError) {
                    console.error('❌ AuthContext: Error checking encarregado:', encarregadoError)
                }

                if (encarregadoData && encarregadoData.length > 0) {
                    console.log('✅ AuthContext: Found encarregado association, setting up encarregado profile')
                    setIsEncarregado(true)
                    setIsEscola(false)
                    setIsProfessor(false)
                    setIsAluno(false)

                    // Extract escola from first aluno's turma
                    const firstAlunoTurma = encarregadoData[0]?.turmas as { id: string; nome: string; escola_id: string; escolas?: Escola } | null
                    const escolaData = (firstAlunoTurma?.escolas as Escola) || null

                    // Check if escola was deleted (not found)
                    if (!escolaData) {
                        console.warn('🗑️ AuthContext: Escola not found for encarregado - may have been deleted')
                        setBlockedModalData({
                            reason: 'A escola associada à conta do seu educando foi eliminada do sistema. Contacte o suporte para mais informações.',
                            type: 'deleted'
                        })
                        setShowBlockedModal(true)
                        await supabase.auth.signOut()
                        setUser(null)
                        isLoadingProfileRef.current = false
                        setLoading(false)
                        return
                    }

                    // Check if escola is blocked or inactive
                    if (escolaData.bloqueado) {
                        console.error('🚫 AuthContext: Escola is blocked:', escolaData.bloqueado_motivo)
                        setBlockedModalData({
                            reason: escolaData.bloqueado_motivo || undefined,
                            type: 'blocked'
                        })
                        setShowBlockedModal(true)
                        await supabase.auth.signOut()
                        setUser(null)
                        isLoadingProfileRef.current = false
                        setLoading(false)
                        return
                    }

                    if (escolaData.ativo === false) {
                        console.warn('⚠️ AuthContext: Escola is inactive')
                        setBlockedModalData({
                            reason: undefined,
                            type: 'inactive'
                        })
                        setShowBlockedModal(true)
                        await supabase.auth.signOut()
                        setUser(null)
                        isLoadingProfileRef.current = false
                        setLoading(false)
                        return
                    }

                    if (escolaData.id && (await denyIfLicenseInvalid('ESCOLA', escolaData.id))) return

                    // Create inline encarregado profile with escola
                    const encarregadoProfile: EncarregadoProfile = {
                        alunos_associados: encarregadoData.map((aluno: any) => {
                            const turmaData = aluno.turmas as { id: string; nome: string; escola_id: string; escolas?: Escola } | null
                            return {
                                ...aluno,
                                turma: turmaData ? { id: turmaData.id, nome: turmaData.nome, escola_id: turmaData.escola_id } : undefined,
                                escola: turmaData?.escolas,
                                user_profile: null as any
                            }
                        }),
                        escola: escolaData,
                        user_profile: null as any
                    }

                    setEncarregadoProfile(encarregadoProfile)
                    setUser({
                        id: authUser.id,
                        email: authUser.email || '',
                        profile: null,
                        encarregado: encarregadoProfile
                    })
                    isLoadingProfileRef.current = false
                    setLoading(false)
                    return
                }

                // Try to find secretario directly (similar to professor fallback)
                console.log('🔍 AuthContext: Checking if user is a secretario...')
                const { data: secretarioData, error: secretarioError } = await supabase
                    .from('secretarios')
                    .select('*, escola:escolas(*)')
                    .eq('user_id', authUser.id)
                    .eq('ativo', true)
                    .maybeSingle()

                if (secretarioError) {
                    console.error('❌ AuthContext: Error checking secretario:', secretarioError)
                }

                if (secretarioData) {
                    console.log('✅ AuthContext: Found secretario record, creating profile')

                    // Create user_profile if it doesn't exist
                    const { error: profileCreateError } = await supabase
                        .from('user_profiles')
                        .upsert({
                            user_id: authUser.id,
                            tipo_perfil: 'SECRETARIO',
                            escola_id: secretarioData.escola_id,
                            ativo: true
                        }, { onConflict: 'user_id' })

                    if (profileCreateError) {
                        console.error('❌ AuthContext: Error creating user_profile for secretario:', profileCreateError)
                    }

                    setIsSecretario(true)
                    setIsEscola(false)
                    setIsProfessor(false)
                    setIsAluno(false)
                    setIsEncarregado(false)

                    const secretarioProfile = {
                        ...secretarioData,
                        user_profile: null as any,
                        escola: secretarioData.escola
                    }

                    setSecretarioProfile(secretarioProfile)
                    setUser({
                        id: authUser.id,
                        email: secretarioData.email,
                        profile: null,
                        secretario: secretarioProfile
                    })
                    isLoadingProfileRef.current = false
                    setLoading(false)
                    return
                }

                // Check for inactive DIRECAO_PROVINCIAL (pending approval)
                console.log('🔍 AuthContext: Checking for inactive DIRECAO_PROVINCIAL profile...')
                const { data: inactiveProfileData } = await supabase
                    .from('user_profiles')
                    .select('*')
                    .eq('user_id', authUser.id)
                    .eq('tipo_perfil', 'DIRECAO_PROVINCIAL')
                    .eq('ativo', false)
                    .maybeSingle()

                if (inactiveProfileData) {
                    console.warn('⏳ AuthContext: Found inactive DIRECAO_PROVINCIAL profile - pending approval')
                    setBlockedModalData({
                        reason: 'O seu registo como Direção Provincial está pendente de aprovação. Será notificado quando o acesso for activado.',
                        type: 'inactive',
                        entityType: 'direcao_provincial',
                    })
                    setShowBlockedModal(true)
                    await supabase.auth.signOut()
                    setUser(null)
                    isLoadingProfileRef.current = false
                    setLoading(false)
                    return
                }

                // No profile found at all
                console.warn('⚠️ AuthContext: User has no profile in any table')
                console.log('🔄 AuthContext: Clearing invalid session...')

                // Clear the session since this user has no valid profile
                await supabase.auth.signOut()

                setUser(null)
                isLoadingProfileRef.current = false
                setLoading(false)
                return
            }

            console.log('✅ AuthContext: User profile loaded:', profileData)
            const profile = profileData as UserProfile

            // Set role flags
            setIsEscola(profile.tipo_perfil === 'ESCOLA')
            setIsProfessor(profile.tipo_perfil === 'PROFESSOR')
            setIsAluno(profile.tipo_perfil === 'ALUNO')
            setIsEncarregado(profile.tipo_perfil === 'ENCARREGADO')
            setIsSecretario(profile.tipo_perfil === 'SECRETARIO')
            setIsDirecaoMunicipal(profile.tipo_perfil === 'DIRECAO_MUNICIPAL')
            setIsDirecaoProvincial(profile.tipo_perfil === 'DIRECAO_PROVINCIAL')
            setIsFuncionarioProvincial(profile.tipo_perfil === 'FUNCIONARIO_PROVINCIAL')
            setIsFuncionarioMunicipal(profile.tipo_perfil === 'FUNCIONARIO_MUNICIPAL')

            // Handle SUPERADMIN separately (no escola_id required)
            if (profile.tipo_perfil === 'SUPERADMIN') {
                console.log('👑 AuthContext: SUPERADMIN user detected')
                setUser({
                    id: authUser.id,
                    email: authUser.email || '',
                    profile
                })
                console.log('✅ AuthContext: SUPERADMIN profile set successfully')
                isLoadingProfileRef.current = false
                setLoading(false)
                return
            }

            // Load specific profile data based on role
            if (profile.tipo_perfil === 'ESCOLA') {
                console.log('🏫 AuthContext: Loading escola profile...')
                await loadEscolaProfile(authUser.id, profile)
            } else if (profile.tipo_perfil === 'PROFESSOR') {
                console.log('👨‍🏫 AuthContext: Loading professor profile...')
                await loadProfessorProfile(authUser.id, profile)
            } else if (profile.tipo_perfil === 'ALUNO') {
                console.log('🎓 AuthContext: Loading aluno profile...')
                await loadAlunoProfile(authUser.id, profile)
            } else if (profile.tipo_perfil === 'ENCARREGADO') {
                console.log('👨‍👩‍👧 AuthContext: Loading encarregado profile...')
                await loadEncarregadoProfile(authUser.id, profile)
            } else if (profile.tipo_perfil === 'SECRETARIO') {
                console.log('📋 AuthContext: Loading secretario profile...')
                await loadSecretarioProfile(authUser.id, profile)
            } else if (profile.tipo_perfil === 'DIRECAO_MUNICIPAL') {
                console.log('🏛️ AuthContext: Loading direção municipal profile...')
                await loadDirecaoMunicipalProfile(authUser.id, profile)
            } else if (profile.tipo_perfil === 'DIRECAO_PROVINCIAL') {
                console.log('🏛️ AuthContext: Loading direção provincial profile...')
                await loadDirecaoProvincialProfile(authUser.id, profile)
            } else if (profile.tipo_perfil === 'FUNCIONARIO_PROVINCIAL') {
                console.log('🏛️ AuthContext: Loading funcionário provincial profile...')
                await loadFuncionarioProvincialProfile(authUser.id, profile)
            } else if (profile.tipo_perfil === 'FUNCIONARIO_MUNICIPAL') {
                console.log('🏛️ AuthContext: Loading funcionário municipal profile...')
                await loadFuncionarioMunicipalProfile(authUser.id, profile)
            }

            // CRITICAL: Always set loading to false, even if profile loading fails
            console.log('✅ AuthContext: Profile loading complete, setting loading=false')
            isLoadingProfileRef.current = false
            setLoading(false)

        } catch (error) {
            console.error('❌ AuthContext: Unexpected error in loadUserProfile:', error)
            setUser({
                id: authUser.id,
                email: authUser.email || '',
                profile: null
            })
            // CRITICAL: Always set loading to false
            isLoadingProfileRef.current = false
            setLoading(false)
        }
    }

    const loadEscolaProfile = async (userId: string, profile: UserProfile) => {
        try {
            // Safety check: if escola_id is null, skip loading escola data
            if (!profile.escola_id) {
                console.warn('⚠️ AuthContext: escola_id is null, skipping escola profile load')
                setUser({
                    id: userId,
                    email: profile.user_id || '',
                    profile
                })
                return
            }

            console.log('🏫 AuthContext: Fetching escola data for escola_id:', profile.escola_id)
            // Get escola data
            const { data: escolaData, error: escolaError } = await supabase
                .from('escolas')
                .select('*')
                .eq('id', profile.escola_id)
                .maybeSingle()

            if (escolaError) {
                console.error('❌ AuthContext: Error loading escola:', escolaError)
                // Set minimal user data even if escola loading fails
                setUser({
                    id: userId,
                    email: profile.user_id || '',
                    profile
                })
                return
            }

            if (!escolaData) {
                console.warn('⚠️ AuthContext: No escola found for escola_id:', profile.escola_id)
                console.warn('🗑️ AuthContext: Escola may have been deleted')
                // Escola was deleted - show deleted modal
                setBlockedModalData({
                    reason: 'A escola associada à sua conta foi eliminada do sistema. Contacte o suporte para mais informações.',
                    type: 'deleted'
                })
                setShowBlockedModal(true)
                await supabase.auth.signOut()
                setUser(null)
                isLoadingProfileRef.current = false
                setLoading(false)
                return
            }

            console.log('✅ AuthContext: Escola data loaded:', escolaData)
            const escola = escolaData as Escola

            // Check if escola is blocked
            if (escola.bloqueado) {
                console.error('🚫 AuthContext: Escola is blocked:', escola.bloqueado_motivo)
                await finishBlockedPreferLicense('ESCOLA', escola.id, 'escola', escola.bloqueado_motivo)
                return
            }

            // Check if escola is inactive
            if (!escola.ativo) {
                console.warn('⚠️ AuthContext: Escola is inactive')
                await finishBlocked(undefined, 'inactive', 'escola')
                return
            }

            if (await denyIfLicenseInvalid('ESCOLA', escola.id)) return

            const escolaProfile: EscolaProfile = {
                ...escola,
                user_profile: profile
            }

            setEscolaProfile(escolaProfile)
            setUser({
                id: userId,
                email: escola.email || '',
                profile,
                escola: escolaProfile
            })
            console.log('✅ AuthContext: Escola profile set successfully')

            // Assinatura paga → eliminar dados demo do período de teste
            void purgeTrialDemoDataIfNeeded(escola.id).then((r) => {
                if (r.purged) {
                    console.log('🧹 AuthContext: Dados de teste eliminados após assinatura')
                    void refreshProfile()
                }
            })

        } catch (error) {
            console.error('❌ AuthContext: Unexpected error in loadEscolaProfile:', error)
            // Set minimal user data even on unexpected error
            setUser({
                id: userId,
                email: profile.user_id || '',
                profile
            })
        }
    }

    const loadProfessorProfile = async (userId: string, profile: UserProfile) => {
        try {
            console.log('👨‍🏫 AuthContext: Fetching professor data for user_id:', userId)
            // Professor + escola in one round-trip
            const { data: professorData, error: professorError } = await supabase
                .from('professores')
                .select('*, escola:escolas(*)')
                .eq('user_id', userId)
                .eq('ativo', true)
                .maybeSingle()

            if (professorError) {
                console.error('❌ AuthContext: Error loading professor:', professorError)
                setUser({
                    id: userId,
                    email: profile.user_id || '',
                    profile
                })
                return
            }

            if (!professorData) {
                console.warn('⚠️ AuthContext: No professor found for user_id:', userId)
                setUser({
                    id: userId,
                    email: profile.user_id || '',
                    profile
                })
                return
            }

            const { escola: escolaJoined, ...professorRow } = professorData as Professor & { escola?: Escola | null }
            const professor = professorRow as Professor
            const escola = escolaJoined || undefined

            if (!escola) {
                console.warn('🗑️ AuthContext: Escola not found - may have been deleted')
                setBlockedModalData({
                    reason: 'A escola associada à sua conta de professor foi eliminada do sistema. Contacte o suporte para mais informações.',
                    type: 'deleted'
                })
                setShowBlockedModal(true)
                await supabase.auth.signOut()
                setUser(null)
                isLoadingProfileRef.current = false
                setLoading(false)
                return
            }

            if (escola.bloqueado) {
                console.error('🚫 AuthContext: Escola is blocked:', escola.bloqueado_motivo)
                setBlockedModalData({
                    reason: escola.bloqueado_motivo || undefined,
                    type: 'blocked'
                })
                setShowBlockedModal(true)
                await supabase.auth.signOut()
                setUser(null)
                isLoadingProfileRef.current = false
                setLoading(false)
                return
            }

            if (!escola.ativo) {
                console.warn('⚠️ AuthContext: Escola is inactive')
                setBlockedModalData({
                    reason: undefined,
                    type: 'inactive'
                })
                setShowBlockedModal(true)
                await supabase.auth.signOut()
                setUser(null)
                isLoadingProfileRef.current = false
                setLoading(false)
                return
            }

            if (await denyIfLicenseInvalid('ESCOLA', escola.id)) return

            const { data: turmasData, error: turmasError } = await supabase
                .from('turma_professores')
                .select(`
                    *,
                    turma:turmas(*),
                    disciplina:disciplinas(*)
                `)
                .eq('professor_id', professor.id)

            if (turmasError) {
                console.warn('⚠️ AuthContext: Error loading turmas associadas:', turmasError)
            }

            const turmasAssociadas = (turmasData || []) as TurmaProfessor[]

            const professorProfile: ProfessorProfile = {
                ...professor,
                user_profile: profile,
                turmas_associadas: turmasAssociadas,
                escola
            }

            setProfessorProfile(professorProfile)
            setUser({
                id: userId,
                email: professor.email,
                profile,
                professor: professorProfile
            })
            console.log('✅ AuthContext: Professor profile set successfully')

            void purgeTrialDemoDataIfNeeded(escola.id).then((r) => {
                if (r.purged) {
                    console.log('🧹 AuthContext: Dados de teste eliminados após assinatura (professor)')
                    void refreshProfile()
                }
            })

        } catch (error) {
            console.error('❌ AuthContext: Unexpected error in loadProfessorProfile:', error)
            setUser({
                id: userId,
                email: profile.user_id || '',
                profile
            })
        }
    }

    const loadAlunoProfile = async (userId: string, profile: UserProfile) => {
        try {
            console.log('🎓 AuthContext: Fetching aluno data for user_id:', userId)
            // Get aluno data linked to this user
            const { data: alunoData, error: alunoError } = await supabase
                .from('alunos')
                .select(`
                    *,
                    turma:turmas(
                        *,
                        escola:escolas(*)
                    )
                `)
                .eq('user_id', userId)
                .eq('ativo', true)
                .maybeSingle()

            if (alunoError) {
                console.error('❌ AuthContext: Error loading aluno:', alunoError)
                setUser({
                    id: userId,
                    email: profile.user_id || '',
                    profile
                })
                return
            }

            if (!alunoData) {
                console.warn('⚠️ AuthContext: No aluno found for user_id:', userId)
                setUser({
                    id: userId,
                    email: profile.user_id || '',
                    profile
                })
                return
            }

            console.log('✅ AuthContext: Aluno data loaded:', alunoData)
            const aluno = alunoData as Aluno & { turma: Turma & { escola: Escola } }

            // Check if escola is blocked or inactive
            if (aluno.turma?.escola) {
                if (aluno.turma.escola.bloqueado) {
                    console.error('🚫 AuthContext: Escola is blocked:', aluno.turma.escola.bloqueado_motivo)
                    setBlockedModalData({
                        reason: aluno.turma.escola.bloqueado_motivo || undefined,
                        type: 'blocked'
                    })
                    setShowBlockedModal(true)
                    await supabase.auth.signOut()
                    setUser(null)
                    isLoadingProfileRef.current = false
                    setLoading(false)
                    return
                }

                if (!aluno.turma.escola.ativo) {
                    console.warn('⚠️ AuthContext: Escola is inactive')
                    setBlockedModalData({
                        reason: undefined,
                        type: 'inactive'
                    })
                    setShowBlockedModal(true)
                    await supabase.auth.signOut()
                    setUser(null)
                    isLoadingProfileRef.current = false
                    setLoading(false)
                    return
                }

                if (await denyIfLicenseInvalid('ESCOLA', aluno.turma.escola.id)) return
            }

            // Build aluno profile
            const alunoProfileData: AlunoProfile = {
                ...aluno,
                user_profile: profile,
                turma: aluno.turma,
                escola: aluno.turma?.escola
            }

            setAlunoProfile(alunoProfileData)
            setUser({
                id: userId,
                email: alunoData.email_encarregado || profile.user_id || '',
                profile,
                aluno: alunoProfileData
            })
            console.log('✅ AuthContext: Aluno profile set successfully')

        } catch (error) {
            console.error('❌ AuthContext: Unexpected error in loadAlunoProfile:', error)
            setUser({
                id: userId,
                email: profile.user_id || '',
                profile
            })
        }
    }

    const loadEncarregadoProfile = async (userId: string, profile: UserProfile) => {
        try {
            console.log('👨‍👩‍👧 AuthContext: Fetching encarregado data for user_id:', userId)
            // Get all alunos linked to this guardian
            const { data: alunosData, error: alunosError } = await supabase
                .from('alunos')
                .select(`
                    *,
                    turma:turmas(
                        *,
                        escola:escolas(*)
                    )
                `)
                .eq('encarregado_user_id', userId)
                .eq('ativo', true)

            if (alunosError) {
                console.error('❌ AuthContext: Error loading alunos for encarregado:', alunosError)
                setUser({
                    id: userId,
                    email: profile.user_id || '',
                    profile
                })
                return
            }

            if (!alunosData || alunosData.length === 0) {
                console.warn('⚠️ AuthContext: No alunos found for encarregado user_id:', userId)
                setUser({
                    id: userId,
                    email: profile.user_id || '',
                    profile
                })
                return
            }

            console.log('✅ AuthContext: Encarregado alunos loaded:', alunosData.length, 'students')

            // Build aluno profiles for associated students
            const alunosAssociados: AlunoProfile[] = alunosData.map((a: any) => ({
                ...a,
                user_profile: profile,
                turma: a.turma,
                escola: a.turma?.escola
            }))

            // Get escola from first aluno
            const escola = alunosAssociados[0]?.escola

            // Check if escola is blocked or inactive
            if (escola) {
                if (escola.bloqueado) {
                    console.error('🚫 AuthContext: Escola is blocked:', escola.bloqueado_motivo)
                    setBlockedModalData({
                        reason: escola.bloqueado_motivo || undefined,
                        type: 'blocked'
                    })
                    setShowBlockedModal(true)
                    await supabase.auth.signOut()
                    setUser(null)
                    isLoadingProfileRef.current = false
                    setLoading(false)
                    return
                }

                if (!escola.ativo) {
                    console.warn('⚠️ AuthContext: Escola is inactive')
                    setBlockedModalData({
                        reason: undefined,
                        type: 'inactive'
                    })
                    setShowBlockedModal(true)
                    await supabase.auth.signOut()
                    setUser(null)
                    isLoadingProfileRef.current = false
                    setLoading(false)
                    return
                }

                if (await denyIfLicenseInvalid('ESCOLA', escola.id)) return
            }

            const encarregadoProfileData: EncarregadoProfile = {
                user_profile: profile,
                alunos_associados: alunosAssociados,
                escola
            }

            setEncarregadoProfile(encarregadoProfileData)
            setUser({
                id: userId,
                email: profile.user_id || '',
                profile,
                encarregado: encarregadoProfileData
            })
            console.log('✅ AuthContext: Encarregado profile set successfully')

        } catch (error) {
            console.error('❌ AuthContext: Unexpected error in loadEncarregadoProfile:', error)
            setUser({
                id: userId,
                email: profile.user_id || '',
                profile
            })
        }
    }

    const loadSecretarioProfile = async (userId: string, profile: UserProfile) => {
        try {
            console.log('📋 AuthContext: Fetching secretario data for user_id:', userId)
            // Get secretario data linked to this user
            const { data: secretarioData, error: secretarioError } = await supabase
                .from('secretarios')
                .select(`
                    *,
                    escola:escolas(*)
                `)
                .eq('user_id', userId)
                .eq('ativo', true)
                .maybeSingle()

            if (secretarioError) {
                console.error('❌ AuthContext: Error loading secretario:', secretarioError)
                setUser({
                    id: userId,
                    email: profile.user_id || '',
                    profile
                })
                return
            }

            if (!secretarioData) {
                console.warn('⚠️ AuthContext: No secretario found for user_id:', userId)
                setUser({
                    id: userId,
                    email: profile.user_id || '',
                    profile
                })
                return
            }

            console.log('✅ AuthContext: Secretario data loaded:', secretarioData)
            const secretario = secretarioData as Secretario & { escola: Escola }

            // Check if escola was deleted (not found)
            if (!secretario.escola) {
                console.warn('🗑️ AuthContext: Escola not found for secretario - may have been deleted')
                setBlockedModalData({
                    reason: 'A escola associada à sua conta de secretário foi eliminada do sistema. Contacte o suporte para mais informações.',
                    type: 'deleted'
                })
                setShowBlockedModal(true)
                await supabase.auth.signOut()
                setUser(null)
                isLoadingProfileRef.current = false
                setLoading(false)
                return
            }

            // Check if escola is blocked or inactive
            console.log('✅ AuthContext: Escola data loaded:', secretario.escola.nome)

            if (secretario.escola.bloqueado) {
                console.error('🚫 AuthContext: Escola is blocked:', secretario.escola.bloqueado_motivo)
                setBlockedModalData({
                    reason: secretario.escola.bloqueado_motivo || undefined,
                    type: 'blocked'
                })
                setShowBlockedModal(true)
                await supabase.auth.signOut()
                setUser(null)
                isLoadingProfileRef.current = false
                setLoading(false)
                return
            }

            if (!secretario.escola.ativo) {
                console.warn('⚠️ AuthContext: Escola is inactive')
                setBlockedModalData({
                    reason: undefined,
                    type: 'inactive'
                })
                setShowBlockedModal(true)
                await supabase.auth.signOut()
                setUser(null)
                isLoadingProfileRef.current = false
                setLoading(false)
                return
            }

            if (await denyIfLicenseInvalid('ESCOLA', secretario.escola.id)) return

            // Resolve staff cargo (Director Pedagógico / Administrativo / Técnico)
            // Prefer secretarios.cargo; fallback to funcionarios_escola.subcategoria by email
            let resolvedCargo = (secretario as Secretario).cargo
            if (!resolvedCargo && secretario.email) {
                const { data: funcRow } = await supabase
                    .from('funcionarios_escola')
                    .select('subcategoria')
                    .eq('escola_id', secretario.escola_id)
                    .eq('email', secretario.email)
                    .maybeSingle()
                const sub = funcRow?.subcategoria
                if (
                    sub === 'DIRECTOR_PEDAGOGICO' ||
                    sub === 'DIRECTOR_ADMINISTRATIVO' ||
                    sub === 'TECNICO_SECRETARIA' ||
                    sub === 'SECRETARIO'
                ) {
                    resolvedCargo = sub === 'SECRETARIO' ? 'TECNICO_SECRETARIA' : sub
                }
            }
            if (!resolvedCargo) {
                resolvedCargo = 'TECNICO_SECRETARIA'
            }

            // Build secretario profile
            const secretarioProfileData: SecretarioProfile = {
                ...secretario,
                cargo: resolvedCargo,
                user_profile: profile,
                escola: secretario.escola
            }

            setSecretarioProfile(secretarioProfileData)
            setUser({
                id: userId,
                email: secretario.email || profile.user_id || '',
                profile,
                secretario: secretarioProfileData
            })
            console.log('✅ AuthContext: Secretario profile set successfully', { cargo: resolvedCargo })

            void purgeTrialDemoDataIfNeeded(secretario.escola.id).then((r) => {
                if (r.purged) {
                    console.log('🧹 AuthContext: Dados de teste eliminados após assinatura (secretário)')
                    void refreshProfile()
                }
            })

        } catch (error) {
            console.error('❌ AuthContext: Unexpected error in loadSecretarioProfile:', error)
            setUser({
                id: userId,
                email: profile.user_id || '',
                profile
            })
        }
    }

    const loadDirecaoMunicipalProfile = async (userId: string, profile: UserProfile) => {
        try {
            console.log('🏛️ AuthContext: Fetching direção municipal data for user_id:', userId)

            // First, check if there's ANY direcao municipal record (active or not)
            const { data: anyDirecaoData, error: anyDirecaoError } = await supabase
                .from('direcoes_municipais')
                .select('*')
                .eq('user_id', userId)
                .maybeSingle()

            if (anyDirecaoError) {
                console.error('❌ AuthContext: Error loading direção municipal:', anyDirecaoError)
                setUser({
                    id: userId,
                    email: profile.user_id || '',
                    profile
                })
                return
            }

            // Check if direcao municipal exists but is inactive (pending/rejected)
            if (anyDirecaoData && !anyDirecaoData.ativo) {
                console.warn('⏳ AuthContext: Direção Municipal is inactive/pending')
                setBlockedModalData({
                    reason: 'O seu registo como Direção Municipal está pendente de aprovação. Será notificado quando o acesso for activado.',
                    type: 'inactive',
                    entityType: 'direcao_municipal'
                })
                setShowBlockedModal(true)
                await supabase.auth.signOut()
                setUser(null)
                return
            }

            if (!anyDirecaoData) {
                console.warn('⚠️ AuthContext: No direção municipal found for user_id:', userId)
                // Profile exists as DIRECAO_MUNICIPAL but no record in direcoes_municipais - deleted?
                setBlockedModalData({
                    reason: 'O seu registo como Direção Municipal foi removido do sistema. Contacte o suporte para mais informações.',
                    type: 'deleted',
                    entityType: 'direcao_municipal'
                })
                setShowBlockedModal(true)
                await supabase.auth.signOut()
                setUser(null)
                return
            }

            const direcaoData = anyDirecaoData

            console.log('✅ AuthContext: Direção municipal data loaded:', direcaoData)
            const direcao = direcaoData as DirecaoMunicipal

            if (direcao.bloqueado) {
                await finishBlockedPreferLicense(
                    'DIRECAO_MUNICIPAL',
                    direcao.id,
                    'direcao_municipal',
                    direcao.bloqueado_motivo || undefined,
                )
                return
            }
            if (await denyIfLicenseInvalid('DIRECAO_MUNICIPAL', direcao.id, 'direcao_municipal')) return

            // Count escolas in the municipality
            const { count: escolasCount } = await supabase
                .from('escolas')
                .select('*', { count: 'exact', head: true })
                .eq('municipio', direcao.municipio)

            // Build direção municipal profile
            const direcaoProfile: DirecaoMunicipalProfile = {
                ...direcao,
                user_profile: profile,
                escolas_count: escolasCount || 0
            }

            setDirecaoMunicipalProfile(direcaoProfile)
            setUser({
                id: userId,
                email: direcao.email || profile.user_id || '',
                profile,
                direcaoMunicipal: direcaoProfile
            })
            console.log('✅ AuthContext: Direção municipal profile set successfully')

        } catch (error) {
            console.error('❌ AuthContext: Unexpected error in loadDirecaoMunicipalProfile:', error)
            setUser({
                id: userId,
                email: profile.user_id || '',
                profile
            })
        }
    }

    const loadDirecaoProvincialProfile = async (userId: string, profile: UserProfile) => {
        try {
            console.log('🏛️ AuthContext: Fetching direção provincial data for user_id:', userId)

            const { data: direcaoData, error: direcaoError } = await supabase
                .from('direcoes_provinciais')
                .select('*')
                .eq('user_id', userId)
                .maybeSingle()

            if (direcaoError) {
                console.error('❌ AuthContext: Error loading direção provincial:', direcaoError)
                setUser({
                    id: userId,
                    email: profile.user_id || '',
                    profile
                })
                return
            }

            // Check if direcao provincial exists but is inactive (pending/rejected)
            if (direcaoData && !direcaoData.ativo) {
                console.warn('⏳ AuthContext: Direção Provincial is inactive/pending')
                setBlockedModalData({
                    reason: 'O seu registo como Direção Provincial está pendente de aprovação. Será notificado quando o acesso for activado.',
                    type: 'inactive',
                    entityType: 'direcao_provincial',
                })
                setShowBlockedModal(true)
                await supabase.auth.signOut()
                setUser(null)
                return
            }

            if (direcaoError) {
                console.error('❌ AuthContext: Error loading direção provincial:', direcaoError)
                setUser({
                    id: userId,
                    email: profile.user_id || '',
                    profile
                })
                return
            }

            if (!direcaoData) {
                console.warn('⚠️ AuthContext: No direção provincial found for user_id:', userId)
                // Profile exists but no record
                setBlockedModalData({
                    reason: 'O seu registo como Direção Provincial foi removido do sistema.',
                    type: 'deleted',
                    entityType: 'direcao_provincial',
                })
                setShowBlockedModal(true)
                await supabase.auth.signOut()
                setUser(null)
                return
            }

            const direcao = direcaoData as DirecaoProvincial

            if (direcao.bloqueado) {
                await finishBlockedPreferLicense(
                    'DIRECAO_PROVINCIAL',
                    direcao.id,
                    'direcao_provincial',
                    direcao.bloqueado_motivo || undefined,
                )
                return
            }
            if (await denyIfLicenseInvalid('DIRECAO_PROVINCIAL', direcao.id, 'direcao_provincial')) return

            // For now, we don't have a direct "escolas_count" for province in the profile type
            // but we can add it or just ignore. The types/index.ts definition of DirecaoProvincialProfile
            // extends DirecaoProvincial. Let's check if it has extra fields.
            // Based on previous grep, it just extends. I'll stick to the base data + user_profile.

            const direcaoProfile: DirecaoProvincialProfile = {
                ...direcao,
                user_profile: profile
            }

            setDirecaoProvincialProfile(direcaoProfile)
            setUser({
                id: userId,
                email: direcao.email || profile.user_id || '',
                profile,
                direcaoProvincial: direcaoProfile
            })
            console.log('✅ AuthContext: Direção provincial profile set successfully')

        } catch (error) {
            console.error('❌ AuthContext: Unexpected error in loadDirecaoProvincialProfile:', error)
            setUser({
                id: userId,
                email: profile.user_id || '',
                profile
            })
        }
    }

    const loadFuncionarioProvincialProfile = async (userId: string, profile: UserProfile) => {
        try {
            // Preferir RPC SECURITY DEFINER (não depende de RLS na DP)
            const { data: rpcData, error: rpcError } = await supabase.rpc(
                'get_funcionario_provincial_login_context',
            )

            if (!rpcError && rpcData) {
                const result = rpcData as {
                    success?: boolean
                    error?: string
                    pessoal?: PessoalDirecaoProvincial
                    direcao?: DirecaoProvincial
                }

                if (result.error === 'direcao_inactive') {
                    setBlockedModalData({
                        reason: 'A Direção Provincial a que pertence está bloqueada ou inactiva. O acesso do pessoal só é permitido enquanto a Direção Provincial estiver activa.',
                        type: 'blocked',
                        entityType: 'direcao_provincial',
                    })
                    setShowBlockedModal(true)
                    await supabase.auth.signOut()
                    setUser(null)
                    return
                }

                if (result.error === 'pessoal_not_found' || result.error === 'direcao_missing') {
                    setBlockedModalData({
                        reason: 'O seu registo como funcionário provincial não foi encontrado ou a Direção Provincial associada não existe. Peça à Direção Provincial para reactivar o convite.',
                        type: 'deleted',
                        entityType: 'direcao_provincial',
                    })
                    setShowBlockedModal(true)
                    await supabase.auth.signOut()
                    setUser(null)
                    return
                }

                if (result.success && result.pessoal && result.direcao) {
                    const pessoal = result.pessoal
                    const direcao = result.direcao
                    if (direcao.bloqueado) {
                        await finishBlocked(direcao.bloqueado_motivo || undefined, 'blocked', 'direcao_provincial')
                        return
                    }
                    if (await denyIfLicenseInvalid('DIRECAO_PROVINCIAL', direcao.id, 'direcao_provincial')) return
                    const pessoalProfile: PessoalDirecaoProvincialProfile = {
                        ...pessoal,
                        user_profile: profile,
                        direcao_provincial: direcao,
                    }
                    const direcaoProfile: DirecaoProvincialProfile = {
                        ...direcao,
                        user_profile: profile,
                    }
                    setPessoalDirecaoProvincialProfile(pessoalProfile)
                    setDirecaoProvincialProfile(direcaoProfile)
                    setUser({
                        id: userId,
                        email: pessoal.email || profile.user_id || '',
                        profile,
                        direcaoProvincial: direcaoProfile,
                        pessoalDirecaoProvincial: pessoalProfile,
                    })
                    console.log('✅ AuthContext: Funcionário provincial profile set (RPC):', pessoal.departamento)
                    return
                }
            } else if (rpcError) {
                console.warn('⚠️ AuthContext: RPC login context unavailable, falling back to tables:', rpcError.message)
            }

            const { data: pessoalData, error: pessoalError } = await supabase
                .from('pessoal_direcao_provincial')
                .select('*, direcoes_provinciais(*)')
                .eq('user_id', userId)
                .eq('ativo', true)
                .maybeSingle()

            if (pessoalError) {
                console.error('❌ AuthContext: Error loading funcionário provincial:', pessoalError)
                setUser({ id: userId, email: profile.user_id || '', profile })
                return
            }

            if (!pessoalData) {
                console.warn('⚠️ AuthContext: No pessoal_direcao_provincial for user')
                setBlockedModalData({
                    reason: 'O seu registo como funcionário provincial não foi encontrado ou está inactivo. Peça à Direção Provincial para reactivar o convite.',
                    type: 'deleted',
                    entityType: 'direcao_provincial',
                })
                setShowBlockedModal(true)
                await supabase.auth.signOut()
                setUser(null)
                return
            }

            const row = pessoalData as PessoalDirecaoProvincial & {
                direcoes_provinciais?: DirecaoProvincial | DirecaoProvincial[] | null
            }
            const { direcoes_provinciais: dpJoin, ...pessoalRest } = row
            const pessoal = pessoalRest as PessoalDirecaoProvincial
            let direcao = Array.isArray(dpJoin) ? dpJoin[0] : dpJoin

            if (!direcao && pessoal.direcao_provincial_id) {
                const { data: dpData, error: dpError } = await supabase
                    .from('direcoes_provinciais')
                    .select('*')
                    .eq('id', pessoal.direcao_provincial_id)
                    .maybeSingle()

                if (dpError) {
                    console.error('❌ AuthContext: Error loading parent DP for funcionário:', dpError)
                }
                direcao = dpData as DirecaoProvincial | null
            }

            if (direcao && (direcao.bloqueado || direcao.ativo === false)) {
                await finishBlocked(
                    direcao.bloqueado_motivo ||
                        'A Direção Provincial a que pertence está bloqueada ou inactiva. O acesso do pessoal só é permitido enquanto a Direção Provincial estiver activa.',
                    'blocked',
                    'direcao_provincial',
                )
                return
            }

            if (!direcao) {
                console.error('❌ AuthContext: Parent Direção Provincial not readable for funcionário')
                setBlockedModalData({
                    reason: 'Não foi possível carregar a Direção Provincial associada. Aplique a migração 20261105_rpc_funcionario_dp_login_context.sql (ou a policy de leitura da DP) e tente novamente.',
                    type: 'inactive',
                    entityType: 'direcao_provincial',
                })
                setShowBlockedModal(true)
                await supabase.auth.signOut()
                setUser(null)
                return
            }

            if (await denyIfLicenseInvalid('DIRECAO_PROVINCIAL', direcao.id, 'direcao_provincial')) return

            const pessoalProfile: PessoalDirecaoProvincialProfile = {
                ...pessoal,
                user_profile: profile,
                direcao_provincial: direcao,
            }

            const direcaoProfile: DirecaoProvincialProfile = {
                ...direcao,
                user_profile: profile,
            }

            setPessoalDirecaoProvincialProfile(pessoalProfile)
            setDirecaoProvincialProfile(direcaoProfile)
            setUser({
                id: userId,
                email: pessoal.email || profile.user_id || '',
                profile,
                direcaoProvincial: direcaoProfile,
                pessoalDirecaoProvincial: pessoalProfile,
            })
            console.log('✅ AuthContext: Funcionário provincial profile set:', pessoal.departamento)
        } catch (error) {
            console.error('❌ AuthContext: Unexpected error in loadFuncionarioProvincialProfile:', error)
            setUser({ id: userId, email: profile.user_id || '', profile })
        }
    }

    const loadFuncionarioMunicipalProfile = async (userId: string, profile: UserProfile) => {
        try {
            const { data: rpcData, error: rpcError } = await supabase.rpc(
                'get_funcionario_municipal_login_context',
            )

            if (!rpcError && rpcData) {
                const result = rpcData as {
                    success?: boolean
                    error?: string
                    pessoal?: PessoalDirecaoMunicipal
                    direcao?: DirecaoMunicipal
                }

                if (result.error === 'direcao_inactive') {
                    setBlockedModalData({
                        reason: 'A Direção Municipal a que pertence está bloqueada ou inactiva. O acesso do pessoal só é permitido enquanto a Direção Municipal estiver activa.',
                        type: 'blocked',
                        entityType: 'direcao_municipal',
                    })
                    setShowBlockedModal(true)
                    await supabase.auth.signOut()
                    setUser(null)
                    return
                }

                if (result.error === 'pessoal_not_found' || result.error === 'direcao_missing') {
                    setBlockedModalData({
                        reason: 'O seu registo como funcionário municipal não foi encontrado ou a Direção Municipal associada não existe. Peça à Direção Municipal para reactivar o convite.',
                        type: 'deleted',
                        entityType: 'direcao_municipal',
                    })
                    setShowBlockedModal(true)
                    await supabase.auth.signOut()
                    setUser(null)
                    return
                }

                if (result.success && result.pessoal && result.direcao) {
                    const pessoal = result.pessoal
                    const direcao = result.direcao
                    if (direcao.bloqueado) {
                        await finishBlocked(direcao.bloqueado_motivo || undefined, 'blocked', 'direcao_municipal')
                        return
                    }
                    if (await denyIfLicenseInvalid('DIRECAO_MUNICIPAL', direcao.id, 'direcao_municipal')) return
                    const pessoalProfile: PessoalDirecaoMunicipalProfile = {
                        ...pessoal,
                        user_profile: profile,
                        direcao_municipal: direcao,
                    }
                    const direcaoProfile: DirecaoMunicipalProfile = {
                        ...direcao,
                        user_profile: profile,
                    }
                    setPessoalDirecaoMunicipalProfile(pessoalProfile)
                    setDirecaoMunicipalProfile(direcaoProfile)
                    setUser({
                        id: userId,
                        email: pessoal.email || profile.user_id || '',
                        profile,
                        direcaoMunicipal: direcaoProfile,
                        pessoalDirecaoMunicipal: pessoalProfile,
                    })
                    console.log('✅ AuthContext: Funcionário municipal profile set (RPC):', pessoal.departamento)
                    return
                }
            } else if (rpcError) {
                console.warn('⚠️ AuthContext: RPC login context DM unavailable, falling back:', rpcError.message)
            }

            const { data: pessoalData, error: pessoalError } = await supabase
                .from('pessoal_direcao_municipal')
                .select('*, direcoes_municipais(*)')
                .eq('user_id', userId)
                .eq('ativo', true)
                .maybeSingle()

            if (pessoalError) {
                console.error('❌ AuthContext: Error loading funcionário municipal:', pessoalError)
                setUser({ id: userId, email: profile.user_id || '', profile })
                return
            }

            if (!pessoalData) {
                setBlockedModalData({
                    reason: 'O seu registo como funcionário municipal não foi encontrado ou está inactivo. Peça à Direção Municipal para reactivar o convite.',
                    type: 'deleted',
                    entityType: 'direcao_municipal',
                })
                setShowBlockedModal(true)
                await supabase.auth.signOut()
                setUser(null)
                return
            }

            const row = pessoalData as PessoalDirecaoMunicipal & {
                direcoes_municipais?: DirecaoMunicipal | DirecaoMunicipal[] | null
            }
            const { direcoes_municipais: dmJoin, ...pessoalRest } = row
            const pessoal = pessoalRest as PessoalDirecaoMunicipal
            let direcao = Array.isArray(dmJoin) ? dmJoin[0] : dmJoin

            if (!direcao && pessoal.direcao_municipal_id) {
                const { data: dmData } = await supabase
                    .from('direcoes_municipais')
                    .select('*')
                    .eq('id', pessoal.direcao_municipal_id)
                    .maybeSingle()
                direcao = dmData as DirecaoMunicipal | null
            }

            if (direcao && (direcao.bloqueado || direcao.ativo === false)) {
                await finishBlocked(
                    direcao.bloqueado_motivo ||
                        'A Direção Municipal a que pertence está bloqueada ou inactiva. O acesso do pessoal só é permitido enquanto a Direção Municipal estiver activa.',
                    'blocked',
                    'direcao_municipal',
                )
                return
            }

            if (!direcao) {
                setBlockedModalData({
                    reason: 'Não foi possível carregar a Direção Municipal associada. Aplique a migração 20261105_pessoal_direcao_municipal.sql e tente novamente.',
                    type: 'inactive',
                    entityType: 'direcao_municipal',
                })
                setShowBlockedModal(true)
                await supabase.auth.signOut()
                setUser(null)
                return
            }

            if (await denyIfLicenseInvalid('DIRECAO_MUNICIPAL', direcao.id, 'direcao_municipal')) return

            const pessoalProfile: PessoalDirecaoMunicipalProfile = {
                ...pessoal,
                user_profile: profile,
                direcao_municipal: direcao,
            }
            const direcaoProfile: DirecaoMunicipalProfile = {
                ...direcao,
                user_profile: profile,
            }
            setPessoalDirecaoMunicipalProfile(pessoalProfile)
            setDirecaoMunicipalProfile(direcaoProfile)
            setUser({
                id: userId,
                email: pessoal.email || profile.user_id || '',
                profile,
                direcaoMunicipal: direcaoProfile,
                pessoalDirecaoMunicipal: pessoalProfile,
            })
            console.log('✅ AuthContext: Funcionário municipal profile set:', pessoal.departamento)
        } catch (error) {
            console.error('❌ AuthContext: Unexpected error in loadFuncionarioMunicipalProfile:', error)
            setUser({ id: userId, email: profile.user_id || '', profile })
        }
    }

    const refreshProfile = async () => {
        const { data: { user: authUser } } = await supabase.auth.getUser()
        if (authUser) {
            await loadUserProfile(authUser)
        }
    }

    const applyCachedSnapshot = (cached: NonNullable<ReturnType<typeof readAuthProfileCache>>) => {
        setUser(cached.user)
        setIsEscola(cached.isEscola)
        setIsProfessor(cached.isProfessor)
        setIsAluno(cached.isAluno)
        setIsEncarregado(cached.isEncarregado)
        setIsSecretario(cached.isSecretario)
        setIsDirecaoMunicipal(cached.isDirecaoMunicipal)
        setIsDirecaoProvincial(cached.isDirecaoProvincial)
        setIsFuncionarioProvincial(cached.isFuncionarioProvincial)
        setIsFuncionarioMunicipal(cached.isFuncionarioMunicipal ?? false)
        setEscolaProfile(cached.escolaProfile)
        setProfessorProfile(cached.professorProfile)
        setAlunoProfile(cached.alunoProfile)
        setEncarregadoProfile(cached.encarregadoProfile)
        setSecretarioProfile(cached.secretarioProfile)
        setDirecaoMunicipalProfile(cached.direcaoMunicipalProfile)
        setDirecaoProvincialProfile(cached.direcaoProvincialProfile)
        setPessoalDirecaoProvincialProfile(cached.pessoalDirecaoProvincialProfile)
        setPessoalDirecaoMunicipalProfile(cached.pessoalDirecaoMunicipalProfile ?? null)
    }

    const signOut = async (options?: { mode?: 'soft' | 'hard' }) => {
        const mode = options?.mode ?? 'hard'
        const uid = user?.id
        clearAuthProfileCache()
        if (mode === 'soft') {
            await softLogoutOffline(uid)
        } else {
            await clearOfflineSession(uid)
        }
        await supabase.auth.signOut()
        resetAuthUiState()
    }

    const resumeOfflineSession = async (userId?: string): Promise<boolean> => {
        try {
            const resumable = await listResumableOfflineUsers()
            const target = userId
                ? resumable.find((u) => u.userId === userId)
                : resumable[0]
            if (!target) return false

            const snap = await readOfflineAuthSnapshot(target.userId)
            if (!snap) return false

            applyCachedSnapshot(snap)
            writeAuthProfileCache(snap)
            setIsOfflineResume(true)
            setLoading(false)
            return true
        } catch (err) {
            console.warn('[auth] resumeOfflineSession failed', err)
            return false
        }
    }

    // Persist auth snapshot so the next refresh paints instantly (session + IndexedDB)
    useEffect(() => {
        if (loading || !user?.id) return
        const snapshot = {
            userId: user.id,
            user,
            isEscola,
            isProfessor,
            isAluno,
            isEncarregado,
            isSecretario,
            isDirecaoMunicipal,
            isDirecaoProvincial,
            isFuncionarioProvincial,
            isFuncionarioMunicipal,
            escolaProfile,
            professorProfile,
            alunoProfile,
            encarregadoProfile,
            secretarioProfile,
            direcaoMunicipalProfile,
            direcaoProvincialProfile,
            pessoalDirecaoProvincialProfile,
            pessoalDirecaoMunicipalProfile,
        }
        writeAuthProfileCache(snapshot)
        void writeOfflineAuthSnapshot(snapshot)
    }, [
        loading,
        user,
        isEscola,
        isProfessor,
        isAluno,
        isEncarregado,
        isSecretario,
        isDirecaoMunicipal,
        isDirecaoProvincial,
        isFuncionarioProvincial,
        isFuncionarioMunicipal,
        escolaProfile,
        professorProfile,
        alunoProfile,
        encarregadoProfile,
        secretarioProfile,
        direcaoMunicipalProfile,
        direcaoProvincialProfile,
        pessoalDirecaoProvincialProfile,
        pessoalDirecaoMunicipalProfile,
    ])

    useEffect(() => {
        // Flag to track if initial auth check is complete
        let initialAuthChecked = false

        // Safety timeout: never let loading stay true for more than 10 seconds
        const safetyTimeout = setTimeout(() => {
            setLoading(prevLoading => {
                if (prevLoading) {
                    console.warn('⏰ AuthContext: Safety timeout triggered! Setting loading=false after 10 seconds')
                    isLoadingProfileRef.current = false
                    return false
                }
                return prevLoading
            })
        }, 10000)

        console.log('🚀 AuthContext: Starting initial auth check...')

        // Check active session (this handles the initial load)
        supabase.auth.getSession().then(async ({ data: { session } }) => {
            console.log('📋 AuthContext: getSession result:', session ? 'Session found' : 'No session')
            initialAuthChecked = true

            if (session?.user) {
                setIsOfflineResume(false)
                const cached = readAuthProfileCache(session.user.id)
                if (cached) {
                    console.log('⚡ AuthContext: Restoring cached profile for instant paint')
                    applyCachedSnapshot(cached)
                    setLoading(false)
                    // Revalidate in background without blocking the UI
                    void loadUserProfile(session.user)
                    return
                }

                const offlineCached = await readOfflineAuthSnapshot(session.user.id)
                if (offlineCached) {
                    console.log('⚡ AuthContext: Restoring IndexedDB offline profile snapshot')
                    applyCachedSnapshot(offlineCached)
                    setLoading(false)
                    void loadUserProfile(session.user)
                    return
                }

                loadUserProfile(session.user)
            } else {
                // Soft logout / expired JWT: keep IndexedDB catalog + auth snapshot for offline resume.
                // Hard logout already wiped local data via clearOfflineSession().
                console.log('✅ AuthContext: No session — preserving offline data for resume if present')
                clearAuthProfileCache()
                setLoading(false)
            }
        }).catch((error) => {
            console.error('❌ AuthContext: Error getting session:', error)
            initialAuthChecked = true
            setLoading(false)
        })

        // Listen for auth changes (only for CHANGES after initial load)
        const { data: { subscription } } = supabase.auth.onAuthStateChange(
            (event, session) => {
                console.log('🔔 AuthContext: onAuthStateChange event:', event, 'initialAuthChecked:', initialAuthChecked)

                // Skip the initial event since getSession already handles it
                if (!initialAuthChecked) {
                    console.log('⏭️ AuthContext: Skipping initial auth event (handled by getSession)')
                    return
                }

                // Keep callback sync — defer async work (Supabase guidance)
                if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
                    if (licenseActivationPendingRef.current) {
                        console.log('⏳ AuthContext: Skipping auth event while license activation modal is open')
                        return
                    }
                    if (session?.user) {
                        setIsOfflineResume(false)
                        isLoadingProfileRef.current = false
                        void loadUserProfile(session.user)
                    }
                } else if (event === 'SIGNED_OUT') {
                    // Do not wipe IndexedDB here — soft logout relies on preserved snapshots.
                    clearAuthProfileCache()
                    resetAuthUiState()
                    isLoadingProfileRef.current = false
                    setLoading(false)
                }
            }
        )

        return () => {
            clearTimeout(safetyTimeout)
            subscription.unsubscribe()
        }
    }, [])

    const value: AuthContextType = {
        user,
        loading,
        isEscola,
        isProfessor,
        isAluno,
        isEncarregado,
        isSecretario,
        isDirecaoMunicipal,
        isDirecaoProvincial,
        isFuncionarioProvincial,
        isFuncionarioMunicipal,
        escolaProfile,
        professorProfile,
        alunoProfile,
        encarregadoProfile,
        secretarioProfile,
        direcaoMunicipalProfile,
        direcaoProvincialProfile,
        pessoalDirecaoProvincialProfile,
        pessoalDirecaoMunicipalProfile,
        profile: user?.profile || null,  // Expose profile for SUPERADMIN checks
        isOfflineResume,
        signOut,
        resumeOfflineSession,
        refreshProfile
    }

    return (
        <>
            <AuthContext.Provider value={value}>{children}</AuthContext.Provider>

            {/* Blocked School Modal */}
            {showBlockedModal && (
                <BlockedSchoolMessage
                    reason={blockedModalData.reason}
                    type={blockedModalData.type}
                    entityType={blockedModalData.entityType}
                    escolaNome={blockedModalData.instituicaoNome}
                    escolaCodigo={blockedModalData.instituicaoCodigo}
                    instituicaoId={blockedModalData.instituicaoId}
                    tipoInstituicao={blockedModalData.tipoInstituicao}
                    canActivateSubscription={blockedModalData.canActivateSubscription}
                    onClose={() => {
                        void handleCloseBlockedModal()
                    }}
                />
            )}
        </>
    )
}
