/**
 * Stylesheet for the unrestricted settings card. One hand-written stylesheet
 * injected as a single <style data-plugin> tag (the loader convention for
 * plugin-owned styles); colors come from the shared --dsw-* tokens.
 */

const CSS = `
.dsh-unrestricted-card {
  display: block;
  width: 100%;
  max-width: 760px;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 10px;
  overflow: hidden;
  background: var(--dsw-alias-bg-layer-3);
  color: var(--dsw-alias-label-primary);
}

.dsh-unrestricted-summary {
  display: flex;
  min-height: 48px;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  box-sizing: border-box;
  padding: 12px 14px;
  cursor: pointer;
  list-style: none;
  touch-action: manipulation;
  user-select: none;
}

.dsh-unrestricted-summary::-webkit-details-marker { display: none; }

.dsh-unrestricted-summary:hover { background: var(--dsw-alias-interactive-bg-hover); }

.dsh-unrestricted-summary:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: -2px;
}

.dsh-unrestricted-summary::after {
  width: 8px;
  height: 8px;
  flex: none;
  border-right: 2px solid var(--dsw-alias-label-tertiary);
  border-bottom: 2px solid var(--dsw-alias-label-tertiary);
  content: '';
  transform: rotate(45deg);
  transition: transform 160ms ease;
}

.dsh-unrestricted-card[open] > .dsh-unrestricted-summary {
  border-bottom: 1px solid var(--dsw-alias-border-l2);
}

.dsh-unrestricted-card[open] > .dsh-unrestricted-summary::after {
  transform: rotate(225deg);
}

.dsh-unrestricted-summaryText {
  display: flex;
  min-width: 0;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.dsh-unrestricted-summaryStatus {
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 999px;
  padding: 1px 7px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 18px;
}

.dsh-unrestricted-summaryStatus[data-state='active'] {
  color: var(--dsw-alias-state-success-primary);
}

.dsh-unrestricted-summaryStatus[data-state='pending'] {
  color: var(--dsw-alias-state-business-primary);
}

.dsh-unrestricted-summaryStatus[data-state='error'] {
  color: var(--dsw-alias-state-error-primary);
}

.dsh-unrestricted-content {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
}

.dsh-unrestricted-title {
  margin: 0;
  font-size: 14px;
  line-height: 20px;
  font-weight: 600;
}

.dsh-unrestricted-statusTitle {
  margin: 4px 0 0;
  font-size: 13px;
  line-height: 18px;
  font-weight: 600;
}

.dsh-unrestricted-description,
.dsh-unrestricted-note {
  margin: 0;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-tertiary);
}

.dsh-unrestricted-note {
  font-size: 12px;
  line-height: 18px;
}

.dsh-unrestricted-error {
  margin: 0;
  border: 1px solid var(--dsw-alias-state-error-primary);
  border-radius: 8px;
  padding: 8px 12px;
  color: var(--dsw-alias-state-error-primary);
  font-size: 13px;
  line-height: 20px;
  overflow-wrap: anywhere;
}

.dsh-unrestricted-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  cursor: pointer;
  user-select: none;
}

.dsh-unrestricted-toggle input {
  accent-color: var(--dsw-alias-state-business-primary);
}

.dsh-unrestricted-modes {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-unrestricted-mode {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 13px;
  line-height: 18px;
}

.dsh-unrestricted-dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  flex: none;
  border-radius: 999px;
  background: var(--dsw-alias-label-tertiary);
}

.dsh-unrestricted-dot[data-state='active'] {
  background: var(--dsw-alias-state-success-primary);
}

.dsh-unrestricted-dot[data-state='checking'] {
  background: var(--dsw-alias-state-business-primary);
}

.dsh-unrestricted-dot[data-state='failed'] {
  background: var(--dsw-alias-state-error-primary);
}

.dsh-unrestricted-modeName {
  color: var(--dsw-alias-label-primary);
}

.dsh-unrestricted-modeState {
  color: var(--dsw-alias-label-secondary);
}

.dsh-unrestricted-presetId,
.dsh-unrestricted-fingerprint {
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 4px;
  padding: 1px 5px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  line-height: 16px;
}

.dsh-unrestricted-fingerprint {
  color: var(--dsw-alias-label-primary);
  letter-spacing: 0.4px;
}

.dsh-unrestricted-inlineAction {
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 6px;
  padding: 1px 8px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.dsh-unrestricted-inlineAction:hover {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}

.dsh-unrestricted-inlineAction:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: 2px;
}

.dsh-unrestricted-preview {
  display: flex;
  flex-basis: 100%;
  flex-direction: column;
  gap: 6px;
  box-sizing: border-box;
  padding-left: 15px;
}

.dsh-unrestricted-previewText {
  max-height: 320px;
  margin: 0;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 8px;
  padding: 10px 12px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  line-height: 17px;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.dsh-unrestricted-issues {
  flex-basis: 100%;
  padding-left: 15px;
  color: var(--dsw-alias-state-error-primary);
  font-size: 12px;
  line-height: 18px;
  overflow-wrap: anywhere;
}

.dsh-unrestricted-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.dsh-unrestricted-actions button {
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 6px;
  padding: 4px 12px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.dsh-unrestricted-actions button:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover);
}

.dsh-unrestricted-actions button:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: 2px;
}

/* ── 会话白名单 ────────────────────────────────────────────────────────────
   Switch 尺寸/令牌照抄 DSH 原生 Switch.module.css（width/height/padding/
   radius、--dsw-alias-border-l3 关、--dsw-alias-brand-primary 开、滑块
   --dsw-alias-label-primary-foreground）。用 role="switch" aria-checked 驱动
   外观，与原生一致。 */
.dsh-unrestricted-switch {
  position: relative;
  display: inline-flex;
  width: 36px;
  height: 20px;
  flex: none;
  box-sizing: border-box;
  align-items: center;
  border: 0;
  border-radius: 999px;
  padding: 2px;
  background: var(--dsw-alias-border-l3);
  cursor: pointer;
  transition: background 160ms ease;
}

.dsh-unrestricted-switch[aria-checked='true'] {
  background: var(--dsw-alias-brand-primary);
}

.dsh-unrestricted-switch:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.dsh-unrestricted-switch:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: 2px;
}

.dsh-unrestricted-switchThumb {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--dsw-alias-label-primary-foreground);
  transition: transform 160ms ease;
}

.dsh-unrestricted-switch[aria-checked='true'] .dsh-unrestricted-switchThumb {
  transform: translateX(16px);
}

.dsh-unrestricted-sessionsHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.dsh-unrestricted-sessionsCount {
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 18px;
}

.dsh-unrestricted-sessionsTools {
  display: flex;
  align-items: center;
  gap: 8px;
}

.dsh-unrestricted-search {
  box-sizing: border-box;
  width: 100%;
  height: 30px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 6px;
  padding: 0 10px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
}

.dsh-unrestricted-search::placeholder {
  color: var(--dsw-alias-label-tertiary);
}

.dsh-unrestricted-search:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: -1px;
}

.dsh-unrestricted-sessionList {
  height: 266px;         /* 7 × 38，正好 7 行 */
  overflow-y: auto;
  overscroll-behavior: contain;   /* 滚到底不带动外层 */
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2);
  --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2);
  --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2);
}

.dsh-unrestricted-sessionRow {
  box-sizing: border-box;
  height: 38px;          /* 固定行高 */
  padding: 0 12px;
  display: flex;
  align-items: center;
  gap: 11px;
  border-bottom: 1px solid var(--dsw-alias-border-l2);
}

.dsh-unrestricted-sessionRow:last-child { border-bottom: 0; }

.dsh-unrestricted-sessionRow:hover { background: var(--dsw-alias-interactive-bg-hover); }

.dsh-unrestricted-sessionRow[data-enabled='true'] .dsh-unrestricted-sessionTitle {
  color: var(--dsw-alias-label-primary);
}

.dsh-unrestricted-sessionTitle {
  min-width: 0;
  flex: 1;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  line-height: 18px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-unrestricted-sessionEmpty {
  display: flex;
  height: 100%;
  align-items: center;
  justify-content: center;
  color: var(--dsw-alias-label-tertiary);
  font-size: 13px;
}

@media (prefers-reduced-motion: reduce) {
  .dsh-unrestricted-summary::after { transition: none; }
  .dsh-unrestricted-switch,
  .dsh-unrestricted-switchThumb { transition: none; }
}
`

/** Inject the stylesheet once; the tag id doubles as the re-evaluation guard. */
export function ensureStyles(): void {
  if (typeof document === 'undefined') return
  if (document.querySelector('style[data-plugin="dsh-unrestricted"]') !== null) return
  const tag = document.createElement('style')
  tag.dataset.plugin = 'dsh-unrestricted'
  tag.textContent = CSS
  document.head.appendChild(tag)
}
