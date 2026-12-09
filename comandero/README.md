# Comandero (Android e iPhone)

App de los camareros: mesas en directo, comandas, envío a cocina/barra y
cobro en la mesa (total, por partes, a partes iguales o eligiendo artículos;
efectivo con cambio o tarjeta; ticket por email). Habla con el **TPV del
local** (`server/`) por la WiFi del restaurante, no con la nube.

Hecha con [Expo](https://expo.dev) (React Native, SDK 58): el mismo código
para Android e iOS, y para probar basta la app **Expo Go**.

## Probar con Expo Go

1. Instala **Expo Go** en el móvil (Google Play / App Store).
2. Arranca el TPV (`server/` o la app de escritorio) y anota su dirección:
   la app de escritorio la muestra, por ejemplo `http://192.168.1.10:4000`.
3. En tu ordenador, en la misma WiFi que el móvil:

   ```bash
   cd comandero
   npm install
   npx expo start
   ```

4. Escanea el QR que sale en la terminal: con la cámara en iPhone, desde
   Expo Go en Android.
5. En la app, pon la dirección del TPV y el PIN de un camarero.

`npm run web` abre la misma app en el navegador (útil para probar sin móvil).

## Publicarla para los restaurantes

Expo Go es para desarrollo: los restaurantes necesitan la app instalada.
Se compila en la nube con EAS (no hace falta Mac ni Android Studio):

```bash
npm install -g eas-cli
eas login                                   # cuenta gratuita de Expo
eas build -p android --profile preview      # APK para instalar directamente
eas build -p android --profile production   # para Google Play (AAB)
eas build -p ios --profile production       # para App Store / TestFlight
eas submit -p ios                           # la sube a App Store Connect
```

- **Android**: el APK de `preview` se instala directamente en los móviles
  del local. Para Google Play hace falta una cuenta de desarrollador.
- **iOS**: hace falta una cuenta de Apple Developer. EAS crea los
  certificados; la app se reparte por TestFlight o App Store.
- Antes de publicar, cambia en `app.json` el identificador
  (`com.tpv.comandero` en `ios.bundleIdentifier` y `android.package`) por el
  de tu empresa, y los iconos de `assets/`.

`app.json` ya permite hablar con el TPV por `http` dentro de la red local
(`usesCleartextTraffic` en Android, `NSAllowsLocalNetworking` y el permiso
de red local en iOS).

## Licencia de comandero

Cada móvil manda un identificador propio (se crea al instalar la app) y su
modelo. El TPV solo deja entrar a los comanderos contratados; si el
encargado desactiva un móvil en el TPV («Comanderos») o se queda sin
licencia, la app vuelve a la entrada con el motivo. Detalle en
[`ARCHITECTURE.md`](../ARCHITECTURE.md#servicios-contratados-módulos).

## Código

| Archivo | Qué hace |
|---|---|
| `App.tsx` | Navegación (entrada → mesas → comanda) y fin de sesión |
| `src/lib/api.ts` | API del TPV, cabeceras de licencia, errores en castellano |
| `src/lib/realtime.ts` | Avisos en directo del TPV (Socket.IO) |
| `src/lib/session.ts` | Servidor, sesión e identificador del móvil (AsyncStorage) |
| `src/lib/items.ts` | Agrupar artículos para cobrar por artículos |
| `src/screens/` | Entrada, mesas, comanda y cobro |

```bash
npm run typecheck   # TypeScript
npm run doctor      # dependencias compatibles con la SDK de Expo
```
