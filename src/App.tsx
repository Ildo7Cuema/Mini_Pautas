import { useState, useEffect, lazy, Suspense } from 'react'
import { useAuth } from './contexts/AuthContext'
import { LoginScreen } from './components/LoginScreen'
import { DashboardLayout } from './components/DashboardLayout'
import { PageSkeleton } from './components/ui/PageSkeleton'
import { isSuperAdmin } from './utils/permissions'
import { provincialStaffCanOpenPage } from './utils/provincialStaffAccess'
import { municipalStaffCanOpenPage } from './utils/municipalStaffAccess'
import { PWAInstallPrompt } from './components/PWAInstallPrompt'
import { SystemUpdateAlert } from './components/SystemUpdateAlert'
import { EscolaProfileSetupModal } from './components/EscolaProfileSetupModal'
import { getPendingAdminNotify, isAdminNotifyLocked, pathForPendingType } from './utils/pendingAdminNotify'

// Lazy load all page components for code splitting
const Dashboard = lazy(() => import('./components/Dashboard').then(m => ({ default: m.Dashboard })))
const ClassesPage = lazy(() => import('./components/ClassesPage').then(m => ({ default: m.ClassesPage })))
const ClassDetailsPage = lazy(() => import('./components/ClassDetailsPage').then(m => ({ default: m.ClassDetailsPage })))
const GradesPage = lazy(() => import('./components/GradesPage').then(m => ({ default: m.GradesPage })))
const ReportsPage = lazy(() => import('./components/ReportsPage').then(m => ({ default: m.ReportsPage })))
const SettingsPage = lazy(() => import('./components/SettingsPage').then(m => ({ default: m.SettingsPage })))
const TeachersPage = lazy(() => import('./components/TeachersPage').then(m => ({ default: m.TeachersPage })))
const StaffPage = lazy(() => import('./components/StaffPage').then(m => ({ default: m.StaffPage })))
const ProvaveisReformasPage = lazy(() => import('./components/ProvaveisReformasPage').then(m => ({ default: m.ProvaveisReformasPage })))
const ProfessorRegistration = lazy(() => import('./components/ProfessorRegistration').then(m => ({ default: m.ProfessorRegistration })))
const StudentRegistration = lazy(() => import('./components/StudentRegistration').then(m => ({ default: m.StudentRegistration })))
const GuardianRegistration = lazy(() => import('./components/GuardianRegistration').then(m => ({ default: m.GuardianRegistration })))
const ProfessorDashboard = lazy(() => import('./components/ProfessorDashboard').then(m => ({ default: m.ProfessorDashboard })))
const ResetPasswordPage = lazy(() => import('./components/ResetPasswordPage').then(m => ({ default: m.ResetPasswordPage })))
const SuperAdminDashboard = lazy(() => import('./components/SuperAdminDashboard').then(m => ({ default: m.SuperAdminDashboard })))
const EscolaManagement = lazy(() => import('./components/EscolaManagement').then(m => ({ default: m.EscolaManagement })))
const SuperAdminAuditLog = lazy(() => import('./components/SuperAdminAuditLog').then(m => ({ default: m.SuperAdminAuditLog })))
const SystemAccessLog = lazy(() => import('./components/SystemAccessLog').then(m => ({ default: m.SystemAccessLog })))
const SuperAdminUsageStats = lazy(() => import('./components/SuperAdminUsageStats').then(m => ({ default: m.SuperAdminUsageStats })))
const SuperAdminNotifications = lazy(() => import('./components/SuperAdminNotifications').then(m => ({ default: m.SuperAdminNotifications })))
const LicenseManagement = lazy(() => import('./components/LicenseManagement').then(m => ({ default: m.LicenseManagement })))
const SuperAdminPaymentGateway = lazy(() => import('./components/SuperAdminPaymentGateway').then(m => ({ default: m.SuperAdminPaymentGateway })))
const SuperAdminRecibos = lazy(() => import('./components/SuperAdminRecibos').then(m => ({ default: m.SuperAdminRecibos })))
const AlunoNotasPage = lazy(() => import('./components/AlunoNotasPage').then(m => ({ default: m.AlunoNotasPage })))
const EncarregadoNotasPage = lazy(() => import('./components/EncarregadoNotasPage').then(m => ({ default: m.EncarregadoNotasPage })))
const PortalPropinasPage = lazy(() => import('./components/PortalPropinasPage').then(m => ({ default: m.PortalPropinasPage })))
const SubscriptionPage = lazy(() => import('./components/SubscriptionPage').then(m => ({ default: m.SubscriptionPage })))
const PublicPaymentPage = lazy(() => import('./components/PublicPaymentPage').then(m => ({ default: m.PublicPaymentPage })))
const TuitionPaymentsPage = lazy(() => import('./components/TuitionPaymentsPage').then(m => ({ default: m.TuitionPaymentsPage })))
const SecretaryRegistration = lazy(() => import('./components/SecretaryRegistration').then(m => ({ default: m.SecretaryRegistration })))
const TutoriaisPublicosPage = lazy(() => import('./components/TutoriaisPublicosPage').then(m => ({ default: m.TutoriaisPublicosPage })))
const TutoriaisManagementPage = lazy(() => import('./components/TutoriaisManagementPage').then(m => ({ default: m.TutoriaisManagementPage })))
const MatriculasPage = lazy(() => import('./components/MatriculasPage').then(m => ({ default: m.MatriculasPage })))
const CensoEscolarPage = lazy(() => import('./modules/censo_escolar').then(m => ({ default: m.CensoEscolarPage })))
const DirecaoMunicipalDashboard = lazy(() => import('./components/DirecaoMunicipalDashboard'))
const EscolasOverviewPage = lazy(() => import('./components/EscolasOverviewPage'))
const SolicitacoesPage = lazy(() => import('./components/SolicitacoesPage'))
const DirecaoMunicipalRegistration = lazy(() => import('./components/DirecaoMunicipalRegistration').then(m => ({ default: m.DirecaoMunicipalRegistration })))
const DirecoesMunicipaisManagement = lazy(() => import('./components/DirecoesMunicipaisManagement').then(m => ({ default: m.DirecoesMunicipaisManagement })))
const DirecoesProvinciaisManagement = lazy(() => import('./components/DirecoesProvinciaisManagement').then(m => ({ default: m.DirecoesProvinciaisManagement })))
const ProfessorDocumentRequestsPage = lazy(() => import('./components/ProfessorDocumentRequestsPage').then(m => ({ default: m.ProfessorDocumentRequestsPage })))

