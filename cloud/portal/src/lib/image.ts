/** Lee un archivo como data: (la política de seguridad del portal no permite blob: en imágenes). */
export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("No se ha podido leer el archivo"));
    reader.readAsDataURL(file);
  });
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("No se ha podido leer la imagen"));
    img.src = src;
  });
}

/** Lo que admite el servidor por foto, ya decodificada */
const MAX_PHOTO_BYTES = 800_000;
export const PHOTO_MAX_SIDE = 1000;

/**
 * Prepara la foto de un producto para la carta online: la reduce a 1000 px
 * como mucho por lado, pone la transparencia sobre blanco y la pasa a JPEG.
 * Si aun así ocupa demasiado, baja la calidad.
 */
export async function preparePhoto(file: File): Promise<{ base64: string; dataUrl: string }> {
  if (!/^image\/(jpeg|png|webp|gif|avif|heic|heif|bmp)$/.test(file.type)) {
    throw new Error("Elige una foto (JPG, PNG o WebP)");
  }
  if (file.size > 20 * 1024 * 1024) throw new Error("La foto ocupa demasiado (máximo 20 MB)");
  const img = await loadImage(await readFileAsDataUrl(file)).catch(() => {
    throw new Error("No se ha podido abrir la foto. Prueba con un JPG o PNG.");
  });
  const w0 = img.naturalWidth || PHOTO_MAX_SIDE;
  const h0 = img.naturalHeight || PHOTO_MAX_SIDE;
  const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(w0, h0));
  const width = Math.max(1, Math.round(w0 * scale));
  const height = Math.max(1, Math.round(h0 * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, width, height);
  for (const quality of [0.82, 0.7, 0.55, 0.4]) {
    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
    if ((base64.length * 3) / 4 <= MAX_PHOTO_BYTES) return { base64, dataUrl };
  }
  throw new Error("La foto ocupa demasiado incluso reducida. Prueba con otra.");
}
