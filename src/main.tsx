import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import App, { ErrorBoundary } from "./App.tsx";
import { migrateStorage } from "./data/migrations.ts";

// Обновляем данные до версии 2 до запуска интерфейса.
migrateStorage();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
