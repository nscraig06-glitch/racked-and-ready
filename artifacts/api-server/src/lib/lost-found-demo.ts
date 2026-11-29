import type { State } from "./operation-types";
import type { LostRecord, LostStore } from "./lost-found-types";

export function emptyLostStore(): LostStore {
  return { nextNumber: 1, retentionDays: 30, items: [], photos: [], uploads: [] };
}

export function seedLostFound(state: State, clock = new Date()) {
  const store = emptyLostStore();
  const samples: [LostRecord["category"], string, string, string, string][] = [
    ["Golf headcovers", "Black driver headcover with white embroidered lettering", "Titleist", "Black", "First tee"],
    ["Rangefinders", "Laser rangefinder in a grey zip case", "Bushnell", "Grey", "Cart return"],
    ["Golf clubs", "56-degree wedge with blue grip", "Vokey", "Silver", "Practice green"],
    ["Golf accessories", "Tortoiseshell sunglasses in a soft pouch", "", "Brown", "Clubhouse patio"],
    ["Keys", "Two keys on a red carabiner", "", "Red", "Bag drop"],
    ["Phones and electronics", "Phone in a navy protective case", "", "Navy", "Cart return"],
    ["Clothing", "Lightweight quarter-zip, size medium", "FootJoy", "Blue", "Driving range"],
    ["Golf accessories", "White leather glove, left hand", "Callaway", "White", "Putting green"],
    ["Golf headcovers", "Red and black mallet putter cover", "TaylorMade", "Red", "18th green"],
    ["Rangefinders", "Compact rangefinder with green lanyard", "Garmin", "Black", "Driving range"],
    ["Golf clubs", "Seven iron with worn black grip", "Ping", "Silver", "Practice green"],
    ["Clothing", "Waterproof jacket with hood", "", "Yellow", "Clubhouse patio"],
    ["Wallets and personal belongings", "Brown leather card holder, contents not photographed", "", "Brown", "Pro shop"],
    ["Golf accessories", "Golf umbrella with a striped canopy", "", "Green", "Bag drop"],
    ["Keys", "Single locker key with a yellow tag", "", "Yellow", "Locker room"],
    ["Golf headcovers", "White hybrid cover with blue number tag", "Mizuno", "White", "Cart return"],
    ["Clothing", "Black golf cap with white logo", "Titleist", "Black", "First tee"],
    ["Golf accessories", "Magnetic ball marker and repair tool", "", "Silver", "Putting green"],
    ["Other", "Insulated water bottle with dented base", "", "Blue", "Driving range"],
    ["Golf clubs", "Junior pitching wedge with orange grip", "", "Silver", "Practice green"],
  ];
  const local = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver" }).format(d);
  store.items = samples.map(([category, description, brand, colour, locationFound], i): LostRecord => {
    const age = i < 4 ? 0 : [2, 4, 7, 12, 18, 29, 31, 38, 45, 62][(i - 4) % 10]!;
    const found = new Date(clock.getTime() - age * 86400000);
    const id = `LF-${String(i + 1).padStart(4, "0")}`;
    const status = i === 12 ? "donated" : i === 18 ? "discarded" : i % 6 === 4 ? "returned" : i % 5 === 2 ? "awaiting_pickup" : "available";
    const createdAt = found.toISOString();
    const staff = state.staff[i % Math.max(1, state.staff.length)];
    const loggedBy = staff?.name ?? "Demo staff", loggedById = staff?.id ?? "demo-staff-0";
    return {
      id, category, description, brand, colour, locationFound, dateFound: local(found),
      cartNumber: locationFound === "Cart return" ? String(12 + i) : "",
      identifyingMarks: i === 2 ? "Small blue dot on hosel" : "",
      suspectedOwner: "", memberId: "", notes: "Fictional demonstration item.", storageLocation: `Pro shop shelf ${i % 3 + 1}`,
      photoIds: [], revision: status === "available" ? 1 : 2, status,
      createdAt, updatedAt: status === "available" ? createdAt : clock.toISOString(),
      loggedBy, loggedById,
      history: [
        { id: `${id}-logged`, action: "Item logged", at: createdAt, staffId: loggedById, staffName: loggedBy, note: "Fictional demonstration item." },
        ...(status !== "available" ? [{ id: `${id}-status`, action: status.replace("_", " "), at: clock.toISOString(), staffId: loggedById, staffName: loggedBy, note: "Fictional demonstration decision." }] : []),
      ],
      ...(status === "returned" ? { returnRecord: { recipient: "Fictional recipient", at: clock.toISOString(), staffId: loggedById, staffName: loggedBy, notes: "Identity confirmed in fictional example." } } : {}),
    };
  });
  store.nextNumber = samples.length + 1;
  state.lostFound = store;
}
