import { ImageSourcePropType } from 'react-native';
import { MenuItem } from '../types';

const SUSHI_CALIFORNIA_AVOCADO = require('../../assets/menu/california-avocado.png');
const SUSHI_CALIFORNIA_CRAB = require('../../assets/menu/california-crab-roll.png');
const SUSHI_CHEESE_CORN = require('../../assets/menu/cheese-corn-cheddar-melt.png');
const SUSHI_CRISPY_CHICKEN = require('../../assets/menu/crispy-chicken.png');
const SUSHI_CRISPY_PRAWN = require('../../assets/menu/crispy-prawn-uramaki.png');
const SUSHI_DOUBLE_SALMON = require('../../assets/menu/double-salmon.png');
const SUSHI_SPICY_BLACK_CHICKEN = require('../../assets/menu/spicy-black-chicken.png');
const SUSHI_VEG_TEMPURA = require('../../assets/menu/veg-tempura.png');

const WOK_CRISP_GLAZE = require('../../assets/menu/wok-crisp-glaze.png');
const WOK_TOSSED = require('../../assets/menu/wok-tossed.png');

const FRIED_RICE = require('../../assets/menu/fried-rice.png');
const NOODLES = require('../../assets/menu/noodles.png');

const MOCKTAIL_CONDIMENTS_HIGHBALL = require('../../assets/menu/condiments-highball.png');
const MOCKTAIL_GREEN_APPLE_YUZU = require('../../assets/menu/green-apple-yuzu.png');
const MOCKTAIL_DIET_COKE = require('../../assets/menu/diet-coke.png');
const MOCKTAIL_WATER_BOTTLE = require('../../assets/menu/water-bottle.png');

const MENU_IMAGES_BY_ID: Record<string, ImageSourcePropType> = {
  // Sushi
  'sushi-1': SUSHI_CALIFORNIA_AVOCADO,
  'sushi-2': SUSHI_CHEESE_CORN,
  'sushi-3': SUSHI_VEG_TEMPURA,
  'sushi-4': SUSHI_CRISPY_CHICKEN,
  'sushi-5': SUSHI_SPICY_BLACK_CHICKEN,
  'sushi-6': SUSHI_CRISPY_PRAWN,
  'sushi-7': SUSHI_CALIFORNIA_CRAB,
  'sushi-8': SUSHI_DOUBLE_SALMON,

  // Mocktails
  'mocktail-1': MOCKTAIL_CONDIMENTS_HIGHBALL,
  'mocktail-2': MOCKTAIL_GREEN_APPLE_YUZU,
  'mocktail-3': MOCKTAIL_DIET_COKE,
  'mocktail-4': MOCKTAIL_WATER_BOTTLE,
};

const MENU_IMAGES_BY_NAME: Record<string, ImageSourcePropType> = {
  'california avocado': SUSHI_CALIFORNIA_AVOCADO,
  'california crab roll': SUSHI_CALIFORNIA_CRAB,
  'california crab': SUSHI_CALIFORNIA_CRAB,
  'cheese corn cheddar melt': SUSHI_CHEESE_CORN,
  'crispy chicken': SUSHI_CRISPY_CHICKEN,
  'crispy prawn uramaki': SUSHI_CRISPY_PRAWN,
  'prawn tempura': SUSHI_CRISPY_PRAWN,
  'double salmon': SUSHI_DOUBLE_SALMON,
  'double salmon roll': SUSHI_DOUBLE_SALMON,
  'spicy black chicken': SUSHI_SPICY_BLACK_CHICKEN,
  'veg tempura': SUSHI_VEG_TEMPURA,
  'condiments highball': MOCKTAIL_CONDIMENTS_HIGHBALL,
  'green apple yuzu': MOCKTAIL_GREEN_APPLE_YUZU,
  'diet coke': MOCKTAIL_DIET_COKE,
  'water bottle': MOCKTAIL_WATER_BOTTLE,
};

function normalizeKey(value?: string): string {
  return (value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Resolves the display thumbnail for a menu item.
 * 1. Remote `http://` / `https://` `item.imageUrl` always takes precedence.
 * 2. Exact match by `item.id`.
 * 3. Exact match by normalized `item.name`.
 * 4. Shared bowl fallbacks for Wok & Crisp and Rice & Noodles variants.
 */
export function getMenuItemImage(item: MenuItem): ImageSourcePropType | null {
  const remoteUrl = item.imageUrl?.trim();
  if (remoteUrl && /^https?:\/\//i.test(remoteUrl)) {
    return { uri: remoteUrl };
  }

  if (item.id && MENU_IMAGES_BY_ID[item.id]) {
    return MENU_IMAGES_BY_ID[item.id];
  }

  const normalizedName = normalizeKey(item.name);
  if (normalizedName && MENU_IMAGES_BY_NAME[normalizedName]) {
    return MENU_IMAGES_BY_NAME[normalizedName];
  }

  const normalizedCategory = normalizeKey(item.category);

  if (normalizedCategory === 'wok & crisp') {
    if (
      normalizedName.includes('bang bang') ||
      normalizedName.includes('gochujang') ||
      normalizedName.includes('honey chilly') ||
      normalizedName.includes('honey chilli')
    ) {
      return WOK_CRISP_GLAZE;
    }
    if (
      normalizedName.includes('kung pao') ||
      normalizedName.includes('dragon')
    ) {
      return WOK_TOSSED;
    }
    return WOK_TOSSED;
  }

  if (normalizedCategory === 'rice & noodles') {
    if (normalizedName.includes('noodle')) {
      return NOODLES;
    }
    if (normalizedName.includes('rice')) {
      return FRIED_RICE;
    }
    return FRIED_RICE;
  }

  return null;
}
