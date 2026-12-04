import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import { AuthProvider } from './contexts/AuthContext.tsx'
import { PWAInstallProvider } from './contexts/PWAInstallContext.tsx'
import { OfflineProvider } from './offline'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        <AuthProvider>
            <OfflineProvider>
                <PWAInstallProvider>
                    <App />
                </PWAInstallProvider>
            </OfflineProvider>
        </AuthProvider>
    </React.StrictMode>,
)
