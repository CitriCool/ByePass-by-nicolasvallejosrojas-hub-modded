# App Android de ByePass (TWA)

La app Android es la misma web de **byepass.cl** abierta a pantalla completa dentro de Chrome
(una *Trusted Web Activity*). No tiene código propio: cuando se publica un cambio en la web, la app
lo muestra al tiro, sin subir un APK nuevo. Se arma con [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap),
la herramienta de Google para esto.

En esta carpeta va solo la configuración:

| Archivo | Para qué |
|---|---|
| `twa-manifest.json` | Configuración de Bubblewrap: paquete `cl.byepass.app`, dominio, colores, íconos, llave. |
| `assetlinks.plantilla.json` | Modelo del archivo que demuestra que la app y el sitio son del mismo dueño. |
| `.gitignore` | Deja fuera el proyecto Android que genera Bubblewrap, la llave y los APK. |

Para generar `assetlinks.json` con tus huellas está `npm run apk:assetlinks` (ver paso 4).

## Antes de empezar

- La web tiene que estar publicada en **https://byepass.cl** con el `manifest.webmanifest` y los íconos
  de este repo (Bubblewrap los baja desde ahí). Incluye `web/icono-redondo.png`, el logo redondo de la
  pantalla de carga: si no está publicado, `bubblewrap update` falla.
- Node.js 18 o más nuevo, e instalar Bubblewrap una vez: `npm i -g @bubblewrap/cli`.
- La primera vez que corras un comando, Bubblewrap ofrece bajar el JDK 17 y el SDK de Android.
  Acepta las dos cosas. Quedan en `~/.bubblewrap/` (y la ruta en `~/.bubblewrap/config.json`).

## 1. Crear la llave (una sola vez)

La llave firma la app. **La crea y la guarda quien publica en Google Play**, nunca va al repositorio.
Si se pierde, no se puede actualizar la app con la misma ficha de Play (salvo que se use la firma de
apps de Google Play, que es lo recomendado y se activa al subir la primera versión).

Desde esta carpeta (`android/`), con el `keytool` del JDK que bajó Bubblewrap
(`<jdkPath>/bin/keytool`, donde `jdkPath` sale de `~/.bubblewrap/config.json`):

```sh
keytool -genkeypair -v -keystore android.keystore -alias byepass \
  -keyalg RSA -keysize 2048 -validity 10000
```

Pide dos contraseñas y tus datos. Respalda `android.keystore` y las contraseñas en un lugar seguro.
El nombre y el alias tienen que calzar con `signingKey` en `twa-manifest.json`.

## 2. Generar el proyecto y compilar

```sh
cd android
bubblewrap update --skipVersionUpgrade   # arma el proyecto Android desde twa-manifest.json
bubblewrap build                         # pide las contraseñas de la llave
```

Quedan dos archivos firmados:

- `app-release-signed.apk`: para instalar directo en un celular (`adb install app-release-signed.apk`
  o pasándolo al teléfono).
- `app-release-bundle.aab`: el que se sube a Google Play.

## 3. Sacar las huellas SHA-256

- **De tu llave:** `keytool -list -v -keystore android.keystore -alias byepass` y copia la línea `SHA256:`.
- **De Google Play** (si usas la firma de apps de Google, que es lo normal): en Play Console,
  *Prueba y lanzamiento › Integridad de la app › Firma de apps*, copia la huella SHA-256 del
  *certificado de la clave de firma de apps*. Google vuelve a firmar lo que bajan los usuarios con esa
  llave, así que sin esta huella la app de Play mostraría la barra de direcciones.

## 4. Publicar `assetlinks.json` en la web

Desde la raíz del repo, con las dos huellas:

```sh
npm run apk:assetlinks -- AA:BB:...:FF 11:22:...:99 --guardar
```

Eso escribe `web/.well-known/assetlinks.json` (sin `--guardar` solo lo muestra). También puedes copiar
`assetlinks.plantilla.json` a mano y reemplazar las huellas. Después publícalo con la web, de modo que
abra en:

**https://byepass.cl/.well-known/assetlinks.json**

Revisa que:

- Responda 200, sin redirección, y como `application/json`.
- Si el sitio está en **GitHub Pages**, exista un archivo vacío `.nojekyll` en la raíz publicada
  (Jekyll se salta las carpetas que empiezan con punto, como `.well-known`).
- Con la [herramienta de Google](https://developers.google.com/digital-asset-links/tools/generator)
  (dominio `byepass.cl`, paquete `cl.byepass.app`, la huella) salga verde.

Si el archivo falta o la huella no calza, la app igual abre pero con una barra de Chrome arriba.
Ese es el síntoma para volver a este paso.

## 5. Probar en un celular

Instala el APK y revisa: abre sin barra de direcciones, el ícono y el nombre se ven bien, iniciar
sesión (correo y contraseña) funciona, los avisos push llegan (la app los muestra como notificaciones
propias, `enableNotifications: true`), y los enlaces a otros sitios abren en una pestaña de Chrome
encima de la app.

## Actualizar la app

- **Cambios en la web:** no hay que hacer nada, la app los muestra sola.
- **Cambios de nombre, ícono, colores o dominio:** edita `twa-manifest.json` (o el manifiesto de la
  web), corre `bubblewrap update` (sube `appVersionCode` solo) y `bubblewrap build`, y sube el `.aab`
  nuevo a Play. Siempre con la **misma llave**.

## Alternativa sin consola: PWABuilder

En [pwabuilder.com](https://www.pwabuilder.com) se escribe `byepass.cl`, *Package for stores › Android*.
Usa el mismo paquete `cl.byepass.app` y, en *Signing key*, elige *Use mine* con el `android.keystore`
de arriba para no terminar con dos llaves distintas. Entrega un zip con el APK, el AAB y un
`assetlinks.json` listo para subir (paso 4).
