import { useDashboardData } from '@/hooks/useDashboardData';
import type { BetrugsmascheMelden } from '@/types/app';
import { APP_IDS, LOOKUP_OPTIONS } from '@/types/app';
import { LivingAppsService } from '@/services/livingAppsService';
import { formatDateTime } from '@/lib/formatters';
import { useState, useMemo } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { StatCard } from '@/components/StatCard';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import {
  RecordOverlay, RecordHeader, RecordKeyFacts, RecordSection,
  RecordField, RecordAttachments, useRecordOverlayStack,
} from '@/components/widgets/RecordView';
import { BetrugsmascheMeldenDialog } from '@/components/dialogs/BetrugsmascheMeldenDialog';
import { AI_PHOTO_SCAN, AI_PHOTO_LOCATION } from '@/config/ai-features';
import {
  IconAlertCircle, IconTool, IconRefresh, IconCheck,
  IconPlus, IconPencil, IconTrash, IconSearch, IconShield,
  IconPhone, IconBuildingSkyscraper, IconGift, IconWalk,
  IconFish, IconDeviceDesktop, IconHeart, IconHelpHexagon,
  IconFlag, IconMapPin, IconClock, IconUser, IconFilter,
} from '@tabler/icons-react';

const APPGROUP_ID = '6a339bda274d52f58ea3b0bb';
const REPAIR_ENDPOINT = '/claude/build/repair';

const MASCHE_ICONS: Record<string, React.ComponentType<{ size?: number; className?: string; stroke?: number }>> = {
  enkeltrick: IconUser,
  schockanruf: IconPhone,
  falscher_polizeibeamter: IconShield,
  haustuer_handwerker: IconBuildingSkyscraper,
  gewinnversprechen: IconGift,
  trickdiebstahl: IconWalk,
  phishing_online: IconDeviceDesktop,
  romance_scam: IconHeart,
  falsche_spendensammler: IconFish,
  sonstiges: IconHelpHexagon,
};

const MASCHE_COLORS: Record<string, string> = {
  enkeltrick: 'bg-amber-100 text-amber-800 border-amber-200',
  schockanruf: 'bg-red-100 text-red-800 border-red-200',
  falscher_polizeibeamter: 'bg-blue-100 text-blue-800 border-blue-200',
  haustuer_handwerker: 'bg-orange-100 text-orange-800 border-orange-200',
  gewinnversprechen: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  trickdiebstahl: 'bg-purple-100 text-purple-800 border-purple-200',
  phishing_online: 'bg-cyan-100 text-cyan-800 border-cyan-200',
  romance_scam: 'bg-pink-100 text-pink-800 border-pink-200',
  falsche_spendensammler: 'bg-teal-100 text-teal-800 border-teal-200',
  sonstiges: 'bg-slate-100 text-slate-700 border-slate-200',
};

