import { useState } from 'react'
import { Activity, Globe2, LockKeyhole, Plus, Settings2, ShieldAlert, Users } from 'lucide-react'
import { useBackendAuth } from '../../backend/authContext'
import { isSupabaseConfigured } from '../../backend/supabaseClient'

// REMOVE line 35: const supabase = await import(...)  ← REMOVE THIS

type Props = {
  t: (key: string) => string
  language: string
  onLanguageChange: (language: 'en' | 'fr' | 'ar') => void
}

export default function SettingsPage({ t, language, onLanguageChange }: Props) {
  const auth = useBackendAuth()
  const environmentConfigured = isSupabaseConfigured()
  const authenticated = auth.status === 'ready'
  const [signOutError, setSignOutError] = useState('')

  const handleSignOut = async () => {
    setSignOutError('')
    try {
      await auth.signOut()
    } catch (cause) {
      setSignOutError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  return (
    <div className="settings-page">
      <div className="settings-heading">
        <div>
          <p className="section-kicker">LUXRENT</p>
          <h2>{t('settings')}</h2>
          <p>{t('settingsSubtitle')}</p>
        </div>
      </div>

      <section className="panel settings-status-panel">
        <div className="panel-heading">
          <div><h3>{t('connectionStatus')}</h3><p>{t('supabaseStatus')}</p></div>
        </div>
        <div className="settings-status-row">
          <span>{t('supabaseConfigured')}</span>
          <span className={environmentConfigured ? 'settings-status-ok' : 'settings-status-bad'}>{environmentConfigured ? t('connected') : t('notConfigured')}</span>
        </div>
        <div className="settings-status-row">
          <span>{t('authStatus')}</span>
          <span className={authenticated ? 'settings-status-ok' : 'settings-status-bad'}>{authenticated ? t('settingsAuthActive') : t('settingsAuthSignedOut')}</span>
        </div>
        {signOutError && <p className="client-form-error" role="alert">{signOutError}</p>}
        <button type="button" className="clients-primary-button" onClick={handleSignOut} disabled={!authenticated}>{t('authSignOut')}</button>
      </section>
    </div>
  )
}