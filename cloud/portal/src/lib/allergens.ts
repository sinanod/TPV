import type { AllergenCode } from "../types";

/** Los 14 alérgenos de declaración obligatoria (Reglamento UE 1169/2011, anexo II). */
export const ALLERGENS: { code: AllergenCode; label: string }[] = [
  { code: "gluten", label: "Gluten" },
  { code: "crustaceos", label: "Crustáceos" },
  { code: "huevos", label: "Huevos" },
  { code: "pescado", label: "Pescado" },
  { code: "cacahuetes", label: "Cacahuetes" },
  { code: "soja", label: "Soja" },
  { code: "lacteos", label: "Lácteos" },
  { code: "frutos_cascara", label: "Frutos de cáscara" },
  { code: "apio", label: "Apio" },
  { code: "mostaza", label: "Mostaza" },
  { code: "sesamo", label: "Sésamo" },
  { code: "sulfitos", label: "Sulfitos" },
  { code: "altramuces", label: "Altramuces" },
  { code: "moluscos", label: "Moluscos" },
];

export const allergenLabel = (code: string) => ALLERGENS.find((a) => a.code === code)?.label ?? code;
