// api/ical/_lib.js — almacenamiento + lógica compartida del calendario iCal
// Persistencia: Vercel KV (Upstash) si KV_REST_API_URL/KV_REST_API_TOKEN existen.
// Si no, usa memoria + /tmp (modo dev-ephemeral): sirve para probar, pero se
// pierde con el cold start — en producción configurar Vercel KV.

const PROPERTIES = [
    { id: 'loft1', name: 'Loft 1' },
    { id: 'loft2', name: 'Loft 2' }
];

const propId = (id) => PROPERTIES.find((p) => p.id === id);

const K_RES = (pid) => `ical:res:${pid}`;
const K_EXT = (pid) => `ical:ext:${pid}`;
const K_INQ = 'inquiries';   // consultas del formulario de contacto
const K_PROMO = 'promos';    // códigos de descuento / tarifas especiales

// ---------- almacenamiento ----------
let kv = null;
let devStore = null;

function getKv() {
    // Acepta KV_REST_API_URL/TOKEN (Vercel) o UPSTASH_REDIS_REST_URL/TOKEN (Upstash)
    const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
    if (url && token && !kv) {
        try {
            const { createClient } = require('@vercel/kv');
            kv = createClient({ url, token });
        } catch (e) {
            kv = null;
        }
    }
    return kv;
}

function getDevStore() {
    if (!devStore) {
        devStore = { data: null };
        try {
            const fs = require('fs');
            if (fs.existsSync('/tmp/ical-store.json')) {
                devStore.data = JSON.parse(fs.readFileSync('/tmp/ical-store.json', 'utf8'));
            }
        } catch (e) { /* ignorar */ }
        if (!devStore.data) devStore.data = { reservations: {}, external: {} };
        if (!devStore.data.promos) devStore.data.promos = [];
        if (!devStore.data.inquiries) devStore.data.inquiries = [];
    }
    return devStore;
}

const storageMode = () => (getKv() ? 'vercel-kv' : 'dev-ephemeral');

async function loadReservations(pid) {
    const k = getKv();
    if (k) {
        const raw = await k.get(K_RES(pid));
        return Array.isArray(raw) ? raw : [];
    }
    return getDevStore().data.reservations[pid] || [];
}

async function saveReservations(pid, list) {
    const k = getKv();
    if (k) return k.set(K_RES(pid), list);
    const ds = getDevStore();
    ds.data.reservations[pid] = list;
    try {
        require('fs').writeFileSync('/tmp/ical-store.json', JSON.stringify(ds.data));
    } catch (e) { /* ignorar */ }
}

async function loadExternal(pid) {
    const k = getKv();
    if (k) {
        const raw = await k.get(K_EXT(pid));
        return Array.isArray(raw) ? raw : [];
    }
    return getDevStore().data.external[pid] || [];
}

async function saveExternal(pid, list) {
    const k = getKv();
    if (k) return k.set(K_EXT(pid), list);
    const ds = getDevStore();
    ds.data.external[pid] = list;
    try {
        require('fs').writeFileSync('/tmp/ical-store.json', JSON.stringify(ds.data));
    } catch (e) { /* ignorar */ }
}

// ---------- consultas del formulario de contacto ----------
// Se guardan siempre (nunca se pierden) y el panel admin las muestra.
async function loadInquiries() {
    const k = getKv();
    if (k) {
        const raw = await k.get(K_INQ);
        return Array.isArray(raw) ? raw : [];
    }
    return getDevStore().data.inquiries || [];
}

async function saveInquiries(list) {
    const k = getKv();
    if (k) return k.set(K_INQ, list);
    const ds = getDevStore();
    ds.data.inquiries = list;
    try {
        require('fs').writeFileSync('/tmp/ical-store.json', JSON.stringify(ds.data));
    } catch (e) { /* ignorar */ }
}

