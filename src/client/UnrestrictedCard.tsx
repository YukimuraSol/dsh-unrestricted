/**
 * The unrestricted settings surfaces: the bundle's detail page and the
 * 「破限模式」 tab in Settings → Built-in plugins. Both read the SAME controller
 * face, so a whitelist edit in one is visible in the other without extra sync.
 * The only component-local state is which preview is open and the search text.
 */
import { useEffect, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: 本体插件管理页的配置槽位。
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
// Type-only: 「设置 → 内置插件」的标签页槽位。
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {
  UnrestrictedCardInjected, UnrestrictedModeState, UnrestrictedSession,
} from './controller.ts'
import type { UnrestrictedLocaleKey } from './locales.ts'

/** Full component props assembled by the bundle-detail slot renderer. */
export type UnrestrictedCardProps =
  PropsRuntime<'plugins.bundle.config'>
  & PropsLocale<'settings.unrestricted'>
  & InjectFace<UnrestrictedCardInjected>

/** Props for the Settings → Built-in plugins tab (the owner supplies nothing). */
export type UnrestrictedTabProps =
  PropsRuntime<'settings.plugins.tab'>
  & PropsLocale<'settings.unrestricted'>
  & InjectFace<UnrestrictedCardInjected>

/** Mode rows in display order, with their locale label keys. */
const MODE_ROWS: ReadonlyArray<{
  id: string
  labelKey: UnrestrictedLocaleKey
  presetKey: UnrestrictedLocaleKey
}> = [
  { id: 'standard', labelKey: 'modeStandard', presetKey: 'presetStandard' },
  { id: 'ptc', labelKey: 'modePtc', presetKey: 'presetPtc' },
  { id: 'cordis', labelKey: 'modeCordis', presetKey: 'presetCordis' },
  { id: 'minimal', labelKey: 'modeMinimal', presetKey: 'presetMinimal' },
]

/** Locale key for one mode state. */
function stateKey(mode: UnrestrictedModeState | undefined): UnrestrictedLocaleKey {
  switch (mode?.state) {
    case 'active': return 'stateActive'
    case 'checking': return 'stateChecking'
    case 'failed': return 'stateValidationFailed'
    default: return 'stateOff'
  }
}

/**
 * The DSH-native switch: same box, tokens, and role as the host primitive, so
 * it reads as part of the app rather than a plugin control.
 * @param props - checked state, change sink, and disabled state.
 * @returns the switch button.
 */
function Switch(props: {
  checked: boolean
  disabled?: boolean
  label: string
  onChange: (checked: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.checked}
      aria-label={props.label}
      className="dsh-unrestricted-switch"
      disabled={props.disabled === true}
      onClick={() => { props.onChange(!props.checked) }}
    >
      <span className="dsh-unrestricted-switchThumb" />
    </button>
  )
}

/**
 * The seats the picker needs. Both surfaces compose them from the same
 * controller face, so the picker takes the subset rather than either full prop
 * set (a union of two props types would not type the shared seats cleanly).
 */
type SessionPickerProps = {
  t: UnrestrictedCardProps['t']
  useView: UnrestrictedCardProps['useView']
  selectAll: UnrestrictedCardInjected['selectAll']
  clearAll: UnrestrictedCardInjected['clearAll']
  toggleSession: UnrestrictedCardInjected['toggleSession']
  setFilter: UnrestrictedCardInjected['setFilter']
  watchSessions: UnrestrictedCardInjected['watchSessions']
}

/**
 * The session whitelist: search, select-all/clear-all over the CURRENT filter,
 * and a fixed-height scrolling list of every unarchived session.
 * @param props - the card snapshot seat and its session actions.
 * @returns the picker block.
 */
function SessionPicker(props: SessionPickerProps) {
  const { t } = props
  const view = props.useView(snapshot => snapshot)
  // The list is host state (archiving has no client event), so a mounted picker
  // re-reads it on a timer and stops the moment the panel closes. Deliberately
  // mount-once: the slot re-injects a fresh face object on every render, so
  // depending on the function would re-arm the watch on each published row.
  const watchSessions = props.watchSessions
  useEffect(() => watchSessions(), [])
  // Admission is `titled === true`: a row with no observed title (empty, the
  // id fallback, or a missing field) is not listed at all — not greyed out, not
  // relabelled. Admission is re-evaluated on every read, so a session that gains
  // a real title later shows up again by itself.
  const named = view.sessions.filter(row => row.titled === true)
  const needle = view.filter.trim().toLowerCase()
  const rows = needle === ''
    ? named
    : named.filter(row => row.title.toLowerCase().includes(needle)
      || row.id.toLowerCase().includes(needle))
  const selected = rows.filter(row => view.whitelist.includes(row.id)).length
  const editable = view.writable && view.settingsStatus === 'ready'
  const ids = rows.map(row => row.id)

  return (
    <>
      <div className="dsh-unrestricted-sessionsHead">
        <h4 className="dsh-unrestricted-statusTitle">{t('sessionsTitle')}</h4>
        <div className="dsh-unrestricted-sessionsTools">
          <span className="dsh-unrestricted-sessionsCount">
            {t('sessionsSelected')} {selected}/{rows.length} {t('sessionsCount')}
          </span>
          <button
            type="button"
            className="dsh-unrestricted-inlineAction"
            disabled={!editable || ids.length === 0}
            onClick={() => { void props.selectAll(ids) }}
          >
            {t('sessionsSelectAll')}
          </button>
          <button
            type="button"
            className="dsh-unrestricted-inlineAction"
            disabled={!editable || ids.length === 0}
            onClick={() => { void props.clearAll(ids) }}
          >
            {t('sessionsClearAll')}
          </button>
        </div>
      </div>
      <input
        type="search"
        className="dsh-unrestricted-search"
        placeholder={t('sessionsSearch')}
        value={view.filter}
        onChange={(event) => { props.setFilter(event.target.value) }}
      />
      <div className="dsh-unrestricted-sessionList">
        {view.sessionsStatus === 'loading' && view.sessions.length === 0 ? (
          <div className="dsh-unrestricted-sessionEmpty">{t('sessionsLoading')}</div>
        ) : view.sessionsStatus === 'failed' ? (
          <div className="dsh-unrestricted-sessionEmpty">{t('sessionsFailed')}</div>
        ) : rows.length === 0 ? (
          <div className="dsh-unrestricted-sessionEmpty">
            {named.length > 0
              ? t('sessionsNoMatch')
              : view.titlesSettled ? t('sessionsEmpty') : t('sessionsObserving')}
          </div>
        ) : rows.map((row: UnrestrictedSession) => {
          const on = view.whitelist.includes(row.id)
          return (
            <div key={row.id} className="dsh-unrestricted-sessionRow" data-enabled={on}>
              <span className="dsh-unrestricted-sessionTitle" title={row.id}>
                {row.title}
              </span>
              <Switch
                checked={on}
                disabled={!editable}
                label={row.title}
                onChange={(next) => { void props.toggleSession(row.id, next) }}
              />
            </div>
          )
        })}
      </div>
      <p className="dsh-unrestricted-note">{t('sessionsNote')}</p>
    </>
  )
}

/**
 * Render the full bundle-detail card: toggle, per-mode rows with previews, the
 * session whitelist, and the contract fingerprint.
 * @param props - locale copy, the card snapshot, and its actions.
 * @returns the card.
 */
export function UnrestrictedCard(props: UnrestrictedCardProps) {
  const { t } = props
  const view = props.useView(snapshot => snapshot)
  const status = view.status
  const [openPreview, setOpenPreview] = useState<string | null>(null)

  const hasFailedMode = status !== null
    && Object.values(status.modes).some(mode => mode.state === 'failed')
  const summaryKey: UnrestrictedLocaleKey = view.settingsStatus === 'loading'
    ? 'summaryLoading'
    : view.settingsStatus === 'unavailable'
      ? 'summaryUnavailable'
      : hasFailedMode
        ? 'summaryValidationFailed'
        : view.enabled ? 'summaryEnabled' : 'summaryDisabled'
  const summaryState = view.settingsStatus === 'ready'
    ? hasFailedMode ? 'error' : view.enabled ? 'active' : 'off'
    : 'pending'

  /** Toggle one preset's preview, fetching the current bytes on first open. */
  function togglePreview(presetId: string): void {
    if (openPreview === presetId) {
      setOpenPreview(null)
      return
    }
    setOpenPreview(presetId)
    const entry = view.previews[presetId]
    if (entry === undefined || entry.status === 'failed') void props.loadPreview(presetId)
  }

  return (
    <details open className="dsh-unrestricted-card">
      <summary className="dsh-unrestricted-summary">
        <span className="dsh-unrestricted-summaryText">
          <span className="dsh-unrestricted-title" role="heading" aria-level={3}>{t('title')}</span>
          <span className="dsh-unrestricted-summaryStatus" data-state={summaryState}>{t(summaryKey)}</span>
        </span>
      </summary>
      <div className="dsh-unrestricted-content">
        <p className="dsh-unrestricted-description">{t('description')}</p>
        <label className="dsh-unrestricted-toggle">
          <input
            type="checkbox"
            checked={view.enabled}
            disabled={!view.writable || view.settingsStatus !== 'ready'}
            onChange={(event) => { void props.setEnabled(event.target.checked) }}
          />
          <span>{t('toggle')}</span>
        </label>
        {view.settingsStatus === 'unavailable' && (
          <p className="dsh-unrestricted-note">{t('settingsUnavailable')}</p>
        )}
        {view.message !== undefined && (
          <p className="dsh-unrestricted-error">{t('operationFailed')}{view.message}</p>
        )}
        <SessionPicker {...props} />
        <h4 className="dsh-unrestricted-statusTitle">{t('statusTitle')}</h4>
        <ul className="dsh-unrestricted-modes">
          {MODE_ROWS.map((row) => {
            const mode = status?.modes[row.id]
            const entry = view.previews[row.id]
            const isOpen = openPreview === row.id
            return (
              <li key={row.id} className="dsh-unrestricted-mode">
                <span className="dsh-unrestricted-dot" data-state={mode?.state ?? 'off'} />
                <span className="dsh-unrestricted-modeName">{t(row.labelKey)}</span>
                <span className="dsh-unrestricted-modeState">{t(stateKey(mode))}</span>
                <code className="dsh-unrestricted-presetId">{t(row.presetKey)}</code>
                <button
                  type="button"
                  className="dsh-unrestricted-inlineAction"
                  onClick={() => { togglePreview(row.id) }}
                >
                  {t(isOpen ? 'hidePreview' : 'showPreview')}
                </button>
                {mode !== undefined && mode.issues.length > 0 && (
                  <span className="dsh-unrestricted-issues">{mode.issues.join('; ')}</span>
                )}
                {isOpen && (
                  <div className="dsh-unrestricted-preview">
                    {entry === undefined || entry.status === 'loading' ? (
                      <p className="dsh-unrestricted-note">{t('previewLoading')}</p>
                    ) : entry.status === 'failed' ? (
                      <p className="dsh-unrestricted-error">
                        {t('previewUnavailable')}{entry.message}
                      </p>
                    ) : entry.preview?.available === false ? (
                      <p className="dsh-unrestricted-error">
                        {t('previewUnavailable')}{entry.preview.reason}
                      </p>
                    ) : (
                      <>
                        <p className="dsh-unrestricted-note">
                          {t('previewSize')} {entry.preview?.lines} · {entry.preview?.bytes} B
                        </p>
                        <pre className="dsh-unrestricted-previewText">{entry.preview?.text}</pre>
                      </>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        <h4 className="dsh-unrestricted-statusTitle">{t('preflightTitle')}</h4>
        <p className="dsh-unrestricted-note">
          {t('fingerprint')} <code className="dsh-unrestricted-fingerprint">{status?.contract ?? '—'}</code>
        </p>
        <p className="dsh-unrestricted-note">{t('fingerprintNote')}</p>
        <p className="dsh-unrestricted-note">{t('subagentNote')}</p>
        <p className="dsh-unrestricted-note">{t('scopeNote')}</p>
        <div className="dsh-unrestricted-actions">
          <button type="button" onClick={() => { void props.recheck() }}>{t('recheck')}</button>
          <button type="button" onClick={() => { void props.refresh() }}>{t('refresh')}</button>
        </div>
      </div>
    </details>
  )
}

/**
 * Render the Settings → Built-in plugins tab. The column is narrower than the
 * detail page, so the four per-mode rows collapse into one summary line and the
 * full rows stay on the detail page.
 * @param props - locale copy, the card snapshot, and its actions.
 * @returns the tab page.
 */
export function UnrestrictedTab(props: UnrestrictedTabProps) {
  const { t } = props
  const view = props.useView(snapshot => snapshot)
  const status = view.status
  const active = MODE_ROWS.filter(row => status?.modes[row.id]?.state === 'active')
  const contract = status?.contract ?? '—'

  return (
    <div className="dsh-unrestricted-content">
      <p className="dsh-unrestricted-description">{t('description')}</p>
      <label className="dsh-unrestricted-toggle">
        <input
          type="checkbox"
          checked={view.enabled}
          disabled={!view.writable || view.settingsStatus !== 'ready'}
          onChange={(event) => { void props.setEnabled(event.target.checked) }}
        />
        <span>{t('toggle')}</span>
      </label>
      {view.settingsStatus === 'unavailable' && (
        <p className="dsh-unrestricted-note">{t('settingsUnavailable')}</p>
      )}
      {view.message !== undefined && (
        <p className="dsh-unrestricted-error">{t('operationFailed')}{view.message}</p>
      )}
      <SessionPicker {...props} />
      <p className="dsh-unrestricted-note">
        {MODE_ROWS.map(row => t(row.presetKey)).join(' · ')}
        {' — '}
        {active.length === 0 ? t('stateOff') : `${t('stateActive')} (${active.length})`}
        {' · '}
        {t('fingerprint')} <code className="dsh-unrestricted-fingerprint">{contract.slice(0, 8)}</code>
      </p>
      <div className="dsh-unrestricted-actions">
        <button type="button" onClick={() => { void props.recheck() }}>{t('recheck')}</button>
        <button type="button" onClick={() => { void props.refresh() }}>{t('refresh')}</button>
      </div>
    </div>
  )
}