// Municipal Education Module - New Features
const SupervisaoPedagogica = lazy(() => import('./modules/municipal_education/components/SupervisaoPedagogica').then(m => ({ default: m.SupervisaoPedagogica })))
const FuncionariosConsulta = lazy(() => import('./modules/municipal_education/components/FuncionariosConsulta').then(m => ({ default: m.FuncionariosConsulta })))
const CircularesPage = lazy(() => import('./modules/municipal_education/components/CircularesPage').then(m => ({ default: m.CircularesPage })))
const RelatoriosMunicipaisPage = lazy(() => import('./modules/municipal_education/components/RelatoriosPage').then(m => ({ default: m.RelatoriosPage })))

// Provincial Education Module
const DirecaoProvincialDashboard = lazy(() => import('./modules/provincial_education/components/DirecaoProvincialDashboard').then(m => ({ default: m.DirecaoProvincialDashboard })))
const DirecoesMunicipaisGestao = lazy(() => import('./modules/provincial_education/components/DirecoesMunicipaisGestao').then(m => ({ default: m.DirecoesMunicipaisGestao })))
const EscolasProvincialOverview = lazy(() => import('./modules/provincial_education/components/EscolasProvincialOverview').then(m => ({ default: m.EscolasProvincialOverview })))
const SupervisaoPedagogicaProvincial = lazy(() => import('./modules/provincial_education/components/SupervisaoPedagogicaProvincial').then(m => ({ default: m.SupervisaoPedagogicaProvincial })))
const CircularesProvinciaisPage = lazy(() => import('./modules/provincial_education/components/CircularesProvinciaisPage').then(m => ({ default: m.CircularesProvinciaisPage })))
const RelatoriosProvinciaisPage = lazy(() => import('./modules/provincial_education/components/RelatoriosProvinciaisPage').then(m => ({ default: m.RelatoriosProvinciaisPage })))
const PessoalProvincialPage = lazy(() => import('./modules/provincial_education/components/PessoalProvincialPage').then(m => ({ default: m.PessoalProvincialPage })))
const PlaneamentoProvinciaisPage = lazy(() => import('./modules/provincial_education/components/PlaneamentoProvinciaisPage').then(m => ({ default: m.PlaneamentoProvinciaisPage })))
const EstatisticasProvinciaisPage = lazy(() => import('./modules/provincial_education/components/EstatisticasProvinciaisPage').then(m => ({ default: m.EstatisticasProvinciaisPage })))
const ContratacaoEmpresasProvinciaisPage = lazy(() => import('./modules/provincial_education/components/ContratacaoEmpresasProvinciaisPage').then(m => ({ default: m.ContratacaoEmpresasProvinciaisPage })))
const ProjectosProvinciaisPage = lazy(() => import('./modules/provincial_education/components/ProjectosProvinciaisPage').then(m => ({ default: m.ProjectosProvinciaisPage })))
const DirecaoProvincialRegistration = lazy(() => import('./components/DirecaoProvincialRegistration').then(m => ({ default: m.DirecaoProvincialRegistration })))
const FuncionarioProvincialRegistration = lazy(() => import('./components/FuncionarioProvincialRegistration').then(m => ({ default: m.FuncionarioProvincialRegistration })))
const FuncionarioMunicipalRegistration = lazy(() => import('./components/FuncionarioMunicipalRegistration').then(m => ({ default: m.FuncionarioMunicipalRegistration })))
const PessoalMunicipalPage = lazy(() => import('./modules/municipal_education/components/PessoalMunicipalPage').then(m => ({ default: m.PessoalMunicipalPage })))
const ConfiguracaoDocumentos = lazy(() => import('./components/ConfiguracaoDocumentos').then(m => ({ default: m.ConfiguracaoDocumentos })))
const TemplatesManagement = lazy(() => import('./components/TemplatesManagement').then(m => ({ default: m.TemplatesManagement })))
const ConcursosProvinciaisPage = lazy(() => import('./modules/concursos_publicos/components/ConcursosProvinciaisPage').then(m => ({ default: m.ConcursosProvinciaisPage })))
const ConcursosMunicipaisPage = lazy(() => import('./modules/concursos_publicos/components/ConcursosMunicipaisPage').then(m => ({ default: m.ConcursosMunicipaisPage })))
const InscricaoConcursoPublicaPage = lazy(() => import('./modules/concursos_publicos/components/InscricaoConcursoPublicaPage').then(m => ({ default: m.InscricaoConcursoPublicaPage })))
const AvaliacaoDesempenhoPage = lazy(() => import('./modules/avaliacao_desempenho').then(m => ({ default: m.AvaliacaoDesempenhoPage })))
const MapaGeralAvaliacaoPage = lazy(() => import('./modules/avaliacao_desempenho').then(m => ({ default: m.MapaGeralAvaliacaoPage })))
const MinhasAvaliacoesPage = lazy(() => import('./modules/avaliacao_desempenho').then(m => ({ default: m.MinhasAvaliacoesPage })))
const ConsolidadoAvaliacaoTutelaPage = lazy(() =>
    import('./modules/avaliacao_desempenho').then(m => ({ default: m.ConsolidadoAvaliacaoTutelaPage })),
)
const ConselhoConvitePage = lazy(() => import('./components/ConselhoConvitePage').then(m => ({ default: m.ConselhoConvitePage })))
const HeCursosPage = lazy(() => import('./modules/he_academico').then(m => ({ default: m.HeCursosPage })))
const HeAvaliacaoPage = lazy(() =>
    import('./modules/he_academico').then(m => ({ default: m.HeAvaliacaoPage })),
)
const HePacotesPage = lazy(() => import('./modules/he_academico').then(m => ({ default: m.HePacotesPage })))
const HeInscricoesPage = lazy(() => import('./modules/he_academico').then(m => ({ default: m.HeInscricoesPage })))
const HeTrabalhosFinaisPage = lazy(() =>
    import('./modules/he_academico').then(m => ({ default: m.HeTrabalhosFinaisPage })),
)
const HorariosPage = lazy(() => import('./components/HorariosPage').then(m => ({ default: m.HorariosPage })))
const ProfessorHorariosPage = lazy(() =>
    import('./components/ProfessorHorariosPage').then((m) => ({ default: m.ProfessorHorariosPage }))
)

