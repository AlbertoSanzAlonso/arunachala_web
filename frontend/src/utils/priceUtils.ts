import type { TFunction } from 'i18next';

export type PricePeriod = 'session' | 'class' | 'week' | 'month' | 'quarter' | 'year';

export const PRICE_PERIOD_OPTIONS: { value: PricePeriod; labelEs: string }[] = [
    { value: 'session', labelEs: 'Sesión' },
    { value: 'class', labelEs: 'Clase' },
    { value: 'week', labelEs: 'Semanal' },
    { value: 'month', labelEs: 'Mensual' },
    { value: 'quarter', labelEs: 'Trimestral' },
    { value: 'year', labelEs: 'Anual' },
];

const PERIOD_I18N_KEYS: Record<PricePeriod, string> = {
    session: 'pricing.periods.session',
    class: 'pricing.periods.class',
    week: 'pricing.periods.week',
    month: 'pricing.periods.month',
    quarter: 'pricing.periods.quarter',
    year: 'pricing.periods.year',
};

const PERIOD_FALLBACKS: Record<PricePeriod, string> = {
    session: 'sesión',
    class: 'clase',
    week: 'semana',
    month: 'mes',
    quarter: 'trimestre',
    year: 'año',
};

export function normalizePriceAmount(price?: string | null): string {
    if (!price) return '';
    const value = String(price).trim();
    if (!value) return '';
    if (/[€$]|euro/i.test(value)) return value;
    return `${value} €`;
}

export function formatPriceWithPeriod(
    price?: string | null,
    period?: string | null,
    t?: TFunction,
): string {
    const amount = normalizePriceAmount(price);
    if (!amount) return '';

    const key = (period || '').trim().toLowerCase() as PricePeriod;
    if (!key || !(key in PERIOD_FALLBACKS)) return amount;

    const fallback = PERIOD_FALLBACKS[key];
    const label = t
        ? String(t(PERIOD_I18N_KEYS[key], { defaultValue: fallback }))
        : fallback;

    return `${amount} / ${label}`;
}
