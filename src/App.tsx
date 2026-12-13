import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  BarChart, Bar, LineChart, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from 'recharts';
import * as XLSX from 'xlsx';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  AlertCircle, AlertTriangle, Banknote, BarChart3, Calendar, Car,
  CheckCircle2, ChevronRight, Database, Download, FileText, Fuel, Gauge, Info,
  LayoutDashboard, MapPin, Minus, MoreHorizontal, Palette, Pencil, Phone, Plus,
  Receipt, Route as RouteIcon, Settings as SettingsIcon, ShieldCheck, Trash2, TrendingDown,
  TrendingUp, Upload, Users, Wallet, Wrench, X
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type {
  Expense,
  Page,
  Passenger,
  Route,
  Settings,
  Shift,
  Trip,
  TripKind,
  TripPassenger
} from './data/types';
import { defaultSettings, SCHEMA_VERSION } from './data/defaults';
import {
  calculateFuel,
  getPhoneHref,
  getRouteName,
  getRoutePlannedMileage,
  getShiftActualFuel,
  getShiftActualFuelCost,
  getShiftActualMileage,
  getShiftDeviation,
  getShiftNonWorkMileage,
  getShiftPlannedFuel,
  getShiftPlannedFuelCost,
  getShiftPlannedMileage,
  getTripFuelCost,
  getTripPassengerCount,
  getTripPlannedFuel,
  getTripPlannedMileage,
  getTripRevenue,
  getTripRideCount,
  getTripRouteIds,
  getTripRouteLabel,
  getTripRouteMileagePerRide
} from './data/calculations';
import { isBackupLike, migrateImportedData } from './data/migrations';

// ============ Utility Functions ============
const generateId = () => Date.now().toString(36) + Math.random().toString(36).substr(2, 9);

const pad2 = (value: number) => String(value).padStart(2, '0');

/** Local date-only string (YYYY-MM-DD). Never uses UTC/toISOString. */
const toDateStr = (date: Date) =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

const parseDate = (dateStr: string) => {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year, (month || 1) - 1, day || 1, 12, 0, 0, 0);
};

const formatMoney = (amount: number) =>
  new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0 }).format(amount);

const formatDate = (dateStr: string) =>
  parseDate(dateStr).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });

const getToday = () => toDateStr(new Date());

// «1 поездка», «2 поездки», «5 поездок».
const getRidesLabel = (count: number): string => {
  const mod10 = count % 10;
  const mod100 = count % 100;
  let word = 'поездок';

  if (mod10 === 1 && mod100 !== 11) word = 'поездка';
  else if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) word = 'поездки';

  return `${count} ${word}`;
};

const getDaysAgo = (n: number) => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - n);
  return toDateStr(d);
};

const getStartOfWeek = () => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  const day = d.getDay();
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
  return toDateStr(d);
};

const getStartOfMonth = () => {
  const d = new Date();
  return toDateStr(new Date(d.getFullYear(), d.getMonth(), 1, 12));
};

const getStartOfYear = () => {
  const d = new Date();
  return toDateStr(new Date(d.getFullYear(), 0, 1, 12));
};

const getDatesBetween = (start: string, end: string): string[] => {
  const dates: string[] = [];
  const current = parseDate(start);
  const endDate = parseDate(end);
  let guard = 0;
  while (current <= endDate && guard < 5000) {
    dates.push(toDateStr(current));
    current.setDate(current.getDate() + 1);
    guard += 1;
  }
  return dates;
};

const getInitials = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return parts.slice(0, 2).map(p => p[0]?.toUpperCase() || '').join('');
};

const categoryNames: Record<string, string> = {
  fuel: '⛽ Топливо',
  maintenance: '🔧 Обслуживание',
  repair: '🛠️ Ремонт',
  insurance: '📋 Страховка',
  tax: '💼 Налоги',
  other: '📎 Прочее'
};

const categoryMeta: Record<string, { label: string; icon: LucideIcon; fg: string; bg: string }> = {
  fuel: { label: 'Топливо', icon: Fuel, fg: 'text-warning', bg: 'bg-warning/10' },
  maintenance: { label: 'Обслуживание', icon: Wrench, fg: 'text-info', bg: 'bg-info/10' },
  repair: { label: 'Ремонт', icon: Wrench, fg: 'text-expense', bg: 'bg-expense/10' },
  insurance: { label: 'Страховка', icon: ShieldCheck, fg: 'text-income', bg: 'bg-income/10' },
  tax: { label: 'Налоги', icon: FileText, fg: 'text-accent', bg: 'bg-accent/10' },
  other: { label: 'Прочее', icon: Receipt, fg: 'text-muted', bg: 'bg-muted/10' }
};

// ============ Export helpers ============
const isNative = () => Capacitor.isNativePlatform();

const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};

const shareNativeFile = async (filename: string, data: string, encoding?: Encoding) => {
  const result = await Filesystem.writeFile({
    path: filename,
    data,
    directory: Directory.Cache,
    ...(encoding ? { encoding } : {})
  });
  await Share.share({
    title: filename,
    url: result.uri,
    dialogTitle: 'Сохранить файл'
  });
};

const exportWorkbook = async (workbook: XLSX.WorkBook, filename: string) => {
  if (isNative()) {
    const base64 = XLSX.write(workbook, { bookType: 'xlsx', type: 'base64' }) as string;
    await shareNativeFile(filename, base64);
  } else {
    XLSX.writeFile(workbook, filename);
  }
};

const exportJsonFile = async (data: unknown, filename: string) => {
  const text = JSON.stringify(data, null, 2);
  if (isNative()) {
    await shareNativeFile(filename, text, Encoding.UTF8);
  } else {
    downloadBlob(new Blob([text], { type: 'application/json' }), filename);
  }
};

const exportRawBackup = async () => {
  const keys = ['routes', 'passengers', 'trips', 'expenses', 'shifts', 'settings', 'schemaVersion', 'demoSeeded'];
  const data: Record<string, unknown> = {
    exportDate: new Date().toISOString(),
    schemaVersion: SCHEMA_VERSION
  };
  keys.forEach(key => {
    const raw = localStorage.getItem(key);
    if (raw !== null) {
      try {
        data[key] = JSON.parse(raw);
      } catch {
        data[key] = raw;
      }
    }
  });
  await exportJsonFile(data, `backup_${getToday()}.json`);
};

// ============ Contexts ============
type ToastKind = 'success' | 'error' | 'warning' | 'info';
type ToastFn = (message: string, kind?: ToastKind) => void;

interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ToastContext = React.createContext<ToastFn>(() => {});
const ConfirmContext = React.createContext<ConfirmFn>(async () => false);
const useToast = () => React.useContext(ToastContext);
const useConfirm = () => React.useContext(ConfirmContext);

// ============ Store Hook ============
function useStore<T>(key: string, defaultValue: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    try {
      const stored = localStorage.getItem(key);
      return stored ? JSON.parse(stored) : defaultValue;
    } catch {
      return defaultValue;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage is full or unavailable; the app keeps working in memory.
    }
  }, [key, value]);

  return [value, setValue];
}

// ============ Error Boundary ============
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: Error | null }
> {
  state: { hasError: boolean; error: Error | null } = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('App crashed:', error, info);
  }

  handleExport = async () => {
    try {
      await exportRawBackup();
    } catch (error) {
      console.error('Backup export failed:', error);
      window.alert('Не удалось экспортировать данные. Попробуйте открыть приложение заново.');
    }
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="flex min-h-screen items-center justify-center bg-bg p-5">
        <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 shadow-sm">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-expense/10 text-expense">
            <AlertTriangle size={24} />
          </div>
          <h1 className="text-xl font-bold text-ink">Что-то пошло не так</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Приложение столкнулось с ошибкой. Ваши данные сохранены в памяти устройства — сначала
            экспортируйте резервную копию, затем перезагрузите приложение.
          </p>
          {this.state.error?.message && (
            <pre className="mt-3 max-h-24 overflow-auto rounded-lg bg-bg p-3 text-xs text-muted">
              {this.state.error.message}
            </pre>
          )}
          <div className="mt-5 flex flex-col gap-2 sm:flex-row">
            <Button onClick={this.handleExport} className="flex-1">
              <Download size={16} />
              Экспортировать данные
            </Button>
            <Button variant="secondary" onClick={() => window.location.reload()} className="flex-1">
              Перезагрузить
            </Button>
          </div>
        </div>
      </div>
    );
  }
}

// ============ Main App ============
type OpenModal = (render: (close: () => void) => React.ReactNode) => void;