export default function DashboardOverview() {
  const { betrugsmascheMelden, loading, error, fetchAll } = useDashboardData();

  const [search, setSearch] = useState('');
  const [filterMasche, setFilterMasche] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editRecord, setEditRecord] = useState<BetrugsmascheMelden | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BetrugsmascheMelden | null>(null);

  const overlay = useRecordOverlayStack<BetrugsmascheMelden>();

  const maschen = LOOKUP_OPTIONS.betrugsmasche_melden?.betrugsmaschen ?? [];

  const filtered = useMemo(() => {
    let list = betrugsmascheMelden;
    if (filterMasche) {
      list = list.filter(r =>
        Array.isArray(r.fields.betrugsmaschen) &&
        r.fields.betrugsmaschen.some(m => m.key === filterMasche)
      );
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(r =>
        (r.fields.beschreibung ?? '').toLowerCase().includes(q) ||
        (r.fields.melder_vorname ?? '').toLowerCase().includes(q) ||
        (r.fields.melder_nachname ?? '').toLowerCase().includes(q) ||
        (r.fields.ort_vorfall?.info ?? '').toLowerCase().includes(q) ||
        (r.fields.fahrzeugkennzeichen ?? '').toLowerCase().includes(q) ||
        (r.fields.betrugsmaschen ?? []).some(m => m.label.toLowerCase().includes(q))
      );
    }
    return list.sort((a, b) => (b.createdat ?? '').localeCompare(a.createdat ?? ''));
  }, [betrugsmascheMelden, search, filterMasche]);

  // KPI stats
  const totalMeldungen = betrugsmascheMelden.length;
  const thisMonth = useMemo(() => {
    const now = new Date();
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    return betrugsmascheMelden.filter(r => (r.createdat ?? '').startsWith(ym)).length;
  }, [betrugsmascheMelden]);
  const anonCount = betrugsmascheMelden.filter(r => r.fields.anonym).length;
  const topMasche = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of betrugsmascheMelden) {
      for (const m of r.fields.betrugsmaschen ?? []) {
        counts[m.key] = (counts[m.key] ?? 0) + 1;
      }
    }
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    if (!top) return '—';
    const opt = maschen.find(o => o.key === top[0]);
    return opt?.label ?? top[0];
  }, [betrugsmascheMelden, maschen]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    await LivingAppsService.deleteBetrugsmascheMeldenEntry(deleteTarget.record_id);
    fetchAll();
    setDeleteTarget(null);
  };

  if (loading) return <DashboardSkeleton />;
  if (error) return <DashboardError error={error} onRetry={fetchAll} />;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Meldungsübersicht</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Alle eingegangenen Betrugsmaschen-Meldungen</p>
        </div>
        <Button
          onClick={() => { setEditRecord(null); setDialogOpen(true); }}
          className="shrink-0"
        >
          <IconPlus size={16} className="mr-1.5 shrink-0" />
          Neue Meldung
        </Button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          title="Gesamt"
          value={String(totalMeldungen)}
          description="Meldungen"
          icon={<IconFlag size={18} className="text-muted-foreground" />}
        />
        <StatCard
          title="Diesen Monat"
          value={String(thisMonth)}
          description="Neue Meldungen"
          icon={<IconClock size={18} className="text-muted-foreground" />}
        />
        <StatCard
          title="Anonym"
          value={String(anonCount)}
          description="Anonyme Meldungen"
          icon={<IconUser size={18} className="text-muted-foreground" />}
        />
        <StatCard
          title="Häufigste Masche"
          value={topMasche}
          description="Meistgemeldet"
          icon={<IconAlertCircle size={18} className="text-muted-foreground" />}
        />
      </div>

      {/* Filter Bar */}
      <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-2">
          <IconFilter size={15} className="text-muted-foreground shrink-0" />
          <span className="text-sm font-medium text-foreground">Filtern nach Betrugsmasche</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setFilterMasche(null)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${filterMasche === null ? 'bg-primary text-primary-foreground border-primary' : 'bg-background text-foreground border-border hover:bg-accent'}`}
          >
            Alle ({totalMeldungen})
          </button>
          {maschen.map(opt => {
            const count = betrugsmascheMelden.filter(r =>
              Array.isArray(r.fields.betrugsmaschen) &&
              r.fields.betrugsmaschen.some(m => m.key === opt.key)
            ).length;
            if (count === 0) return null;
            const Icon = MASCHE_ICONS[opt.key] ?? IconHelpHexagon;
            return (
              <button
                key={opt.key}
                onClick={() => setFilterMasche(filterMasche === opt.key ? null : opt.key)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${filterMasche === opt.key ? 'bg-primary text-primary-foreground border-primary' : 'bg-background text-foreground border-border hover:bg-accent'}`}
              >
                <Icon size={13} className="shrink-0" />
                {opt.label} ({count})
              </button>
            );
          })}
        </div>

        {/* Search */}
        <div className="relative">
          <IconSearch size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground shrink-0" />
          <input
            type="text"
            placeholder="Suchen nach Beschreibung, Ort, Kennzeichen..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-8 pr-3 py-2 text-sm bg-background border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
          />
        </div>
      </div>

      {/* Meldungen Grid */}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 gap-3 text-center">
          <IconAlertCircle size={48} className="text-muted-foreground" stroke={1.5} />
          <div>
            <p className="font-medium text-foreground">Keine Meldungen gefunden</p>
            <p className="text-sm text-muted-foreground mt-1">
              {search || filterMasche ? 'Passe die Filter an oder' : ''} Erstelle die erste Meldung.
            </p>
          </div>
          <Button size="sm" onClick={() => { setEditRecord(null); setDialogOpen(true); }}>
            <IconPlus size={14} className="mr-1" />Meldung erfassen
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map(record => (
            <MeldungCard
              key={record.record_id}
              record={record}
              onOpen={() => overlay.replace(record)}
              onEdit={r => { setEditRecord(r); setDialogOpen(true); }}
              onDelete={r => setDeleteTarget(r)}
            />
          ))}
        </div>
      )}

      {/* Record Overlay */}
      <RecordOverlay
        open={overlay.open}
        onClose={overlay.close}
        placement="side"
        size="lg"
        onEdit={() => {
          if (overlay.top) { setEditRecord(overlay.top); setDialogOpen(true); }
        }}
      >
        {overlay.top && (
          <>
            <RecordHeader
              title={
                (overlay.top.fields.betrugsmaschen ?? []).map(m => m.label).join(', ') ||
                overlay.top.fields.sonstige_masche ||
                'Betrugsmasche'
              }
              subtitle={formatDateTime(overlay.top.fields.datum_uhrzeit)}
              badges={[
                overlay.top.fields.anonym
                  ? <Badge key="anon" variant="secondary">Anonym</Badge>
                  : null,
              ].filter(Boolean) as React.ReactNode[]}
              meta={overlay.top.fields.ort_vorfall?.info ? [
                <span key="ort" className="flex items-center gap-1 text-xs text-muted-foreground">
                  <IconMapPin size={12} className="shrink-0" />
                  {overlay.top.fields.ort_vorfall.info}
                </span>
              ] : undefined}
            />
            <RecordKeyFacts
              items={[
                ...(overlay.top.fields.betrugsmaschen ?? []).slice(0, 2).map(m => ({
                  label: 'Masche',
                  value: m.label,
                })),
                overlay.top.fields.datum_uhrzeit
                  ? { label: 'Tatzeit', value: formatDateTime(overlay.top.fields.datum_uhrzeit) }
                  : null,
                overlay.top.fields.fahrzeugkennzeichen
                  ? { label: 'Kennzeichen', value: overlay.top.fields.fahrzeugkennzeichen }
                  : null,
              ].filter(Boolean) as { label: string; value: string }[]}
            />
            <RecordSection title="Vorfall" cols={1}>
              <RecordField
                label="Beschreibung"
                value={overlay.top.fields.beschreibung}
                format="longtext"
                hideEmpty
              />
              <RecordField
                label="Sonstige Masche"
                value={overlay.top.fields.sonstige_masche}
                format="longtext"
                hideEmpty
              />
              <RecordField
                label="Täter-Beschreibung"
                value={overlay.top.fields.taeter_beschreibung}
                format="longtext"
                hideEmpty
              />
            </RecordSection>
            {!overlay.top.fields.anonym && (
              <RecordSection title="Melder" cols={2}>
                <RecordField
                  label="Name"
                  value={[overlay.top.fields.melder_vorname, overlay.top.fields.melder_nachname].filter(Boolean).join(' ')}
                  hideEmpty
                />
                <RecordField
                  label="Telefon"
                  value={overlay.top.fields.melder_telefon}
                  format="text"
                  hideEmpty
                />
                <RecordField
                  label="E-Mail"
                  value={overlay.top.fields.melder_email}
                  format="email"
                  hideEmpty
                />
                <RecordField
                  label="Adresse"
                  value={[
                    overlay.top.fields.melder_strasse,
                    overlay.top.fields.melder_hausnummer,
                    overlay.top.fields.melder_postleitzahl,
                    overlay.top.fields.melder_ort,
                  ].filter(Boolean).join(', ')}
                  hideEmpty
                />
              </RecordSection>
            )}
            <RecordAttachments
              appId={APP_IDS.BETRUGSMASCHE_MELDEN}
              recordId={overlay.top.record_id}
            />
          </>
        )}
      </RecordOverlay>

      {/* Create / Edit Dialog */}
      <BetrugsmascheMeldenDialog
        open={dialogOpen}
        onClose={() => { setDialogOpen(false); setEditRecord(null); }}
        onSubmit={async fields => {
          if (editRecord) {
            await LivingAppsService.updateBetrugsmascheMeldenEntry(editRecord.record_id, fields);
          } else {
            await LivingAppsService.createBetrugsmascheMeldenEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={editRecord?.fields}
        recordId={editRecord?.record_id}
        enablePhotoScan={AI_PHOTO_SCAN['BetrugsmascheMelden']}
        enablePhotoLocation={AI_PHOTO_LOCATION['BetrugsmascheMelden']}
      />

      {/* Delete Confirm */}
      <ConfirmDialog
        open={!!deleteTarget}
        title="Meldung löschen"
        description="Diese Meldung wird unwiderruflich gelöscht. Fortfahren?"
        onConfirm={handleDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}

// ─── Meldung Card ────────────────────────────────────────────────────────────

function MeldungCard({
  record,
  onOpen,
  onEdit,
  onDelete,
}: {
  record: BetrugsmascheMelden;
  onOpen: () => void;
  onEdit: (r: BetrugsmascheMelden) => void;
  onDelete: (r: BetrugsmascheMelden) => void;
}) {
  const maschen = record.fields.betrugsmaschen ?? [];
  const primaryKey = maschen[0]?.key ?? 'sonstiges';
  const colorClass = MASCHE_COLORS[primaryKey] ?? MASCHE_COLORS.sonstiges;
  const Icon = MASCHE_ICONS[primaryKey] ?? IconHelpHexagon;

  return (
    <div
      className="bg-card border border-border rounded-2xl overflow-hidden cursor-pointer hover:shadow-md hover:border-primary/30 transition-all group"
      onClick={onOpen}
    >
      {/* Color accent strip */}
      <div className={`h-1.5 w-full ${colorClass.split(' ')[0]}`} />

      <div className="p-4 space-y-3">
        {/* Maschen badges */}
        <div className="flex flex-wrap gap-1.5 min-w-0">
          {maschen.length > 0 ? maschen.slice(0, 2).map(m => {
            const MIcon = MASCHE_ICONS[m.key] ?? IconHelpHexagon;
            const cls = MASCHE_COLORS[m.key] ?? MASCHE_COLORS.sonstiges;
            return (
              <span
                key={m.key}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-medium border ${cls}`}
              >
                <MIcon size={11} className="shrink-0" />
                <span className="truncate max-w-[120px]">{m.label}</span>
              </span>
            );
          }) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-medium border bg-slate-100 text-slate-600 border-slate-200">
              <Icon size={11} className="shrink-0" />
              Unbekannt
            </span>
          )}
          {maschen.length > 2 && (
            <span className="px-2 py-0.5 rounded-lg text-xs font-medium border bg-muted text-muted-foreground border-border">
              +{maschen.length - 2}
            </span>
          )}
        </div>

        {/* Beschreibung */}
        {record.fields.beschreibung ? (
          <p className="text-sm text-foreground line-clamp-2 min-w-0">
            {record.fields.beschreibung}
          </p>
        ) : record.fields.sonstige_masche ? (
          <p className="text-sm text-foreground line-clamp-2 min-w-0">
            {record.fields.sonstige_masche}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground italic">Keine Beschreibung</p>
        )}

        {/* Meta info */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {record.fields.datum_uhrzeit && (
            <span className="flex items-center gap-1 shrink-0">
              <IconClock size={11} className="shrink-0" />
              {formatDateTime(record.fields.datum_uhrzeit)}
            </span>
          )}
          {record.fields.ort_vorfall?.info && (
            <span className="flex items-center gap-1 min-w-0">
              <IconMapPin size={11} className="shrink-0" />
              <span className="truncate">{record.fields.ort_vorfall.info}</span>
            </span>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between pt-1 border-t border-border/50">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {record.fields.anonym ? (
              <span className="flex items-center gap-1">
                <IconUser size={11} className="shrink-0" />
                Anonym
              </span>
            ) : (
              <span className="flex items-center gap-1 truncate max-w-[140px]">
                <IconUser size={11} className="shrink-0" />
                {[record.fields.melder_vorname, record.fields.melder_nachname].filter(Boolean).join(' ') || 'Unbekannt'}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              className="p-1.5 rounded-lg hover:bg-accent transition-colors"
              onClick={e => { e.stopPropagation(); onEdit(record); }}
              title="Bearbeiten"
            >
              <IconPencil size={14} className="text-muted-foreground shrink-0" />
            </button>
            <button
              className="p-1.5 rounded-lg hover:bg-destructive/10 transition-colors"
              onClick={e => { e.stopPropagation(); onDelete(record); }}
              title="Löschen"
            >
              <IconTrash size={14} className="text-destructive shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Skeleton ────────────────────────────────────────────────────────────────

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-9 w-36" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
      </div>
      <Skeleton className="h-24 rounded-2xl" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {[...Array(6)].map((_, i) => <Skeleton key={i} className="h-44 rounded-2xl" />)}
      </div>
    </div>
  );
}

// ─── Error ────────────────────────────────────────────────────────────────────

function DashboardError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const [repairing, setRepairing] = useState(false);
  const [repairStatus, setRepairStatus] = useState('');
  const [repairDone, setRepairDone] = useState(false);
  const [repairFailed, setRepairFailed] = useState(false);

  const handleRepair = async () => {
    setRepairing(true);
    setRepairStatus('Reparatur wird gestartet...');
    setRepairFailed(false);

    const errorContext = JSON.stringify({
      type: 'data_loading',
      message: error.message,
      stack: (error.stack ?? '').split('\n').slice(0, 10).join('\n'),
      url: window.location.href,
    });

    try {
      const resp = await fetch(REPAIR_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ appgroup_id: APPGROUP_ID, error_context: errorContext }),
      });

      if (!resp.ok || !resp.body) {
        setRepairing(false);
        setRepairFailed(true);
        return;
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const raw of lines) {
          const line = raw.trim();
          if (!line.startsWith('data: ')) continue;
          const content = line.slice(6);
          if (content.startsWith('[STATUS]')) setRepairStatus(content.replace(/^\[STATUS]\s*/, ''));
          if (content.startsWith('[DONE]')) { setRepairDone(true); setRepairing(false); }
          if (content.startsWith('[ERROR]') && !content.includes('Dashboard-Links')) setRepairFailed(true);
        }
      }
    } catch {
      setRepairing(false);
      setRepairFailed(true);
    }
  };

  if (repairDone) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-4">
        <div className="w-12 h-12 rounded-2xl bg-green-500/10 flex items-center justify-center">
          <IconCheck size={22} className="text-green-500" />
        </div>
        <div className="text-center">
          <h3 className="font-semibold text-foreground mb-1">Dashboard repariert</h3>
          <p className="text-sm text-muted-foreground max-w-xs">Das Problem wurde behoben. Bitte laden Sie die Seite neu.</p>
        </div>
        <Button size="sm" onClick={() => window.location.reload()}>
          <IconRefresh size={14} className="mr-1" />Neu laden
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center py-24 gap-4">
      <div className="w-12 h-12 rounded-2xl bg-destructive/10 flex items-center justify-center">
        <IconAlertCircle size={22} className="text-destructive" />
      </div>
      <div className="text-center">
        <h3 className="font-semibold text-foreground mb-1">Fehler beim Laden</h3>
        <p className="text-sm text-muted-foreground max-w-xs">
          {repairing ? repairStatus : error.message}
        </p>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={onRetry} disabled={repairing}>Erneut versuchen</Button>
        <Button size="sm" onClick={handleRepair} disabled={repairing}>
          {repairing
            ? <span className="inline-block w-3.5 h-3.5 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin mr-1" />
            : <IconTool size={14} className="mr-1" />}
          {repairing ? 'Reparatur läuft...' : 'Dashboard reparieren'}
        </Button>
      </div>
      {repairFailed && <p className="text-sm text-destructive">Automatische Reparatur fehlgeschlagen. Bitte kontaktieren Sie den Support.</p>}
    </div>
  );
}
