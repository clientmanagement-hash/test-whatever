# AGENTS.md — Cabañas La Maite (`pagina-realestate`)

Sitio oficial de **Cabañas La Maite**, Playa Sámara (Nicoya, Guanacaste, Costa Rica): web estática bilingüe + funciones serverless de Vercel con **reserva directa y pago PayPal**, **calendario iCal anti-overbooking** y **panel de administración**. Sin build ni framework: HTML5 + CSS3 + JS vanilla (ES6) y Node CommonJS en `api/`.

**Jerarquía de fuentes:** este archivo → el código → `docs/handoff/HANDOFF.md` (traspaso histórico; útil, pero **desactualizado**, ver §11) → `llms.txt` (datos públicos del negocio). Si algo contradice al repo, **manda el repo**.

---

## 1. Estado verificado (2026-12-07)

- **Producción:** `https://www.cabanaslamaite.com` en Vercel, PayPal en **`live`** (cobra de verdad), Resend activo y almacenamiento KV persistente. **No hacer pruebas de pago ni de reservas reales en producción.**
- **Repo limpio y sincronizado** con `origin/main` (`919e130`, 7 dic 2026). Ojo: otra computadora/agente ha empujado hoy (tarifas por loft); hacer **`git fetch`** antes de empezar. Cada push a `main` **despliega producción**.
- **12 funciones serverless** en `api/` = límite del plan Hobby. **No se puede añadir ninguna más** (§6).
- `contenido/`, `docs/*.docx`, `.reasonix/`, `.env*` están **fuera de git a propósito**.
- El dueño escribe mezclado español/inglés: **responder en el idioma de su último mensaje**; código, comentarios y commits en **español**.

---

## 2. Reglas de oro

1. **No tocar `contenido/`** (originales del cliente) ni `docs/*.docx` (credenciales). **No abrir ni citar credenciales.**
2. **Nunca** commitear secretos, `.env*`, `.DS_Store` ni logs; **nunca imprimir claves ni el PIN**.
3. **No inventar datos del negocio** (distancias, valoración, precios, políticas): usar `llms.txt`/`HANDOFF.md` o preguntar.
4. **Los precios cambian seguido y se cobran de verdad:** no modificarlos sin confirmación explícita (§5).
5. Cambios **pequeños, verificados y reversibles**. Nada de refactors masivos ni renombres (SEO y feeds de Booking/Airbnb/Expedia dependen de las URLs).
6. **No añadir endpoints** (límite 12), ni dependencias, ni framework, ni build. `api/` debe seguir en **CommonJS**.
7. Todo texto visible nuevo debe existir en **ES (HTML) y EN (diccionario i18n)**.
8. **No desplegar** ni ejecutar pagos/correos reales sin autorización explícita del dueño.
9. Mantener el estilo visual: verde bosque + arena, Roboto, tono sobrio y playero.
10. Si algo falla, **no maquillar el resultado**: reportar el error, el archivo y la línea.

---

## 3. Entorno de esta computadora (macOS + DSH)

Verificado el 2026-12-07 (12:05): **Xcode Command Line Tools ya está instalado** → `git 2.39.5` (`/usr/bin/git`) y `python3 3.9.6` funcionan. Siguen **sin estar** `node`, `npm` y `vercel` en el PATH; para eso usar los binarios de DSH:

```bash
NODE="$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node"   # v24.21.0
PY="$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/bin/python3" # Python 3.12 (recomendado para los chequeos)
PNPM="$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/pnpm/bin/pnpm.mjs" # v11.28.5
```

Si cambian, redescubrirlas con `load_workspace_dependencies` (herramienta de DSH).

**Consecuencias:**

- **GitHub autenticado:** `gh 2.106.1` (Homebrew, `/opt/homebrew/bin/gh`) es el credential helper de git (ruta absoluta, funciona sin el PATH de Homebrew). Sesión `clientmanagement-hash`, con permiso de escritura; `git push` verificado con `--dry-run`. Homebrew **no** instaló `node`/`npm`.
- **No hay `node_modules` ni `.env`:** `/api/*` **no corre en local**. La lógica pura se prueba con `require` (§12), pero PayPal/Resend/KV solo en un Preview de Vercel.
- **Preview estático:** `"$PY" -m http.server 8000` sirve el sitio; `/api/*` falla y el widget muestra avisos sin bloquear fechas. Es la degradación esperada.
- **Sin navegador automatizado:** validar con `curl`, lectura de código y §12; los cambios visuales los confirma el dueño.
- **`@vercel/kv` no instalado:** `_lib.js` cae en `dev-ephemeral` (no persiste). Normal fuera de Vercel.