function App() {
    const { user, loading, isProfessor, isAluno, isEncarregado, isSecretario, isEscola, isDirecaoMunicipal, isDirecaoProvincial, isFuncionarioProvincial, isFuncionarioMunicipal, escolaProfile, profile, secretarioProfile, pessoalDirecaoProvincialProfile, pessoalDirecaoMunicipalProfile } = useAuth()
    const [currentPage, setCurrentPage] = useState('dashboard')
    const [navigationParams, setNavigationParams] = useState<{ turmaId?: string; filter?: string }>({})
    const [searchQuery, setSearchQuery] = useState('')
    const [showEscolaSetup, setShowEscolaSetup] = useState(false)
    const [reportsInitialTab, setReportsInitialTab] = useState<'conselho-notas' | undefined>()
    const [reportsInitialTurmaId, setReportsInitialTurmaId] = useState<string | undefined>()

    // Check if escola needs to complete profile setup (natureza + tipo instituição)
    useEffect(() => {
        if (user && isEscola && escolaProfile) {
            const config = escolaProfile.configuracoes as Record<string, any> | null
            // Lazy import avoided: keep gate local to not reshuffle App imports heavily
            const naturezaOk =
                config?.natureza === 'publica' ||
                config?.natureza === 'publico_privada' ||
                config?.natureza === 'privada'
            const tipoRawInst = String(config?.tipo_instituicao || 'MED').toUpperCase()
            const isHigherEd = tipoRawInst === 'IES' || tipoRawInst === 'CFP'
            const tipoRaw = String(
                config?.tipo_escola || config?.tipo_escola_seed || config?.tipo_estabelecimento || ''
            ).toLowerCase()
            const tipoMedOk =
                tipoRaw.includes('primar') ||
                tipoRaw.includes('secund') ||
                tipoRaw.includes('complexo') ||
                tipoRaw.includes('misto')
            const tipoOk = isHigherEd || tipoMedOk
            if (!config?.perfil_configurado || !naturezaOk || !tipoOk) {
                setShowEscolaSetup(true)
            } else {
                setShowEscolaSetup(false)
            }
        }
    }, [user, isEscola, escolaProfile])

    // Deep-link: Conselho de Notas + abertura a partir de Web Push (?page=...)
    useEffect(() => {
        if (!user) return
        const params = new URLSearchParams(window.location.search)
        const open = params.get('open')
        const tab = params.get('tab')
        const pageFromPush = params.get('page')
        let turmaId: string | undefined
        try {
            const raw = sessionStorage.getItem('conselho_invite_pending')
            if (raw) {
                const parsed = JSON.parse(raw) as { turmaId?: string }
                turmaId = parsed.turmaId
            }
        } catch {
            /* ignore */
        }
        if (open === 'reports' || tab === 'conselho-notas' || turmaId) {
            setCurrentPage('reports')
            if (tab === 'conselho-notas') setReportsInitialTab('conselho-notas')
            if (turmaId) setReportsInitialTurmaId(turmaId)
            window.history.replaceState(null, '', '/')
            return
        }
        if (pageFromPush) {
            setCurrentPage(pageFromPush)
            window.history.replaceState(null, '', '/')
        }
    }, [user])

    const isSuperAdminUser = profile ? isSuperAdmin(profile) : false

    if (loading) {
        return (
            <div className="min-h-screen bg-slate-50 p-4 md:p-8">
                <PageSkeleton variant="dashboard" />
            </div>
        )
    }

    // Após cadastro: enquanto não notificar o administrador, permanece no ecrã de sucesso
    // (persiste em localStorage — sobrevive a refresh / reinício do navegador)
    if (isAdminNotifyLocked()) {
        const pending = getPendingAdminNotify()
        const targetPath = pending ? pathForPendingType(pending.type) : '/'
        if (window.location.pathname !== targetPath) {
            window.history.replaceState(null, '', targetPath)
        }

        if (pending?.type === 'DIRECAO_MUNICIPAL') {
            return (
                <Suspense fallback={<PageSkeleton />}>
                    <DirecaoMunicipalRegistration />
                </Suspense>
            )
        }
        if (pending?.type === 'DIRECAO_PROVINCIAL') {
            return (
                <Suspense fallback={<PageSkeleton />}>
                    <DirecaoProvincialRegistration />
                </Suspense>
            )
        }
        return <LoginScreen />
    }

    // Public routes - accessible without authentication
    if (window.location.pathname === '/pagamento-escola') {
        return (
            <Suspense fallback={<PageSkeleton />}>
                <PublicPaymentPage />
            </Suspense>
        )
    }

    if (window.location.pathname === '/register-professor') {
        return (
            <Suspense fallback={<PageSkeleton />}>
                <ProfessorRegistration />
            </Suspense>
        )
    }

    if (window.location.pathname === '/register-student') {
        return (
            <Suspense fallback={<PageSkeleton />}>
                <StudentRegistration />
            </Suspense>
        )
    }

    if (window.location.pathname === '/register-guardian') {
        return (
            <Suspense fallback={<PageSkeleton />}>
                <GuardianRegistration />
            </Suspense>
        )
    }

    if (window.location.pathname === '/register-secretary') {
        return (
            <Suspense fallback={<PageSkeleton />}>
                <SecretaryRegistration />
            </Suspense>
        )
    }

    if (window.location.pathname === '/conselho-convite') {
        return (
            <Suspense fallback={<PageSkeleton />}>
                <ConselhoConvitePage />
            </Suspense>
        )
    }

    if (window.location.pathname === '/register-funcionario-dp') {
        return (
            <Suspense fallback={<PageSkeleton />}>
                <FuncionarioProvincialRegistration />
            </Suspense>
        )
    }

    if (window.location.pathname === '/register-funcionario-dm') {
        return (
            <Suspense fallback={<PageSkeleton />}>
                <FuncionarioMunicipalRegistration />
            </Suspense>
        )
    }

    if (window.location.pathname === '/register-direcao-municipal') {
        return (
            <Suspense fallback={<PageSkeleton />}>
                <DirecaoMunicipalRegistration />
            </Suspense>
        )
    }

    if (window.location.pathname === '/register-direcao-provincial') {
        return (
            <Suspense fallback={<PageSkeleton />}>
                <DirecaoProvincialRegistration />
            </Suspense>
        )
    }

    if (window.location.pathname === '/reset-password') {
        return (
            <Suspense fallback={<PageSkeleton />}>
                <ResetPasswordPage />
            </Suspense>
        )
    }

    // Public tutorials page - accessible without login
    if (window.location.pathname === '/tutoriais') {
        return (
            <Suspense fallback={<PageSkeleton />}>
                <TutoriaisPublicosPage onBack={() => window.location.href = '/'} />
            </Suspense>
        )
    }

    // Public contest enrollment — only usable when municipal opening is active
    if (window.location.pathname.startsWith('/concurso/')) {
        return (
            <Suspense fallback={<PageSkeleton />}>
                <InscricaoConcursoPublicaPage />
            </Suspense>
        )
    }

    if (!user) {
        return <LoginScreen />
    }

    const handleNavigate = (
        page: string,
        params?: {
            turmaId?: string
            filter?: string
            conselhoToken?: string
            conselhoId?: string
        }
    ) => {
        setCurrentPage(page)
        setSearchQuery('') // Clear search when navigating
        if (params) {
            setNavigationParams(params)
        } else {
            setNavigationParams({})
        }
        if (page === 'reports' && params?.filter === 'conselho-notas') {
            setReportsInitialTab('conselho-notas')
            if (params.turmaId) setReportsInitialTurmaId(params.turmaId)
            if (params.conselhoToken || params.conselhoId) {
                try {
                    sessionStorage.setItem(
                        'conselho_invite_pending',
                        JSON.stringify({
                            turmaId: params.turmaId,
                            token: params.conselhoToken,
                            conselhoId: params.conselhoId,
                        })
                    )
                } catch {
                    /* ignore */
                }
            }
        }
    }

    const renderPage = () => {
        // SUPERADMIN routes
        if (isSuperAdminUser) {
            switch (currentPage) {
                case 'dashboard':
                case 'superadmin-dashboard':
                    return <SuperAdminDashboard />
                case 'superadmin-escolas':
                    return <EscolaManagement initialFilter={navigationParams.filter as any} />
                case 'superadmin-licencas':
                    return <LicenseManagement />
                case 'superadmin-pagamentos':
                    return <SuperAdminPaymentGateway />
                case 'superadmin-recibos':
                    return <SuperAdminRecibos />
                case 'superadmin-audit':
                    return <SuperAdminAuditLog />
                case 'superadmin-tutoriais':
                    return <TutoriaisManagementPage />
                case 'superadmin-direcoes-municipais':
                    return <DirecoesMunicipaisManagement onNavigate={handleNavigate} initialFilter={navigationParams.filter as any} />
                case 'superadmin-direcoes-provinciais':
                    return <DirecoesProvinciaisManagement onNavigate={handleNavigate} initialFilter={navigationParams.filter as any} />
                case 'superadmin-acessos':
                    return <SystemAccessLog />
                case 'superadmin-uso':
                    return <SuperAdminUsageStats />
                case 'superadmin-notificacoes':
                    return <SuperAdminNotifications />
                case 'settings':
                    return <SettingsPage />
                default:
                    return <SuperAdminDashboard />
            }
        }

        // DIREÇÃO MUNICIPAL + FUNCIONÁRIO MUNICIPAL routes
        if (isDirecaoMunicipal || isFuncionarioMunicipal) {
            if (
                isFuncionarioMunicipal &&
                !municipalStaffCanOpenPage(
                    pessoalDirecaoMunicipalProfile?.departamento,
                    currentPage,
                )
            ) {
                return <DirecaoMunicipalDashboard onNavigate={handleNavigate} />
            }

            switch (currentPage) {
                case 'dashboard':
                    return <DirecaoMunicipalDashboard onNavigate={handleNavigate} />
                case 'escolas':
                    return <EscolasOverviewPage onNavigate={handleNavigate} />
                case 'supervisao-pedagogica':
                    return <SupervisaoPedagogica onNavigate={handleNavigate} />
                case 'funcionarios':
                    return <FuncionariosConsulta onNavigate={handleNavigate} />
                case 'circulares':
                    return <CircularesPage onNavigate={handleNavigate} />
                case 'relatorios-municipais':
                    return <RelatoriosMunicipaisPage onNavigate={handleNavigate} />
                case 'solicitacoes':
                    return <SolicitacoesPage onNavigate={handleNavigate} />
                case 'concursos-publicos':
                    return <ConcursosMunicipaisPage />
                case 'municipal-pessoal':
                    return <PessoalMunicipalPage />
                case 'reforma-previsao':
                    return <ProvaveisReformasPage />
                case 'avaliacao-desempenho-municipal':
                    return <ConsolidadoAvaliacaoTutelaPage variant="municipal" />
                case 'config-documentos':
                    return <ConfiguracaoDocumentos />
                case 'subscription':
                    return <SubscriptionPage />
                case 'reports':
                    return (
                        <ReportsPage
                            searchQuery={searchQuery}
                            initialTab={reportsInitialTab}
                            initialConselhoTurmaId={reportsInitialTurmaId}
                        />
                    )
                case 'settings':
                    return <SettingsPage />
                default:
                    return <DirecaoMunicipalDashboard onNavigate={handleNavigate} />
            }
        }

        // DIREÇÃO PROVINCIAL + FUNCIONÁRIO PROVINCIAL routes
        if (isDirecaoProvincial || isFuncionarioProvincial) {
            if (
                isFuncionarioProvincial &&
                !provincialStaffCanOpenPage(
                    pessoalDirecaoProvincialProfile?.departamento,
                    currentPage,
                )
            ) {
                return <DirecaoProvincialDashboard onNavigate={handleNavigate} />
            }

            switch (currentPage) {
                case 'dashboard':
                    return <DirecaoProvincialDashboard onNavigate={handleNavigate} />
                case 'provincial-direcoes-municipais':
                    return <DirecoesMunicipaisGestao />
                case 'provincial-escolas':
                    return <EscolasProvincialOverview />
                case 'provincial-supervisao':
                    return <SupervisaoPedagogicaProvincial />
                case 'provincial-circulares':
                    return <CircularesProvinciaisPage />
                case 'provincial-concursos':
                    return <ConcursosProvinciaisPage />
                case 'provincial-relatorios':
                    return <RelatoriosProvinciaisPage />
                case 'provincial-pessoal':
                    return <PessoalProvincialPage />
                case 'reforma-previsao':
                    return <ProvaveisReformasPage />
                case 'avaliacao-desempenho-provincial':
                    return <ConsolidadoAvaliacaoTutelaPage variant="provincial" />
                case 'provincial-planeamento':
                    return <PlaneamentoProvinciaisPage />
                case 'provincial-estatisticas':
                    return <EstatisticasProvinciaisPage />
                case 'provincial-contratacao-empresas':
                    return <ContratacaoEmpresasProvinciaisPage />
                case 'provincial-projectos':
                    return <ProjectosProvinciaisPage />
                case 'subscription':
                    return <SubscriptionPage />
                case 'settings':
                    return <SettingsPage />
                default:
                    return <DirecaoProvincialDashboard onNavigate={handleNavigate} />
            }
        }

        // ALUNO routes - read-only grade viewing + propinas portal
        if (isAluno) {
            switch (currentPage) {
                case 'settings':
                    return <SettingsPage />
                case 'portal-propinas':
                case 'propinas':
                    return <PortalPropinasPage />
                case 'aluno-notas':
                case 'dashboard':
                    return <AlunoNotasPage />
                default:
                    return <AlunoNotasPage />
            }
        }

        // ENCARREGADO routes - guardian grade viewing + propinas portal
        if (isEncarregado) {
            switch (currentPage) {
                case 'settings':
                    return <SettingsPage />
                case 'portal-propinas':
                case 'propinas':
                    return <PortalPropinasPage />
                case 'encarregado-notas':
                case 'dashboard':
                    return <EncarregadoNotasPage />
                default:
                    return <EncarregadoNotasPage />
            }
        }

        // Staff login routes (SECRETARIO) — menus by cargo / área
        if (isSecretario) {
            const cargo = secretarioProfile?.cargo
            const isDirPed = cargo === 'DIRECTOR_PEDAGOGICO'
            const isDirAdm = cargo === 'DIRECTOR_ADMINISTRATIVO'
            const staffCfg = (escolaProfile?.configuracoes || {}) as Record<string, unknown>
            const tipoStaff = String(staffCfg.tipo_instituicao || 'MED').toUpperCase()
            const isHigherEdStaff = tipoStaff === 'IES' || tipoStaff === 'CFP'

            switch (currentPage) {
                case 'dashboard':
                    return <Dashboard onNavigate={handleNavigate} searchQuery={searchQuery} />
                case 'settings':
                    return <SettingsPage />
                case 'propinas':
                case 'tuition':
                    if (isDirPed) return <Dashboard onNavigate={handleNavigate} searchQuery={searchQuery} />
                    return <TuitionPaymentsPage searchQuery={searchQuery} />
                case 'teachers':
                    if (isDirAdm) {
                        return <TeachersPage onNavigate={handleNavigate} searchQuery={searchQuery} />
                    }
                    return <Dashboard onNavigate={handleNavigate} searchQuery={searchQuery} />
                case 'classes':
                    if (isDirPed || isDirAdm) {
                        return <ClassesPage onNavigate={handleNavigate} searchQuery={searchQuery} />
                    }
                    return <Dashboard onNavigate={handleNavigate} searchQuery={searchQuery} />
                case 'class-details':
                    if ((isDirPed || isDirAdm) && navigationParams.turmaId) {
                        return <ClassDetailsPage turmaId={navigationParams.turmaId} onNavigate={handleNavigate} />
                    }
                    return <Dashboard onNavigate={handleNavigate} searchQuery={searchQuery} />
                case 'reports':
                    if (isDirPed) {
                        return (
                            <ReportsPage
                                searchQuery={searchQuery}
                                initialTab={reportsInitialTab}
                                initialConselhoTurmaId={reportsInitialTurmaId}
                            />
                        )
                    }
                    return <Dashboard onNavigate={handleNavigate} searchQuery={searchQuery} />
                case 'matriculas':
                    if (!isHigherEdStaff && (isDirPed || isDirAdm)) return <MatriculasPage />
                    return <Dashboard onNavigate={handleNavigate} searchQuery={searchQuery} />
                case 'he-cursos':
                    if (isHigherEdStaff && isDirPed) return <HeCursosPage onNavigate={handleNavigate} />
                    return <Dashboard onNavigate={handleNavigate} searchQuery={searchQuery} />
                case 'he-avaliacao':
                    if (isHigherEdStaff && isDirPed) return <HeAvaliacaoPage onNavigate={handleNavigate} />
                    return <Dashboard onNavigate={handleNavigate} searchQuery={searchQuery} />
                case 'he-pacotes':
                    if (isHigherEdStaff && isDirPed) return <HePacotesPage onNavigate={handleNavigate} />
                    return <Dashboard onNavigate={handleNavigate} searchQuery={searchQuery} />
                case 'he-inscricoes':
                    if (isHigherEdStaff && isDirPed) return <HeInscricoesPage onNavigate={handleNavigate} />
                    return <Dashboard onNavigate={handleNavigate} searchQuery={searchQuery} />
                case 'he-trabalhos-finais':
                    if (tipoStaff === 'IES' && isDirPed) {
                        return <HeTrabalhosFinaisPage onNavigate={handleNavigate} />
                    }
                    return <Dashboard onNavigate={handleNavigate} searchQuery={searchQuery} />
                case 'grades':
                    if (isDirPed) {
                        // IES/CFP: consulta académica directa; MED: via Relatórios / conselho
                        if (isHigherEdStaff) {
                            return <GradesPage searchQuery={searchQuery} />
                        }
                        return (
                            <ReportsPage
                                searchQuery={searchQuery}
                                initialTab={reportsInitialTab}
                                initialConselhoTurmaId={reportsInitialTurmaId}
                            />
                        )
                    }
                    return <Dashboard onNavigate={handleNavigate} searchQuery={searchQuery} />
                case 'avaliacao-desempenho':
                    if (isDirPed || isDirAdm) {
                        return (
                            <AvaliacaoDesempenhoPage
                                onNavigate={handleNavigate}
                                searchQuery={searchQuery}
                            />
                        )
                    }
                    return <Dashboard onNavigate={handleNavigate} searchQuery={searchQuery} />
                case 'avaliacao-desempenho-mapa':
                    if (isDirPed || isDirAdm) {
                        return <MapaGeralAvaliacaoPage onNavigate={handleNavigate} />
                    }
                    return <Dashboard onNavigate={handleNavigate} searchQuery={searchQuery} />
                case 'minhas-avaliacoes':
                    // Art. 25.º — secretário/funcionário regista concordância na própria ficha
                    return <MinhasAvaliacoesPage />
                default:
                    return <Dashboard onNavigate={handleNavigate} searchQuery={searchQuery} />
            }
        }

        // Regular user routes
        switch (currentPage) {
            case 'dashboard':
                return isProfessor ? <ProfessorDashboard /> : <Dashboard onNavigate={handleNavigate} searchQuery={searchQuery} />
            case 'solicitacoes':
                return <ProfessorDocumentRequestsPage />
            case 'minhas-avaliacoes':
                return <MinhasAvaliacoesPage />
            case 'classes':
                return <ClassesPage onNavigate={handleNavigate} searchQuery={searchQuery} />
            case 'class-details':
                return navigationParams.turmaId ? (
                    <ClassDetailsPage turmaId={navigationParams.turmaId} onNavigate={handleNavigate} />
                ) : (
                    <ClassesPage onNavigate={handleNavigate} searchQuery={searchQuery} />
                )
            case 'horarios':
                return isProfessor ? <ProfessorHorariosPage /> : <HorariosPage />
            case 'grades':
                return <GradesPage searchQuery={searchQuery} />
            case 'reports':
                    return (
                        <ReportsPage
                            searchQuery={searchQuery}
                            initialTab={reportsInitialTab}
                            initialConselhoTurmaId={reportsInitialTurmaId}
                        />
                    )
            case 'settings':
                return <SettingsPage />
            case 'teachers':
                return <TeachersPage onNavigate={handleNavigate} searchQuery={searchQuery} />
            case 'staff':
                return <StaffPage onNavigate={handleNavigate} searchQuery={searchQuery} />
            case 'reforma-previsao':
                return <ProvaveisReformasPage />
            case 'subscription':
            case 'escola-subscricao':
                return <SubscriptionPage />
            case 'propinas':
            case 'tuition':
                return <TuitionPaymentsPage searchQuery={searchQuery} />
            case 'secretaries':
                // Legacy route: secretários passam a ser geridos em Funcionários
                return <StaffPage onNavigate={handleNavigate} searchQuery={searchQuery} />
            case 'matriculas':
                return <MatriculasPage />
            case 'censo-escolar':
                return <CensoEscolarPage />
            case 'he-cursos':
                return <HeCursosPage onNavigate={handleNavigate} />
            case 'he-avaliacao':
                return <HeAvaliacaoPage onNavigate={handleNavigate} />
            case 'he-pacotes':
                return <HePacotesPage onNavigate={handleNavigate} />
            case 'he-inscricoes':
                return <HeInscricoesPage onNavigate={handleNavigate} />
            case 'he-trabalhos-finais':
                return <HeTrabalhosFinaisPage onNavigate={handleNavigate} />
            case 'templates':
                return <TemplatesManagement onClose={() => handleNavigate('settings')} />
            case 'avaliacao-desempenho':
                return (
                    <AvaliacaoDesempenhoPage
                        onNavigate={handleNavigate}
                        searchQuery={searchQuery}
                    />
                )
            case 'avaliacao-desempenho-mapa':
                return <MapaGeralAvaliacaoPage onNavigate={handleNavigate} />
            default:
                return <Dashboard onNavigate={handleNavigate} searchQuery={searchQuery} />
        }
    }

    const handleSearch = (query: string) => {
        setSearchQuery(query)
    }

    // Show profile setup modal if escola profile is not configured - blocks access to dashboard
    if (showEscolaSetup) {
        return (
            <EscolaProfileSetupModal
                onComplete={() => setShowEscolaSetup(false)}
            />
        )
    }

    return (
        <>
            <DashboardLayout currentPage={currentPage} onNavigate={handleNavigate} onSearch={handleSearch}>
                <Suspense fallback={<PageSkeleton variant="dashboard" />}>
                    {renderPage()}
                </Suspense>
            </DashboardLayout>
            <PWAInstallPrompt />
            <SystemUpdateAlert />
        </>
    )
}

export default App
