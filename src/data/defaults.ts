import type { Settings } from './types';

// Версия структуры данных. Увеличивается при изменениях, которые
// требуют миграции старых данных.
export const SCHEMA_VERSION = 2;

export const defaultSettings: Settings = {
  carModel: '',
  carPlate: '',
  fuelConsumption: 12,
  fuelPrice: 52.5,
  vehicleCost: 0,
  vehiclePurchaseDate: '',
  usefulLifeYears: 5,
  monthlyFixedCosts: 0,
  taxRate: 0
};