---

## 4. Mapa del proyecto

| Ruta | Qué es |
|---|---|
| `index.html` | Portada: hero, stats, lofts con carrusel, galería, desayuno, paella, ubicación, reserva, footer (~712 líneas) |
| `loft-1.html` / `loft-2.html` | Detalle de cada loft; CTA a `index.html?loft=loft1\|loft2#reservar` |
| `hospedaje-samara.html` | Página SEO "Hospedaje en Sámara" |
| `preguntas-frecuentes.html` | FAQ (20 `<details>`) |
| `politicas.html` | Políticas y condiciones; su contenido se inyecta en el modal del widget |
| `admin.html` | Panel interno con **CSS y JS inline** (no usa `styles.css` ni `script.js`) |
| `styles.css` | Todo el CSS público; tokens `:root`; breakpoints 1024/860/560 |
| `script.js` | Todo el JS público: i18n, menú, carrusel, lightbox, widget, calendario propio, PayPal, modal de políticas |
| `api/` | Funciones serverless CommonJS (§6) |
| `vercel.json` | Cron `0 4 * * *` → `/api/status?task=daily`; `maxDuration` |
| `llms.txt`, `sitemap.xml`, `robots.txt` | SEO/IA; `robots.txt` bloquea `/admin.html` y `/api/` |
| `img/` | `hero.jpg`, `logo.png`, `favicon.png`, `loft1/`, `loft2/gallery/`, `gallery/` |
| `contenido/`, `docs/` | Originales del cliente (fuera de git) y traspaso histórico |

---

## 5. Dinero y tarifas (crítico)

**Autoridad del cobro:** `api/paypal/_pricing.js` (`PRICING`). El cliente solo envía `propertyId`, `checkIn`, `checkOut`, `guests`, `breakfast`, `childAges`, `promo`; el servidor recalcula y rechaza importes manipulados.

**Espejo de visualización:** `const BOOKING` en `script.js` (se sobrescribe con `/api/paypal/config`). Si difieren gana el servidor, pero hay que mantenerlos idénticos.

Reglas vigentes (confirmar antes de cambiarlas):

- Tarifa base **2 personas**; 3.ª y 4.ª **+$10 c/u**, 5.ª **+$5**; máximo **5 personas que pagan**.
- Niños **0–2**: gratis y no ocupan cupo; **3+**: pagan y ocupan cupo. Máximo 4 niños.
- **Desayuno $11** por persona que paga y por noche.
- **100 % al reservar**; mínimo 2 noches (1 solo si es noche huérfana); máximo 60.
- Temporadas recurrentes (MM-DD) y `events` con fecha completa (YYYY-MM-DD); los eventos tienen prioridad sobre las temporadas.
- **`propertyEvents` por loft** (`loft1`/`loft2`) tiene la **prioridad más alta**: manda sobre `events` globales y temporadas. Se pasa `opts.propertyId` a `computeBooking`; `rateForDate(date, propertyId)`.
- **Promos:** `discount` resta un monto una vez; si no, fija tarifa/noche (`flat` = sin recargo por personas). Se revalidan en `create-order` y se consumen en `capture-order`.
- Redondeo a 2 decimales; un cupón no puede dejar el total ≤ 0 (`promo_discount_full`).

**Si cambian tarifas, actualizar y verificar (§12):** (1) `_pricing.js`; (2) `BOOKING`; (3) "Desde $110/noche" de las tarjetas (`index.html`); (4) `llms.txt` y `priceRange` del JSON-LD; (5) `politicas.html`/FAQ solo si mencionan importes.

---

## 6. API (Vercel Functions, CommonJS)

