import { defaultSettings, SCHEMA_VERSION } from './defaults';
import type {
  AppData,
  Expense,
  Passenger,
  Route,
  Settings,
  Shift,
  Trip,
  TripPassenger
} from './types';

const STORAGE_KEYS = ['routes', 'passengers', 'trips', 'expenses', 'shifts', 'settings'] as const;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isDefined = <T>(value: T | null): value is T => value !== null;

const toText = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

const toNumber = (value: unknown, fallback = 0): number => {
  const result = Number(value);
  return Number.isFinite(result) ? result : fallback;
};

const toArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const safeParse = (value: string | null): unknown => {
  if (!value) return undefined;

  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
};

const normalizeRoute = (raw: unknown): Route | null => {
  if (!isObject(raw) || raw.id === undefined || raw.id === null) return null;

  return {
    ...raw,
    id: String(raw.id),
    name: toText(raw.name),
    stops: toArray(raw.stops).map((stop) => String(stop)),
    segmentDistances: toArray(raw.segmentDistances).map((distance) => toNumber(distance)),
    distance: toNumber(raw.distance)
  } as Route;
};

const normalizePassenger = (raw: unknown): Passenger | null => {
  if (!isObject(raw) || raw.id === undefined || raw.id === null) return null;

  return {
    ...raw,
    id: String(raw.id),
    name: toText(raw.name),
    routeId: toText(raw.routeId),
    defaultPrice: toNumber(raw.defaultPrice),
    phone: toText(raw.phone),
    address: toText(raw.address)
  } as Passenger;
};

const normalizeTripPassenger = (raw: unknown): TripPassenger | null => {
  if (!isObject(raw)) return null;

  const name = toText(raw.name);
  if (!raw.id && !name) return null;

  return {
    ...raw,
    id: toText(raw.id, `pax-${Math.random().toString(36).slice(2, 9)}`),
    name,
    price: toNumber(raw.price)
  } as TripPassenger;
};

const normalizeTrip = (raw: unknown, settings: Settings): Trip | null => {
  if (!isObject(raw)) return null;

  const routeId = toText(raw.routeId);
  const savedRouteIds = toArray(raw.routeIds).map((id) => String(id)).filter(Boolean);
  const routeIds = savedRouteIds.length > 0 ? savedRouteIds : routeId ? [routeId] : [];
  const fuelUsed = toNumber(raw.fuelUsed);
  const savedFuelCost = toNumber(raw.fuelCost);

  return {
    ...raw,
    id: toText(raw.id, `trip-${toText(raw.date)}-${Math.random().toString(36).slice(2, 9)}`),
    kind: raw.kind === 'taxi' ? 'taxi' : 'route',
    date: toText(raw.date),
    routeId: routeId || routeIds[0] || '',
    routeIds,
    rideCount: Math.max(1, toNumber(raw.rideCount, 1)),
    mileage: toNumber(raw.mileage),
    fuelUsed,
    fuelCost: savedFuelCost > 0 ? savedFuelCost : fuelUsed * settings.fuelPrice,
    passengers: toArray(raw.passengers).map(normalizeTripPassenger).filter(isDefined),
    revenueAdjustment: toNumber(raw.revenueAdjustment),
    notes: toText(raw.notes),
    createdAt: toText(raw.createdAt, new Date().toISOString())
  } as Trip;
};

const normalizeExpense = (raw: unknown): Expense | null => {
  if (!isObject(raw) || raw.id === undefined || raw.id === null) return null;

  return {
    ...raw,
    id: String(raw.id),
    date: toText(raw.date),
    category: toText(raw.category, 'other'),
    amount: toNumber(raw.amount),
    description: toText(raw.description)
  } as Expense;
};

