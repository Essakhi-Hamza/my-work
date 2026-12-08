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
  const [addEmployee, setAddEmployee] = useState(false)
  const [employee, setEmployee] = useState({
    fullName: '',
    email: '',
    phone: '',
    role: 'employee' as 'owner' | 'manager' | 'employee',
    hireDate: new Date(),
    status: 'active' as 'active' | 'inactive',
    password: ''
  })
  useEffect(() => {
    const locale = language === 'ar' ? 'ar-MA' : language === 'fr' ? 'fr-FR' : 'en-GB'
    const formatDate = (d: Date) => d.toLocaleDateString(locale)
    return
  }, [])
  
}