| Ruta | Métodos | Auth | Notas |
|---|---|---|---|
| `/api/contact` | POST | pública | Guarda la consulta **siempre**; envía por Resend → FormSubmit |
| `/api/status` | GET | PIN o Bearer cron | `?notify=1` avisa fallos; `?task=daily` refresca calendarios |
| `/api/paypal/config` | GET | pública | Client ID público, entorno, moneda y `PRICING` |
| `/api/paypal/create-order` | POST | pública | Recalcula precio, promo y disponibilidad → 409 `dates_unavailable` |
| `/api/paypal/capture-order` | POST | pública | Cobra, **guarda la reserva antes de los correos**, envía confirmaciones |
| `/api/paypal/test-email` | POST | PIN | Correo de prueba al dueño |
| `/api/ical/admin` | GET/POST/DELETE | PIN (salvo público) | `?public=1` disponibilidad; `?promo=` valida código; `?action=` gestiona |
| `/api/ical/reservations` | POST/DELETE | **sin PIN ⚠️** | Crear/borrar reserva manual; validación anti doble reserva |
| `/api/ical/external` | POST | **sin PIN ⚠️** | Importa un `.ics` (el servidor descarga la URL → posible SSRF) |
| `/api/ical/external/[id]` | POST/DELETE | **sin PIN ⚠️** | Refrescar / quitar calendario importado |
| `/api/ical/external/refresh-all` | POST | Bearer `CRON_SECRET` **o** PIN | Refrescar todos |
| `/api/ical/property/[propertyId]` | GET | pública | Feed `.ics` (`loft1`, `loft2`) |

- **Límite 12 funciones (plan Hobby):** al superarlo Vercel **ignora las funciones nuevas** (404 silencioso). Contar con `find api -name "*.js" ! -name "_*" | wc -l` (debe dar 12). Si hace falta una ruta, **consolidar** con query (`?action=`, `?task=`, `?public=1`). Los `_*.js` no se publican.
- **No existe `/api/ical/availability`** (el HANDOFF lo menciona mal): el widget usa **`/api/ical/admin?public=1`**.
- Acciones del panel: `create`, `delete`, `toggle`, `update-reservation`, `cancel-reservation`, `restore-reservation`, `move-reservation`, `reenviar-correo`, `aviso-correo`, `consume-promo`.

---

## 7. i18n (ES/EN)

- **Español = HTML**; el inglés vive en `I18N.en` (~446 claves) en `script.js`.
- Atributos: `data-i18n` (texto), `data-i18n-html` (HTML interno), `data-i18n-attr="attr:clave"` (varios con `;`).
- Textos dinámicos se re-traducen con `registerDynamic(fn)`; `applyLang()` los ejecuta antes de traducir el DOM.
- Idioma inicial: `localStorage['maite-lang']` → `navigator.language` (no español ⇒ inglés). Botones ES/EN en el menú.
- **Regla:** toda clave usada debe existir y toda clave nueva debe usarse (§12.2). Fechas del calendario se localizan.

---

## 8. Widget de reserva y calendario propio

IDs clave: `direct-loft`, `direct-guests`, `direct-children`, `direct-child-ages`, `direct-adults-val`, `direct-kids-val`, `direct-guest-total`, `direct-in/out`, `direct-in-field/out-field`, `direct-breakfast`, `direct-name/phone/email`, `direct-promo`, `direct-rate/nights/total/deposit`, `direct-pay-status`, `paypal-hosted-container`.

- El widget está dentro de `if (directLoft && directGuests && directIn && directOut)`; en páginas sin widget **no debe romper** (`script.js` se carga en todas).
- **Calendario propio** en `position: fixed` porque la tarjeta tiene `overflow: hidden`. Dos fases (entrada → salida), días bloqueados deshabilitados, respeta mínimo de noches, cierra con clic fuera/`Esc`/scroll/resize.
- **Noches huérfanas:** 1 noche libre aislada se puede reservar con 1 noche (`isOrphanNight` front, `isOrphanStay` servidor).
- La salida **puede coincidir** con el check-in de otra reserva; no puede solaparse por noches.
- Antes de crear la orden se exige **nombre** y **email válido**; `lastBooking` es lo que va a `create-order` y `capture-order`.
- `updateDirect` debe coincidir con el servidor: personas, niños, desayuno, promo y descuento.
- El modal de políticas hace `fetch('politicas.html')`; si falla, muestra enlace de respaldo.
- Sin backend, `loadAvailability()` falla en silencio: **no** convertirlo en error visible.