export default function App() {
  const [page, setPage] = useState<Page>('dashboard');
  const [routes, setRoutes] = useStore<Route[]>('routes', []);
  const [passengers, setPassengers] = useStore<Passenger[]>('passengers', []);
  const [trips, setTrips] = useStore<Trip[]>('trips', []);
  const [expenses, setExpenses] = useStore<Expense[]>('expenses', []);
  const [shifts, setShifts] = useStore<Shift[]>('shifts', []);
  const [settings, setSettings] = useStore<Settings>('settings', defaultSettings);
  const [demoSeeded, setDemoSeeded] = useStore<boolean>('demoSeeded', false);

  // Modal state
  const [modal, setModal] = useState<((close: () => void) => React.ReactNode) | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);

  // Toasts
  const [toasts, setToasts] = useState<{ id: number; kind: ToastKind; message: string }[]>([]);
  const toastId = useRef(0);
  const toastTimers = useRef<number[]>([]);

  const toast = useCallback<ToastFn>((message, kind = 'info') => {
    const id = ++toastId.current;

    // Новое уведомление заменяет предыдущее, чтобы они не копились.
    toastTimers.current.forEach(timer => window.clearTimeout(timer));
    toastTimers.current = [];

    setToasts([{ id, kind, message }]);

    const timer = window.setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 3600);
    toastTimers.current.push(timer);
  }, []);

  useEffect(() => () => {
    toastTimers.current.forEach(timer => window.clearTimeout(timer));
  }, []);

  // Confirmation dialog
  const [confirmState, setConfirmState] = useState<{
    options: ConfirmOptions;
    resolve: (value: boolean) => void;
  } | null>(null);

  const requestConfirm = useCallback<ConfirmFn>((options) => {
    return new Promise<boolean>(resolve => {
      setConfirmState({ options, resolve });
    });
  }, []);

  const resolveConfirm = useCallback((value: boolean) => {
    setConfirmState(state => {
      if (state) state.resolve(value);
      return null;
    });
  }, []);

  const openModal = useCallback<OpenModal>((render) => {
    setModal(() => render);
  }, []);

  const closeModal = useCallback(() => setModal(null), []);

  // Load demo data only once, on a truly first run
  const demoChecked = useRef(false);
  useEffect(() => {
    if (demoChecked.current) return;
    demoChecked.current = true;
    if (!demoSeeded) {
      if (
        routes.length === 0 &&
        passengers.length === 0 &&
        trips.length === 0 &&
        expenses.length === 0
      ) {
        loadDemoData();
      }
      setDemoSeeded(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadDemoData = () => {
    const demoRoutes: Route[] = [
      {
        id: 'r1',
        name: 'Красный Октябрь - Маринино - Мелехово',
        stops: ['Красный Октябрь', 'Маринино', 'Мелехово'],
        segmentDistances: [40, 45],
        distance: 85
      },
      {
        id: 'r2',
        name: 'Ковров - Глебово - Ковров',
        stops: ['Ковров', 'Глебово', 'Ковров'],
        segmentDistances: [30, 30],
        distance: 60
      },
      {
        id: 'r3',
        name: 'Владимир - Суздаль - Владимир',
        stops: ['Владимир', 'Суздаль', 'Владимир'],
        segmentDistances: [35, 35],
        distance: 70
      }
    ];
    setRoutes(demoRoutes);

    const demoPassengers: Passenger[] = [
      { id: 'p1', name: 'Иванов А.В.', routeId: 'r1', defaultPrice: 650, phone: '+7 900 111-11-11', address: 'ул. Центральная, 1' },
      { id: 'p2', name: 'Петрова М.С.', routeId: 'r1', defaultPrice: 300, phone: '+7 900 222-22-22', address: 'ул. Школьная, 12' },
      { id: 'p3', name: 'Сидоров К.Н.', routeId: 'r1', defaultPrice: 650, phone: '+7 900 333-33-33', address: 'ул. Садовая, 5' },
      { id: 'p4', name: 'Козлова Е.А.', routeId: 'r2', defaultPrice: 650, phone: '+7 900 444-44-44', address: 'ул. Лесная, 8' },
      { id: 'p5', name: 'Морозов Д.И.', routeId: 'r2', defaultPrice: 650, phone: '+7 900 555-55-55', address: 'ул. Полевая, 3' },
      { id: 'p6', name: 'Волкова О.П.', routeId: 'r3', defaultPrice: 500, phone: '+7 900 666-66-66', address: 'ул. Речная, 7' }
    ];
    setPassengers(demoPassengers);

    const demoTrips: Trip[] = [];
    for (let i = 0; i < 7; i++) {
      const date = getDaysAgo(i);
      demoTrips.push({
        id: generateId(),
        kind: 'route',
        date,
        routeId: 'r1',
        routeIds: ['r1'],
        rideCount: 1,
        mileage: 85,
        fuelUsed: 10.2,
        fuelCost: 535.5,
        passengers: [
          { id: 'p1', name: 'Иванов А.В.', price: 650 },
          { id: 'p2', name: 'Петрова М.С.', price: 300 },
          { id: 'p3', name: 'Сидоров К.Н.', price: 650 }
        ],
        revenueAdjustment: 0,
        notes: '',
        createdAt: new Date().toISOString()
      });
      if (i % 2 === 0) {
        demoTrips.push({
          id: generateId(),
          kind: 'route',
          date,
          routeId: 'r2',
          routeIds: ['r2'],
          rideCount: 1,
          mileage: 60,
          fuelUsed: 7.2,
          fuelCost: 378,
          passengers: [
            { id: 'p4', name: 'Козлова Е.А.', price: 650 },
            { id: 'p5', name: 'Морозов Д.И.', price: 650 }
          ],
          revenueAdjustment: 0,
          notes: '',
          createdAt: new Date().toISOString()
        });
      }
    }
    setTrips(demoTrips);

    const demoShifts: Shift[] = [];
    let odometer = 120000;

    for (let i = 6; i >= 0; i--) {
      const date = getDaysAgo(i);
      const plannedMileage = demoTrips
        .filter((trip) => trip.date === date)
        .reduce((sum, trip) => sum + trip.mileage, 0);
      const actualMileage = plannedMileage + (i % 3 === 0 ? 8 : 3);

      demoShifts.push({
        id: `shift-${date}`,
        date,
        odometerStart: odometer,
        odometerEnd: odometer + actualMileage,
        fuelConsumptionSnapshot: 12,
        fuelPriceSnapshot: 52.5,
        notes: ''
      });

      odometer += actualMileage;
    }
    setShifts(demoShifts);

    const demoExpenses: Expense[] = [
      { id: generateId(), date: getDaysAgo(0), category: 'fuel', amount: 3000, description: 'Заправка ДТ' },
      { id: generateId(), date: getDaysAgo(2), category: 'fuel', amount: 2800, description: 'Заправка ДТ' },
      { id: generateId(), date: getDaysAgo(4), category: 'maintenance', amount: 5000, description: 'Замена масла' },
      { id: generateId(), date: getDaysAgo(5), category: 'fuel', amount: 3100, description: 'Заправка ДТ' }
    ];
    setExpenses(demoExpenses);
  };

  const navItems: { page: Page; label: string; icon: LucideIcon }[] = [
    { page: 'dashboard', label: 'Главная', icon: LayoutDashboard },
    { page: 'trips', label: 'Рейсы', icon: Car },
    { page: 'routes', label: 'Маршруты', icon: RouteIcon },
    { page: 'passengers', label: 'Пассажиры', icon: Users },
    { page: 'expenses', label: 'Затраты', icon: Wallet },
    { page: 'reports', label: 'Отчёты', icon: BarChart3 },
    { page: 'settings', label: 'Настройки', icon: SettingsIcon }
  ];

  const navigate = (next: Page) => {
    setPage(next);
    setMoreOpen(false);
    window.scrollTo({ top: 0 });
  };

  // Esc closes dialogs
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (confirmState) {
        resolveConfirm(false);
      } else if (modal) {
        closeModal();
      } else if (moreOpen) {
        setMoreOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmState, modal, moreOpen, resolveConfirm, closeModal]);

  // Lock background scroll while a dialog is open
  useEffect(() => {
    if (!modal && !confirmState && !moreOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [modal, confirmState, moreOpen]);

  const toastIcons: Record<ToastKind, { icon: LucideIcon; className: string }> = {
    success: { icon: CheckCircle2, className: 'text-income bg-income/10' },
    error: { icon: AlertCircle, className: 'text-expense bg-expense/10' },
    warning: { icon: AlertTriangle, className: 'text-warning bg-warning/10' },
    info: { icon: Info, className: 'text-info bg-info/10' }
  };

  return (
    <ToastContext.Provider value={toast}>
      <ConfirmContext.Provider value={requestConfirm}>
        <div className="min-h-screen bg-bg">
          {/* Desktop sidebar */}
          <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-line bg-surface lg:flex">
            <div className="flex items-center space-x-3 border-b border-line px-5 py-5">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-white shadow-sm">
                <Car size={22} />
              </div>
              <div className="min-w-0">
                <div className="truncate text-lg font-bold leading-tight text-ink">Перевозки</div>
                <div className="text-xs text-muted">Учёт перевозок</div>
              </div>
            </div>

            <nav className="flex-1 space-y-1 overflow-y-auto p-3">
              {navItems.map(item => {
                const Icon = item.icon;
                const active = page === item.page;
                return (
                  <button
                    key={item.page}
                    onClick={() => navigate(item.page)}
                    className={cx(
                      'flex min-h-11 w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors duration-150 [&>svg]:mr-3',
                      active
                        ? 'bg-accent text-white shadow-sm'
                        : 'text-muted hover:bg-bg hover:text-ink'
                    )}
                    aria-current={active ? 'page' : undefined}
                  >
                    <Icon size={18} />
                    {item.label}
                  </button>
                );
              })}
            </nav>

            <div className="border-t border-line p-4">
              <div className="flex items-center space-x-3 rounded-xl bg-bg px-3.5 py-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface text-accent shadow-sm">
                  <Car size={17} />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-ink">
                    {settings.carModel || 'Автомобиль не указан'}
                  </div>
                  <div className="truncate text-xs text-muted">
                    {settings.carPlate || 'Заполните в настройках'}
                  </div>
                </div>
              </div>
            </div>
          </aside>

          <div className="lg:pl-64">
            {/* Mobile header */}
            <header className="sticky top-0 z-30 border-b border-line bg-surface lg:hidden">
              <div className="flex h-14 items-center justify-between gap-3 px-4 pt-safe">
                <div className="flex items-center space-x-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-white">
                    <Car size={18} />
                  </div>
                  <span className="text-base font-bold text-ink">Перевозки</span>
                </div>
                <span className="truncate text-xs text-muted">
                  {navItems.find(item => item.page === page)?.label}
                </span>
              </div>
            </header>

            <main className="mx-auto w-full max-w-7xl px-4 pb-[calc(84px+env(safe-area-inset-bottom))] pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pb-8 lg:pt-8">
              {page === 'dashboard' && (
                <DashboardPage trips={trips} expenses={expenses} routes={routes} shifts={shifts} settings={settings} />
              )}
              {page === 'trips' && (
                <TripsPage
                  trips={trips}
                  setTrips={setTrips}
                  routes={routes}
                  passengers={passengers}
                  shifts={shifts}
                  setShifts={setShifts}
                  settings={settings}
                  openModal={openModal}
                />
              )}
              {page === 'routes' && <RoutesPage routes={routes} setRoutes={setRoutes} openModal={openModal} />}
              {page === 'passengers' && (
                <PassengersPage passengers={passengers} setPassengers={setPassengers} routes={routes} openModal={openModal} />
              )}
              {page === 'expenses' && (
                <ExpensesPage expenses={expenses} setExpenses={setExpenses} openModal={openModal} />
              )}
              {page === 'reports' && (
                <ReportsPage
                  trips={trips}
                  expenses={expenses}
                  routes={routes}
                  passengers={passengers}
                  shifts={shifts}
                  settings={settings}
                />
              )}
              {page === 'settings' && (
                <SettingsPage
                  settings={settings}
                  setSettings={setSettings}
                  routes={routes}
                  passengers={passengers}
                  trips={trips}
                  expenses={expenses}
                  shifts={shifts}
                  setRoutes={setRoutes}
                  setPassengers={setPassengers}
                  setTrips={setTrips}
                  setExpenses={setExpenses}
                  setShifts={setShifts}
                />
              )}
            </main>
          </div>

          {/* Mobile bottom navigation */}
          <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface pb-safe lg:hidden">
            <div className="grid grid-cols-5">
              {[
                { page: 'dashboard' as Page, label: 'Главная', icon: LayoutDashboard },
                { page: 'trips' as Page, label: 'Рейсы', icon: Car },
                { page: 'expenses' as Page, label: 'Затраты', icon: Wallet },
                { page: 'reports' as Page, label: 'Отчёты', icon: BarChart3 }
              ].map(item => {
                const Icon = item.icon;
                const active = page === item.page;
                return (
                  <button
                    key={item.page}
                    onClick={() => navigate(item.page)}
                    className={cx(
                      'flex min-h-[60px] flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] font-medium transition-colors',
                      active ? 'text-accent' : 'text-muted'
                    )}
                    aria-current={active ? 'page' : undefined}
                  >
                    <Icon size={21} strokeWidth={active ? 2.4 : 2} />
                    {item.label}
                  </button>
                );
              })}
              <button
                onClick={() => setMoreOpen(true)}
                className={cx(
                  'flex min-h-[60px] flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] font-medium transition-colors',
                  ['routes', 'passengers', 'settings'].includes(page) ? 'text-accent' : 'text-muted'
                )}
                aria-expanded={moreOpen}
              >
                <MoreHorizontal size={21} />
                Ещё
              </button>
            </div>
          </nav>

          {/* "More" bottom sheet */}
          {moreOpen && (
            <div className="fixed inset-0 z-50 flex items-end lg:hidden">
              <div
                className="absolute inset-0 animate-overlay-in bg-ink/50"
                onClick={() => setMoreOpen(false)}
                aria-hidden="true"
              />
              <div className="animate-sheet-in relative w-full rounded-t-3xl bg-surface p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl">
                <div className="mb-3 flex items-center justify-between px-1">
                  <h2 className="text-base font-bold text-ink">Ещё</h2>
                  <IconButton label="Закрыть" onClick={() => setMoreOpen(false)}>
                    <X size={18} />
                  </IconButton>
                </div>
                <div className="space-y-1">
                  {[
                    { page: 'routes' as Page, label: 'Маршруты', icon: RouteIcon },
                    { page: 'passengers' as Page, label: 'Пассажиры', icon: Users },
                    { page: 'settings' as Page, label: 'Настройки', icon: SettingsIcon }
                  ].map(item => {
                    const Icon = item.icon;
                    const active = page === item.page;
                    return (
                      <button
                        key={item.page}
                        onClick={() => navigate(item.page)}
                        className={cx(
                          'flex min-h-12 w-full items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-medium transition-colors [&>svg]:mr-3',
                          active ? 'bg-accent text-white' : 'text-ink hover:bg-bg'
                        )}
                      >
                        <Icon size={19} />
                        <span className="flex-1 text-left">{item.label}</span>
                        {active && <CheckCircle2 size={16} />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Modal */}
          {modal && (
            <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-5">
              <div
                className="absolute inset-0 animate-overlay-in bg-ink/50 backdrop-blur-[2px]"
                onClick={closeModal}
                aria-hidden="true"
              />
              <div
                role="dialog"
                aria-modal="true"
                className="animate-sheet-in relative max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-surface p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:max-w-xl sm:animate-pop-in sm:rounded-2xl sm:p-7 sm:pb-7"
              >
                <IconButton
                  label="Закрыть"
                  onClick={closeModal}
                  className="absolute right-3 top-3 z-10 bg-surface/90"
                >
                  <X size={18} />
                </IconButton>
                {modal(closeModal)}
              </div>
            </div>
          )}

          {/* Confirm dialog */}
          {confirmState && (
            <div className="fixed inset-0 z-[70] flex items-center justify-center p-5">
              <div
                className="absolute inset-0 animate-overlay-in bg-ink/50 backdrop-blur-[2px]"
                onClick={() => resolveConfirm(false)}
                aria-hidden="true"
              />
              <div
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="confirm-title"
                className="animate-pop-in relative w-full max-w-sm rounded-2xl bg-surface p-5 shadow-2xl sm:p-6"
              >
                <div
                  className={cx(
                    'mb-4 flex h-12 w-12 items-center justify-center rounded-xl',
                    confirmState.options.danger ? 'bg-expense/10 text-expense' : 'bg-warning/10 text-warning'
                  )}
                >
                  <AlertTriangle size={24} />
                </div>
                <h2 id="confirm-title" className="text-lg font-bold text-ink">
                  {confirmState.options.title}
                </h2>
                {confirmState.options.message && (
                  <p className="mt-2 text-sm leading-relaxed text-muted">{confirmState.options.message}</p>
                )}
                <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button variant="secondary" onClick={() => resolveConfirm(false)}>
                    {confirmState.options.cancelLabel || 'Отмена'}
                  </Button>
                  <Button
                    variant={confirmState.options.danger ? 'danger' : 'primary'}
                    onClick={() => resolveConfirm(true)}
                  >
                    {confirmState.options.confirmLabel || 'Подтвердить'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Toasts */}
          <div className="pointer-events-none fixed inset-x-4 bottom-[calc(84px+env(safe-area-inset-bottom))] z-[80] flex flex-col gap-2 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-[360px]">
            {toasts.map(item => {
              const config = toastIcons[item.kind];
              const Icon = config.icon;
              return (
                <div
                  key={item.id}
                  role="status"
                  className="animate-toast-in pointer-events-auto flex items-start gap-3 rounded-xl border border-line bg-surface p-3.5 shadow-lg"
                >
                  <div className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', config.className)}>
                    <Icon size={17} />
                  </div>
                  <p className="min-w-0 pt-1 text-sm font-medium leading-snug text-ink">{item.message}</p>
                  <button
                    onClick={() => setToasts(prev => prev.filter(t => t.id !== item.id))}
                    className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-bg"
                    aria-label="Закрыть уведомление"
                  >
                    <X size={15} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </ConfirmContext.Provider>
    </ToastContext.Provider>
  );
}

// ============ UI primitives ============
const cx = (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' ');

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

function Button({
  variant = 'primary',
  className,
  type = 'button',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  const variants: Record<ButtonVariant, string> = {
    primary: 'bg-accent text-white hover:bg-accent-hover shadow-sm',
    secondary: 'border border-line bg-surface text-ink hover:bg-bg',
    ghost: 'text-muted hover:bg-bg hover:text-ink',
    danger: 'bg-expense text-white hover:bg-[#a93832] shadow-sm'
  };

  return (
    <button
      type={type}
      className={cx(
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-50 [&>svg]:mr-2',
        variants[variant],
        className
      )}
      {...props}
    />
  );
}

function IconButton({
  label,
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted transition-colors duration-150 hover:bg-bg hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-50',
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}

function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={cx('rounded-2xl border border-line bg-surface shadow-[0_1px_2px_rgba(16,24,40,0.04)]', className)}>
      {children}
    </div>
  );
}

const fieldClass =
  'w-full min-h-11 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-muted/60 transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15 disabled:bg-bg disabled:text-muted';

function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx(fieldClass, className)} {...props} />;
}

function Select({ className, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx(fieldClass, 'pr-8', className)} {...props}>
      {children}
    </select>
  );
}

function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx(fieldClass, 'min-h-20 resize-y', className)} {...props} />;
}

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-1.5 block text-sm font-medium text-muted">{label}</span>
      {children}
    </label>
  );
}

type BadgeTone = 'neutral' | 'income' | 'expense' | 'warning' | 'info' | 'accent';

function Badge({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: BadgeTone }) {
  const tones: Record<BadgeTone, string> = {
    neutral: 'bg-bg text-muted',
    income: 'bg-income/10 text-income',
    expense: 'bg-expense/10 text-expense',
    warning: 'bg-warning/10 text-warning',
    info: 'bg-info/10 text-info',
    accent: 'bg-accent/10 text-accent'
  };
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold', tones[tone])}>
      {children}
    </span>
  );
}

function PageHeader({
  title,
  subtitle,
  actions
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-col space-y-3 sm:mb-6 sm:flex-row sm:items-end sm:justify-between sm:space-y-0">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center space-x-2">{actions}</div>}
    </div>
  );
}

type StatTone = 'income' | 'expense' | 'accent' | 'info' | 'warning';

function StatCard({
  icon: Icon,
  label,
  value,
  tone = 'accent',
  compact = false
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  tone?: StatTone;
  compact?: boolean;
}) {
  const tones: Record<StatTone, { box: string; value: string }> = {
    income: { box: 'bg-income/10 text-income', value: 'text-ink' },
    expense: { box: 'bg-expense/10 text-expense', value: 'text-ink' },
    accent: { box: 'bg-accent/10 text-accent', value: 'text-ink' },
    info: { box: 'bg-info/10 text-info', value: 'text-ink' },
    warning: { box: 'bg-warning/10 text-warning', value: 'text-ink' }
  };
  const styles = tones[tone];

  return (
    <Card className={cx(compact ? 'p-3.5' : 'p-4 sm:p-5')}>
      <div className="flex items-center space-x-2.5">
        <div className={cx('flex shrink-0 items-center justify-center rounded-lg', compact ? 'h-9 w-9' : 'h-10 w-10', styles.box)}>
          <Icon size={compact ? 18 : 19} />
        </div>
        <div className="min-w-0 text-xs font-medium text-muted sm:text-sm">{label}</div>
      </div>
      <div className={cx('tabular mt-2.5 whitespace-nowrap font-bold text-ink', compact ? 'text-lg' : 'text-xl sm:text-2xl', styles.value)}>
        {value}
      </div>
    </Card>
  );
}

function EmptyState({
  icon: Icon,
  title,
  description,
  action
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <Card className="flex flex-col items-center justify-center px-5 py-12 text-center sm:py-16">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-bg text-muted">
        <Icon size={26} />
      </div>
      <h3 className="text-base font-semibold text-ink">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-sm text-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </Card>
  );
}

// ============ Dashboard Page ============
function DashboardPage({
  trips,
  expenses,
  routes,
  shifts,
  settings
}: {
  trips: Trip[];
  expenses: Expense[];
  routes: Route[];
  shifts: Shift[];
  settings: Settings;
}) {
  const today = getToday();
  const monthStart = getStartOfMonth();

  const todayTrips = trips.filter(t => t.date === today);
  const todayRevenue = todayTrips.reduce((s, t) => s + getTripRevenue(t), 0);
  const todayExpenses = expenses.filter(e => e.date === today).reduce((s, e) => s + e.amount, 0);
  const todayPassengers = todayTrips.reduce((s, t) => s + getTripPassengerCount(t), 0);

  const monthTrips = trips.filter(t => t.date >= monthStart);
  const monthRevenue = monthTrips.reduce((s, t) => s + getTripRevenue(t), 0);
  const monthExpenses = expenses.filter(e => e.date >= monthStart).reduce((s, e) => s + e.amount, 0);
  const monthPlannedMileage = monthTrips.reduce((s, t) => s + getTripPlannedMileage(t, routes), 0);
  const monthShifts = shifts.filter(shift => shift.date >= monthStart);
  const monthActualMileage = monthShifts.reduce((s, shift) => s + getShiftActualMileage(shift), 0);
  const monthMileageLabel = monthShifts.length > 0
    ? `${monthPlannedMileage.toLocaleString('ru-RU')} / ${monthActualMileage.toLocaleString('ru-RU')} км`
    : `${monthPlannedMileage.toLocaleString('ru-RU')} / —`;

  // Week chart data
  const weekData = Array.from({ length: 7 }, (_, i) => {
    const date = getDaysAgo(6 - i);
    const dayTrips = trips.filter(t => t.date === date);
    const dayExp = expenses.filter(e => e.date === date);
    return {
      date: parseDate(date).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }),
      revenue: dayTrips.reduce((s, t) => s + getTripRevenue(t), 0),
      profit: dayTrips.reduce((s, t) => s + getTripRevenue(t), 0) - dayExp.reduce((s, e) => s + e.amount, 0)
    };
  });

  const recentTrips = [...trips].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);

  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader
        title="Главная"
        subtitle={new Date().toLocaleDateString('ru-RU', {
          weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
        })}
      />

      <section>
        <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted">Сегодня</h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <StatCard icon={Banknote} label="Выручка" value={formatMoney(todayRevenue)} tone="income" />
          <StatCard icon={TrendingDown} label="Затраты" value={formatMoney(todayExpenses)} tone="expense" />
          <StatCard
            icon={TrendingUp}
            label="Прибыль"
            value={formatMoney(todayRevenue - todayExpenses)}
            tone={todayRevenue - todayExpenses >= 0 ? 'accent' : 'expense'}
          />
          <StatCard icon={Users} label="Пассажиров" value={String(todayPassengers)} tone="info" />
        </div>
      </section>

      <section>
        <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted">За месяц</h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <StatCard icon={Banknote} label="Выручка" value={formatMoney(monthRevenue)} tone="income" />
          <StatCard icon={TrendingDown} label="Затраты" value={formatMoney(monthExpenses)} tone="expense" />
          <StatCard
            icon={TrendingUp}
            label="Прибыль"
            value={formatMoney(monthRevenue - monthExpenses)}
            tone={monthRevenue - monthExpenses >= 0 ? 'accent' : 'expense'}
          />
          <StatCard icon={Gauge} label="Пробег план / факт" value={monthMileageLabel} tone="warning" />
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-5">
        <Card className="p-4 sm:p-6">
          <h3 className="mb-4 text-sm font-semibold text-ink">Выручка за последние 7 дней</h3>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weekData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E3E8EF" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: '#667085', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: '#667085', fontSize: 11 }} axisLine={false} tickLine={false} width={48} />
                <Tooltip
                  formatter={(v: number) => formatMoney(v)}
                  contentStyle={{ borderRadius: 12, border: '1px solid #E3E8EF', fontSize: 12 }}
                />
                <Bar dataKey="revenue" fill="#1F8A5B" radius={[6, 6, 0, 0]} name="Выручка" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-4 sm:p-6">
          <h3 className="mb-4 text-sm font-semibold text-ink">Прибыль за последние 7 дней</h3>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={weekData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E3E8EF" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: '#667085', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: '#667085', fontSize: 11 }} axisLine={false} tickLine={false} width={48} />
                <Tooltip
                  formatter={(v: number) => formatMoney(v)}
                  contentStyle={{ borderRadius: 12, border: '1px solid #E3E8EF', fontSize: 12 }}
                />
                <Line
                  type="monotone"
                  dataKey="profit"
                  stroke="#3E6B9E"
                  strokeWidth={2.5}
                  dot={{ fill: '#3E6B9E', r: 3 }}
                  name="Прибыль"
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card>
        <div className="flex items-center justify-between border-b border-line px-4 py-4 sm:px-6">
          <h3 className="text-base font-semibold text-ink">Последние рейсы</h3>
          <Badge tone="neutral">{recentTrips.length}</Badge>
        </div>
        {recentTrips.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-5 py-10 text-center">
            <Car size={28} className="mb-3 text-muted/60" />
            <p className="text-sm text-muted">Нет рейсов</p>
          </div>
        ) : (
          <div className="divide-y divide-line">
            {recentTrips.map(trip => {
              return (
                <div key={trip.id} className="flex items-center space-x-3 px-4 py-3.5 sm:px-6">
                  <div className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-bg text-muted sm:flex">
                    <Car size={18} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-ink">
                      {getTripRouteLabel(trip, routes)}
                    </div>
                    <div className="mt-0.5 text-xs text-muted sm:text-sm">
                      {formatDate(trip.date)} · {getTripPassengerCount(trip)} пасс. · {getTripPlannedMileage(trip, routes)} км
                    </div>
                  </div>
                  <div className="tabular shrink-0 text-sm font-bold text-income sm:text-base">
                    {formatMoney(getTripRevenue(trip))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}

// ============ Trips Page ============
function TripsPage({
  trips,
  setTrips,
  routes,
  passengers,
  shifts,
  setShifts,
  settings,
  openModal
}: {
  trips: Trip[];
  setTrips: React.Dispatch<React.SetStateAction<Trip[]>>;
  routes: Route[];
  passengers: Passenger[];
  shifts: Shift[];
  setShifts: React.Dispatch<React.SetStateAction<Shift[]>>;
  settings: Settings;
  openModal: OpenModal;
}) {
  const [dateFilter, setDateFilter] = useState(getToday());
  const [routeFilter, setRouteFilter] = useState('');
  const toast = useToast();
  const confirm = useConfirm();

  const filtered = useMemo(() => {
    let result = [...trips];

    if (dateFilter) {
      result = result.filter((trip) => trip.date === dateFilter);
    }

    if (routeFilter) {
      result = result.filter((trip) => getTripRouteIds(trip).includes(routeFilter));
    }

    return result.sort((a, b) => b.date.localeCompare(a.date));
  }, [trips, dateFilter, routeFilter]);

  const dateShift = shifts.find((shift) => shift.date === dateFilter);

  const deleteTrip = async (id: string) => {
    const ok = await confirm({
      title: 'Удалить рейс?',
      message: 'Рейс и данные о его пассажирах будут удалены. Это действие нельзя отменить.',
      confirmLabel: 'Удалить',
      danger: true
    });
    if (!ok) return;

    setTrips((prev) => prev.filter((trip) => trip.id !== id));
    toast('Рейс удалён', 'success');
  };

  const showTripForm = (trip?: Trip) => {
    openModal((close) => (
      <TripForm
        routes={routes}
        passengers={passengers}
        trip={trip}
        defaultDate={dateFilter}
        settings={settings}
        onClose={close}
        onSave={(saved) => {
          if (trip) {
            setTrips((prev) => prev.map((item) => (item.id === trip.id ? saved : item)));
            toast('Рейс обновлён', 'success');
          } else {
            setTrips((prev) => [...prev, saved]);
            toast('Рейс добавлен', 'success');
          }
        }}
      />
    ));
  };

  const changeRideCount = (trip: Trip, diff: number) => {
    if (trip.kind === 'taxi') return;

    const oldCount = getTripRideCount(trip);
    const newCount = Math.max(1, oldCount + diff);
    if (newCount === oldCount) return;

    // Сохраняем план одной поездки и пересчитываем общий план.
    const mileagePerRide = trip.mileage > 0
      ? trip.mileage / oldCount
      : getTripRouteMileagePerRide(trip, routes);
    const mileage = mileagePerRide * newCount;
    const fuelUsed = calculateFuel(mileage, settings.fuelConsumption);
    const fuelCost = fuelUsed * settings.fuelPrice;

    setTrips((prev) => prev.map((item) => (
      item.id === trip.id
        ? { ...item, rideCount: newCount, mileage, fuelUsed, fuelCost }
        : item
    )));
  };

  const assignRoute = (trip: Trip, routeId: string) => {
    const route = routes.find((item) => item.id === routeId);
    if (!route) return;

    const mileage = getRoutePlannedMileage(route) * getTripRideCount(trip);
    const fuelUsed = calculateFuel(mileage, settings.fuelConsumption);

    setTrips((prev) => prev.map((item) => (
      item.id === trip.id
        ? {
            ...item,
            kind: 'route',
            routeId,
            routeIds: [routeId],
            mileage,
            fuelUsed,
            fuelCost: fuelUsed * settings.fuelPrice
          }
        : item
    )));

    toast('Маршрут назначен', 'success');
  };

  const saveShift = (shift: Shift) => {
    setShifts((prev) => {
      const exists = prev.some((item) => item.date === shift.date);

      return exists
        ? prev.map((item) => (item.date === shift.date ? shift : item))
        : [...prev, shift];
    });

    toast('Смена сохранена', 'success');
  };

  const deleteShift = async (date: string) => {
    const ok = await confirm({
      title: 'Удалить смену?',
      message: 'Показания одометра за эту дату будут удалены.',
      confirmLabel: 'Удалить',
      danger: true
    });
    if (!ok) return;

    setShifts((prev) => prev.filter((item) => item.date !== date));
    toast('Смена удалена', 'success');
  };

  return (
    <div>
      <PageHeader
        title="Рейсы"
        subtitle="Рейсы, такси, топливо и показания одометра"
        actions={
          <Button onClick={() => showTripForm()}>
            <Plus size={17} />
            Добавить рейс
          </Button>
        }
      />

      <Card className="mb-4 p-3.5 sm:mb-5 sm:p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:items-end">
          <Field label="Дата" className="lg:w-52">
            <Input type="date" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} />
          </Field>
          <Field label="Маршрут" className="lg:w-72">
            <Select value={routeFilter} onChange={(e) => setRouteFilter(e.target.value)}>
              <option value="">Все маршруты</option>
              {routes.map((route) => (
                <option key={route.id} value={route.id}>{getRouteName(route)}</option>
              ))}
            </Select>
          </Field>
        </div>
      </Card>

      <ShiftCard
        date={dateFilter}
        shift={dateShift}
        trips={trips}
        routes={routes}
        settings={settings}
        onSave={saveShift}
        onDelete={deleteShift}
      />

      {filtered.length === 0 ? (
        <EmptyState
          icon={Car}
          title="Нет рейсов за выбранный период"
          description="Измените дату или маршрут, либо добавьте новый рейс."
          action={
            <Button onClick={() => showTripForm()}>
              <Plus size={17} />
              Добавить рейс
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((trip) => {
            const rideCount = getTripRideCount(trip);
            const routeIds = getTripRouteIds(trip);
            const plannedMileage = getTripPlannedMileage(trip, routes);
            const plannedFuel = getTripPlannedFuel(trip, routes, settings);
            const fuelCost = getTripFuelCost(trip, routes, settings);

            return (
              <Card key={trip.id} className="p-4 sm:p-5">
                <div className="flex items-start justify-between space-x-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-ink sm:text-base">
                        {getTripRouteLabel(trip, routes)}
                      </h3>
                      {trip.kind === 'taxi' ? (
                        <Badge tone="info">Такси</Badge>
                      ) : (
                        <Badge tone="neutral">{getRidesLabel(rideCount)}</Badge>
                      )}
                      <Badge tone="neutral">{getTripPassengerCount(trip)} пасс.</Badge>
                    </div>

                    <div className="meta-row mt-1.5 text-xs text-muted sm:text-sm">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar size={14} />
                        {formatDate(trip.date)}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Gauge size={14} />
                        План {plannedMileage} км
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Fuel size={14} />
                        {plannedFuel.toFixed(1)} л · {formatMoney(fuelCost)}
                      </span>
                    </div>

                    {trip.kind === 'taxi' && (
                      <div className="meta-row mt-1.5 text-xs text-muted sm:text-sm">
                        {trip.clientPhone && (
                          <a href={getPhoneHref(trip.clientPhone)} className="inline-flex items-center gap-1.5 text-accent">
                            <Phone size={14} />
                            {trip.clientPhone}
                          </a>
                        )}
                        {trip.clientAddress && (
                          <span className="inline-flex items-center gap-1.5">
                            <MapPin size={14} />
                            {trip.clientAddress}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="shrink-0 text-right">
                    <div className="tabular text-base font-bold text-income sm:text-lg">
                      {formatMoney(getTripRevenue(trip))}
                    </div>
                    {trip.revenueAdjustment !== 0 && (
                      <div className="mt-0.5 text-xs text-muted">
                        корректировка {formatMoney(trip.revenueAdjustment)}
                      </div>
                    )}
                    <div className="mt-1.5 flex justify-end space-x-1">
                      <IconButton label="Изменить рейс" onClick={() => showTripForm(trip)}>
                        <Pencil size={16} />
                      </IconButton>
                      <IconButton
                        label="Удалить рейс"
                        onClick={() => deleteTrip(trip.id)}
                        className="text-expense hover:bg-expense/10 hover:text-expense"
                      >
                        <Trash2 size={16} />
                      </IconButton>
                    </div>
                  </div>
                </div>

                {trip.kind === 'route' && routeIds.length === 0 && (
                  <div className="mt-3 border-t border-line pt-3">
                    <Field label="Назначить маршрут">
                      <Select value="" onChange={(e) => assignRoute(trip, e.target.value)}>
                        <option value="">Выберите маршрут</option>
                        {routes.map((route) => (
                          <option key={route.id} value={route.id}>{getRouteName(route)}</option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                )}

                {trip.kind === 'route' && (
                  <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
                    <span className="text-xs font-medium text-muted">Количество поездок</span>
                    <div className="flex items-center gap-2">
                      <IconButton
                        label="Уменьшить количество поездок"
                        onClick={() => changeRideCount(trip, -1)}
                        disabled={rideCount <= 1}
                      >
                        <Minus size={16} />
                      </IconButton>
                      <span className="tabular min-w-8 text-center text-sm font-semibold text-ink">
                        {rideCount}
                      </span>
                      <IconButton
                        label="Добавить поездку"
                        onClick={() => changeRideCount(trip, 1)}
                      >
                        <Plus size={16} />
                      </IconButton>
                    </div>
                  </div>
                )}

                {trip.kind === 'route' && trip.passengers.length > 0 && (
                  <div className="mt-3 grid gap-1 border-t border-line pt-2.5 sm:grid-cols-2 sm:gap-x-6">
                    {trip.passengers.map((passenger) => (
                      <div key={passenger.id} className="flex items-center justify-between gap-3 py-0.5 text-xs sm:text-sm">
                        <span className="truncate text-muted">{passenger.name}</span>
                        <span className="tabular shrink-0 font-medium text-ink">{formatMoney(passenger.price)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ============ Shift Card ============
function ShiftCard({
  date,
  shift,
  trips,
  routes,
  settings,
  onSave,
  onDelete
}: {
  date: string;
  shift?: Shift;
  trips: Trip[];
  routes: Route[];
  settings: Settings;
  onSave: (shift: Shift) => void;
  onDelete: (date: string) => void;
}) {
  const [odometerStart, setOdometerStart] = useState('');
  const [odometerEnd, setOdometerEnd] = useState('');
  const [notes, setNotes] = useState('');
  const toast = useToast();

  useEffect(() => {
    setOdometerStart(shift ? String(shift.odometerStart) : '');
    setOdometerEnd(shift ? String(shift.odometerEnd) : '');
    setNotes(shift ? shift.notes : '');
  }, [shift, date]);

  const start = parseFloat(odometerStart) || 0;
  const end = parseFloat(odometerEnd) || 0;
  const hasReadings = odometerStart !== '' && odometerEnd !== '';
  const actualMileage = hasReadings ? Math.max(0, end - start) : 0;
  const plannedMileage = getShiftPlannedMileage(date, trips, routes);
  const plannedFuel = getShiftPlannedFuel(date, trips, routes, settings);
  const fuelConsumption = shift?.fuelConsumptionSnapshot || settings.fuelConsumption;
  const fuelPrice = shift?.fuelPriceSnapshot || settings.fuelPrice;
  const actualFuel = calculateFuel(actualMileage, fuelConsumption);
  const actualFuelCost = actualFuel * fuelPrice;
  const plannedFuelCost = plannedFuel * fuelPrice;
  const deviation = actualMileage - plannedMileage;
  const nonWorkMileage = Math.max(0, deviation);
  const fuelDeviation = actualFuel - plannedFuel;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();

    if (end < start) {
      toast('Одометр в конце смены не может быть меньше, чем в начале', 'warning');
      return;
    }

    onSave({
      id: shift?.id || `shift-${date}`,
      date,
      odometerStart: start,
      odometerEnd: end,
      fuelConsumptionSnapshot: fuelConsumption,
      fuelPriceSnapshot: fuelPrice,
      notes
    });
  };

  return (
    <Card className="mb-4 p-4 sm:mb-5 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-ink sm:text-base">
            Смена на {formatDate(date)}
          </h3>
          <p className="mt-0.5 text-xs text-muted sm:text-sm">
            {shift
              ? 'Смена закрыта. Можно исправить показания одометра.'
              : 'Введите одометр в начале и конце смены.'}
          </p>
        </div>
        <Badge tone={shift ? 'income' : 'warning'}>{shift ? 'Закрыта' : 'Не закрыта'}</Badge>
      </div>

      <form onSubmit={handleSubmit}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Одометр в начале смены (км)">
            <Input
              type="number"
              value={odometerStart}
              onChange={(e) => setOdometerStart(e.target.value)}
              min="0"
              inputMode="numeric"
              placeholder="Например: 120000"
              required
            />
          </Field>
          <Field label="Одометр в конце смены (км)">
            <Input
              type="number"
              value={odometerEnd}
              onChange={(e) => setOdometerEnd(e.target.value)}
              min="0"
              inputMode="numeric"
              placeholder="Например: 120180"
              required
            />
          </Field>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard icon={Gauge} label="План" value={`${plannedMileage} км`} tone="info" compact />
          <StatCard icon={Gauge} label="Факт" value={hasReadings ? `${actualMileage} км` : '—'} tone="warning" compact />
          <StatCard
            icon={Gauge}
            label="Отклонение"
            value={hasReadings ? `${deviation} км` : '—'}
            tone={deviation < 0 ? 'expense' : 'accent'}
            compact
          />
          <StatCard
            icon={Gauge}
            label="Не по работе"
            value={hasReadings ? `${nonWorkMileage} км` : '—'}
            tone={nonWorkMileage > 0 ? 'expense' : 'accent'}
            compact
          />
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard icon={Fuel} label="Топливо план" value={`${plannedFuel.toFixed(1)} л`} tone="info" compact />
          <StatCard
            icon={Fuel}
            label="Топливо факт"
            value={hasReadings ? `${actualFuel.toFixed(1)} л` : '—'}
            tone="warning"
            compact
          />
          <StatCard
            icon={Fuel}
            label="Разница"
            value={hasReadings ? `${fuelDeviation.toFixed(1)} л` : '—'}
            tone={fuelDeviation >= 0 ? 'expense' : 'income'}
            compact
          />
          <StatCard
            icon={Banknote}
            label="Стоимость факт"
            value={hasReadings ? formatMoney(actualFuelCost) : '—'}
            tone="expense"
            compact
          />
        </div>

        <p className="mt-3 text-xs leading-relaxed text-muted">
          Плановое топливо — {plannedFuel.toFixed(1)} л на {formatMoney(plannedFuelCost)}.
          Фактическое топливо считается по одометру и норме расхода {fuelConsumption} л/100 км.
        </p>

        <div className="mt-4">
          <Field label="Заметки">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Необязательно" />
          </Field>
        </div>

        <div className="stack-actions mt-4">
          {shift && (
            <Button variant="danger" onClick={() => onDelete(date)}>
              <Trash2 size={16} />
              Удалить смену
            </Button>
          )}
          <Button type="submit">{shift ? 'Сохранить смену' : 'Закрыть смену'}</Button>
        </div>
      </form>
    </Card>
  );
}

// ============ Trip Form ============
function TripForm({
  routes,
  passengers,
  trip,
  defaultDate,
  settings,
  onSave,
  onClose
}: {
  routes: Route[];
  passengers: Passenger[];
  trip?: Trip;
  defaultDate?: string;
  settings: Settings;
  onSave: (trip: Trip) => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<TripKind>(trip?.kind || 'route');
  const [date, setDate] = useState(trip?.date || defaultDate || getToday());
  const [routeIds, setRouteIds] = useState<string[]>(trip ? getTripRouteIds(trip) : []);
  const [rideCount, setRideCount] = useState(trip ? String(getTripRideCount(trip)) : '1');
  const [revenueAdjustment, setRevenueAdjustment] = useState(String(trip?.revenueAdjustment || 0));
  const [notes, setNotes] = useState(trip?.notes || '');
  const [selectedPassengers, setSelectedPassengers] = useState<TripPassenger[]>(trip?.passengers || []);
  const [taxiMileage, setTaxiMileage] = useState(String(trip?.kind === 'taxi' ? trip?.mileage || '' : ''));
  const [taxiPrice, setTaxiPrice] = useState(String(trip?.kind === 'taxi' ? trip?.price || '' : ''));
  const [clientName, setClientName] = useState(trip?.clientName || '');
  const [clientPhone, setClientPhone] = useState(trip?.clientPhone || '');
  const [clientAddress, setClientAddress] = useState(trip?.clientAddress || '');
  const toast = useToast();

  const rides = Math.max(1, parseInt(rideCount, 10) || 1);
  const selectedRoutes = routes.filter((route) => routeIds.includes(route.id));
  const mileagePerRide = selectedRoutes.reduce(
    (sum, route) => sum + getRoutePlannedMileage(route),
    0
  );
  const plannedMileage = kind === 'taxi'
    ? parseFloat(taxiMileage) || 0
    : mileagePerRide * rides;
  const plannedFuel = calculateFuel(plannedMileage, settings.fuelConsumption);
  const plannedFuelCost = plannedFuel * settings.fuelPrice;

  const routePassengers = passengers.filter((passenger) => routeIds.includes(passenger.routeId));

  const toggleRoute = (routeId: string) => {
    setRouteIds((prev) =>
      prev.includes(routeId) ? prev.filter((id) => id !== routeId) : [...prev, routeId]
    );
  };

  const togglePassenger = (passenger: Passenger) => {
    const exists = selectedPassengers.find((item) => item.id === passenger.id);

    if (exists) {
      setSelectedPassengers(selectedPassengers.filter((item) => item.id !== passenger.id));
    } else {
      setSelectedPassengers([
        ...selectedPassengers,
        { id: passenger.id, name: passenger.name, price: passenger.defaultPrice }
      ]);
    }
  };

  const updatePrice = (id: string, price: number) => {
    setSelectedPassengers(selectedPassengers.map((item) => (item.id === id ? { ...item, price } : item)));
  };

  const fillClient = (passengerId: string) => {
    const passenger = passengers.find((item) => item.id === passengerId);
    if (!passenger) return;

    setClientName(passenger.name);
    setClientPhone(passenger.phone);
    setClientAddress(passenger.address);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();

    if (kind === 'route' && routeIds.length === 0) {
      toast('Выберите хотя бы один маршрут', 'warning');
      return;
    }

    if (kind === 'taxi' && !plannedMileage) {
      toast('Укажите пробег такси', 'warning');
      return;
    }

    const mileage = kind === 'taxi' ? plannedMileage : mileagePerRide * rides;
    const fuelUsed = calculateFuel(mileage, settings.fuelConsumption);

    onSave({
      id: trip?.id || generateId(),
      kind,
      date,
      routeId: routeIds[0] || '',
      routeIds,
      rideCount: kind === 'taxi' ? 1 : rides,
      mileage,
      fuelUsed,
      fuelCost: fuelUsed * settings.fuelPrice,
      passengers: kind === 'route' ? selectedPassengers : [],
      revenueAdjustment: parseFloat(revenueAdjustment) || 0,
      clientName: kind === 'taxi' ? clientName : undefined,
      clientPhone: kind === 'taxi' ? clientPhone : undefined,
      clientAddress: kind === 'taxi' ? clientAddress : undefined,
      price: kind === 'taxi' ? parseFloat(taxiPrice) || 0 : undefined,
      notes,
      createdAt: trip?.createdAt || new Date().toISOString()
    });
    onClose();
  };

  return (
    <form onSubmit={handleSubmit}>
      <h2 className="mb-5 pr-10 text-xl font-bold text-ink">
        {trip ? 'Редактировать рейс' : 'Новый рейс'}
      </h2>

      <div className="mb-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setKind('route')}
          className={`min-h-11 rounded-xl border px-3 text-sm font-medium transition ${
            kind === 'route'
              ? 'border-accent bg-accent/10 text-accent'
              : 'border-line bg-surface text-muted'
          }`}
        >
          По маршруту
        </button>
        <button
          type="button"
          onClick={() => setKind('taxi')}
          className={`min-h-11 rounded-xl border px-3 text-sm font-medium transition ${
            kind === 'taxi'
              ? 'border-accent bg-accent/10 text-accent'
              : 'border-line bg-surface text-muted'
          }`}
        >
          Такси
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Дата">
          <Input type="date" value={date} onChange={e => setDate(e.target.value)} required />
        </Field>
        {kind === 'route' && (
          <Field label="Количество поездок">
            <Input
              type="number"
              value={rideCount}
              onChange={e => setRideCount(e.target.value)}
              min="1"
              inputMode="numeric"
            />
          </Field>
        )}
      </div>

      {kind === 'route' ? (
        <>
          <div className="mt-4">
            <span className="mb-1.5 block text-sm font-medium text-muted">Маршруты</span>
            {routes.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line px-3 py-3 text-sm text-muted">
                Сначала добавьте маршрут
              </p>
            ) : (
              <div className="space-y-1 rounded-xl border border-line p-2">
                {routes.map((route) => (
                  <label
                    key={route.id}
                    className="flex min-h-11 cursor-pointer items-center space-x-3 rounded-lg px-1.5 py-1"
                  >
                    <input
                      type="checkbox"
                      checked={routeIds.includes(route.id)}
                      onChange={() => toggleRoute(route.id)}
                      className="h-5 w-5 shrink-0 accent-[#4C6280]"
                    />
                    <span className="min-w-0 flex-1 truncate text-sm text-ink">{getRouteName(route)}</span>
                    <span className="tabular shrink-0 text-xs text-muted">
                      {getRoutePlannedMileage(route)} км
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <div className="mt-4 rounded-xl bg-bg p-3 text-xs text-muted sm:text-sm">
            <div className="flex items-center justify-between">
              <span>Плановый пробег</span>
              <span className="tabular font-semibold text-ink">{plannedMileage} км</span>
            </div>
            <div className="mt-1 flex items-center justify-between">
              <span>Плановое топливо</span>
              <span className="tabular font-semibold text-ink">
                {plannedFuel.toFixed(1)} л · {formatMoney(plannedFuelCost)}
              </span>
            </div>
          </div>

          <div className="mt-4">
            <span className="mb-1.5 block text-sm font-medium text-muted">Пассажиры</span>
            {routeIds.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line px-3 py-3 text-sm text-muted">
                Выберите маршрут
              </p>
            ) : routePassengers.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line px-3 py-3 text-sm text-muted">
                Нет пассажиров для выбранных маршрутов
              </p>
            ) : (
              <div className="space-y-1 rounded-xl border border-line p-2">
                {routePassengers.map(p => {
                  const selected = selectedPassengers.find(sp => sp.id === p.id);
                  return (
                    <div key={p.id} className="flex min-h-11 items-center space-x-3 rounded-lg px-1.5 py-1">
                      <input
                        type="checkbox"
                        checked={!!selected}
                        onChange={() => togglePassenger(p)}
                        className="h-5 w-5 shrink-0 accent-[#4C6280]"
                        aria-label={`Выбрать ${p.name}`}
                      />
                      <span className="min-w-0 flex-1 truncate text-sm text-ink">{p.name}</span>
                      <div className="flex shrink-0 items-center space-x-1">
                        <Input
                          type="number"
                          value={selected?.price ?? p.defaultPrice}
                          onChange={e => updatePrice(p.id, parseFloat(e.target.value) || 0)}
                          disabled={!selected}
                          className="w-24 min-h-9 px-2 py-1 text-right"
                          min="0"
                          aria-label={`Цена для ${p.name}`}
                        />
                        <span className="text-sm text-muted">₽</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="mt-4">
            <Field label="Клиент из сохранённых">
              <Select value="" onChange={(e) => fillClient(e.target.value)}>
                <option value="">Выберите пассажира</option>
                {passengers.map((passenger) => (
                  <option key={passenger.id} value={passenger.id}>{passenger.name}</option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Клиент">
              <Input value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="Фамилия Имя Отчество" />
            </Field>
            <Field label="Телефон">
              <Input
                type="tel"
                value={clientPhone}
                onChange={(e) => setClientPhone(e.target.value)}
                placeholder="+7 000 000-00-00"
              />
            </Field>
          </div>

          <div className="mt-4">
            <Field label="Адрес">
              <Input value={clientAddress} onChange={(e) => setClientAddress(e.target.value)} placeholder="Город, улица, дом" />
            </Field>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Пробег (км)">
              <Input
                type="number"
                value={taxiMileage}
                onChange={(e) => setTaxiMileage(e.target.value)}
                min="0"
                inputMode="decimal"
                placeholder="Например: 25"
              />
            </Field>
            <Field label="Стоимость (₽)">
              <Input
                type="number"
                value={taxiPrice}
                onChange={(e) => setTaxiPrice(e.target.value)}
                min="0"
                inputMode="decimal"
                placeholder="Например: 800"
              />
            </Field>
          </div>

          <div className="mt-4 rounded-xl bg-bg p-3 text-xs text-muted sm:text-sm">
            <div className="flex items-center justify-between">
              <span>Плановое топливо</span>
              <span className="tabular font-semibold text-ink">
                {plannedFuel.toFixed(1)} л · {formatMoney(plannedFuelCost)}
              </span>
            </div>
          </div>
        </>
      )}

      <div className="mt-4">
        <Field label="Корректировка выручки (₽)">
          <Input
            type="number"
            value={revenueAdjustment}
            onChange={(e) => setRevenueAdjustment(e.target.value)}
            inputMode="decimal"
            placeholder="0"
          />
        </Field>
        <p className="mt-1 text-xs text-muted">
          Прибавится к расчётной выручке. Кнопки «− / +» её не сбрасывают.
        </p>
      </div>

      <div className="mt-4">
        <Field label="Заметки">
          <Textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} placeholder="Необязательно" />
        </Field>
      </div>

      <div className="stack-actions mt-6">
        <Button variant="secondary" onClick={onClose}>Отмена</Button>
        <Button type="submit">{trip ? 'Сохранить' : 'Добавить рейс'}</Button>
      </div>
    </form>
  );
}

// ============ Routes Page ============
function RoutesPage({
  routes,
  setRoutes,
  openModal
}: {
  routes: Route[];
  setRoutes: React.Dispatch<React.SetStateAction<Route[]>>;
  openModal: OpenModal;
}) {
  const toast = useToast();
  const confirm = useConfirm();

  const showRouteForm = (route?: Route) => {
    openModal(close => (
      <RouteForm
        route={route}
        onClose={close}
        onSave={saved => {
          if (route) {
            setRoutes(prev => prev.map(x => (x.id === route.id ? saved : x)));
            toast('Маршрут обновлён', 'success');
          } else {
            setRoutes(prev => [...prev, saved]);
            toast('Маршрут добавлен', 'success');
          }
        }}
      />
    ));
  };

  const deleteRoute = async (id: string) => {
    const ok = await confirm({
      title: 'Удалить маршрут?',
      message: 'Маршрут будет удалён. Пассажиры и рейсы, связанные с ним, останутся в базе.',
      confirmLabel: 'Удалить',
      danger: true
    });
    if (!ok) return;
    setRoutes(prev => prev.filter(r => r.id !== id));
    toast('Маршрут удалён', 'success');
  };

  return (
    <div>
      <PageHeader
        title="Маршруты"
        subtitle="Остановки и расстояние по каждому направлению"
        actions={
          <Button onClick={() => showRouteForm()}>
            <Plus size={17} />
            Добавить маршрут
          </Button>
        }
      />

      {routes.length === 0 ? (
        <EmptyState
          icon={RouteIcon}
          title="Нет маршрутов"
          description="Добавьте первый маршрут, чтобы создавать рейсы и пассажиров."
          action={
            <Button onClick={() => showRouteForm()}>
              <Plus size={17} />
              Добавить маршрут
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {routes.map(route => (
            <Card key={route.id} className="p-4 sm:p-5">
              <div className="flex items-start justify-between space-x-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-ink sm:text-base">
                    {getRouteName(route)}
                  </h3>
                  <div className="meta-row meta-row--sm mt-1.5 text-xs text-muted sm:text-sm">
                    <Gauge size={14} />
                    <span>План {getRoutePlannedMileage(route)} км</span>
                    <span className="text-line">•</span>
                    <span>{route.stops.length} остановок</span>
                  </div>
                </div>
                <div className="flex shrink-0 space-x-1">
                  <IconButton label="Изменить маршрут" onClick={() => showRouteForm(route)}>
                    <Pencil size={16} />
                  </IconButton>
                  <IconButton
                    label="Удалить маршрут"
                    onClick={() => deleteRoute(route.id)}
                    className="text-expense hover:bg-expense/10 hover:text-expense"
                  >
                    <Trash2 size={16} />
                  </IconButton>
                </div>
              </div>

              <ol className="mt-4 space-y-2 border-l border-line pl-4">
                {route.stops.map((stop, index) => (
                  <li key={`${stop}-${index}`} className="relative flex items-center space-x-2 text-sm text-ink">
                    <span className="absolute -left-[21px] h-2.5 w-2.5 rounded-full bg-accent ring-4 ring-surface" />
                    <MapPin size={14} className="shrink-0 text-muted" />
                    <span className="truncate">{stop}</span>
                  </li>
                ))}
              </ol>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

// ============ Route Form ============
function RouteForm({ route, onSave, onClose }: { route?: Route; onSave: (r: Route) => void; onClose: () => void }) {
  const [name, setName] = useState(route?.name || '');
  const [stops, setStops] = useState(route?.stops.join(', ') || '');
  const [distance, setDistance] = useState(route?.distance?.toString() || '');
  const [segments, setSegments] = useState((route?.segmentDistances || []).join(', '));
  const toast = useToast();

  const stopsArray = stops.split(',').map(s => s.trim()).filter(Boolean);
  const segmentsArray = segments.split(',').map(s => parseFloat(s.trim()) || 0);
  const plannedDistance = getRoutePlannedMileage({
    id: route?.id || '',
    name,
    stops: stopsArray,
    segmentDistances: segmentsArray,
    distance: parseFloat(distance) || 0
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const stopsArr = stops.split(',').map(s => s.trim()).filter(s => s);
    if (stopsArr.length < 2) {
      toast('Минимум 2 остановки', 'warning');
      return;
    }
    onSave({
      id: route?.id || generateId(),
      name,
      stops: stopsArr,
      segmentDistances: stopsArr.slice(1).map((_, index) => segmentsArray[index] || 0),
      distance: parseFloat(distance) || 0
    });
    onClose();
  };

  return (
    <form onSubmit={handleSubmit}>
      <h2 className="mb-5 pr-10 text-xl font-bold text-ink">
        {route ? 'Редактировать маршрут' : 'Новый маршрут'}
      </h2>

      <div className="space-y-4">
        <Field label="Название">
          <Input
            type="text"
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="Название маршрута"
          />
        </Field>
        <Field label="Остановки (через запятую)">
          <Input
            type="text"
            value={stops}
            onChange={e => setStops(e.target.value)}
            placeholder="Остановка 1, Остановка 2, Остановка 3"
            required
          />
        </Field>
        <Field label="Расстояния между остановками (км, через запятую)">
          <Input
            type="text"
            value={segments}
            onChange={e => setSegments(e.target.value)}
            placeholder="Например: 20, 30"
            inputMode="decimal"
          />
        </Field>
        <Field label="Плановый пробег маршрута (км)">
          <Input
            type="number"
            value={distance}
            onChange={e => setDistance(e.target.value)}
            min="0"
            inputMode="decimal"
            placeholder="Например: 50"
          />
        </Field>
        <p className="rounded-xl bg-bg px-3 py-2.5 text-xs text-muted sm:text-sm">
          Плановый пробег: <span className="tabular font-semibold text-ink">{plannedDistance} км</span>.
          Если заполнены все расстояния между остановками, они важнее общего пробега.
        </p>
      </div>

      <div className="stack-actions mt-6">
        <Button variant="secondary" onClick={onClose}>Отмена</Button>
        <Button type="submit">{route ? 'Сохранить' : 'Добавить'}</Button>
      </div>
    </form>
  );
}

// ============ Passengers Page ============
function PassengersPage({
  passengers,
  setPassengers,
  routes,
  openModal
}: {
  passengers: Passenger[];
  setPassengers: React.Dispatch<React.SetStateAction<Passenger[]>>;
  routes: Route[];
  openModal: OpenModal;
}) {
  const toast = useToast();
  const confirm = useConfirm();

  const showPassengerForm = (passenger?: Passenger) => {
    if (routes.length === 0) {
      toast('Сначала добавьте маршрут!', 'warning');
      return;
    }
    openModal(close => (
      <PassengerForm
        passenger={passenger}
        routes={routes}
        onClose={close}
        onSave={saved => {
          if (passenger) {
            setPassengers(prev => prev.map(x => (x.id === passenger.id ? saved : x)));
            toast('Пассажир обновлён', 'success');
          } else {
            setPassengers(prev => [...prev, saved]);
            toast('Пассажир добавлен', 'success');
          }
        }}
      />
    ));
  };

  const deletePassenger = async (id: string) => {
    const ok = await confirm({
      title: 'Удалить пассажира?',
      message: 'Пассажир будет удалён из списка. Записи в уже сохранённых рейсах не изменятся.',
      confirmLabel: 'Удалить',
      danger: true
    });
    if (!ok) return;
    setPassengers(prev => prev.filter(p => p.id !== id));
    toast('Пассажир удалён', 'success');
  };

  const grouped: Record<string, Passenger[]> = {};
  passengers.forEach(p => {
    if (!grouped[p.routeId]) grouped[p.routeId] = [];
    grouped[p.routeId].push(p);
  });

  return (
    <div>
      <PageHeader
        title="Пассажиры"
        subtitle="Постоянные пассажиры и стоимость проезда"
        actions={
          <Button onClick={() => showPassengerForm()}>
            <Plus size={17} />
            Добавить пассажира
          </Button>
        }
      />

      {passengers.length === 0 ? (
        <EmptyState
          icon={Users}
          title="Нет пассажиров"
          description="Добавьте пассажиров, чтобы выбирать их при создании рейса."
          action={
            <Button onClick={() => showPassengerForm()}>
              <Plus size={17} />
              Добавить пассажира
            </Button>
          }
        />
      ) : (
        <div className="space-y-6">
          {Object.entries(grouped).map(([routeId, paxList]) => {
            const route = routes.find(r => r.id === routeId);
            return (
              <section key={routeId}>
                <div className="mb-2.5 flex items-center space-x-2 px-1">
                  <MapPin size={15} className="shrink-0 text-muted" />
                  <h3 className="min-w-0 truncate text-sm font-semibold text-ink">
                    {route ? getRouteName(route) : 'Маршрут удалён'}
                  </h3>
                  <Badge tone="neutral">{paxList.length}</Badge>
                </div>
                <Card className="divide-y divide-line">
                  {paxList.map(p => (
                    <div key={p.id} className="flex items-center gap-3 p-3.5 sm:p-4">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent/10 text-sm font-bold text-accent">
                        {getInitials(p.name)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-ink">{p.name}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted sm:text-sm">
                          {p.phone && (
                            <a href={getPhoneHref(p.phone)} className="inline-flex items-center gap-1 text-accent">
                              <Phone size={13} />
                              {p.phone}
                            </a>
                          )}
                          {p.address && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin size={13} />
                              {p.address}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1">
                            <Banknote size={13} />
                            {formatMoney(p.defaultPrice)}
                          </span>
                        </div>
                      </div>
                      <div className="flex shrink-0 space-x-1">
                        <IconButton label="Изменить пассажира" onClick={() => showPassengerForm(p)}>
                          <Pencil size={16} />
                        </IconButton>
                        <IconButton
                          label="Удалить пассажира"
                          onClick={() => deletePassenger(p.id)}
                          className="text-expense hover:bg-expense/10 hover:text-expense"
                        >
                          <Trash2 size={16} />
                        </IconButton>
                      </div>
                    </div>
                  ))}
                </Card>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ============ Passenger Form ============
function PassengerForm({
  passenger,
  routes,
  onSave,
  onClose
}: {
  passenger?: Passenger;
  routes: Route[];
  onSave: (p: Passenger) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(passenger?.name || '');
  const [routeId, setRouteId] = useState(passenger?.routeId || '');
  const [defaultPrice, setDefaultPrice] = useState(passenger?.defaultPrice?.toString() || '');
  const [phone, setPhone] = useState(passenger?.phone || '');
  const [address, setAddress] = useState(passenger?.address || '');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      id: passenger?.id || generateId(),
      name,
      routeId,
      defaultPrice: parseFloat(defaultPrice) || 0,
      phone,
      address
    });
    onClose();
  };

  return (
    <form onSubmit={handleSubmit}>
      <h2 className="mb-5 pr-10 text-xl font-bold text-ink">
        {passenger ? 'Редактировать пассажира' : 'Новый пассажир'}
      </h2>

      <div className="space-y-4">
        <Field label="ФИО">
          <Input
            type="text"
            value={name}
            onChange={e => setName(e.target.value)}
            required
            placeholder="Фамилия Имя Отчество"
          />
        </Field>
        <Field label="Маршрут">
          <Select value={routeId} onChange={e => setRouteId(e.target.value)} required>
            <option value="">Выберите маршрут</option>
            {routes.map(r => (
              <option key={r.id} value={r.id}>{getRouteName(r)}</option>
            ))}
          </Select>
        </Field>
        <Field label="Адрес">
          <Input
            type="text"
            value={address}
            onChange={e => setAddress(e.target.value)}
            placeholder="Город, улица, дом"
          />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Цена по умолчанию (₽)">
            <Input
              type="number"
              value={defaultPrice}
              onChange={e => setDefaultPrice(e.target.value)}
              min="0"
              step="50"
              inputMode="decimal"
              required
            />
          </Field>
          <Field label="Телефон">
            <Input
              type="tel"
              value={phone}
              onChange={e => setPhone(e.target.value)}
              placeholder="+7 000 000-00-00"
            />
          </Field>
        </div>
      </div>

      <div className="stack-actions mt-6">
        <Button variant="secondary" onClick={onClose}>Отмена</Button>
        <Button type="submit">{passenger ? 'Сохранить' : 'Добавить'}</Button>
      </div>
    </form>
  );
}

// ============ Expenses Page ============
function ExpensesPage({
  expenses,
  setExpenses,
  openModal
}: {
  expenses: Expense[];
  setExpenses: React.Dispatch<React.SetStateAction<Expense[]>>;
  openModal: OpenModal;
}) {
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const toast = useToast();
  const confirm = useConfirm();

  const filtered = useMemo(() => {
    let result = [...expenses];
    if (dateFrom) result = result.filter(e => e.date >= dateFrom);
    if (dateTo) result = result.filter(e => e.date <= dateTo);
    if (categoryFilter) result = result.filter(e => e.category === categoryFilter);
    return result.sort((a, b) => b.date.localeCompare(a.date));
  }, [expenses, dateFrom, dateTo, categoryFilter]);

  const total = filtered.reduce((s, e) => s + e.amount, 0);

  const showExpenseForm = (expense?: Expense) => {
    openModal(close => (
      <ExpenseForm
        expense={expense}
        onClose={close}
        onSave={saved => {
          if (expense) {
            setExpenses(prev => prev.map(x => (x.id === expense.id ? saved : x)));
            toast('Затрата обновлена', 'success');
          } else {
            setExpenses(prev => [...prev, saved]);
            toast('Затрата добавлена', 'success');
          }
        }}
      />
    ));
  };

  const deleteExpense = async (id: string) => {
    const ok = await confirm({
      title: 'Удалить эту затрату?',
      message: 'Запись о расходе будет удалена безвозвратно.',
      confirmLabel: 'Удалить',
      danger: true
    });
    if (!ok) return;
    setExpenses(prev => prev.filter(e => e.id !== id));
    toast('Затрата удалена', 'success');
  };

  return (
    <div>
      <PageHeader
        title="Затраты"
        subtitle="Расходы на топливо, обслуживание и другие нужды"
        actions={
          <Button onClick={() => showExpenseForm()}>
            <Plus size={17} />
            Добавить затрату
          </Button>
        }
      />

      <Card className="mb-4 p-3.5 sm:mb-5 sm:p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:items-end">
          <Field label="С" className="lg:w-44">
            <Input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
          </Field>
          <Field label="По" className="lg:w-44">
            <Input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} />
          </Field>
          <Field label="Категория" className="lg:w-56">
            <Select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}>
              <option value="">Все</option>
              {Object.entries(categoryMeta).map(([key, meta]) => (
                <option key={key} value={key}>{meta.label}</option>
              ))}
            </Select>
          </Field>
        </div>
      </Card>

      {filtered.length > 0 && (
        <Card className="mb-4 flex items-center justify-between gap-3 p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-expense/10 text-expense">
              <Wallet size={19} />
            </div>
            <div>
              <div className="text-xs font-medium text-muted">Итого за период</div>
              <div className="tabular text-lg font-bold text-expense sm:text-xl">{formatMoney(total)}</div>
            </div>
          </div>
          <Badge tone="neutral">{filtered.length} записей</Badge>
        </Card>
      )}

      {filtered.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="Нет затрат"
          description="Измените фильтры или добавьте первую запись о расходе."
          action={
            <Button onClick={() => showExpenseForm()}>
              <Plus size={17} />
              Добавить затрату
            </Button>
          }
        />
      ) : (
        <Card className="divide-y divide-line">
          {filtered.map(expense => {
            const meta = categoryMeta[expense.category] || categoryMeta.other;
            const Icon = meta.icon;
            return (
              <div key={expense.id} className="flex items-center gap-3 p-3.5 sm:p-4">
                <div className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', meta.bg, meta.fg)}>
                  <Icon size={19} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-ink">{meta.label}</div>
                  <div className="mt-0.5 truncate text-xs text-muted sm:text-sm">
                    {formatDate(expense.date)}
                    {expense.description ? ` • ${expense.description}` : ''}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="tabular text-sm font-bold text-expense sm:text-base">
                    {formatMoney(expense.amount)}
                  </div>
                  <div className="mt-1 flex justify-end gap-1">
                    <IconButton label="Изменить затрату" onClick={() => showExpenseForm(expense)}>
                      <Pencil size={16} />
                    </IconButton>
                    <IconButton
                      label="Удалить затрату"
                      onClick={() => deleteExpense(expense.id)}
                      className="text-expense hover:bg-expense/10 hover:text-expense"
                    >
                      <Trash2 size={16} />
                    </IconButton>
                  </div>
                </div>
              </div>
            );
          })}
        </Card>
      )}
    </div>
  );
}

// ============ Expense Form ============
function ExpenseForm({
  expense,
  onSave,
  onClose
}: {
  expense?: Expense;
  onSave: (e: Expense) => void;
  onClose: () => void;
}) {
  const [date, setDate] = useState(expense?.date || getToday());
  const [category, setCategory] = useState(expense?.category || 'fuel');
  const [amount, setAmount] = useState(expense?.amount?.toString() || '');
  const [description, setDescription] = useState(expense?.description || '');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      id: expense?.id || generateId(),
      date,
      category,
      amount: parseFloat(amount) || 0,
      description
    });
    onClose();
  };

  return (
    <form onSubmit={handleSubmit}>
      <h2 className="mb-5 pr-10 text-xl font-bold text-ink">
        {expense ? 'Редактировать затрату' : 'Новая затрата'}
      </h2>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Дата">
          <Input type="date" value={date} onChange={e => setDate(e.target.value)} required />
        </Field>
        <Field label="Категория">
          <Select value={category} onChange={e => setCategory(e.target.value)}>
            {Object.entries(categoryMeta).map(([key, meta]) => (
              <option key={key} value={key}>{meta.label}</option>
            ))}
          </Select>
        </Field>
      </div>

      <div className="mt-4 space-y-4">
        <Field label="Сумма (₽)">
          <Input
            type="number"
            value={amount}
            onChange={e => setAmount(e.target.value)}
            min="0"
            inputMode="decimal"
            required
            placeholder="1000"
          />
        </Field>
        <Field label="Описание">
          <Textarea
            value={description}
            onChange={e => setDescription(e.target.value)}
            rows={2}
            placeholder="Подробности..."
          />
        </Field>
      </div>

      <div className="stack-actions mt-6">
        <Button variant="secondary" onClick={onClose}>Отмена</Button>
        <Button type="submit">{expense ? 'Сохранить' : 'Добавить'}</Button>
      </div>
    </form>
  );
}

// ============ Reports Page ============
function ReportsPage({
  trips,
  expenses,
  routes,
  passengers,
  shifts,
  settings
}: {
  trips: Trip[];
  expenses: Expense[];
  routes: Route[];
  passengers: Passenger[];
  shifts: Shift[];
  settings: Settings;
}) {
  const [period, setPeriod] = useState('month');
  const [customFrom, setCustomFrom] = useState(getStartOfMonth());
  const [customTo, setCustomTo] = useState(getToday());
  const toast = useToast();

  const { dateFrom, dateTo } = useMemo(() => {
    switch (period) {
      case 'week': return { dateFrom: getStartOfWeek(), dateTo: getToday() };
      case 'month': return { dateFrom: getStartOfMonth(), dateTo: getToday() };
      case 'year': return { dateFrom: getStartOfYear(), dateTo: getToday() };
      case 'custom': return { dateFrom: customFrom, dateTo: customTo };
      default: return { dateFrom: getStartOfMonth(), dateTo: getToday() };
    }
  }, [period, customFrom, customTo]);

  const periodTrips = trips.filter(t => t.date >= dateFrom && t.date <= dateTo);
  const periodExpenses = expenses.filter(e => e.date >= dateFrom && e.date <= dateTo);
  const periodShifts = shifts.filter(s => s.date >= dateFrom && s.date <= dateTo);

  const totalRevenue = periodTrips.reduce((s, t) => s + getTripRevenue(t), 0);
  const totalExpensesSum = periodExpenses.reduce((s, e) => s + e.amount, 0);
  const totalProfit = totalRevenue - totalExpensesSum;
  const totalPassengers = periodTrips.reduce((s, t) => s + getTripPassengerCount(t), 0);

  const plannedMileage = periodTrips.reduce((s, t) => s + getTripPlannedMileage(t, routes), 0);
  const actualMileage = periodShifts.reduce((s, shift) => s + getShiftActualMileage(shift), 0);
  const hasActualMileage = periodShifts.length > 0;
  const mileageForCalc = hasActualMileage ? actualMileage : plannedMileage;
  const mileageDeviation = actualMileage - plannedMileage;
  const nonWorkMileage = Math.max(0, mileageDeviation);

  const plannedFuel = periodTrips.reduce((s, t) => s + getTripPlannedFuel(t, routes, settings), 0);
  const actualFuel = periodShifts.reduce((s, shift) => s + getShiftActualFuel(shift, settings), 0);
  const fuelForCalc = hasActualMileage ? actualFuel : plannedFuel;
  const plannedFuelCost = periodTrips.reduce((s, t) => s + getTripFuelCost(t, routes, settings), 0);
  const actualFuelCost = periodShifts.reduce((s, shift) => s + getShiftActualFuelCost(shift, settings), 0);

  const costPerKm = mileageForCalc > 0 ? totalExpensesSum / mileageForCalc : 0;
  const revenuePerKm = mileageForCalc > 0 ? totalRevenue / mileageForCalc : 0;
  const profitPerKm = mileageForCalc > 0 ? totalProfit / mileageForCalc : 0;
  const avgPassengersPerTrip = periodTrips.length > 0 ? totalPassengers / periodTrips.length : 0;

  const periodDays = Math.max(
    1,
    Math.round((parseDate(dateTo).getTime() - parseDate(dateFrom).getTime()) / 86400000) + 1
  );
  const periodMonths = Math.max(1, periodDays / 30.44);
  const avgMonthlyProfit = totalProfit / periodMonths;
  const paybackMonths = settings.vehicleCost > 0 && avgMonthlyProfit > 0
    ? settings.vehicleCost / avgMonthlyProfit
    : null;
  const roi = settings.vehicleCost > 0 ? (totalProfit / settings.vehicleCost) * 100 : null;
  const breakEvenRevenue = settings.monthlyFixedCosts > 0 && settings.taxRate < 100
    ? settings.monthlyFixedCosts / (1 - settings.taxRate / 100)
    : null;

  // Daily data
  const dates = getDatesBetween(dateFrom, dateTo);
  const dailyData = dates.map(date => {
    const dayTrips = periodTrips.filter(t => t.date === date);
    const dayExp = periodExpenses.filter(e => e.date === date);
    const dayShift = periodShifts.find(s => s.date === date);
    const revenue = dayTrips.reduce((s, t) => s + getTripRevenue(t), 0);
    const exp = dayExp.reduce((s, e) => s + e.amount, 0);
    const dayPlanMileage = dayTrips.reduce((s, t) => s + getTripPlannedMileage(t, routes), 0);

    return {
      date: parseDate(date).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }),
      dateRaw: date,
      trips: dayTrips.length,
      passengers: dayTrips.reduce((s, t) => s + getTripPassengerCount(t), 0),
      revenue,
      expenses: exp,
      profit: revenue - exp,
      mileage: dayPlanMileage,
      actualMileage: dayShift ? getShiftActualMileage(dayShift) : 0,
      fuel: dayTrips.reduce((s, t) => s + getTripPlannedFuel(t, routes, settings), 0),
      actualFuel: dayShift ? getShiftActualFuel(dayShift, settings) : 0
    };
  }).filter(d => d.trips > 0 || d.expenses > 0);

  // Expense structure
  const expenseStructure: Record<string, number> = {};
  periodExpenses.forEach(e => {
    expenseStructure[e.category] = (expenseStructure[e.category] || 0) + e.amount;
  });
  const pieData = Object.entries(expenseStructure).map(([key, value]) => ({
    name: categoryNames[key] || key,
    value
  }));
  const COLORS = ['#B7791F', '#3E6B9E', '#C2413A', '#4C6280', '#1F8A5B', '#667085'];

  // Route analysis
  const routeStats = routes
    .map(route => {
      const routeTrips = periodTrips.filter(t => getTripRouteIds(t).includes(route.id));
      const revenue = routeTrips.reduce((s, t) => s + getTripRevenue(t), 0);
      const routePlannedMileage = routeTrips.reduce((s, t) => s + getTripPlannedMileage(t, routes), 0);
      const passengers = routeTrips.reduce((s, t) => s + getTripPassengerCount(t), 0);

      return {
        id: route.id,
        name: getRouteName(route),
        trips: routeTrips.length,
        passengers,
        revenue,
        plannedMileage: routePlannedMileage,
        revenuePerKm: routePlannedMileage > 0 ? revenue / routePlannedMileage : 0
      };
    })
    .filter(item => item.trips > 0)
    .sort((a, b) => b.revenue - a.revenue);

  const formatMonths = (value: number) => {
    const months = Math.round(value * 10) / 10;
    return `${months.toLocaleString('ru-RU')} мес.`;
  };

  // Export
  const exportToExcel = async () => {
    const tripsData = periodTrips.map(t => {
      const dayShift = periodShifts.find(s => s.date === t.date);
      const planned = getTripPlannedMileage(t, routes);

      return {
        'Дата': formatDate(t.date),
        'Тип': t.kind === 'taxi' ? 'Такси' : 'Маршрут',
        'Маршрут': getTripRouteLabel(t, routes),
        'Поездок': t.kind === 'taxi' ? 1 : getTripRideCount(t),
        'Пассажиров': getTripPassengerCount(t),
        'Выручка (₽)': getTripRevenue(t),
        'Пробег план (км)': planned,
        'Топливо план (л)': getTripPlannedFuel(t, routes, settings),
        'Стоимость топлива план (₽)': getTripFuelCost(t, routes, settings),
        'Пробег смены факт (км)': dayShift ? getShiftActualMileage(dayShift) : '—',
        'Отклонение (км)': dayShift ? getShiftActualMileage(dayShift) - getShiftPlannedMileage(dayShift.date, trips, routes) : '—',
        'Заметки': t.notes || ''
      };
    });

    const shiftsData = periodShifts.map(shift => ({
      'Дата': formatDate(shift.date),
      'Одометр начало (км)': shift.odometerStart,
      'Одометр конец (км)': shift.odometerEnd,
      'Пробег факт (км)': getShiftActualMileage(shift),
      'Пробег план (км)': getShiftPlannedMileage(shift.date, trips, routes),
      'Отклонение (км)': getShiftDeviation(shift, trips, routes),
      'Не по работе (км)': getShiftNonWorkMileage(shift, trips, routes),
      'Топливо факт (л)': getShiftActualFuel(shift, settings),
      'Топливо план (л)': getShiftPlannedFuel(shift.date, trips, routes, settings),
      'Стоимость факт (₽)': getShiftActualFuelCost(shift, settings),
      'Стоимость план (₽)': getShiftPlannedFuelCost(shift, trips, routes, settings),
      'Заметки': shift.notes || ''
    }));

    const expensesData = periodExpenses.map(e => ({
      'Дата': formatDate(e.date),
      'Категория': categoryNames[e.category] || e.category,
      'Сумма (₽)': e.amount,
      'Описание': e.description || ''
    }));

    const routesData = routes.map(route => ({
      'Маршрут': getRouteName(route),
      'Остановки': route.stops.join(' → '),
      'Расстояния между остановками (км)': (route.segmentDistances || []).join(', '),
      'Плановый пробег (км)': getRoutePlannedMileage(route)
    }));

    const passengersData = passengers.map(p => {
      const route = routes.find(item => item.id === p.routeId);
      return {
        'ФИО': p.name,
        'Телефон': p.phone,
        'Адрес': p.address,
        'Маршрут': route ? getRouteName(route) : '—',
        'Цена по умолчанию (₽)': p.defaultPrice
      };
    });

    const analyticsData = routeStats.map(item => ({
      'Маршрут': item.name,
      'Рейсов': item.trips,
      'Пассажиров': item.passengers,
      'Выручка (₽)': item.revenue,
      'Пробег план (км)': item.plannedMileage,
      'Выручка на км (₽)': Math.round(item.revenuePerKm * 100) / 100
    }));

    const summaryData = [
      { 'Показатель': 'Период', 'Значение': `${formatDate(dateFrom)} - ${formatDate(dateTo)}` },
      { 'Показатель': 'Выручка', 'Значение': Math.round(totalRevenue) },
      { 'Показатель': 'Затраты', 'Значение': Math.round(totalExpensesSum) },
      { 'Показатель': 'Чистая прибыль', 'Значение': Math.round(totalProfit) },
      { 'Показатель': 'Всего рейсов', 'Значение': periodTrips.length },
      { 'Показатель': 'Всего пассажиров', 'Значение': totalPassengers },
      { 'Показатель': 'Плановый пробег (км)', 'Значение': Math.round(plannedMileage) },
      { 'Показатель': 'Фактический пробег (км)', 'Значение': hasActualMileage ? Math.round(actualMileage) : '—' },
      { 'Показатель': 'Отклонение пробега (км)', 'Значение': hasActualMileage ? Math.round(mileageDeviation) : '—' },
      { 'Показатель': 'Нерабочий пробег (км)', 'Значение': hasActualMileage ? Math.round(nonWorkMileage) : '—' },
      { 'Показатель': 'Топливо план (л)', 'Значение': Math.round(plannedFuel * 10) / 10 },
      { 'Показатель': 'Топливо факт (л)', 'Значение': hasActualMileage ? Math.round(actualFuel * 10) / 10 : '—' },
      { 'Показатель': 'Стоимость топлива план (₽)', 'Значение': Math.round(plannedFuelCost) },
      { 'Показатель': 'Стоимость топлива факт (₽)', 'Значение': hasActualMileage ? Math.round(actualFuelCost) : '—' },
      { 'Показатель': 'Себестоимость километра (₽)', 'Значение': Math.round(costPerKm * 100) / 100 },
      { 'Показатель': 'Выручка на километр (₽)', 'Значение': Math.round(revenuePerKm * 100) / 100 },
      { 'Показатель': 'Прибыль на километр (₽)', 'Значение': Math.round(profitPerKm * 100) / 100 },
      { 'Показатель': 'Средняя загрузка (пасс./рейс)', 'Значение': Math.round(avgPassengersPerTrip * 10) / 10 },
      { 'Показатель': 'Закрытых смен', 'Значение': periodShifts.length },
      { 'Показатель': 'Стоимость автомобиля (₽)', 'Значение': settings.vehicleCost },
      { 'Показатель': 'Срок службы (лет)', 'Значение': settings.usefulLifeYears },
      { 'Показатель': 'Постоянные расходы в месяц (₽)', 'Значение': settings.monthlyFixedCosts },
      { 'Показатель': 'Налог (%)', 'Значение': settings.taxRate },
      { 'Показатель': 'Окупаемость (мес.)', 'Значение': paybackMonths !== null ? Math.round(paybackMonths * 10) / 10 : '—' },
      { 'Показатель': 'ROI (%)', 'Значение': roi !== null ? Math.round(roi * 10) / 10 : '—' },
      { 'Показатель': 'Точка безубыточности (₽/мес.)', 'Значение': breakEvenRevenue !== null ? Math.round(breakEvenRevenue) : '—' }
    ];

    const parametersData = [
      { 'Параметр': 'Марка и модель', 'Значение': settings.carModel || '—' },
      { 'Параметр': 'Гос. номер', 'Значение': settings.carPlate || '—' },
      { 'Параметр': 'Расход топлива (л/100 км)', 'Значение': settings.fuelConsumption },
      { 'Параметр': 'Цена топлива (₽/л)', 'Значение': settings.fuelPrice },
      { 'Параметр': 'Стоимость автомобиля (₽)', 'Значение': settings.vehicleCost },
      { 'Параметр': 'Дата покупки', 'Значение': settings.vehiclePurchaseDate || '—' },
      { 'Параметр': 'Срок службы (лет)', 'Значение': settings.usefulLifeYears },
      { 'Параметр': 'Постоянные расходы в месяц (₽)', 'Значение': settings.monthlyFixedCosts },
      { 'Параметр': 'Налог (%)', 'Значение': settings.taxRate }
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryData), 'Сводка');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(parametersData), 'Параметры');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(tripsData), 'Рейсы');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(passengersData), 'Пассажиры');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(routesData), 'Маршруты');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(expensesData), 'Затраты');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(shiftsData), 'Смены');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(analyticsData), 'Аналитика по маршрутам');

    try {
      await exportWorkbook(wb, `Перевозки_${dateFrom}_${dateTo}.xlsx`);
      toast(isNative() ? 'Файл готов — выберите, куда сохранить' : 'Файл Excel скачан', 'success');
    } catch (error) {
      console.error('Excel export failed:', error);
      toast('Не удалось экспортировать Excel', 'error');
    }
  };

  return (
    <div>
      <PageHeader
        title="Отчёты"
        subtitle="Показатели за выбранный период"
        actions={
          <>
            <Select value={period} onChange={e => setPeriod(e.target.value)} className="w-44">
              <option value="week">За неделю</option>
              <option value="month">За месяц</option>
              <option value="year">За год</option>
              <option value="custom">Произвольный период</option>
            </Select>
            <Button onClick={exportToExcel}>
              <Download size={17} />
              Экспорт в Excel
            </Button>
          </>
        }
      />

      {period === 'custom' && (
        <Card className="mb-4 p-3.5 sm:mb-5 sm:p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:max-w-xl">
            <Field label="С">
              <Input type="date" value={customFrom} onChange={e => setCustomFrom(e.target.value)} />
            </Field>
            <Field label="По">
              <Input type="date" value={customTo} onChange={e => setCustomTo(e.target.value)} />
            </Field>
          </div>
        </Card>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 sm:mb-5 sm:gap-4 xl:grid-cols-4">
        <StatCard icon={Banknote} label="Выручка" value={formatMoney(totalRevenue)} tone="income" compact />
        <StatCard icon={TrendingDown} label="Затраты" value={formatMoney(totalExpensesSum)} tone="expense" compact />
        <StatCard
          icon={TrendingUp}
          label="Чистая прибыль"
          value={formatMoney(totalProfit)}
          tone={totalProfit >= 0 ? 'accent' : 'expense'}
          compact
        />
        <StatCard icon={Car} label="Рейсов" value={String(periodTrips.length)} tone="info" compact />
        <StatCard icon={Users} label="Пассажиров" value={String(totalPassengers)} tone="info" compact />
        <StatCard
          icon={Gauge}
          label="Пробег план"
          value={`${Math.round(plannedMileage).toLocaleString('ru-RU')} км`}
          tone="warning"
          compact
        />
        <StatCard
          icon={Gauge}
          label="Пробег факт"
          value={hasActualMileage ? `${Math.round(actualMileage).toLocaleString('ru-RU')} км` : '—'}
          tone={hasActualMileage ? 'accent' : 'info'}
          compact
        />
        <StatCard
          icon={Gauge}
          label="Не по работе"
          value={hasActualMileage ? `${Math.round(nonWorkMileage).toLocaleString('ru-RU')} км` : '—'}
          tone="expense"
          compact
        />
        <StatCard icon={Fuel} label="Топливо план" value={`${plannedFuel.toFixed(1)} л`} tone="warning" compact />
        <StatCard
          icon={Fuel}
          label="Топливо факт"
          value={hasActualMileage ? `${actualFuel.toFixed(1)} л` : '—'}
          tone={hasActualMileage ? 'accent' : 'info'}
          compact
        />
        <StatCard
          icon={Banknote}
          label="Стоимость топлива"
          value={formatMoney(hasActualMileage ? actualFuelCost : plannedFuelCost)}
          tone="expense"
          compact
        />
        <StatCard
          icon={Banknote}
          label="Ср. выручка/рейс"
          value={periodTrips.length > 0 ? formatMoney(totalRevenue / periodTrips.length) : '0 ₽'}
          tone="income"
          compact
        />
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:mb-5 sm:gap-4 xl:grid-cols-4">
        <StatCard icon={Gauge} label="Себестоимость км" value={formatMoney(costPerKm)} tone="expense" compact />
        <StatCard icon={Banknote} label="Выручка на км" value={formatMoney(revenuePerKm)} tone="income" compact />
        <StatCard
          icon={TrendingUp}
          label="Прибыль на км"
          value={formatMoney(profitPerKm)}
          tone={profitPerKm >= 0 ? 'accent' : 'expense'}
          compact
        />
        <StatCard
          icon={Users}
          label="Ср. загрузка"
          value={`${avgPassengersPerTrip.toFixed(1)} пасс.`}
          tone="info"
          compact
        />
      </div>

      <Card className="mb-4 p-4 sm:mb-5 sm:p-6">
        <h3 className="mb-4 text-sm font-semibold text-ink">Окупаемость и точка безубыточности</h3>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <StatCard
            icon={Wallet}
            label="Окупаемость"
            value={paybackMonths !== null ? formatMonths(paybackMonths) : '—'}
            tone="info"
            compact
          />
          <StatCard
            icon={TrendingUp}
            label="ROI за период"
            value={roi !== null ? `${roi.toFixed(1)}%` : '—'}
            tone={roi !== null && roi >= 0 ? 'income' : 'expense'}
            compact
          />
          <StatCard
            icon={Banknote}
            label="Точка безубыточности"
            value={breakEvenRevenue !== null ? `${formatMoney(breakEvenRevenue)}/мес.` : '—'}
            tone="warning"
            compact
          />
          <StatCard
            icon={Gauge}
            label="Закрытых смен"
            value={String(periodShifts.length)}
            tone="accent"
            compact
          />
        </div>
        <p className="mt-3 text-xs leading-relaxed text-muted">
          {paybackMonths !== null
            ? 'Окупаемость считается по фактической прибыли за период.'
            : 'Для расчёта окупаемости укажите стоимость автомобиля в настройках и получите положительную прибыль.'}
          {' '}Топливо для расчётов: {hasActualMileage ? 'факт по сменам' : 'план по рейсам'}.
        </p>
      </Card>

      {routeStats.length > 0 && (
        <Card className="mb-4 overflow-hidden sm:mb-5">
          <div className="flex items-center justify-between border-b border-line px-4 py-4 sm:px-6">
            <h3 className="text-base font-semibold text-ink">Аналитика по маршрутам</h3>
            <Badge tone="neutral">{routeStats.length}</Badge>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <thead>
                <tr className="bg-bg text-left text-xs font-semibold uppercase tracking-wide text-muted">
                  <th className="px-4 py-3 font-semibold sm:px-6">Маршрут</th>
                  <th className="px-3 py-3 font-semibold">Рейсов</th>
                  <th className="px-3 py-3 font-semibold">Пассажиров</th>
                  <th className="px-3 py-3 font-semibold">Выручка</th>
                  <th className="px-4 py-3 font-semibold sm:px-6">Выручка на км</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {routeStats.map(item => (
                  <tr key={item.id} className="hover:bg-bg/60">
                    <td className="max-w-[220px] truncate px-4 py-2.5 font-medium text-ink sm:px-6">{item.name}</td>
                    <td className="tabular px-3 py-2.5">{item.trips}</td>
                    <td className="tabular px-3 py-2.5">{item.passengers}</td>
                    <td className="tabular px-3 py-2.5">{formatMoney(item.revenue)}</td>
                    <td className="tabular px-4 py-2.5 sm:px-6">{formatMoney(item.revenuePerKm)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-5">
        <Card className="p-4 sm:p-6">
          <h3 className="mb-4 text-sm font-semibold text-ink">Доходы vs Расходы</h3>
          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailyData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E3E8EF" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: '#667085', fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: '#667085', fontSize: 10 }} axisLine={false} tickLine={false} width={48} />
                <Tooltip
                  formatter={(v: number) => formatMoney(v)}
                  contentStyle={{ borderRadius: 12, border: '1px solid #E3E8EF', fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="revenue" fill="#1F8A5B" radius={[4, 4, 0, 0]} name="Выручка" />
                <Bar dataKey="expenses" fill="#C2413A" radius={[4, 4, 0, 0]} name="Затраты" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-4 sm:p-6">
          <h3 className="mb-4 text-sm font-semibold text-ink">Структура затрат</h3>
          {pieData.length > 0 ? (
            <div className="h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={50}
                    outerRadius={88}
                    dataKey="value"
                    label={({ name, percent }) => `${name} ${((percent || 0) * 100).toFixed(0)}%`}
                  >
                    {pieData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Pie>
                  <Tooltip
                    formatter={(v: number) => formatMoney(v)}
                    contentStyle={{ borderRadius: 12, border: '1px solid #E3E8EF', fontSize: 12 }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-[250px] items-center justify-center text-sm text-muted">Нет данных</div>
          )}
        </Card>
      </div>

      <Card className="mt-4 p-4 sm:mt-5 sm:p-6">
        <h3 className="mb-4 text-sm font-semibold text-ink">Динамика прибыли</h3>
        <div className="h-[250px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={dailyData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E3E8EF" vertical={false} />
              <XAxis dataKey="date" tick={{ fill: '#667085', fontSize: 10 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: '#667085', fontSize: 10 }} axisLine={false} tickLine={false} width={48} />
              <Tooltip
                formatter={(v: number) => formatMoney(v)}
                contentStyle={{ borderRadius: 12, border: '1px solid #E3E8EF', fontSize: 12 }}
              />
              <Line type="monotone" dataKey="profit" stroke="#3E6B9E" strokeWidth={2.5} dot={{ r: 3 }} name="Прибыль" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card className="mt-4 overflow-hidden sm:mt-5">
        <div className="flex items-center justify-between border-b border-line px-4 py-4 sm:px-6">
          <h3 className="text-base font-semibold text-ink">Детализация по дням</h3>
          <Badge tone="neutral">{dailyData.length}</Badge>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="bg-bg text-left text-xs font-semibold uppercase tracking-wide text-muted">
                <th className="px-4 py-3 font-semibold sm:px-6">Дата</th>
                <th className="px-3 py-3 font-semibold">Рейсов</th>
                <th className="px-3 py-3 font-semibold">Пассажиров</th>
                <th className="px-3 py-3 font-semibold">Выручка</th>
                <th className="px-3 py-3 font-semibold">Затраты</th>
                <th className="px-3 py-3 font-semibold">Прибыль</th>
                <th className="px-3 py-3 font-semibold">Пробег план</th>
                <th className="px-3 py-3 font-semibold">Пробег факт</th>
                <th className="px-4 py-3 font-semibold sm:px-6">Топливо план / факт</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {dailyData.map((d, i) => (
                <tr key={i} className="hover:bg-bg/60">
                  <td className="whitespace-nowrap px-4 py-2.5 sm:px-6">{formatDate(d.dateRaw)}</td>
                  <td className="tabular px-3 py-2.5">{d.trips}</td>
                  <td className="tabular px-3 py-2.5">{d.passengers}</td>
                  <td className="tabular px-3 py-2.5">{formatMoney(d.revenue)}</td>
                  <td className="tabular px-3 py-2.5">{formatMoney(d.expenses)}</td>
                  <td className={cx('tabular px-3 py-2.5 font-semibold', d.profit >= 0 ? 'text-income' : 'text-expense')}>
                    {formatMoney(d.profit)}
                  </td>
                  <td className="tabular px-3 py-2.5">{Math.round(d.mileage)} км</td>
                  <td className="tabular px-3 py-2.5">{d.actualMileage > 0 ? `${Math.round(d.actualMileage)} км` : '—'}</td>
                  <td className="tabular px-4 py-2.5 sm:px-6">
                    {d.fuel.toFixed(1)} / {d.actualFuel > 0 ? d.actualFuel.toFixed(1) : '—'} л
                  </td>
                </tr>
              ))}
              {dailyData.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-6 py-10 text-center text-muted">
                    Нет данных за выбранный период
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t border-line bg-bg font-bold">
                <td className="px-4 py-3 sm:px-6">ИТОГО</td>
                <td className="tabular px-3 py-3">{periodTrips.length}</td>
                <td className="tabular px-3 py-3">{totalPassengers}</td>
                <td className="tabular px-3 py-3">{formatMoney(totalRevenue)}</td>
                <td className="tabular px-3 py-3">{formatMoney(totalExpensesSum)}</td>
                <td className={cx('tabular px-3 py-3', totalProfit >= 0 ? 'text-income' : 'text-expense')}>
                  {formatMoney(totalProfit)}
                </td>
                <td className="tabular px-3 py-3">{Math.round(plannedMileage).toLocaleString('ru-RU')} км</td>
                <td className="tabular px-3 py-3">{hasActualMileage ? `${Math.round(actualMileage).toLocaleString('ru-RU')} км` : '—'}</td>
                <td className="tabular px-4 py-3 sm:px-6">
                  {plannedFuel.toFixed(1)} / {hasActualMileage ? actualFuel.toFixed(1) : '—'} л
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
    </div>
  );
}

// ============ Settings Page ============
function SettingsPage({
  settings,
  setSettings,
  routes,
  passengers,
  trips,
  expenses,
  shifts,
  setRoutes,
  setPassengers,
  setTrips,
  setExpenses,
  setShifts
}: {
  settings: Settings;
  setSettings: React.Dispatch<React.SetStateAction<Settings>>;
  routes: Route[];
  passengers: Passenger[];
  trips: Trip[];
  expenses: Expense[];
  shifts: Shift[];
  setRoutes: React.Dispatch<React.SetStateAction<Route[]>>;
  setPassengers: React.Dispatch<React.SetStateAction<Passenger[]>>;
  setTrips: React.Dispatch<React.SetStateAction<Trip[]>>;
  setExpenses: React.Dispatch<React.SetStateAction<Expense[]>>;
  setShifts: React.Dispatch<React.SetStateAction<Shift[]>>;
}) {
  const [form, setForm] = useState(settings);
  const toast = useToast();
  const confirm = useConfirm();

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const save = () => {
    setSettings(form);
    toast('Настройки сохранены', 'success');
  };

  const exportData = async () => {
    const data = {
      schemaVersion: SCHEMA_VERSION,
      exportDate: new Date().toISOString(),
      routes,
      passengers,
      trips,
      expenses,
      shifts,
      settings
    };
    try {
      await exportJsonFile(data, `backup_${getToday()}.json`);
      toast(isNative() ? 'Файл готов — выберите, куда сохранить' : 'Резервная копия скачана', 'success');
    } catch (error) {
      console.error('JSON export failed:', error);
      toast('Не удалось экспортировать данные', 'error');
    }
  };

  const importData = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const text = await file.text();

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      toast('Файл не является корректным JSON', 'error');
      return;
    }

    if (!isBackupLike(parsed)) {
      toast('В файле нет данных приложения', 'error');
      return;
    }

    const ok = await confirm({
      title: 'Заменить данные?',
      message: 'Текущие маршруты, пассажиры, рейсы, смены, затраты и настройки будут заменены данными из файла.',
      confirmLabel: 'Импортировать',
      danger: true
    });
    if (!ok) return;

    try {
      const data = migrateImportedData(parsed);
      setRoutes(data.routes);
      setPassengers(data.passengers);
      setTrips(data.trips);
      setExpenses(data.expenses);
      setShifts(data.shifts);
      setSettings(data.settings);
      toast('Данные импортированы', 'success');
    } catch (error) {
      console.error('JSON import failed:', error);
      toast('Ошибка импорта данных', 'error');
    }
  };

  const clearData = async () => {
    const ok = await confirm({
      title: 'Очистить все данные?',
      message: 'Все маршруты, пассажиры, рейсы, затраты и настройки будут удалены безвозвратно. Демо-данные больше не появятся.',
      confirmLabel: 'Удалить всё',
      danger: true
    });
    if (!ok) return;
    localStorage.clear();
    localStorage.setItem('demoSeeded', 'true');
    window.location.reload();
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader title="Настройки" subtitle="Автомобиль, данные и оформление" />

      <Card className="p-4 sm:p-6">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <Car size={20} />
          </div>
          <div>
            <h2 className="text-base font-semibold text-ink">Автомобиль</h2>
            <p className="text-xs text-muted sm:text-sm">Данные используются в подсказках и расчётах</p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Марка и модель">
            <Input
              type="text"
              value={form.carModel}
              onChange={e => setForm({ ...form, carModel: e.target.value })}
              placeholder="Марка и модель автомобиля"
            />
          </Field>
          <Field label="Гос. номер">
            <Input
              type="text"
              value={form.carPlate}
              onChange={e => setForm({ ...form, carPlate: e.target.value })}
              placeholder="А000АА 000"
            />
          </Field>
          <Field label="Средний расход (л/100км)">
            <Input
              type="number"
              value={form.fuelConsumption}
              onChange={e => setForm({ ...form, fuelConsumption: parseFloat(e.target.value) || 0 })}
              step="0.1"
              inputMode="decimal"
            />
          </Field>
          <Field label="Цена топлива (₽/л)">
            <Input
              type="number"
              value={form.fuelPrice}
              onChange={e => setForm({ ...form, fuelPrice: parseFloat(e.target.value) || 0 })}
              step="0.01"
              inputMode="decimal"
            />
          </Field>
        </div>

        <div className="mt-5 border-t border-line pt-5">
          <h3 className="mb-1 text-sm font-semibold text-ink">Экономика и окупаемость</h3>
          <p className="mb-4 text-xs text-muted sm:text-sm">
            Параметры для расчёта окупаемости, ROI и точки безубыточности
          </p>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Стоимость автомобиля (₽)">
              <Input
                type="number"
                value={form.vehicleCost}
                onChange={e => setForm({ ...form, vehicleCost: parseFloat(e.target.value) || 0 })}
                min="0"
                inputMode="decimal"
                placeholder="0"
              />
            </Field>
            <Field label="Дата покупки">
              <Input
                type="date"
                value={form.vehiclePurchaseDate}
                onChange={e => setForm({ ...form, vehiclePurchaseDate: e.target.value })}
              />
            </Field>
            <Field label="Срок службы (лет)">
              <Input
                type="number"
                value={form.usefulLifeYears}
                onChange={e => setForm({ ...form, usefulLifeYears: parseFloat(e.target.value) || 0 })}
                min="0"
                step="0.5"
                inputMode="decimal"
              />
            </Field>
            <Field label="Постоянные расходы в месяц (₽)">
              <Input
                type="number"
                value={form.monthlyFixedCosts}
                onChange={e => setForm({ ...form, monthlyFixedCosts: parseFloat(e.target.value) || 0 })}
                min="0"
                inputMode="decimal"
                placeholder="0"
              />
            </Field>
            <Field label="Налог (%)">
              <Input
                type="number"
                value={form.taxRate}
                onChange={e => setForm({ ...form, taxRate: parseFloat(e.target.value) || 0 })}
                min="0"
                max="100"
                step="0.1"
                inputMode="decimal"
                placeholder="0"
              />
            </Field>
          </div>
        </div>

        <div className="mt-5">
          <Button onClick={save}>Сохранить настройки</Button>
        </div>
      </Card>

      <Card className="p-4 sm:p-6">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-info/10 text-info">
            <Database size={20} />
          </div>
          <div>
            <h2 className="text-base font-semibold text-ink">Данные</h2>
            <p className="text-xs text-muted sm:text-sm">Резервная копия и восстановление из JSON</p>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button variant="secondary" onClick={exportData}>
            <Download size={17} />
            Экспорт данных (JSON)
          </Button>
          <label className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-bg [&>svg]:mr-2">
            <Upload size={17} />
            Импорт данных (JSON)
            <input type="file" accept=".json" onChange={importData} className="hidden" />
          </label>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-muted">
          Импорт заменяет текущие маршруты, пассажиров, рейсы, смены, затраты и настройки данными из файла.
          Старые резервные копии автоматически обновляются до текущей версии.
        </p>
      </Card>

      <Card className="p-4 sm:p-6">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <Palette size={20} />
          </div>
          <div>
            <h2 className="text-base font-semibold text-ink">Оформление</h2>
            <p className="text-xs text-muted sm:text-sm">Светлая тема с графитово-синим акцентом</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm text-ink">
            <span className="h-5 w-5 rounded-full border border-line bg-bg" />
            Светлая тема
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm text-ink">
            <span className="h-5 w-5 rounded-full bg-accent" />
            Акцент #4C6280
          </div>
        </div>
      </Card>

      <Card className="border-expense/30 bg-expense/[0.04] p-4 sm:p-6">
        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-expense/10 text-expense">
            <AlertTriangle size={20} />
          </div>
          <div>
            <h2 className="text-base font-semibold text-ink">Опасная зона</h2>
            <p className="text-xs text-muted sm:text-sm">Необратимое удаление всех данных</p>
          </div>
        </div>
        <Button variant="danger" onClick={clearData}>
          <Trash2 size={17} />
          Очистить все данные
        </Button>
        <p className="mt-3 text-xs leading-relaxed text-muted">
          Перед очисткой рекомендуем экспортировать резервную копию. Действие нельзя отменить.
        </p>
      </Card>
    </div>
  );
}
