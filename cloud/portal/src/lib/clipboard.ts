import { toast } from "./notify";

/** Copia al portapapeles y avisa. Sin la API moderna (http sin TLS), con el método antiguo. */
export async function copyText(text: string, done = "Copiado al portapapeles") {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    if (!ok) {
      toast("No se ha podido copiar: selecciónalo y cópialo a mano", "error");
      return;
    }
  }
  toast(done);
}