---

## 9. iCal, almacenamiento y panel admin

- **Almacenamiento** (`api/ical/_lib.js`): `@vercel/kv` con `KV_REST_API_URL/TOKEN` **o** `UPSTASH_REDIS_REST_URL/TOKEN`. Sin env → `dev-ephemeral` (memoria + `/tmp`, no persiste).
- Bloqueos: **reservas propias** (`ical:res:loft1|loft2`) + **calendarios externos** (`ical:ext:...`, solo eventos futuros).
- `availability()` devuelve rangos; `orphanNightsFromRanges()` detecta huérfanas. Anti doble reserva en `create-order` (409) y `reservations`.
- **Panel** (`admin.html`): PIN `X-Admin-Pin` (`ADMIN_PIN`; si falta, hay un PIN por defecto **débil**). Muestra almacenamiento, salud, consultas, promos, reservas (editar/cancelar/mover/restaurar/reenviar) y calendarios externos.
- **Cancelar no borra:** pasa a "Reservas canceladas" con importe devuelto (sugiere importe − 6 %), libera fechas y se puede restaurar.
- **Feeds:** `https://www.cabanaslamaite.com/api/ical/property/loft1` y `.../loft2`.
- **Cron:** 04:00 → `/api/status?task=daily`. Sin `CRON_SECRET` no se autentica: refrescar a mano desde el panel (≈1 vez/semana).

---

## 10. Correos

- **Resend** es el canal principal (`RESEND_API_KEY`, opcional `RESEND_FROM`); **FormSubmit** queda como respaldo del formulario.
- FormSubmit exige `Origin`/`Referer` del dominio y el navegador no puede fijarlos → **todo envío va desde el servidor**.
- Destino del dueño: `NOTIFY_EMAIL` (por defecto `cabanaslamaite@gmail.com`).
- `capture-order`: aviso al dueño (tabla con loft, fechas, noches, huéspedes, desayuno, importe real, orden, promo) + confirmación bilingüe al huésped (logo adjunto si está). Devuelve `correoHuesped`; si falla, el front avisa con `aviso-correo`.
- Guardar la reserva ocurre **antes** de los correos: un fallo de correo no debe perder cobro ni reserva. No duplicar envíos (usar `reenviar-correo`).

---

## 11. Dónde el HANDOFF está desactualizado (verificado)

- No existe `/api/ical/availability`; es **`/api/ical/admin?public=1`**.
- El cron apunta a **`/api/status?task=daily`**, no a `refresh-all` (que sigue existiendo para uso manual).
- Ya existen: **promos**, **edades de niños** (gratis ≤2), **cancelar/restaurar/mover**, **consultas guardadas**, **desayuno**, **paella**, **FAQ**, **`hospedaje-samara.html`**, **`llms.txt`**, **Resend** (FormSubmit de respaldo).
- El panel calcula la devolución sugerida y conserva reservas canceladas.
- Sigue habiendo 12 funciones, pero **ya no queda margen**.
- 3 canales externos (Booking, Airbnb, Expedia) importados; el feed de la web ya está pegado en las 3 plataformas.
- Se añadieron **tarifas por loft** (`propertyEvents`) el 7 dic 2026 (mandan sobre Navidad y temporadas; sincronizadas en `_pricing.js`, cobro, captura y `script.js`).

---

## 12. Verificación obligatoria antes de dar algo por terminado

Desde la raíz del repo. Si un comando falla, **no continuar**: corregir y repetir.

```bash
NODE="$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node"
PY="$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/bin/python3"
```

**12.1 Sintaxis de todo el JS (incluido el inline de `admin.html`):**

```bash
for f in script.js $(find api -name '*.js' | sort); do "$NODE" --check "$f" || echo "FALLO $f"; done
"$PY" -c "import re;open('/tmp/admin-inline.js','w').write(re.search(r'<script>(.*?)</script>',open('admin.html').read(),re.S).group(1))" && "$NODE" --check /tmp/admin-inline.js
```

