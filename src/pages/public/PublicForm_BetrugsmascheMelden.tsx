import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/DatePicker';
import { IconChevronDown, IconCrosshair, IconLoader2 } from '@tabler/icons-react';
import { GeoMapPicker } from '@/components/GeoMapPicker';
import { lookupKeys } from '@/lib/formatters';

// Empty PROXY_BASE → relative URLs (dashboard and form-proxy share the domain).
const PROXY_BASE = '';
const APP_ID = '6a339bc777c77dc4d61ba838';
const SUBMIT_PATH = `/rest/apps/${APP_ID}/records`;
const ALTCHA_SCRIPT_SRC = 'https://cdn.jsdelivr.net/npm/altcha/dist/altcha.min.js';

async function submitPublicForm(fields: Record<string, unknown>, captchaToken: string) {
  const res = await fetch(`${PROXY_BASE}/api${SUBMIT_PATH}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Captcha-Token': captchaToken,
    },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(err || 'Submission failed');
  }
  return res.json();
}


function cleanFields(fields: Record<string, unknown>): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value == null) continue;
    if (typeof value === 'object' && !Array.isArray(value) && 'key' in (value as any)) {
      cleaned[key] = (value as any).key;
    } else if (Array.isArray(value)) {
      cleaned[key] = value.map(item =>
        typeof item === 'object' && item !== null && 'key' in item ? item.key : item
      );
    } else {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

export default function PublicFormBetrugsmascheMelden() {
  const [fields, setFields] = useState<Record<string, any>>({});
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const captchaRef = useRef<HTMLElement | null>(null);
  const [locating, setLocating] = useState(false);
  const [geoFromPhoto, setGeoFromPhoto] = useState(false);
  const [showCoords, setShowCoords] = useState(false);

  async function geoLocate(fieldKey: string) {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async pos => {
        const { latitude: lat, longitude: long } = pos.coords;
        let info = '';
        try {
          const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${long}&accept-language=de`);
          const data = await res.json();
          info = data.display_name ?? '';
        } catch { /* ignore */ }
        setFields((f: Record<string, any>) => ({ ...f, [fieldKey]: { lat, long, info } }));
        setGeoFromPhoto(false);
        setLocating(false);
      },
      () => setLocating(false)
    );
  }

  function handleMapMove(fieldKey: string, lat: number, lng: number) {
    setFields((f: Record<string, any>) => ({ ...f, [fieldKey]: { ...(f[fieldKey] ?? {}), lat, long: lng } }));
  }

  // Load the ALTCHA web component script once per page.
  useEffect(() => {
    if (document.querySelector(`script[src="${ALTCHA_SCRIPT_SRC}"]`)) return;
    const s = document.createElement('script');
    s.src = ALTCHA_SCRIPT_SRC;
    s.defer = true;
    document.head.appendChild(s);
  }, []);

  useEffect(() => {
    const hash = window.location.hash;
    const qIdx = hash.indexOf('?');
    if (qIdx === -1) return;
    const params = new URLSearchParams(hash.slice(qIdx + 1));
    const prefill: Record<string, any> = {};
    params.forEach((value, key) => { prefill[key] = value; });
    if (Object.keys(prefill).length) setFields(prev => ({ ...prefill, ...prev }));
  }, []);

  function readCaptchaToken(): string | null {
    const el = captchaRef.current as any;
    if (!el) return null;
    return el.value || el.getAttribute('value') || null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const token = readCaptchaToken();
    if (!token) {
      setError('Bitte warte auf die Spam-Prüfung und versuche es erneut.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await submitPublicForm(cleanFields(fields), token);
      setSubmitted(true);
    } catch (err: any) {
      setError(err.message || 'Etwas ist schiefgelaufen. Bitte versuche es erneut.');
    } finally {
      setSubmitting(false);
    }
  }

  if (submitted) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="text-center space-y-4 max-w-md">
          <div className="h-16 w-16 mx-auto rounded-full bg-primary/10 flex items-center justify-center">
            <svg className="h-8 w-8 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h2 className="text-xl font-bold">Vielen Dank!</h2>
          <p className="text-muted-foreground">Deine Eingabe wurde erfolgreich übermittelt.</p>
          <Button variant="outline" className="mt-4" onClick={() => { setSubmitted(false); setFields({}); }}>
            Weitere Eingabe
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-lg">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-foreground">Betrugsmasche melden — Formular</h1>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 bg-card rounded-xl border border-border p-6 shadow-md">
          <div className="space-y-2">
            <Label htmlFor="datum_uhrzeit">Datum und Uhrzeit des Vorfalls</Label>
            <DatePicker
              id="datum_uhrzeit"
              placeholder=""
              mode="datetime"
              value={fields.datum_uhrzeit ?? null}
              onChange={v => setFields(f => ({ ...f, datum_uhrzeit: v ?? undefined }))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ort_vorfall">Ort des Vorfalls</Label>
            <div className="space-y-3">
              <Button type="button" variant="outline" className="w-full" disabled={locating} onClick={() => geoLocate("ort_vorfall")}>
                {locating ? <IconLoader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <IconCrosshair className="h-4 w-4 mr-1.5" />}
                Aktuellen Standort verwenden
              </Button>
              {geoFromPhoto && fields.ort_vorfall && (
                <p className="text-xs text-primary italic">Standort aus Foto übernommen</p>
              )}
              {fields.ort_vorfall?.info && (
                <p className="text-sm text-muted-foreground break-words whitespace-normal">
                  {fields.ort_vorfall.info}
                </p>
              )}
              {fields.ort_vorfall?.lat != null && fields.ort_vorfall?.long != null && (
                <GeoMapPicker
                  lat={fields.ort_vorfall.lat}
                  lng={fields.ort_vorfall.long}
                  onChange={(lat, lng) => handleMapMove("ort_vorfall", lat, lng)}
                />
              )}
              <button type="button" className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors" onClick={() => setShowCoords(v => !v)}>
                {showCoords ? 'Koordinaten verbergen' : 'Koordinaten anzeigen'}
                <IconChevronDown className={`h-3 w-3 transition-transform ${showCoords ? "rotate-180" : ""}`} />
              </button>
              {showCoords && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-xs text-muted-foreground">Breitengrad</Label>
                    <Input type="number" step="any"
                      value={fields.ort_vorfall?.lat ?? ''}
                      onChange={e => {
                        const v = e.target.value;
                        setFields(f => ({ ...f, ort_vorfall: { ...(f.ort_vorfall as any ?? {}), lat: v ? Number(v) : undefined } }));
                      }}
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Längengrad</Label>
                    <Input type="number" step="any"
                      value={fields.ort_vorfall?.long ?? ''}
                      onChange={e => {
                        const v = e.target.value;
                        setFields(f => ({ ...f, ort_vorfall: { ...(f.ort_vorfall as any ?? {}), long: v ? Number(v) : undefined } }));
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="betrugsmaschen">Betrugsmasche(n)</Label>
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="betrugsmaschen_enkeltrick"
                  checked={lookupKeys(fields.betrugsmaschen).includes('enkeltrick')}
                  onCheckedChange={(checked) => {
                    setFields(f => {
                      const current = lookupKeys(f.betrugsmaschen);
                      const next = checked ? [...current, 'enkeltrick'] : current.filter(k => k !== 'enkeltrick');
                      return { ...f, betrugsmaschen: next.length ? next as any : undefined };
                    });
                  }}
                />
                <Label htmlFor="betrugsmaschen_enkeltrick" className="font-normal">Enkeltrick</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="betrugsmaschen_schockanruf"
                  checked={lookupKeys(fields.betrugsmaschen).includes('schockanruf')}
                  onCheckedChange={(checked) => {
                    setFields(f => {
                      const current = lookupKeys(f.betrugsmaschen);
                      const next = checked ? [...current, 'schockanruf'] : current.filter(k => k !== 'schockanruf');
                      return { ...f, betrugsmaschen: next.length ? next as any : undefined };
                    });
                  }}
                />
                <Label htmlFor="betrugsmaschen_schockanruf" className="font-normal">Schockanruf</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="betrugsmaschen_falscher_polizeibeamter"
                  checked={lookupKeys(fields.betrugsmaschen).includes('falscher_polizeibeamter')}
                  onCheckedChange={(checked) => {
                    setFields(f => {
                      const current = lookupKeys(f.betrugsmaschen);
                      const next = checked ? [...current, 'falscher_polizeibeamter'] : current.filter(k => k !== 'falscher_polizeibeamter');
                      return { ...f, betrugsmaschen: next.length ? next as any : undefined };
                    });
                  }}
                />
                <Label htmlFor="betrugsmaschen_falscher_polizeibeamter" className="font-normal">Falscher Polizeibeamter</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="betrugsmaschen_haustuer_handwerker"
                  checked={lookupKeys(fields.betrugsmaschen).includes('haustuer_handwerker')}
                  onCheckedChange={(checked) => {
                    setFields(f => {
                      const current = lookupKeys(f.betrugsmaschen);
                      const next = checked ? [...current, 'haustuer_handwerker'] : current.filter(k => k !== 'haustuer_handwerker');
                      return { ...f, betrugsmaschen: next.length ? next as any : undefined };
                    });
                  }}
                />
                <Label htmlFor="betrugsmaschen_haustuer_handwerker" className="font-normal">Haustürgeschäft / Handwerker-Betrug</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="betrugsmaschen_gewinnversprechen"
                  checked={lookupKeys(fields.betrugsmaschen).includes('gewinnversprechen')}
                  onCheckedChange={(checked) => {
                    setFields(f => {
                      const current = lookupKeys(f.betrugsmaschen);
                      const next = checked ? [...current, 'gewinnversprechen'] : current.filter(k => k !== 'gewinnversprechen');
                      return { ...f, betrugsmaschen: next.length ? next as any : undefined };
                    });
                  }}
                />
                <Label htmlFor="betrugsmaschen_gewinnversprechen" className="font-normal">Gewinnversprechen</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="betrugsmaschen_trickdiebstahl"
                  checked={lookupKeys(fields.betrugsmaschen).includes('trickdiebstahl')}
                  onCheckedChange={(checked) => {
                    setFields(f => {
                      const current = lookupKeys(f.betrugsmaschen);
                      const next = checked ? [...current, 'trickdiebstahl'] : current.filter(k => k !== 'trickdiebstahl');
                      return { ...f, betrugsmaschen: next.length ? next as any : undefined };
                    });
                  }}
                />
                <Label htmlFor="betrugsmaschen_trickdiebstahl" className="font-normal">Trickdiebstahl</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="betrugsmaschen_phishing_online"
                  checked={lookupKeys(fields.betrugsmaschen).includes('phishing_online')}
                  onCheckedChange={(checked) => {
                    setFields(f => {
                      const current = lookupKeys(f.betrugsmaschen);
                      const next = checked ? [...current, 'phishing_online'] : current.filter(k => k !== 'phishing_online');
                      return { ...f, betrugsmaschen: next.length ? next as any : undefined };
                    });
                  }}
                />
                <Label htmlFor="betrugsmaschen_phishing_online" className="font-normal">Phishing / Online-Betrug</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="betrugsmaschen_romance_scam"
                  checked={lookupKeys(fields.betrugsmaschen).includes('romance_scam')}
                  onCheckedChange={(checked) => {
                    setFields(f => {
                      const current = lookupKeys(f.betrugsmaschen);
                      const next = checked ? [...current, 'romance_scam'] : current.filter(k => k !== 'romance_scam');
                      return { ...f, betrugsmaschen: next.length ? next as any : undefined };
                    });
                  }}
                />
                <Label htmlFor="betrugsmaschen_romance_scam" className="font-normal">Liebesbetrug (Romance Scam)</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="betrugsmaschen_falsche_spendensammler"
                  checked={lookupKeys(fields.betrugsmaschen).includes('falsche_spendensammler')}
                  onCheckedChange={(checked) => {
                    setFields(f => {
                      const current = lookupKeys(f.betrugsmaschen);
                      const next = checked ? [...current, 'falsche_spendensammler'] : current.filter(k => k !== 'falsche_spendensammler');
                      return { ...f, betrugsmaschen: next.length ? next as any : undefined };
                    });
                  }}
                />
                <Label htmlFor="betrugsmaschen_falsche_spendensammler" className="font-normal">Falsche Spendensammler</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="betrugsmaschen_sonstiges"
                  checked={lookupKeys(fields.betrugsmaschen).includes('sonstiges')}
                  onCheckedChange={(checked) => {
                    setFields(f => {
                      const current = lookupKeys(f.betrugsmaschen);
                      const next = checked ? [...current, 'sonstiges'] : current.filter(k => k !== 'sonstiges');
                      return { ...f, betrugsmaschen: next.length ? next as any : undefined };
                    });
                  }}
                />
                <Label htmlFor="betrugsmaschen_sonstiges" className="font-normal">Sonstiges</Label>
              </div>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="sonstige_masche">Sonstige Betrugsmasche (falls nicht aufgeführt)</Label>
            <Textarea
              id="sonstige_masche"
              placeholder=""
              value={fields.sonstige_masche ?? ''}
              onChange={e => setFields(f => ({ ...f, sonstige_masche: e.target.value }))}
              rows={3}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="beschreibung">Beschreibung des Vorfalls</Label>
            <Textarea
              id="beschreibung"
              placeholder=""
              value={fields.beschreibung ?? ''}
              onChange={e => setFields(f => ({ ...f, beschreibung: e.target.value }))}
              rows={3}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="fahrzeugkennzeichen">Fahrzeugkennzeichen</Label>
            <Input
              id="fahrzeugkennzeichen"
              placeholder=""
              value={fields.fahrzeugkennzeichen ?? ''}
              onChange={e => setFields(f => ({ ...f, fahrzeugkennzeichen: e.target.value }))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="taeter_beschreibung">Beschreibung der Täter</Label>
            <Textarea
              id="taeter_beschreibung"
              placeholder=""
              value={fields.taeter_beschreibung ?? ''}
              onChange={e => setFields(f => ({ ...f, taeter_beschreibung: e.target.value }))}
              rows={3}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="melder_vorname">Vorname</Label>
            <Input
              id="melder_vorname"
              placeholder=""
              value={fields.melder_vorname ?? ''}
              onChange={e => setFields(f => ({ ...f, melder_vorname: e.target.value }))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="melder_nachname">Nachname</Label>
            <Input
              id="melder_nachname"
              placeholder=""
              value={fields.melder_nachname ?? ''}
              onChange={e => setFields(f => ({ ...f, melder_nachname: e.target.value }))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="melder_strasse">Straße</Label>
            <Input
              id="melder_strasse"
              placeholder=""
              value={fields.melder_strasse ?? ''}
              onChange={e => setFields(f => ({ ...f, melder_strasse: e.target.value }))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="melder_hausnummer">Hausnummer</Label>
            <Input
              id="melder_hausnummer"
              placeholder=""
              value={fields.melder_hausnummer ?? ''}
              onChange={e => setFields(f => ({ ...f, melder_hausnummer: e.target.value }))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="melder_postleitzahl">Postleitzahl</Label>
            <Input
              id="melder_postleitzahl"
              placeholder=""
              value={fields.melder_postleitzahl ?? ''}
              onChange={e => setFields(f => ({ ...f, melder_postleitzahl: e.target.value }))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="melder_ort">Ort</Label>
            <Input
              id="melder_ort"
              placeholder=""
              value={fields.melder_ort ?? ''}
              onChange={e => setFields(f => ({ ...f, melder_ort: e.target.value }))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="melder_telefon">Telefonnummer</Label>
            <Input
              id="melder_telefon"
              value={fields.melder_telefon ?? ''}
              onChange={e => setFields(f => ({ ...f, melder_telefon: e.target.value }))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="melder_email">E-Mail-Adresse</Label>
            <Input
              id="melder_email"
              type="email"
              placeholder=""
              value={fields.melder_email ?? ''}
              onChange={e => setFields(f => ({ ...f, melder_email: e.target.value }))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="anonym">Ich möchte anonym bleiben</Label>
            <div className="flex items-center gap-2 pt-1">
              <Checkbox
                id="anonym"
                checked={!!fields.anonym}
                onCheckedChange={(v) => setFields(f => ({ ...f, anonym: !!v }))}
              />
              <Label htmlFor="anonym" className="font-normal">Ich möchte anonym bleiben</Label>
            </div>
          </div>

          <altcha-widget
            ref={captchaRef as any}
            challengeurl={`${PROXY_BASE}/api/_challenge?path=${encodeURIComponent(SUBMIT_PATH)}`}
            auto="onsubmit"
            hidefooter
          />

          {error && (
            <div className="text-sm text-destructive bg-destructive/10 rounded-lg p-3">
              {error}
            </div>
          )}

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? 'Wird gesendet...' : 'Absenden'}
          </Button>
        </form>

        <p className="text-xs text-muted-foreground text-center mt-4">
          Powered by Klar
        </p>
      </div>
    </div>
  );
}
