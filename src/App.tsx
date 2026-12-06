import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  BarChart, Bar, LineChart, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from 'recharts';
import * as XLSX from 'xlsx';

// ============ Types ============
interface Route {
  id: string;
  name: string;
  stops: string[];
  distance: number;
}

interface Passenger {
  id: string;
  name: string;
  routeId: string;
  defaultPrice: number;
  phone: string;
}

interface TripPassenger {
  id: string;
  name: string;
  price: number;
}

interface Trip {
  id: string;
  date: string;
  routeId: string;
  mileage: number;
  fuelUsed: number;
  passengers: TripPassenger[];
  notes: string;
  createdAt: string;
}

interface Expense {
  id: string;
  date: string;
  category: string;
  amount: number;
  description: string;
}

interface Settings {
  carModel: string;
  carPlate: string;
  fuelConsumption: number;
  fuelPrice: number;
}

type Page = 'dashboard' | 'trips' | 'routes' | 'passengers' | 'expenses' | 'reports' | 'settings';

// ============ Utility Functions ============
const generateId = () => Date.now().toString(36) + Math.random().toString(36).substr(2, 9);

const formatMoney = (amount: number) =>
  new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0 }).format(amount);

const formatDate = (dateStr: string) =>
  new Date(dateStr + 'T00:00:00').toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });

const getToday = () => new Date().toISOString().split('T')[0];

const getDaysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().split('T')[0];
};

const getStartOfWeek = () => {
  const d = new Date();
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  return d.toISOString().split('T')[0];
};

const getStartOfMonth = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().split('T')[0];
};

const getStartOfYear = () => {
  const d = new Date();
  return new Date(d.getFullYear(), 0, 1).toISOString().split('T')[0];
};

const getDatesBetween = (start: string, end: string): string[] => {
  const dates: string[] = [];
  const current = new Date(start + 'T00:00:00');
  const endDate = new Date(end + 'T00:00:00');
  while (current <= endDate) {
    dates.push(current.toISOString().split('T')[0]);
    current.setDate(current.getDate() + 1);
  }
  return dates;
};

const calculateTripRevenue = (trip: Trip): number =>
  trip.passengers ? trip.passengers.reduce((sum, p) => sum + (p.price || 0), 0) : 0;

const categoryNames: Record<string, string> = {
  fuel: '⛽ Топливо',
  maintenance: '🔧 Обслуживание',
  repair: '🛠️ Ремонт',
  insurance: '📋 Страховка',
  tax: '💼 Налоги',
  other: '📎 Прочее'
};

// ============ Store Hook ============
function useStore<T>(key: string, defaultValue: T): [T, (value: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const stored = localStorage.getItem(key);
      return stored ? JSON.parse(stored) : defaultValue;
    } catch {
      return defaultValue;
    }
  });

  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(value));
  }, [key, value]);

  return [value, setValue];
}

