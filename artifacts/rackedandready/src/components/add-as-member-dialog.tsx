import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { InlineError } from '@/components/kit';

export type AddMemberDetails = { name: string; slot: string; description: string };

function suggestedName(value: string) {
  if (/^\s*guest(?:\s+of\b|\s*\d*\s*$)/i.test(value)) return '';
  return value
    .replace(/^\s*g\s*[-:.]\s*/i, '')
    .replace(/\s+guest(?:\s+\d+)?\s*$/i, '')
    .trim();
}

export function AddAsMemberDialog({
  open, onOpenChange, guestName, pending, error, onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  guestName: string;
  pending?: boolean;
  error?: unknown;
  onSubmit: (details: AddMemberDetails) => void;
}) {
  const [name, setName] = useState('');
  const [slot, setSlot] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (open) {
      setName(suggestedName(guestName));
      setSlot('');
      setDescription('');
    }
  }, [guestName, open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg rounded-3xl" data-testid="dialog-add-as-member">
        <DialogHeader>
          <DialogTitle className="font-display text-3xl font-extrabold">Add guest as member</DialogTitle>
          <DialogDescription>Enter the member’s full name and assigned bag slot. The bag will be added to the pull list.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Member name</Label>
            <Input autoFocus className="h-12 text-base" value={name} onChange={(event) => setName(event.target.value)} data-testid="input-new-member-name" />
          </div>
          <div className="space-y-1.5">
            <Label>Bag slot</Label>
            <Input className="h-12 text-base" value={slot} onChange={(event) => setSlot(event.target.value)} data-testid="input-new-member-slot" />
          </div>
          <div className="space-y-1.5">
            <Label>Description</Label>
            <Input className="h-12 text-base" placeholder="No description yet" value={description} onChange={(event) => setDescription(event.target.value)} data-testid="input-new-member-description" />
          </div>
        </div>
        <InlineError error={error} />
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            disabled={pending || name.trim().split(/\s+/).filter(Boolean).length < 2 || !slot.trim()}
            onClick={() => onSubmit({ name: name.trim(), slot: slot.trim(), description: description.trim() || 'No description yet' })}
            data-testid="button-save-new-member"
          >
            {pending ? 'Adding...' : 'Add to Bag Registry'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
