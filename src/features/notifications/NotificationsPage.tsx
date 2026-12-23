import { useEffect, useState } from 'react'
import { Bell, Check, Clock3, Mail, MessageCircle, Search, ShieldAlert } from 'lucide-react'
import { useBackendAuth } from '../../backend/authContext'
import { listNotificationEvents, markNotificationRead, markAllNotificationEventsRead } from '../../backend/notificationsService'

type Props = { t: (key: string) => string; language: string; onNavigate: (page: string) => void }
type NotificationKind = 'overdue' | 'dueSoon' | 'balance' | 'payment_due' | 'document_expiry'

export default function NotificationsPage({ t, language, onNavigate }: Props) {
  const auth = useBackendAuth()
  const agencyId = auth.agencyId
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'unread'>('all')
  const [readIds, setReadIds] = useState<string[]>([])
  const [_now, setNow] = useState(() => Date.now())
  const [notificationsFromSupabase, setNotificationsFromSupabase] = useState<
    Array<{
      id: string
      kind: NotificationKind
      rentalId: number
      client: string
      vehicle: string
      detail: string
      date: string
    }>
  >([])
  const locale = language === 'ar' ? 'ar-MA' : language === 'fr' ? 'fr-FR' : 'en-GB'
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  // Track read notification IDs in Supabase when agency is available
  useEffect(() => {
    if (!agencyId || readIds.length === 0) return
    void (async () => {
      for (const id of readIds) {
        try {
          await markNotificationRead(id, agencyId)
        } catch {
          // Ignore individual read failures
        }
      }
    })()
  }, [agencyId, readIds])

  // Fetch notifications from Supabase when agencyId changes
  useEffect(() => {
    if (!agencyId) return
    ;(async () => {
      try {
        const events = await listNotificationEvents(agencyId)
        // Transform Supabase events to match the UI format
        const transformed = events.map((event: any) => ({
          id: event.id,
          kind: event.event_type as NotificationKind,
          rentalId: event.booking_id ? Number(event.booking_id.split('-')[1] || parseInt(event.id.slice(-4))) : parseInt(event.id.slice(-4)),
          client: event.clients?.full_name || 'Unknown',
          vehicle: event.fleet_bookings?.vehicles?.registration_number || 'Unknown vehicle',
          detail: event.event_type,
          date: event.created_at,
        }))
        setNotificationsFromSupabase(transformed)
      } catch (error) {
        console.error('Failed to fetch notifications:', error)
        setNotificationsFromSupabase([])
      }
    })()
  }, [agencyId])

  const notifications = notificationsFromSupabase.length > 0 ? notificationsFromSupabase : []
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const filtered = notifications.filter((notification) =>
    (filter === 'all' || !readIds.includes(notification.id)) &&
    (!normalizedQuery || [notification.client, notification.vehicle, notification.detail, t(`notification_${notification.kind}`)]
      .some((value) => value.toLocaleLowerCase().includes(normalizedQuery))),
  )

  const markRead = async (id: string) => {
    setReadIds((current) => current.includes(id) ? current : [...current, id])
    if (agencyId) {
      try {
        await markNotificationRead(id, agencyId)
      } catch {
        // Ignore read failures
      }
    }
  }
  const markAllRead = async () => {
    const next = [...new Set([...readIds, ...notifications.map((item) => item.id)])]
    setReadIds(next)
    if (agencyId) {
      try {
        await markAllNotificationEventsRead(agencyId)
      } catch {
        // Ignore read failures
      }
    }
  }
  const formatDate = (value: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  const unreadCount = notifications.filter((item) => !readIds.includes(item.id)).length

  return (
    <div className="notifications-page">
      <div className="notifications-heading">
        <div><p className="section-kicker">LUXRENT</p><h2>{t('notificationsTitle')}</h2><p>{t('notificationsSubtitle')}</p></div>
        <button type="button" className="secondary-action" onClick={markAllRead} disabled={!unreadCount}><Check size={17} />{t('markAllRead')}</button>
      </div>

      <div className="clients-demo-notice"><ShieldAlert size={18} /><div><strong>{t('demoTag')}</strong><span>{t('notificationsDemoNotice')}</span></div></div>

      <section className="notification-policy-grid">
        <article className="notification-policy-card">
          <span className="notification-channel-icon"><MessageCircle size={19} /></span>
          <div><strong>{t('whatsappChannel')}</strong><span>{t('channelNotConnected')}</span></div>
          <span className="notification-channel-status">{t('notConnected')}</span>
        </article>
        <article className="notification-policy-card">
          <span className="notification-channel-icon"><Mail size={19} /></span>
          <div><strong>{t('emailChannel')}</strong><span>{t('channelNotConnected')}</span></div>
          <span className="notification-channel-status">{t('notConnected')}</span>
        </article>
        <article className="notification-policy-card notification-reminder-policy">
          <span className="notification-channel-icon"><Clock3 size={19} /></span>
          <div><strong>{t('returnReminderPolicy')}</strong><span>{t('sixHourReminderPolicy')}</span></div>
          <span className="notification-channel-status">{t('schedulerUnavailable')}</span>
        </article>
      </section>

      <section className="panel notifications-directory">
        <div className="notification-toolbar">
          <label className="client-search"><Search size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('searchNotifications')} aria-label={t('searchNotifications')} /></label>
          <div className="notification-filter" role="group" aria-label={t('notificationFilter')}>
            <button type="button" className={filter === 'all' ? 'notification-filter-active' : ''} onClick={() => setFilter('all')}>{t('allNotifications')} <span>{notifications.length}</span></button>
            <button type="button" className={filter === 'unread' ? 'notification-filter-active' : ''} onClick={() => setFilter('unread')}>{t('unreadNotifications')} <span>{unreadCount}</span></button>
          </div>
        </div>
        {filtered.length ? (
          <div className="notification-list">
            {filtered.map((notification) => {
              const isRead = readIds.includes(notification.id)
              return (
                <article className={`notification-item ${isRead ? 'notification-read' : ''}`} key={notification.id}>
                  <span className={`notification-item-icon notification-${notification.kind}`}><Bell size={18} /></span>
                  <div className="notification-item-main">
                    <strong>{t(`notification_${notification.kind}`)}</strong>
                    <span>{notification.client} · {notification.vehicle}</span>
                    <small>{notification.kind === 'balance' ? `${t('outstandingBalance')}: ${notification.detail}` : notification.detail}</small>
                  </div>
                  <div className="notification-item-meta"><span>{formatDate(notification.date)}</span><button type="button" className="text-link" onClick={() => onNavigate('rentals')}>{t('openRental')}</button></div>
                  {!isRead && <button type="button" className="notification-mark-read" onClick={() => markRead(notification.id)} aria-label={`${t('markAsRead')}: ${notification.client}`}><Check size={17} /></button>}
                </article>
              )
            })}
          </div>
        ) : <div className="document-empty-state"><Search size={22} /><p>{t('noNotificationsFound')}</p></div>}
      </section>
    </div>
  )
}