// ============ Main App ============
export default function App() {
  const [page, setPage] = useState<Page>('dashboard');
  const [routes, setRoutes] = useStore<Route[]>('routes', []);
  const [passengers, setPassengers] = useStore<Passenger[]>('passengers', []);
  const [trips, setTrips] = useStore<Trip[]>('trips', []);
  const [expenses, setExpenses] = useStore<Expense[]>('expenses', []);
  const [settings, setSettings] = useStore<Settings>('settings', {
    carModel: '', carPlate: '', fuelConsumption: 12, fuelPrice: 52.5
  });

  // Modal state
  const [modalContent, setModalContent] = useState<React.ReactNode>(null);
  const [showModal, setShowModal] = useState(false);

  // Load demo data on first run
  useEffect(() => {
    if (routes.length === 0 && trips.length === 0) {
      loadDemoData();
    }
  }, []);

  const loadDemoData = () => {
    const demoRoutes: Route[] = [
      { id: 'r1', name: 'Красный Октябрь - Маринино - Мелехово', stops: ['Красный Октябрь', 'Маринино', 'Мелехово'], distance: 85 },
      { id: 'r2', name: 'Ковров - Глебово - Ковров', stops: ['Ковров', 'Глебово', 'Ковров'], distance: 60 },
      { id: 'r3', name: 'Владимир - Суздаль - Владимир', stops: ['Владимир', 'Суздаль', 'Владимир'], distance: 70 }
    ];
    setRoutes(demoRoutes);

    const demoPassengers: Passenger[] = [
      { id: 'p1', name: 'Иванов А.В.', routeId: 'r1', defaultPrice: 650, phone: '+7 900 111-11-11' },
      { id: 'p2', name: 'Петрова М.С.', routeId: 'r1', defaultPrice: 300, phone: '+7 900 222-22-22' },
      { id: 'p3', name: 'Сидоров К.Н.', routeId: 'r1', defaultPrice: 650, phone: '+7 900 333-33-33' },
      { id: 'p4', name: 'Козлова Е.А.', routeId: 'r2', defaultPrice: 650, phone: '+7 900 444-44-44' },
      { id: 'p5', name: 'Морозов Д.И.', routeId: 'r2', defaultPrice: 650, phone: '+7 900 555-55-55' },
      { id: 'p6', name: 'Волкова О.П.', routeId: 'r3', defaultPrice: 500, phone: '+7 900 666-66-66' }
    ];
    setPassengers(demoPassengers);

    const demoTrips: Trip[] = [];
    for (let i = 0; i < 7; i++) {
      const date = getDaysAgo(i);
      demoTrips.push({
        id: generateId(), date, routeId: 'r1', mileage: 85, fuelUsed: 10.2,
        passengers: [
          { id: 'p1', name: 'Иванов А.В.', price: 650 },
          { id: 'p2', name: 'Петрова М.С.', price: 300 },
          { id: 'p3', name: 'Сидоров К.Н.', price: 650 }
        ], notes: '', createdAt: new Date().toISOString()
      });
      if (i % 2 === 0) {
        demoTrips.push({
          id: generateId(), date, routeId: 'r2', mileage: 60, fuelUsed: 7.2,
          passengers: [
            { id: 'p4', name: 'Козлова Е.А.', price: 650 },
            { id: 'p5', name: 'Морозов Д.И.', price: 650 }
          ], notes: '', createdAt: new Date().toISOString()
        });
      }
    }
    setTrips(demoTrips);

    const demoExpenses: Expense[] = [
      { id: generateId(), date: getDaysAgo(0), category: 'fuel', amount: 3000, description: 'Заправка ДТ' },
      { id: generateId(), date: getDaysAgo(2), category: 'fuel', amount: 2800, description: 'Заправка ДТ' },
      { id: generateId(), date: getDaysAgo(4), category: 'maintenance', amount: 5000, description: 'Замена масла' },
      { id: generateId(), date: getDaysAgo(5), category: 'fuel', amount: 3100, description: 'Заправка ДТ' },
    ];
    setExpenses(demoExpenses);
  };

  const openModal = (content: React.ReactNode) => {
    setModalContent(content);
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setModalContent(null);
  };

  const navItems: { page: Page; label: string; icon: string }[] = [
    { page: 'dashboard', label: 'Главная', icon: '📊' },
    { page: 'trips', label: 'Рейсы', icon: '🚐' },
    { page: 'routes', label: 'Маршруты', icon: '🗺️' },
    { page: 'passengers', label: 'Пассажиры', icon: '👥' },
    { page: 'expenses', label: 'Затраты', icon: '💰' },
    { page: 'reports', label: 'Отчёты', icon: '📈' },
    { page: 'settings', label: 'Настройки', icon: '⚙️' },
  ];

  return (
    <div className="flex min-h-screen bg-slate-100">
      {/* Sidebar */}
      <nav className="w-64 bg-slate-800 text-slate-200 fixed h-screen overflow-y-auto flex flex-col">
        <div className="p-6 border-b border-slate-700">
          <h2 className="text-xl font-bold">🚌 Перевозки</h2>
        </div>
        <ul className="py-3 flex-1">
          {navItems.map(item => (
            <li key={item.page}>
              <button
                onClick={() => setPage(item.page)}
                className={`w-full text-left px-6 py-3 text-sm transition-all border-l-3 ${
                  page === item.page
                    ? 'bg-blue-600/20 border-l-blue-500 text-white font-semibold'
                    : 'border-l-transparent hover:bg-slate-700/50 hover:border-l-blue-400'
                }`}
              >
                {item.icon} {item.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      {/* Main Content */}
      <main className="ml-64 flex-1 p-8">
        {page === 'dashboard' && <DashboardPage trips={trips} expenses={expenses} routes={routes} />}
        {page === 'trips' && <TripsPage trips={trips} setTrips={setTrips} routes={routes} passengers={passengers} openModal={openModal} />}
        {page === 'routes' && <RoutesPage routes={routes} setRoutes={setRoutes} openModal={openModal} />}
        {page === 'passengers' && <PassengersPage passengers={passengers} setPassengers={setPassengers} routes={routes} openModal={openModal} />}
        {page === 'expenses' && <ExpensesPage expenses={expenses} setExpenses={setExpenses} openModal={openModal} />}
        {page === 'reports' && <ReportsPage trips={trips} expenses={expenses} routes={routes} />}
        {page === 'settings' && <SettingsPage settings={settings} setSettings={setSettings} routes={routes} passengers={passengers} trips={trips} expenses={expenses} setRoutes={setRoutes} setPassengers={setPassengers} setTrips={setTrips} setExpenses={setExpenses} />}
      </main>

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-5" onClick={closeModal}>
          <div className="bg-white rounded-xl p-8 w-full max-w-xl max-h-[85vh] overflow-y-auto shadow-2xl" onClick={e => e.stopPropagation()}>
            {modalContent}
          </div>
        </div>
      )}
    </div>
  );
}

// ============ Dashboard Page ============
function DashboardPage({ trips, expenses, routes }: { trips: Trip[]; expenses: Expense[]; routes: Route[] }) {
  const today = getToday();
  const monthStart = getStartOfMonth();

  const todayTrips = trips.filter(t => t.date === today);
  const todayRevenue = todayTrips.reduce((s, t) => s + calculateTripRevenue(t), 0);
  const todayExpenses = expenses.filter(e => e.date === today).reduce((s, e) => s + e.amount, 0);
  const todayPassengers = todayTrips.reduce((s, t) => s + t.passengers.length, 0);

  const monthTrips = trips.filter(t => t.date >= monthStart);
  const monthRevenue = monthTrips.reduce((s, t) => s + calculateTripRevenue(t), 0);
  const monthExpenses = expenses.filter(e => e.date >= monthStart).reduce((s, e) => s + e.amount, 0);
  const monthMileage = monthTrips.reduce((s, t) => s + (t.mileage || 0), 0);

  // Week chart data
  const weekData = Array.from({ length: 7 }, (_, i) => {
    const date = getDaysAgo(6 - i);
    const dayTrips = trips.filter(t => t.date === date);
    const dayExp = expenses.filter(e => e.date === date);
    return {
      date: new Date(date + 'T00:00:00').toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }),
      revenue: dayTrips.reduce((s, t) => s + calculateTripRevenue(t), 0),
      profit: dayTrips.reduce((s, t) => s + calculateTripRevenue(t), 0) - dayExp.reduce((s, e) => s + e.amount, 0)
    };
  });

  const recentTrips = [...trips].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);

  return (
    <div>
      <div className="flex justify-between items-center mb-7">
        <h1 className="text-3xl font-bold text-slate-800">Панель управления</h1>
        <span className="text-slate-500">
          {new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        </span>
      </div>

      {/* Today Stats */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 mb-7">
        <StatCard icon="💵" label="Выручка сегодня" value={formatMoney(todayRevenue)} color="green" />
        <StatCard icon="💸" label="Затраты сегодня" value={formatMoney(todayExpenses)} color="red" />
        <StatCard icon="📈" label="Прибыль сегодня" value={formatMoney(todayRevenue - todayExpenses)} color="blue" />
        <StatCard icon="👥" label="Пассажиров сегодня" value={String(todayPassengers)} color="yellow" />
      </div>

      {/* Month Stats */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 mb-7">
        <StatCard icon="💵" label="Выручка за месяц" value={formatMoney(monthRevenue)} color="green" />
        <StatCard icon="💸" label="Затраты за месяц" value={formatMoney(monthExpenses)} color="red" />
        <StatCard icon="📈" label="Прибыль за месяц" value={formatMoney(monthRevenue - monthExpenses)} color="blue" />
        <StatCard icon="🛣️" label="Пробег за месяц" value={`${monthMileage.toLocaleString()} км`} color="purple" />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-7">
        <div className="bg-white rounded-xl p-6 shadow-sm">
          <h3 className="text-sm text-slate-500 mb-4">Выручка за последние 7 дней</h3>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={weekData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="date" fontSize={12} />
              <YAxis fontSize={12} />
              <Tooltip formatter={(v: number) => formatMoney(v)} />
              <Bar dataKey="revenue" fill="#16a34a" radius={[6, 6, 0, 0]} name="Выручка" />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="bg-white rounded-xl p-6 shadow-sm">
          <h3 className="text-sm text-slate-500 mb-4">Прибыль за последние 7 дней</h3>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={weekData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="date" fontSize={12} />
              <YAxis fontSize={12} />
              <Tooltip formatter={(v: number) => formatMoney(v)} />
              <Line type="monotone" dataKey="profit" stroke="#2563eb" strokeWidth={2} dot={{ fill: '#2563eb' }} name="Прибыль" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Recent Trips */}
      <div className="bg-white rounded-xl p-6 shadow-sm">
        <h3 className="text-lg font-semibold mb-4">Последние рейсы</h3>
        {recentTrips.length === 0 ? (
          <div className="text-center py-10 text-slate-400">
            <div className="text-4xl mb-3">🚐</div>
            <p>Нет рейсов</p>
          </div>
        ) : (
          recentTrips.map(trip => {
            const route = routes.find(r => r.id === trip.routeId);
            return (
              <div key={trip.id} className="flex justify-between items-center py-3 border-b border-slate-100 last:border-0">
                <div>
                  <div className="font-medium">{route ? route.stops.join(' → ') : 'Маршрут'}</div>
                  <div className="text-sm text-slate-500">{formatDate(trip.date)} • {trip.passengers.length} пасс.</div>
                </div>
                <div className="font-bold text-green-600">{formatMoney(calculateTripRevenue(trip))}</div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

// ============ Stat Card Component ============
function StatCard({ icon, label, value, color }: { icon: string; label: string; value: string; color: string }) {
  const borderColors: Record<string, string> = {
    green: 'border-l-green-500',
    red: 'border-l-red-500',
    blue: 'border-l-blue-500',
    yellow: 'border-l-yellow-500',
    purple: 'border-l-purple-500'
  };

  return (
    <div className={`bg-white rounded-xl p-5 shadow-sm border-l-4 ${borderColors[color] || 'border-l-blue-500'} flex items-center gap-4`}>
      <div className="text-2xl w-14 h-14 flex items-center justify-center bg-slate-50 rounded-xl">{icon}</div>
      <div>
        <div className="text-sm text-slate-500">{label}</div>
        <div className="text-xl font-bold text-slate-800">{value}</div>
      </div>
    </div>
  );
}

// ============ Trips Page ============
function TripsPage({ trips, setTrips, routes, passengers, openModal }: {
  trips: Trip[]; setTrips: (v: Trip[] | ((p: Trip[]) => Trip[])) => void;
  routes: Route[]; passengers: Passenger[];
  openModal: (c: React.ReactNode) => void;
}) {
  const [dateFilter, setDateFilter] = useState(getToday());
  const [routeFilter, setRouteFilter] = useState('');

  const filtered = useMemo(() => {
    let result = [...trips];
    if (dateFilter) result = result.filter(t => t.date === dateFilter);
    if (routeFilter) result = result.filter(t => t.routeId === routeFilter);
    return result.sort((a, b) => b.date.localeCompare(a.date));
  }, [trips, dateFilter, routeFilter]);

  const deleteTrip = (id: string) => {
    if (confirm('Удалить этот рейс?')) {
      setTrips((prev: Trip[]) => prev.filter(t => t.id !== id));
    }
  };

  const showTripForm = (trip?: Trip) => {
    if (routes.length === 0) {
      alert('Сначала добавьте маршрут!');
      return;
    }
    openModal(<TripForm routes={routes} passengers={passengers} trip={trip} onSave={(t) => {
      if (trip) {
        setTrips((prev: Trip[]) => prev.map(x => x.id === trip.id ? t : x));
      } else {
        setTrips((prev: Trip[]) => [...prev, t]);
      }
      openModal(null as any); // close
    }} />);
  };

  return (
    <div>
      <div className="flex justify-between items-center mb-7 flex-wrap gap-3">
        <h1 className="text-3xl font-bold text-slate-800">Рейсы</h1>
        <button onClick={() => showTripForm()} className="px-5 py-2.5 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700 transition">
          + Добавить рейс
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl p-4 shadow-sm mb-6 flex gap-4 flex-wrap items-center">
        <label className="text-sm text-slate-500 flex items-center gap-2">
          Дата: <input type="date" value={dateFilter} onChange={e => setDateFilter(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-md text-sm" />
        </label>
        <label className="text-sm text-slate-500 flex items-center gap-2">
          Маршрут:
          <select value={routeFilter} onChange={e => setRouteFilter(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-md text-sm">
            <option value="">Все маршруты</option>
            {routes.map(r => <option key={r.id} value={r.id}>{r.stops.join(' → ')}</option>)}
          </select>
        </label>
      </div>

      {/* Trips List */}
      {filtered.length === 0 ? (
        <div className="text-center py-16 text-slate-400 bg-white rounded-xl shadow-sm">
          <div className="text-5xl mb-4">🚐</div>
          <p className="text-lg mb-4">Нет рейсов за выбранный период</p>
          <button onClick={() => showTripForm()} className="px-5 py-2.5 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700">
            Добавить рейс
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map(trip => {
            const route = routes.find(r => r.id === trip.routeId);
            return (
              <div key={trip.id} className="bg-white rounded-xl p-5 shadow-sm flex justify-between items-center hover:shadow-md transition">
                <div className="flex-1">
                  <div className="font-semibold text-slate-800">{route ? route.stops.join(' → ') : 'Маршрут удалён'}</div>
                  <div className="text-sm text-slate-500 mt-1">
                    {formatDate(trip.date)} • Пробег: {trip.mileage} км
                    {trip.fuelUsed ? ` • Топливо: ${trip.fuelUsed} л` : ''}
                    • Пассажиров: {trip.passengers.length}
                  </div>
                  <div className="mt-2 pt-2 border-t border-slate-100">
                    {trip.passengers.map(p => (
                      <div key={p.id} className="flex justify-between text-sm text-slate-500 py-0.5">
                        <span>{p.name}</span>
                        <span>{formatMoney(p.price)}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="text-xl font-bold text-green-600 mr-4">{formatMoney(calculateTripRevenue(trip))}</div>
                <div className="flex gap-2">
                  <button onClick={() => showTripForm(trip)} className="px-3 py-1.5 border border-slate-200 rounded-lg text-sm hover:bg-slate-50">✏️</button>
                  <button onClick={() => deleteTrip(trip.id)} className="px-3 py-1.5 bg-red-50 text-red-600 rounded-lg text-sm hover:bg-red-100">🗑️</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ============ Trip Form ============
function TripForm({ routes, passengers, trip, onSave }: {
  routes: Route[]; passengers: Passenger[]; trip?: Trip;
  onSave: (trip: Trip) => void;
}) {
  const [date, setDate] = useState(trip?.date || getToday());
  const [routeId, setRouteId] = useState(trip?.routeId || '');
  const [mileage, setMileage] = useState(trip?.mileage?.toString() || '');
  const [fuelUsed, setFuelUsed] = useState(trip?.fuelUsed?.toString() || '');
  const [notes, setNotes] = useState(trip?.notes || '');
  const [selectedPassengers, setSelectedPassengers] = useState<TripPassenger[]>(trip?.passengers || []);

  const routePassengers = passengers.filter(p => p.routeId === routeId);

  const togglePassenger = (p: Passenger) => {
    const exists = selectedPassengers.find(sp => sp.id === p.id);
    if (exists) {
      setSelectedPassengers(selectedPassengers.filter(sp => sp.id !== p.id));
    } else {
      setSelectedPassengers([...selectedPassengers, { id: p.id, name: p.name, price: p.defaultPrice }]);
    }
  };

  const updatePrice = (id: string, price: number) => {
    setSelectedPassengers(selectedPassengers.map(sp => sp.id === id ? { ...sp, price } : sp));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!routeId) { alert('Выберите маршрут'); return; }
    onSave({
      id: trip?.id || generateId(),
      date, routeId,
      mileage: parseFloat(mileage) || 0,
      fuelUsed: parseFloat(fuelUsed) || 0,
      passengers: selectedPassengers,
      notes,
      createdAt: trip?.createdAt || new Date().toISOString()
    });
  };

  return (
    <form onSubmit={handleSubmit}>
      <h2 className="text-xl font-bold mb-6">{trip ? 'Редактировать рейс' : 'Новый рейс'}</h2>
      <div className="grid grid-cols-2 gap-4 mb-4">
        <div>
          <label className="block text-sm text-slate-500 mb-1">Дата</label>
          <input type="date" value={date} onChange={e => setDate(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" required />
        </div>
        <div>
          <label className="block text-sm text-slate-500 mb-1">Маршрут</label>
          <select value={routeId} onChange={e => setRouteId(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" required>
            <option value="">Выберите маршрут</option>
            {routes.map(r => <option key={r.id} value={r.id}>{r.stops.join(' → ')}</option>)}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4 mb-4">
        <div>
          <label className="block text-sm text-slate-500 mb-1">Пробег (км)</label>
          <input type="number" value={mileage} onChange={e => setMileage(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" min="0" />
        </div>
        <div>
          <label className="block text-sm text-slate-500 mb-1">Расход топлива (л)</label>
          <input type="number" value={fuelUsed} onChange={e => setFuelUsed(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" min="0" step="0.1" />
        </div>
      </div>

      {/* Passengers */}
      <div className="mb-4">
        <label className="block text-sm text-slate-500 mb-2">Пассажиры</label>
        {routeId && routePassengers.length > 0 ? (
          <div className="border border-slate-200 rounded-lg p-3 space-y-2">
            {routePassengers.map(p => {
              const selected = selectedPassengers.find(sp => sp.id === p.id);
              return (
                <div key={p.id} className="flex items-center gap-3 py-1.5">
                  <input type="checkbox" checked={!!selected} onChange={() => togglePassenger(p)} className="w-4 h-4" />
                  <span className="flex-1 text-sm">{p.name}</span>
                  <input
                    type="number"
                    value={selected?.price || p.defaultPrice}
                    onChange={e => updatePrice(p.id, parseFloat(e.target.value) || 0)}
                    disabled={!selected}
                    className="w-24 px-2 py-1 border border-slate-200 rounded text-sm disabled:bg-slate-50"
                    min="0"
                  />
                  <span className="text-sm text-slate-500">₽</span>
                </div>
              );
            })}
          </div>
        ) : routeId ? (
          <p className="text-sm text-slate-400 py-3">Нет пассажиров для этого маршрута</p>
        ) : (
          <p className="text-sm text-slate-400 py-3">Выберите маршрут</p>
        )}
      </div>

      <div className="mb-6">
        <label className="block text-sm text-slate-500 mb-1">Заметки</label>
        <textarea value={notes} onChange={e => setNotes(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" rows={2} />
      </div>

      <div className="flex justify-end gap-3">
        <button type="button" onClick={() => onSave(null as any)} className="px-5 py-2.5 border border-slate-200 rounded-lg font-semibold hover:bg-slate-50">
          Отмена
        </button>
        <button type="submit" className="px-5 py-2.5 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700">
          {trip ? 'Сохранить' : 'Добавить рейс'}
        </button>
      </div>
    </form>
  );
}

// ============ Routes Page ============
function RoutesPage({ routes, setRoutes, openModal }: {
  routes: Route[]; setRoutes: (v: Route[] | ((p: Route[]) => Route[])) => void;
  openModal: (c: React.ReactNode) => void;
}) {
  const showRouteForm = (route?: Route) => {
    openModal(<RouteForm route={route} onSave={(r) => {
      if (route) {
        setRoutes((prev: Route[]) => prev.map(x => x.id === route.id ? r : x));
      } else {
        setRoutes((prev: Route[]) => [...prev, r]);
      }
    }} />);
  };

  const deleteRoute = (id: string) => {
    if (confirm('Удалить этот маршрут?')) {
      setRoutes((prev: Route[]) => prev.filter(r => r.id !== id));
    }
  };

  return (
    <div>
      <div className="flex justify-between items-center mb-7 flex-wrap gap-3">
        <h1 className="text-3xl font-bold text-slate-800">Маршруты</h1>
        <button onClick={() => showRouteForm()} className="px-5 py-2.5 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700">
          + Добавить маршрут
        </button>
      </div>

      {routes.length === 0 ? (
        <div className="text-center py-16 text-slate-400 bg-white rounded-xl shadow-sm">
          <div className="text-5xl mb-4">🗺️</div>
          <p className="text-lg mb-4">Нет маршрутов</p>
          <button onClick={() => showRouteForm()} className="px-5 py-2.5 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700">
            Добавить маршрут
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {routes.map(route => (
            <div key={route.id} className="bg-white rounded-xl p-5 shadow-sm flex justify-between items-center hover:shadow-md transition">
              <div className="flex-1">
                <div className="font-semibold text-slate-800">{route.name || route.stops.join(' → ')}</div>
                <div className="flex items-center gap-2 mt-2 flex-wrap">
                  {route.stops.map((s, i) => (
                    <React.Fragment key={i}>
                      <span className="bg-slate-100 px-3 py-1 rounded-full text-sm font-medium">{s}</span>
                      {i < route.stops.length - 1 && <span className="text-slate-400">→</span>}
                    </React.Fragment>
                  ))}
                </div>
                <div className="text-sm text-slate-500 mt-2">Расстояние: {route.distance} км</div>
              </div>
              <div className="flex gap-2">
                <button onClick={() => showRouteForm(route)} className="px-3 py-1.5 border border-slate-200 rounded-lg text-sm hover:bg-slate-50">✏️</button>
                <button onClick={() => deleteRoute(route.id)} className="px-3 py-1.5 bg-red-50 text-red-600 rounded-lg text-sm hover:bg-red-100">🗑️</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ============ Route Form ============
function RouteForm({ route, onSave }: { route?: Route; onSave: (r: Route) => void }) {
  const [name, setName] = useState(route?.name || '');
  const [stops, setStops] = useState(route?.stops.join(', ') || '');
  const [distance, setDistance] = useState(route?.distance?.toString() || '');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const stopsArr = stops.split(',').map(s => s.trim()).filter(s => s);
    if (stopsArr.length < 2) { alert('Минимум 2 остановки'); return; }
    onSave({
      id: route?.id || generateId(),
      name, stops: stopsArr, distance: parseFloat(distance) || 0
    });
  };

  return (
    <form onSubmit={handleSubmit}>
      <h2 className="text-xl font-bold mb-6">{route ? 'Редактировать маршрут' : 'Новый маршрут'}</h2>
      <div className="mb-4">
        <label className="block text-sm text-slate-500 mb-1">Название</label>
        <input type="text" value={name} onChange={e => setName(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" placeholder="Ковров - Глебово - Ковров" />
      </div>
      <div className="mb-4">
        <label className="block text-sm text-slate-500 mb-1">Остановки (через запятую)</label>
        <input type="text" value={stops} onChange={e => setStops(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" placeholder="Ковров, Глебово, Ковров" required />
      </div>
      <div className="mb-6">
        <label className="block text-sm text-slate-500 mb-1">Расстояние (км)</label>
        <input type="number" value={distance} onChange={e => setDistance(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" min="0" placeholder="50" />
      </div>
      <div className="flex justify-end gap-3">
        <button type="button" onClick={() => onSave(null as any)} className="px-5 py-2.5 border border-slate-200 rounded-lg font-semibold hover:bg-slate-50">Отмена</button>
        <button type="submit" className="px-5 py-2.5 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700">
          {route ? 'Сохранить' : 'Добавить'}
        </button>
      </div>
    </form>
  );
}

// ============ Passengers Page ============
function PassengersPage({ passengers, setPassengers, routes, openModal }: {
  passengers: Passenger[]; setPassengers: (v: Passenger[] | ((p: Passenger[]) => Passenger[])) => void;
  routes: Route[]; openModal: (c: React.ReactNode) => void;
}) {
  const showPassengerForm = (passenger?: Passenger) => {
    if (routes.length === 0) { alert('Сначала добавьте маршрут!'); return; }
    openModal(<PassengerForm passenger={passenger} routes={routes} onSave={(p) => {
      if (passenger) {
        setPassengers((prev: Passenger[]) => prev.map(x => x.id === passenger.id ? p : x));
      } else {
        setPassengers((prev: Passenger[]) => [...prev, p]);
      }
    }} />);
  };

  const deletePassenger = (id: string) => {
    if (confirm('Удалить пассажира?')) {
      setPassengers((prev: Passenger[]) => prev.filter(p => p.id !== id));
    }
  };

  // Group by route
  const grouped: Record<string, Passenger[]> = {};
  passengers.forEach(p => {
    if (!grouped[p.routeId]) grouped[p.routeId] = [];
    grouped[p.routeId].push(p);
  });

  return (
    <div>
      <div className="flex justify-between items-center mb-7 flex-wrap gap-3">
        <h1 className="text-3xl font-bold text-slate-800">Пассажиры</h1>
        <button onClick={() => showPassengerForm()} className="px-5 py-2.5 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700">
          + Добавить пассажира
        </button>
      </div>

      {passengers.length === 0 ? (
        <div className="text-center py-16 text-slate-400 bg-white rounded-xl shadow-sm">
          <div className="text-5xl mb-4">👥</div>
          <p className="text-lg mb-4">Нет пассажиров</p>
          <button onClick={() => showPassengerForm()} className="px-5 py-2.5 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700">
            Добавить пассажира
          </button>
        </div>
      ) : (
        Object.entries(grouped).map(([routeId, paxList]) => {
          const route = routes.find(r => r.id === routeId);
          return (
            <div key={routeId} className="mb-6">
              <h3 className="text-sm font-semibold text-slate-500 mb-3 uppercase tracking-wide">
                📍 {route ? route.stops.join(' → ') : 'Маршрут удалён'}
              </h3>
              <div className="space-y-2">
                {paxList.map(p => (
                  <div key={p.id} className="bg-white rounded-xl p-4 shadow-sm flex justify-between items-center hover:shadow-md transition">
                    <div>
                      <div className="font-medium text-slate-800">{p.name}</div>
                      <div className="text-sm text-slate-500">
                        Цена: {formatMoney(p.defaultPrice)} {p.phone ? `• ${p.phone}` : ''}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={() => showPassengerForm(p)} className="px-3 py-1.5 border border-slate-200 rounded-lg text-sm hover:bg-slate-50">✏️</button>
                      <button onClick={() => deletePassenger(p.id)} className="px-3 py-1.5 bg-red-50 text-red-600 rounded-lg text-sm hover:bg-red-100">🗑️</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

// ============ Passenger Form ============
function PassengerForm({ passenger, routes, onSave }: {
  passenger?: Passenger; routes: Route[]; onSave: (p: Passenger) => void;
}) {
  const [name, setName] = useState(passenger?.name || '');
  const [routeId, setRouteId] = useState(passenger?.routeId || '');
  const [defaultPrice, setDefaultPrice] = useState(passenger?.defaultPrice?.toString() || '');
  const [phone, setPhone] = useState(passenger?.phone || '');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      id: passenger?.id || generateId(),
      name, routeId, defaultPrice: parseFloat(defaultPrice) || 0, phone
    });
  };

  return (
    <form onSubmit={handleSubmit}>
      <h2 className="text-xl font-bold mb-6">{passenger ? 'Редактировать пассажира' : 'Новый пассажир'}</h2>
      <div className="mb-4">
        <label className="block text-sm text-slate-500 mb-1">ФИО</label>
        <input type="text" value={name} onChange={e => setName(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" required placeholder="Иванов Иван Иванович" />
      </div>
      <div className="mb-4">
        <label className="block text-sm text-slate-500 mb-1">Маршрут</label>
        <select value={routeId} onChange={e => setRouteId(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" required>
          <option value="">Выберите маршрут</option>
          {routes.map(r => <option key={r.id} value={r.id}>{r.stops.join(' → ')}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-4 mb-6">
        <div>
          <label className="block text-sm text-slate-500 mb-1">Цена по умолчанию (₽)</label>
          <input type="number" value={defaultPrice} onChange={e => setDefaultPrice(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" min="0" step="50" required />
        </div>
        <div>
          <label className="block text-sm text-slate-500 mb-1">Телефон</label>
          <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" placeholder="+7 999 123-45-67" />
        </div>
      </div>
      <div className="flex justify-end gap-3">
        <button type="button" onClick={() => onSave(null as any)} className="px-5 py-2.5 border border-slate-200 rounded-lg font-semibold hover:bg-slate-50">Отмена</button>
        <button type="submit" className="px-5 py-2.5 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700">
          {passenger ? 'Сохранить' : 'Добавить'}
        </button>
      </div>
    </form>
  );
}

// ============ Expenses Page ============
function ExpensesPage({ expenses, setExpenses, openModal }: {
  expenses: Expense[]; setExpenses: (v: Expense[] | ((p: Expense[]) => Expense[])) => void;
  openModal: (c: React.ReactNode) => void;
}) {
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  const filtered = useMemo(() => {
    let result = [...expenses];
    if (dateFrom) result = result.filter(e => e.date >= dateFrom);
    if (dateTo) result = result.filter(e => e.date <= dateTo);
    if (categoryFilter) result = result.filter(e => e.category === categoryFilter);
    return result.sort((a, b) => b.date.localeCompare(a.date));
  }, [expenses, dateFrom, dateTo, categoryFilter]);

  const total = filtered.reduce((s, e) => s + e.amount, 0);

  const showExpenseForm = (expense?: Expense) => {
    openModal(<ExpenseForm expense={expense} onSave={(ex) => {
      if (expense) {
        setExpenses((prev: Expense[]) => prev.map(x => x.id === expense.id ? ex : x));
      } else {
        setExpenses((prev: Expense[]) => [...prev, ex]);
      }
    }} />);
  };

  const deleteExpense = (id: string) => {
    if (confirm('Удалить эту затрату?')) {
      setExpenses((prev: Expense[]) => prev.filter(e => e.id !== id));
    }
  };

  return (
    <div>
      <div className="flex justify-between items-center mb-7 flex-wrap gap-3">
        <h1 className="text-3xl font-bold text-slate-800">Затраты</h1>
        <button onClick={() => showExpenseForm()} className="px-5 py-2.5 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700">
          + Добавить затрату
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl p-4 shadow-sm mb-6 flex gap-4 flex-wrap items-center">
        <label className="text-sm text-slate-500 flex items-center gap-2">
          С: <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-md text-sm" />
        </label>
        <label className="text-sm text-slate-500 flex items-center gap-2">
          По: <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-md text-sm" />
        </label>
        <label className="text-sm text-slate-500 flex items-center gap-2">
          Категория:
          <select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-md text-sm">
            <option value="">Все</option>
            {Object.entries(categoryNames).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
      </div>

      {/* Total */}
      {filtered.length > 0 && (
        <div className="bg-white rounded-xl p-4 shadow-sm mb-4">
          <span className="font-bold text-slate-800">Итого: {formatMoney(total)}</span>
          <span className="text-slate-500 ml-2">({filtered.length} записей)</span>
        </div>
      )}

      {/* List */}
      {filtered.length === 0 ? (
        <div className="text-center py-16 text-slate-400 bg-white rounded-xl shadow-sm">
          <div className="text-5xl mb-4">💰</div>
          <p className="text-lg">Нет затрат</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map(expense => (
            <div key={expense.id} className="bg-white rounded-xl p-4 shadow-sm flex justify-between items-center hover:shadow-md transition">
              <div className="flex-1">
                <div className="font-medium text-slate-800">{categoryNames[expense.category] || expense.category}</div>
                <div className="text-sm text-slate-500">{formatDate(expense.date)} {expense.description ? `• ${expense.description}` : ''}</div>
              </div>
              <div className="text-xl font-bold text-red-600 mr-4">{formatMoney(expense.amount)}</div>
              <div className="flex gap-2">
                <button onClick={() => showExpenseForm(expense)} className="px-3 py-1.5 border border-slate-200 rounded-lg text-sm hover:bg-slate-50">✏️</button>
                <button onClick={() => deleteExpense(expense.id)} className="px-3 py-1.5 bg-red-50 text-red-600 rounded-lg text-sm hover:bg-red-100">🗑️</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ============ Expense Form ============
function ExpenseForm({ expense, onSave }: { expense?: Expense; onSave: (e: Expense) => void }) {
  const [date, setDate] = useState(expense?.date || getToday());
  const [category, setCategory] = useState(expense?.category || 'fuel');
  const [amount, setAmount] = useState(expense?.amount?.toString() || '');
  const [description, setDescription] = useState(expense?.description || '');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      id: expense?.id || generateId(),
      date, category, amount: parseFloat(amount) || 0, description
    });
  };

  return (
    <form onSubmit={handleSubmit}>
      <h2 className="text-xl font-bold mb-6">{expense ? 'Редактировать затрату' : 'Новая затрата'}</h2>
      <div className="grid grid-cols-2 gap-4 mb-4">
        <div>
          <label className="block text-sm text-slate-500 mb-1">Дата</label>
          <input type="date" value={date} onChange={e => setDate(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" required />
        </div>
        <div>
          <label className="block text-sm text-slate-500 mb-1">Категория</label>
          <select value={category} onChange={e => setCategory(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
            {Object.entries(categoryNames).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
      </div>
      <div className="mb-4">
        <label className="block text-sm text-slate-500 mb-1">Сумма (₽)</label>
        <input type="number" value={amount} onChange={e => setAmount(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" min="0" required placeholder="1000" />
      </div>
      <div className="mb-6">
        <label className="block text-sm text-slate-500 mb-1">Описание</label>
        <textarea value={description} onChange={e => setDescription(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" rows={2} placeholder="Подробности..." />
      </div>
      <div className="flex justify-end gap-3">
        <button type="button" onClick={() => onSave(null as any)} className="px-5 py-2.5 border border-slate-200 rounded-lg font-semibold hover:bg-slate-50">Отмена</button>
        <button type="submit" className="px-5 py-2.5 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700">
          {expense ? 'Сохранить' : 'Добавить'}
        </button>
      </div>
    </form>
  );
}

// ============ Reports Page ============
function ReportsPage({ trips, expenses, routes }: { trips: Trip[]; expenses: Expense[]; routes: Route[] }) {
  const [period, setPeriod] = useState('month');
  const [customFrom, setCustomFrom] = useState(getStartOfMonth());
  const [customTo, setCustomTo] = useState(getToday());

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

  const totalRevenue = periodTrips.reduce((s, t) => s + calculateTripRevenue(t), 0);
  const totalExpensesSum = periodExpenses.reduce((s, e) => s + e.amount, 0);
  const totalProfit = totalRevenue - totalExpensesSum;
  const totalPassengers = periodTrips.reduce((s, t) => s + t.passengers.length, 0);
  const totalMileage = periodTrips.reduce((s, t) => s + (t.mileage || 0), 0);
  const totalFuel = periodTrips.reduce((s, t) => s + (t.fuelUsed || 0), 0);

  // Daily data
  const dates = getDatesBetween(dateFrom, dateTo);
  const dailyData = dates.map(date => {
    const dayTrips = periodTrips.filter(t => t.date === date);
    const dayExp = periodExpenses.filter(e => e.date === date);
    const revenue = dayTrips.reduce((s, t) => s + calculateTripRevenue(t), 0);
    const exp = dayExp.reduce((s, e) => s + e.amount, 0);
    return {
      date: new Date(date + 'T00:00:00').toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }),
      dateRaw: date,
      trips: dayTrips.length,
      passengers: dayTrips.reduce((s, t) => s + t.passengers.length, 0),
      revenue, expenses: exp, profit: revenue - exp,
      mileage: dayTrips.reduce((s, t) => s + (t.mileage || 0), 0),
      fuel: dayTrips.reduce((s, t) => s + (t.fuelUsed || 0), 0)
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
  const COLORS = ['#f59e0b', '#3b82f6', '#ef4444', '#8b5cf6', '#10b981', '#6b7280'];

  // Export
  const exportToExcel = () => {
    const tripsData = periodTrips.map(t => {
      const route = routes.find(r => r.id === t.routeId);
      return {
        'Дата': formatDate(t.date),
        'Маршрут': route ? route.stops.join(' → ') : 'Неизвестный',
        'Пассажиров': t.passengers.length,
        'Выручка (₽)': calculateTripRevenue(t),
        'Пробег (км)': t.mileage || 0,
        'Топливо (л)': t.fuelUsed || 0,
        'Заметки': t.notes || ''
      };
    });

    const expensesData = periodExpenses.map(e => ({
      'Дата': formatDate(e.date),
      'Категория': categoryNames[e.category] || e.category,
      'Сумма (₽)': e.amount,
      'Описание': e.description || ''
    }));

    const summaryData = [
      { 'Показатель': 'Период', 'Значение': `${formatDate(dateFrom)} - ${formatDate(dateTo)}` },
      { 'Показатель': 'Выручка', 'Значение': totalRevenue },
      { 'Показатель': 'Затраты', 'Значение': totalExpensesSum },
      { 'Показатель': 'Чистая прибыль', 'Значение': totalProfit },
      { 'Показатель': 'Всего рейсов', 'Значение': periodTrips.length },
      { 'Показатель': 'Всего пассажиров', 'Значение': totalPassengers },
      { 'Показатель': 'Общий пробег (км)', 'Значение': totalMileage },
      { 'Показатель': 'Общий расход топлива (л)', 'Значение': totalFuel },
      { 'Показатель': 'Средняя выручка на рейс', 'Значение': periodTrips.length > 0 ? Math.round(totalRevenue / periodTrips.length) : 0 },
      { 'Показатель': 'Средняя выручка на пассажира', 'Значение': totalPassengers > 0 ? Math.round(totalRevenue / totalPassengers) : 0 },
      { 'Показатель': 'Расход на 1 км (₽)', 'Значение': totalMileage > 0 ? Math.round(totalExpensesSum / totalMileage) : 0 },
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(tripsData), 'Рейсы');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(expensesData), 'Затраты');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryData), 'Сводка');
    XLSX.writeFile(wb, `Перевозки_${dateFrom}_${dateTo}.xlsx`);
  };

  return (
    <div>
      <div className="flex justify-between items-center mb-7 flex-wrap gap-3">
        <h1 className="text-3xl font-bold text-slate-800">Отчёты</h1>
        <div className="flex gap-3 items-center flex-wrap">
          <select value={period} onChange={e => setPeriod(e.target.value)} className="px-3 py-2 border border-slate-200 rounded-lg text-sm">
            <option value="week">За неделю</option>
            <option value="month">За месяц</option>
            <option value="year">За год</option>
            <option value="custom">Произвольный период</option>
          </select>
          {period === 'custom' && (
            <>
              <input type="date" value={customFrom} onChange={e => setCustomFrom(e.target.value)} className="px-3 py-2 border border-slate-200 rounded-lg text-sm" />
              <input type="date" value={customTo} onChange={e => setCustomTo(e.target.value)} className="px-3 py-2 border border-slate-200 rounded-lg text-sm" />
            </>
          )}
          <button onClick={exportToExcel} className="px-5 py-2.5 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700">
            📥 Экспорт в Excel
          </button>
        </div>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-7">
        <SummaryCard label="Выручка" value={formatMoney(totalRevenue)} className="text-green-600" />
        <SummaryCard label="Затраты" value={formatMoney(totalExpensesSum)} className="text-red-600" />
        <SummaryCard label="Чистая прибыль" value={formatMoney(totalProfit)} className={totalProfit >= 0 ? 'text-green-600' : 'text-red-600'} />
        <SummaryCard label="Рейсов" value={String(periodTrips.length)} className="text-blue-600" />
        <SummaryCard label="Пассажиров" value={String(totalPassengers)} className="text-blue-600" />
        <SummaryCard label="Пробег" value={`${totalMileage.toLocaleString()} км`} className="text-purple-600" />
        <SummaryCard label="Топливо" value={`${totalFuel.toFixed(1)} л`} className="text-amber-600" />
        <SummaryCard label="Ср. выручка/рейс" value={periodTrips.length > 0 ? formatMoney(totalRevenue / periodTrips.length) : '0 ₽'} className="text-blue-600" />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-7">
        <div className="bg-white rounded-xl p-6 shadow-sm">
          <h3 className="text-sm text-slate-500 mb-4">Доходы vs Расходы</h3>
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={dailyData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="date" fontSize={11} />
              <YAxis fontSize={11} />
              <Tooltip formatter={(v: number) => formatMoney(v)} />
              <Legend />
              <Bar dataKey="revenue" fill="#16a34a" radius={[4, 4, 0, 0]} name="Выручка" />
              <Bar dataKey="expenses" fill="#dc2626" radius={[4, 4, 0, 0]} name="Затраты" />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="bg-white rounded-xl p-6 shadow-sm">
          <h3 className="text-sm text-slate-500 mb-4">Структура затрат</h3>
          {pieData.length > 0 ? (
            <ResponsiveContainer width="100%" height={250}>
              <PieChart>
                <Pie data={pieData} cx="50%" cy="50%" innerRadius={50} outerRadius={90} dataKey="value" label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}>
                  {pieData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                </Pie>
                <Tooltip formatter={(v: number) => formatMoney(v)} />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex items-center justify-center h-[250px] text-slate-400">Нет данных</div>
          )}
        </div>
      </div>

      {/* Profit Dynamics */}
      <div className="bg-white rounded-xl p-6 shadow-sm mb-7">
        <h3 className="text-sm text-slate-500 mb-4">Динамика прибыли</h3>
        <ResponsiveContainer width="100%" height={250}>
          <LineChart data={dailyData}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="date" fontSize={11} />
            <YAxis fontSize={11} />
            <Tooltip formatter={(v: number) => formatMoney(v)} />
            <Line type="monotone" dataKey="profit" stroke="#2563eb" strokeWidth={2} dot={{ r: 4 }} name="Прибыль" />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* Detail Table */}
      <div className="bg-white rounded-xl p-6 shadow-sm overflow-x-auto">
        <h3 className="text-lg font-semibold mb-4">Детализация по дням</h3>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200">
              <th className="text-left py-3 px-3 font-semibold text-slate-500">Дата</th>
              <th className="text-left py-3 px-3 font-semibold text-slate-500">Рейсов</th>
              <th className="text-left py-3 px-3 font-semibold text-slate-500">Пассажиров</th>
              <th className="text-left py-3 px-3 font-semibold text-slate-500">Выручка</th>
              <th className="text-left py-3 px-3 font-semibold text-slate-500">Затраты</th>
              <th className="text-left py-3 px-3 font-semibold text-slate-500">Прибыль</th>
              <th className="text-left py-3 px-3 font-semibold text-slate-500">Пробег</th>
              <th className="text-left py-3 px-3 font-semibold text-slate-500">Топливо</th>
            </tr>
          </thead>
          <tbody>
            {dailyData.map((d, i) => (
              <tr key={i} className="border-b border-slate-50 hover:bg-slate-50">
                <td className="py-2.5 px-3">{formatDate(d.dateRaw)}</td>
                <td className="py-2.5 px-3">{d.trips}</td>
                <td className="py-2.5 px-3">{d.passengers}</td>
                <td className="py-2.5 px-3">{formatMoney(d.revenue)}</td>
                <td className="py-2.5 px-3">{formatMoney(d.expenses)}</td>
                <td className={`py-2.5 px-3 font-semibold ${d.profit >= 0 ? 'text-green-600' : 'text-red-600'}`}>{formatMoney(d.profit)}</td>
                <td className="py-2.5 px-3">{d.mileage} км</td>
                <td className="py-2.5 px-3">{d.fuel.toFixed(1)} л</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-slate-50 font-bold">
              <td className="py-3 px-3">ИТОГО</td>
              <td className="py-3 px-3">{periodTrips.length}</td>
              <td className="py-3 px-3">{totalPassengers}</td>
              <td className="py-3 px-3">{formatMoney(totalRevenue)}</td>
              <td className="py-3 px-3">{formatMoney(totalExpensesSum)}</td>
              <td className={`py-3 px-3 ${totalProfit >= 0 ? 'text-green-600' : 'text-red-600'}`}>{formatMoney(totalProfit)}</td>
              <td className="py-3 px-3">{totalMileage.toLocaleString()} км</td>
              <td className="py-3 px-3">{totalFuel.toFixed(1)} л</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function SummaryCard({ label, value, className }: { label: string; value: string; className: string }) {
  return (
    <div className="bg-white rounded-xl p-5 shadow-sm text-center">
      <div className="text-sm text-slate-500 mb-2">{label}</div>
      <div className={`text-xl font-bold ${className}`}>{value}</div>
    </div>
  );
}

// ============ Settings Page ============
function SettingsPage({ settings, setSettings, routes, passengers, trips, expenses, setRoutes, setPassengers, setTrips, setExpenses }: {
  settings: Settings; setSettings: (v: Settings) => void;
  routes: Route[]; passengers: Passenger[]; trips: Trip[]; expenses: Expense[];
  setRoutes: (v: Route[]) => void; setPassengers: (v: Passenger[]) => void;
  setTrips: (v: Trip[]) => void; setExpenses: (v: Expense[]) => void;
}) {
  const [form, setForm] = useState(settings);

  const save = () => {
    setSettings(form);
    alert('Настройки сохранены!');
  };

  const exportData = () => {
    const data = { routes, passengers, trips, expenses, settings, exportDate: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backup_${getToday()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importData = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = JSON.parse(ev.target?.result as string);
        if (data.routes) setRoutes(data.routes);
        if (data.passengers) setPassengers(data.passengers);
        if (data.trips) setTrips(data.trips);
        if (data.expenses) setExpenses(data.expenses);
        if (data.settings) setSettings(data.settings);
        alert('Данные импортированы!');
      } catch {
        alert('Ошибка импорта данных');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const clearData = () => {
    if (!confirm('ВНИМАНИЕ! Все данные будут удалены!')) return;
    if (!confirm('Вы уверены?')) return;
    localStorage.clear();
    window.location.reload();
  };

  return (
    <div>
      <h1 className="text-3xl font-bold text-slate-800 mb-7">Настройки</h1>

      <div className="bg-white rounded-xl p-7 shadow-sm mb-6">
        <h3 className="text-lg font-semibold mb-5">Автомобиль</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
          <div>
            <label className="block text-sm text-slate-500 mb-1">Марка и модель</label>
            <input type="text" value={form.carModel} onChange={e => setForm({ ...form, carModel: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" placeholder="ГАЗель Next" />
          </div>
          <div>
            <label className="block text-sm text-slate-500 mb-1">Гос. номер</label>
            <input type="text" value={form.carPlate} onChange={e => setForm({ ...form, carPlate: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" placeholder="А000АА 000" />
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
          <div>
            <label className="block text-sm text-slate-500 mb-1">Средний расход (л/100км)</label>
            <input type="number" value={form.fuelConsumption} onChange={e => setForm({ ...form, fuelConsumption: parseFloat(e.target.value) || 0 })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" step="0.1" />
          </div>
          <div>
            <label className="block text-sm text-slate-500 mb-1">Цена топлива (₽/л)</label>
            <input type="number" value={form.fuelPrice} onChange={e => setForm({ ...form, fuelPrice: parseFloat(e.target.value) || 0 })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" step="0.01" />
          </div>
        </div>
        <button onClick={save} className="px-5 py-2.5 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700">
          Сохранить настройки
        </button>
      </div>

      <div className="bg-white rounded-xl p-7 shadow-sm">
        <h3 className="text-lg font-semibold mb-5">Управление данными</h3>
        <div className="flex gap-3 flex-wrap">
          <button onClick={exportData} className="px-5 py-2.5 bg-amber-500 text-white rounded-lg font-semibold hover:bg-amber-600">
            📤 Экспорт данных (JSON)
          </button>
          <label className="px-5 py-2.5 bg-amber-500 text-white rounded-lg font-semibold hover:bg-amber-600 cursor-pointer">
            📥 Импорт данных (JSON)
            <input type="file" accept=".json" onChange={importData} className="hidden" />
          </label>
          <button onClick={clearData} className="px-5 py-2.5 bg-red-600 text-white rounded-lg font-semibold hover:bg-red-700">
            🗑️ Очистить все данные
          </button>
        </div>
      </div>
    </div>
  );
}