// Guarda una consulta (máx. 300, las más recientes primero)
async function addInquiry(fields) {
    const list = await loadInquiries();
    const item = {
        id: 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        createdAt: new Date().toISOString(),
        sentBy: fields.sentBy || null,   // 'resend' | 'formsubmit' | null (no se pudo enviar)
        nombre: String(fields.nombre || '').slice(0, 120),
        email: String(fields.email || '').slice(0, 120),
        telefono: String(fields.telefono || '').slice(0, 40),
        fechas: String(fields.fechas || '').slice(0, 120),
        huespedes: String(fields.huespedes || '').slice(0, 20),
        mensaje: String(fields.mensaje || '').slice(0, 2000)
    };
    list.unshift(item);
    await saveInquiries(list.slice(0, 300));
    return item;
}

// ---------- códigos de descuento / tarifas especiales ----------
// Un código fija un PRECIO POR NOCHE (más bajo que la tarifa pública) para una
// reserva concreta. Puede ser de un solo uso y/o tener fecha de vencimiento.

async function loadPromos() {
    const k = getKv();
    if (k) {
        const raw = await k.get(K_PROMO);
        return Array.isArray(raw) ? raw : [];
    }
    return getDevStore().data.promos || [];
}

async function savePromos(list) {
    const k = getKv();
    if (k) return k.set(K_PROMO, list);
    const ds = getDevStore();
    ds.data.promos = list;
    try {
        require('fs').writeFileSync('/tmp/ical-store.json', JSON.stringify(ds.data));
    } catch (e) { /* ignorar */ }
}

// Normaliza el código: sin espacios, en mayúsculas (para que el huésped pueda
// escribirlo de cualquier forma: "maite10", "Maite 10" o "MAITE10").
const normCode = (c) => String(c || '').trim().toUpperCase().replace(/[\s-]+/g, '').slice(0, 24);

// Valida un código contra la fecha de hoy.
// Devuelve { ok: true, promo } o { ok: false, error: 'not_found'|'used'|'expired' }
async function validatePromo(code) {
    const wanted = normCode(code);
    if (!wanted) return { ok: false, error: 'not_found' };
    const list = await loadPromos();
    const promo = list.find((p) => normCode(p.code) === wanted);
    if (!promo) return { ok: false, error: 'not_found' };
    if (promo.active === false) return { ok: false, error: 'not_found' };
    if (promo.singleUse !== false && promo.usedAt) return { ok: false, error: 'used' };
    if (promo.expiresAt) {
        const hoy = new Date().toISOString().slice(0, 10);
        if (norm(promo.expiresAt) < hoy) return { ok: false, error: 'expired' };
    }
    return { ok: true, promo };
}

// Marca un código como usado (para los de un solo uso).
async function consumePromo(code, reservation) {
    const wanted = normCode(code);
    const list = await loadPromos();
    let tocado = null;
    for (const p of list) {
        if (normCode(p.code) === wanted) {
            p.usedAt = new Date().toISOString();
            p.usedIn = reservation || null;
            tocado = p;
        }
    }
    if (tocado) await savePromos(list);
    return tocado;
}

async function addPromo(fields) {
    const list = await loadPromos();
    const code = normCode(fields.code);
    if (!code) return { error: 'invalid_code' };
    if (list.some((p) => normCode(p.code) === code)) return { error: 'duplicate' };
    const rate = Number(fields.rate);
    if (!Number.isFinite(rate) || rate <= 0) return { error: 'invalid_rate' };
    const esDescuento = fields.kind === 'discount';
    const item = {
        code,
        kind: esDescuento ? 'discount' : 'rate',  // 'rate' = precio por noche · 'discount' = cupón en $
        rate: Math.round(rate * 100) / 100,     // precio por noche o monto del descuento, en USD
        flat: esDescuento ? false : fields.flat !== false,   // solo aplica al tipo 'rate'
        maxGuests: (() => {
            const m = Number(fields.maxGuests);
            return Number.isFinite(m) && m >= 1 && m <= 5 ? Math.floor(m) : null;
        })(),
        note: String(fields.note || '').slice(0, 160),  // a quién se le ofreció
        guestName: String(fields.guestName || '').slice(0, 80),
        guestEmail: String(fields.guestEmail || '').slice(0, 120),
        singleUse: fields.singleUse !== false,
        expiresAt: fields.expiresAt ? norm(fields.expiresAt) : null,
        active: true,
        createdAt: new Date().toISOString(),
        usedAt: null,
        usedIn: null
    };
    list.unshift(item);
    await savePromos(list);
    return { ok: true, promo: item };
}