**12.2 Claves i18n usadas vs existentes (debe imprimir `missing: []`):**

```bash
"$PY" - <<'EOF'
import re
js=open('script.js').read()
d=set(re.findall(r"'([^']+)':\s*'", js.split('const I18N = {')[1].split('\n};')[0]))
u=set()
for f in ['index.html','loft-1.html','loft-2.html','politicas.html','preguntas-frecuentes.html','hospedaje-samara.html']:
    s=open(f).read()
    u|=set(re.findall(r'data-i18n(?:-html)?="([^"]+)"', s))
    for m in re.findall(r'data-i18n-attr="([^"]+)"', s):
        for p in m.split(';'):
            if ':' in p: u.add(p.split(':')[1])
print('claves:',len(d),'usadas:',len(u),'missing:',sorted(k for k in u if k not in d))
EOF
```

**12.3 HTML bien formado y recursos existentes (debe imprimir `ok` y `refs faltantes: []`):**

```bash
"$PY" - <<'EOF'
import re,glob,os
from html.parser import HTMLParser
class P(HTMLParser):
    def __init__(s): super().__init__(); s.st=[]; s.err=[]
    def handle_starttag(s,t,a):
        if t not in ('meta','link','img','br','hr','input','source','area','base','col','embed','param','track','wbr'): s.st.append(t)
    def handle_endtag(s,t):
        if t in ('meta','link','img','br','hr','input'): return
        if s.st and s.st[-1]==t: s.st.pop()
        elif t in s.st:
            while s.st and s.st[-1]!=t: s.err.append('sin cerrar '+s.st.pop())
            s.st.pop()
        else: s.err.append('suelto '+t)
miss=[]
for f in sorted(glob.glob('*.html')):
    p=P(); p.feed(open(f).read())
    print(f,'ok' if not p.err and not p.st else (p.err[:3],p.st[:3]))
    for m in re.findall(r'(?:src|href)="([^"]+)"',open(f).read()):
        if m.startswith(('http','#','mailto:','tel:','/api','data:')): continue
        path=m.split('#')[0].split('?')[0]
        if path and not os.path.exists(path): miss.append((f,m))
print('refs faltantes:',miss or '[]')
EOF
```

**12.4 Paridad de precios frontend ↔ servidor (debe imprimir `campos: ok | seasons: true | events: true | propertyEvents: true`):**

```bash
"$NODE" -e '
const fs=require("fs");const src=fs.readFileSync("script.js","utf8");
const m=src.match(/const BOOKING = \{[\s\S]*?\n\};/);
const B=eval("("+m[0].replace("const BOOKING = ","").replace(/;\s*$/,"")+")");
const {PRICING:P}=require("./api/paypal/_pricing");
const keys=["currency","baseGuests","minNights","maxNights","maxGuests","extraGuestFee","extraGuestFee5","depositPct"];
const d=keys.filter(k=>JSON.stringify(B[k])!==JSON.stringify(P[k]));
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
console.log("campos:",d.length?d:"ok","| seasons:",eq(B.seasons,P.seasons),"| events:",eq(B.events,P.events),"| propertyEvents:",eq(B.propertyEvents,P.propertyEvents));
'
```

**12.5 Humo de precios (sin red ni producción):**

```bash
"$NODE" -e '
const {computeBooking}=require("./api/paypal/_pricing");
const t=(a,b,g,br)=>computeBooking(a,b,g,br,{});
console.log("2 noches/2 pax:",t("2027-02-10","2027-02-12",2,false).total,"| noches:",t("2027-02-10","2027-02-12",2,false).nights);
console.log("min 1 noche:",t("2027-02-10","2027-02-11",2,false).error);
console.log("6 personas:",t("2027-02-10","2027-02-12",6,false).error);
console.log("2 niños <=2:",computeBooking("2027-02-10","2027-02-12",2,false,{childAges:[1,2]}).guests);
'
```

Esperado: total = noches × tarifa vigente; `min_nights` y `too_many_guests` en los casos límite (los importes cambian con las tarifas).

**12.6 Límite de funciones y humo público (solo lectura, sin PIN):**

