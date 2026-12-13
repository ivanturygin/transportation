// Общие типы данных приложения.
// Эти поля хранятся в localStorage и используются в экспорте.

export type TripKind = 'route' | 'taxi';

export interface Route {
  id: string;
  name: string;
  stops: string[];
  segmentDistances: number[];
  distance: number;
}

export interface Passenger {
  id: string;
  name: string;
  routeId: string;
  defaultPrice: number;
  phone: string;
  address: string;
}

export interface TripPassenger {
  id: string;
  name: string;
  price: number;
}

export interface Trip {
  id: string;
  kind: TripKind;
  date: string;
  routeId: string;
  routeIds: string[];
  rideCount: number;
  mileage: number;
  fuelUsed: number;
  fuelCost: number;
  passengers: TripPassenger[];
  revenueAdjustment: number;
  clientName?: string;
  clientPhone?: string;
  clientAddress?: string;
  price?: number;
  notes: string;
  createdAt: string;
}

export interface Expense {
  id: string;
  date: string;
  category: string;
  amount: number;
  description: string;
}

export interface Shift {
  id: string;
  date: string;
  odometerStart: number;
  odometerEnd: number;
  fuelConsumptionSnapshot: number;
  fuelPriceSnapshot: number;
  notes: string;
}

export interface Settings {
  carModel: string;
  carPlate: string;
  fuelConsumption: number;
  fuelPrice: number;
  vehicleCost: number;
  vehiclePurchaseDate: string;
  usefulLifeYears: number;
  monthlyFixedCosts: number;
  taxRate: number;
}

export interface AppData {
  schemaVersion: number;
  routes: Route[];
  passengers: Passenger[];
  trips: Trip[];
  expenses: Expense[];
  shifts: Shift[];
  settings: Settings;
}

export type Page = 'dashboard' | 'trips' | 'routes' | 'passengers' | 'expenses' | 'reports' | 'settings';
