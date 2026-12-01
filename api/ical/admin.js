// GET /api/ical/admin — datos del panel de administración (requiere PIN)
// Header: X-Admin-Pin (o ?pin=). PIN = env ADMIN_PIN o el valor por defecto.
//
// También sirve la disponibilidad pública para el widget con ?public=1
// (rangos bloqueados + noches huérfanas), para no usar dos funciones serverless.
const { PROPERTIES, storageMode, loadReservations, loadExternal, availability, orphanNightsFromRanges, loadInquiries, adminPinOk, hostUrl, loadPromos, addPromo, deletePromo, togglePromo, validatePromo, normCode, readBody, updateReservation, consumePromo, markNotify, moveReservation, cancelReservation, restoreReservation } = require('./_lib');
const { PRICING } = require('../paypal/_pricing');

// Añade a cada reserva el desglose de huéspedes y los totales del panel.
// Los registros antiguos (antes de guardar adults/childAges) se muestran
// con la información disponible, sin inventar datos.
function conDesglose(r) {
    const adultos = Number.isFinite(Number(r.adults))
        ? Math.max(1, Math.floor(Number(r.adults)))
        : (Number.isFinite(Number(r.guest)) ? Math.max(1, Math.floor(Number(r.guest))) : null);
    const edades = Array.isArray(r.childAges) ? r.childAges.map(Number).filter((a) => Number.isFinite(a)) : [];
    const gratis = Number.isFinite(Number(r.freeChildren)) ? Math.floor(Number(r.freeChildren)) : edades.filter((a) => a <= PRICING.childFreeMaxAge).length;
    const pagan = Number.isFinite(Number(r.children)) ? Math.floor(Number(r.children)) : edades.filter((a) => a > PRICING.childFreeMaxAge).length;
    // Personas que ocupan cupo y se cobran: adultos + niños de 3+ años
    const personasQuePagan = adultos !== null ? (adultos + pagan) : null;
    return Object.assign({}, r, {
        breakdown: {
            adults: adultos,
            freeChildren: gratis,
            payingChildren: pagan,
            childAges: edades,
            totalPeople: adultos !== null ? (adultos + gratis + pagan) : null,
            payingPeople: personasQuePagan,
            hasDetail: edades.length > 0 || Number.isFinite(Number(r.adults))
        },
        amount: Number.isFinite(Number(r.amount)) ? Number(r.amount) : null,
        currency: r.currency || null,
        orderId: r.orderId || null,
        // Aviso para el panel: reserva sin datos completos (registros antiguos
        // anteriores a que se guardaran las edades y el importe).
        incompleta: !(Number.isFinite(Number(r.amount)) && (Number.isFinite(Number(r.adults)) || edades.length > 0)),
        estimated: Boolean(r.estimated)
    });
}

