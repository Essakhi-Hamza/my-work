import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  UserRound,
  X,
} from 'lucide-react'
import { useBackendAuth } from '../../backend/authContext'
import { archiveClient, createClient, listClients, type ClientRow, updateClient } from '../../backend/clientsService'

type ClientRecord = {
  id: string
  name: string
  email: string
  phone: string
  city: string
  rentals: number
  joined: string
}

const demoClients: ClientRecord[] = [
  { id: '1', name: 'Sarah El Amrani', email: 'sarah.elamrani@example.test', phone: '+212 6 12 34 56 78', city: 'Casablanca', rentals: 8, joined: '12 Feb 2024' },
  { id: '2', name: 'Youssef Benali', email: 'youssef.benali@example.test', phone: '+212 6 23 45 67 89', city: 'Rabat', rentals: 5, joined: '04 Jun 2024' },
  { id: '3', name: 'Nadia Karim', email: 'nadia.karim@example.test', phone: '+212 6 34 56 78 90', city: 'Marrakech', rentals: 3, joined: '19 Sep 2024' },
  { id: '4', name: 'Omar Haddad', email: 'omar.haddad@example.test', phone: '+212 6 45 67 89 01', city: 'Tangier', rentals: 1, joined: '07 Jan 2025' },
]

type ClientsPageProps = { t: (key: string) => string }

