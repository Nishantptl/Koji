import { ImageSourcePropType } from 'react-native';

const SUSHI_CALIFORNIA_AVOCADO = require('../../assets/menu/california-avocado.jpg');
const SUSHI_CHEESE_CORN = require('../../assets/menu/cheese-corn-cheddar-melt.jpg');
const SUSHI_VEG_TEMPURA = require('../../assets/menu/veg-tempura.jpg');
const SUSHI_CRISPY_CHICKEN = require('../../assets/menu/crispy-chicken.jpg');
const SUSHI_SPICY_BLACK_CHICKEN = require('../../assets/menu/spicy-black-chicken.jpg');
const SUSHI_CRISPY_PRAWN = require('../../assets/menu/crispy-prawn-uramaki.jpg');
const SUSHI_CALIFORNIA_CRAB = require('../../assets/menu/california-crab-roll.jpg');
const SUSHI_DOUBLE_SALMON = require('../../assets/menu/double-salmon.jpg');

const WOK_CRISP_GLAZE = require('../../assets/menu/wok-crisp-glaze.jpg');
const WOK_TOSSED = require('../../assets/menu/wok-tossed.jpg');

const FRIED_RICE = require('../../assets/menu/fried-rice.jpg');
const NOODLES = require('../../assets/menu/noodles.jpg');

const MOCKTAIL_CONDIMENTS_HIGHBALL = require('../../assets/menu/condiments-highball.jpg');
const MOCKTAIL_GREEN_APPLE_YUZU = require('../../assets/menu/green-apple-yuzu.jpg');
const MOCKTAIL_DIET_COKE = require('../../assets/menu/diet-coke.jpg');
const MOCKTAIL_WATER_BOTTLE = require('../../assets/menu/water-bottle.jpg');

export const MENU_ITEM_IMAGES: Record<string, ImageSourcePropType> = {
  // Sushi (8)
  'sushi-1': SUSHI_CALIFORNIA_AVOCADO,
  'sushi-2': SUSHI_CHEESE_CORN,
  'sushi-3': SUSHI_VEG_TEMPURA,
  'sushi-4': SUSHI_CRISPY_CHICKEN,
  'sushi-5': SUSHI_SPICY_BLACK_CHICKEN,
  'sushi-6': SUSHI_CRISPY_PRAWN,
  'sushi-7': SUSHI_CALIFORNIA_CRAB,
  'sushi-8': SUSHI_DOUBLE_SALMON,

  // Wok & Crisp (15)
  'wok-1': WOK_CRISP_GLAZE,
  'wok-2': WOK_CRISP_GLAZE,
  'wok-3': WOK_CRISP_GLAZE,
  'wok-4': WOK_CRISP_GLAZE,
  'wok-5': WOK_CRISP_GLAZE,
  'wok-6': WOK_CRISP_GLAZE,
  'wok-7': WOK_TOSSED,
  'wok-8': WOK_TOSSED,
  'wok-9': WOK_TOSSED,
  'wok-10': WOK_TOSSED,
  'wok-11': WOK_TOSSED,
  'wok-12': WOK_TOSSED,
  'wok-13': WOK_CRISP_GLAZE,
  'wok-14': WOK_CRISP_GLAZE,
  'wok-15': WOK_CRISP_GLAZE,

  // Rice & Noodles (15)
  'rice-1': FRIED_RICE,
  'rice-2': FRIED_RICE,
  'rice-3': FRIED_RICE,
  'rice-4': FRIED_RICE,
  'rice-5': FRIED_RICE,
  'rice-6': FRIED_RICE,
  'rice-7': FRIED_RICE,
  'rice-8': FRIED_RICE,
  'rice-9': FRIED_RICE,
  'rice-10': NOODLES,
  'rice-11': NOODLES,
  'rice-12': NOODLES,
  'rice-13': NOODLES,
  'rice-14': NOODLES,
  'rice-15': NOODLES,

  // Mocktail (4)
  'mocktail-1': MOCKTAIL_CONDIMENTS_HIGHBALL,
  'mocktail-2': MOCKTAIL_GREEN_APPLE_YUZU,
  'mocktail-3': MOCKTAIL_DIET_COKE,
  'mocktail-4': MOCKTAIL_WATER_BOTTLE,
};

/**
 * Returns the static local image asset for a menu item ID, or `null` if unmapped.
 */
export function getMenuItemImage(id: string): ImageSourcePropType | null {
  return MENU_ITEM_IMAGES[id] ?? null;
}