async function deletePromo(code) {
    const wanted = normCode(code);
    const list = await loadPromos();
    const queda = list.filter((p) => normCode(p.code) !== wanted);
    if (queda.length === list.length) return { error: 'not_found' };
    await savePromos(queda);
    return { ok: true };
}

// Activa o desactiva un código sin borrarlo
async function togglePromo(code, active) {
    const wanted = normCode(code);
    const list = await loadPromos();
    let tocado = null;
    for (const p of list) {
        if (normCode(p.code) === wanted) { p.active = active !== false; tocado = p; }
    }
    if (tocado) await savePromos(list);
    return tocado ? { ok: true, promo: tocado } : { error: 'not_found' };
}

// ---------- fechas y disponibilidad ----------
const dayMs = 86400000;
const norm = (s) => String(s).slice(0, 10);

// rangos bloqueados de una propiedad: reservas propias + eventos importados
async function availability(pid) {
    const ranges = [];
    for (const r of await loadReservations(pid)) {
        // Las canceladas NO ocupan: las fechas vuelven a estar a la venta.
        if (r.cancelledAt) continue;
        ranges.push({ checkIn: norm(r.checkIn), checkOut: norm(r.checkOut) });
    }
    for (const ext of await loadExternal(pid)) {
        for (const ev of (ext.events || [])) {
            ranges.push({ checkIn: norm(ev.checkIn), checkOut: norm(ev.checkOut) });
        }
    }
    return ranges;
}

async function isBlocked(pid, checkIn, checkOut) {
    const aIn = Date.parse(checkIn);
    const aOut = Date.parse(checkOut);
    if (!Number.isFinite(aIn) || !Number.isFinite(aOut) || aOut <= aIn) return true;
    for (const r of await availability(pid)) {
        const bIn = Date.parse(r.checkIn);
        const bOut = Date.parse(r.checkOut);
        if (aIn < bOut && bIn < aOut) return true; // solapamiento de noches
    }
    return false;
}

// ---- Noches huérfanas ------------------------------------------------------
// Una noche huérfana es UNA sola noche disponible entre dos periodos ocupados
// (la noche anterior y la siguiente están bloqueadas). Solo esas se pueden
// reservar 1 noche aunque el mínimo general sea mayor.
const dayIso = (t) => new Date(t).toISOString().slice(0, 10);

// ¿La noche que empieza en `nightIso` está libre en esa propiedad?
function nightFree(ranges, nightIso) {
    const t = Date.parse(nightIso + 'T00:00:00Z');
    for (const r of ranges) {
        const bIn = Date.parse(r.checkIn + 'T00:00:00Z');
        const bOut = Date.parse(r.checkOut + 'T00:00:00Z');
        if (t >= bIn && t < bOut) return false; // dentro de un bloqueo
    }
    return true;
}

// Lista de noches huérfanas de una propiedad (una noche libre con ambas vecinas ocupadas)
function orphanNightsFromRanges(ranges, fromIso, toIso) {
    const result = [];
    if (!ranges || !ranges.length) return result;
    // Rango de fechas a explorar: desde la primera a la última fecha bloqueada (+/- 1 día)
    let min = Infinity;
    let max = -Infinity;
    for (const r of ranges) {
        min = Math.min(min, Date.parse(r.checkIn + 'T00:00:00Z'));
        max = Math.max(max, Date.parse(r.checkOut + 'T00:00:00Z'));
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) return result;
    const start = Math.max(min - dayMs, fromIso ? Date.parse(fromIso + 'T00:00:00Z') : min - dayMs);
    const end = Math.min(max + dayMs, toIso ? Date.parse(toIso + 'T00:00:00Z') : max + dayMs);
    for (let t = start; t <= end; t += dayMs) {
        const s = dayIso(t);
        const prev = dayIso(t - dayMs);
        const next = dayIso(t + dayMs);
        if (nightFree(ranges, s) && !nightFree(ranges, prev) && !nightFree(ranges, next)) {
            result.push(s);
        }
    }
    return result;
}

