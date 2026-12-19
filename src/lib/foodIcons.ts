import type { IconName } from '@/components/ui';

const RULES: { pattern: RegExp; icon: IconName }[] = [
  { pattern: /\b(whey|protein|scoop|mass gainer|creatine|malt)\b/i, icon: 'scoop' },
  { pattern: /\b(sugar|jaggery|honey|chocolate|cocoa|sweet|laddu|barfi|halwa|kheer|gulab|rasmalai)\b/i, icon: 'sugar' },
  { pattern: /(\b(oil|ghee|vanaspati|dalda|mayonnaise|cream|malai)\b)|(\bbutter\s*\(salted\))/i, icon: 'oil' },
  { pattern: /\b(chai|coffee|tea|lassi|buttermilk|chaas|juice|drink|shake|soup|rasam|water)\b/i, icon: 'drink' },
  { pattern: /\b(fish|prawn|salmon|seer|surmai|mackerel|bangda)\b/i, icon: 'fish' },
  { pattern: /\b(egg|omelette|bhurji)\b/i, icon: 'egg' },
  { pattern: /\b(chicken|mutton|meat|tikka|tandoori|grill|kebab|seekh|keema|roast|cutlet|65|pakora|shawarma|lollipop|kathi)\b/i, icon: 'meat' },
  { pattern: /\b(roti|chapati|paratha|naan|kulcha|puri|rumali|bhakri|bread|pav|bun|toast|dosa|idli|uttapam)\b/i, icon: 'bread' },
  { pattern: /\b(rice|pulao|jeera|khichdi|poha|upma|oats|dalia|quinoa|barley|sabudana|biryani)\b/i, icon: 'rice' },
  { pattern: /\b(milk|curd|dahi|paneer|cheese|yogurt|malai|raita|butter)\b/i, icon: 'dairy' },
  { pattern: /\b(dal|daal|sambar|rajma|chole|chana|moong|masoor|urad|soya|sprouts|beans|lobiya|peas)\b/i, icon: 'dal' },
  {
    pattern: /\b(masala|salt|turmeric|chilli|chili|coriander|cumin|jeera|mustard|cardamom|clove|cinnamon|bay|pepper|ginger|garlic|onion|tomato|tamarind|lemon|curry|mint|coconut|potato|palak|spinach|cabbage|lauki|baingan|bhindi|gobi|aloo|sabzi|veg)\b/i,
    icon: 'veg',
  },
  { pattern: /\b(atta|maida|barotta|flour|besan|semolina|rava|cornflour|breadcrumbs|starch)\b/i, icon: 'bread' },
  { pattern: /\b(almond|cashew|walnut|pistachio|chia|flax|sesame|sunflower|peanut|nut|seed)\b/i, icon: 'dal' },
  { pattern: /\b(masala|salt|spice|powder|seed)\b/i, icon: 'spice' },
];

export function foodIcon(name: string): IconName {
  for (const rule of RULES) {
    if (rule.pattern.test(name)) return rule.icon;
  }
  return 'dal';
}