const normalizeShift = (raw: unknown): Shift | null => {
  if (!isObject(raw)) return null;

  const date = toText(raw.date);
  if (!date) return null;

  return {
    ...raw,
    id: toText(raw.id, `shift-${date}`),
    date,
    odometerStart: toNumber(raw.odometerStart),
    odometerEnd: toNumber(raw.odometerEnd),
    fuelConsumptionSnapshot: toNumber(raw.fuelConsumptionSnapshot),
    fuelPriceSnapshot: toNumber(raw.fuelPriceSnapshot),
    notes: toText(raw.notes)
  } as Shift;
};

const normalizeSettings = (raw: unknown): Settings => {
  const data = isObject(raw) ? raw : {};

  return {
    carModel: toText(data.carModel),
    carPlate: toText(data.carPlate),
    fuelConsumption: toNumber(data.fuelConsumption, defaultSettings.fuelConsumption),
    fuelPrice: toNumber(data.fuelPrice, defaultSettings.fuelPrice),
    vehicleCost: toNumber(data.vehicleCost),
    vehiclePurchaseDate: toText(data.vehiclePurchaseDate),
    usefulLifeYears: toNumber(data.usefulLifeYears, defaultSettings.usefulLifeYears),
    monthlyFixedCosts: toNumber(data.monthlyFixedCosts),
    taxRate: toNumber(data.taxRate)
  };
};

// Приводим любые данные (старую резервную копию или импорт) к текущей схеме.
export const normalizeData = (rawData: unknown): AppData => {
  const data = isObject(rawData) ? rawData : {};
  const settings = normalizeSettings(data.settings);
  const allShifts = toArray(data.shifts).map(normalizeShift).filter(isDefined);

  // На одну дату храним одну смену.
  const shifts = allShifts.filter(
    (shift, index) => allShifts.findIndex((item) => item.date === shift.date) === index
  );

  return {
    schemaVersion: SCHEMA_VERSION,
    routes: toArray(data.routes).map(normalizeRoute).filter(isDefined),
    passengers: toArray(data.passengers).map(normalizePassenger).filter(isDefined),
    trips: toArray(data.trips)
      .map((trip) => normalizeTrip(trip, settings))
      .filter(isDefined),
    expenses: toArray(data.expenses).map(normalizeExpense).filter(isDefined),
    shifts,
    settings
  };
};

// Проверяем, что JSON похож на резервную копию приложения.
export const isBackupLike = (rawData: unknown): boolean => {
  if (!isObject(rawData)) return false;

  return STORAGE_KEYS.some((key) => key in rawData);
};

// Импорт старой или новой резервной копии.
export const migrateImportedData = (rawData: unknown): AppData => normalizeData(rawData);

// Запускается один раз до отрисовки приложения.
// Сохраняет сырую копию старых данных и приводит их к версии 2.
export const migrateStorage = (): void => {
  if (typeof localStorage === 'undefined') return;

  try {
    const savedVersion = toNumber(localStorage.getItem('schemaVersion'), 0);
    if (savedVersion >= SCHEMA_VERSION) return;

    const rawData: Record<string, unknown> = {};

    STORAGE_KEYS.forEach((key) => {
      rawData[key] = safeParse(localStorage.getItem(key));
    });

    if (!localStorage.getItem('backup_v1')) {
      const hasData = STORAGE_KEYS.some((key) => rawData[key] !== undefined && rawData[key] !== null);

      if (hasData) {
        localStorage.setItem('backup_v1', JSON.stringify(rawData));
      }
    }

    const data = normalizeData(rawData);

    localStorage.setItem('routes', JSON.stringify(data.routes));
    localStorage.setItem('passengers', JSON.stringify(data.passengers));
    localStorage.setItem('trips', JSON.stringify(data.trips));
    localStorage.setItem('expenses', JSON.stringify(data.expenses));
    localStorage.setItem('shifts', JSON.stringify(data.shifts));
    localStorage.setItem('settings', JSON.stringify(data.settings));
    localStorage.setItem('schemaVersion', String(SCHEMA_VERSION));
  } catch (error) {
    console.error('Не удалось обновить данные приложения:', error);
  }
};