// Noches huérfanas de una propiedad (consultando su disponibilidad real)
async function orphanNights(pid) {
    const ranges = await availability(pid);
    return orphanNightsFromRanges(ranges);
}

// ¿El rango pedido es exactamente una noche huérfana? (1 noche, y es huérfana)
async function isOrphanStay(pid, checkIn, checkOut) {
    const aIn = Date.parse(checkIn);
    const aOut = Date.parse(checkOut);
    if (!Number.isFinite(aIn) || !Number.isFinite(aOut)) return false;
    if (Math.round((aOut - aIn) / dayMs) !== 1) return false; // debe ser exactamente 1 noche
    const ranges = await availability(pid);
    const s = norm(checkIn);
    return nightFree(ranges, s) && !nightFree(ranges, dayIso(aIn - dayMs)) && !nightFree(ranges, dayIso(aIn + dayMs));
}

// registra una reserva (sin validar solapamiento: el guardián es create-order)
async function recordReservation({ propertyId, checkIn, checkOut, guest, adults, name, email, phone, children, freeChildren, childAges, promo, breakfast, amount, currency, orderId, estimated, source }) {
    const prop = propId(propertyId);
    if (!prop) return { error: 'invalid_property' };
    const inMs = Date.parse(checkIn);
    const outMs = Date.parse(checkOut);
    if (!Number.isFinite(inMs) || !Number.isFinite(outMs) || outMs <= inMs) return { error: 'invalid_dates' };
    if ((outMs - inMs) / dayMs > 90) return { error: 'too_long' };
    const list = await loadReservations(propertyId);
    const uid = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const kids = Number.isFinite(Number(children)) ? Math.max(0, Math.floor(Number(children))) : 0;
    const ages = Array.isArray(childAges) ? childAges.map((a) => Number(a)).filter((a) => Number.isFinite(a) && a >= 0 && a <= 17).map((a) => Math.floor(a)) : [];
    // Si no llegan edades pero sí conteos, se reconstruye el recuento de gratis
    const kidsFree = Number.isFinite(Number(freeChildren))
        ? Math.max(0, Math.floor(Number(freeChildren)))
        : ages.filter((a) => a <= 2).length;
    list.push({
        uid,
        checkIn: norm(checkIn),
        checkOut: norm(checkOut),
        guest: String(guest || '').slice(0, 80),
        // adultos: número de adultos (se guarda aparte para mostrar el desglose correcto)
        adults: Number.isFinite(Number(adults)) ? Math.max(1, Math.floor(Number(adults))) : null,
        name: String(name || '').slice(0, 80),
        email: String(email || '').slice(0, 120),
        phone: String(phone || '').slice(0, 30),
        children: kids,           // niños de 3+ años (pagan como una persona)
        freeChildren: kidsFree,   // niños de 2 años o menos (gratis)
        childAges: ages,          // edades declaradas
        promo: String(promo || '').slice(0, 24),   // código promocional usado, si lo hubo
        breakfast: Boolean(breakfast),
        // Importe realmente cobrado en PayPal (para poder validar la reserva después)
        amount: Number.isFinite(Number(amount)) ? Math.round(Number(amount) * 100) / 100 : null,
        currency: String(currency || 'USD').slice(0, 8),
        orderId: String(orderId || '').slice(0, 40),
        // true cuando el desglose se reconstruyó a partir del importe cobrado
        estimated: Boolean(estimated),
        source: source === 'web' ? 'web' : 'manual',
        createdAt: new Date().toISOString()
    });
    await saveReservations(propertyId, list);
    return { ok: true, uid };
}