```bash
find api -name "*.js" ! -name "_*" | wc -l
curl -s -o /dev/null -w "home %{http_code}\n" https://www.cabanaslamaite.com/
curl -s "https://www.cabanaslamaite.com/api/ical/admin?public=1" | head -c 120; echo
```

---

## 13. Flujo de trabajo con DSH

1. **Leer** este archivo y la zona concreta del código antes de editar; no asumir.
2. **Planear** en pasos pequeños. Si toca precios, textos legales o flujo de pago, **confirmar con el dueño** antes de escribir.
3. **Editar** con cambios mínimos y estilo existente (4 espacios, comentarios en español).
4. **Verificar** con §12 y, si aplica, `curl` a endpoints públicos.
5. **Reportar**: qué cambió (archivo:línea), qué se verificó, qué queda pendiente y qué debe revisar el dueño.
6. **Git:** `git fetch` al empezar; `git add <archivos>` explícitos, commit en español y `git status` limpio. **Push solo cuando el dueño lo autorice**: `push` a `main` despliega producción.
7. **Nunca** merge, deploy, pagos de prueba ni cambios en Vercel sin autorización.

---

## 14. Trampas conocidas

- **`git add -A` ya borró archivos por error** (7 dic: `admin.html`, 2 fotos y un `.rtf` de `contenido/`). Usar **rutas explícitas** y revisar `git status` + `git diff --cached` antes de commitear. `contenido/` está en `.gitignore`, pero un archivo ya versionado sigue rastreado.
- **Límite 12 funciones:** una función nueva da 404 en producción sin error de build. Consolidar.
- **CommonJS obligatorio** en `api/`; ESM cuelga las funciones (timeout).
- `.reveal` empieza invisible: si el JS falla, la página se ve "vacía". Revisar consola antes de tocar CSS.
- El calendario se recorta con `position: absolute` (la tarjeta tiene `overflow: hidden`).
- `script.js` va en todas las páginas: cualquier selector nulo debe estar guardado.
- Precios duplicados (`_pricing.js` y `BOOKING`): olvidar uno desincroniza cobro y vista.
- `admin.html` no comparte CSS/JS: estilos y lógica son inline.
- FormSubmit sin `Origin`/`Referer` responde "open this page through a web server".
- El chequeo de llaves con regex da falsos positivos: usar `node --check` (12.1).
- **`/api/ical/reservations` y `/api/ical/external*` no validan PIN** (posible abuso/SSRF). No ampliar esa superficie; si el dueño pide endurecerla, hacerlo con cuidado y avisar del impacto en el panel.
- `contenido/` tiene espacios y mayúsculas; no mover ni renombrar imágenes publicadas.
- No commitear `.DS_Store` (macOS lo genera al navegar carpetas).

---

## 15. Pendientes y decisiones abiertas (no cambiar por iniciativa propia)

- **PIN del panel:** el dueño decidió mantener el valor por defecto; cambiarlo es solo `ADMIN_PIN` en Vercel.
- **`CRON_SECRET`:** opcional por decisión del dueño; sin él, refrescar a mano.
- **Fotos en alta resolución:** pendiente de que el dueño entregue nuevas.
- **Git:** instalado el 7 dic (Xcode CLT, `git 2.39.5`); no reinstalar ni tocar credenciales. El repo también se edita desde otra computadora: sincronizar antes de trabajar.
- **Precios de fin de año:** 24 dic–10 ene pueden estar ocupados; las tarifas ya están cargadas.
- **Expedia:** su export trae muchos bloqueos de 1 noche; es esperado.

---

## 16. Definición de terminado

- [ ] Cambio limitado a lo pedido; sin refactors colaterales.
- [ ] `node --check` OK en todos los `.js` y en el inline de `admin.html`.
- [ ] i18n sin faltantes; textos nuevos en ES **y** EN.
- [ ] HTML bien formado y recursos existentes.
- [ ] Precios frontend == servidor (si se tocó dinero).
- [ ] Siguen siendo 12 funciones.
- [ ] `git status` y `git diff --cached` revisados: solo los archivos previstos (sin `.DS_Store` ni `contenido/`).
- [ ] Resumen al dueño con archivos, verificaciones, riesgos y commit sugerido.
