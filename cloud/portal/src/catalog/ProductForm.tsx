import { ChangeEvent, useRef, useState } from "react";
import type { AllergenCode, Category, Product, TaxRate } from "../types";
import { api, ApiError, productImageUrl } from "../lib/api";
import { parseDecimal, TAX_RATES } from "../lib/format";
import { ALLERGENS } from "../lib/allergens";
import { preparePhoto } from "../lib/image";
import { toast } from "../lib/notify";
import { FormModal } from "../components/FormModal";

type Props = {
  product: Product | null;
  categoryId: string;
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
};

/** La foto se cambia al guardar, junto con el resto del producto */
type Photo = { kind: "keep" } | { kind: "new"; base64: string; dataUrl: string } | { kind: "remove" };

const ALLERGENS_MISSING =
  "Para vender este producto online tienes que declarar sus alérgenos: marca los que contiene o «No contiene ninguno». La ley obliga a mostrarlos antes de la compra a distancia.";

export function ProductForm({ product, categoryId, categories, onClose, onSaved }: Props) {
  const [name, setName] = useState(product?.name ?? "");
  const [price, setPrice] = useState(product ? String(product.price).replace(".", ",") : "");
  const [category, setCategory] = useState(product?.categoryId ?? categoryId);
  const [taxRate, setTaxRate] = useState<TaxRate>(product?.taxRate ?? 10);
  const [available, setAvailable] = useState(product?.available ?? true);
  const [sortOrder, setSortOrder] = useState(String(product?.sortOrder ?? 0));
  const [online, setOnline] = useState(product?.onlineAvailable ?? false);
  const [description, setDescription] = useState(product?.description ?? "");
  const [allergens, setAllergens] = useState<AllergenCode[] | null>(product?.allergens ?? null);
  const [allergenError, setAllergenError] = useState(false);
  const [photo, setPhoto] = useState<Photo>({ kind: "keep" });
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  // Si el producto se crea pero falla la foto, reintentar no debe crearlo otra vez
  const savedId = useRef<string | null>(product?.id ?? null);

  const currentImage =
    photo.kind === "new"
      ? photo.dataUrl
      : photo.kind === "keep" && product?.imageId
        ? productImageUrl(product.imageId)
        : null;
  const noneDeclared = allergens !== null && allergens.length === 0;

  function toggleAllergen(code: AllergenCode, checked: boolean) {
    setAllergenError(false);
    setAllergens((list) => {
      const next = checked ? [...(list ?? []), code] : (list ?? []).filter((c) => c !== code);
      // Desmarcar el último deja los alérgenos sin declarar: «ninguno» se marca a propósito
      return next.length ? ALLERGENS.map((a) => a.code).filter((c) => next.includes(c)) : null;
    });
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPhotoError(null);
    setPreparing(true);
    try {
      const prepared = await preparePhoto(file);
      setPhoto({ kind: "new", ...prepared });
    } catch (err) {
      setPhotoError((err as Error).message);
    }
    setPreparing(false);
  }

  async function save() {
    const value = parseDecimal(price);
    if (!Number.isFinite(value) || value < 0) throw new Error("El precio no es válido");
    if (online && allergens === null) {
      setAllergenError(true);
      throw new Error(ALLERGENS_MISSING);
    }
    const data = {
      name,
      price: Math.round(value * 100) / 100,
      categoryId: category,
      taxRate,
      available,
      sortOrder: Number(sortOrder),
      onlineAvailable: online,
      description: description.trim(),
      allergens,
    };
    try {
      if (savedId.current) await api.updateProduct(savedId.current, data);
      else savedId.current = (await api.createProduct(data)).id;
    } catch (err) {
      if (err instanceof ApiError && err.status === 400 && /al[eé]rgenos/i.test(err.message)) {
        setAllergenError(true);
        throw new Error(ALLERGENS_MISSING);
      }
      throw err;
    }
    try {
      if (photo.kind === "new") await api.uploadProductImage(savedId.current, photo.base64);
      if (photo.kind === "remove" && product?.imageId) await api.deleteProductImage(savedId.current);
    } catch (err) {
      onSaved();
      throw new Error(`El producto se ha guardado, pero no la foto: ${(err as Error).message}`);
    }
    toast(product ? "Producto guardado" : "Producto creado");
    onSaved();
  }

  return (
    <FormModal title={product ? "Editar producto" : "Nuevo producto"} onSubmit={save} onClose={onClose} wide>
      <div className="form-grid compact">
        <label className="span-2">
          Nombre
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} autoFocus />
        </label>
        <label>
          Precio (€)
          <input
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            inputMode="decimal"
            pattern="\d+([.,]\d{1,2})?"
            title="Número con hasta dos decimales, por ejemplo 2,50"
            placeholder="0,00"
            required
          />
        </label>
        <label>
          IVA (incluido en el precio)
          <select value={taxRate} onChange={(e) => setTaxRate(Number(e.target.value) as TaxRate)}>
            {TAX_RATES.map((r) => (
              <option key={r} value={r}>
                {r} %{r === 10 ? " — hostelería" : ""}
                {r === 21 ? " — general" : ""}
              </option>
            ))}
          </select>
        </label>
        <label>
          Familia
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Orden
          <input
            type="number"
            min={0}
            max={10000}
            step={1}
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value)}
            required
          />
        </label>
      </div>
      <label className="checkbox">
        <input type="checkbox" checked={available} onChange={(e) => setAvailable(e.target.checked)} />
        Disponible para vender
      </label>

      <fieldset className="sub-fieldset">
        <legend>Carta online</legend>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={online}
            onChange={(e) => {
              setOnline(e.target.checked);
              setAllergenError(false);
            }}
          />
          Vender online (pedidos para recoger)
        </label>
        <label>
          Descripción
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={300}
            rows={2}
            placeholder="Ingredientes, tamaño de la ración…"
            aria-describedby="product-description-count"
          />
          <span className="hint" id="product-description-count">
            Se ve en la carta online. {description.length}/300
          </span>
        </label>

        <div className="photo-field">
          <div className="photo-preview">
            {currentImage ? <img src={currentImage} alt={`Foto de ${name || "el producto"}`} /> : <span>Sin foto</span>}
          </div>
          <div className="photo-actions">
            <span className="field-label">Foto</span>
            <div className="row-actions start">
              <button type="button" className="btn small" onClick={() => fileRef.current?.click()} disabled={preparing}>
                {preparing ? "Preparando…" : currentImage ? "Cambiar foto" : "Subir foto"}
              </button>
              {currentImage && (
                <button
                  type="button"
                  className="btn small danger"
                  onClick={() => setPhoto(product?.imageId ? { kind: "remove" } : { kind: "keep" })}
                >
                  Quitar foto
                </button>
              )}
              {photo.kind !== "keep" && (
                <button type="button" className="btn small ghost" onClick={() => setPhoto({ kind: "keep" })}>
                  Deshacer
                </button>
              )}
            </div>
            <span className="hint">
              {photo.kind === "new"
                ? "Foto nueva: se sube al guardar."
                : photo.kind === "remove"
                  ? "La foto se quitará al guardar."
                  : "JPG, PNG o WebP. Se reduce automáticamente."}
            </span>
            {photoError && (
              <span className="error small" role="alert">
                {photoError}
              </span>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={onFile}
            aria-label="Elegir foto del producto"
          />
        </div>

        <fieldset
          className={`allergens${allergenError ? " invalid" : ""}`}
          aria-invalid={allergenError}
          aria-describedby="allergens-status"
        >
          <legend>Alérgenos</legend>
          <p id="allergens-status" className={`small ${allergens === null ? "warn-text" : "ok-text"}`}>
            {allergens === null
              ? "Sin declarar: no se puede vender online hasta que los indiques."
              : noneDeclared
                ? "Declarado: no contiene ninguno de los 14 alérgenos."
                : `Declarado: contiene ${allergens.length === 1 ? "1 alérgeno" : `${allergens.length} alérgenos`}.`}
          </p>
          <div className="allergen-grid">
            {ALLERGENS.map((a) => (
              <label key={a.code} className="checkbox">
                <input
                  type="checkbox"
                  checked={allergens?.includes(a.code) ?? false}
                  onChange={(e) => toggleAllergen(a.code, e.target.checked)}
                />
                {a.label}
              </label>
            ))}
          </div>
          <label className="checkbox none-option">
            <input
              type="checkbox"
              checked={noneDeclared}
              onChange={(e) => {
                setAllergenError(false);
                setAllergens(e.target.checked ? [] : null);
              }}
            />
            No contiene ninguno de los 14 alérgenos
          </label>
        </fieldset>
      </fieldset>
    </FormModal>
  );
}
