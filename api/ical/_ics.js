// api/ical/_ics.js — generar y parsear iCalendar (RFC 5545)

const icsEscape = (s) => String(s).replace(/[\\;,]/g, (m) => '\\' + m).replace(/\r?\n/g, '\\n');

const fmtDate = (d) => d.toISOString().slice(0, 10).replace(/-/g, ''); // Date → YYYYMMDD (UTC)

const nowStamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); // YYYYMMDDTHHMMSSZ

// Genera el feed .ics de una propiedad con sus reservas (una VEVENT por reserva,
// DTEND = día de salida; el formato all-day lo aceptan Airbnb, Booking y Expedia).
// `domain` es el host desde el que se sirve (ej. cabañaslamaite.com) y se usa en UID/descripción.
function buildCalendar({ property, reservations, domain }) {
    const host = (domain || 'xn--cabaaslamaite-lkb.com').replace(/^www\./, '');
    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Cabanas La Maite//Calendario iCal//ES',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'X-WR-CALNAME:' + icsEscape(property.name + ' · Cabañas La Maite'),
        'X-WR-CALDESC:' + icsEscape('Noches reservadas directamente en ' + host)
    ];
    for (const r of reservations || []) {
        const inD = new Date(String(r.checkIn).slice(0, 10) + 'T00:00:00Z');
        const outD = new Date(String(r.checkOut).slice(0, 10) + 'T00:00:00Z');
        if (!Number.isFinite(inD.getTime()) || !Number.isFinite(outD.getTime()) || outD <= inD) continue;
        lines.push(
            'BEGIN:VEVENT',
            'UID:' + icsEscape(r.uid) + '@' + host,
            'DTSTAMP:' + nowStamp(),
            'DTSTART;VALUE=DATE:' + fmtDate(inD),
            'DTEND;VALUE=DATE:' + fmtDate(outD),
            'SUMMARY:' + icsEscape('Reservado'),
            'TRANSP:TRANSPARENT',
            'END:VEVENT'
        );
    }
    lines.push('END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
}

// Parsea un texto .ics externo (Airbnb/Booking/Expedia) → [{ checkIn, checkOut }]
// Soporta DTSTART/DTEND con VALUE=DATE, VALUE=DATE-TIME y TZID; líneas continuadas.

// Los canales publican en su .ics dos tipos de evento: reservas ("Reserved") y
// CIERRES DE INVENTARIO ("Unavailable on Expedia", "CLOSED - Not available" de
// Booking, "Not available" de Airbnb).
//
// DECISIÓN: los cierres también ocupan la noche. El calendario de la web debe
// reflejar lo que los canales venden Y lo que tienen cerrado, para no ofrecer
// una noche que Booking/Airbnb/Expedia no tienen disponible (p. ej. Expedia
// cierra todo mayo-diciembre 2027 y la web debe mostrarlo igual).
// Si algún día se prefiere que la web venda esas fechas por su cuenta (porque
// el canal las cierra solo por falta de tarifas y no porque estén ocupadas),
// basta con poner RESPETAR_CIERRES_DE_CANALES = false.
const RESPETAR_CIERRES_DE_CANALES = true;
const esCierreDeCanal = (summary) => /(unavailable|not available|closed)/i.test(String(summary || '').trim());

function parseIcs(text) {
    const unfolded = String(text).replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
    const events = [];
    let cur = null;
    const push = () => {
        if (cur && cur.checkIn) events.push(cur);
    };
    for (const raw of unfolded.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line) continue;
        if (line === 'BEGIN:VEVENT') { cur = { checkIn: null, checkOut: null, summary: '' }; continue; }
        if (line === 'END:VEVENT') { push(); cur = null; continue; }
        if (!cur) continue;
        const idx = line.indexOf(':');
        if (idx < 0) continue;
        const name = line.slice(0, idx).toUpperCase();
        const value = line.slice(idx + 1);
        const datePart = (v) => {
            const m = (v.match(/\d{8}/) || [])[0];
            return m ? m.slice(0, 4) + '-' + m.slice(4, 6) + '-' + m.slice(6, 8) : null;
        };
        if (name.startsWith('DTSTART')) cur.checkIn = datePart(value);
        if (name.startsWith('DTEND')) cur.checkOut = datePart(value);
        if (name.startsWith('SUMMARY')) cur.summary = value;
    }
    push();
    return events
        .filter((e) => (RESPETAR_CIERRES_DE_CANALES ? true : !esCierreDeCanal(e.summary)))
        .map((e) => {
            let out = e.checkOut;
            if (!out && e.checkIn) {
                const d = new Date(e.checkIn + 'T00:00:00Z');
                d.setUTCDate(d.getUTCDate() + 1);
                out = d.toISOString().slice(0, 10);
            }
            return { checkIn: e.checkIn, checkOut: out };
        })
        .filter((e) => e.checkIn && e.checkOut && Date.parse(e.checkOut) > Date.parse(e.checkIn));
}

module.exports = { buildCalendar, parseIcs };
