import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import type { User } from "../types";

// Sesión guardada en el móvil: servidor del local, token del camarero e
// identificador de este móvil (para la licencia de comandero; se crea al
// instalar y no usa ningún identificador del sistema).

export interface Session {
  serverUrl: string;
  token: string | null;
  user: User | null;
  deviceId: string;
}

const KEYS = { serverUrl: "server_url", token: "token", user: "user", deviceId: "device_id" };

let current: Session = { serverUrl: "", token: null, user: null, deviceId: "" };

export function getSession() {
  return current;
}

export async function loadSession(): Promise<Session> {
  const [serverUrl, token, user, deviceId] = await Promise.all(
    [KEYS.serverUrl, KEYS.token, KEYS.user, KEYS.deviceId].map((k) => AsyncStorage.getItem(k)),
  );
  let id = deviceId;
  if (!id) {
    id = Crypto.randomUUID();
    await AsyncStorage.setItem(KEYS.deviceId, id);
  }
  current = {
    serverUrl: serverUrl ?? "",
    token,
    user: user ? (JSON.parse(user) as User) : null,
    deviceId: id,
  };
  return current;
}

/** «192.168.1.10» → «http://192.168.1.10:4000» (el puerto del TPV por defecto) */
export function normalizeServerUrl(input: string) {
  const m = /^(https?:\/\/)?([^/:\s]+)(:\d+)?\/?$/i.exec(input.trim());
  if (!m) return input.trim();
  return `${(m[1] ?? "http://").toLowerCase()}${m[2]}${m[3] ?? ":4000"}`;
}

export async function saveServerUrl(serverUrl: string) {
  current = { ...current, serverUrl };
  await AsyncStorage.setItem(KEYS.serverUrl, serverUrl);
}

export async function saveLogin(token: string, user: User) {
  current = { ...current, token, user };
  await AsyncStorage.multiSet([
    [KEYS.token, token],
    [KEYS.user, JSON.stringify(user)],
  ]);
}

export async function clearLogin() {
  current = { ...current, token: null, user: null };
  await AsyncStorage.multiRemove([KEYS.token, KEYS.user]);
}