module.exports = async function handler(req, res) {
    // Modo público: validar un código promocional desde el widget (sin PIN).
    // No expone nada más que si el código es válido y su tarifa por noche.
    if (req.query && req.query.promo) {
        const v = await validatePromo(String(req.query.promo));
        res.setHeader('Cache-Control', 'no-store');
        if (!v.ok) return res.status(200).json({ valid: false, error: v.error });
        return res.status(200).json({
            valid: true,
            code: v.promo.code,
            kind: v.promo.kind === 'discount' ? 'discount' : 'rate',
            rate: v.promo.rate,
            flat: v.promo.flat !== false,
            maxGuests: v.promo.maxGuests || null,
            note: v.promo.note || ''
        });
    }

    // Modo público: solo disponibilidad (lo consume el widget de reserva)
    const esPublico = req.query && (req.query.public === '1' || req.query.public === 'true');
    if (esPublico) {
        const out = { updatedAt: new Date().toISOString(), properties: {} };
        for (const p of PROPERTIES) {
            const blocked = await availability(p.id);
            out.properties[p.id] = {
                name: p.name,
                blocked,
                orphanNights: orphanNightsFromRanges(blocked)
            };
        }
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).json(out);
    }

    if (!adminPinOk(req)) return res.status(401).json({ error: 'unauthorized' });

    // Acciones de gestión de códigos promocionales (crear / borrar / activar)
    const metodo = String(req.method || 'GET').toUpperCase();
    if (metodo === 'POST' || metodo === 'DELETE') {
        let body = {};
        try { body = await readBody(req); } catch (e) { body = {}; }
        const accion = String(req.query.action || body.action || (metodo === 'DELETE' ? 'delete' : 'create'));

        if (accion === 'create') {
            const r = await addPromo({
                code: body.code,
                kind: body.kind,
                rate: body.rate,
                flat: body.flat,
                maxGuests: body.maxGuests,
                note: body.note,
                guestName: body.guestName,
                guestEmail: body.guestEmail,
                singleUse: body.singleUse,
                expiresAt: body.expiresAt
            });
            if (r.error) return res.status(400).json({ error: r.error });
            return res.status(200).json({ ok: true, promo: r.promo });
        }
        if (accion === 'delete') {
            const r = await deletePromo(body.code || req.query.code);
            if (r.error) return res.status(404).json({ error: r.error });
            return res.status(200).json({ ok: true });
        }
        if (accion === 'toggle') {
            const r = await togglePromo(body.code || req.query.code, body.active);
            if (r.error) return res.status(404).json({ error: r.error });
            return res.status(200).json({ ok: true, promo: r.promo });
        }
        if (accion === 'update-reservation') {
            const r = await updateReservation(body.propertyId, body.uid, {
                checkIn: body.checkIn,
                checkOut: body.checkOut,
                adults: body.adults,
                childAges: body.childAges,
                promo: body.promo,
                amount: body.amount,
                currency: body.currency,
                orderId: body.orderId,
                breakfast: body.breakfast,
                name: body.name,
                phone: body.phone,
                email: body.email
            }, { evitarSolapes: true });
            if (r.error) return res.status(400).json({ error: r.error });
            return res.status(200).json({ ok: true, reservation: r.reservation });
        }
        // Cancela una reserva sin borrarla (conserva el historial y el reembolso)
        if (accion === 'cancel-reservation') {
            const r = await cancelReservation(
                String(body.propertyId || req.query.propertyId || ''),
                String(body.uid || req.query.uid || ''),
                {
                    refundAmount: body.refundAmount,
                    refundCurrency: body.refundCurrency,
                    reason: body.reason,
                    by: 'panel'
                }
            );
            if (r.error) return res.status(400).json({ error: r.error });
            return res.status(200).json({ ok: true, reservation: r.reservation });
        }

        // Reactiva una reserva cancelada por error
        if (accion === 'restore-reservation') {
            const r = await restoreReservation(
                String(body.propertyId || req.query.propertyId || ''),
                String(body.uid || req.query.uid || '')
            );
            if (r.error) return res.status(400).json({ error: r.error });
            return res.status(200).json({ ok: true, reservation: r.reservation });
        }

        // Mueve una reserva a otro loft (cambia de calendario)
        if (accion === 'move-reservation') {
            const r = await moveReservation(
                String(body.uid || ''),
                String(body.propertyId || ''),
                String(body.targetPropertyId || ''),
                { forzar: body.forzar === true }
            );
            if (r.error) return res.status(400).json({ error: r.error, conflicto: r.conflicto || null });
            return res.status(200).json({ ok: true, reservation: r.reservation, desde: r.desde, hacia: r.hacia, forzado: body.forzar === true });
        }
        // Reenvía el correo de confirmación al huésped de una reserva concreta.
        // Es la red de seguridad cuando el envío automático no llegó a completarse.
        if (accion === 'reenviar-correo') {
            const pid = String(body.propertyId || req.query.propertyId || '');
            const uid = String(body.uid || req.query.uid || '');
            const list = await loadReservations(pid);
            const res0 = list.find((r) => r.uid === uid);
            if (!res0) return res.status(404).json({ error: 'reservation_not_found' });
            if (!res0.email) return res.status(400).json({ error: 'sin_email' });
            try {
                const { sendGuestConfirmation } = require('../paypal/capture-order');
                const env = await sendGuestConfirmation({
                    propertyId: pid,
                    to: res0.email,
                    name: res0.name,
                    checkIn: res0.checkIn,
                    checkOut: res0.checkOut,
                    adults: res0.adults || Number(res0.guest) || 2,
                    childAges: res0.childAges || [],
                    breakfast: res0.breakfast === true,
                    amount: res0.amount,
                    currency: res0.currency || 'USD',
                    orderId: res0.orderId || ''
                });
                const notify = Object.assign({}, res0.notify || {});
                notify.guest = env && env.ok ? ('aceptado:' + res0.email) : ('omitido:' + ((env && env.motivo) || 'desconocido'));
                if (env && env.id) notify.guestId = env.id;
                notify.guestReenviado = new Date().toISOString();
                await markNotify(pid, uid, notify);
                // Al reenviar, el correo vuelve a coincidir con la reserva
                if (env && env.ok) await updateReservation(pid, uid, { emailDesactualizado: false });
                return res.status(200).json({ ok: Boolean(env && env.ok), resultado: notify.guest, id: (env && env.id) || null });
            } catch (e) {
                return res.status(502).json({ error: String((e && e.message) || e).slice(0, 160) });
            }
        }

        // Aviso al dueño de que un correo al huésped no se envió (lo llama el
        // navegador tras el pago). Evita que un huésped se quede sin confirmación
        // sin que nadie lo note.
        if (accion === 'aviso-correo') {
            const apiKey = process.env.RESEND_API_KEY;
            if (!apiKey) return res.status(200).json({ ok: false, motivo: 'sin_resend' });
            const destino = process.env.NOTIFY_EMAIL || 'cabanaslamaite@gmail.com';
            try {
                await fetch('https://api.resend.com/emails', {
                    method: 'POST',
                    headers: { 'Authorization': 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        from: process.env.RESEND_FROM || 'Cabañas La Maite <onboarding@resend.dev>',
                        to: [destino],
                        subject: '⚠️ Una reserva quedó sin correo de confirmación',
                        html: '<p>El correo de confirmación al huésped <b>no se envió</b> en la reserva ' + String(body.uid || '') + ' (' + String(body.propertyId || '') + ').</p>'
                            + '<p>Motivo: <code>' + String(body.estado || 'desconocido') + '</code></p>'
                            + '<p>Entra al panel y usa el botón <b>Reenviar correo</b> en esa reserva.</p>'
                    })
                });
                return res.status(200).json({ ok: true });
            } catch (e) {
                return res.status(200).json({ ok: false });
            }
        }

        if (accion === 'consume-promo') {            const r = await consumePromo(String(body.code || req.query.code), body.usedIn || { manual: true });
            if (!r) return res.status(404).json({ error: 'not_found' });
            return res.status(200).json({ ok: true, promo: r });
        }
        return res.status(400).json({ error: 'unknown_action' });
    }

    // Diagnóstico de almacenamiento (sin exponer valores secretos)
    let kvDiag = { url: false, token: false, package: 'no-intentado' };
    try {
        const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
        const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
        kvDiag = { url: Boolean(url), token: Boolean(token), package: 'no' };
        require('@vercel/kv');
        kvDiag.package = 'ok';
    } catch (e) {
        kvDiag.package = 'error: ' + String((e && e.message) || e).slice(0, 80);
    }

    const properties = [];
    for (const p of PROPERTIES) {
        const blocked = await availability(p.id);
        const todas = (await loadReservations(p.id)).map(conDesglose);
        properties.push({
            id: p.id,
            name: p.name,
            exportUrl: `${hostUrl(req)}/api/ical/property/${p.id}`,
            // Activas y canceladas por separado: las canceladas se conservan
            // como historial pero ya no ocupan fechas.
            reservations: todas.filter((r) => !r.cancelledAt),
            cancelled: todas.filter((r) => r.cancelledAt),
            external: await loadExternal(p.id),
            blocked,
            // Noches huérfanas: 1 noche libre entre dos periodos ocupados (reservables 1 noche)
            orphanNights: orphanNightsFromRanges(blocked)
        });
    }

    res.setHeader('Cache-Control', 'no-store');
    // Consultas del formulario de contacto (las más recientes primero)
    let inquiries = [];
    try {
        inquiries = await loadInquiries();
    } catch (e) { /* si falla, el panel sigue funcionando */ }

    res.status(200).json({
        storage: storageMode(),
        adminPinSet: Boolean(process.env.ADMIN_PIN),
        cronConfigured: Boolean(process.env.CRON_SECRET),
        kv: kvDiag,
        inquiries,
        promos: await loadPromos().catch(() => []),
        properties
    });
};