export default function ClientsPage({ t }: ClientsPageProps) {
  const auth = useBackendAuth()
  const isPreview = auth.status === 'preview'
  const agencyId = auth.agencyId

  const [clients, setClients] = useState<ClientRecord[]>(isPreview ? demoClients : [])
  const [isLoading, setIsLoading] = useState(!isPreview)
  const [pageError, setPageError] = useState('')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [isAdding, setIsAdding] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [isEditing, setIsEditing] = useState(false)

  useEffect(() => {
    if (isPreview || !agencyId) return
    let active = true
    setIsLoading(true)
    setPageError('')
    listClients(agencyId)
      .then((rows) => {
        if (active) setClients(rows.map((row) => toClientRecord(row, t('notProvided'))))
      })
      .catch((cause: unknown) => {
        if (active) setPageError(getErrorMessage(cause))
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agencyId, isPreview])

  useEffect(() => {
    const openNew = () => { setFormError(''); setIsAdding(true) }
    window.addEventListener('luxrent-open-clients', openNew)
    return () => window.removeEventListener('luxrent-open-clients', openNew)
  }, [])

  const selectedClient = clients.find((client) => client.id === selectedId)
  const filteredClients = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase()
    if (!normalizedQuery) return clients
    return clients.filter((client) =>
      [client.name, client.email, client.phone, client.city]
        .some((value) => value.toLocaleLowerCase().includes(normalizedQuery)),
    )
  }, [clients, query])

  const deleteClient = async (clientId: string) => {
    if (!window.confirm(t('deleteClientConfirm'))) return
    setPageError('')
    try {
      if (!isPreview) await archiveClient(clientId)
      setClients((current) => current.filter((client) => client.id !== clientId))
      setSelectedId((current) => current === clientId ? null : current)
    } catch (cause) {
      setPageError(getErrorMessage(cause))
    }
  }

  const addClient = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError('')
    const formData = new FormData(event.currentTarget)
    const name = String(formData.get('name') ?? '').trim()
    const email = String(formData.get('email') ?? '').trim()
    const phone = String(formData.get('phone') ?? '').trim()
    const city = String(formData.get('city') ?? '').trim()

    if (!name || !email || !phone) {
      setFormError(t('clientRequiredFields'))
      return
    }

    setIsSaving(true)
    try {
      if (isPreview) {
        const previewClient: ClientRecord = {
          id: `preview-${Date.now()}`,
          name,
          email,
          phone,
          city: city || t('notProvided'),
          rentals: 0,
          joined: formatDate(new Date()),
        }
        setClients((current) => [previewClient, ...current])
        setSelectedId(previewClient.id)
      } else {
        if (!agencyId) throw new Error('No agency is linked to this account.')
        const row = await createClient(agencyId, { full_name: name, email, phone, city: city || null })
        const record = toClientRecord(row, t('notProvided'))
        setClients((current) => [record, ...current])
        setSelectedId(record.id)
      }
      setIsAdding(false)
    } catch (cause) {
      setFormError(getErrorMessage(cause))
    } finally {
      setIsSaving(false)
    }
  }
  const editClient = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError('')
    if (!selectedClient) return
    const formData = new FormData(event.currentTarget)
    const name = String(formData.get('name') ?? '').trim()
    const email = String(formData.get('email') ?? '').trim()
    const phone = String(formData.get('phone') ?? '').trim()
    const city = String(formData.get('city') ?? '').trim()
    if (!name || !email || !phone) {
      setFormError(t('clientRequiredFields'))
      return
    }
    setIsSaving(true)
    try {
      if (!isPreview) {
        if (!agencyId) throw new Error('No agency is linked to this account.')
        const row = await updateClient(selectedClient.id, {
          full_name: name,
          email,
          phone,
          city: city || null,
        })
        setClients((current) =>
          current.map((c) =>
            c.id === selectedClient.id ? toClientRecord(row, t('notProvided')) : c,
          ),
        )
      } else {
        setClients((current) =>
          current.map((c) =>
            c.id === selectedClient.id ? { ...c, name, email, phone, city: city || t('notProvided') } : c,
          ),
        )
      }
      setIsEditing(false)
    } catch (cause) {
      setFormError(getErrorMessage(cause))
    } finally {
      setIsSaving(false)
    }
  }
  return (
    <div className="clients-page">
      <div className="clients-heading">
        <div>
          <p className="section-kicker">LUXRENT</p>
          <h2>{t('clientDirectory')}</h2>
          <p className="clients-subtitle">{t('clientDirectorySubtitle')}</p>
        </div>
        {!selectedClient && (
          <button type="button" className="clients-primary-button" onClick={() => { setFormError(''); setIsAdding(true) }}>
            <Plus size={18} />{t('addClient')}
          </button>
        )}
      </div>

      {isPreview && (
        <div className="clients-demo-notice">
          <ShieldAlert size={18} />
          <div><strong>{t('demoTag')}</strong><span>{t('clientDemoNotice')}</span></div>
        </div>
      )}

      {pageError && <p className="client-form-error" role="alert">{pageError}</p>}

      {selectedClient ? (
        <section className="client-profile panel">
          <button type="button" className="client-back-button" onClick={() => setSelectedId(null)}>
            <ArrowLeft size={17} />{t('backToClients')}
          </button>
          <div className="client-profile-heading">
            <div className="client-avatar">{getInitials(selectedClient.name)}</div>
            <div className="client-profile-name"><h3>{selectedClient.name}</h3><span>{t('clientSince')} {selectedClient.joined}</span></div>
            {isPreview && <span className="client-demo-badge">{t('demoTag')}</span>}
            <button type="button" className="clients-primary-button" onClick={() => { setFormError(''); setIsEditing(true) }}><Pencil size={16} /> Modifier</button><button type="button" className="clients-primary-button" onClick={() => void deleteClient(selectedClient.id)}><Trash2 size={16} /> {t('deleteClient')}</button>
          </div>

          <div className="client-stat-grid">
            <div><span>{t('rentalHistoryCount')}</span><strong>{selectedClient.rentals}</strong></div>
            <div><span>{t('activeRentals')}</span><strong>0</strong></div>
            <div><span>{t('outstandingBalance')}</span><strong>{'\u2014'}</strong></div>
          </div>

          <div className="client-profile-columns">
            <section className="client-info-card">
              <h4>{t('contactInformation')}</h4>
              <div className="client-info-row"><Mail size={17} /><div><span>{t('emailAddress')}</span><strong>{selectedClient.email}</strong></div></div>
              <div className="client-info-row"><Phone size={17} /><div><span>{t('phoneNumber')}</span><strong>{selectedClient.phone}</strong></div></div>
              <div className="client-info-row"><MapPin size={17} /><div><span>{t('city')}</span><strong>{selectedClient.city}</strong></div></div>
            </section>
          </div>

          <section className="client-info-card client-history-card">
            <h4>{t('rentalHistory')}</h4>
            <div className="client-empty-state"><UserRound size={20} /><p>{t('historyNotConnected')}</p></div>
          </section>
        </section>
      ) : (
        <section className="panel client-directory">
          <div className="client-list-toolbar">
            <div className="client-search"><Search size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('searchClients')} aria-label={t('searchClients')} /></div>
            <span className="client-result-count">{filteredClients.length} {t('clientsShown')}</span>
          </div>

          {isLoading ? (
            <div className="client-no-results" role="status"><p>{t('authLoading')}</p></div>
          ) : filteredClients.length ? (
            <div className="client-table-scroll">
              <table className="client-table" style={{ tableLayout: 'fixed', width: '100%' }}>
<colgroup><col style={{ width: '30%' }} /><col style={{ width: '30%' }} /><col style={{ width: '20%' }} /><col style={{ width: '20%' }} /></colgroup>
                <thead><tr><th>{t('clientName')}</th><th>{t('contactInformation')}</th><th>{t('city')}</th><th>{t('rentalHistoryCount')}</th></tr></thead>
                <tbody>
                  {filteredClients.map((client) => (
                    <tr key={client.id} onClick={() => setSelectedId(client.id)} style={{ cursor: 'pointer' }}>
                      <td><button type="button" className="client-name-button"><span className="client-avatar-small">{getInitials(client.name)}</span><strong>{client.name}</strong></button></td>
                      <td><span className="client-table-email">{client.email}</span><span className="client-table-phone">{client.phone}</span></td>
                      <td>{client.city}</td>
                      <td><span className="rental-count-pill">{client.rentals}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="client-no-results"><Search size={22} /><p>{t('noClientsFound')}</p></div>
          )}
        </section>
      )}

      {isAdding && (
        <div className="client-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !isSaving) setIsAdding(false) }}>
          <section className="client-modal" role="dialog" aria-modal="true" aria-labelledby="add-client-title">
            <div className="client-modal-heading"><div><p className="section-kicker">{isPreview ? t('demoTag') : 'LUXRENT'}</p><h3 id="add-client-title">{t('addClient')}</h3></div><button type="button" className="icon-quiet" onClick={() => setIsAdding(false)} aria-label={t('close')}><X size={19} /></button></div>
            {isPreview && <p className="client-modal-note">{t('clientFormDemoNotice')}</p>}
            <form onSubmit={(event) => void addClient(event)}>
              <label>{t('fullName')}<input name="name" autoComplete="name" required /></label>
              <label>{t('emailAddress')}<input name="email" type="email" autoComplete="email" required /></label>
              <label>{t('phoneNumber')}<input name="phone" type="tel" autoComplete="tel" required /></label>
              <label>{t('city')}<input name="city" autoComplete="address-level2" /></label>
              {formError && <p className="client-form-error" role="alert">{formError}</p>}
              <div className="client-modal-actions">
                <button type="button" className="client-cancel-button" onClick={() => setIsAdding(false)} disabled={isSaving}>{t('cancel')}</button>
                <button type="submit" className="clients-primary-button" disabled={isSaving}>{t('addClient')}</button>
              </div>
            </form>
          </section>
        </div>
      )}
      {isEditing && selectedClient && (
        <div className="client-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !isSaving) setIsEditing(false) }}>
          <section className="client-modal" role="dialog" aria-modal="true">
            <div className="client-modal-heading"><div><h3>Modifier</h3></div><button type="button" className="icon-quiet" onClick={() => setIsEditing(false)} aria-label={t('close')}><X size={19} /></button></div>
            <form onSubmit={(event) => void editClient(event)}>
              <label>{t('fullName')}<input name="name" defaultValue={selectedClient.name} required /></label>
              <label>{t('emailAddress')}<input name="email" type="email" defaultValue={selectedClient.email} required /></label>
              <label>{t('phoneNumber')}<input name="phone" type="tel" defaultValue={selectedClient.phone} required /></label>
              <label>{t('city')}<input name="city" defaultValue={selectedClient.city === t('notProvided') ? '' : selectedClient.city} /></label>
              {formError && <p className="client-form-error" role="alert">{formError}</p>}
              <div className="client-modal-actions">
                <button type="button" className="client-cancel-button" onClick={() => setIsEditing(false)} disabled={isSaving}>{t('cancel')}</button>
                <button type="submit" className="clients-primary-button" disabled={isSaving}>{t('saveChanges')}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  )
}

function toClientRecord(row: ClientRow, notProvided: string): ClientRecord {
  return {
    id: row.id,
    name: row.full_name,
    email: row.email ?? '',
    phone: row.phone,
    city: row.city ?? notProvided,
    rentals: 0,
    joined: formatDate(new Date(row.created_at)),
  }
}

function formatDate(date: Date) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date)
}

function getInitials(name: string) {
  return name.split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join('').toLocaleUpperCase()
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
