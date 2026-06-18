import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import type { BetrugsmascheMelden } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { extractRecordId, createRecordUrl, cleanFieldsForApi, uploadFile, getUserProfile } from '@/services/livingAppsService';
import {
  Dialog, DialogContent, DialogHeader,
  DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { ComputedContext } from '@/config/form-enhancements/types';
import { applyFieldOrder, flattenFieldOrder, applyDefaults, evalComputed, numberInputProps, clampNumberValue, classifyComputed, extractApplookupRefs, mergeApplookupRefs, resolveApplookupRef } from '@/config/form-enhancements/types';
import { formEnhancements, computedDeps, computedApplookupRefs } from '@/config/form-enhancements/BetrugsmascheMelden';
import { AttachmentsSection } from '@/components/AttachmentsSection';
import { Textarea } from '@/components/ui/textarea';
import { DatePicker } from '@/components/DatePicker';
import { Checkbox } from '@/components/ui/checkbox';
import { IconCamera, IconChevronDown, IconCircleCheck, IconClipboard, IconCrosshair, IconFileText, IconLoader2, IconPhotoPlus, IconSparkles, IconUpload, IconX } from '@tabler/icons-react';
import { fileToDataUri, extractFromInput, extractPhotoMeta, reverseGeocode, dataUriToBlob } from '@/lib/ai';
import { GeoMapPicker } from '@/components/GeoMapPicker';
import { lookupKeys } from '@/lib/formatters';

interface BetrugsmascheMeldenDialogProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (fields: BetrugsmascheMelden['fields']) => Promise<void>;
  defaultValues?: BetrugsmascheMelden['fields'];
  /** Record id when editing — enables the attachments section. Omit on create. */
  recordId?: string;
  enablePhotoScan?: boolean;
  enablePhotoLocation?: boolean;
}

