---
name: Bag whereabouts and absence
description: Product rules for CSV access, physical bag state and member absence.
---
Employee CSV uploads must not grant broader supervisor privileges.

Taken Home is temporary physical absence, not administrative deactivation. Keep the member, reserved slot, staging preference and history; check returning bags in through cleaning and racking.

**Why:** The user explicitly requires employee tee-sheet uploads and reversible member absence without losing records or changing supervisor controls.

**How to apply:** New import or request paths must respect absence, and registry edits must not implicitly check in a bag. Derive whereabouts across days, not from the selected tee sheet.

Shared-tablet acting-staff selection expires after inactivity even while operational screens continue refreshing.

**Why:** Passive refreshes must never keep a previous attendant's identity active and misattribute the next person's actions.

**How to apply:** Keep passive read authorization separate from action attribution. Expiry checks should block writes until someone selects their tile again, without preventing the shared board from loading.