// Guarda el resultado de los envíos de correo de una reserva (diagnóstico en el panel)
async function markNotify(propertyId, uid, notify) {
    if (!propId(propertyId) || !uid) return { error: 'invalid' };
    const list = await loadReservations(propertyId);
    const item = list.find((r) => r.uid === uid);
    if (!item) return { error: 'not_found' };
    item.notify = notify;
    await saveReservations(propertyId, list);
    return { ok: true };
}

// Corrige los datos de una reserva ya guardada (para arreglar registros
// antiguos o incompletos). Solo actualiza los campos que se envíen.
// `opts.evitarSolapes` bloquea el cambio de fechas si chocan con otra reserva
// o con un calendario externo (Booking/Airbnb/Expedia).
async function updateReservation(propertyId, uid, cambios, opts) {
    if (!propId(propertyId) || !uid) return { error: 'invalid' };
    const list = await loadReservations(propertyId);
    const item = list.find((r) => r.uid === uid);
    if (!item) return { error: 'not_found' };

    // --- Fechas (con comprobación de disponibilidad) ---
    if (cambios.checkIn !== undefined || cambios.checkOut !== undefined) {
        const nuevoIn = norm(cambios.checkIn !== undefined ? cambios.checkIn : item.checkIn);
        const nuevoOut = norm(cambios.checkOut !== undefined ? cambios.checkOut : item.checkOut);
        const inMs = Date.parse(nuevoIn);
        const outMs = Date.parse(nuevoOut);
        if (!Number.isFinite(inMs) || !Number.isFinite(outMs) || outMs <= inMs) {
            return { error: 'invalid_dates' };
        }
        if ((outMs - inMs) / dayMs > 90) return { error: 'too_long' };

        if (opts && opts.evitarSolapes) {
            // Se ignoran las reservas externas del propio rango: se comprueba
            // contra las OTRAS reservas y contra los calendarios importados.
            const otras = list.filter((r) => r.uid !== uid).map((r) => ({ checkIn: norm(r.checkIn), checkOut: norm(r.checkOut) }));
            const externos = await availability(propertyId);
            const solapa = (rango) => {
                const a = Date.parse(rango.checkIn);
                const b = Date.parse(rango.checkOut);
                return inMs < b && outMs > a;   // solapamiento de intervalos
            };
            // Solo se miran los rangos propios (las reservas ya están incluidas
            // en availability con el rango antiguo, por eso se excluye ese rango).
            const propioViejo = { checkIn: norm(item.checkIn), checkOut: norm(item.checkOut) };
            const colisionesExternas = externos.filter((r) => !(r.checkIn === propioViejo.checkIn && r.checkOut === propioViejo.checkOut));
            if (otras.some(solapa) || colisionesExternas.some(solapa)) {
                return { error: 'dates_unavailable' };
            }
        }
        item.checkIn = nuevoIn;
        item.checkOut = nuevoOut;
    }

    if (cambios.adults !== undefined) {
        const n = Number(cambios.adults);
        if (Number.isFinite(n) && n >= 1 && n <= 5) { item.adults = Math.floor(n); item.guest = String(Math.floor(n)); }
        else return { error: 'invalid_adults' };
    }
    if (cambios.childAges !== undefined && Array.isArray(cambios.childAges)) {
        const ages = cambios.childAges.map((a) => Number(a)).filter((a) => Number.isFinite(a) && a >= 0 && a <= 17).map((a) => Math.floor(a));
        if (ages.length > 4) return { error: 'too_many_children' };
        // Cupo: adultos + niños de 3+ no pueden pasar de 5
        const adultos = Number.isFinite(Number(item.adults)) ? Number(item.adults) : (Number(item.guest) || 2);
        const pagan = ages.filter((a) => a > 2).length;
        if (adultos + pagan > 5) return { error: 'too_many_guests' };
        item.childAges = ages;
        item.children = pagan;
        item.freeChildren = ages.filter((a) => a <= 2).length;
    }
    if (cambios.promo !== undefined) item.promo = String(cambios.promo || '').slice(0, 24).toUpperCase();
    if (cambios.amount !== undefined) {
        const n = Number(cambios.amount);
        item.amount = Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
    }
    if (cambios.currency !== undefined) item.currency = String(cambios.currency || 'USD').slice(0, 8);
    if (cambios.orderId !== undefined) item.orderId = String(cambios.orderId || '').slice(0, 40);
    if (cambios.breakfast !== undefined) item.breakfast = cambios.breakfast === true;
    if (cambios.name !== undefined) item.name = String(cambios.name || '').slice(0, 80);
    if (cambios.phone !== undefined) item.phone = String(cambios.phone || '').slice(0, 30);
    if (cambios.email !== undefined) item.email = String(cambios.email || '').slice(0, 120);
    // Al corregir a mano, el desglose deja de ser estimado
    if (cambios.estimated !== undefined) item.estimated = Boolean(cambios.estimated);
    else item.estimated = false;
    // Si el cambio afecta a lo que dice el correo de confirmación, la reserva
    // queda marcada: en el panel aparece "⚠️ reenviar" hasta que se reenvíe.
    // (Antes se editaba la reserva y el huésped se quedaba con datos viejos.)
    const AFECTA_AL_CORREO = ['checkIn', 'checkOut', 'adults', 'childAges', 'breakfast', 'amount', 'name', 'email'];
    if (AFECTA_AL_CORREO.some((k) => cambios[k] !== undefined)) {
        item.emailDesactualizado = true;
        item.history = (item.history || []).concat([{ at: new Date().toISOString(), accion: 'editada' }]).slice(-20);
    }
    // Reenviar el correo limpia el aviso (va después, para que tenga la última palabra)
    if (cambios.emailDesactualizado !== undefined) item.emailDesactualizado = cambios.emailDesactualizado === true;
    item.updatedAt = new Date().toISOString();

    await saveReservations(propertyId, list);
    return { ok: true, reservation: item };
}

