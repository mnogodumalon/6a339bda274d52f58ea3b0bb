// AUTOMATICALLY GENERATED TYPES - DO NOT EDIT

export type LookupValue = { key: string; label: string };
export type GeoLocation = { lat: number; long: number; info?: string };

export type AttachmentType = 'file' | 'note' | 'url' | 'json';
export interface Attachment {
  id: string;
  type: AttachmentType;
  label: string | null;
  value: string | null;
  active: boolean;
  createdat?: string | null;
  updatedat?: string | null;
}

export interface AttachmentInput {
  type: AttachmentType;
  label?: string;
  value: string;
  active?: boolean;
}

export interface BetrugsmascheMelden {
  record_id: string;
  createdat: string;
  updatedat: string | null;
  fields: {
    datum_uhrzeit?: string; // Format: YYYY-MM-DD oder ISO String
    ort_vorfall?: GeoLocation; // { lat, long, info }
    betrugsmaschen?: LookupValue[];
    sonstige_masche?: string;
    beschreibung?: string;
    fahrzeugkennzeichen?: string;
    taeter_beschreibung?: string;
    foto_1?: string;
    foto_2?: string;
    foto_3?: string;
    foto_4?: string;
    melder_vorname?: string;
    melder_nachname?: string;
    melder_strasse?: string;
    melder_hausnummer?: string;
    melder_postleitzahl?: string;
    melder_ort?: string;
    melder_telefon?: string;
    melder_email?: string;
    anonym?: boolean;
  };
}

export const APP_IDS = {
  BETRUGSMASCHE_MELDEN: '6a339bc777c77dc4d61ba838',
} as const;


export const LOOKUP_OPTIONS: Record<string, Record<string, {key: string, label: string}[]>> = {
  'betrugsmasche_melden': {
    betrugsmaschen: [{ key: "enkeltrick", label: "Enkeltrick" }, { key: "schockanruf", label: "Schockanruf" }, { key: "falscher_polizeibeamter", label: "Falscher Polizeibeamter" }, { key: "haustuer_handwerker", label: "Haustürgeschäft / Handwerker-Betrug" }, { key: "gewinnversprechen", label: "Gewinnversprechen" }, { key: "trickdiebstahl", label: "Trickdiebstahl" }, { key: "phishing_online", label: "Phishing / Online-Betrug" }, { key: "romance_scam", label: "Liebesbetrug (Romance Scam)" }, { key: "falsche_spendensammler", label: "Falsche Spendensammler" }, { key: "sonstiges", label: "Sonstiges" }],
  },
};

export const FIELD_TYPES: Record<string, Record<string, string>> = {
  'betrugsmasche_melden': {
    'datum_uhrzeit': 'date/datetimeminute',
    'ort_vorfall': 'geo',
    'betrugsmaschen': 'multiplelookup/checkbox',
    'sonstige_masche': 'string/textarea',
    'beschreibung': 'string/textarea',
    'fahrzeugkennzeichen': 'string/text',
    'taeter_beschreibung': 'string/textarea',
    'foto_1': 'file',
    'foto_2': 'file',
    'foto_3': 'file',
    'foto_4': 'file',
    'melder_vorname': 'string/text',
    'melder_nachname': 'string/text',
    'melder_strasse': 'string/text',
    'melder_hausnummer': 'string/text',
    'melder_postleitzahl': 'string/text',
    'melder_ort': 'string/text',
    'melder_telefon': 'string/tel',
    'melder_email': 'string/email',
    'anonym': 'bool',
  },
};

type StripLookup<T> = {
  [K in keyof T]: T[K] extends LookupValue | undefined ? string | LookupValue | undefined
    : T[K] extends LookupValue[] | undefined ? string[] | LookupValue[] | undefined
    : T[K];
};

// Helper Types for creating new records (lookup fields as plain strings for API)
export type CreateBetrugsmascheMelden = StripLookup<BetrugsmascheMelden['fields']>;