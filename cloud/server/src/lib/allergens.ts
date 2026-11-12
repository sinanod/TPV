// Los 14 alérgenos de declaración obligatoria (Reglamento UE 1169/2011,
// anexo II). En la venta a distancia hay que informar de ellos antes de que
// el cliente complete la compra.
export const ALLERGENS = {
  gluten: "Gluten",
  crustaceos: "Crustáceos",
  huevos: "Huevos",
  pescado: "Pescado",
  cacahuetes: "Cacahuetes",
  soja: "Soja",
  lacteos: "Lácteos",
  frutos_cascara: "Frutos de cáscara",
  apio: "Apio",
  mostaza: "Mostaza",
  sesamo: "Sésamo",
  sulfitos: "Sulfitos",
  altramuces: "Altramuces",
  moluscos: "Moluscos",
} as const;

export type AllergenCode = keyof typeof ALLERGENS;
export const ALLERGEN_CODES = Object.keys(ALLERGENS) as [AllergenCode, ...AllergenCode[]];

/** Lista de alérgenos guardada, o null si el producto aún no los tiene declarados. */
export function declaredAllergens(value: unknown): AllergenCode[] | null {
  return Array.isArray(value) ? value.filter((a): a is AllergenCode => a in ALLERGENS) : null;
}
