import type { Trial } from '@autodm/shared'
import type { TFunction } from 'i18next'

export function trialLabel(trial: Pick<Trial, 'daysLeft' | 'active'>, t: TFunction): string {
  if (!trial.active) return t('trial.ended')
  if (trial.daysLeft <= 1) return t('trial.lastDay')
  return t('trial.daysLeft', { count: trial.daysLeft })
}

export function formatDateTime(iso: string, locale = 'en'): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))
}

export function formatDate(iso: string, locale = 'en'): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso))
}
