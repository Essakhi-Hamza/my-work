import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  CalendarDays,
  CarFront,
  ChevronRight,
  Fuel,
  Gauge,
  ImagePlus,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { getSupabaseClient, isSupabaseConfigured } from '../../backend/supabaseClient'

type VehicleStatus = 'available' | 'reserved' | 'rented' | 'maintenance'
const STATUS_OPTIONS: readonly VehicleStatus[] = ['available', 'reserved', 'rented', 'maintenance']
const currentYear = new Date().getFullYear()
const PHOTO_BUCKET = 'vehicle-photos'

type Vehicle = {
  id: string
  agency_id: string
  brand: string
  model: string
  model_year: number
  registration_number: string
  daily_price: number
  transmission: string
  fuel_type: string
  seats: number
  status: VehicleStatus
  insurance_expires_on: string | null
  inspection_expires_on: string | null
  mileage_km: number
  archived_at: string | null
  images: string[]
}

type VehiclesPageProps = {
  t: (key: string) => string
  agencyId: string
}

export default function VehiclesPage({ t, agencyId }: VehiclesPageProps) {
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | VehicleStatus>('all')
  const [showArchived, setShowArchived] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [isAdding, setIsAdding] = useState(false)
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const loadVehicles = useCallback(async () => {
    if (!agencyId || !isSupabaseConfigured()) return
    setLoading(true)
    setError('')

    try {
      const supabase = await getSupabaseClient()
      let dbQuery = supabase
        .from('vehicles')
        .select('*')
        .eq('agency_id', agencyId)
        .order('created_at', { ascending: false })

      dbQuery = showArchived ? dbQuery.not('archived_at', 'is', null) : dbQuery.is('archived_at', null)

      if (statusFilter !== 'all') {
        dbQuery = dbQuery.eq('status', statusFilter)
      }

      const { data, error: fetchError } = await dbQuery
      if (fetchError) {
        setError(fetchError.message)
        return
      }

      const rows = (data ?? []) as Vehicle[]
      setVehicles(
        rows.map((row) => ({
          ...row,
          images: Array.isArray(row.images) ? row.images : [],
        }))
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load vehicles.')
    } finally {
      setLoading(false)
    }
  }, [agencyId, statusFilter, showArchived])

  useEffect(() => {
    void loadVehicles()
  }, [loadVehicles])

  const selectedVehicle = vehicles.find((vehicle) => vehicle.id === selectedId)
  const editingVehicle = vehicles.find((vehicle) => vehicle.id === editingId)

  const filteredVehicles = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase()
    return vehicles.filter((vehicle) => {
      if (!normalizedQuery) return true
      return [vehicle.brand, vehicle.model, vehicle.registration_number].some((value) =>
        value.toLocaleLowerCase().includes(normalizedQuery)
      )
    })
  }, [query, vehicles])

  const closeForm = () => {
    setIsAdding(false)
    setEditingId(null)
    setError('')
  }

  const uploadVehiclePhotos = async (files: File[]): Promise<string[]> => {
    const supabase = await getSupabaseClient()
    const uploadedUrls: string[] = []

    for (const file of files) {
      const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg'
      const filePath = `${agencyId}/${crypto.randomUUID()}.${extension}`

      const { error: uploadError } = await supabase.storage
        .from(PHOTO_BUCKET)
        .upload(filePath, file, {
          cacheControl: '3600',
          upsert: false,
        })

      if (uploadError) {
        throw new Error(`Photo upload failed: ${uploadError.message}`)
      }

      const { data } = supabase.storage.from(PHOTO_BUCKET).getPublicUrl(filePath)
      uploadedUrls.push(data.publicUrl)
    }

    return uploadedUrls
  }

  const saveVehicle = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')

    if (!agencyId) {
      setError('Missing agency ID.')
      return
    }
    if (!isSupabaseConfigured()) {
      setError('Supabase is not configured.')
      return
    }

    const formData = new FormData(event.currentTarget)
    const brand = String(formData.get('brand') ?? '').trim()
    const model = String(formData.get('model') ?? '').trim()
    const registrationNumber = String(formData.get('plate') ?? '').trim().toUpperCase()
    const modelYear = Number(formData.get('year'))
    const dailyPrice = Number(formData.get('price'))
    const seats = Number(formData.get('seats'))
    const mileageKm = Number(formData.get('mileage') ?? 0)
    const status = String(formData.get('status') ?? 'available') as VehicleStatus

    if (
      !brand ||
      !model ||
      !registrationNumber ||
      !Number.isInteger(modelYear) ||
      modelYear < 1950 ||
      modelYear > 2100 ||
      !Number.isFinite(dailyPrice) ||
      dailyPrice <= 0 ||
      !Number.isFinite(mileageKm) ||
      mileageKm < 0 ||
      !Number.isInteger(seats) ||
      seats < 1 ||
      seats > 100 ||
      !STATUS_OPTIONS.includes(status)
    ) {
      setError(t('vehicleRequiredFields'))
      return
    }

    const files = formData
      .getAll('photos')
      .filter((file): file is File => file instanceof File && file.size > 0)

    setSaving(true)
    try {
      const images = files.length
        ? await uploadVehiclePhotos(files)
        : editingVehicle?.images ?? []

      const payload = {
        agency_id: agencyId,
        brand,
        model,
        model_year: modelYear,
        registration_number: registrationNumber,
        daily_price: dailyPrice,
        seats,
        transmission: String(formData.get('transmission') ?? 'Automatic'),
        fuel_type: String(formData.get('fuel') ?? 'Diesel'),
        status,
        insurance_expires_on: String(formData.get('insuranceExpiry') ?? '') || null,
        inspection_expires_on: String(formData.get('inspectionExpiry') ?? '') || null,
        mileage_km: mileageKm,
        images,
      }

      const supabase = await getSupabaseClient()

      if (editingVehicle) {
        const { data, error: updateError } = await supabase
          .from('vehicles')
          .update(payload)
          .eq('id', editingVehicle.id)
          .eq('agency_id', agencyId)
          .select('*')
          .single()

        if (updateError) {
          setError(
            updateError.code === '23505'
              ? 'A vehicle with this registration number already exists in this agency.'
              : updateError.message
          )
          return
        }

        const updated = data as Vehicle
        setVehicles((current) =>
          current.map((item) => (item.id === editingVehicle.id ? updated : item))
        )
        setSelectedId(editingVehicle.id)
      } else {
        const { data, error: insertError } = await supabase
          .from('vehicles')
          .insert(payload)
          .select('*')
          .single()

        if (insertError) {
          setError(
            insertError.code === '23505'
              ? 'A vehicle with this registration number already exists in this agency.'
              : insertError.message
          )
          return
        }

        const created = data as Vehicle
        setVehicles((current) => [created, ...current])
        setSelectedId(created.id)
      }

      closeForm()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save vehicle.')
    } finally {
      setSaving(false)
    }
  }

  const handleArchive = async (vehicleId: string) => {
    setError('')
    if (!isSupabaseConfigured()) return

    try {
      const supabase = await getSupabaseClient()
      const { error: archiveError } = await supabase
        .from('vehicles')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', vehicleId)
        .eq('agency_id', agencyId)

      if (archiveError) {
        setError(archiveError.message)
        return
      }

      if (selectedId === vehicleId) {
        setSelectedId(null)
      }
      await loadVehicles()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to archive vehicle.')
    }
  }

  const handleDelete = async (vehicleId: string) => {
    setError('')
    if (!isSupabaseConfigured()) return

    const target = vehicles.find((item) => item.id === vehicleId)
    if (!window.confirm(`Archive ${target ? `${target.brand} ${target.model}` : 'this vehicle'}? Its record will be preserved.`)) {
      return
    }

    try {
      const supabase = await getSupabaseClient()

      if (target?.images?.length) {
        const storagePaths = target.images
          .map((url) => url.split(`/${PHOTO_BUCKET}/`)[1])
          .filter((path): path is string => Boolean(path))
        if (storagePaths.length) {
          await supabase.storage.from(PHOTO_BUCKET).remove(storagePaths)
        }
      }

      const { error: archiveError } = await supabase
        .from('vehicles')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', vehicleId)
        .eq('agency_id', agencyId)

      if (archiveError) {
        setError(archiveError.message)
        return
      }

      if (selectedId === vehicleId) setSelectedId(null)
      await loadVehicles()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to archive vehicle.')
    }
  }

  const openAddForm = () => {
    setSelectedId(null)
    setEditingId(null)
    setError('')
    setIsAdding(true)
  }

  useEffect(() => {
    const openNew = () => openAddForm()
    window.addEventListener('luxrent-open-vehicles', openNew)
    return () => window.removeEventListener('luxrent-open-vehicles', openNew)
  }, [])

  return (
    <div className="vehicles-page">
      <div className="vehicles-heading">
        <div>
          <p className="section-kicker">LUXRENT</p>
          <h2>{t('fleetManagement')}</h2>
          <p>{t('fleetSubtitle')}</p>
        </div>
        {!selectedVehicle && (
          <button type="button" className="clients-primary-button" onClick={openAddForm}>
            <Plus size={18} />
            {t('addVehicle')}
          </button>
        )}
      </div>

      {error && <p className="client-form-error" role="alert">{error}</p>}

      {selectedVehicle ? (
        <VehicleDetails
          vehicle={selectedVehicle}
          t={t}
          now={now}
          onBack={() => setSelectedId(null)}
          onEdit={() => {
            setEditingId(selectedVehicle.id)
            setError('')
          }}
          onArchive={() => void handleArchive(selectedVehicle.id)}
          onDelete={() => void handleDelete(selectedVehicle.id)}
        />
      ) : (
        <>
          <div className="vehicle-summary">
            {STATUS_OPTIONS.map((status) => (
              <button
                type="button"
                className={`vehicle-summary-item ${statusFilter === status ? 'vehicle-summary-selected' : ''}`}
                key={status}
                onClick={() => setStatusFilter(statusFilter === status ? 'all' : status)}
              >
                <span className={`vehicle-summary-dot status-${status}`} />
                <span>{t(`vehicleStatus_${status}`)}</span>
                <strong>{vehicles.filter((vehicle) => vehicle.status === status).length}</strong>
              </button>
            ))}
          </div>

          <section className="panel vehicle-directory">
            <div className="vehicle-toolbar">
              <div className="client-search">
                <Search size={18} />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t('searchVehicles')}
                  aria-label={t('searchVehicles')}
                />
              </div>
              <label className="vehicle-status-filter">
                <span>{t('filterByStatus')}</span>
                <select
                  value={statusFilter}
                  onChange={(event) => setStatusFilter(event.target.value as 'all' | VehicleStatus)}
                >
                  <option value="all">{t('allStatuses')}</option>
                  {STATUS_OPTIONS.map((status) => (
                    <option value={status} key={status}>
                      {t(`vehicleStatus_${status}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={showArchived}
                  onChange={(event) => setShowArchived(event.target.checked)}
                />
                Show archived
              </label>
            </div>

            {loading ? (
              <p>Loading...</p>
            ) : filteredVehicles.length ? (
              <div className="vehicle-card-grid">
                {filteredVehicles.map((vehicle) => (
                  <article className="vehicle-card" key={vehicle.id}>
                    <button
                      type="button"
                      className="vehicle-card-open"
                      onClick={() => setSelectedId(vehicle.id)}
                      aria-label={`${t('openVehicleDetails')}: ${vehicle.brand} ${vehicle.model}`}
                    >
                      <VehicleImage vehicle={vehicle} t={t} />
                      <div className="vehicle-card-body">
                        <div className="vehicle-name-row">
                          <div>
                            <p>{vehicle.brand}</p>
                            <h3>{vehicle.model}</h3>
                          </div>
                          <ChevronRight size={17} />
                        </div>
                        <div className="vehicle-plate">
                          {vehicle.registration_number} <span>·</span> {vehicle.model_year}
                        </div>
                        <div className="vehicle-spec-row">
                          <span><Users size={15} />{vehicle.seats}</span>
                          <span><Fuel size={15} />{vehicle.fuel_type}</span>
                          <span><Gauge size={15} />{vehicle.transmission}</span>
                        </div>
                        <div className="vehicle-card-footer">
                          <span className={`vehicle-status-badge status-${vehicle.status}`}>
                            <i />
                            {t(`vehicleStatus_${vehicle.status}`)}
                          </span>
                          <strong>
                            {formatPrice(vehicle.daily_price)} <small>MAD / {t('day')}</small>
                          </strong>
                        </div>
                      </div>
                    </button>
                  </article>
                ))}
              </div>
            ) : (
              <div className="client-no-results">
                <Search size={22} />
                <p>{t('noVehiclesFound')}</p>
              </div>
            )}
          </section>
        </>
      )}

      {(isAdding || editingVehicle) && (
        <div
          className="client-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) closeForm()
          }}
        >
          <section className="client-modal vehicle-modal" role="dialog" aria-modal="true" aria-labelledby="vehicle-form-title">
            <div className="client-modal-heading">
              <div>
                <h3 id="vehicle-form-title">{editingVehicle ? t('editVehicle') : t('addVehicle')}</h3>
              </div>
              <button type="button" className="icon-quiet" onClick={closeForm} disabled={saving} aria-label={t('close')}>
                <X size={19} />
              </button>
            </div>
            <form key={editingVehicle?.id ?? 'new'} onSubmit={(event) => void saveVehicle(event)}>
              <div className="vehicle-form-grid">
                <label>{t('brand')}<input name="brand" defaultValue={editingVehicle?.brand} required /></label>
                <label>{t('model')}<input name="model" defaultValue={editingVehicle?.model} required /></label>
                <label>{t('year')}<input name="year" type="number" min="1950" max="2100" defaultValue={editingVehicle?.model_year ?? currentYear} required /></label>
                <label>{t('registrationNumber')}<input name="plate" defaultValue={editingVehicle?.registration_number} required /></label>
                <label>{t('dailyPrice')}<input name="price" type="number" min="1" step="1" defaultValue={editingVehicle?.daily_price} required /></label>
                <label>{t('numberOfSeats')}<input name="seats" type="number" min="1" max="100" defaultValue={editingVehicle?.seats ?? 5} required /></label>
                <label>{t('transmission')}<select name="transmission" defaultValue={editingVehicle?.transmission ?? 'Automatic'}><option>Automatic</option><option>Manual</option></select></label>
                <label>{t('fuelType')}<select name="fuel" defaultValue={editingVehicle?.fuel_type ?? 'Diesel'}><option>Diesel</option><option>Petrol</option><option>Hybrid</option><option>Electric</option></select></label>
                <label>{t('vehicleStatus')}<select name="status" defaultValue={editingVehicle?.status ?? 'available'}>{STATUS_OPTIONS.map((status) => <option value={status} key={status}>{t(`vehicleStatus_${status}`)}</option>)}</select></label>
                <label>{t('mileage')}<input name="mileage" type="number" min="0" defaultValue={editingVehicle?.mileage_km ?? 0} /></label>
                <label>{t('insuranceExpiry')}<input name="insuranceExpiry" type="date" defaultValue={editingVehicle?.insurance_expires_on ?? ''} /></label>
                <label>{t('inspectionExpiry')}<input name="inspectionExpiry" type="date" defaultValue={editingVehicle?.inspection_expires_on ?? ''} /></label>
              </div>
              <label className="vehicle-photo-input">
                <ImagePlus size={18} />
                {t('vehiclePhotos')}
                <input name="photos" type="file" accept="image/*" multiple />
              </label>
              {error && <p className="client-form-error" role="alert">{error}</p>}
              <div className="client-modal-actions">
                <button type="button" className="client-cancel-button" onClick={closeForm} disabled={saving}>{t('cancel')}</button>
                <button type="submit" className="clients-primary-button" disabled={saving}>
                  {saving ? 'Saving...' : editingVehicle ? t('saveChanges') : t('addVehicle')}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  )
}

function VehicleImage({ vehicle, t }: { vehicle: Vehicle; t: (key: string) => string }) {
  return (
    <div className="vehicle-image">
      {vehicle.images?.[0] ? (
        <img src={vehicle.images[0]} alt={`${vehicle.brand} ${vehicle.model}`} />
      ) : (
        <div className="vehicle-image-placeholder">
          <CarFront size={54} strokeWidth={1.2} />
          <span>LUXRENT FLEET</span>
        </div>
      )}
      <span className={`vehicle-status-badge status-${vehicle.status}`}>
        <i />
        {t(`vehicleStatus_${vehicle.status}`)}
      </span>
    </div>
  )
}

function VehicleDetails({
  vehicle,
  t,
  onBack,
  onEdit,
  onArchive,
  onDelete,
  now,
}: {
  vehicle: Vehicle
  t: (key: string) => string
  onBack: () => void
  onEdit: () => void
  onArchive: () => void
  onDelete: () => void
  now: number
}) {
  return (
    <section className="panel vehicle-detail">
      <div className="vehicle-detail-actions">
        <button type="button" className="client-back-button" onClick={onBack}>
          <ArrowLeft size={17} />
          {t('backToFleet')}
        </button>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button type="button" className="client-cancel-button" onClick={onDelete}>
            <Trash2 size={16} />
            Delete
          </button>
          {!vehicle.archived_at && (
            <button type="button" className="client-cancel-button" onClick={onArchive}>
              Archive
            </button>
          )}
          <button type="button" className="clients-primary-button" onClick={onEdit}>
            <Pencil size={16} />
            {t('editVehicle')}
          </button>
        </div>
      </div>
      <div className="vehicle-detail-hero">
        <VehicleImage vehicle={vehicle} t={t} />
        <div>
          <p className="section-kicker">{vehicle.model_year} · {vehicle.registration_number}</p>
          <h3>{vehicle.brand} {vehicle.model}</h3>
          <strong>{formatPrice(vehicle.daily_price)} <small>MAD / {t('day')}</small></strong>
        </div>
      </div>
      {vehicle.images && vehicle.images.length > 1 && (
        <div className="vehicle-image-gallery">
          {vehicle.images.map((image, index) => (
            <img src={image} alt={`${vehicle.brand} ${vehicle.model} ${index + 1}`} key={image} />
          ))}
        </div>
      )}
      <div className="vehicle-detail-grid">
        <section className="client-info-card">
          <h4>{t('vehicleSpecifications')}</h4>
          <div className="vehicle-spec-detail"><span>{t('transmission')}</span><strong>{vehicle.transmission}</strong></div>
          <div className="vehicle-spec-detail"><span>{t('fuelType')}</span><strong>{vehicle.fuel_type}</strong></div>
          <div className="vehicle-spec-detail"><span>{t('numberOfSeats')}</span><strong>{vehicle.seats}</strong></div>
          <div className="vehicle-spec-detail"><span>{t('mileage')}</span><strong>{vehicle.mileage_km.toLocaleString()} km</strong></div>
        </section>
        <section className="client-info-card">
          <h4>{t('vehicleDocuments')}</h4>
          <div className="vehicle-document-row">
            <CalendarDays size={17} />
            <div><span>{t('insuranceExpiry')}</span><strong>{formatDate(vehicle.insurance_expires_on ?? '')}</strong></div>
            <ExpiryStatus date={vehicle.insurance_expires_on ?? ''} now={now} t={t} />
          </div>
          <div className="vehicle-document-row">
            <CalendarDays size={17} />
            <div><span>{t('inspectionExpiry')}</span><strong>{formatDate(vehicle.inspection_expires_on ?? '')}</strong></div>
            <ExpiryStatus date={vehicle.inspection_expires_on ?? ''} now={now} t={t} />
          </div>
          <div className="vehicle-empty-docs">
            <ShieldAlert size={17} />
            <p>{t('vehicleDocsNotUploaded')}</p>
          </div>
        </section>
      </div>
      <section className="client-info-card vehicle-history">
        <h4>{t('vehicleHistory')}</h4>
        <div className="client-empty-state">
          <CarFront size={19} />
          <p>{t('vehicleHistoryNotConnected')}</p>
        </div>
      </section>
    </section>
  )
}

function ExpiryStatus({ date, now, t }: { date: string; now: number; t: (key: string) => string }) {
  const daysRemaining = date ? Math.ceil((new Date(`${date}T23:59:59`).getTime() - now) / 86400000) : null
  if (daysRemaining === null) return <span className="expiry-pill">{t('dateNotSet')}</span>
  if (daysRemaining < 0) return <span className="expiry-pill expiry-overdue">{t('expired')}</span>
  if (daysRemaining <= 30) return <span className="expiry-pill expiry-warning">{t('expiresSoon')}</span>
  return <span className="expiry-pill expiry-ok">{t('upToDate')}</span>
}

function formatPrice(price: number) {
  return new Intl.NumberFormat('fr-MA').format(price)
}

function formatDate(date: string) {
  if (!date) return '—'
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(`${date}T00:00:00`))
}