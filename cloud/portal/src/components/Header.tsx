import { useEffect, useState } from "react";
import {
  Armchair,
  BadgeCheck,
  ChartColumn,
  LayoutDashboard,
  LogOut,
  Menu,
  Printer,
  Settings,
  UsersRound,
  UtensilsCrossed,
  X,
  type LucideIcon,
} from "lucide-react";
import type { Tenant } from "../types";

export type Section = "live" | "sales" | "catalog" | "printers" | "floor" | "staff" | "settings" | "plan";

export const SECTIONS: { id: Section; label: string; icon: LucideIcon }[] = [
  { id: "live", label: "Hoy", icon: LayoutDashboard },
  { id: "sales", label: "Ventas", icon: ChartColumn },
  { id: "catalog", label: "Carta", icon: UtensilsCrossed },
  { id: "floor", label: "Salón", icon: Armchair },
  { id: "staff", label: "Personal", icon: UsersRound },
  { id: "printers", label: "Impresoras", icon: Printer },
  { id: "settings", label: "Ajustes", icon: Settings },
  { id: "plan", label: "Mi plan", icon: BadgeCheck },
];

/** «Bar Pepe» → «BP»; «Casa Lola Restaurante» → «CL» */
export function initials(name: string) {
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2)).toUpperCase();
}

type Props = { tenant: Tenant; section: Section; onNavigate: (s: Section) => void; onLogout: () => void };

/** Barra lateral en escritorio; en móvil, barra superior con un cajón. */
export function Header({ tenant, section, onNavigate, onLogout }: Props) {
  const [open, setOpen] = useState(false);
  const current = SECTIONS.find((s) => s.id === section)!;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <div className="mobile-bar">
        <button className="btn ghost" aria-label="Abrir el menú" aria-expanded={open} aria-controls="sidebar" onClick={() => setOpen(true)}>
          <Menu size={20} aria-hidden />
        </button>
        <strong>{current.label}</strong>
        <span className="avatar" aria-hidden>
          {initials(tenant.name)}
        </span>
      </div>
      <div className={`drawer-backdrop${open ? " open" : ""}`} onClick={() => setOpen(false)} aria-hidden />

      <aside id="sidebar" className={`sidebar${open ? " open" : ""}`} aria-label="Secciones del portal">
        <div className="sidebar-head">
          <span className="avatar" aria-hidden>
            {initials(tenant.name)}
          </span>
          <div className="sidebar-title">
            <strong title={tenant.name}>{tenant.name}</strong>
            <span>Portal del restaurante</span>
          </div>
          {open && (
            <button className="btn ghost small drawer-close" aria-label="Cerrar el menú" onClick={() => setOpen(false)}>
              <X size={18} aria-hidden />
            </button>
          )}
        </div>
        <nav className="main-nav">
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <a
              key={id}
              href={`#${id}`}
              className={id === section ? "active" : undefined}
              aria-current={id === section ? "page" : undefined}
              onClick={() => {
                onNavigate(id);
                setOpen(false);
              }}
            >
              <Icon size={19} strokeWidth={1.9} aria-hidden />
              {label}
            </a>
          ))}
        </nav>
        <div className="sidebar-foot">
          <button className="btn ghost" onClick={onLogout}>
            <LogOut size={18} aria-hidden />
            Salir
          </button>
        </div>
      </aside>
    </>
  );
}
