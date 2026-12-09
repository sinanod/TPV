import { ReactNode } from "react";
import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { percent } from "./format";

type Props = {
  label: string;
  value: ReactNode;
  /** Valor de hoy y del mismo día de la semana pasada, para el cambio */
  compare?: { now: number; before: number; against: string };
  hint?: ReactNode;
  hero?: boolean;
};

/** Indicador con su cambio frente al mismo día de la semana pasada a esta hora. */
export function StatTile({ label, value, compare, hint, hero }: Props) {
  return (
    <div className={`stat${hero ? " hero" : ""}`}>
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
      {compare ? <Delta {...compare} /> : hint && <span className="stat-hint">{hint}</span>}
    </div>
  );
}

function Delta({ now, before, against }: { now: number; before: number; against: string }) {
  if (before <= 0) {
    return <span className="stat-hint">{now > 0 ? `Sin ventas ${against} a esta hora` : `Igual que ${against}`}</span>;
  }
  const change = (now - before) / before;
  if (Math.abs(change) < 0.005) {
    return (
      <span className="delta flat">
        <Minus size={15} aria-hidden /> Igual que {against}
      </span>
    );
  }
  const up = change > 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className={`delta ${up ? "up" : "down"}`} title={`Comparado con ${against} hasta esta misma hora`}>
      <Icon size={15} aria-hidden />
      <span>
        <b>{percent.format(change)}</b> vs. {against}
      </span>
    </span>
  );
}
