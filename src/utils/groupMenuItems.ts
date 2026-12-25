import { MenuItem } from '../types';
import { getMenuItemAvailabilityStatus } from '../services/orderMerge';

export interface MenuItemVariant {
  item: MenuItem;
  label: string;       // 'Paneer' | 'Veg' | 'Chicken' | 'Prawn'
  dotColor: string;    // green for Veg/Paneer, red for Chicken, coral for Prawn
}

export interface MenuCardGroup {
  key: string;         // Stable FlatList key
  baseName: string;    // e.g. 'Bang Bang', 'Fried Rice' (or full item.name for single-item cards)
  category: string;
  primaryItem: MenuItem;
  variants: MenuItemVariant[];
  isGrouped: boolean;
}

const GROUPABLE_CATEGORIES = new Set(['wok & crisp', 'rice & noodles']);
const VARIANT_SUFFIX_REGEX = /^(.*?)\s*\((Paneer|Veg|Chicken|Prawn)\)\s*$/i;

function getVariantDotColor(label: string): string {
  const lower = label.toLowerCase();
  if (lower === 'veg' || lower === 'paneer') return '#22C55E';
  if (lower === 'chicken') return '#EF4444';
  if (lower === 'prawn') return '#F97316';
  return '#22C55E';
}

function normalizeLabel(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower === 'paneer') return 'Paneer';
  if (lower === 'veg') return 'Veg';
  if (lower === 'chicken') return 'Chicken';
  if (lower === 'prawn') return 'Prawn';
  return raw.trim();
}

/**
 * Groups dishes in `Wok & Crisp` and `Rice & Noodles` that share the same base name
 * (e.g. `(Paneer)`, `(Veg)`, `(Chicken)`, `(Prawn)`) into single display cards while
 * preserving exact `sortOrder` from `src/data/menu.json`.
 * Single-variant items (Sushi, Mocktails, Drinks, etc.) remain normal 1-item cards.
 */
export function groupMenuItemsForDisplay(items: MenuItem[]): MenuCardGroup[] {
  const ordered = items.some((i) => typeof i.sortOrder === 'number')
    ? [...items].sort(
        (a, b) =>
          (a.sortOrder ?? Number.MAX_SAFE_INTEGER) -
          (b.sortOrder ?? Number.MAX_SAFE_INTEGER)
      )
    : items;

  const groups: MenuCardGroup[] = [];
  const groupIndexByKey = new Map<string, number>();

  for (const item of ordered) {
    const catKey = (item.category || '').trim().toLowerCase();
    const match = GROUPABLE_CATEGORIES.has(catKey)
      ? item.name.match(VARIANT_SUFFIX_REGEX)
      : null;

    if (!match) {
      groups.push({
        key: item.id,
        baseName: item.name,
        category: item.category,
        primaryItem: item,
        variants: [],
        isGrouped: false,
      });
      continue;
    }

    const baseName = match[1].trim();
    const label = normalizeLabel(match[2]);
    const groupKey = `group:${catKey}:${baseName.toLowerCase()}`;
    const existingIdx = groupIndexByKey.get(groupKey);

    const variant: MenuItemVariant = {
      item,
      label,
      dotColor: getVariantDotColor(label),
    };

    if (existingIdx !== undefined) {
      groups[existingIdx].variants.push(variant);
    } else {
      groupIndexByKey.set(groupKey, groups.length);
      groups.push({
        key: groupKey,
        baseName,
        category: item.category,
        primaryItem: item,
        variants: [variant],
        isGrouped: true,
      });
    }
  }

  // Collapse any 1-variant "group" back into a normal single-item card
  return groups.map((group) => {
    if (group.variants.length <= 1) {
      return {
        ...group,
        key: group.primaryItem.id,
        baseName: group.primaryItem.name,
        variants: [],
        isGrouped: false,
      };
    }
    return group;
  });
}

/**
 * Classifies a display group's bucket for Take Order sorting:
 * - 'available' if at least one variant is available
 * - 'sold_out' if none are available and at least one is sold_out
 * - 'off_menu' otherwise
 */
export function getGroupAvailabilityBucket(
  group: MenuCardGroup
): 'available' | 'sold_out' | 'off_menu' {
  const candidates = group.isGrouped
    ? group.variants.map((v) => v.item)
    : [group.primaryItem];

  let hasSoldOut = false;
  for (const item of candidates) {
    const status = getMenuItemAvailabilityStatus(item);
    if (status === 'available') return 'available';
    if (status === 'sold_out') hasSoldOut = true;
  }
  return hasSoldOut ? 'sold_out' : 'off_menu';
}
