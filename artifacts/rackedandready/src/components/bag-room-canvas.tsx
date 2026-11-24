import { memo } from 'react';
import type { SlotView, StorageLayout, StorageRack } from '@workspace/api-client-react';
import { AlertTriangle, ArrowUpRight, Check, CircleDashed, Droplets, HelpCircle, Home, Tag } from 'lucide-react';
import { SLOT_META, slotState, type SlotState } from '@/lib/intel';
import { cn } from '@/lib/utils';

export const STATE_ICON: Record<SlotState, typeof Check> = {
  exception: AlertTriangle,
  pulled: ArrowUpRight,
  inprocess: Droplets,
  racked: Check,
  unverified: HelpCircle,
  away: Home,
  assigned: Tag,
  empty: CircleDashed,
};

export function SlotLegend() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2" data-testid="map-legend">
      {(Object.keys(SLOT_META) as SlotState[]).map((k) => {
        const Icon = STATE_ICON[k];
        return (
          <span key={k} className="inline-flex items-center gap-1.5 text-xs font-semibold">
            <span className={cn('flex h-5 w-5 items-center justify-center rounded border', SLOT_META[k].legend)}><Icon className="h-3 w-3" /></span>
            {SLOT_META[k].label}
          </span>
        );
      })}
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold"><span className="h-5 w-5 rounded border-2 border-dashed border-accent" /> Found here (misplaced)</span>
    </div>
  );
}

const X_UNIT = 26;
const Y_UNIT = 18;

type Props = {
  layout: StorageLayout;
  slots: Map<string, SlotView>;
  selected: string | null;
  highlights: Set<string>;
  found: Set<string>;
  areaId: string;
  zoom: number;
  onSelect: (label: string) => void;
};

const RackBlock = memo(function RackBlock({ rack, slots, selected, highlights, found, cell, onSelect, areaName }: { rack: StorageRack; slots: Map<string, SlotView>; selected: string | null; highlights: Set<string>; found: Set<string>; cell: number; onSelect: (l: string) => void; areaName: string }) {
  return (
    <div className="rounded-2xl border-2 border-primary/70 bg-card p-2 shadow-[3px_3px_0_hsl(222_45%_22%/0.18)]" data-testid={`rack-${rack.id}`}>
      <div className="mb-1.5 flex items-baseline justify-between gap-2 px-1">
        <span className="truncate font-display text-sm font-bold">{rack.name}</span>
        <span className="truncate text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{areaName}</span>
      </div>
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${rack.columns}, ${cell}px)` }}>
        {Array.from({ length: rack.rows * rack.columns }).map((_, i) => {
          const label = rack.slots[i];
          if (!label) return <div key={i} style={{ height: cell }} className="rounded-md border border-dashed border-border/60" />;
          const sv = slots.get(label.toUpperCase());
          const st = slotState(sv);
          const Icon = STATE_ICON[st];
          const isSel = selected === label.toUpperCase();
          const hl = highlights.has(label.toUpperCase());
          const fd = found.has(label.toUpperCase());
          return (
            <button
              key={label}
              id={`slot-cell-${label.toUpperCase()}`}
              type="button"
              onClick={() => onSelect(label.toUpperCase())}
              aria-label={`Slot ${label}: ${SLOT_META[st].label}${sv?.name ? `, ${sv.name}` : ''}${fd ? ', misplaced bag found here' : ''}`}
              aria-pressed={isSel}
              style={{ height: cell }}
              className={cn(
                'relative flex flex-col items-center justify-center overflow-hidden rounded-md border-2 font-mono leading-none transition-transform active:scale-95',
                SLOT_META[st].cell,
                isSel && 'z-10 scale-110 ring-4 ring-[hsl(46_95%_58%)] ring-offset-2 ring-offset-card',
                hl && !isSel && 'ring-4 ring-accent ring-offset-1',
                fd && 'outline-2 outline-dashed outline-offset-2 outline-accent',
              )}
              data-testid={`slot-${label}`}
            >
              <span className="text-[10px] font-bold">{label}</span>
              {cell >= 40 && <Icon className="mt-0.5 h-3 w-3" aria-hidden />}
            </button>
          );
        })}
      </div>
    </div>
  );
});

export function BagRoomCanvas({ layout, slots, selected, highlights, found, areaId, zoom, onSelect }: Props) {
  const cell = Math.round(44 * zoom);
  const areaNames = new Map(layout.areas.map((a) => [a.id, a.name]));
  const racks = layout.racks.filter((r) => !areaId || r.areaId === areaId);
  // Coordinates are local to each storage area. Stack area canvases instead of
  // drawing rooms on top of one another when "All areas" is selected.
  const areaOffsets = new Map<string, number>();
  let nextOffset = 0;
  for (const area of layout.areas.filter(a => !areaId || a.id === areaId)) {
    areaOffsets.set(area.id, nextOffset);
    const areaRacks = racks.filter(r => r.areaId === area.id);
    const height = Math.max(120, ...areaRacks.map(r => r.y * Y_UNIT * zoom + r.rows * (cell + 4) + 80));
    nextOffset += height + 56;
  }
  let w = 600;
  let h = 400;
  racks.forEach((r) => {
    w = Math.max(w, r.x * X_UNIT * zoom + r.columns * (cell + 4) + 60);
    h = Math.max(h, (areaOffsets.get(r.areaId) || 0) + r.y * Y_UNIT * zoom + r.rows * (cell + 4) + 80);
  });
  return (
    <div className="relative dimple-bg" style={{ width: w, height: h }} data-testid="map-canvas">
      {racks.map((r) => (
        <div key={r.id} className="absolute" style={{ left: r.x * X_UNIT * zoom + 12, top: (areaOffsets.get(r.areaId) || 0) + r.y * Y_UNIT * zoom + 12 }}>
          <RackBlock rack={r} slots={slots} selected={selected} highlights={highlights} found={found} cell={cell} onSelect={onSelect} areaName={areaNames.get(r.areaId) ?? ''} />
        </div>
      ))}
    </div>
  );
}
