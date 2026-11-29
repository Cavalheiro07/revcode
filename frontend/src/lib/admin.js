import { currentLanguage, locale, translate } from '../i18n/index.jsx';

// Rótulos e utilitários das telas de admin. As chaves são os enums do Prisma (backend/prisma/schema.prisma).
export const STATUSES = [
  { id: 'DRAFT', label: 'Rascunho' },
  { id: 'PUBLISHED', label: 'Publicado' },
  { id: 'ARCHIVED', label: 'Arquivado' },
];
export const FORMATS = [
  { id: 'FUNCAO', label: 'Função' },
  { id: 'SCRIPT', label: 'Script' },
  { id: 'CLASSE', label: 'Classe' },
];
export const ORIGINS = [
  { id: 'MANUAL', label: 'Manual' },
  { id: 'SEED', label: 'Seed' },
  { id: 'IA', label: 'IA' },
];
export const ROLES = [
  { id: 'USER', label: 'Jogador' },
  { id: 'ADMIN', label: 'Admin' },
];

// Limites do gabarito (backend/src/modules/admin-challenges.ts).
export const MIN_ANSWERS = 3;
export const MAX_ANSWERS = 6;
// Desafios por dia (backend/src/lib/daily.ts) e tamanho máximo do calendário.
export const DAILY_SIZE = 2;
export const MAX_CALENDAR_DAYS = 92;

const label = (list) => {
  const map = Object.fromEntries(list.map((x) => [x.id, x.label]));
  return (id) => (map[id] ? translate(map[id]) : id);
};
export const statusLabel = label(STATUSES);
export const originLabel = label(ORIGINS);
export const roleLabel = label(ROLES);

// Monta a query string sem os filtros vazios.
export function toQuery(params) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

// Datas AAAA-MM-DD sem fuso: a conta é feita em UTC só para somar dias.
export function todayYmd() {
  const d = new Date();
  return ymd(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())));
}

export function addDaysYmd(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  return ymd(new Date(Date.UTC(y, m - 1, d + n)));
}

function ymd(date) {
  return date.toISOString().slice(0, 10);
}

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const WEEKDAYS_EN = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
export function weekday(date) {
  const [y, m, d] = date.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return (currentLanguage() === 'en' ? WEEKDAYS_EN : WEEKDAYS)[day];
}

export function formatDateTime(iso) {
  return new Date(iso).toLocaleDateString(locale());
}
