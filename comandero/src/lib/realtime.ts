import { io } from "socket.io-client";
import { getSession } from "./session";

const EVENTS = ["table:updated", "order:updated", "order:sent", "order:closed", "config:updated", "payment:online"];

/**
 * Avisos en directo del TPV: ante cualquiera, la pantalla vuelve a pedir el
 * estado. Varios seguidos (un cobro dispara tres) se agrupan en una recarga.
 */
export function subscribeRealtime(onChange: () => void): () => void {
  const { serverUrl } = getSession();
  if (!serverUrl) return () => {};
  const socket = io(`${serverUrl}/realtime`, { transports: ["websocket"] });
  let timer: ReturnType<typeof setTimeout> | null = null;
  const fire = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(onChange, 250);
  };
  for (const e of EVENTS) socket.on(e, fire);
  // Lo que pasó mientras estábamos desconectados se pierde: al volver, recarga
  socket.io.on("reconnect", fire);
  return () => {
    if (timer) clearTimeout(timer);
    socket.disconnect();
  };
}