// Cancela una reserva SIN borrarla: la marca como cancelada, guarda cuánto se
// devolvió y la saca de la disponibilidad (el .ics y el widget dejan de verla).
// Así se conserva el historial (nombre, importe, nº de orden) por si hay que
// demostrar el reembolso más adelante, cosa que "Borrar" no permite.
async function cancelReservation(propertyId, uid, datos) {
    if (!propId(propertyId) || !uid) return { error: 'invalid' };
    const list = await loadReservations(propertyId);
    const item = list.find((r) => r.uid === uid);
    if (!item) return { error: 'not_found' };
    if (item.cancelledAt) return { error: 'already_cancelled' };

    const devolucion = Number(datos && datos.refundAmount);
    const ahora = new Date().toISOString();
    item.cancelledAt = ahora;
    item.refundAmount = Number.isFinite(devolucion) && devolucion >= 0 ? Math.round(devolucion * 100) / 100 : 0;
    item.refundCurrency = String((datos && datos.refundCurrency) || item.currency || 'USD').slice(0, 8);
    item.cancelReason = String((datos && datos.reason) || '').slice(0, 200);
    item.cancelledBy = String((datos && datos.by) || 'panel').slice(0, 40);
    item.updatedAt = ahora;
    item.history = (item.history || []).concat([{
        at: ahora,
        accion: 'cancelada',
        devuelto: item.refundAmount,
        moneda: item.refundCurrency
    }]).slice(-20);

    await saveReservations(propertyId, list);
    return { ok: true, reservation: item };
}

// Reactiva una reserva cancelada (por si se canceló por error).
async function restoreReservation(propertyId, uid) {
    if (!propId(propertyId) || !uid) return { error: 'invalid' };
    const list = await loadReservations(propertyId);
    const item = list.find((r) => r.uid === uid);
    if (!item) return { error: 'not_found' };
    if (!item.cancelledAt) return { error: 'not_cancelled' };
    item.restoredFrom = item.cancelledAt;
    delete item.cancelledAt;
    item.updatedAt = new Date().toISOString();
    item.history = (item.history || []).concat([{ at: item.updatedAt, accion: 'reactivada' }]).slice(-20);
    await saveReservations(propertyId, list);
    return { ok: true, reservation: item };
}