export function BetrugsmascheMeldenDialog({ open, onClose, onSubmit, defaultValues, recordId, enablePhotoScan = true, enablePhotoLocation = true }: BetrugsmascheMeldenDialogProps) {
  const [fields, setFields] = useState<Partial<BetrugsmascheMelden['fields']>>({});
  const [saving, setSaving] = useState(false);
  // Dirty-tracking: in edit-mode the Speichern button is disabled until the
  // user actually changes something. JSON.stringify is good enough for our
  // fields (plain values + LookupValue objects + string arrays).
  const isDirty = useMemo(() => {
    if (!defaultValues) return true;  // create-mode: always allow submit
    try {
      return JSON.stringify(fields) !== JSON.stringify(defaultValues);
    } catch {
      return true;
    }
  }, [fields, defaultValues]);
  const [aiOpen, setAiOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanSuccess, setScanSuccess] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [usePersonalInfo, setUsePersonalInfo] = useState(() => {
    try { return localStorage.getItem('ai-use-personal-info') === 'true'; } catch { return false; }
  });
  const [showProfileInfo, setShowProfileInfo] = useState(false);
  const [profileData, setProfileData] = useState<Record<string, unknown> | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [aiText, setAiText] = useState('');

  // Computed-field plumbing. Pure no-op when formEnhancements.computed is {}.
  // The number renderer uses computedValues only as a fallback when the user
  // hasn't typed anything — clearing the input always restores the computation.
  // computedContext exposes applookup list props so { kind: 'applookup', ... }
  // operands can resolve to numeric fields on the target record.
  const computedContext = useMemo<ComputedContext>(() => ({
    lookupLists: {
    },
  }), []);
  const computedValues = useMemo<Record<string, number | null>>(() => {
    let out: Record<string, number | null> = {};
    const entries = Object.entries(formEnhancements.computed);
    for (let i = 0; i < 5; i++) {
      const merged: Record<string, unknown> = { ...(fields as Record<string, unknown>) };
      for (const [k, v] of Object.entries(out)) {
        if (v === null) continue;
        const cur = merged[k];
        if (cur === undefined || cur === null || cur === '') merged[k] = v;
      }
      const next: Record<string, number | null> = {};
      let changed = false;
      for (const [key, spec] of entries) {
        const v = evalComputed(spec, merged, computedContext);
        next[key] = v;
        if (v !== out[key]) changed = true;
      }
      out = next;
      if (!changed) break;
    }
    return out;
  }, [fields, computedContext]);

  useEffect(() => {
    if (open) {
      setFields(applyDefaults((defaultValues ?? {}) as Record<string, unknown>, formEnhancements.defaults) as Partial<BetrugsmascheMelden['fields']>);
      setPreview(null);
      setScanSuccess(false);
      setAiText('');
      setGeoFromPhoto(false);
    }
  }, [open, defaultValues]);
  useEffect(() => {
    try { localStorage.setItem('ai-use-personal-info', String(usePersonalInfo)); } catch {}
  }, [usePersonalInfo]);
  async function handleShowProfileInfo() {
    if (showProfileInfo) { setShowProfileInfo(false); return; }
    setProfileLoading(true);
    try {
      const p = await getUserProfile();
      setProfileData(p);
    } catch {
      setProfileData(null);
    } finally {
      setProfileLoading(false);
      setShowProfileInfo(true);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      // Fill empty number slots from computed values; user-typed values always win.
      // CRITICAL: only backend-mapped keys may be backfilled. Virtual computeds
      // (sub-agent invents `_netto`, `_bestellung_gesamtbetrag` etc. for the
      // "Berechnungen" display) have no backend counterpart — writing them
      // triggers a 422 from the Living-Apps API ("field does not exist").
      const merged = { ...fields };
      for (const [key, val] of Object.entries(computedValues)) {
        if (val === null) continue;
        if (!backendFieldSet.has(key)) continue;
        const cur = (merged as Record<string, unknown>)[key];
        if (cur === undefined || cur === null || cur === '') {
          (merged as Record<string, unknown>)[key] = val;
        }
      }
      const clean = cleanFieldsForApi(merged, 'betrugsmasche_melden');
      await onSubmit(clean as BetrugsmascheMelden['fields']);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  const [locating, setLocating] = useState(false);
  const [showCoords, setShowCoords] = useState(false);
  const [geoFromPhoto, setGeoFromPhoto] = useState(false);
  const geoDebounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  async function geoLocate(fieldKey: string) {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const { latitude, longitude } = pos.coords;
      let info = '';
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`);
        const data = await res.json();
        info = data.display_name ?? '';
      } catch {}
      setFields(f => ({ ...f, [fieldKey]: { lat: latitude, long: longitude, info } as any }));
      setGeoFromPhoto(false);
      setLocating(false);
    }, () => { setLocating(false); });
  }
  function handleMapMove(fieldKey: string, lat: number, lng: number) {
    setFields(f => ({ ...f, [fieldKey]: { ...((f as any)[fieldKey] ?? {}), lat, long: lng } }));
    clearTimeout(geoDebounceRef.current);
    geoDebounceRef.current = setTimeout(async () => {
      const info = await reverseGeocode(lat, lng);
      setFields(f => ({ ...f, [fieldKey]: { ...((f as any)[fieldKey] ?? {}), info } }));
    }, 600);
  }

  async function handleAiExtract(file?: File) {
    if (!file && !aiText.trim()) return;
    setScanning(true);
    setScanSuccess(false);
    try {
      let uri: string | undefined;
      let gps: { latitude: number; longitude: number } | null = null;
      let geoAddr = '';
      const parts: string[] = [];
      if (file) {
        const [dataUri, meta] = await Promise.all([fileToDataUri(file), extractPhotoMeta(file)]);
        uri = dataUri;
        if (file.type.startsWith('image/')) setPreview(uri);
        gps = enablePhotoLocation ? meta?.gps ?? null : null;
        if (gps) {
          geoAddr = await reverseGeocode(gps.latitude, gps.longitude);
          parts.push(`Location coordinates: ${gps.latitude}, ${gps.longitude}`);
          if (geoAddr) parts.push(`Reverse-geocoded address: ${geoAddr}`);
        }
        if (meta?.dateTime) {
          parts.push(`Date taken: ${meta.dateTime.replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3')}`);
        }
      }
      const contextParts: string[] = [];
      if (parts.length) {
        contextParts.push(`<photo-metadata>\nThe following metadata was extracted from the photo\'s EXIF data:\n${parts.join('\n')}\n</photo-metadata>`);
      }
      if (usePersonalInfo) {
        try {
          const profile = await getUserProfile();
          contextParts.push(`<user-profile>\nThe following is the logged-in user\'s personal information. Use this to pre-fill relevant fields like name, email, address, company etc. when appropriate:\n${JSON.stringify(profile, null, 2)}\n</user-profile>`);
        } catch (err) {
          console.warn('Failed to fetch user profile:', err);
        }
      }
      const photoContext = contextParts.length ? contextParts.join('\n') : undefined;
      const schema = `{\n  "datum_uhrzeit": string | null, // YYYY-MM-DDTHH:MM\n  "betrugsmaschen": LookupValue[] | null, // Betrugsmasche(n) (select one or more keys: "enkeltrick" | "schockanruf" | "falscher_polizeibeamter" | "haustuer_handwerker" | "gewinnversprechen" | "trickdiebstahl" | "phishing_online" | "romance_scam" | "falsche_spendensammler" | "sonstiges") mapping: enkeltrick=Enkeltrick, schockanruf=Schockanruf, falscher_polizeibeamter=Falscher Polizeibeamter, haustuer_handwerker=Haustürgeschäft / Handwerker-Betrug, gewinnversprechen=Gewinnversprechen, trickdiebstahl=Trickdiebstahl, phishing_online=Phishing / Online-Betrug, romance_scam=Liebesbetrug (Romance Scam), falsche_spendensammler=Falsche Spendensammler, sonstiges=Sonstiges\n  "sonstige_masche": string | null, // Sonstige Betrugsmasche (falls nicht aufgeführt)\n  "beschreibung": string | null, // Beschreibung des Vorfalls\n  "fahrzeugkennzeichen": string | null, // Fahrzeugkennzeichen\n  "taeter_beschreibung": string | null, // Beschreibung der Täter\n  "melder_vorname": string | null, // Vorname\n  "melder_nachname": string | null, // Nachname\n  "melder_strasse": string | null, // Straße\n  "melder_hausnummer": string | null, // Hausnummer\n  "melder_postleitzahl": string | null, // Postleitzahl\n  "melder_ort": string | null, // Ort\n  "melder_telefon": string | null, // Telefonnummer\n  "melder_email": string | null, // E-Mail-Adresse\n  "anonym": boolean | null, // Ich möchte anonym bleiben\n}`;
      const raw = await extractFromInput<Record<string, unknown>>(schema, {
        dataUri: uri,
        userText: aiText.trim() || undefined,
        photoContext,
        intent: DIALOG_INTENT,
      });
      setFields(prev => {
        const merged = { ...prev } as Record<string, unknown>;
        function matchName(name: string, candidates: string[]): boolean {
          const n = name.toLowerCase().trim();
          return candidates.some(c => c.toLowerCase().includes(n) || n.includes(c.toLowerCase()));
        }
        for (const [k, v] of Object.entries(raw)) {
          if (v != null) merged[k] = v;
        }
        return merged as Partial<BetrugsmascheMelden['fields']>;
      });
      // Upload scanned file to file fields
      if (file && (file.type.startsWith('image/') || file.type === 'application/pdf')) {
        try {
          const blob = dataUriToBlob(uri!);
          const fileUrl = await uploadFile(blob, file.name);
          setFields(prev => ({ ...prev, foto_1: fileUrl }));
          setFields(prev => ({ ...prev, foto_2: fileUrl }));
          setFields(prev => ({ ...prev, foto_3: fileUrl }));
          setFields(prev => ({ ...prev, foto_4: fileUrl }));
        } catch (uploadErr) {
          console.error('File upload failed:', uploadErr);
        }
      }
      if (gps) {
        setFields(f => ({ ...f, ort_vorfall: { lat: gps.latitude, long: gps.longitude, info: geoAddr } as any }));
        setGeoFromPhoto(true);
      }
      setAiText('');
      setScanSuccess(true);
      setTimeout(() => setScanSuccess(false), 3000);
    } catch (err) {
      console.error('Scan fehlgeschlagen:', err);
      alert(err instanceof Error ? err.message : String(err));
    } finally {
      setScanning(false);
    }
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (f) handleAiExtract(f);
    e.target.value = '';
  }

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && (file.type.startsWith('image/') || file.type === 'application/pdf')) {
      handleAiExtract(file);
    }
  }, []);

  const DIALOG_INTENT = defaultValues ? 'Betrugsmasche melden bearbeiten' : 'Betrugsmasche melden hinzufügen';

  const fieldBlocks: Record<string, React.ReactNode> = {
    'datum_uhrzeit': (
      <div key="datum_uhrzeit" className="space-y-1.5">
        <Label htmlFor="datum_uhrzeit">Datum und Uhrzeit des Vorfalls</Label>
        <DatePicker
          id="datum_uhrzeit"
          placeholder="z. B. heute, 14:30 Uhr"
          mode="datetime"
          value={fields.datum_uhrzeit ?? null}
          onChange={v => setFields(f => ({ ...f, datum_uhrzeit: v ?? undefined }))}
        />
      </div>
    ),
    'ort_vorfall': (
      <div key="ort_vorfall" className="space-y-1.5">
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
    ),
    'betrugsmaschen': (
      <div key="betrugsmaschen" className="space-y-1.5">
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
    ),
    'sonstige_masche': (
      <div key="sonstige_masche" className="space-y-1.5">
        <Label htmlFor="sonstige_masche">Sonstige Betrugsmasche (falls nicht aufgeführt)</Label>
        <Textarea
          id="sonstige_masche"
          placeholder="Falls deine Situation nicht passt, beschreibe die Betrugsmasche hier..."
          value={fields.sonstige_masche ?? ''}
          onChange={e => setFields(f => ({ ...f, sonstige_masche: e.target.value }))}
          rows={3}
        />
      </div>
    ),
    'beschreibung': (
      <div key="beschreibung" className="space-y-1.5">
        <Label htmlFor="beschreibung">Beschreibung des Vorfalls</Label>
        <Textarea
          id="beschreibung"
          placeholder="Was ist passiert? Wie hat der Betrüger vorgegangen? Was wurde gefordert oder ges"
          value={fields.beschreibung ?? ''}
          onChange={e => setFields(f => ({ ...f, beschreibung: e.target.value }))}
          rows={3}
        />
      </div>
    ),
    'fahrzeugkennzeichen': (
      <div key="fahrzeugkennzeichen" className="space-y-1.5">
        <Label htmlFor="fahrzeugkennzeichen">Fahrzeugkennzeichen</Label>
        <Input
          id="fahrzeugkennzeichen"
          placeholder="z. B. AB-CD 123"
          value={fields.fahrzeugkennzeichen ?? ''}
          onChange={e => setFields(f => ({ ...f, fahrzeugkennzeichen: e.target.value }))}
        />
      </div>
    ),
    'taeter_beschreibung': (
      <div key="taeter_beschreibung" className="space-y-1.5">
        <Label htmlFor="taeter_beschreibung">Beschreibung der Täter</Label>
        <Textarea
          id="taeter_beschreibung"
          placeholder="Aussehen, Alter, besondere Merkmale, Kleidung..."
          value={fields.taeter_beschreibung ?? ''}
          onChange={e => setFields(f => ({ ...f, taeter_beschreibung: e.target.value }))}
          rows={3}
        />
      </div>
    ),
    'foto_1': (
      <div key="foto_1" className="space-y-1.5">
        <Label htmlFor="foto_1">Foto 1</Label>
        {fields.foto_1 ? (
          <div className="flex items-center gap-3 rounded-lg border p-2">
            <div className="relative h-14 w-14 shrink-0 rounded-md bg-muted overflow-hidden">
              <div className="absolute inset-0 flex items-center justify-center">
                <IconFileText size={20} className="text-muted-foreground" />
              </div>
              <img
                src={fields.foto_1}
                alt=""
                className="relative h-full w-full object-cover"
                onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
              />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm truncate text-foreground">{fields.foto_1.split("/").pop()}</p>
              <div className="flex gap-2 mt-1">
                <label
                  className="text-xs text-primary hover:underline cursor-pointer"
                >
                  Ändern
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      try {
                        const fileUrl = await uploadFile(file, file.name);
                        setFields(f => ({ ...f, foto_1: fileUrl }));
                      } catch (err) { console.error('Upload failed:', err); }
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="text-xs text-muted-foreground hover:text-destructive"
                  onClick={() => setFields(f => ({ ...f, foto_1: undefined }))}
                >
                  Entfernen
                </button>
              </div>
            </div>
          </div>
        ) : (
          <label
            className="flex flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-muted-foreground/25 p-4 cursor-pointer hover:border-primary/50 hover:bg-muted/50 transition-colors"
          >
            <IconUpload size={20} className="text-muted-foreground" />
            <span className="text-sm text-muted-foreground">Datei hochladen</span>
            <input
              type="file"
              accept="image/*,.pdf"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const fileUrl = await uploadFile(file, file.name);
                  setFields(f => ({ ...f, foto_1: fileUrl }));
                } catch (err) { console.error('Upload failed:', err); }
              }}
            />
          </label>
        )}
      </div>
    ),
    'foto_2': (
      <div key="foto_2" className="space-y-1.5">
        <Label htmlFor="foto_2">Foto 2</Label>
        {fields.foto_2 ? (
          <div className="flex items-center gap-3 rounded-lg border p-2">
            <div className="relative h-14 w-14 shrink-0 rounded-md bg-muted overflow-hidden">
              <div className="absolute inset-0 flex items-center justify-center">
                <IconFileText size={20} className="text-muted-foreground" />
              </div>
              <img
                src={fields.foto_2}
                alt=""
                className="relative h-full w-full object-cover"
                onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
              />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm truncate text-foreground">{fields.foto_2.split("/").pop()}</p>
              <div className="flex gap-2 mt-1">
                <label
                  className="text-xs text-primary hover:underline cursor-pointer"
                >
                  Ändern
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      try {
                        const fileUrl = await uploadFile(file, file.name);
                        setFields(f => ({ ...f, foto_2: fileUrl }));
                      } catch (err) { console.error('Upload failed:', err); }
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="text-xs text-muted-foreground hover:text-destructive"
                  onClick={() => setFields(f => ({ ...f, foto_2: undefined }))}
                >
                  Entfernen
                </button>
              </div>
            </div>
          </div>
        ) : (
          <label
            className="flex flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-muted-foreground/25 p-4 cursor-pointer hover:border-primary/50 hover:bg-muted/50 transition-colors"
          >
            <IconUpload size={20} className="text-muted-foreground" />
            <span className="text-sm text-muted-foreground">Datei hochladen</span>
            <input
              type="file"
              accept="image/*,.pdf"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const fileUrl = await uploadFile(file, file.name);
                  setFields(f => ({ ...f, foto_2: fileUrl }));
                } catch (err) { console.error('Upload failed:', err); }
              }}
            />
          </label>
        )}
      </div>
    ),
    'foto_3': (
      <div key="foto_3" className="space-y-1.5">
        <Label htmlFor="foto_3">Foto 3</Label>
        {fields.foto_3 ? (
          <div className="flex items-center gap-3 rounded-lg border p-2">
            <div className="relative h-14 w-14 shrink-0 rounded-md bg-muted overflow-hidden">
              <div className="absolute inset-0 flex items-center justify-center">
                <IconFileText size={20} className="text-muted-foreground" />
              </div>
              <img
                src={fields.foto_3}
                alt=""
                className="relative h-full w-full object-cover"
                onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
              />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm truncate text-foreground">{fields.foto_3.split("/").pop()}</p>
              <div className="flex gap-2 mt-1">
                <label
                  className="text-xs text-primary hover:underline cursor-pointer"
                >
                  Ändern
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      try {
                        const fileUrl = await uploadFile(file, file.name);
                        setFields(f => ({ ...f, foto_3: fileUrl }));
                      } catch (err) { console.error('Upload failed:', err); }
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="text-xs text-muted-foreground hover:text-destructive"
                  onClick={() => setFields(f => ({ ...f, foto_3: undefined }))}
                >
                  Entfernen
                </button>
              </div>
            </div>
          </div>
        ) : (
          <label
            className="flex flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-muted-foreground/25 p-4 cursor-pointer hover:border-primary/50 hover:bg-muted/50 transition-colors"
          >
            <IconUpload size={20} className="text-muted-foreground" />
            <span className="text-sm text-muted-foreground">Datei hochladen</span>
            <input
              type="file"
              accept="image/*,.pdf"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const fileUrl = await uploadFile(file, file.name);
                  setFields(f => ({ ...f, foto_3: fileUrl }));
                } catch (err) { console.error('Upload failed:', err); }
              }}
            />
          </label>
        )}
      </div>
    ),
    'foto_4': (
      <div key="foto_4" className="space-y-1.5">
        <Label htmlFor="foto_4">Foto 4</Label>
        {fields.foto_4 ? (
          <div className="flex items-center gap-3 rounded-lg border p-2">
            <div className="relative h-14 w-14 shrink-0 rounded-md bg-muted overflow-hidden">
              <div className="absolute inset-0 flex items-center justify-center">
                <IconFileText size={20} className="text-muted-foreground" />
              </div>
              <img
                src={fields.foto_4}
                alt=""
                className="relative h-full w-full object-cover"
                onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
              />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm truncate text-foreground">{fields.foto_4.split("/").pop()}</p>
              <div className="flex gap-2 mt-1">
                <label
                  className="text-xs text-primary hover:underline cursor-pointer"
                >
                  Ändern
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      try {
                        const fileUrl = await uploadFile(file, file.name);
                        setFields(f => ({ ...f, foto_4: fileUrl }));
                      } catch (err) { console.error('Upload failed:', err); }
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="text-xs text-muted-foreground hover:text-destructive"
                  onClick={() => setFields(f => ({ ...f, foto_4: undefined }))}
                >
                  Entfernen
                </button>
              </div>
            </div>
          </div>
        ) : (
          <label
            className="flex flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-muted-foreground/25 p-4 cursor-pointer hover:border-primary/50 hover:bg-muted/50 transition-colors"
          >
            <IconUpload size={20} className="text-muted-foreground" />
            <span className="text-sm text-muted-foreground">Datei hochladen</span>
            <input
              type="file"
              accept="image/*,.pdf"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const fileUrl = await uploadFile(file, file.name);
                  setFields(f => ({ ...f, foto_4: fileUrl }));
                } catch (err) { console.error('Upload failed:', err); }
              }}
            />
          </label>
        )}
      </div>
    ),
    'melder_vorname': (
      <div key="melder_vorname" className="space-y-1.5">
        <Label htmlFor="melder_vorname">Vorname</Label>
        <Input
          id="melder_vorname"
          placeholder="z. B. Max"
          value={fields.melder_vorname ?? ''}
          onChange={e => setFields(f => ({ ...f, melder_vorname: e.target.value }))}
        />
      </div>
    ),
    'melder_nachname': (
      <div key="melder_nachname" className="space-y-1.5">
        <Label htmlFor="melder_nachname">Nachname</Label>
        <Input
          id="melder_nachname"
          placeholder="z. B. Mustermann"
          value={fields.melder_nachname ?? ''}
          onChange={e => setFields(f => ({ ...f, melder_nachname: e.target.value }))}
        />
      </div>
    ),
    'melder_strasse': (
      <div key="melder_strasse" className="space-y-1.5">
        <Label htmlFor="melder_strasse">Straße</Label>
        <Input
          id="melder_strasse"
          placeholder="z. B. Hauptstraße"
          value={fields.melder_strasse ?? ''}
          onChange={e => setFields(f => ({ ...f, melder_strasse: e.target.value }))}
        />
      </div>
    ),
    'melder_hausnummer': (
      <div key="melder_hausnummer" className="space-y-1.5">
        <Label htmlFor="melder_hausnummer">Hausnummer</Label>
        <Input
          id="melder_hausnummer"
          placeholder="z. B. 42"
          value={fields.melder_hausnummer ?? ''}
          onChange={e => setFields(f => ({ ...f, melder_hausnummer: e.target.value }))}
        />
      </div>
    ),
    'melder_postleitzahl': (
      <div key="melder_postleitzahl" className="space-y-1.5">
        <Label htmlFor="melder_postleitzahl">Postleitzahl</Label>
        <Input
          id="melder_postleitzahl"
          placeholder="z. B. 10115"
          value={fields.melder_postleitzahl ?? ''}
          onChange={e => setFields(f => ({ ...f, melder_postleitzahl: e.target.value }))}
        />
      </div>
    ),
    'melder_ort': (
      <div key="melder_ort" className="space-y-1.5">
        <Label htmlFor="melder_ort">Ort</Label>
        <Input
          id="melder_ort"
          placeholder="z. B. Berlin"
          value={fields.melder_ort ?? ''}
          onChange={e => setFields(f => ({ ...f, melder_ort: e.target.value }))}
        />
      </div>
    ),
    'melder_telefon': (
      <div key="melder_telefon" className="space-y-1.5">
        <Label htmlFor="melder_telefon">Telefonnummer</Label>
        <Input
          id="melder_telefon"
          value={fields.melder_telefon ?? ''}
          onChange={e => setFields(f => ({ ...f, melder_telefon: e.target.value }))}
        />
      </div>
    ),
    'melder_email': (
      <div key="melder_email" className="space-y-1.5">
        <Label htmlFor="melder_email">E-Mail-Adresse</Label>
        <Input
          id="melder_email"
          type="email"
          placeholder="z. B. max@example.com"
          value={fields.melder_email ?? ''}
          onChange={e => setFields(f => ({ ...f, melder_email: e.target.value }))}
        />
      </div>
    ),
    'anonym': (
      <div key="anonym" className="space-y-1.5">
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
    ),
  };
  const orderedFields = applyFieldOrder(Object.keys(fieldBlocks), formEnhancements.fieldOrder);
  const orderedFieldsKey = orderedFields.map((it) => typeof it === 'string' ? it : it.row.join('+')).join(',');

  // Render-Modell für Computed-Felder:
  //
  //   • BACKEND-FELDER mit computed-Eintrag (z.B. gesamtpreis bei einer
  //     Katzenpension) bleiben als normales Eingabe-Feld stehen. Der Number-
  //     Input nutzt den computed-Wert als Vorschlag, der User kann jederzeit
  //     überschreiben (clearing → restore computed).
  //   • VIRTUELLE computed-Keys (Eintrag in formEnhancements.computed, ABER
  //     kein passendes Backend-Feld in orderedFields) erscheinen NICHT als
  //     Input, sondern unten als kompakte 'Berechnungen'-Übersicht oder als
  //     Inline-Hint unter dem letzten beitragenden Input.
  const FIELD_LABELS: Record<string, string> = {"datum_uhrzeit": "Datum und Uhrzeit des Vorfalls", "ort_vorfall": "Ort des Vorfalls", "betrugsmaschen": "Betrugsmasche(n)", "sonstige_masche": "Sonstige Betrugsmasche (falls nicht aufgeführt)", "beschreibung": "Beschreibung des Vorfalls", "fahrzeugkennzeichen": "Fahrzeugkennzeichen", "taeter_beschreibung": "Beschreibung der Täter", "foto_1": "Foto 1", "foto_2": "Foto 2", "foto_3": "Foto 3", "foto_4": "Foto 4", "melder_vorname": "Vorname", "melder_nachname": "Nachname", "melder_strasse": "Straße", "melder_hausnummer": "Hausnummer", "melder_postleitzahl": "Postleitzahl", "melder_ort": "Ort", "melder_telefon": "Telefonnummer", "melder_email": "E-Mail-Adresse", "anonym": "Ich möchte anonym bleiben"};
  const CURRENCY_KEYS = new Set<string>([]);
  // Applookup-Referenz-Labels: pro applookup-Feld in dieser Form (ownKey)
  // eine Map { lookupKey: label } für ALLE Felder des Target-Schemas. Wird
  // beim Render-Walk gefiltert auf die in der computed-Formel tatsächlich
  // referenzierten lookupKeys (siehe applookupRefs unten).
  const APPLOOKUP_LABELS: Record<string, Record<string, string>> = {};
  const inputFields = useMemo(() => flattenFieldOrder(orderedFields), [orderedFieldsKey]);
  const backendFieldSet = useMemo(() => new Set(inputFields), [inputFields.join(',')]);
  const virtualComputed = useMemo(
    () => Object.fromEntries(
      Object.entries(formEnhancements.computed).filter(([k]) => !backendFieldSet.has(k)),
    ),
    [backendFieldSet],
  );
  const virtualFormEnhancements = useMemo(
    () => ({ ...formEnhancements, computed: virtualComputed }),
    [virtualComputed],
  );
  const computedLayout = useMemo(
    () => classifyComputed(virtualFormEnhancements, inputFields, computedDeps),
    [virtualFormEnhancements, inputFields.join(',')],
  );
  // Applookup-Referenzen: pro ownKey (Lookup-Feld im Form) die Liste der
  // lookupKeys, die in irgendeiner computed-Formel referenziert werden.
  // MODUS-1: aus dem Spec-Tree extrahiert. MODUS-2: aus dem Build-Time-
  // Export computedApplookupRefs (parse-formulas hat Regex-Pairs gesammelt).
  // Pro (ownKey, lookupKey)-Paar nur einmal; pro ownKey können aber mehrere
  // lookupKeys gleichzeitig auftauchen (z.B. einzelpreis UND karten10_preis
  // beim Yoga-Kurs), und alle werden separat als Inline-Hint gerendert.
  const applookupRefs = useMemo(
    () => mergeApplookupRefs(
      extractApplookupRefs(formEnhancements.computed),
      computedApplookupRefs,
    ),
    [],
  );
  function summaryLabel(k: string): string {
    if (FIELD_LABELS[k]) return FIELD_LABELS[k];
    // Leading underscore(s) als Virtual-Marker abstreifen; Unterstriche zu
    // Leerzeichen, jedes Wort kapitalisieren. Umlaute kommen vom Sub-Agent
    // direkt im Key (z. B. `_buchung_dauer_nächte`) — JS/TS/Vite unterstützen
    // Unicode-Identifier nativ, daher keine ASCII-Transliteration nötig.
    return k.replace(/^_+/, '')
      .split('_')
      .map(w => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }
  function formatSummaryValue(k: string, v: unknown): string {
    if (v === undefined || v === null || v === '' || (typeof v === 'number' && !Number.isFinite(v))) return '—';
    const n = typeof v === 'number' ? v : Number(v);
    if (!Number.isFinite(n)) return String(v);
    // Backend-Feld mit €-Label ODER virtueller Computed-Key, dessen Name nach Geld aussieht.
    const looksLikeCurrency = CURRENCY_KEYS.has(k) || /(?:kosten|preis|betrag|gesamt|netto|brutto|summe|mwst|rabatt|anzahlung|umsatz|saldo)/i.test(k);
    if (looksLikeCurrency) {
      return n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    return n.toLocaleString('de-DE', { maximumFractionDigits: 2 });
  }

  return (
    <>
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-lg max-h-[92vh] flex flex-col overflow-hidden p-0 gap-0">
        <DialogHeader className="px-6 pt-5 pb-3 border-b flex flex-row items-center gap-3 space-y-0">
          <DialogTitle className="flex-1 truncate text-left">{DIALOG_INTENT}</DialogTitle>
          {enablePhotoScan && (
            <button
              type="button"
              onClick={() => setAiOpen(o => !o)}
              aria-expanded={aiOpen}
              aria-controls="ai-fill-panel"
              className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all mr-7 shadow-sm ${
                aiOpen
                  ? 'bg-primary text-primary-foreground ring-2 ring-primary/30'
                  : 'bg-primary/10 text-primary border border-primary/30 hover:bg-primary/15 hover:border-primary/50'
              }`}
            >
              <IconSparkles className={`h-3.5 w-3.5 ${aiOpen ? '' : 'text-primary'}`} />
              <span className="hidden sm:inline">KI-Ausfüllen</span>
              <IconChevronDown className={`h-3 w-3 transition-transform ${aiOpen ? 'rotate-180' : ''}`} />
            </button>
          )}
        </DialogHeader>
        {enablePhotoScan && aiOpen && (
          <div id="ai-fill-panel" className="border-b bg-muted/20 px-6 py-4 space-y-3">
            <p className="text-xs text-muted-foreground">Versteht Fotos, Dokumente und Text und füllt alles für dich aus</p>
            <div className="flex items-start gap-2 pl-0.5">
              <Checkbox
                id="ai-use-personal-info"
                checked={usePersonalInfo}
                onCheckedChange={(v) => setUsePersonalInfo(!!v)}
                className="mt-0.5"
              />
              <span className="text-xs text-muted-foreground leading-snug">
                <Label htmlFor="ai-use-personal-info" className="text-xs font-normal text-muted-foreground cursor-pointer inline">
                  KI-Assistent darf zusätzlich Informationen zu meiner Person verwenden
                </Label>
                {' '}
                <button type="button" onClick={handleShowProfileInfo} className="text-xs text-primary hover:underline whitespace-nowrap">
                  {profileLoading ? 'Lade...' : '(mehr Infos)'}
                </button>
              </span>
            </div>
            {showProfileInfo && (
              <div className="rounded-md border bg-muted/50 p-2 text-xs max-h-40 overflow-y-auto">
                <p className="font-medium mb-1">Folgende Infos über dich können von der KI genutzt werden:</p>
                {profileData ? Object.values(profileData).map((v, i) => (
                  <span key={i}>{i > 0 && ", "}{typeof v === "object" ? JSON.stringify(v) : String(v)}</span>
                )) : (
                  <span className="text-muted-foreground">Profil konnte nicht geladen werden</span>
                )}
              </div>
            )}

            <input ref={fileInputRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={handleFileSelect} />
            <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleFileSelect} />

            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => !scanning && fileInputRef.current?.click()}
              className={`
                relative rounded-xl border-2 border-dashed transition-all duration-200 cursor-pointer
                ${scanning
                  ? 'border-primary/40 bg-primary/5'
                  : scanSuccess
                    ? 'border-green-500/40 bg-green-50/50 dark:bg-green-950/20'
                    : dragOver
                      ? 'border-primary bg-primary/10 scale-[1.01]'
                      : 'border-muted-foreground/25 hover:border-primary/50 hover:bg-muted/50'
                }
              `}
            >
              {scanning ? (
                <div className="flex flex-col items-center justify-center py-8 gap-3">
                  <div className="h-14 w-14 rounded-full bg-primary/10 flex items-center justify-center">
                    <IconLoader2 className="h-7 w-7 text-primary animate-spin" />
                  </div>
                  <div className="text-center">
                    <p className="text-sm font-medium">KI analysiert...</p>
                    <p className="text-xs text-muted-foreground mt-0.5">Felder werden automatisch ausgefüllt</p>
                  </div>
                </div>
              ) : scanSuccess ? (
                <div className="flex flex-col items-center justify-center py-8 gap-3">
                  <div className="h-14 w-14 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
                    <IconCircleCheck className="h-7 w-7 text-green-600 dark:text-green-400" />
                  </div>
                  <div className="text-center">
                    <p className="text-sm font-medium text-green-700 dark:text-green-400">Felder ausgefüllt!</p>
                    <p className="text-xs text-muted-foreground mt-0.5">Prüfe die Werte und passe sie ggf. an</p>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-8 gap-3">
                  <div className="h-14 w-14 rounded-full bg-primary/8 flex items-center justify-center">
                    <IconPhotoPlus className="h-7 w-7 text-primary/70" />
                  </div>
                  <div className="text-center">
                    <p className="text-sm font-medium">Foto oder Dokument hierher ziehen oder auswählen</p>
                  </div>
                </div>
              )}

              {preview && !scanning && (
                <div className="absolute top-2 right-2">
                  <div className="relative group">
                    <img src={preview} alt="" className="h-10 w-10 rounded-md object-cover border shadow-sm" />
                    <button
                      type="button"
                      onClick={e => { e.stopPropagation(); setPreview(null); }}
                      className="absolute -top-1.5 -right-1.5 h-4 w-4 rounded-full bg-muted-foreground/80 text-white flex items-center justify-center"
                    >
                      <IconX className="h-2.5 w-2.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <Button type="button" variant="outline" size="sm" className="h-10 text-xs" disabled={scanning}
                onClick={e => { e.stopPropagation(); cameraInputRef.current?.click(); }}>
                <IconCamera className="h-3.5 w-3.5 mr-1" />Kamera
              </Button>
              <Button type="button" variant="outline" size="sm" className="h-10 text-xs" disabled={scanning}
                onClick={e => { e.stopPropagation(); fileInputRef.current?.click(); }}>
                <IconUpload className="h-3.5 w-3.5 mr-1" />Foto wählen
              </Button>
              <Button type="button" variant="outline" size="sm" className="h-10 text-xs" disabled={scanning}
                onClick={e => {
                  e.stopPropagation();
                  if (fileInputRef.current) {
                    fileInputRef.current.accept = 'application/pdf,.pdf';
                    fileInputRef.current.click();
                    setTimeout(() => { if (fileInputRef.current) fileInputRef.current.accept = 'image/*,application/pdf'; }, 100);
                  }
                }}>
                <IconFileText className="h-3.5 w-3.5 mr-1" />Dokument
              </Button>
            </div>

            <div className="relative">
              <Textarea
                placeholder="Text eingeben oder einfügen, z.B. Notizen, E-Mails, Beschreibungen..."
                value={aiText}
                onChange={e => {
                  setAiText(e.target.value);
                  const el = e.target;
                  el.style.height = 'auto';
                  el.style.height = Math.min(Math.max(el.scrollHeight, 56), 96) + 'px';
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && aiText.trim() && !scanning) {
                    e.preventDefault();
                    handleAiExtract();
                  }
                }}
                disabled={scanning}
                rows={2}
                className="pr-12 resize-none text-sm overflow-y-auto"
              />
              <button
                type="button"
                className="absolute right-2 top-2 h-8 w-8 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                disabled={scanning}
                onClick={async () => {
                  try {
                    const text = await navigator.clipboard.readText();
                    if (text) setAiText(prev => prev ? prev + '\n' + text : text);
                  } catch {}
                }}
                title="Paste"
              >
                <IconClipboard className="h-4 w-4" />
              </button>
            </div>
            {aiText.trim() && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full h-9 text-xs"
                disabled={scanning}
                onClick={() => handleAiExtract()}
              >
                <IconSparkles className="h-3.5 w-3.5 mr-1.5" />Analysieren
              </Button>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col min-h-0 min-w-0">
          <div className="flex-1 overflow-y-auto overflow-x-hidden px-6 py-4 space-y-4 min-w-0">
            {(() => {
              const renderField = (k: string) => {
                const inlineHints = computedLayout.anchors[k] ?? [];
                const refs = applookupRefs[k] ?? [];
                return (
                  <div key={k} className="space-y-1.5 min-w-0">
                    {fieldBlocks[k]}
                    {refs.map(({ lookupKey }) => {
                      // Show the live numeric value the formula will pull from
                      // the selected lookup target (e.g. "Monatspreis: 34,90 €"
                      // under the Tarif combobox). Hidden while no lookup is
                      // selected or the target field is non-numeric.
                      const v = resolveApplookupRef(k, lookupKey, fields as Record<string, unknown>, computedContext);
                      if (v === null) return null;
                      const lbl = APPLOOKUP_LABELS[k]?.[lookupKey] ?? lookupKey;
                      const text = formatSummaryValue(lookupKey, v);
                      return (
                        <div key={`alh-${k}-${lookupKey}`} className="flex items-center gap-1.5 pl-3 text-xs text-muted-foreground">
                          <span className="text-primary/70">→</span>
                          <span>{lbl}</span>
                          <span className="ml-auto font-medium tabular-nums text-foreground">{text}</span>
                        </div>
                      );
                    })}
                    {inlineHints.map((cKey) => {
                      const v = computedValues[cKey];
                      const text = formatSummaryValue(cKey, v);
                      if (text === '—') return null;
                      return (
                        <div key={cKey} className="flex items-center gap-1.5 pl-3 text-xs text-muted-foreground">
                          <span className="text-primary/70">→</span>
                          <span>{summaryLabel(cKey)}</span>
                          <span className="ml-auto font-medium tabular-nums text-foreground">{text}</span>
                        </div>
                      );
                    })}
                  </div>
                );
              };
              return orderedFields.map((item, idx) => {
                if (typeof item === 'string') return renderField(item);
                const cols = item.cols ?? `repeat(${item.row.length}, minmax(0, 1fr))`;
                return (
                  <div key={`row-${idx}`} className="grid gap-3" style={{ gridTemplateColumns: cols }}>
                    {item.row.map(renderField)}
                  </div>
                );
              });
            })()}
            {(computedLayout.aggregates.length > 0 || computedLayout.finalTotal) && (
              <div className="mt-6 pt-4 border-t border-border space-y-1.5">
                {computedLayout.aggregates.length > 0 && (
                  <dl className="space-y-1.5 pb-2">
                    {computedLayout.aggregates.map((k) => {
                      const userVal = (fields as Record<string, unknown>)[k];
                      const computed = computedValues[k];
                      const v = userVal !== undefined && userVal !== null && userVal !== '' ? userVal : computed;
                      return (
                        <div key={k} className="flex justify-between items-baseline gap-3">
                          <dt className="text-sm text-muted-foreground truncate">{summaryLabel(k)}</dt>
                          <dd className="text-sm font-medium tabular-nums whitespace-nowrap">{formatSummaryValue(k, v)}</dd>
                        </div>
                      );
                    })}
                  </dl>
                )}
                {computedLayout.finalTotal && (() => {
                  const k = computedLayout.finalTotal;
                  const userVal = (fields as Record<string, unknown>)[k];
                  const computed = computedValues[k];
                  const v = userVal !== undefined && userVal !== null && userVal !== '' ? userVal : computed;
                  // Innere Border nur wenn aggregates existieren — sonst hätten wir
                  // zwei direkt aufeinanderfolgende Striche (Outer + Inner) mit nur
                  // einer Aggregat-Zeile dazwischen → zu viel visuelles Rauschen.
                  const sep = computedLayout.aggregates.length > 0 ? 'pt-3 border-t border-border' : 'pt-1';
                  return (
                    <div className={`flex justify-between items-baseline gap-3 ${sep}`}>
                      <span className="text-base font-semibold text-foreground">{summaryLabel(k)}</span>
                      <span className="text-lg font-bold tabular-nums whitespace-nowrap text-foreground">{formatSummaryValue(k, v)}</span>
                    </div>
                  );
                })()}
              </div>
            )}
            {recordId && (
              <div className="pt-2 border-t border-border">
                <AttachmentsSection appId={APP_IDS.BETRUGSMASCHE_MELDEN} recordId={recordId} />
              </div>
            )}
          </div>
          <DialogFooter className="sticky bottom-0 border-t bg-background/95 backdrop-blur px-6 py-3 gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Abbrechen</Button>
            <Button
              type="submit"
              disabled={saving || !isDirty}
            >
              {saving ? 'Speichern...' : defaultValues ? 'Speichern' : 'Erstellen'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    </>
  );
}