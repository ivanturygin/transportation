import type { Route, Settings, Shift, Trip } from './types';

// Название маршрута для карточек и списков.
// Если название не заполнено, показываем цепочку остановок.
export const getRouteName = (route: Route): string =>
  route.name.trim() || route.stops.join(' → ') || 'Маршрут';

// Плановый пробег маршрута.
// Приоритет у расстояний между остановками. Если заполнены не все,
// используем общий плановый пробег маршрута.
export const getRoutePlannedMileage = (route: Route): number => {
  const segments = route.segmentDistances || [];
  const hasAllSegments =
    route.stops.length > 1 &&
    segments.length === route.stops.length - 1 &&
    segments.every((distance) => distance > 0);

  if (hasAllSegments) {
    return segments.reduce((sum, distance) => sum + distance, 0);
  }

  return route.distance || 0;
};

// Старые рейсы хранят один routeId. Новые — массив routeIds.
export const getTripRouteIds = (trip: Trip): string[] => {
  if (trip.routeIds && trip.routeIds.length > 0) return trip.routeIds;
  return trip.routeId ? [trip.routeId] : [];
};

export const getTripRouteNames = (trip: Trip, routes: Route[]): string[] => {
  const routeIds = getTripRouteIds(trip);

  return routes
    .filter((route) => routeIds.includes(route.id))
    .map((route) => getRouteName(route));
};

export const getTripRouteLabel = (trip: Trip, routes: Route[]): string => {
  if (trip.kind === 'taxi') {
    return trip.clientName ? `Такси · ${trip.clientName}` : 'Такси';
  }

  const names = getTripRouteNames(trip, routes);
  return names.length > 0 ? names.join(' + ') : 'Маршрут не назначен';
};

export const getTripRideCount = (trip: Trip): number => Math.max(1, trip.rideCount || 1);

// Плановый пробег одной поездки по выбранным маршрутам.
export const getTripRouteMileagePerRide = (trip: Trip, routes: Route[]): number => {
  const routeIds = getTripRouteIds(trip);

  return routes
    .filter((route) => routeIds.includes(route.id))
    .reduce((sum, route) => sum + getRoutePlannedMileage(route), 0);
};

export const calculateRouteTripMileage = (trip: Trip, routes: Route[]): number =>
  getTripRouteMileagePerRide(trip, routes) * getTripRideCount(trip);

// Сохранённый пробег рейса считаем снимком плана.
// Если он не заполнен, считаем из маршрутов и количества поездок.
export const getTripPlannedMileage = (trip: Trip, routes: Route[]): number => {
  if (trip.kind === 'taxi') return trip.mileage || 0;
  if (trip.mileage > 0) return trip.mileage;

  return calculateRouteTripMileage(trip, routes);
};

export const calculateFuel = (mileage: number, fuelConsumption: number): number =>
  (mileage * fuelConsumption) / 100;

export const getTripPlannedFuel = (trip: Trip, routes: Route[], settings: Settings): number => {
  if (trip.fuelUsed > 0) return trip.fuelUsed;

  return calculateFuel(getTripPlannedMileage(trip, routes), settings.fuelConsumption);
};

export const getTripFuelCost = (trip: Trip, routes: Route[], settings: Settings): number => {
  if (trip.fuelCost > 0) return trip.fuelCost;

  return getTripPlannedFuel(trip, routes, settings) * settings.fuelPrice;
};

export const getTripBaseRevenue = (trip: Trip): number => {
  if (trip.kind === 'taxi') return trip.price || 0;

  const passengersSum = (trip.passengers || []).reduce(
    (sum, passenger) => sum + (passenger.price || 0),
    0
  );

  return passengersSum * getTripRideCount(trip);
};

export const getTripRevenue = (trip: Trip): number =>
  getTripBaseRevenue(trip) + (trip.revenueAdjustment || 0);

export const getTripPassengerCount = (trip: Trip): number => {
  if (trip.kind === 'taxi') return trip.clientName ? 1 : 0;

  return (trip.passengers || []).length * getTripRideCount(trip);
};

export const getShiftActualMileage = (shift: Shift): number =>
  Math.max(0, (shift.odometerEnd || 0) - (shift.odometerStart || 0));

export const getTripsForDate = (trips: Trip[], date: string): Trip[] =>
  trips.filter((trip) => trip.date === date);

export const getShiftPlannedMileage = (date: string, trips: Trip[], routes: Route[]): number =>
  getTripsForDate(trips, date).reduce(
    (sum, trip) => sum + getTripPlannedMileage(trip, routes),
    0
  );

export const getShiftPlannedFuel = (
  date: string,
  trips: Trip[],
  routes: Route[],
  settings: Settings
): number =>
  getTripsForDate(trips, date).reduce(
    (sum, trip) => sum + getTripPlannedFuel(trip, routes, settings),
    0
  );

export const getShiftFuelConsumption = (shift: Shift, settings: Settings): number =>
  shift.fuelConsumptionSnapshot > 0 ? shift.fuelConsumptionSnapshot : settings.fuelConsumption;

export const getShiftFuelPrice = (shift: Shift, settings: Settings): number =>
  shift.fuelPriceSnapshot > 0 ? shift.fuelPriceSnapshot : settings.fuelPrice;

export const getShiftActualFuel = (shift: Shift, settings: Settings): number =>
  calculateFuel(getShiftActualMileage(shift), getShiftFuelConsumption(shift, settings));

export const getShiftActualFuelCost = (shift: Shift, settings: Settings): number =>
  getShiftActualFuel(shift, settings) * getShiftFuelPrice(shift, settings);

export const getShiftPlannedFuelCost = (
  shift: Shift,
  trips: Trip[],
  routes: Route[],
  settings: Settings
): number =>
  getShiftPlannedFuel(shift.date, trips, routes, settings) * getShiftFuelPrice(shift, settings);

export const getShiftDeviation = (
  shift: Shift,
  trips: Trip[],
  routes: Route[]
): number => getShiftActualMileage(shift) - getShiftPlannedMileage(shift.date, trips, routes);

export const getShiftNonWorkMileage = (
  shift: Shift,
  trips: Trip[],
  routes: Route[]
): number => Math.max(0, getShiftDeviation(shift, trips, routes));

export const getShiftFuelDeviation = (
  shift: Shift,
  trips: Trip[],
  routes: Route[],
  settings: Settings
): number =>
  getShiftActualFuel(shift, settings) -
  getShiftPlannedFuel(shift.date, trips, routes, settings);

// Ссылка для кнопки вызова. Оставляем цифры и плюс.
export const getPhoneHref = (phone: string): string => {
  const digits = phone.trim().replace(/[^\d+]/g, '');
  return digits ? `tel:${digits}` : '';
};