// Mueve una reserva de un loft a otro: la copia, la guarda en el destino y
// la elimina del origen. Comprueba que las fechas estén libres en el destino
// para no provocar una doble reserva.
async function moveReservation(uid, desdePid, haciaPid, opts) {
    if (!propId(desdePid) || !propId(haciaPid)) return { error: 'invalid_property' };
    if (desdePid === haciaPid) return { error: 'same_property' };

    const origen = await loadReservations(desdePid);
    const item = origen.find((r) => r.uid === uid);
    if (!item) return { error: 'not_found' };

    const checkIn = norm(item.checkIn);
    const checkOut = norm(item.checkOut);
    const inMs = Date.parse(checkIn);
    const outMs = Date.parse(checkOut);

    // ¿Está libre en el loft de destino? (reservas propias + calendarios externos)
    // Con opts.forzar se omite esta comprobación: el dueño asume el riesgo cuando
    // el calendario importado tiene datos erróneos o ya no aplicables.
    let conflicto = null;
    if (!(opts && opts.forzar)) {
        const rangosDestino = await availability(haciaPid);
        conflicto = rangosDestino.find((r) => {
            const a = Date.parse(norm(r.checkIn));
            const b = Date.parse(norm(r.checkOut));
            return inMs < b && outMs > a;
        });
        if (conflicto) return { error: 'dates_unavailable', conflicto: conflicto };
    }

    // Se copia la reserva completa con un uid nuevo y se registra el cambio.
    // El correo del huésped decía el loft ANTIGUO: se marca para reenviar.
    const destino = await loadReservations(haciaPid);
    const nueva = Object.assign({}, item, {
        uid: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
        movedFrom: desdePid,
        movedAt: new Date().toISOString(),
        emailDesactualizado: true,
        history: (item.history || []).concat([{ at: new Date().toISOString(), accion: 'movida', desde: desdePid, hacia: haciaPid }]).slice(-20)
    });
    destino.push(nueva);
    await saveReservations(haciaPid, destino);
    await saveReservations(desdePid, origen.filter((r) => r.uid !== uid));
    return { ok: true, reservation: nueva, desde: desdePid, hacia: haciaPid };
}

// ---------- utilidades HTTP ----------
function readBody(req) {
    if (req.body && typeof req.body === 'object' && Object.keys(req.body).length) {
        return Promise.resolve(req.body);
    }
    return new Promise((resolve) => {
        let data = '';
        req.on('data', (c) => { data += c; });
        req.on('end', () => {
            try { resolve(data ? JSON.parse(data) : {}); }
            catch (e) { resolve({}); }
        });
    });
}

// PIN de administración (env ADMIN_PIN; valor por defecto documentado)
const adminPinOk = (req) => {
    const pin = process.env.ADMIN_PIN || 'maite-admin-2026';
    const sent = req.headers['x-admin-pin'] || req.query.pin;
    return typeof sent === 'string' && sent === pin;
};

const hostUrl = (req) => `https://${req.headers.host || 'xn--cabaaslamaite-lkb.com'}`;

module.exports = {
    PROPERTIES,
    propId,
    storageMode,
    loadReservations,
    saveReservations,
    loadExternal,
    saveExternal,
    availability,
    isBlocked,
    loadInquiries,
    addInquiry,
    loadPromos,
    addPromo,
    validatePromo,
    consumePromo,
    deletePromo,
    togglePromo,
    normCode,
    orphanNights,
    orphanNightsFromRanges,
    isOrphanStay,
    recordReservation,
    updateReservation,
    moveReservation,
    cancelReservation,
    restoreReservation,
    markNotify,
    readBody,
    adminPinOk,
    hostUrl,
    dayMs,
    norm
};
